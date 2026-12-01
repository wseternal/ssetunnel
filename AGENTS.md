# SSE Tunnel — Reverse TCP Tunnel over HTTP

ssetunnel exposes private TCP services (SSH, databases, etc.) through a public server using an SSE-downstream + batched-POST-upstream transport. It is designed for agents behind restrictive HTTP-only proxies that allow only plain outbound HTTP(S).

---

## Global System Architecture

```
User (SSH, DB client, ...)
  │  TCP connection to local connect listener
  ▼
┌─────────────────────────────────────────────────────────┐
│  Server (public, reachable)                              │
│  • HTTP :8080 — /events, /up, /connect, /connect-up     │
│  • HTTP :8081 — admin console + cloud shell + metrics   │
└──────────┬──────────────────────────────────────────────┘
           │  yamux over HTTP (SSE-down + POST-up)
           ▼
┌─────────────────────────────────┐
│  Agent (restricted network)     │
│  • Dials out to server HTTP     │
│  • Accepts yamux streams        │
│  • Proxies to local TCP target  │
│  • Or spawns local shell (PTY)  │
└──────────┬──────────────────────┘
           │  TCP (e.g. 127.0.0.1:22) or PTY shell
           ▼
       Target Service (sshd, DB, ...) or local shell
```

**Data flow for an SSH ProxyCommand session:**
1. SSH client spawns `connect --local -` as ProxyCommand (stdin/stdout pipes)
2. Connect client dials the server via HTTP transport (GET /connect SSE + POST /connect-up)
3. Server opens a yamux stream to the agent's session
4. Agent accepts the stream and dials the local TCP target (sshd)
5. Bidirectional `io.Copy` proxy chains: SSH client ↔ connect ↔ server ↔ agent ↔ sshd

---

## Sub-Module Architecture & Directory Guides

### 1. [CLI Entry Points](cmd/ssetunnel/AGENTS.md)
* **Responsibility**: Three binaries share the command layer (ADR-005). `cmd/server` runs the tunnel server only (single-command; installed services use `["run", …flags]` argv). `cmd/cli` runs client commands (`login`, `agent`, `connect`, `probe`, `module`, `console`, `completion`, `ui`, `version`). `cmd/ssetunnel` is the frozen legacy wrapper preserving the full multi-command surface for installed services and SSH ProxyCommand. Server and agent support full OS service management (start/stop/restart/status/reload/uninstall); connect supports named daemon instances via `--name` (no reload). All binaries share the `ssetunnel-*` service namespace. Builtin agent-module binaries live under `cmd/modules/<name>/` beside their `openapi.yaml`; `task modules:install` builds them into `~/.ssetunnel/modules/<name>/`, which the agent scans at startup.
* **Path**: `cmd/server/`, `cmd/cli/`, `cmd/ssetunnel/`, `cmd/modules/`

### 2. [Server](internal/server/AGENTS.md)
* **Responsibility**: Public tunnel server — HTTP endpoints (`/events`, `/up`, `/probe`, `/connect`, `/connect-up`), session registry, yamux attachment, auth middleware, agent routing by `agent_id`, bidirectional proxy between agent connections and yamux streams, cloud shell proxy (`__shell__` target with PTY resize), metrics collection hooks, and auto-tune SSE frame injection.
* **Path**: `internal/server/`

### 3. [Agent](internal/agent/AGENTS.md)
* **Responsibility**: Restricted-network agent — dials out to server, accepts yamux streams, proxies to local TCP target (static or dynamic from stream header) or spawns a local shell with PTY (`__shell__` target), auto-reconnects with exponential backoff (500 ms → 30 s cap). Identifies itself with `agent_id` for routing. Supports server-driven auto-tuning of batch size and compression via SSE `event: tune` frames.
* **Path**: `internal/agent/`

### 4. [Connect Client](internal/connect/AGENTS.md)
* **Responsibility**: User-side connection wrapper — `ServeRW` for stdio (SSH ProxyCommand) and `ServeListener` for local TCP port forwarding. Dials the server via HTTP transport (`transport.DialConnect`) with agent routing and optional dynamic target, proxies bidirectionally. `ServeListener` performs an eager token validation probe at startup and retries dials with exponential backoff.
* **Path**: `internal/connect/`

