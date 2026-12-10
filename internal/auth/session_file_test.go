package auth

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// testSessionDir sets up a temporary session directory and returns a cleanup func.
func testSessionDir(t *testing.T) func() {
	t.Helper()
	tmpDir := t.TempDir()
	// Override HOME for sessionDir()
	origHome := os.Getenv("HOME")
	os.Setenv("HOME", tmpDir)
	return func() { os.Setenv("HOME", origHome) }
}

func TestSaveAndLoadSession(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save a session
	err := SaveSession("http://server1:8080", "token1", "user1", "admin", "", time.Time{})
	if err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	// Load with matching server (same hostname)
	token, server, _, _, err := LoadSession("http://server1:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "token1" {
		t.Errorf("token = %q, want %q", token, "token1")
	}
	if server != "http://server1:8080" {
		t.Errorf("server = %q, want %q", server, "http://server1:8080")
	}
}

func TestLoadSession_NoMatch(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save a session
	err := SaveSession("http://server1:8080", "token1", "user1", "admin", "", time.Time{})
	if err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	// Load with different hostname (not just different port)
	token, server, _, _, err := LoadSession("http://other:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "" {
		t.Errorf("token = %q, want empty", token)
	}
	if server != "" {
		t.Errorf("server = %q, want empty", server)
	}
}

func TestLoadSession_Default(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save a session
	err := SaveSession("http://server1:8080", "token1", "user1", "admin", "", time.Time{})
	if err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	// Load with empty server (should return first entry)
	token, server, _, _, err := LoadSession("")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "token1" {
		t.Errorf("token = %q, want %q", token, "token1")
	}
	// resolvedServer should be the stored ServerURL, not the hostname key
	if server != "http://server1:8080" {
		t.Errorf("server = %q, want %q", server, "http://server1:8080")
	}
}

func TestSaveSession_MultipleServers(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save sessions for two different hosts
	if err := SaveSession("http://server1:8080", "token1", "user1", "admin", "", time.Time{}); err != nil {
		t.Fatalf("SaveSession server1: %v", err)
	}
	if err := SaveSession("https://server2.com", "token2", "user2", "viewer", "", time.Time{}); err != nil {
		t.Fatalf("SaveSession server2: %v", err)
	}

	// Load each
	token1, srv1, _, _, _ := LoadSession("http://server1:8080")
	if token1 != "token1" || srv1 != "http://server1:8080" {
		t.Errorf("server1: token=%q server=%q", token1, srv1)
	}

	token2, srv2, _, _, _ := LoadSession("https://server2.com")
	if token2 != "token2" || srv2 != "https://server2.com" {
		t.Errorf("server2: token=%q server=%q", token2, srv2)
	}

	// List servers (keys are hostnames)
	servers, err := SessionServers()
	if err != nil {
		t.Fatalf("SessionServers: %v", err)
	}
	if len(servers) != 2 {
		t.Errorf("SessionServers: got %d, want 2", len(servers))
	}
}

func TestLoadSession_NoFile(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Load without any session file
	token, server, _, _, err := LoadSession("")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "" || server != "" {
		t.Errorf("expected empty, got token=%q server=%q", token, server)
	}
}

