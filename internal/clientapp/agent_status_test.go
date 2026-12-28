package clientapp

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// writeStatusRecord writes an agent status record into a throwaway HOME so the
// reader's file path resolution is exercised end to end. The record uses the
// test process's own PID because the reader's only liveness probe is the OS.
func writeStatusRecord(t *testing.T, info AgentStatusInfo) {
	t.Helper()
	path, err := agentStatusFilePath()
	if err != nil {
		t.Fatalf("status file path: %v", err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	data, err := json.Marshal(info)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatalf("write status file: %v", err)
	}
}

// TestReadExternalAgentStatusFreshness pins the two-way requirement on the
// freshness signal: a live agent stays visible no matter how long it has been
// running, and a record that stopped refreshing is rejected promptly.
func TestReadExternalAgentStatusFreshness(t *testing.T) {
	t.Setenv("HOME", t.TempDir())

	tests := []struct {
		name     string
		started  time.Time
		beat     time.Time
		wantLive bool
	}{
		{
			// Regression: a healthy agent past seven days of uptime must stay
			// visible. The record's start time ages forever; only the heartbeat
			// proves the process still owns it.
			name:     "long uptime with current heartbeat",
			started:  time.Now().Add(-8 * 24 * time.Hour),
			beat:     time.Now(),
			wantLive: true,
		},
		{
			// A crashed agent leaves its record behind. Once the heartbeat stops
			// arriving the UI must stop treating it as running.
			name:     "recent start but heartbeat stopped",
			started:  time.Now(),
			beat:     time.Now().Add(-2 * statusStaleAfter),
			wantLive: false,
		},
		{
			// Records written by a pre-heartbeat binary cannot be judged by
			// freshness; liveness falls back to the PID probe.
			name:     "legacy record without heartbeat",
			started:  time.Now().Add(-8 * 24 * time.Hour),
			wantLive: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			writeStatusRecord(t, AgentStatusInfo{
				PID:         os.Getpid(),
				StartedAt:   tt.started,
				HeartbeatAt: tt.beat,
				ServerURL:   "https://example.test/sse",
			})
			if got := ReadExternalAgentStatus() != nil; got != tt.wantLive {
				t.Fatalf("live=%v, want %v", got, tt.wantLive)
			}
		})
	}
}
