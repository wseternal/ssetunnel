import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Tooltip,
  Typography,
} from '@mui/material';
import KeyboardIcon from '@mui/icons-material/Keyboard';
import TerminalIcon from '@mui/icons-material/Terminal';
import { Terminal, type IDisposable } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { parseSSEEvents } from '../sse';
import type { ConsoleSurface, ConnectedAgent } from '../surface';

interface ShellTheme {
  label: string;
  background: string;
  foreground: string;
  cursor: string;
  selectionBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

const SHELL_THEMES: Record<string, ShellTheme> = {
  dark: {
    label: 'Dark',
    background: '#1e1e2e', foreground: '#cdd6f4', cursor: '#f5c2e7', selectionBackground: '#585b7066',
    black: '#45475a', red: '#f38ba8', green: '#a6e3a1', yellow: '#f9e2af',
    blue: '#89b4fa', magenta: '#f5c2e7', cyan: '#94e2d5', white: '#bac2de',
    brightBlack: '#585b70', brightRed: '#f38ba8', brightGreen: '#a6e3a1', brightYellow: '#f9e2af',
    brightBlue: '#89b4fa', brightMagenta: '#f5c2e7', brightCyan: '#94e2d5', brightWhite: '#a6adc8',
  },
  solarizedLight: {
    label: 'Solarized Light',
    background: '#fdf6e3', foreground: '#657b83', cursor: '#cb4b16', selectionBackground: '#eee8d5',
    black: '#073642', red: '#dc322f', green: '#859900', yellow: '#b58900',
    blue: '#268bd2', magenta: '#d33682', cyan: '#2aa198', white: '#eee8d5',
    brightBlack: '#002b36', brightRed: '#cb4b16', brightGreen: '#586e75', brightYellow: '#657b83',
    brightBlue: '#839496', brightMagenta: '#6c71c4', brightCyan: '#93a1a1', brightWhite: '#fdf6e3',
  },
};
const SHELL_THEME_KEYS = Object.keys(SHELL_THEMES);

// ShellDbg is a tiny diagnostic surface for the cloud-shell byte pipeline.
// Read it from the browser console as `window.__shellDbg` while a freeze is
// happening. It separates the three failure zones that look identical from
// the outside: bytes not arriving (frames/dataBytes flat while reads grow on
// heartbeats), bytes arriving but not rendering (dataBytes grows, writes
// lag), and input not leaving (keyPosts flat).
type ShellDbg = {
  connectedAt: number;
  reads: number;
  frames: number;
  dataBytes: number;
  writes: number;
  keyPosts: number;
  keyBytes: number;
  lastFrameAt: number;
  lastWriteAt: number;
  lastPostAt: number;
  // recent: last few term.write payloads, only recorded while
  // window.__shellDbgVerbose === true (plaintext terminal output).
  recent: string[];
};

// Shared decoder for the gated recent[] capture. Whole-buffer (non-stream)
// decodes are independent per call, so one instance avoids per-frame alloc.
const SHELL_DBG_DECODER = new TextDecoder();

function newShellDbg(): ShellDbg {
  return {
    connectedAt: 0, reads: 0, frames: 0, dataBytes: 0, writes: 0,
    keyPosts: 0, keyBytes: 0, lastFrameAt: 0, lastWriteAt: 0, lastPostAt: 0,
    recent: [],
  };
}

// Lazy accessor: keeps the current counters until a connect resets them.
function getShellDbg(): ShellDbg {
  const w = window as unknown as { __shellDbg?: ShellDbg };
  return (w.__shellDbg ??= newShellDbg());
}

// Called once per connection so counters describe a single stream rather
// than everything accumulated since page load.
function resetShellDbg(): ShellDbg {
  const dbg = newShellDbg();
  (window as unknown as { __shellDbg?: ShellDbg }).__shellDbg = dbg;
  return dbg;
}

// Opt-in verbose capture. Decoded output is plaintext and may hold secrets,
// so recent[] is recorded only when a developer sets
// window.__shellDbgVerbose = true during live triage. Off by default: no
// per-frame decode/stringify cost and no output retained on the global.
function shellDbgVerbose(): boolean {
  return (window as unknown as { __shellDbgVerbose?: boolean }).__shellDbgVerbose === true;
}

// A 409 usually means the attachment is OUR OWN previous connection, not a
// second tab: a page refresh or tab close does not cancel the old HTTP/1
// request, so the server keeps its writer until the next heartbeat write fails
// (default heartbeat 15 s + 30 s write deadline). Retry a few times spaced past
// that reap window to recover the refresh, then stop — a genuinely occupied
// session must not be polled forever.
const BUSY_RETRY_LIMIT = 3;
const BUSY_RETRY_DELAY_MS = 20_000;

interface CloudShellPageProps {
  api: ConsoleSurface;
  /**
   * True when the Shell tab is visible. The page stays mounted while hidden
   * so the xterm instance and SSE read loop survive tab switches. Keyboard
   * handlers run only when the tab is active.
   */
  active: boolean;
  agents: ConnectedAgent[];
}

export default function CloudShellPage({ api, active, agents }: CloudShellPageProps) {
  const [shellAgent, setShellAgent] = useState<string>('');
  const [shellConnected, setShellConnected] = useState(false);
  const [shellSessionId, setShellSessionId] = useState<string>('');
  const [shellReattached, setShellReattached] = useState(false);
  const [isShellFullscreen, setIsShellFullscreen] = useState(false);
  const [shellThemeKey, setShellThemeKey] = useState(() => {
    const stored = localStorage.getItem('shellTheme');
    return stored && stored in SHELL_THEMES ? stored : 'solarizedLight';
  });
  const termRef = useRef<HTMLDivElement>(null);
  const shellContainerRef = useRef<HTMLDivElement>(null);
  const shellPersistentIdRef = useRef<string>('');
  const shellAgentIDRef = useRef<string>(''); // tracks the agent for auto-reconnect after session death
  const xtermRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const shellAbortRef = useRef<AbortController | null>(null);
  const shellReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shellReconnectCountRef = useRef<number>(0);
  // Counts retries against a session the server reports as busy (409).
  const shellBusyRetryRef = useRef<number>(0);
  // Set by the watchdog when the stream went silent; the next connect
  // asks the server to evict the stale attachment (half-open SSE).
  const shellTakeoverRef = useRef<boolean>(false);
  const inputDisposableRef = useRef<IDisposable | null>(null);
  const resizeDisposableRef = useRef<IDisposable | null>(null);
  // Stable ref to the latest connectShell callback. Used by the
  // auto-reconnect setTimeout in connectShell's finally block so the
  // scheduled call always invokes the current closure (not the one
  // captured at scheduling time, which may hold stale state). This
  // avoids the self-referential useCallback anti-pattern where the
  // callback would have to be listed in its own dependency array.
  const connectShellRef = useRef<(agentID: string, reattachId?: string) => Promise<void>>(() => Promise.resolve());

  // Shell command palette state (own meta-tap gesture flags).
  const [shellPaletteOpen, setShellPaletteOpen] = useState(false);
  const shellMetaDownRef = useRef(false);
  const shellMetaOtherKeyRef = useRef(false);
  const shellPaletteOpenRef = useRef(false);
  useEffect(() => { shellPaletteOpenRef.current = shellPaletteOpen; }, [shellPaletteOpen]);

  // Agent logs dialog state (Show Agent Logs command palette action)
  const [agentLogsOpen, setAgentLogsOpen] = useState(false);
  const [agentLogsLines, setAgentLogsLines] = useState<string[]>([]);
  const [agentLogsLoading, setAgentLogsLoading] = useState(false);

  // Tracks the active prop for keyboard handlers without re-registering.
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);

