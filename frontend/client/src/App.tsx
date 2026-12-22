import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import {
  ThemeProvider, createTheme, CssBaseline, Box, AppBar, Toolbar, Typography,
  Button, Tab, Tabs, Alert, Snackbar, Dialog, DialogTitle, DialogContent, Chip,
} from '@mui/material';
import TerminalIcon from '@mui/icons-material/Terminal';
import DesktopWindowsIcon from '@mui/icons-material/DesktopWindows';
import { httpBridge } from './bridge';
import type { SessionDTO } from './types';
import LoginForm from './LoginForm';
import AgentPage from './AgentPage';
import ConnectPage from './ConnectPage';
import ModulesPage from './ModulesPage';
import CloudShellPage from '../../shared/shell/CloudShellPage';
import RemoteDesktopPage from '../../shared/desktop/RemoteDesktopPage';
import type { ConsoleSurface, ConnectedAgent } from '../../shared/surface';

const theme = createTheme({
  palette: { mode: 'light' },
  typography: { fontFamily: '"Inter", "Helvetica Neue", Arial, sans-serif' },
});

interface TabPanelProps {
  children: ReactNode;
  value: number;
  index: number;
}

function TabPanel({ children, value, index }: TabPanelProps) {
  // Keep both panels mounted: unmounting reset page state, so a tab
  // round-trip silently re-targeted Restart with default (empty) config.
  return (
    <Box sx={{ p: 3, display: value === index ? 'block' : 'none' }} hidden={value !== index}>
      {children}
    </Box>
  );
}

export default function App() {
  const bridge = httpBridge;
  const [session, setSession] = useState<SessionDTO | null>(null);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);
  const [connectedAgents, setConnectedAgents] = useState<ConnectedAgent[]>([]);
  const refreshingSessionRef = useRef(false);
  // Bumped when the session is changed directly (login/logout) so an older
  // in-flight refresh cannot overwrite the newer state when it resolves.
  const sessionEpochRef = useRef(0);

  const refreshSession = useCallback(async () => {
    if (refreshingSessionRef.current) return;
    refreshingSessionRef.current = true;
    const epoch = sessionEpochRef.current;
    try {
      const s = await bridge.getSession();
      if (sessionEpochRef.current !== epoch) return;
      // Keep the previous object when nothing changed so the poll effect (and
      // the Shell/Desktop pages keyed on session identity) do not restart.
      setSession(prev => {
        if (prev === null || s === null) return s;
        if (prev.username === s.username && prev.role === s.role
          && prev.tunnel_url === s.tunnel_url && prev.expires_at === s.expires_at) {
          return prev;
        }
        return s;
      });
    } catch {
      if (sessionEpochRef.current === epoch) setSession(null);
    } finally {
      refreshingSessionRef.current = false;
    }
  }, [bridge]);

  useEffect(() => { refreshSession(); }, [refreshSession]);

  // Shared Shell and Desktop pages reach the console API through the local
  // server, which forwards with the saved session token.
  const consoleApi = useMemo<ConsoleSurface>(() => ({
    fetch: async (path, init) => {
      const res = await bridge.fetchConsole(path, init);
      if (res.status === 401) {
        setError('Console session expired — please log in again');
        // The local session may have expired or been deleted; re-read it so
        // the Shell/Desktop pages unmount and the header offers Login again.
        void refreshSession();
      }
      return res;
    },
  }), [bridge, refreshSession]);

  // Poll connected agents for the Shell and Desktop agent selectors while a
  // saved session exists.
  useEffect(() => {
    if (!session) {
      setConnectedAgents([]);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const res = await consoleApi.fetch('/connected-agents');
        if (res.ok && !cancelled) {
          setConnectedAgents(await res.json());
        }
      } catch { /* ignore poll errors; the next poll retries */ }
      if (!cancelled) {
        timer = setTimeout(poll, 3000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [session, consoleApi]);

  // A different login must remount the shared pages so no terminal or remote
  // desktop state leaks across sessions.
  const sessionKey = session ? `${session.username}@${session.tunnel_url}` : '';

  const handleLogin = async (server: string, tunnelServer: string, username: string, password: string, totpCode: string) => {
    try {
      const result = await bridge.login(server, tunnelServer, username, password, totpCode);
      sessionEpochRef.current += 1;
      setSession(result);
      setLoginError('');
      setLoginOpen(false);
      if (result.warning) {
        setError(result.warning);
      }
    } catch (e: any) {
      setLoginError(e.message || 'Login failed');
    }
  };

  const handleLogout = async () => {
    try {
      await bridge.logout();
    } catch { /* ignore */ }
    sessionEpochRef.current += 1;
    setSession(null);
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ flexGrow: 1 }}>
        <AppBar position="static" elevation={0} sx={{ bgcolor: 'grey.50', borderBottom: 1, borderColor: 'divider' }}>
          <Toolbar>
            <Typography variant="h6" sx={{ flexGrow: 0, mr: 4, color: 'text.primary', fontWeight: 600 }}>ssetunnel</Typography>
            <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ flexGrow: 1 }}>
              <Tab label="Agent" />
              <Tab label="Connect" />
              <Tab label="Shell" icon={<TerminalIcon />} iconPosition="start" />
              <Tab label="Desktop" icon={<DesktopWindowsIcon />} iconPosition="start" />
              <Tab label="Modules" />
            </Tabs>
            {session ? (
              <>
                <Chip label={`${session.username}`} size="small" variant="outlined" sx={{ mr: 1 }} />
                <Button color="inherit" onClick={handleLogout} sx={{ color: 'text.secondary' }} size="small">Logout</Button>
              </>
            ) : (
              <Button variant="outlined" size="small" onClick={() => { setLoginError(''); setLoginOpen(true); }}>
                Login
              </Button>
            )}
          </Toolbar>
        </AppBar>

        <TabPanel value={tab} index={0}>
          <AgentPage bridge={bridge} />
        </TabPanel>
        <TabPanel value={tab} index={1}>
          <ConnectPage bridge={bridge} />
        </TabPanel>
        <TabPanel value={tab} index={2}>
          {session ? (
            <CloudShellPage key={sessionKey} active={tab === 2} api={consoleApi} agents={connectedAgents} />
          ) : (
            <Alert severity="info">Log in to use Cloud Shell.</Alert>
          )}
        </TabPanel>
        <TabPanel value={tab} index={3}>
          {session ? (
            <RemoteDesktopPage key={sessionKey} active={tab === 3} api={consoleApi} agents={connectedAgents} />
          ) : (
            <Alert severity="info">Log in to use Remote Desktop.</Alert>
          )}
        </TabPanel>
        <TabPanel value={tab} index={4}>
          <ModulesPage bridge={bridge} />
        </TabPanel>
      </Box>

      <Dialog open={loginOpen} onClose={() => setLoginOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Login to Server</DialogTitle>
        <DialogContent>
          <LoginForm onLogin={handleLogin} bridge={bridge} error={loginError} />
        </DialogContent>
      </Dialog>

      <Snackbar open={!!error} autoHideDuration={6000} onClose={() => setError('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="error" onClose={() => setError('')}>{error}</Alert>
      </Snackbar>
    </ThemeProvider>
  );
}
