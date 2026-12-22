# ADR-012: Shared Cloud Shell and Remote Desktop UI

## Status

Accepted.

## Date

2026-12-22

## Context

The console SPA (`frontend/console`) has Shell (Cloud Shell, xterm.js over SSE-down + POST-up) and Desktop (Remote Desktop, screenshot stream plus input) tabs. Every piece of their behavior — agent selector, connect and reconnect, SSE watchdog and takeover, input batching, fullscreen, command palette, keyboard handling, metrics cards — lives in `frontend/console/src/App.tsx`.

The `cli ui` SPA (`frontend/client`) is a local loopback server with its own saved-session login and launch-secret auth (ADR-005). It had Agent, Connect, and Modules tabs only. Users of `cli ui` had to open the console in a browser to reach Shell or Desktop.

The existing pattern for one UI shared by both surfaces is `frontend/shared/modules` (ADR-007): the page is transport-neutral and each surface injects a fetch adapter.

Two constraints shape the transport:

- The browser must never receive the saved session token. `cli ui` only holds the token in the local server process.
- Shell and Desktop streams are long-lived SSE responses. The client server has 30 s read and write deadlines that fit JSON routes but cut a streaming proxy.

## Decision

### 1. Move the pages into `frontend/shared`

- `frontend/shared/shell/CloudShellPage.tsx` — the full Cloud Shell page.
- `frontend/shared/desktop/RemoteDesktopPage.tsx` — the full Remote Desktop page.
- `frontend/shared/surface.ts` — `ConsoleSurface` (`fetch(path, init)` relative to `/api/v1`) and `ConnectedAgent`.
- `frontend/shared/sse.ts` — the SSE frame parser shared by the two pages, re-exported by `frontend/console/src/lib/sse.ts` so existing imports and tests stay put.

Both pages import React and plain MUI only — never `orca-ui`, which is a console dependency. Both vite configs alias `@xterm/xterm` and `@xterm/addon-fit` so the shared pages resolve the same copy as the SPA that mounts them.

`frontend/console/src/App.tsx` renders the shared pages and no longer owns shell or desktop state, effects, or panels. It passes a memoized `ConsoleSurface` that prefixes `<console base>/api/v1`, adds `Authorization: Bearer <sessionToken>`, and triggers the existing session-expired handler on a 401.

### 2. Mount the shared pages in `cli ui`

`frontend/client/src/App.tsx` gains Shell and Desktop tabs next to Agent, Connect, and Modules. It builds a `ConsoleSurface` whose `fetch` attaches the launch secret and calls `/api/v1<path>` on the local server.

A local `/api/v1/connected-agents` proxy route would normally require a session before the web UI knows whether one exists; the client polls it every 3 s only while a saved session exists. Both shared pages stay mounted and receive an `active` prop (`active={tab === 2}` for Shell, `active={tab === 3}` for Desktop): switching tabs hides the inactive page and suspends its keyboard palette handling without tearing down the terminal or remote desktop stream, preserving state across tab switches as the console did before the extraction. The client renders both pages only while a session exists and keys them by session identity, so logout or a different login remounts them and aborts active streams.

### 3. Proxy an explicit console route allowlist from the local server

`internal/clientserver/console_proxy.go` forwards only the routes the shared pages call:

| Route | Methods |
|---|---|
| `/api/v1/shell/connect` | GET (SSE) |
| `/api/v1/shell/connect-up` | POST |
| `/api/v1/shell/resize` | POST |
| `/api/v1/shell/sessions` | GET |
| `/api/v1/shell/sessions/delete` | POST |
| `/api/v1/remoteapp/connect` | GET (SSE) |
| `/api/v1/remoteapp/connect-up` | POST |
| `/api/v1/connected-agents` | GET |
| `/api/v1/agent-logs` | GET |
| `/api/v1/metrics/agents` | GET |

The route list is registered in `api.go` under the authenticated `/api` subrouter, so the launch-secret check is the same as every other local API call. There is no prefix passthrough: any other console route is a 404.

Per request the handler:

1. Clears the read and write deadlines via `http.NewResponseController` (the shared helper renamed from `clearModuleDeadlines` to `clearProxyDeadlines`) because Shell and Desktop streams outlive the 30 s server defaults.
2. Builds a `ConsoleClient` with `clientapp.NewConsoleProxyClient()`, which resolves the saved session on every request (so a login in the UI takes effect immediately) without the CLI's per-call "using saved session" log line.
3. Copies only `Content-Type` and `X-SSET-Session` from the request. The launch secret, cookies, Origin, and Fetch Metadata stay on the local server. `ConsoleClient.Do` adds the session bearer, sets the correlation header, and refuses redirects; the path must start with a single slash.
4. Copies only `Content-Type`, `X-SSET-Session`, `X-SSET-Shell-Session`, and `X-SSET-Heartbeat-Ms` from the console response. `Cache-Control` stays `no-store` from the security header wrapper.
5. Passes the console status through and streams the body with `moduleapi.CopyStream` (flush per write). A missing or expired saved session is `401` (the client prompts for login and refreshes its session state); other configuration failures are `503`; a transport failure is `502`. Errors caused by the browser abandoning the request (`context canceled`) are not logged as proxy failures.

The polling paths map gains `/api/v1/connected-agents`, `/api/v1/metrics/agents`, and `/api/v1/shell/sessions` so request logging stays quiet.

### 4. Allow `data:` images in the client CSP

`internal/clientserver/server.go` adds `img-src 'self' data:` to the CSP. The Desktop page draws screenshot frames whose URLs are data URLs; without it the browser blocks every frame.

## Alternatives Considered

### Embed the console in an iframe

Rejected: the console authenticates with its own login and token; the local server cannot share or inject that session into a cross-origin page, and the console UI would still need the saved credentials.

### Have the browser call the console directly

Rejected: the console bearer token would have to live in the browser, violating the ADR-005 contract that the token never leaves the local server process.

### Copy the pages into the client SPA

Rejected: two copies of the xterm/SSE/desktop state machines drift immediately; the console fixes (watchdog takeover, 409 retry, input batching) would need to be made twice.

### Proxy all of `/api/v1/**` to the console

Rejected: that exposes every console route — user management, token CRUD, agent config — through the local server. The shared pages need ten routes; the proxy allows exactly those.

## Consequences

- Shell and Desktop live in `frontend/shared/shell`, `frontend/shared/desktop`, `frontend/shared/sse.ts`, and `frontend/shared/surface.ts`; both SPAs must be rebuilt and committed together whenever they change.
- `cli ui` needs a saved session for the Shell and Desktop pages to work: without one the tabs show a login prompt and the pages stay unmounted. If the saved session expires mid-use, the proxy answers `401` and the client clears its session state back to the login prompt.
- The client SPA bundle grows by the shared pages and xterm.js; the console bundle shrinks accordingly.
- `frontend/shared` grows beyond `modules`. It remains plain MUI + React only.