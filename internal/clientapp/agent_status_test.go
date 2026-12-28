package clientapp

import (
	"os"
	"testing"
	"time"
)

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
			path, err := agentStatusFilePath()
			if err != nil {
				t.Fatalf("status file path: %v", err)
			}
			// The production writer keeps the on-disk shape under test: a field
			// dropped from the JSON encoder fails here, not in the browser.
			writeAgentStatusFile(path, AgentStatusInfo{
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