### 5. [Transport](internal/transport/AGENTS.md)
* **Responsibility**: Core SSE-down + batched-POST-up transport layer — `Conn` (agent-side net.Conn), `Batcher` (write coalescing), `Pipe` (bounded in-memory pipe with deadlines), `ReorderWindow` (concurrent POST reassembly), SSE codec, capability negotiation.
* **Path**: `internal/transport/`

### 6. [Multiplexer](internal/mux/AGENTS.md)
* **Responsibility**: Thin yamux wrapper with tuned config (4 MiB stream window, 30 s keepalive, 256 accept backlog).
* **Path**: `internal/mux/`

### 7. [Auth](internal/auth/AGENTS.md)
* **Responsibility**: PostgreSQL-backed token and PIN management — bearer tokens, single-use PINs with redemption, user sessions with revocation, per-user TOTP enrollment with recovery codes (HMAC-SHA256 digests), agent config management (allowed targets), user permissions (`can_connect`, `can_create_agent`), password hashing (bcrypt), multi-server session file (`~/.ssetunnel/session`), read-through token validation.
* **Path**: `internal/auth/`

### 8. [Console API](internal/consoleapi/AGENTS.md)
* **Responsibility**: JSON management API (`/api/v1/...`) — username/password login with per-user TOTP and recovery code fallback, rate-limited login (password + TOTP), TOTP self-enrollment with QR code and recovery codes, token CRUD, live session listing (user-scoped), agent config CRUD, user management with disable toggle, connected-agents listing, metrics overview/samples/decisions endpoints.
* **Path**: `internal/consoleapi/`

### 9. [Console Server](internal/consoleserver/AGENTS.md)
* **Responsibility**: Combines the console API router with the React SPA static file server via `litespaserver`. Proxies cloud shell endpoints (`/api/v1/shell/connect`, `/connect-up`, `/resize`) to the tunnel handler with forced `__shell__` target and user-scoped agent access.
* **Path**: `internal/consoleserver/`

### 10. [Probe](internal/probe/AGENTS.md)
* **Responsibility**: Network diagnostics — measures POST body-size cliff, RTT, and per-connection vs aggregate throttling; recommends `--batch-size` and `--concurrency`.
* **Path**: `internal/probe/`

### 11. [Migrations](migrations/AGENTS.md)
* **Responsibility**: Embedded Atlas SQL migration files via `//go:embed`, exported as `FS embed.FS`.
* **Path**: `migrations/`

### 12. [Frontend](frontend/AGENTS.md)
* **Responsibility**: React admin console SPA (Vite + TypeScript + MUI v9 + orca-ui), embedded via `go:embed` for the `litespaserver`. Mercury Console light theme design system.
* **Path**: `frontend/`

### 13. [Metrics](internal/metrics/AGENTS.md)
* **Responsibility**: Per-agent transport metrics collection (rolling window), BadgerDB persistence, auto-tuner that evaluates throughput saturation, latency, and error rate to push batch-size / concurrency / compression changes to agents via SSE `event: tune` control frames.
* **Path**: `internal/metrics/`

### 14. [Command Layer](internal/command/AGENTS.md)
* **Responsibility**: Server workflow (`RunServer`) plus shared CLI infrastructure: OS service dispatch (`DispatchServiceAction`, `DispatchServiceActionBare` for single-command binaries), flag helpers, service argv construction (`BuildServiceArgs` legacy-prefixed, `BuildRunArgs` bare), version, SIGHUP. Imported by all three entry points; owns the consoleserver import, so client binaries transitively embed the console bundle.
* **Path**: `internal/command/`

### 15. [Client Commands](internal/clicommand/AGENTS.md)
* **Responsibility**: Client-side command workflows (`RunLogin`, `RunAgent`, `RunConnect`, `RunProbe`, `RunModule`, `RunUI`) shared by `cmd/cli` and `cmd/ssetunnel`. Kept separate from `internal/command` so `cmd/server` never pulls client packages. `BinaryName` parameterizes help text; `BuildRunFn` builds service run closures.
* **Path**: `internal/clicommand/`

### 16. [Client Workflows](internal/clientapp/AGENTS.md)
* **Responsibility**: Transport-neutral workflows shared by CLI, browser, and desktop surfaces: `Login`/`CheckTOTPRequired` (bounded 15 s client, SSRF-validated console URL, status-only errors, credential/upstream sentinels), `ResolveSession` (proactive token refresh), `RunAgent` (module teardown + logger restore on exit), `RunConnect`/`StartNamedConnect` (synchronous bind, goroutine owns listener cleanup), flag clamping.
* **Path**: `internal/clientapp/`

