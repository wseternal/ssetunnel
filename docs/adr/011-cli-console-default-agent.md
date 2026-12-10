# ADR-011: CLI Console Default Agent

## Status

Accepted. Implemented in `e779894`.

## Date

2026-12-10

## Context

`cli console call`, `schema`, `openapi`, and `list-modules` accept an optional `<agent-id>`. Without one, they resolve the agent at runtime and accept only two outcomes: exactly one connected agent is used, or the command fails and lists the candidates.

That leaves a gap for the common case of a user who always targets the same agent while other agents are connected at the same time. Every command either repeats the ID or fails on ambiguity, and the repeated ID is easy to mistype in a script.

The session file already stores per-server credentials in `~/.ssetunnel/session`, keyed by hostname. A console command already resolves exactly one session entry before any request. That entry is the natural owner of a local routing preference: it is per server, survives a token refresh, and needs no server API.

## Decision

### 1. Store the preference on the session entry

`SessionEntry` gains `default_agent` (`json:"default_agent,omitempty"`). `auth.SetDefaultAgent(serverURL, agentID)` writes it and an empty value clears it. The entry must already exist, so a host that was never logged in keeps no preference.

`SaveSession` keeps the existing value when a re-login replaces credential metadata, and `UpdateSessionToken` already preserves untouched fields. A refresh or re-login never drops the preference silently.

### 2. Resolve the agent in one order

1. An explicit positional `<agent-id>`.
2. The stored default agent.
3. The only connected agent; zero agents and two or more agents stay errors.

Each inferred choice is announced on stderr, including the new default step, so a script can always see which agent it reached. Inference still costs one `connected-agents` request; the default step costs none.

### 3. Add one subcommand that reads only the session file

```
cli console default-agent [<agent-id>] [--server <url>] [--unset]
```

- No positional and no `--unset` prints the stored ID alone on stdout, so `$(cli console default-agent)` works. When nothing is stored, stdout stays empty and the note goes to stderr.
- One positional stores it and confirms on stderr.
- `--unset` clears it.
- A positional together with `--unset`, or more than one positional, is a usage error.
- The ID is trimmed, then refused if empty or if it contains control characters. A stray leading or trailing space would never match, and a control character has no place in a console route. Inner spaces are allowed because an agent may legitimately carry them.
- The command goes through `clientapp.ConsoleDefaultAgent` / `SetConsoleDefaultAgent`, which read and write `~/.ssetunnel/session` and resolve no token. An expired session, a failed refresh, or an unreachable console cannot block showing, setting, or clearing the preference. `--server` is still validated as a console base and selects the entry by hostname.

The preference applies to every agent-optional console subcommand, not to `list-agents`.

### 4. Keep transport and presentation apart

- `internal/auth` owns the file format (`SetDefaultConsoleAgent`). The name distinguishes it from `Store.GetDefaultAgentConfig`, the unrelated agent-config default row.
- `internal/clientapp` owns session selection for the preference (`ConsoleDefaultAgent` / `SetConsoleDefaultAgent`) and exposes it on the resolved session for routing (`SessionInfo.DefaultAgent`, `ConsoleClient.DefaultAgent`). Routing reads the entry `resolveSession` already loads, so no extra file read is added.
- `internal/clicommand` owns flags, positional parsing, validation, and output.

`cmd/ssetunnel` does not expose `console` and does not change. No server endpoint, migration, or configuration key is added.

## Alternatives Considered

### A separate preferences file

Rejected. It would add a second storage format and a second key rule (hostname versus origin) next to the session file that already keys every console command's identity. Two files can also disagree after a logout.

### A global, server-independent default

Rejected. Agent IDs are per server: the same ID may mean nothing, or a different machine, on another console. A global value would route a `--server` command to an agent that is not there.

### An environment variable

Rejected. It has no persistence across shells, cannot be inspected with a command, and would silently change the behaviour of scripts that never opted in.

### A server-side default in the `agents` table

Rejected. That table constrains which targets an agent may proxy to; it is agent configuration, not a per-user routing preference. Storing it there would need a new API, a migration, and an authorization decision, for a local convenience.

### Always use the default, even over an explicit ID

Rejected. It breaks the documented contract that an explicit argument always wins, and it would make one command's behaviour depend on a setting changed by another.

### Resolve on write (verify the agent is connected)

Rejected. Setting the preference would then need a reachable console and a connected agent, so it could not be prepared before the agent starts. A stale or mistyped value surfaces at call time as a console 404, and the stderr announcement names the default that was used.

## Consequences

- A user with several connected agents can omit the ID and still get deterministic routing; the choice is visible on stderr and inspectable without a reachable console.
- The session file gains one optional field. Old binaries ignore it, so rollback is binary-only.
- Commands for a host with no saved session cannot show or store a preference; `default-agent` reports the missing session instead of inventing one.
- A stale default now wins over a newly connected single agent. The stderr line names it, `default-agent` shows it, and `--unset` clears it.
- Session writes remain unlocked read-modify-write, as every existing session mutation is. Two concurrent CLI writes on the same host can lose one field; this feature follows the existing risk instead of widening it.
- The routing path still resolves a session first, so it can refresh a near-expiry token. The show/set path does not: it reads or writes the entry and exits.
- Unit tests cover persistence across re-login and token refresh, clearing, the missing-session error, and ID validation. A manual round-trip against a temporary home verified show, set, unset, and the resolution log without a live console.

## Evidence

- `go build ./...`, `go vet ./...`, and `go test ./internal/auth/... ./internal/clientapp/... ./internal/clicommand/...` pass. `gofmt` reports no change in the new code; one pre-existing comment alignment in `session_file_test.go` is left untouched.
- Manual run: show printed nothing on stdout with a stderr note before set; set wrote `default_agent` into the session file; show printed the ID alone; `list-modules` logged the default agent before failing on an unreachable console; `--unset` cleared it.
- Manual run with an expired token and no reachable console: show, set, and clear all succeeded. A routing command still fails on the expired token, which is the documented behaviour for the request path.
