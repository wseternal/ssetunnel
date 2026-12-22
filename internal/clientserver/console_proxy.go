package clientserver

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/wseternal/ssetunnel/internal/clientapp"
	"github.com/wseternal/ssetunnel/internal/moduleapi"
)

const consoleProxyPrefix = "/api/v1"

// consoleProxyRequestHeaders are the request headers forwarded to the console.
// The browser's launch secret stays here, and only the console session header
// from the Shell and Desktop pages travels on.
var consoleProxyRequestHeaders = []string{
	"Content-Type",
	"X-SSET-Session",
}

// consoleProxyResponseHeaders are the console response headers the Shell and
// Desktop pages read. Everything else stays out of the browser.
var consoleProxyResponseHeaders = []string{
	"Content-Type",
	"X-SSET-Session",
	"X-SSET-Shell-Session",
	"X-SSET-Heartbeat-Ms",
}

// handleConsoleProxy forwards an authenticated browser request to the console
// API with the saved session token and streams the answer back.
//
// The route list in registerAPIRoutes is explicit, so the forwarded path is
// always one of the console API paths the shared Shell and Desktop pages call.
// The launch secret is validated by authMiddleware and stripped here: the
// console never sees this surface's credential. The saved session resolves on
// every request, so a login from the UI takes effect at once.
func (s *Server) handleConsoleProxy(w http.ResponseWriter, r *http.Request) {
	// Shell and Remote Desktop streams live far longer than the server's
	// 30-second whole-request deadlines. Clear both deadlines for this request
	// only; the launch-secret boundary and the console's heartbeat still bound it.
	clearProxyDeadlines(w)

	requestURI := r.URL.RequestURI()
	if !strings.HasPrefix(requestURI, consoleProxyPrefix) {
		writeError(w, http.StatusNotFound, "unknown console route")
		return
	}
	path := strings.TrimPrefix(requestURI, consoleProxyPrefix)
	if path == "" || path[0] != '/' || strings.HasPrefix(path, "//") {
		writeError(w, http.StatusNotFound, "unknown console route")
		return
	}

	client, err := clientapp.NewConsoleProxyClient()
	if err != nil {
		log.Printf("api: console proxy unavailable: %v", err)
		if errors.Is(err, clientapp.ErrLoginRequired) || errors.Is(err, clientapp.ErrSessionExpired) {
			writeError(w, http.StatusUnauthorized, "console session expired")
			return
		}
		writeError(w, http.StatusServiceUnavailable, "console session unavailable")
		return
	}

	header := make(http.Header)
	for _, key := range consoleProxyRequestHeaders {
		if v := r.Header.Get(key); v != "" {
			header.Set(key, v)
		}
	}

	resp, err := client.Do(r.Context(), r.Method, path, header, r.Body)
	if err != nil {
		if !proxyClientGone(r, err) {
			log.Printf("api: console proxy %s %s: %v", r.Method, r.URL.Path, err)
		}
		writeError(w, http.StatusBadGateway, "console unreachable")
		return
	}
	defer resp.Body.Close()

	for _, key := range consoleProxyResponseHeaders {
		if v := resp.Header.Get(key); v != "" {
			w.Header().Set(key, v)
		}
	}
	// The surface's headers are already set by securityHeaders; Cache-Control
	// stays no-store.
	w.WriteHeader(resp.StatusCode)
	flush(w)

	// Stream with a flush per write so a long SSE stream reaches the browser
	// as the console produces it.
	if err := moduleapi.CopyStream(w, resp.Body); err != nil && !proxyClientGone(r, err) {
		log.Printf("api: console proxy body %s %s: %v", r.Method, r.URL.Path, err)
	}
}

// proxyClientGone reports whether a proxy error is the normal consequence of
// the browser abandoning the request (tab leave, logout, reload, page close).
// Those cancellations are expected and must not be logged as proxy failures.
func proxyClientGone(r *http.Request, err error) bool {
	return r.Context().Err() != nil || errors.Is(err, context.Canceled)
}
