package clientapp

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/wseternal/ssetunnel/internal/agent"
	"github.com/wseternal/ssetunnel/internal/auth"
)

// DefaultDataDir is the agent data directory used when AgentConfig.DataDir
// is empty. Both the CLI and the browser server reference this constant so
// the module storage path stays consistent across surfaces.
var DefaultDataDir = filepath.Join(".ssetunnel", "agent")

// logOutputMu serializes swaps of the global log writer so concurrent
// agent runs and the UI server never race on log.SetOutput/log.Writer.
var logOutputMu sync.Mutex

// swapLogOutput atomically swaps the global log writer under a mutex and
// returns the previous writer. Callers must restore it with a deferred swap.
// log.SetOutput and log.Writer are not goroutine-safe on their own.
func swapLogOutput(w io.Writer) io.Writer {
	logOutputMu.Lock()
	defer logOutputMu.Unlock()
	prev := log.Writer()
	log.SetOutput(w)
	return prev
}

// AgentConfig contains the parameters for starting an agent.
type AgentConfig struct {
	// ServerURL overrides the saved session URL when set.
	ServerURL string
	// Target TCP address to forward streams to (empty = dynamic target mode).
	Target string
	// AgentID for routing (e.g. mydevbox).
	AgentID string
	// BatchSize upstream batch ceiling in bytes (1024..1048576).
	BatchSize int
	// Concurrency upstream POST sender depth (1..4).
	Concurrency int
	// Compress negotiates gzip-per-batch upstream encoding.
	Compress bool
	// NoAutoTune disables server auto-tuning.
	NoAutoTune bool
	// Verbose enables detailed shell/control tracing logs.
	Verbose bool
	// Version is the build version string for logging.
	Version string
	// DataDir is the agent data directory for module storage.
	DataDir string
	// ModuleProbeTimeout bounds one module manifest probe during a scan.
	// Zero uses the agentmod default.
	ModuleProbeTimeout time.Duration
}

// RunAgent starts the agent with the given configuration and blocks until
// the context is cancelled or the agent exits.
func RunAgent(ctx context.Context, cfg AgentConfig) error {
	batch, conc := ClampAgentFlags(cfg.BatchSize, cfg.Concurrency)

	sess, err := ResolveSession(cfg.ServerURL, "agent")
	if err != nil {
		return err
	}

	// Build request modifier for session-based auth.
	// A mutex guards the token string so the refresh callback and
	// the agent's HTTP sender goroutines never read/write it concurrently.
	var reqMod func(*http.Request)
	var tokenMu sync.RWMutex
	tokenVal := sess.Token
	if sess.Token != "" {
		reqMod = func(req *http.Request) {
			tokenMu.RLock()
			t := tokenVal
			tokenMu.RUnlock()
			req.Header.Set("Authorization", "Bearer "+t)
		}
	}

	// Build mid-lifecycle token refresh callback.
	var refreshFn func() (string, error)
	if sess.Token != "" && sess.ConsoleURL != "" {
		serverKey := sess.URL
		cURL := sess.ConsoleURL
		refreshFn = func() (string, error) {
			_, _, _, expiresAt, loadErr := auth.LoadSession(serverKey)
			if loadErr != nil {
				log.Printf("agent: warning: cannot read session file: %v", loadErr)
				tokenMu.RLock()
				t := tokenVal
				tokenMu.RUnlock()
				return t, nil
			}
			if !auth.NeedsRefresh(expiresAt) {
				tokenMu.RLock()
				t := tokenVal
				tokenMu.RUnlock()
				return t, nil
			}
			tokenMu.RLock()
			currentTok := tokenVal
			tokenMu.RUnlock()
			newTok, newExp, err := auth.RefreshSession(cURL, currentTok)
			if err != nil {
				return "", err
			}
			if saveErr := auth.UpdateSessionToken(serverKey, newTok, newExp); saveErr != nil {
				log.Printf("agent: warning: failed to save refreshed session: %v", saveErr)
			}
			tokenMu.Lock()
			tokenVal = newTok
			tokenMu.Unlock()
			return newTok, nil
		}
	}

	if cfg.Version != "" {
		log.Printf("agent: ssetunnel %s", cfg.Version)
	}
	if cfg.Target != "" {
		log.Printf("agent: target %s -> server %s (id=%s, batch-size %d, concurrency %d, compress %v)",
			cfg.Target, sess.URL, cfg.AgentID, batch, conc, cfg.Compress)
	} else {
		log.Printf("agent: dynamic target mode -> server %s (id=%s, batch-size %d, concurrency %d, compress %v)",
			sess.URL, cfg.AgentID, batch, conc, cfg.Compress)
	}

	ag := &agent.Agent{
		ServerURL:          sess.URL,
		Target:             cfg.Target,
		AgentID:            cfg.AgentID,
		Token:              sess.Token,
		RequestModifier:    reqMod,
		BatchSize:          batch,
		Concurrency:        conc,
		Compress:           cfg.Compress,
		NoAutoTune:         cfg.NoAutoTune,
		Verbose:            cfg.Verbose,
		OnTokenRefresh:     refreshFn,
		ModuleProbeTimeout: cfg.ModuleProbeTimeout,
	}

	dataDir := cfg.DataDir
	if dataDir == "" {
		home, homeErr := os.UserHomeDir()
		if homeErr != nil {
			return fmt.Errorf("get home directory: %w", homeErr)
		}
		dataDir = filepath.Join(home, DefaultDataDir)
	}
	if err := ag.InitModules(ctx, dataDir); err != nil {
		return fmt.Errorf("init modules: %w", err)
	}
	defer ag.Close()

	// Write a status file so the browser UI can detect this agent
	// even when it was started outside the UI process (e.g. `cli agent run`).
	// Service-managed agents also write a PID file via serviceProgram.Start;
	// this status file carries the same PID plus config for the UI to display.
	//
	// It is written after InitModules so the record can carry the direct
	// module API's published URL: the listener's port is kernel-assigned and
	// exists only once the module subsystem has started.
	statusPath, pathErr := agentStatusFilePath()
	var moduleAPIURL string
	if pathErr != nil {
		log.Printf("agent: status file: %v", pathErr)
	} else {
		moduleAPIURL = ag.ModuleAPIURL()
		now := time.Now()
		record := AgentStatusInfo{
			PID:          os.Getpid(),
			ServerURL:    sess.URL,
			Target:       cfg.Target,
			AgentID:      cfg.AgentID,
			BatchSize:    batch,
			Concurrency:  conc,
			Compress:     cfg.Compress,
			StartedAt:    now,
			HeartbeatAt:  now,
			ModuleAPIURL: moduleAPIURL,
		}
		writeAgentStatusFile(statusPath, record)
		log.Printf("agent: status file written: %s (pid=%d)", statusPath, record.PID)
		// Keep the record fresh for as long as this process owns it. Readers
		// judge the record by its last heartbeat, so an agent that runs for
		// weeks stays visible while one that crashed expires on its own.
		stopHeartbeat := startStatusHeartbeat(statusPath, record)
		defer func() {
			stopHeartbeat()
			removeAgentStatusFile(statusPath)
		}()
	}
	if moduleAPIURL != "" {
		log.Printf("agent: module API URL %s", moduleAPIURL)
	}

	// Install SIGHUP handler so CLI module commands can trigger a
	// reload of module state from disk without restarting the agent.
	installReloadSignal(ag)

	// Install log capture under the mutex so ag.Run skips its own
	// unprotected log.SetOutput (see Agent.InitLogCapture).
	// The MultiWriter tees all log.Printf output to stderr and the
	// agent's ring buffer; the deferred restore puts it back.
	buf := ag.InitLogCapture()
	prevLog := swapLogOutput(io.MultiWriter(os.Stderr, buf))
	defer swapLogOutput(prevLog)

	return ag.Run(ctx)
}

