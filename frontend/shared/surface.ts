/**
 * The surface contract the shared Shell and Desktop pages use to reach the
 * console API. Each SPA supplies its own `fetch`:
 *
 *   - console: `${api}/api/v1` with the browser session bearer.
 *   - cli ui:  `/api/v1` on the local server, which forwards to the console
 *              with the saved session token.
 *
 * Paths are relative to `/api/v1` and start with a slash, for example
 * `/shell/connect?id=...&agent=...`.
 */
export interface ConsoleSurface {
  fetch(path: string, init?: RequestInit): Promise<Response>;
}

/** One live agent row from the console `/connected-agents` route. */
export interface ConnectedAgent {
  agent_id: string;
  session_id: string;
}