func TestLoadSession_LegacyFormat(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Write legacy format (plain token)
	dir, _ := sessionDir()
	path := filepath.Join(dir, "session")
	os.WriteFile(path, []byte("legacy-token-123"), 0600)

	// Load should treat legacy format as empty (no server match)
	token, server, _, _, err := LoadSession("http://server:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	// Legacy format doesn't match any server
	if token != "" || server != "" {
		t.Errorf("legacy format should not match: token=%q server=%q", token, server)
	}
}

func TestSaveSession_Overwrite(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save initial
	if err := SaveSession("http://server:8080", "token1", "user1", "admin", "", time.Time{}); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	// Overwrite same host with different path/port
	if err := SaveSession("https://server/console", "token2", "user1", "admin", "", time.Time{}); err != nil {
		t.Fatalf("SaveSession overwrite: %v", err)
	}

	token, server, _, _, _ := LoadSession("http://server:8080")
	if token != "token2" {
		t.Errorf("token = %q, want %q after overwrite", token, "token2")
	}
	// ServerURL should be the latest saved URL
	if server != "https://server/console" {
		t.Errorf("server = %q, want %q", server, "https://server/console")
	}
}

func TestSaveSession_ExpiresAt(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	exp := time.Date(2026, 9, 30, 12, 0, 0, 0, time.UTC)
	if err := SaveSession("http://server:8080", "tok", "user", "admin", "http://console:8081", exp); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	token, server, consoleURL, expiresAt, err := LoadSession("http://server:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "tok" {
		t.Errorf("token = %q, want %q", token, "tok")
	}
	if server != "http://server:8080" {
		t.Errorf("server = %q", server)
	}
	if consoleURL != "http://console:8081" {
		t.Errorf("consoleURL = %q, want %q", consoleURL, "http://console:8081")
	}
	if !expiresAt.Equal(exp) {
		t.Errorf("expiresAt = %v, want %v", expiresAt, exp)
	}
}

func TestLoadSession_BackwardCompat_NoExpiresAt(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save without expires_at (old session)
	if err := SaveSession("http://server:8080", "tok", "user", "admin", "", time.Time{}); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	_, _, _, expiresAt, err := LoadSession("http://server:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if !expiresAt.IsZero() {
		t.Errorf("expiresAt = %v, want zero time for old session", expiresAt)
	}
}

func TestUpdateSessionToken_PreservesMetadata(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	exp := time.Date(2026, 10, 1, 12, 0, 0, 0, time.UTC)
	if err := SaveSession("http://server:8080", "old-tok", "alice", "admin", "http://console:8081", exp); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	// Update using a different path on the same host — should find the session
	newExp := time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC)
	if err := UpdateSessionToken("https://server/sse", "new-tok", newExp); err != nil {
		t.Fatalf("UpdateSessionToken: %v", err)
	}

	token, server, consoleURL, expiresAt, err := LoadSession("http://server:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "new-tok" {
		t.Errorf("token = %q, want %q", token, "new-tok")
	}
	// ServerURL should be updated to the caller's URL
	if server != "https://server/sse" {
		t.Errorf("server = %q, want %q (updated by UpdateSessionToken)", server, "https://server/sse")
	}
	if consoleURL != "http://console:8081" {
		t.Errorf("consoleURL = %q, want %q (should be preserved)", consoleURL, "http://console:8081")
	}
	if !expiresAt.Equal(newExp) {
		t.Errorf("expiresAt = %v, want %v", expiresAt, newExp)
	}

	// Verify username and role are preserved by reading the raw file.
	path, _ := SessionFilePath()
	data, _ := os.ReadFile(path)
	if !strings.Contains(string(data), `"username": "alice"`) {
		t.Errorf("username not preserved in session file: %s", data)
	}
	if !strings.Contains(string(data), `"role": "admin"`) {
		t.Errorf("role not preserved in session file: %s", data)
	}
}

func TestUpdateSessionToken_NoSession(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	err := UpdateSessionToken("http://nonexistent:8080", "tok", time.Now())
	if err == nil {
		t.Fatal("expected error for non-existent session")
	}
}

func TestSessionKey_HostOnly(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save with tunnel URL
	if err := SaveSession("https://example.com/sse", "tok1", "user", "admin", "https://example.com/console", time.Time{}); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	// Load with console URL (different path, same host) — should find it
	token, server, _, _, err := LoadSession("https://example.com/console")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "tok1" {
		t.Errorf("token = %q, want %q", token, "tok1")
	}
	// ServerURL should be the originally saved URL
	if server != "https://example.com/sse" {
		t.Errorf("server = %q, want %q", server, "https://example.com/sse")
	}

	// Load with a different port on the same host — should still find it
	token2, _, _, _, err := LoadSession("http://example.com:8080")
	if err != nil {
		t.Fatalf("LoadSession different port: %v", err)
	}
	if token2 != "tok1" {
		t.Errorf("token from different port = %q, want %q", token2, "tok1")
	}
}

func TestSessionKey_EdgeCases(t *testing.T) {
	tests := []struct {
		input string
		want  string
	}{
		{"https://example.com/sse", "example.com"},
		{"http://example.com:8080", "example.com"},
		{"example.com:8080", "example.com"},          // no scheme
		{"http://[::1]:8080", "::1"},                 // IPv6
		{"", ""},                                    // empty
		{"not-a-url", "not-a-url"},                  // no scheme, no colon — falls through as raw
	}
	for _, tt := range tests {
		got := sessionKey(tt.input)
		if got != tt.want {
			t.Errorf("sessionKey(%q) = %q, want %q", tt.input, got, tt.want)
		}
	}
}

