package consoleserver

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestWithPrefix(t *testing.T) {
	t.Parallel()

	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Inner-Path", r.URL.Path)
		w.WriteHeader(http.StatusOK)
	})

	tests := []struct {
		name      string
		method    string
		path      string
		wantCode  int
		wantAllow string
		wantPath  string
	}{
		{
			name:     "bare prefix serves the root",
			method:   http.MethodGet,
			path:     "/console",
			wantCode: http.StatusOK,
			wantPath: "/",
		},
		{
			name:     "bare prefix keeps serving the root with a query",
			method:   http.MethodGet,
			path:     "/console?tab=agents",
			wantCode: http.StatusOK,
			wantPath: "/",
		},
		{
			name:     "prefixed root is stripped",
			method:   http.MethodGet,
			path:     "/console/",
			wantCode: http.StatusOK,
			wantPath: "/",
		},
		{
			name:     "prefixed api path is stripped",
			method:   http.MethodGet,
			path:     "/console/api/v1/users",
			wantCode: http.StatusOK,
			wantPath: "/api/v1/users",
		},
		{
			name:     "outside the prefix is not found",
			method:   http.MethodGet,
			path:     "/consolexyz",
			wantCode: http.StatusNotFound,
		},
		{
			name:      "options star is refused above routing",
			method:    http.MethodOptions,
			path:      "*",
			wantCode:  http.StatusMethodNotAllowed,
			wantAllow: "OPTIONS, GET, HEAD",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(tt.method, tt.path, nil)
			WithPrefix("/console", inner).ServeHTTP(rec, req)

			if rec.Code != tt.wantCode {
				t.Fatalf("status = %d, want %d", rec.Code, tt.wantCode)
			}
			if got := rec.Header().Get("Location"); got != "" {
				t.Fatalf("Location = %q, want no redirect", got)
			}
			if got := rec.Header().Get("Allow"); got != tt.wantAllow {
				t.Fatalf("Allow = %q, want %q", got, tt.wantAllow)
			}
			if got := rec.Header().Get("X-Inner-Path"); got != tt.wantPath {
				t.Fatalf("inner path = %q, want %q", got, tt.wantPath)
			}
			if tt.wantCode == http.StatusOK {
				return
			}
			// 404 and 405 are response classes the mount itself writes: they
			// must carry the headers the console declares above its router.
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Fatalf("Cache-Control = %q, want no-store", got)
			}
			if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
				t.Fatalf("X-Content-Type-Options = %q, want nosniff", got)
			}
		})
	}
}