### 17. [Browser Client Server](internal/clientserver/AGENTS.md)
* **Responsibility**: Secured loopback HTTP server for `cli ui`: launch-secret auth (constant-time), exact Host + same-origin Origin checks, loopback-only bind, contract security headers on every response class, dedicated index/immutable-asset handlers, 64 KiB body limit. Owns the in-process agent/connect lifecycle (per-run structs, bounded teardown, logout stops owned runtimes) and the JSON API delegating to `clientapp`.
* **Path**: `internal/clientserver/`

### 18. [Module API Policy](internal/moduleapi/AGENTS.md)
* **Responsibility**: Pure request/response transformations shared by the three module surfaces — the console routes, the agent's loopback API, and the browser client's proxy. No I/O, no auth, no clients: method resolution (`POST` + `X-SSET-Method-Override: TRACE` → `TRACE`), escaped operation-path extraction, request sanitization, response header allowlist (no `cache-control`), correlation IDs, declared-asset lookup plus size/SHA-256 verification.
* **Path**: `internal/moduleapi/`

### 19. [Completion](internal/completion/AGENTS.md)
* **Responsibility**: Shell completion for `cli` and `server` with no cobra dependency — a `Command`/`Flag` tree walk, the `__complete`/`__completeNoDesc` protocol, and bash/zsh/fish scripts. Specs live next to the commands they describe: `internal/command/completion.go` (server, shared service verbs) and `internal/clicommand/completion.go` (client). `cmd/ssetunnel` has no completion surface.
* **Path**: `internal/completion/`

---

## Core Development & Operation Rules

### Build and Test
```bash
go build ./...                                    # compile check
go vet ./...                                      # static analysis
go test ./internal/connect/... -v -timeout 30s    # focused test
go test ./... -timeout 120s                       # full suite (needs Docker for TestContainers)
```

### Local Development
```bash
./local.sh server --disable-auth                  # server without auth (dev mode)
./local.sh server --metrics-dir=""               # server with metrics disabled
./local.sh agent --target 127.0.0.1:22            # agent proxying to local sshd
ssh -o ProxyCommand="./local.sh connect --local -" user@127.0.0.1   # SSH through tunnel
```

### Service Management
```bash
ssetunnel server start --target 127.0.0.1:22      # install + start as OS service
ssetunnel server stop                              # stop the service
ssetunnel server status                            # check service status
ssetunnel server reload                            # send SIGHUP for config reload

# Named connect daemon instances (--name mandatory)
ssetunnel connect start --name my-ssh --agent office --target 127.0.0.1:22 --local 127.0.0.1:2222
ssetunnel connect stop --name my-ssh               # stop the named connection
ssetunnel connect status --name my-ssh             # check status
```

### Testing Policy

These rules apply to all test work in this project. They are derived from the global testing rules and override any conflicting project convention.

* **No frontend tests.** Do not add or run Vitest, Jest, React Testing Library, or any test that mounts components, renders DOM nodes, inspects JSX, or mocks component props. To validate frontend behavior, ask the user for permission first, then use browser-based e2e tests.
* **No mocks in backend tests.** Never mock databases, network layers, HTTP servers, or internal classes. Backend verification must either test pure non-I/O logic directly or run as an integration test against a real boundary (`httptest.Server`, TestContainers, real `net.Conn`). If a real boundary does not exist, do not write the test.
* **Default to zero tests.** Do not create or update test files automatically as part of feature implementation. Tests are added only when:
  - The user explicitly requests them.
  - A pure, non-I/O algorithmic function needs edge cases proven (parsers, data transformations, math).
  - A bug fix needs a reproduction test to prevent regression (test-first for bugs).
* **No snapshot or tautology tests.** Never write `toMatchSnapshot` tests, tests that assert framework behavior, type interfaces, or basic getters/setters.
* **Test-first for bugs**: When fixing a bug, write a reproduction test that fails before the fix and passes after. The `TestServeRW_ServerClosesReturns` test was written to prove the SSH ProxyCommand deadlock before the fix. This is the one exception to the default-to-zero rule — regression tests for real bugs are always warranted.