func TestLoadSession_LegacyURLKeys(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Write a session file with old-style full-URL keys (as the prior version would)
	dir, _ := sessionDir()
	path := filepath.Join(dir, "session")
	oldJSON := `{
		"sessions": {
			"http://server1:8080": {
				"token": "old-token",
				"username": "alice",
				"role": "admin"
			}
		}
	}`
	os.WriteFile(path, []byte(oldJSON), 0600)

	// LoadSession should find the entry via hostname keying after migration
	token, server, _, _, err := LoadSession("http://server1:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if token != "old-token" {
		t.Errorf("token = %q, want %q", token, "old-token")
	}
	// ServerURL should be populated from the old key
	if server != "http://server1:8080" {
		t.Errorf("server = %q, want %q", server, "http://server1:8080")
	}
}

func TestSaveSession_StripsUserinfo(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	// Save with a URL containing credentials
	if err := SaveSession("http://admin:secret@server:8080", "tok", "user", "admin", "http://admin:secret@server:8081", time.Time{}); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	// Read raw file and verify no password
	path, _ := SessionFilePath()
	data, _ := os.ReadFile(path)
	if strings.Contains(string(data), "secret") {
		t.Errorf("session file contains password: %s", data)
	}

	// Load and verify URL is usable without credentials
	_, server, consoleURL, _, err := LoadSession("http://server:8080")
	if err != nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if strings.Contains(server, "admin") || strings.Contains(server, "secret") {
		t.Errorf("server URL contains credentials: %q", server)
	}
	if strings.Contains(consoleURL, "admin") || strings.Contains(consoleURL, "secret") {
		t.Errorf("consoleURL contains credentials: %q", consoleURL)
	}
}

func TestSessionServers_ReturnsFullURLs(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	SaveSession("http://server1:8080", "tok1", "user1", "admin", "", time.Time{})
	SaveSession("https://server2.com/sse", "tok2", "user2", "viewer", "", time.Time{})

	servers, err := SessionServers()
	if err != nil {
		t.Fatalf("SessionServers: %v", err)
	}
	if len(servers) != 2 {
		t.Fatalf("SessionServers: got %d, want 2", len(servers))
	}
	// Should return full URLs, not hostnames
	for _, srv := range servers {
		if !strings.Contains(srv, "://") {
			t.Errorf("SessionServers returned hostname %q, want full URL", srv)
		}
	}
}

func TestSetDefaultConsoleAgent(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	if err := SaveSession("http://server:8080", "tok", "user", "admin", "", time.Time{}); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}
	if err := SetDefaultConsoleAgent("http://server:8080", "mydevbox"); err != nil {
		t.Fatalf("SetDefaultConsoleAgent: %v", err)
	}
	entry, err := LoadSessionEntry("http://server:8080")
	if err != nil {
		t.Fatalf("LoadSessionEntry: %v", err)
	}
	if entry == nil || entry.DefaultAgent != "mydevbox" {
		t.Fatalf("DefaultAgent = %+v, want %q", entry, "mydevbox")
	}

	// A re-login replaces credential metadata and keeps the local preference.
	if err := SaveSession("https://server/console", "tok2", "user", "admin", "", time.Time{}); err != nil {
		t.Fatalf("SaveSession re-login: %v", err)
	}
	if entry, err = LoadSessionEntry("http://server:8080"); err != nil {
		t.Fatalf("LoadSessionEntry after re-login: %v", err)
	}
	if entry == nil || entry.DefaultAgent != "mydevbox" {
		t.Fatalf("re-login lost DefaultAgent: %+v", entry)
	}

	// A token refresh keeps it too.
	if err := UpdateSessionToken("http://server:8080", "tok3", time.Now()); err != nil {
		t.Fatalf("UpdateSessionToken: %v", err)
	}
	if entry, err = LoadSessionEntry("http://server:8080"); err != nil {
		t.Fatalf("LoadSessionEntry after refresh: %v", err)
	}
	if entry == nil || entry.DefaultAgent != "mydevbox" {
		t.Fatalf("token refresh lost DefaultAgent: %+v", entry)
	}

	if err := SetDefaultConsoleAgent("http://server:8080", ""); err != nil {
		t.Fatalf("SetDefaultConsoleAgent clear: %v", err)
	}
	if entry, err = LoadSessionEntry("http://server:8080"); err != nil {
		t.Fatalf("LoadSessionEntry after clear: %v", err)
	}
	if entry == nil || entry.DefaultAgent != "" {
		t.Fatalf("DefaultAgent not cleared: %+v", entry)
	}
}

func TestSetDefaultConsoleAgent_NoSession(t *testing.T) {
	cleanup := testSessionDir(t)
	defer cleanup()

	if err := SetDefaultConsoleAgent("http://other:8080", "mydevbox"); err == nil {
		t.Fatal("SetDefaultConsoleAgent for a host with no session returned nil")
	}
}
