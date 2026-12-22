import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Slider,
  Tooltip,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DesktopWindowsIcon from '@mui/icons-material/DesktopWindows';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import { parseSSEEvents } from '../sse';
import type { ConsoleSurface, ConnectedAgent } from '../surface';

const MAGNIFIER_ZOOM = 3;
const MAGNIFIER_SIZE = 180;
const MAX_DESKTOP_LOGS = 200;

interface DesktopLogEntry {
  ts: string;
  sev: 'info' | 'warn' | 'error';
  src: 'agent' | 'server';
  msg: string;
}

interface DesktopMetricSnapshot {
  throughput_up_p50_bps: number;
  throughput_dn_p50_bps: number;
  latency_p50_ms: number;
  latency_p95_ms: number;
  error_rate: number;
  active_conns: number;
}

interface DesktopAgentMetrics {
  agent_id: string;
  snapshot: DesktopMetricSnapshot;
}

// Format an InputAck into a brief human-readable tooltip label.
function formatInputAckLabel(ack: { type?: string; detail?: string }): string {
  const t = ack.type ?? '';
  const d = ack.detail ?? '';
  switch (t) {
    case 'mouse_click': return d ? `Click ${d}` : 'Click';
    case 'mouse_scroll': return d ? `Scroll ${d}` : 'Scroll';
    case 'mouse_move': return '';
    case 'key_tap': return d ? `Key ${d}` : 'Key tap';
    case 'key_toggle': return d ? `Toggle ${d}` : 'Toggle';
    case 'type_text': return d ? `Type "${d}"` : 'Type';
    case 'mouse_drag': return d ? `Drag ${d}` : 'Drag';
    case 'refresh_screenshot': return '⟳ Refreshing…';
    case 'start_streaming': return '▶ Streaming started';
    case 'stop_streaming': return '⏹ Streaming stopped';
    case 'set_max_fps': return d ? `⚡ FPS → ${d}` : 'FPS changed';
    default: return t;
  }
}

interface RemoteDesktopPageProps {
  api: ConsoleSurface;
  agents: ConnectedAgent[];
  active: boolean;
}

/**
 * Remote Desktop page. Callers keep it mounted and toggle `active` so the
 * remote session and screen state survive tab switches; keyboard and palette
 * handling are gated on `active`. Unmount cleanup aborts the SSE stream.
 */