// AgentStatusInfo is the JSON payload written to the agent status file.
// The browser UI reads this to detect agents running outside its process.
type AgentStatusInfo struct {
	PID         int       `json:"pid"`
	ServerURL   string    `json:"server_url"`
	Target      string    `json:"target"`
	AgentID     string    `json:"agent_id"`
	BatchSize   int       `json:"batch_size"`
	Concurrency int       `json:"concurrency"`
	Compress    bool      `json:"compress"`
	StartedAt   time.Time `json:"started_at"`

	// HeartbeatAt is the last time the owning process refreshed the record.
	// Readers treat the record as live only while this stays recent, which
	// separates a running agent from the leftovers of a crashed one without
	// relying on the record's age.
	HeartbeatAt time.Time `json:"heartbeat_at"`

	// ModuleAPIURL is the agent's direct module API base URL
	// (http://127.0.0.1:<port>). Empty when the API is not running, which is
	// also the case for an agent built without module support.
	ModuleAPIURL string `json:"module_api_url,omitempty"`
}

// statusHeartbeatInterval is how often the running agent refreshes the
// status record.
const statusHeartbeatInterval = 30 * time.Second

// statusStaleAfter is how old the last heartbeat may be before the record
// stops counting as live. Ten missed beats absorb delayed scheduling, disk
// latency, and a short laptop suspend, while retiring a crashed agent within
// minutes instead of waiting for the record itself to age out.
const statusStaleAfter = 5 * time.Minute

// statusFileMaxBytes is the maximum size of a status file read.
// The expected payload is ~200 bytes; 4 KiB provides ample headroom.
const statusFileMaxBytes = 4096

// agentStatusFilePath returns ~/.ssetunnel/ssetunnel-agent.json.
// This mirrors the service PID file location (~/.ssetunnel/ssetunnel-agent.pid)
// but carries additional config fields for the UI to display.
// The home directory is resolved on every call. HOME can change during a
// process lifetime, and a cached path would keep writing to the directory
// that was current when the first caller ran.
// Returns an error when the home directory is unavailable (no /tmp fallback).
func agentStatusFilePath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("cannot determine home directory: %w", err)
	}
	return filepath.Join(home, ".ssetunnel", "ssetunnel-agent.json"), nil
}

