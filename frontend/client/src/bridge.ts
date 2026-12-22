// HTTP bridge for the browser client. Implements the shared Bridge contract
// by calling the local API served by `cli ui`.
// The launch secret is extracted from the URL fragment on first load and
// stored in sessionStorage. It is sent as an Authorization header on every
// request to the local API.
//
// NOTE: sessionStorage is tab-scoped — closing the tab loses the secret.
// The user must re-open the authenticated URL (from the terminal where
// `cli ui` is running) to start a new tab session.

import type {
  Bridge, SessionDTO, SavedSession, AgentStatus, AgentConfig,
  ConnectStatus, ConnectConfig, ModuleFetchInit
} from './types';

function getSecret(): string {
  // A fresh launch fragment wins over stored state: reopening a new launch
  // URL in the same tab (e.g. after a server restart reused the port) must
  // not keep authenticating with the previous invocation's dead secret.
  const hash = window.location.hash.slice(1);
  if (hash) {
    sessionStorage.setItem('ssetunnel-secret', hash);
    // Remove the fragment from the URL without a reload.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return hash;
  }
  return sessionStorage.getItem('ssetunnel-secret') || '';
}

async function apiFetch<T>(path: string, init?: RequestInit, timeoutMs = 10_000): Promise<T> {
  const secret = getSecret();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> || {}),
  };
  if (secret) {
    headers['Authorization'] = `Bearer ${secret}`;
  }

  // A hung request must not stall the serial poll chain forever; the abort
  // surfaces as an error the pages render and the next poll retries.
  const resp = await fetch(`/api${path}`, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`${resp.status}: ${body || resp.statusText}`);
  }
  if (resp.status === 204) return undefined as T;
  return resp.json();
}

export const httpBridge: Bridge = {
  async login(server, tunnelServer, username, password, totpCode): Promise<SessionDTO> {
    return apiFetch<SessionDTO>('/login', {
      method: 'POST',
      body: JSON.stringify({ server, tunnel_server: tunnelServer, username, password, totp_code: totpCode }),
    }, 20_000);
  },

  async checkTOTPRequired(server, username): Promise<boolean> {
    const result = await apiFetch<{ totp_required: boolean }>('/totp-check', {
      method: 'POST',
      body: JSON.stringify({ server, username }),
    }, 20_000);
    return result.totp_required;
  },

  async getSession(): Promise<SessionDTO | null> {
    try {
      return await apiFetch<SessionDTO>('/session');
    } catch {
      return null;
    }
  },

  async listSessions(): Promise<SavedSession[]> {
    try {
      return await apiFetch<SavedSession[]>('/sessions');
    } catch {
      return [];
    }
  },

  async logout(): Promise<void> {
    // Logout tears down owned runtimes server-side; allow the bounded
    // teardown (20 s cap) plus margin instead of the default 10 s.
    await apiFetch<void>('/logout', { method: 'POST' }, 30_000);
  },

  async getAgentStatus(): Promise<AgentStatus | null> {
    try {
      return await apiFetch<AgentStatus>('/agent/status');
    } catch {
      return null;
    }
  },

  async startAgent(cfg: AgentConfig): Promise<void> {
    await apiFetch<void>('/agent/start', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }, 25_000);
  },

  async stopAgent(): Promise<void> {
    await apiFetch<void>('/agent/stop', { method: 'POST' }, 25_000);
  },

  async restartAgent(cfg: AgentConfig): Promise<void> {
    await apiFetch<void>('/agent/restart', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }, 25_000);
  },

  async fetchModule(path: string, init?: ModuleFetchInit): Promise<Response> {
    const secret = getSecret();
    const headers: Record<string, string> = { ...(init?.headers || {}) };
    if (secret) {
      headers['Authorization'] = `Bearer ${secret}`;
    }
    // No timeout: a module operation may legitimately run long and stream a
    // large body. The caller owns cancellation through the passed signal.
    // Shared module pages pass surface-relative `/api/v1/modules/...` paths;
    // this server mounts its API at `/api`, so the path already carries the
    // prefix. Adding another `/api` would produce `/api/api/v1/...` and miss
    // every module route.
    return fetch(path, {
      method: init?.method || 'GET',
      headers,
      body: init?.body,
      signal: init?.signal,
    });
  },

  async fetchConsole(path: string, init?: RequestInit): Promise<Response> {
    const secret = getSecret();
    const headers: Record<string, string> = { ...(init?.headers as Record<string, string> | undefined) };
    if (secret) {
      headers['Authorization'] = `Bearer ${secret}`;
    }
    // Paths are relative to `/api/v1`. The local server serves the console
    // proxy under that prefix and forwards to the console with the saved
    // session. No timeout: Shell and Desktop streams stay open.
    return fetch(`/api/v1${path}`, {
      method: init?.method || 'GET',
      headers,
      body: init?.body,
      signal: init?.signal,
    });
  },

  async getConnectInstances(): Promise<ConnectStatus[]> {
    return apiFetch<ConnectStatus[]>('/connect/list');
  },

  async startConnect(name: string, cfg: ConnectConfig): Promise<void> {
    await apiFetch<void>('/connect/start', {
      method: 'POST',
      body: JSON.stringify({ name, ...cfg }),
    }, 25_000);
  },

  async stopConnect(name: string): Promise<void> {
    await apiFetch<void>(`/connect/stop/${encodeURIComponent(name)}`, { method: 'POST' }, 25_000);
  },

  async restartConnect(name: string, cfg: ConnectConfig): Promise<void> {
    await apiFetch<void>(`/connect/restart/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify(cfg),
    }, 25_000);
  },
};