### Key Conventions
* **Module surfaces are equal**: the console (user auth over the tunnel), the agent's loopback API (no auth, loopback + Host/Origin/fetch-metadata boundary), and `cli ui` (launch secret, proxying to the agent's published `module_api_url`) must produce the same module behaviour. Shared policy lives in `internal/moduleapi`; the module UI lives in `frontend/shared/modules` and is imported by both SPAs.
* **Never re-derive module request/response handling per surface.** Query strings, escaped operation paths, credential stripping, and the `cache-control` exclusion are decided once.
* **Bidirectional proxy pattern**: Every hop uses two goroutines with `io.CopyBuffer` + `sync.Pool` 32 KiB buffers. When one direction hits EOF, the corresponding connection/stream must be closed to unblock the other direction.
* **Fail-fast model**: POST failures, stream deaths, and pipe closures are terminal — sessions die and agents reconnect. No partial recovery.
* **No goroutine leaks**: Every goroutine hangs off a context owned by its conn/session. `Close()` always tears down cleanly.

---

## Environment Variables
| Variable | Used by | Purpose |
|----------|---------|----------|
| `DATABASE_URL` | server | PostgreSQL connection URL |
| `SSETUNNEL_RECOVERY_CODE_PEPPER` | server | HMAC key for recovery code digests (optional; SHA-256 fallback) |

## Known Pitfalls & Lessons Learned

### SSH ProxyCommand Deadlock (ServeRW)
**Problem**: When the remote target (e.g., sshd) closes after sending data (keyboard-interactive prompt), `ServeRW` waited for both `io.Copy` goroutines. The r→server copy blocked on `r.Read()` from stdin (os.Pipe), which the SSH client keeps open waiting for the prompt. Deadlock: SSH waits for data from proxy, proxy waits for stdin EOF from SSH.

**Fix**: Run server→w in the main goroutine and return immediately when the server side reaches EOF. The r→server goroutine becomes fire-and-forget; process exit (in ProxyCommand mode) handles cleanup. Closing `serverConn` does NOT unblock a blocking pipe read — the read is on a different FD.

**Key insight**: TCP half-close (`CloseWrite`) signals EOF to the remote side without killing the read path. But when the *other* side closes first, you must return from the proxy function to tear down the pipe, not wait for the blocked reader.

### yamux Stream Close Semantics
yamux `stream.Close()` kills both directions — there is no half-close. This means you cannot signal "done writing" while still reading. The HTTP transport has no half-close either — a full `Close()` on the connect client's `serverConn` is the only way to propagate upstream EOF.

### Agent Routing and Dynamic Target
Connect clients pass `agent` and `target` as HTTP query parameters on `GET /connect`. The server routes to the target agent via `findYamuxByAgentID` (or first-match if `agent` is empty). When `target` is provided and the agent wants target headers (`WantTarget`), the server writes it as the first line on the yamux stream.

**Agent configs** in the `agents` table define allowed targets per agent. A NULL `agent_id` row serves as the default config for all agents. The `TargetAllowed` function matches patterns like `*`, `host:*`, or `host:port`.

### SSH ProxyCommand Error Messages
**Problem**: When the connection fails, SSH only shows "Connection closed by UNKNOWN port 65535".

**Fix**: Write the error to both `os.Stderr` and `w` (stdout pipe) in `ServeRW` so SSH displays the actual error message before its generic message.

### pgx Array Scanning
**Problem**: The store uses pgx/v5 but `pq.Array()` from lib/pq is incompatible with pgx's binary protocol.

**Fix**: Scan `[]string` directly (pgx handles `text[]` natively) and use `time.Time` for timestamps (pgx returns binary timestamps, not text).

### Agent Reconnect Backoff
Sessions that survived past the 10 s health threshold reset the backoff to 0 — a drop after long uptime is a network event, not a flapping server, so retry immediately.

### Cloud Shell (`__shell__` Target)
The console frontend can open a browser-based shell. The server's `ShellConnectHandler` forces `target=__shell__` via a context key (bypassing agent config validation). The agent detects `__shell__` and spawns a local shell with PTY instead of dialing TCP. Resize commands travel on the agent's control stream (see ADR-001), not the data stream.

### Cloud Shell Output Freeze (vim)
Two independent causes lived under one symptom (vim opens, renders once, then the screen freezes while keys still reach vim):