func writeAgentStatusFile(path string, info AgentStatusInfo) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		log.Printf("agent: status file: mkdir: %v", err)
		return
	}
	data, err := json.Marshal(info)
	if err != nil {
		log.Printf("agent: status file: marshal: %v", err)
		return
	}
	// Atomic write: write to a unique temp file then rename. This prevents
	// concurrent readers from seeing partial data, blocks symlink attacks
	// (os.Rename replaces symlinks rather than following them), and avoids
	// collisions when two writers start concurrently.
	f, err := os.CreateTemp(filepath.Dir(path), "ssetunnel-agent-*.tmp")
	if err != nil {
		log.Printf("agent: status file: temp: %v", err)
		return
	}
	tmp := f.Name()
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		log.Printf("agent: status file: write: %v", err)
		return
	}
	if err := f.Chmod(0o600); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		log.Printf("agent: status file: chmod: %v", err)
		return
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		log.Printf("agent: status file: close: %v", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("agent: status file: rename: %v", err)
		_ = os.Remove(tmp)
		return
	}
}

// startStatusHeartbeat refreshes the record every statusHeartbeatInterval
// until the returned stop function is called. The stop function waits for the
// goroutine to exit so a caller that removes the file next never races with an
// in-flight write.
func startStatusHeartbeat(path string, record AgentStatusInfo) (stop func()) {
	done := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		ticker := time.NewTicker(statusHeartbeatInterval)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				record.HeartbeatAt = time.Now()
				writeAgentStatusFile(path, record)
			}
		}
	}()
	return func() {
		close(done)
		wg.Wait()
	}
}

// removeAgentStatusFile deletes the status file only if it still contains
// the current process's PID, so a replacement agent's file is not removed.
// Uses an atomic rename-before-delete to close the TOCTOU window between
// the PID check and the removal.
func removeAgentStatusFile(path string) {
	data, err := readStatusFile(path)
	if err != nil {
		return // already gone or unreadable — nothing to clean
	}
	var info AgentStatusInfo
	if err := json.Unmarshal(data, &info); err != nil {
		return
	}
	if info.PID != os.Getpid() {
		return // another agent owns the file
	}
	// Rename away first so readers never see a half-deleted file.
	tmp := path + ".removing"
	if err := os.Rename(path, tmp); err != nil {
		// Rename failed (maybe already removed); fall back to direct remove.
		_ = os.Remove(path)
		return
	}
	_ = os.Remove(tmp)
}

// readStatusFile reads the status file with a size limit to prevent
// OOM from a crafted or corrupted file. It rejects non-regular files
// (symlinks, FIFOs, device files) to prevent blocking opens.
func readStatusFile(path string) ([]byte, error) {
	fi, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !fi.Mode().IsRegular() {
		return nil, fmt.Errorf("status file is not a regular file: %s", fi.Mode())
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(io.LimitReader(f, statusFileMaxBytes))
}

// rejectionLog remembers the last rejection this process reported. The browser
// UI poll paths call ReadExternalAgentStatus several times a second, so a
// leftover record must be reported once instead of on every read.
var rejectionLog struct {
	mu  sync.Mutex
	key string
}

// logRejectionOnce logs msg unless it repeats the previously logged rejection.
func logRejectionOnce(key, msg string) {
	rejectionLog.mu.Lock()
	repeat := rejectionLog.key == key
	rejectionLog.key = key
	rejectionLog.mu.Unlock()
	if !repeat {
		log.Printf("agent: status file: %s", msg)
	}
}

// ReadExternalAgentStatus checks for an agent status file written by a
// process outside the UI server (e.g. `cli agent run` or a service).
// It returns nil when no file exists, the file is corrupt, the recorded
// PID is dead, or the heartbeat has stopped (older than statusStaleAfter).
func ReadExternalAgentStatus() *AgentStatusInfo {
	path, err := agentStatusFilePath()
	if err != nil {
		return nil
	}
	data, err := readStatusFile(path)
	if err != nil {
		return nil
	}
	var info AgentStatusInfo
	if err := json.Unmarshal(data, &info); err != nil {
		logRejectionOnce("parse", fmt.Sprintf("parse error: %v", err))
		return nil
	}
	if info.PID <= 0 || !processAlive(info.PID) {
		if info.PID > 0 {
			logRejectionOnce(fmt.Sprintf("dead:%d", info.PID), fmt.Sprintf("pid %d not alive", info.PID))
		}
		return nil
	}
	// Freshness comes from the heartbeat, not from the record's own age: a
	// live agent keeps refreshing the record, while a crashed one leaves a
	// record that stops advancing. A record without a heartbeat was written by
	// a binary that predates heartbeats and cannot refresh itself, so the PID
	// probe above remains the only signal for it.
	if !info.HeartbeatAt.IsZero() && time.Since(info.HeartbeatAt) > statusStaleAfter {
		logRejectionOnce(
			fmt.Sprintf("stale:%d:%d", info.PID, info.HeartbeatAt.Unix()),
			fmt.Sprintf("entry stale (pid %d, last heartbeat %s)", info.PID, info.HeartbeatAt.Format(time.RFC3339)),
		)
		return nil
	}
	return &info
}