  const fetchShellSessions = useCallback(async () => {
    try {
      const res = await api.fetch('/shell/sessions');
      if (res.ok) {
        const sessions = await res.json();
        return sessions || [];
      }
    } catch (e) {
      console.error(e);
    }
    return [];
  }, [api]);

  // --- Cloud Shell ---

  const disconnectShell = useCallback(async () => {
    // Clear reconnect state synchronously FIRST — before any await —
    // so a pending auto-reconnect timer callback reads empty refs and
    // bails instead of reconnecting during the DELETE request.
    const persistentId = shellPersistentIdRef.current;
    shellPersistentIdRef.current = '';
    shellAgentIDRef.current = '';
    if (shellReconnectTimerRef.current) {
      clearTimeout(shellReconnectTimerRef.current);
      shellReconnectTimerRef.current = null;
    }
    shellReconnectCountRef.current = 0;
    shellBusyRetryRef.current = 0;
    // Now terminate the persistent shell session on the server.
    // Await to prevent race where a fast reconnect creates a new session
    // that the still-in-flight DELETE would then kill.
    if (persistentId) {
      try {
        await api.fetch('/shell/sessions/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: persistentId }),
        });
      } catch { /* best-effort server cleanup */ }
    }
    if (shellAbortRef.current) {
      shellAbortRef.current.abort();
      shellAbortRef.current = null;
    }
    if (inputDisposableRef.current) {
      inputDisposableRef.current.dispose();
      inputDisposableRef.current = null;
    }
    if (resizeDisposableRef.current) {
      resizeDisposableRef.current.dispose();
      resizeDisposableRef.current = null;
    }
    if (xtermRef.current) {
      xtermRef.current.writeln('\r\n\x1b[33m[Disconnected]\x1b[0m');
    }
    setShellPaletteOpen(false);
    setShellConnected(false);
    setShellSessionId('');
    setShellReattached(false);
    shellTakeoverRef.current = false;
    fetchShellSessions();
  }, [api, fetchShellSessions]);

  const connectShell = useCallback(async (agentID: string, reattachId?: string) => {
    if (!agentID) return;
    setShellPaletteOpen(false); // defensive: ensure palette closed before new connection

    // Disconnect any existing shell first.
    if (shellAbortRef.current) {
      shellAbortRef.current.abort();
    }

    // If xterm exists but its DOM element is detached (Shell tab was unmounted),
    // dispose and recreate — otherwise output goes to an invisible orphaned node.
    if (xtermRef.current && termRef.current && !termRef.current.contains(xtermRef.current.element)) {
      xtermRef.current.dispose();
      xtermRef.current = null;
      fitAddonRef.current = null;
      delete (window as unknown as { __shellTerm?: Terminal }).__shellTerm;
    }

    // Initialize xterm if not already.
    if (!xtermRef.current && termRef.current) {
      const fitAddon = new FitAddon();
      const term = new Terminal({
        cursorBlink: true,
        fontSize: 14,
        fontFamily: '"JetBrains Mono", "Fira Code", "Cascadia Code", Menlo, Monaco, monospace',
        theme: SHELL_THEMES[shellThemeKey],
        allowTransparency: false,
        scrollback: 5000,
      });
      term.loadAddon(fitAddon);
      term.open(termRef.current);
      fitAddon.fit();
      xtermRef.current = term;
      fitAddonRef.current = fitAddon;
      // Debug handle: lets the console compare xterm's parsed buffer against
      // the painted screen during a freeze (see window.__shellDbg).
      (window as unknown as { __shellTerm?: Terminal }).__shellTerm = term;
    }

    const term = xtermRef.current!;

    // If no explicit reattachId, check for existing sessions for this agent.
    let effectiveReattachId = reattachId;
    if (!effectiveReattachId) {
      const sessions = await fetchShellSessions();
      if (sessions) {
        const existing = (sessions as { id: string; agent_id: string }[]).find(
          (s: { agent_id: string }) => s.agent_id === agentID
        );
        if (existing) {
          effectiveReattachId = existing.id;
        }
      }
    }

    if (effectiveReattachId) {
      term.clear();
      term.writeln('\x1b[36m[Reattaching to existing session...]\x1b[0m');
      setShellReattached(true);
    } else {
      term.clear();
      term.writeln('\x1b[36m[Connecting to ' + agentID + '...]\x1b[0m');
      setShellReattached(false);
    }

    const abort = new AbortController();
    shellAbortRef.current = abort;
    // Track the agent ID for auto-reconnect after session death.
    // Cleared by disconnectShell (explicit user action) so auto-
    // reconnect does not fire when the user intentionally disconnects.
    shellAgentIDRef.current = agentID;
    // Flag raised by the reader loop (or its catch) when the stream
    // ends unexpectedly. Consulted in the finally block to decide
    // between auto-reconnect and full cleanup.
    let shouldAutoReconnect = false;
    // SSE liveness watchdog: detects half-open connections where the
    // server can no longer deliver data or an error (laptop sleep,
    // NAT/proxy state drop). Cleared first in the finally block.
    let stallWatchdog: ReturnType<typeof setInterval> | null = null;

    // Generate a random connect session ID.
    const sid = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map(b => b.toString(16).padStart(2, '0')).join('');
    setShellSessionId(sid);

    // Build SSE URL — auth via Authorization header (not query param).
    let sseURL = `/shell/connect?id=${encodeURIComponent(sid)}&agent=${encodeURIComponent(agentID)}`;
    if (shellTakeoverRef.current) {
      // The previous stream went silent; evict its stale server-side
      // attachment (a half-open SSE may never deliver a FIN/RST).
      sseURL += '&takeover=1';
      shellTakeoverRef.current = false;
    }
    if (effectiveReattachId) {
      sseURL += `&reattach=${encodeURIComponent(effectiveReattachId)}`;
    }

    // Set up input handler: send keystrokes via POST with single-flight
    // serialization. The first keystroke fires a POST immediately (no
    // frame-rate coupling — critical for TUI apps like vim whose
    // full-screen redraws saturate the rendering pipeline and delay
    // requestAnimationFrame callbacks). While a POST is in flight,
    // subsequent keystrokes accumulate in a local buffer and are flushed
    // as one POST when the in-flight request completes. This avoids both
    // connection-pool saturation (at most one input POST in flight) and
    // the frame-rate latency that previously caused vim to appear hung.
    //
    // Input interception removed: the previous implementation parsed
    // Ctrl-D / `exit` / `logout` out of the raw PTY byte stream and
    // triggered a disconnect. Ctrl-D is vim's half-page-down key; `exit`
    // typed inside psql or nested SSH is legitimate input. The UI has
    // explicit disconnect affordances; raw PTY bytes belong to the
    // remote shell, not the browser.
    // Closed-over local state (not a React ref): scoped to this connection,
    // so each reconnect gets a fresh sender with no stale queue.
    let pending = '';
    let inFlight = false;
    // Per-POST timeout: if the upload hangs (half-open TCP, server
    // gone silent), fail fast and auto-reconnect instead of leaving
    // inFlight=true forever and silently dropping subsequent keystrokes.
    const INPUT_POST_TIMEOUT = 10_000;
    const flush = async () => {
      if (inFlight) {
        // A POST is already running; its `while (pending)` loop will pick
        // up whatever this call just appended. Single-flight invariant.
        return;
      }
      // Drain whatever has accumulated, looping to pick up anything that
      // lands while each POST is in flight. Single-flight invariant: at
      // most one in-flight input POST at any moment.
      while (pending) {
        const data = pending;
        pending = '';
        inFlight = true;
        let sendFailed = false;
        // Arm a hard timeout that aborts the entire connection on POST
        // hang. Aborting the outer controller kills both the POST and
        // the SSE reader loop, which drops us into the auto-reconnect
        // path in the finally block.
        const timer = setTimeout(() => {
          if (!abort.signal.aborted) {
            term.writeln('\x1b[31m[Input send timeout]\x1b[0m');
            abort.abort();
          }
        }, INPUT_POST_TIMEOUT);
        try {
          const resp = await api.fetch('/shell/connect-up', {
            method: 'POST',
            headers: { 'X-SSET-Session': sid },
            body: data,
            signal: abort.signal,
          });
          clearTimeout(timer);
          if (!resp.ok && !abort.signal.aborted) {
            term.writeln(`\x1b[31m[Input send error: ${resp.status}]\x1b[0m`);
            sendFailed = true;
          }
        } catch (e) {
          clearTimeout(timer);
          if (!abort.signal.aborted) {
            term.writeln('\x1b[31m[Send network error]\x1b[0m');
            sendFailed = true;
          }
        } finally {
          inFlight = false;
        }
        // If the POST failed, the server session is likely stale.
        // Abort the connection so the reader loop below triggers
        // auto-reconnect rather than silently dropping bytes (which
        // would permanently desync a TUI mid-escape-sequence).
        if (sendFailed && !abort.signal.aborted) {
          abort.abort();
          return;
        }
        // Bail out of the flush loop if the connection was aborted
        // (either by our timeout or by the reader loop detecting
        // stream death). Continuing would re-enqueue into `pending`
        // that nobody will flush.
        if (abort.signal.aborted) return;
        // If more input landed during the POST, `pending` is non-empty and
        // the loop sends it next; otherwise it drains and exits.
      }
    };
    const sendInput = (data: string) => {
      const d = getShellDbg();
      d.keyPosts++;
      d.keyBytes += data.length;
      d.lastPostAt = Date.now();
      pending += data;
      void flush();
    };

    // Dispose previous handler if any (e.g., from a prior connection that wasn't cleaned up).
    if (inputDisposableRef.current) {
      inputDisposableRef.current.dispose();
    }
    const inputDisposable = term.onData(sendInput);
    inputDisposableRef.current = inputDisposable;

    // Schedule one reconnect attempt. The agent ID is read inside the callback
    // (N3): if disconnectShell cleared it since scheduling, bail out instead of
    // reconnecting a shell the user explicitly disconnected. Shared by the
    // backoff path and the busy-session retry.
    const scheduleReconnect = (delay: number) => {
      shellReconnectTimerRef.current = setTimeout(() => {
        shellReconnectTimerRef.current = null;
        const agent = shellAgentIDRef.current;
        if (!agent) return;
        connectShellRef.current(agent).catch(() => {
          if (xtermRef.current) {
            xtermRef.current.writeln('\x1b[31m[Reconnect failed]\x1b[0m');
          }
          setShellConnected(false);
          shellAgentIDRef.current = '';
        });
      }, delay);
    };

    // Start SSE stream using fetch (ReadableStream) for full header control.
    try {
      let resp = await api.fetch(sseURL, {
        signal: abort.signal,
      });

      // 404 reattach fallback: session expired between listing and connect.
      // Clear reattach ID, rebuild URL, and retry once as a fresh connection.
      if (!resp.ok && resp.status === 404 && effectiveReattachId) {
        term.writeln('\x1b[33m[Previous session expired, creating new session...]\x1b[0m');
        effectiveReattachId = '';
        setShellReattached(false);
        sseURL = `/shell/connect?id=${encodeURIComponent(sid)}&agent=${encodeURIComponent(agentID)}`;
        resp = await api.fetch(sseURL, {
          signal: abort.signal,
        });
      }

      // The server refuses a session that already has a writer, before starting
      // the stream, so this is an explicit "busy" rather than the empty 200 the
      // browser used to read as a dropped connection.
      if (resp.status === 409) {
        const tries = ++shellBusyRetryRef.current;
        inputDisposable.dispose();
        if (tries > BUSY_RETRY_LIMIT) {
          term.writeln('\x1b[33m[This session is open in another tab — close it there first]\x1b[0m');
          setShellConnected(false);
          return;
        }
        term.writeln(`\x1b[33m[Session busy, retrying ${tries}/${BUSY_RETRY_LIMIT}...]\x1b[0m`);
        scheduleReconnect(BUSY_RETRY_DELAY_MS);
        return;
      }

      if (!resp.ok) {
        const errText = await resp.text();
        term.writeln(`\x1b[31m[Error: ${resp.status} ${errText}]\x1b[0m`);
        setShellConnected(false);
        inputDisposable.dispose();
        return;
      }
      shellBusyRetryRef.current = 0;

      // Read the persistent session ID from the response header.
      const persistentId = resp.headers.get('X-SSET-Shell-Session') || '';
      shellPersistentIdRef.current = persistentId;

      setShellConnected(true);
      if (effectiveReattachId) {
        term.writeln('\x1b[32m[Reattached — scrollback restored]\x1b[0m\r\n');
      } else {
        term.writeln('\x1b[32m[Connected]\x1b[0m\r\n');
      }
      term.focus();

      // Set up resize handler: forward xterm.js dimensions to the PTY.
      if (resizeDisposableRef.current) {
        resizeDisposableRef.current.dispose();
      }
      const sendResize = (cols: number, rows: number) => {
        api.fetch('/shell/resize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: sid, cols, rows }),
          signal: abort.signal,
        }).catch((e) => console.warn('[shell] resize POST failed:', e));
      };
      resizeDisposableRef.current = term.onResize(({ cols, rows }) => sendResize(cols, rows));
      // Send initial size so the PTY matches xterm.js from the start.
      sendResize(term.cols, term.rows);

      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      // Heartbeats arrive every X-SSET-Heartbeat-Ms (15 s default); every
      // successful read counts as liveness. After four missed heartbeats
      // (or 60 s minimum), abort into the normal reconnect + ring-replay
      // path instead of waiting forever on a silent stream.
      const heartbeatMs = Number(resp.headers.get('X-SSET-Heartbeat-Ms')) || 15_000;
      const stallMs = Math.max(60_000, heartbeatMs * 4);
      // A connection that has been continuously up for one heartbeat interval
      // is working; only then is it safe to forget past reconnect failures.
      const stableAfterMs = Math.max(15_000, heartbeatMs);
      let lastByteAt = Date.now();
      // Anchored at stream start, NOT at the last byte: heartbeats alone must
      // not be able to satisfy the stability window.
      const streamStartedAt = lastByteAt;

      const dbg = resetShellDbg();
      dbg.connectedAt = Date.now();
      stallWatchdog = setInterval(() => {
        if (abort.signal.aborted) return;
        if (Date.now() - lastByteAt < stallMs) return;
        shouldAutoReconnect = true;
        shellTakeoverRef.current = true;
        term.writeln('\r\n\x1b[33m[Output stalled — reconnecting...]\x1b[0m');
        abort.abort();
      }, 10_000);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        dbg.reads++;
        lastByteAt = Date.now();
        // Forget past reconnect failures only once THIS connection has stayed
        // up for a full stability window. The old rule reset the counter on
        // every read — heartbeats included — so a flapping session that died
        // after receiving a single byte reset backoff each cycle and never
        // climbed past its first ~1 s delay.
        if (shellReconnectCountRef.current > 0 && Date.now() - streamStartedAt >= stableAfterMs) {
          shellReconnectCountRef.current = 0;
        }
        buffer += decoder.decode(value, { stream: true });

        // Process complete SSE events.
        const { events, remaining } = parseSSEEvents(buffer);
        buffer = remaining;

        for (const evt of events) {
          // Server-side death signal: the backing session died while
          // attached (agent disconnect, stream error, explicit kill).
          // The server now terminates the SSE response deliberately
          // (F1 fix) instead of orphaning it forever; honor that
          // signal by breaking into the auto-reconnect path.
          if (evt.type === 'closed') {
            shouldAutoReconnect = true;
            term.writeln('\r\n\x1b[33m[Session ended — reconnecting...]\x1b[0m');
            break;
          }
          if (evt.data === '') continue; // heartbeat (untyped empty frame)
          // Decode base64 data (SSE frames contain base64-encoded binary data).
          // Convert to Uint8Array to preserve all byte values — passing a JS
          // string to term.write() causes UTF-8 re-encoding which corrupts
          // bytes > 127 (e.g. ANSI 256-color, UTF-8 shell output).
          try {
            const binary = atob(evt.data);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
              bytes[i] = binary.charCodeAt(i);
            }
            dbg.frames++;
            dbg.dataBytes += bytes.length;
            dbg.lastFrameAt = Date.now();
            term.write(bytes);
            dbg.writes++;
            dbg.lastWriteAt = Date.now();
            if (shellDbgVerbose()) {
              dbg.recent.push(`${bytes.length}b ${JSON.stringify(SHELL_DBG_DECODER.decode(bytes)).slice(0, 80)}`);
              if (dbg.recent.length > 12) dbg.recent.shift();
            }
          } catch {
            // If not valid base64, write as plain text (fallback).
            term.write(evt.data);
          }
        }
        if (shouldAutoReconnect) break;
      }

      // Stream ended without a closed event — either server-side
      // abort (handler returned for another reason) or the HTTP
      // response terminated cleanly. Auto-reconnect defensively:
      // if the user did not initiate the disconnect, treat stream
      // end as a recoverable failure.
      if (!shouldAutoReconnect && !abort.signal.aborted) {
        shouldAutoReconnect = true;
        term.writeln('\r\n\x1b[33m[Connection closed — reconnecting...]\x1b[0m');
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        shouldAutoReconnect = true;
        term.writeln(`\r\n\x1b[31m[Connection error: ${e} — reconnecting...]\x1b[0m`);
      }
    } finally {
      if (stallWatchdog !== null) {
        clearInterval(stallWatchdog);
        stallWatchdog = null;
      }
      if (inputDisposableRef.current) {
        inputDisposableRef.current.dispose();
        inputDisposableRef.current = null;
      }
      if (resizeDisposableRef.current) {
        resizeDisposableRef.current.dispose();
        resizeDisposableRef.current = null;
      }
      if (shellAbortRef.current === abort) shellAbortRef.current = null;

      if (shouldAutoReconnect) {
        // Auto-reconnect path: keep shellConnected=true so the UI
        // does not flash "disconnected" during reattach.
        // Exponential backoff with jitter (W3): 1s → 2s → 4s → 30s cap.
        // Max 10 attempts before giving up.
        const attempt = shellReconnectCountRef.current;
        shellReconnectCountRef.current = attempt + 1;
        if (attempt >= 10) {
          if (xtermRef.current) {
            xtermRef.current.writeln('\x1b[31m[Reconnect failed after 10 attempts — giving up]\x1b[0m');
          }
          setShellPaletteOpen(false);
          setShellConnected(false);
          setShellSessionId('');
                shellPersistentIdRef.current = '';
          shellAgentIDRef.current = '';
          shellReconnectCountRef.current = 0;
          fetchShellSessions();
        } else {
          scheduleReconnect(Math.min(1000 * Math.pow(2, attempt), 30000) + Math.random() * 500);
        }
      } else {
        // No retry: either the user disconnected (disconnectShell clears these
        // refs) or the request failed with a status the client deliberately does
        // not retry, such as a server error above.
        setShellPaletteOpen(false);
        setShellConnected(false);
        setShellSessionId('');
            shellPersistentIdRef.current = '';
        fetchShellSessions();
      }
    }
  }, [api, fetchShellSessions, shellThemeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  connectShellRef.current = connectShell;

  const toggleShellFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      shellContainerRef.current?.requestFullscreen().catch(() => {});
    }
  }, []);

  // Sync fullscreen state with the browser Fullscreen API.
  useEffect(() => {
    const handler = () => {
      setIsShellFullscreen(document.fullscreenElement === shellContainerRef.current);
    };
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Re-fit xterm terminal when shell fullscreen toggles (container height changes).
  useEffect(() => {
    if (xtermRef.current && fitAddonRef.current) {
      const timer = setTimeout(() => fitAddonRef.current?.fit(), 50);
      return () => clearTimeout(timer);
    }
  }, [isShellFullscreen]);

  // Sync xterm theme when shell theme changes.
  useEffect(() => {
    if (xtermRef.current) {
      xtermRef.current.options.theme = SHELL_THEMES[shellThemeKey];
    }
    localStorage.setItem('shellTheme', shellThemeKey);
  }, [shellThemeKey]);

  const cycleShellTheme = useCallback(() => {
    setShellThemeKey((prev) => {
      const idx = SHELL_THEME_KEYS.indexOf(prev);
      return SHELL_THEME_KEYS[(idx + 1) % SHELL_THEME_KEYS.length];
    });
  }, []);

  // Fetch agent logs from the control channel via the API.
  const fetchAgentLogs = useCallback(async () => {
    if (!shellAgent) return;
    setAgentLogsLoading(true);
    setAgentLogsLines([]);
    setAgentLogsOpen(true);
    try {
      const res = await api.fetch(
        `/agent-logs?agent_id=${encodeURIComponent(shellAgent)}&lines=100`,
      );
      if (res.ok) {
        const data = await res.json();
        setAgentLogsLines(data.lines || []);
      } else {
        setAgentLogsLines([`Error: ${res.status} ${res.statusText}`]);
      }
    } catch (e) {
      setAgentLogsLines([`Fetch failed: ${e}`]);
    } finally {
      setAgentLogsLoading(false);
    }
  }, [api, shellAgent]);

  // Shell command palette action handler
  const handleShellPaletteAction = useCallback((actionId: string) => {
    if (!shellConnected) return; // guard against double-disconnect
    setShellPaletteOpen(false);
    console.debug('[shell-palette] action:', actionId);
    switch (actionId) {
      case 'toggle-theme': cycleShellTheme(); break;
      case 'toggle-fullscreen': toggleShellFullscreen(); break;
      case 'agent-logs': fetchAgentLogs(); break;
      case 'disconnect': disconnectShell(); break;
    }
  }, [cycleShellTheme, toggleShellFullscreen, fetchAgentLogs, disconnectShell, shellConnected]);

  // Shell command palette keyboard handler.
  // Registered in capture phase on window so it fires BEFORE xterm.js's
  // capture-phase keydown listener on its hidden textarea. xterm calls
  // stopPropagation() on modifier keys (Meta, Ctrl), which blocks our
  // bubble-phase listeners on window from ever seeing the event. By using
  // capture phase here, we intercept meta/palette keys early and call
  // stopPropagation() to also prevent xterm from processing them.
  // The palette uses a "tap" gesture: it toggles on meta keyup only if no
  // other key was pressed during the hold, allowing system shortcuts like
  // Cmd+C / Cmd+V to pass through to the browser.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Only handle when the shell tab is visible (prevents conflict with
      // the desktop handler when both pages are mounted).
      if (!activeRef.current || !shellConnected) return;

      // Command palette: meta key tap detection (Cmd on macOS, Ctrl on non-Mac).
      // Palette toggles on keyup ONLY if no other key was pressed during the hold.
      // This allows system shortcuts (Cmd+C, Cmd+V, etc.) to pass through to the browser.
      const isMac = navigator.platform.includes('Mac');
      const isMetaKey = e.key === 'Meta' || (e.key === 'Control' && !isMac);
      if (isMetaKey) {
        e.preventDefault();
        e.stopPropagation(); // prevent xterm from receiving the meta key
        if (!shellMetaDownRef.current) {
          shellMetaDownRef.current = true;
          shellMetaOtherKeyRef.current = false;
        }
        return;
      }

      if (shellPaletteOpenRef.current) {
        e.preventDefault();
        e.stopPropagation(); // prevent xterm from processing palette shortcuts
        // A chord pressed inside the palette is still a chord: mark the hold as
        // non-tap so the meta keyup does not close the palette (Cmd+C copies).
        shellMetaOtherKeyRef.current = true;
        if (e.key === 'Escape') {
          setShellPaletteOpen(false);
          return;
        }
        switch (e.key.toLowerCase()) {
          case 't': handleShellPaletteAction('toggle-theme'); return;
          case 'f': handleShellPaletteAction('toggle-fullscreen'); return;
          case 'l': handleShellPaletteAction('agent-logs'); return;
          case 'q': handleShellPaletteAction('disconnect'); return;
        }
        return;
      }

      // Meta held but palette closed: mark as non-tap and let the event
      // propagate to xterm / browser normally (Cmd+C → browser copy, etc.).
      if (shellMetaDownRef.current) {
        shellMetaOtherKeyRef.current = true;
        return;
      }
      // Non-meta, non-palette keys: let the event propagate to xterm normally.
    };

    const keyUpHandler = (e: KeyboardEvent) => {
      const isMac = navigator.platform.includes('Mac');
      if (e.key === 'Meta' || (e.key === 'Control' && !isMac)) {
        // Close this panel's own gesture first: a hold released after a tab
        // switch must not leave the flags set and swallow the next tap.
        const isTap = shellMetaDownRef.current && !shellMetaOtherKeyRef.current;
        shellMetaDownRef.current = false;
        shellMetaOtherKeyRef.current = false;
        // Own only gestures started in this panel: a keyup for a meta keydown
        // seen by the desktop handler (or before this tab was active) must not
        // toggle the shell palette.
        if (!activeRef.current || !shellConnected) return;
        if (isTap) {
          setShellPaletteOpen(prev => !prev);
        }
      }
    };

    // Capture phase: fires before xterm's capture listener on the textarea.
    window.addEventListener('keydown', handler, true);
    window.addEventListener('keyup', keyUpHandler, true);
    return () => {
      window.removeEventListener('keydown', handler, true);
      window.removeEventListener('keyup', keyUpHandler, true);
      shellMetaDownRef.current = false;
      shellMetaOtherKeyRef.current = false;
    };
  }, [shellConnected, handleShellPaletteAction]);

  // Close shell palette when switching tabs (prevents stale palette state)
  useEffect(() => { setShellPaletteOpen(false); }, [active]);

  // Cleanup xterm and shell connection on unmount.
  useEffect(() => {
    return () => {
      if (shellAbortRef.current) shellAbortRef.current.abort();
      if (shellReconnectTimerRef.current) clearTimeout(shellReconnectTimerRef.current);
      if (xtermRef.current) {
        xtermRef.current.dispose();
        xtermRef.current = null;
        delete (window as unknown as { __shellTerm?: Terminal }).__shellTerm;
      }
    };
  }, []);

  // Refit terminal on window resize.
  useEffect(() => {
    const onResize = () => { if (fitAddonRef.current) fitAddonRef.current.fit(); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <Box sx={{ display: active ? 'block' : 'none' }}>
      <Box sx={{ mb: 3, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Typography variant="h5">Cloud Shell</Typography>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <FormControl size="small" sx={{ minWidth: 180 }}>
            <InputLabel>Agent</InputLabel>
            <Select
              value={shellAgent}
              label="Agent"
              onChange={(e) => setShellAgent(e.target.value)}
              disabled={shellConnected}
            >
              {agents.map((ca) => (
                <MenuItem key={ca.agent_id} value={ca.agent_id}>{ca.agent_id}</MenuItem>
              ))}
            </Select>
          </FormControl>
          {shellConnected ? (
            <Button variant="outlined" color="warning" onClick={disconnectShell} tabIndex={-1}>
              Disconnect
            </Button>
          ) : (
            <Button
              variant="contained"
              startIcon={<TerminalIcon />}
              onClick={() => connectShell(shellAgent)}
              disabled={!shellAgent}
              tabIndex={-1}
            >
              Connect
            </Button>
          )}
          {shellConnected && (
            <Tooltip title={`Press ${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} to open command palette`}>
              <IconButton
                size="small"
                onClick={() => setShellPaletteOpen(true)}
                tabIndex={-1}
              >
                <KeyboardIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>
      {agents.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>No agents connected. Start an agent to use the cloud shell.</Alert>
      )}
      <Paper
        ref={shellContainerRef}
        elevation={0}
        sx={{
          bgcolor: SHELL_THEMES[shellThemeKey].background,
          border: 'none',
          p: 0.5,
          borderRadius: 2,
          minHeight: 400,
          '& .xterm': { p: 1 },
          '& .xterm-viewport': { borderRadius: 1, bgcolor: SHELL_THEMES[shellThemeKey].background },
          ...(isShellFullscreen && { height: '100vh', borderRadius: 0 }),
        }}
      >
        <div ref={termRef} style={{ height: isShellFullscreen ? 'calc(100vh - 16px)' : 450 }} />
      </Paper>
      {active && shellConnected && (
        <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
          Session: {shellSessionId} | Agent: {shellAgent}{shellReattached ? ' (reattached)' : ''}
        </Typography>
      )}
      {/* Shell command palette overlay */}
      {shellPaletteOpen && shellConnected && (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: 'rgba(0, 0, 0, 0.5)',
          }}
          onClick={() => setShellPaletteOpen(false)}
        >
          <Paper
            elevation={8}
            sx={{
              minWidth: 260,
              borderRadius: 2,
              overflow: 'hidden',
              bgcolor: 'background.paper',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <Box sx={{ px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
              <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 1.5 }}>
                Command Palette
              </Typography>
            </Box>
            {[
              { id: 'toggle-theme', label: 'Toggle Theme', shortcut: 'T' },
              { id: 'toggle-fullscreen', label: 'Toggle Fullscreen', shortcut: 'F' },
              { id: 'agent-logs', label: 'Show Agent Logs', shortcut: 'L' },
              { id: 'disconnect', label: 'Disconnect', shortcut: 'Q' },
            ].map((item) => (
              <Box
                key={item.id}
                onClick={() => handleShellPaletteAction(item.id)}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  px: 2,
                  py: 1.25,
                  cursor: 'pointer',
                  '&:hover': { bgcolor: 'action.hover' },
                  transition: 'background-color 0.1s',
                }}
              >
                <Typography variant="body2">{item.label}</Typography>
                <Chip
                  label={item.shortcut}
                  size="small"
                  sx={{
                    fontFamily: 'monospace',
                    fontWeight: 600,
                    minWidth: 28,
                    height: 22,
                    fontSize: '0.75rem',
                  }}
                />
              </Box>
            ))}
            <Box sx={{ px: 2, py: 1, borderTop: 1, borderColor: 'divider' }}>
              <Typography variant="caption" color="text.secondary">
                Press <strong>Esc</strong> to close • <strong>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}</strong> to toggle
              </Typography>
            </Box>
          </Paper>
        </Box>
      )}

      {/* Agent logs dialog overlay */}
      {agentLogsOpen && (
        <Box
          sx={{
            position: 'fixed',
            inset: 0,
            zIndex: 1300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: 'rgba(0, 0, 0, 0.5)',
          }}
          onClick={() => setAgentLogsOpen(false)}
        >
          <Paper
            elevation={12}
            sx={{
              width: '80%',
              maxWidth: 900,
              maxHeight: '80vh',
              display: 'flex',
              flexDirection: 'column',
              borderRadius: 2,
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Box>
                <Typography variant="subtitle2">Agent Logs</Typography>
                <Typography variant="caption" color="text.secondary">
                  {shellAgent} — {agentLogsLines.length} lines
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <IconButton
                  size="small"
                  onClick={fetchAgentLogs}
                  disabled={agentLogsLoading}
                  title="Refresh"
                >
                  <span style={{ fontSize: 18 }}>↻</span>
                </IconButton>
                <IconButton size="small" onClick={() => setAgentLogsOpen(false)} title="Close">
                  <span style={{ fontSize: 18 }}>×</span>
                </IconButton>
              </Box>
            </Box>
            <Box
              sx={{
                flex: 1,
                overflow: 'auto',
                bgcolor: 'grey.900',
                px: 2,
                py: 1.5,
                fontFamily: 'monospace',
                fontSize: '0.75rem',
                lineHeight: 1.6,
                color: 'grey.100',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-all',
              }}
            >
              {agentLogsLoading ? (
                <Typography variant="body2" color="grey.400" sx={{ fontFamily: 'monospace' }}>
                  Loading...
                </Typography>
              ) : agentLogsLines.length === 0 ? (
                <Typography variant="body2" color="grey.400" sx={{ fontFamily: 'monospace' }}>
                  No log lines available.
                </Typography>
              ) : (
                agentLogsLines.map((line, i) => (
                  <Box key={i} component="div">{line}</Box>
                ))
              )}
            </Box>
          </Paper>
        </Box>
      )}
    </Box>
  );
}