1. **Confirmed cause of the vim freeze — a frontend build bug.** esbuild's default build target miscompiled a function-local TypeScript enum inside xterm.js's `requestMode`, dropping its variable declaration. The first DECRQM (`ESC [ ? … $ p`) that vim sends threw `ReferenceError: r is not defined` inside xterm's async write loop, wedging the write buffer forever. Fix: `build.target: 'es2022'` in `frontend/console/vite.config.ts`. **Do not lower `build.target` without re-checking the built bundle for `void 0||(<name>={})` enum sites.**
2. **Separate permanence bug (hardened).** The shell's output (SSE) and input (POST) use independent connections. A dead output writer used to be detached silently while the handler kept the response open. `Attach` now returns a per-attach `clientLost` channel; handlers select on it and return, ending the response so the browser reconnects and replays the ring buffer. The frontend watchdog aborts after `max(60 s, 4 × X-SSET-Heartbeat-Ms)` of silence and reattaches with `takeover=1`. Never clear an SSE writer without terminating its response. The shell keeps a single writer per session: a second client that does not ask for a takeover is answered **409 Conflict before any SSE header is flushed** — a 200 with an empty body is indistinguishable from a dropped stream and made clients retry. A writer that cannot express `SetWriteDeadline` (`http.ErrNotSupported`) is not a dead client and must not be detached.

Diagnosis instruments: `window.__shellDbg` (byte-pipeline counters) and `window.__shellTerm` (xterm handle) separate delivery, render-loop, and input stalls. See `docs/rca/001-cloud-shell-output-freeze.md` and `docs/guide/001-frozen-streaming-ui-playbook.md`.

### Browser Methods and Module Surfaces
**Problem**: `fetch` refuses to send TRACE, so a module whose OpenAPI declares it was unusable from either UI. Surface-side rewriting (`POST` + `X-SSET-Method-Override: TRACE`) is the only way through.

**Rule**: only TRACE may be overridden, and only from POST; every surface resolves it back via `moduleapi.ResolveMethod` before the module sees the request. Browsers also lie about OPTIONS: `moduleapi.IsPreflight` requires `Access-Control-Request-Method`, so a bare OPTIONS reaches a module that declares one.

### Module Asset Trust
Assets are served only when the module's descriptor declares them **and** the bytes match the declared size and SHA-256. A mismatch is a `502`, never a pass-through: a package whose contents changed on disk is untrusted. SVG assets get a restrictive CSP on every surface.

### Auto-Tuning
The `AutoTuner` evaluates agents every 30 s: throughput saturation adjusts batch size (4 KiB–1 MiB), p95 latency adjusts concurrency (1–4), and bandwidth level toggles gzip. Decisions are pushed via SSE `event: tune` control frames. Agents apply batch-size and compress changes live; concurrency changes are deferred to next reconnect. The tuner enforces a 2-minute cooldown between decisions per agent.

### Base Path Prefix
The frontend base path is `/console`, defined as a single constant in `frontend/console/vite.config.ts`. This is the only place the base is set; the Taskfile build tasks (`fe:build`, `fe:ci-build`) run `bun run build` with no environment overrides. All route handlers inside the console server are defined relative to root (`/`).

The server's `--console-prefix` flag (default `/console`) mounts the console handler through `consoleserver.WithPrefix`, which serves the bare prefix as the console root and strips the prefix below it. Serving it is not cosmetic: `http.StripPrefix` alone hands the router an empty path, and gorilla/mux's clean-path rule turns that into a 301 to `/`, silently dropping the base the bundle is built with. A prefix match also needs a segment boundary, so `/consolexyz` answers 404 instead of a stripped `xyz`. Behind a reverse proxy that already strips the prefix, pass `--console-prefix=""` to disable the server-side stripping and let the proxy handle it.

The first three invariants are enforced by `internal/consoleserver/console_routes_test.go`, the fourth by `prefix_test.go`:
* `/assets/**` must be registered before the SPA `PathPrefix("/")` catch-all, and the catch-all must be last — otherwise it serves `index.html` where JS or JSON was expected.
* The console's own fetches send `Accept: */*`, so litespaserver's JSON guard does not fire; unmatched `/api/`, exact `/api` and bare `/assets` paths need the explicit not-found guards.
* Every response class carries `nosniff`/`X-Frame-Options`/`Referrer-Policy`, with `Cache-Control` defaulting to `no-store` and overridden by handlers — including the 404/405/301 responses gorilla/mux writes itself. That forces the headers to be declared by a wrapper **above** mux, which must pass the original `http.ResponseWriter` through: wrapping it breaks the cloud shell's `w.(http.Flusher)` assertion.
* The bare prefix must be served as the console root with a 200 — never redirected, never handed to the router as an empty path — and anything outside the prefix must answer 404 with the console headers.