export default function RemoteDesktopPage({ api, agents, active }: RemoteDesktopPageProps) {
  const theme = useTheme();
  const [desktopAgent, setDesktopAgent] = useState<string>('');
  const [desktopConnected, setDesktopConnected] = useState(false);
  const [desktopSessionId, setDesktopSessionId] = useState<string>('');
  const [screenWidth, setScreenWidth] = useState<number>(0);
  const [screenHeight, setScreenHeight] = useState<number>(0);
  const screenWidthRef = useRef<number>(0);
  const screenHeightRef = useRef<number>(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const desktopAbortRef = useRef<AbortController | null>(null);
  const desktopImgRef = useRef<HTMLImageElement | null>(null);
  const desktopContainerRef = useRef<HTMLDivElement | null>(null);
  const desktopMouseMoveRef = useRef<number>(0); // throttle: last mouse_move timestamp
  const [desktopMetrics, setDesktopMetrics] = useState<DesktopMetricSnapshot | null>(null);
  const [error, setError] = useState('');

  // Command palette state.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const desktopMetaDownRef = useRef(false);
  const desktopMetaOtherKeyRef = useRef(false); // non-meta key pressed during the current meta hold
  const paletteOpenRef = useRef(false);

  // Keep paletteOpenRef in sync so the keyboard handler can read
  // palette state without re-attaching listeners on every toggle.
  useEffect(() => { paletteOpenRef.current = paletteOpen; }, [paletteOpen]);

  // Tracks the active prop for keyboard handlers without re-registering.
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);

  // Desktop streaming state (per-connection, reset on disconnect).
  const [desktopStreaming, setDesktopStreaming] = useState(false);
  const desktopStreamingRef = useRef(false);
  useEffect(() => { desktopStreamingRef.current = desktopStreaming; }, [desktopStreaming]);

  // FPS measurement (client-side: count screenshot data frames per second).
  const [desktopFps, setDesktopFps] = useState<number>(0);
  const desktopFrameTimesRef = useRef<number[]>([]);
  const desktopFpsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Max FPS (target cap synced from agent via fps SSE event or slider adjustment).
  const [desktopMaxFps, setDesktopMaxFps] = useState<number>(1);
  const [desktopQueue, setDesktopQueue] = useState<number>(0);

  // Text editor state (Send Text command palette action)
  const [textEditorOpen, setTextEditorOpen] = useState(false);
  const [textEditorContent, setTextEditorContent] = useState('');

  // Magnifier lens state
  const [magnifierOn, setMagnifierOn] = useState(false);
  const magnifierPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const magnifierRafRef = useRef<number>(0);
  const magnifierLensRef = useRef<HTMLDivElement | null>(null);
  const magnifierLastSrcRef = useRef<string>('');
  const [desktopLogs, setDesktopLogs] = useState<DesktopLogEntry[]>([]);
  const [desktopLogCollapsed, setDesktopLogCollapsed] = useState(false);
  const desktopLogRef = useRef<HTMLDivElement | null>(null);
  // Input ack tooltip: shows live feedback when the agent receives input events.
  const [desktopTooltip, setDesktopTooltip] = useState<string>('');
  const desktopTooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sendDesktopInput = useCallback(async (sid: string, event: Record<string, unknown>, signal: AbortSignal) => {
    try {
      await api.fetch('/remoteapp/connect-up', {
        method: 'POST',
        headers: { 'X-SSET-Session': sid, 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
        signal,
      });
    } catch {
      // Ignore send errors during interaction
    }
  }, [api]);

  // resetDesktopState clears all desktop session state (magnifier, tooltip,
  // metrics, connection). Called by both disconnectDesktop and the finally
  // block of connectDesktop to avoid duplicated cleanup.
  const resetDesktopState = useCallback(() => {
    setDesktopConnected(false);
    setDesktopSessionId('');
    setScreenWidth(0);
    setScreenHeight(0);
    screenWidthRef.current = 0;
    screenHeightRef.current = 0;
    setDesktopMetrics(null);
    setDesktopLogs([]);
    setDesktopTooltip('');
    setMagnifierOn(false);
    magnifierPosRef.current = { x: 0, y: 0 };
    magnifierLastSrcRef.current = '';
    if (desktopImgRef.current) {
      desktopImgRef.current.src = '';
    }
    if (magnifierRafRef.current) {
      cancelAnimationFrame(magnifierRafRef.current);
      magnifierRafRef.current = 0;
    }
    if (desktopTooltipTimerRef.current) {
      clearTimeout(desktopTooltipTimerRef.current);
      desktopTooltipTimerRef.current = null;
    }
    setPaletteOpen(false);
    desktopMetaDownRef.current = false;
    desktopMetaOtherKeyRef.current = false;
    setTextEditorOpen(false);
    setTextEditorContent('');
    setDesktopStreaming(false);
    desktopStreamingRef.current = false;
    // FPS cleanup
    setDesktopFps(0);
    setDesktopMaxFps(1);
    setDesktopQueue(0);
    desktopFrameTimesRef.current = [];
    if (desktopFpsTimerRef.current) {
      clearInterval(desktopFpsTimerRef.current);
      desktopFpsTimerRef.current = null;
    }
  }, []);

  const disconnectDesktop = useCallback(() => {
    if (desktopAbortRef.current) {
      desktopAbortRef.current.abort();
      desktopAbortRef.current = null;
    }
    setError('');
    resetDesktopState();
  }, [resetDesktopState]);

  const connectDesktop = useCallback(async (agentID: string) => {
    if (!agentID) return;

    if (desktopAbortRef.current) {
      desktopAbortRef.current.abort();
    }

    const abort = new AbortController();
    desktopAbortRef.current = abort;

    const sid = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map(b => b.toString(16).padStart(2, '0')).join('');
    setDesktopSessionId(sid);
    setError('');

    const sseURL = `/remoteapp/connect?id=${encodeURIComponent(sid)}&agent=${encodeURIComponent(agentID)}`;

    try {
      const resp = await api.fetch(sseURL, {
        signal: abort.signal,
      });
      if (!resp.ok) {
        setError(`Remote desktop error: ${resp.status} ${await resp.text()}`);
        setDesktopConnected(false);
        return;
      }

      setDesktopConnected(true);

      // Start FPS measurement interval: count screenshot frames per second.
      desktopFrameTimesRef.current = [];
      desktopFpsTimerRef.current = setInterval(() => {
        const now = Date.now();
        const times = desktopFrameTimesRef.current;
        // Keep only timestamps within the last 1 second.
        while (times.length > 0 && times[0] < now - 1000) {
          times.shift();
        }
        setDesktopFps(times.length);
      }, 500);

      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // Process complete SSE events.
        const { events, remaining } = parseSSEEvents(buffer);
        buffer = remaining;

        for (const evt of events) {
          if (!evt.data) continue;

          if (evt.type === 'screeninfo') {
            try {
              const info = JSON.parse(atob(evt.data));
              setScreenWidth(info.width);
              setScreenHeight(info.height);
              screenWidthRef.current = info.width;
              screenHeightRef.current = info.height;
            } catch { /* ignore */ }
          } else if (evt.type === 'fps') {
            try {
              const fpsData = JSON.parse(atob(evt.data));
              if (fpsData.max_fps) setDesktopMaxFps(fpsData.max_fps);
            } catch { /* ignore */ }
          } else if (evt.type === 'log') {
            try {
              const entry: DesktopLogEntry = JSON.parse(atob(evt.data));
              setDesktopLogs(prev => {
                const next = [...prev, entry];
                return next.length > MAX_DESKTOP_LOGS ? next.slice(-MAX_DESKTOP_LOGS) : next;
              });
            } catch (e) { console.warn('failed to parse log event:', e); }
          } else if (evt.type === 'inputack') {
            try {
              const ack = JSON.parse(atob(evt.data));
              // Sync max FPS from agent's set_max_fps ack (detail = "fps:N").
              if (ack.type === 'set_max_fps' && ack.detail) {
                const v = parseInt(ack.detail, 10);
                if (!isNaN(v) && v >= 1 && v <= 30) setDesktopMaxFps(v);
              }
              const label = formatInputAckLabel(ack);
              if (label) {  // skip empty labels (e.g. mouse_move) to avoid unnecessary re-renders
                setDesktopTooltip(label);
                if (desktopTooltipTimerRef.current) clearTimeout(desktopTooltipTimerRef.current);
                desktopTooltipTimerRef.current = setTimeout(() => setDesktopTooltip(''), 1500);
              }
            } catch { /* ignore */ }
          } else {
            // Screenshot frame: update image src + count for FPS measurement
            desktopFrameTimesRef.current.push(Date.now());
            setDesktopQueue(q => q + 1);
            if (desktopImgRef.current) {
              desktopImgRef.current.src = `data:image/webp;base64,${evt.data}`;
            }
          }
        }
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        setError(`Remote desktop connection error: ${e}`);
      }
    } finally {
      resetDesktopState();
      if (desktopAbortRef.current === abort) desktopAbortRef.current = null;
    }
  }, [api, resetDesktopState]);

  // Desktop mouse handler: translate browser coords to agent screen coords.
  // Uses refs for screen dimensions to avoid stale-closure issues when the
  // screeninfo SSE event arrives after the handler was created.
  const handleDesktopMouse = useCallback((e: React.MouseEvent<HTMLDivElement>, sid: string, signal: AbortSignal) => {
    // Intercept all mouse events when command palette is open.
    if (paletteOpenRef.current) return;
    const container = desktopContainerRef.current;
    const img = desktopImgRef.current;
    const sw = screenWidthRef.current;
    const sh = screenHeightRef.current;
    if (!container || !img || !sw || !sh) return;

    const rect = img.getBoundingClientRect();
    const scaleX = sw / rect.width;
    const scaleY = sh / rect.height;
    const x = Math.max(0, Math.min(sw - 1, Math.round((e.clientX - rect.left) * scaleX)));
    const y = Math.max(0, Math.min(sh - 1, Math.round((e.clientY - rect.top) * scaleY)));

    if (e.type === 'click') {
      sendDesktopInput(sid, { type: 'mouse_click', x, y, button: 'left' }, signal);
    } else if (e.type === 'contextmenu') {
      e.preventDefault();
      sendDesktopInput(sid, { type: 'mouse_click', x, y, button: 'right' }, signal);
    } else if (e.type === 'wheel') {
      const dir = (e as unknown as WheelEvent).deltaY < 0 ? 'up' : 'down';
      sendDesktopInput(sid, { type: 'mouse_scroll', x, y, direction: dir, amount: 3 }, signal);
    } else if (e.type === 'mousemove') {
      // Throttle mouse_move to ~30 Hz (33 ms interval) to avoid flooding the agent.
      const now = Date.now();
      if (now - desktopMouseMoveRef.current < 33) return;
      desktopMouseMoveRef.current = now;
      sendDesktopInput(sid, { type: 'mouse_move', x, y }, signal);
    }
  }, [sendDesktopInput]);

  // Desktop keyboard handler
  const handleDesktopKey = useCallback((e: KeyboardEvent, sid: string, signal: AbortSignal) => {
    // Intercept all keyboard events when command palette is open.
    if (paletteOpenRef.current) return;
    e.preventDefault();
    const modifiers: string[] = [];
    if (e.ctrlKey) modifiers.push('ctrl');
    if (e.altKey) modifiers.push('alt');
    if (e.shiftKey) modifiers.push('shift');
    if (e.metaKey) modifiers.push('cmd');

    let key = e.key.toLowerCase();
    // Map JS key names to robotgo key names
    const keyMap: Record<string, string> = {
      'enter': 'enter', 'tab': 'tab', 'escape': 'escape', 'backspace': 'backspace',
      'delete': 'delete', 'arrowup': 'up', 'arrowdown': 'down', 'arrowleft': 'left',
      'arrowright': 'right', 'home': 'home', 'end': 'end', 'pageup': 'pageup',
      'pagedown': 'pagedown', ' ': 'space',
    };

    if (e.type === 'keydown') {
      if (keyMap[key]) {
        sendDesktopInput(sid, { type: 'key_tap', key: keyMap[key], modifiers }, signal);
      } else if (key.length === 1 && modifiers.length === 0) {
        sendDesktopInput(sid, { type: 'type_text', text: e.key }, signal);
      } else if (key.startsWith('f') && !isNaN(parseInt(key.slice(1)))) {
        sendDesktopInput(sid, { type: 'key_tap', key, modifiers }, signal);
      } else if (key.length === 1 && modifiers.length > 0) {
        sendDesktopInput(sid, { type: 'key_tap', key, modifiers }, signal);
      }
    }
  }, [sendDesktopInput]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      desktopContainerRef.current?.requestFullscreen().catch(() => {});
    }
  }, []);

  // Palette action handler
  const handlePaletteAction = useCallback(async (action: string) => {
    setPaletteOpen(false);
    const sid = desktopSessionId;
    const abort = desktopAbortRef.current;
    if (!sid || !abort) return;
    switch (action) {
      case 'refresh-screenshot':
        sendDesktopInput(sid, { type: 'refresh_screenshot' }, abort.signal);
        break;
      case 'toggle-streaming': {
        const next = !desktopStreamingRef.current;
        desktopStreamingRef.current = next; // sync ref immediately (useEffect is async)
        setDesktopStreaming(next);
        try {
          // Inline fetch instead of sendDesktopInput — sendDesktopInput
          // swallows errors, so rollback would never trigger.
          await api.fetch('/remoteapp/connect-up', {
            method: 'POST',
            headers: { 'X-SSET-Session': sid, 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: next ? 'start_streaming' : 'stop_streaming' }),
            signal: abort.signal,
          });
        } catch {
          // Rollback on failure
          desktopStreamingRef.current = !next;
          setDesktopStreaming(!next);
        }
        break;
      }
      case 'send-text':
        setTextEditorContent('');
        setTextEditorOpen(true);
        break;
      case 'toggle-fullscreen':
        toggleFullscreen();
        break;
      case 'disconnect':
        disconnectDesktop();
        break;
      case 'set-fps':
        // Handled by slider onChangeCommitted — no-op from palette
        break;
    }
  }, [api, desktopSessionId, sendDesktopInput, toggleFullscreen, disconnectDesktop]);

  // Close text editor and restore focus to the desktop container.
  const closeTextEditor = useCallback(() => {
    setTextEditorOpen(false);
    desktopContainerRef.current?.focus();
  }, []);

  // Send multi-line text to remote desktop by splitting into type_text + enter events.
  // Lines longer than 256 UTF-8 bytes are chunked to fit ValidateText's limit.
  // Sends are sequential (awaited) to preserve ordering on the wire.
  const sendTextToDesktop = useCallback(async () => {
    const raw = textEditorContent;
    setTextEditorOpen(false);
    setTextEditorContent('');
    desktopContainerRef.current?.focus();
    const sid = desktopSessionId;
    const abort = desktopAbortRef.current;
    if (!sid || !abort || !raw) return;

    // Normalize line endings and cap total size
    const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const MAX_SEND_TEXT_CHARS = 4096;
    if (text.length > MAX_SEND_TEXT_CHARS) {
      console.warn(`sendTextToDesktop: text truncated from ${text.length} to ${MAX_SEND_TEXT_CHARS} chars`);
    }
    const capped = text.slice(0, MAX_SEND_TEXT_CHARS);

    const encoder = new TextEncoder();
    const lines = capped.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (abort.signal.aborted) break;
      const line = lines[i];
      if (line.length > 0) {
        // Chunk by UTF-8 byte length to fit ValidateText's 256-byte limit.
        // Use 252-byte chunks (not 256) to leave headroom for TextDecoder's
        // stream buffering: an incomplete multi-byte sequence at a chunk
        // boundary is prepended to the next chunk's decoded output, which
        // could otherwise push the re-encoded length above 256 bytes.
        // Fresh decoder per line to avoid cross-line state leakage.
        const decoder = new TextDecoder();
        const encoded = encoder.encode(line);
        for (let j = 0; j < encoded.length; j += 252) {
          const chunkBytes = encoded.slice(j, Math.min(j + 252, encoded.length));
          const chunk = decoder.decode(chunkBytes, { stream: true });
          if (chunk) {
            await sendDesktopInput(sid, { type: 'type_text', text: chunk }, abort.signal);
          }
        }
        // Flush any remaining bytes from an incomplete multi-byte
        // sequence at the end of the last chunk.
        const remaining = decoder.decode();
        if (remaining) {
          await sendDesktopInput(sid, { type: 'type_text', text: remaining }, abort.signal);
        }
      }
      // Send Enter between lines (not after the last line)
      if (i < lines.length - 1) {
        await sendDesktopInput(sid, { type: 'key_tap', key: 'enter' }, abort.signal);
      }
    }
  }, [textEditorContent, desktopSessionId, sendDesktopInput]);

  // Attach/detach keyboard listeners for desktop (includes command palette handling).
  // Uses capture phase on window for consistency with the shell handler and to
  // future-proof against capture-phase listeners on child elements.
  useEffect(() => {
    if (!desktopConnected || !desktopSessionId) return;
    const abort = desktopAbortRef.current;
    if (!abort) return;
    const sid = desktopSessionId;

    const handler = (e: KeyboardEvent) => {
      // Only the visible Desktop tab owns desktop shortcuts.
      if (!activeRef.current) return;

      // Skip if focus is on an input, textarea, or select element
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;

      // Command palette: meta key tap detection (Cmd on macOS, Ctrl on non-Mac).
      // Palette toggles on keyup ONLY if no other key was pressed during the hold.
      // This allows system shortcuts (Cmd+C, Cmd+V, etc.) to work normally.
      const isMac = navigator.platform.includes('Mac');
      const isMetaKey = e.key === 'Meta' || (e.key === 'Control' && !isMac);
      if (isMetaKey) {
        e.preventDefault();
        e.stopPropagation();
        if (!desktopMetaDownRef.current) {
          desktopMetaDownRef.current = true;
          desktopMetaOtherKeyRef.current = false;
        }
        return;
      }

      // When palette is open, handle shortcut keys
      if (paletteOpenRef.current) {
        e.preventDefault();
        e.stopPropagation();
        // A chord pressed inside the palette is still a chord: mark the hold as
        // non-tap so the meta keyup does not close the palette (Cmd+C copies).
        desktopMetaOtherKeyRef.current = true;
        if (e.key === 'Escape') {
          setPaletteOpen(false);
          return;
        }
        switch (e.key.toLowerCase()) {
          case 'r': handlePaletteAction('refresh-screenshot'); return;
          case 's': handlePaletteAction('toggle-streaming'); return;
          case 't': handlePaletteAction('send-text'); return;
          case 'f': handlePaletteAction('toggle-fullscreen'); return;
          case 'q': handlePaletteAction('disconnect'); return;
        }
        return; // swallow all other keys while palette is open
      }

      // Meta held but palette closed: mark as non-tap, let handleDesktopKey send to remote.
      if (desktopMetaDownRef.current) {
        desktopMetaOtherKeyRef.current = true;
      }

      handleDesktopKey(e, sid, abort.signal);
    };

    const keyUpHandler = (e: KeyboardEvent) => {
      const isMac = navigator.platform.includes('Mac');
      if (e.key === 'Meta' || (e.key === 'Control' && !isMac)) {
        // Close this panel's own gesture first: a hold released after a tab
        // switch must not leave the flags set and swallow the next tap.
        const isTap = desktopMetaDownRef.current && !desktopMetaOtherKeyRef.current;
        desktopMetaDownRef.current = false;
        desktopMetaOtherKeyRef.current = false;
        // Own only gestures made while the Desktop tab is active: a keyup for
        // a meta keydown seen by the Shell handler must not toggle the
        // desktop palette, and vice versa.
        if (!activeRef.current) return;
        const target = e.target as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;
        if (isTap) {
          setPaletteOpen(prev => !prev);
        }
      }
    };

    window.addEventListener('keydown', handler, true);
    window.addEventListener('keyup', keyUpHandler, true);
    return () => {
      window.removeEventListener('keydown', handler, true);
      window.removeEventListener('keyup', keyUpHandler, true);
      desktopMetaDownRef.current = false;
      desktopMetaOtherKeyRef.current = false;
    };
  }, [desktopConnected, desktopSessionId, handleDesktopKey, handlePaletteAction]);

  // Sync fullscreen state with the browser Fullscreen API.
  useEffect(() => {
    const handler = () => {
      setIsFullscreen(document.fullscreenElement === desktopContainerRef.current);
    };
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Magnifier: track cursor position over the screenshot and update the
  // lens overlay via requestAnimationFrame (no React re-renders).
  const handleDesktopMouseMoveForMagnifier = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!magnifierOn) return;
    const img = desktopImgRef.current;
    if (!img) return;
    // Only store cursor coords; rect and imgSrc are read fresh inside rAF.
    const rect = img.getBoundingClientRect();
    magnifierPosRef.current.x = e.clientX - rect.left;
    magnifierPosRef.current.y = e.clientY - rect.top;
    if (!magnifierRafRef.current) {
      magnifierRafRef.current = requestAnimationFrame(() => {
        magnifierRafRef.current = 0;
        try {
          const el = magnifierLensRef.current;
          if (!el) return;
          const currentImg = desktopImgRef.current;
          if (!currentImg) return;
          // Re-read rect inside rAF to avoid stale geometry after resize.
          const currentRect = currentImg.getBoundingClientRect();
          const pos = magnifierPosRef.current;
          // Account for image offset within the flex container (C1 fix).
          const container = desktopContainerRef.current;
          const containerRect = container?.getBoundingClientRect();
          const imgOffsetX = currentRect.left - (containerRect?.left ?? 0);
          const imgOffsetY = currentRect.top - (containerRect?.top ?? 0);
          el.style.left = `${pos.x + imgOffsetX}px`;
          el.style.top = `${pos.y + imgOffsetY}px`;
          // Dirty-check: only reassign backgroundImage when src actually changed.
          if (currentImg.src !== magnifierLastSrcRef.current) {
            el.style.backgroundImage = currentImg.src ? `url("${currentImg.src}")` : 'none';
            magnifierLastSrcRef.current = currentImg.src;
          }
          el.style.backgroundPosition = `${-pos.x * MAGNIFIER_ZOOM + MAGNIFIER_SIZE / 2}px ${-pos.y * MAGNIFIER_ZOOM + MAGNIFIER_SIZE / 2}px`;
          el.style.backgroundSize = `${currentRect.width * MAGNIFIER_ZOOM}px ${currentRect.height * MAGNIFIER_ZOOM}px`;
          el.style.display = (pos.x >= 0 && pos.x <= currentRect.width && pos.y >= 0 && pos.y <= currentRect.height) ? 'block' : 'none';
        } catch (err) {
          console.warn('[magnifier] rAF update failed:', err);
        }
      });
    }
  }, [magnifierOn]);

  // Clean up magnifier rAF on unmount.
  useEffect(() => {
    return () => {
      magnifierPosRef.current = { x: 0, y: 0 };
      if (magnifierRafRef.current) cancelAnimationFrame(magnifierRafRef.current);
    };
  }, []);

  // Poll per-agent metrics while desktop is connected.
  useEffect(() => {
    if (!desktopConnected || !desktopAgent) return;
    const ac = new AbortController();
    const fetchDesktopMetrics = async () => {
      try {
        const res = await api.fetch('/metrics/agents', { signal: ac.signal });
        if (res.ok) {
          const all: DesktopAgentMetrics[] = await res.json();
          const match = all.find((am) => am.agent_id === desktopAgent);
          setDesktopMetrics(match ? match.snapshot : null);
        }
      } catch { /* ignore polling / abort errors */ }
    };
    fetchDesktopMetrics();
    const interval = setInterval(fetchDesktopMetrics, 10000);
    return () => { clearInterval(interval); ac.abort(); };
  }, [api, desktopConnected, desktopAgent]);

  // Cleanup desktop connection on unmount
  useEffect(() => {
    return () => {
      if (desktopAbortRef.current) desktopAbortRef.current.abort();
    };
  }, []);

  // Auto-scroll desktop log to bottom on new entries.
  useEffect(() => {
    if (desktopLogRef.current) {
      requestAnimationFrame(() => {
        if (desktopLogRef.current) {
          desktopLogRef.current.scrollTop = desktopLogRef.current.scrollHeight;
        }
      });
    }
  }, [desktopLogs]);

  return (
    <Box sx={{ display: active ? 'block' : 'none' }}>
      <Box sx={{ mb: 3, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Typography variant="h5">Remote Desktop</Typography>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          {desktopConnected && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 180 }}>
              <Typography variant="caption" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                FPS: {desktopMaxFps}{desktopStreaming ? ` | Q: ${desktopQueue}` : ''}
              </Typography>
              <Slider
                value={desktopMaxFps}
                min={1}
                max={30}
                step={1}
                marks={[{ value: 1, label: '1' }, { value: 10, label: '10' }, { value: 20, label: '20' }, { value: 30, label: '30' }]}
                onChange={(_e, val) => setDesktopMaxFps(val as number)}
                onChangeCommitted={(_e, val) => {
                  const sid = desktopSessionId;
                  const abort = desktopAbortRef.current;
                  if (sid && abort) {
                    sendDesktopInput(sid, { type: 'set_max_fps', amount: val as number }, abort.signal);
                  }
                }}
                disabled={!desktopStreaming}
                size="small"
                sx={{ flexGrow: 1 }}
              />
            </Box>
          )}
          <FormControl size="small" sx={{ minWidth: 180 }}>
            <InputLabel>Agent</InputLabel>
            <Select
              value={desktopAgent}
              label="Agent"
              onChange={(e) => setDesktopAgent(e.target.value)}
              disabled={desktopConnected}
            >
              {agents.map((ca) => (
                <MenuItem key={ca.agent_id} value={ca.agent_id}>{ca.agent_id}</MenuItem>
              ))}
            </Select>
          </FormControl>
          {desktopConnected ? (
            <Button variant="outlined" color="warning" onClick={disconnectDesktop}>
              Disconnect
            </Button>
          ) : (
            <Button
              variant="contained"
              startIcon={<DesktopWindowsIcon />}
              onClick={() => connectDesktop(desktopAgent)}
              disabled={!desktopAgent}
            >
              Connect
            </Button>
          )}
        </Box>
      </Box>
      {agents.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>No agents connected. Start an agent to use remote desktop.</Alert>
      )}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Paper
        ref={desktopContainerRef}
        sx={{
          bgcolor: '#1e1e2e',
          p: 0.5,
          borderRadius: 2,
          minHeight: 400,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          cursor: desktopConnected ? 'crosshair' : 'default',
          overflow: 'hidden',
          position: 'relative',
        }}
        onClick={(e) => desktopConnected && desktopAbortRef.current && handleDesktopMouse(e, desktopSessionId, desktopAbortRef.current.signal)}
        onContextMenu={(e) => desktopConnected && desktopAbortRef.current && handleDesktopMouse(e, desktopSessionId, desktopAbortRef.current.signal)}
        onWheel={(e) => desktopConnected && desktopAbortRef.current && handleDesktopMouse(e as unknown as React.MouseEvent<HTMLDivElement>, desktopSessionId, desktopAbortRef.current.signal)}
        onMouseMove={(e) => {
          if (desktopConnected && desktopAbortRef.current) handleDesktopMouse(e, desktopSessionId, desktopAbortRef.current.signal);
          handleDesktopMouseMoveForMagnifier(e);
        }}
      >
        {desktopTooltip && (
          <Chip
            label={desktopTooltip}
            size="small"
            sx={{
              position: 'absolute',
              top: 8,
              right: 8,
              zIndex: 10,
              bgcolor: 'rgba(0, 0, 0, 0.7)',
              color: '#fff',
              fontFamily: 'monospace',
              fontSize: '0.75rem',
              animation: 'fadeIn 0.15s ease-in',
              '@keyframes fadeIn': {
                from: { opacity: 0 },
                to: { opacity: 1 },
              },
            }}
          />
        )}
        {desktopConnected && (
          <Box
            sx={{
              position: 'absolute',
              top: 8,
              right: desktopTooltip ? 140 : 8,
              zIndex: 11,
              display: 'flex',
              gap: 0.5,
            }}
          >
            <Tooltip title={magnifierOn ? 'Disable magnifier' : 'Magnifier'}>
              <IconButton
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  setMagnifierOn(prev => {
                    if (prev) {
                      // Reset position and cancel pending rAF when toggling off.
                      magnifierPosRef.current = { x: 0, y: 0 };
                      magnifierLastSrcRef.current = '';
                      if (magnifierRafRef.current) {
                        cancelAnimationFrame(magnifierRafRef.current);
                        magnifierRafRef.current = 0;
                      }
                    }
                    return !prev;
                  });
                }}
                sx={{
                  bgcolor: magnifierOn ? 'rgba(0, 0, 0, 0.8)' : 'rgba(0, 0, 0, 0.5)',
                  color: magnifierOn ? 'primary.main' : '#fff',
                  '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.7)' },
                }}
              >
                <ZoomInIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
              <IconButton
                size="small"
                onClick={(e) => { e.stopPropagation(); toggleFullscreen(); }}
                sx={{
                  bgcolor: 'rgba(0, 0, 0, 0.5)',
                  color: '#fff',
                  '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.7)' },
                }}
              >
                {isFullscreen ? <FullscreenExitIcon fontSize="small" /> : <FullscreenIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          </Box>
        )}
        {!desktopConnected && !desktopAgent && (
          <Typography variant="body1" color="text.secondary">
            Select an agent and click Connect to start remote desktop
          </Typography>
        )}
        {/* Magnifier lens overlay */}
        {magnifierOn && desktopConnected && (
          <div
            ref={magnifierLensRef}
            style={{
              position: 'absolute',
              width: MAGNIFIER_SIZE,
              height: MAGNIFIER_SIZE,
              borderRadius: '50%',
              border: '2px solid rgba(255, 255, 255, 0.6)',
              outline: '1px solid rgba(0, 0, 0, 0.3)',
              boxShadow: '0 2px 12px rgba(0, 0, 0, 0.5)',
              pointerEvents: 'none',
              zIndex: 15,
              display: 'none',
              transform: 'translate(-50%, -50%)',
              backgroundRepeat: 'no-repeat',
              overflow: 'hidden',
              willChange: 'transform',
            }}
          />
        )}
        <img
          ref={desktopImgRef}
          alt="Remote Desktop"
          className="remote-desktop-img"
          onLoad={() => setDesktopQueue(q => Math.max(0, q - 1))}
          style={{
            maxWidth: '100%',
            maxHeight: isFullscreen ? '100vh' : '80vh',
            display: desktopConnected ? 'block' : 'none',
            userSelect: 'none',
            pointerEvents: 'none',
          }}
          draggable={false}
        />
        <style>{`.remote-desktop-img { image-rendering: crisp-edges; image-rendering: -webkit-optimize-contrast; }`}</style>
        {/* Command palette overlay */}
        {paletteOpen && desktopConnected && (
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
            onClick={() => setPaletteOpen(false)}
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
              <Box sx={{ px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 1.5 }}>
                  Command Palette
                </Typography>
                {desktopStreaming && (
                  <Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'text.secondary' }}>
                    FPS: {desktopFps} | Q: {desktopQueue}
                  </Typography>
                )}
              </Box>
              {[
                { id: 'refresh-screenshot', label: 'Refresh Screenshot', shortcut: 'R' },
                { id: 'toggle-streaming', label: desktopStreaming ? 'Stop Streaming' : 'Start Streaming', shortcut: 'S' },
                { id: 'send-text', label: 'Send Text', shortcut: 'T' },
                { id: 'toggle-fullscreen', label: 'Toggle Fullscreen', shortcut: 'F' },
                { id: 'disconnect', label: 'Disconnect', shortcut: 'Q' },
              ].map((item) => (
                <Box
                  key={item.id}
                  onClick={() => handlePaletteAction(item.id)}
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
        {/* Text editor overlay (Send Text command palette action) */}
        {textEditorOpen && desktopConnected && (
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
            onClick={closeTextEditor}
          >
            <Paper
              elevation={8}
              sx={{
                width: 400,
                borderRadius: 2,
                overflow: 'hidden',
                bgcolor: 'background.paper',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <Box sx={{ px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
                <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 1.5 }}>
                  Send Text
                </Typography>
              </Box>
              <Box sx={{ p: 2 }}>
                <textarea
                  autoFocus
                  value={textEditorContent}
                  onChange={(e) => setTextEditorContent(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      closeTextEditor();
                    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      sendTextToDesktop();
                    }
                  }}
                  placeholder="Type text to send to the remote desktop..."
                  style={{
                    width: '100%',
                    minHeight: 150,
                    padding: '8px 12px',
                    fontFamily: 'monospace',
                    fontSize: '0.875rem',
                    lineHeight: 1.5,
                    border: '1px solid',
                    borderColor: theme.palette.divider,
                    borderRadius: 4,
                    resize: 'vertical',
                    outline: 'none',
                    boxSizing: 'border-box',
                    backgroundColor: theme.palette.background.default,
                    color: theme.palette.text.primary,
                  }}
                  onFocus={(e) => { e.target.style.borderColor = theme.palette.primary.main; }}
                  onBlur={(e) => { e.target.style.borderColor = theme.palette.divider; }}
                />
                <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                  ⌘/Ctrl+Enter to send • Enter for new line • <strong>Esc</strong> to close
                </Typography>
              </Box>
              <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider', display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                <Button
                  size="small"
                  onClick={closeTextEditor}
                >
                  Cancel
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  disabled={!textEditorContent.trim()}
                  onClick={sendTextToDesktop}
                >
                  Send
                </Button>
              </Box>
            </Paper>
          </Box>
        )}
        {/* Activity Log overlay (top-left) */}
        {desktopLogs.length > 0 && (
          <Box
            sx={{
              position: 'absolute',
              top: 8,
              left: 8,
              zIndex: 12,
              maxWidth: 400,
              borderRadius: 1,
              bgcolor: 'rgba(30, 30, 46, 0.85)',
              overflow: 'hidden',
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                px: 1,
                py: 0.25,
                cursor: 'pointer',
                '&:hover': { bgcolor: 'rgba(255,255,255,0.05)' },
              }}
              onClick={(e) => { e.stopPropagation(); setDesktopLogCollapsed(prev => !prev); }}
            >
              <Typography variant="caption" sx={{ color: '#e0e0e0', fontWeight: 600, letterSpacing: 0.5 }}>
                Activity Log{desktopStreaming ? ` · ${desktopFps} FPS` : ''}
              </Typography>
              <IconButton
                size="small"
                sx={{ color: '#e0e0e0', p: 0.25, '&:hover': { color: '#fff' } }}
                onClick={(e) => { e.stopPropagation(); setDesktopLogCollapsed(prev => !prev); }}
              >
                {desktopLogCollapsed ? <KeyboardArrowDownIcon fontSize="small" /> : <KeyboardArrowUpIcon fontSize="small" />}
              </IconButton>
            </Box>
            {!desktopLogCollapsed && (
              <Box
                ref={desktopLogRef}
                sx={{
                  px: 1,
                  pb: 1,
                  maxHeight: 200,
                  overflow: 'auto',
                  fontFamily: '"JetBrains Mono", "Fira Code", Menlo, Monaco, monospace',
                  fontSize: '0.75rem',
                  lineHeight: 1.6,
                }}
              >
                {desktopLogs.map((entry, i) => {
                  const sevColor = entry.sev === 'error' ? '#f44336' : entry.sev === 'warn' ? '#ffa726' : '#e0e0e0';
                  const srcColor = entry.src === 'server' ? '#42a5f5' : '#66bb6a';
                  const time = entry.ts ? new Date(entry.ts).toLocaleTimeString() : '';
                  return (
                    <Box key={`${entry.ts}-${i}`} sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      <span style={{ color: '#666' }}>{time}</span>
                      {' '}
                      <span style={{ color: sevColor, fontWeight: 600, textTransform: 'uppercase', minWidth: 40, display: 'inline-block' }}>{entry.sev}</span>
                      {' '}
                      <span style={{ color: srcColor }}>[{entry.src}]</span>
                      {' '}
                      <span style={{ color: '#cdd6f4' }}>{entry.msg}</span>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        )}
      </Paper>
      {desktopConnected && (
        <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
          Session: {desktopSessionId} | Agent: {desktopAgent}
          {screenWidth > 0 && ` | Screen: ${screenWidth}x${screenHeight}`}
        </Typography>
      )}
      {desktopConnected && desktopMetrics && (
        <Box sx={{ display: 'flex', gap: 1.5, mt: 1.5, flexWrap: 'wrap' }}>
          {[
            { label: 'Upload', value: `${(desktopMetrics.throughput_up_p50_bps / 1024).toFixed(1)} KB/s` },
            { label: 'Download', value: `${(desktopMetrics.throughput_dn_p50_bps / 1024).toFixed(1)} KB/s` },
            { label: 'Latency p50', value: `${desktopMetrics.latency_p50_ms.toFixed(0)} ms` },
            { label: 'Latency p95', value: `${desktopMetrics.latency_p95_ms.toFixed(0)} ms` },
            { label: 'Error Rate', value: `${(desktopMetrics.error_rate * 100).toFixed(2)}%`, color: desktopMetrics.error_rate > 0.01 ? 'error.main' : undefined },
            { label: 'Active Conns', value: `${desktopMetrics.active_conns}` },
          ].map((m) => (
            <Card key={m.label} sx={{ minWidth: 110, flex: '1 1 110px' }}>
              <CardContent sx={{ py: 0.75, '&:last-child': { pb: 0.75 } }}>
                <Typography variant="caption" color="text.secondary">{m.label}</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, color: m.color ?? 'text.primary' }}>{m.value}</Typography>
              </CardContent>
            </Card>
          ))}
        </Box>
      )}
    </Box>
  );
}