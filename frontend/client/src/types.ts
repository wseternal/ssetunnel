// Transport-neutral workflow contract for the ssetunnel client.
// HTTP bridge implements this interface.
// Pages contain no transport-specific logic.

export interface SessionDTO {
  username: string;
  role: string;
  tunnel_url: string;
  expires_at: string;
  warning?: string;
}

export interface SavedSession {
  server_url: string;
  console_url: string;
  username?: string;
}

export interface AgentStatus {
  running: boolean;
  external?: boolean;
  pid?: number;
  server_url: string;
  target: string;
  agent_id: string;
  batch_size: number;
  concurrency: number;
  compress: boolean;
  error?: string;
  /** Loopback module API the running agent published, e.g. http://127.0.0.1:54321. */
  module_api_url?: string;
}

export interface ConnectStatus {
  name: string;
  local_addr: string;
  server_url: string;
  agent_id: string;
  target: string;
  running: boolean;
  error?: string;
}

// Module surface fetcher: paths are relative to `/api/v1/modules/...`. A
// dedicated method keeps module traffic (which may stream large bodies) out of
// the JSON helpers while pages stay free of transport details.
export interface ModuleFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface Bridge {
  login(server: string, tunnelServer: string, username: string, password: string, totpCode: string): Promise<SessionDTO>;
  checkTOTPRequired(server: string, username: string): Promise<boolean>;
  getSession(): Promise<SessionDTO | null>;
  listSessions(): Promise<SavedSession[]>;
  logout(): Promise<void>;

  getAgentStatus(): Promise<AgentStatus | null>;
  startAgent(cfg: AgentConfig): Promise<void>;
  stopAgent(): Promise<void>;
  restartAgent(cfg: AgentConfig): Promise<void>;

  /** Fetches a module surface path; the adapter attaches its own credentials. */
  fetchModule(path: string, init?: ModuleFetchInit): Promise<Response>;

  /**
   * Fetches a console API path relative to `/api/v1` (for example
   * `/shell/connect?...`). The local server forwards to the console API with
   * the saved session token; the adapter attaches its own credentials.
   */
  fetchConsole(path: string, init?: RequestInit): Promise<Response>;

  getConnectInstances(): Promise<ConnectStatus[]>;
  startConnect(name: string, cfg: ConnectConfig): Promise<void>;
  stopConnect(name: string): Promise<void>;
  restartConnect(name: string, cfg: ConnectConfig): Promise<void>;
}

export interface AgentConfig {
  server_url: string;
  target: string;
  agent_id: string;
  batch_size: number;
  concurrency: number;
  compress: boolean;
  no_auto_tune: boolean;
  verbose: boolean;
}

export interface ConnectConfig {
  server_url: string;
  agent_id: string;
  target: string;
  local: string;
  batch_size: number;
}
