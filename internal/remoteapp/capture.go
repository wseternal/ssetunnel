//go:build (darwin || windows || linux) && !purego

package remoteapp

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"time"

	"github.com/deepteams/webp"
	"github.com/go-vgo/robotgo"
)

// webpQuality controls the WebP encoding quality (0–100).
// 75 provides crisp text rendering at ~80–250 KB per 1080p frame.
const webpQuality = 75

// defaultMaxFPS is the initial streaming frame rate cap.
const defaultMaxFPS = 1

// minFPS and maxFPS bound the user-adjustable streaming FPS range.
const (
	minFPS      = 1
	maxFPSLimit = 30
)

// fpsToInterval converts a target FPS value to a time.Ticker interval.
// Clamps to [minFPS, maxFPSLimit] for safety.
func fpsToInterval(fps int) time.Duration {
	if fps < minFPS {
		fps = minFPS
	}
	if fps > maxFPSLimit {
		fps = maxFPSLimit
	}
	return time.Second / time.Duration(fps)
}

// captureImg is a test seam: production code calls robotgo.CaptureImg,
// tests substitute a synthetic image source.
var captureImg = robotgo.CaptureImg

// checkScreenAccessFn is a test seam for the pre-flight permission check.
// Production code calls checkScreenAccess (platform-specific); tests may
// substitute a no-op to bypass the macOS permission gate.
var checkScreenAccessFn = checkScreenAccess

// isDisplayUnavailableFn is a test seam for the display-unavailable check.
// Production code calls isDisplayUnavailable (platform-specific); tests
// substitute a string-matching implementation to avoid platform API deps.
var isDisplayUnavailableFn = isDisplayUnavailable

// maxConsecutiveCaptureFails is the number of consecutive capture failures
// before the loop gives up and returns an error (circuit breaker).
const maxConsecutiveCaptureFails = 10

// maxConsecutiveEncodeFails is the number of consecutive WebP encode failures
// before the loop gives up and returns an error (independent of capture).
const maxConsecutiveEncodeFails = 10

// maxConsecutiveTransientFails is the number of consecutive display-unavailable
// failures after which an extra warning is logged. Unlike a circuit breaker,
// the capture loop never gives up on transient failures — they always resolve
// when the display becomes available (e.g. after VNC reconnect, monitor wake).
// The exponential backoff (capped at transientBackoffCap) keeps retry cost low.
var maxConsecutiveTransientFails = 30

// transientBackoffBase is the initial backoff delay after the first consecutive
// transient failure. Doubles on each subsequent failure up to transientBackoffCap.
var transientBackoffBase = 200 * time.Millisecond

// transientBackoffCap bounds the exponential backoff for transient failures.
var transientBackoffCap = 5 * time.Second

// defaultEncoderOpts is the shared EncoderOptions used for every WebP encode.
// Hoisted to avoid allocating a new struct on every frame.
var defaultEncoderOpts = &webp.EncoderOptions{Quality: webpQuality, Method: 4}

// CaptureLoop captures the primary display and writes WebP-encoded
// screenshots as typed frames to w. It runs until ctx is canceled or w
// returns an error. Log events are also written to w for observability.
//
// Capture strategy: an initial screenshot is taken on startup so the
// frontend receives the first frame immediately. After that, screenshots
// are taken when the forceCapture channel is signaled (manual refresh
// from the command palette) or when streaming mode is active (ticker
// driven by the current maxFPS setting).
//
// The streaming channel toggles continuous capture: true starts a ticker
// at the current maxFPS interval (default 1 FPS); false stops it.
// The ticker is created and destroyed inside the capture goroutine.
//
// The maxFPS channel adjusts the streaming FPS cap live: sending an int
// (1–30) resets the ticker interval immediately. Changes are only
// meaningful while streaming is active.
//
// The forceCapture channel triggers an immediate capture when signaled.
// During streaming, force signals are coalesced with the tick schedule:
// a force signal triggers a capture only if the minimum interval has
// elapsed since the last sent frame; otherwise it is dropped.
//
// fpsCallback, if non-nil, is invoked once per second while streaming
// with the current maxFPS setting for metric reporting.
//
// If w is a *lockedWriter (as used by ProxyRemoteApp), all frame and log
// writes are mutex-guarded for concurrent safety.
func CaptureLoop(ctx context.Context, w io.Writer, forceCapture <-chan struct{}, streaming <-chan bool, maxFPS <-chan int, fpsCallback func(int)) error {
	// Detect lockedWriter for mutex-guarded writes.
	lw, _ := w.(*lockedWriter)

	// Snapshot transient-failure config once at startup so the
	// inner closure only reads local variables (race-free with
	// tests that override the package-level vars).
	localMaxTransient := maxConsecutiveTransientFails
	localBackoffBase := transientBackoffBase
	localBackoffCap := transientBackoffCap

	// Reuse buffer across frames to avoid ~150 KB/frame allocation.
	var buf bytes.Buffer
	captureFails := 0
	encodeFails := 0
	transientFails := 0
	var lastFrameAt time.Time // tracks last frame send time for rate limiting

	writeLog := func(severity, message string) {
		if lw != nil {
			_ = lw.writeLogEvent(severity, message)
		} else {
			_ = WriteLogEvent(w, severity, message)
		}
	}
	writeScreenshot := func(webpData []byte) error {
		if lw != nil {
			return lw.writeScreenshotWithTimestamp(webpData, time.Now())
		}
		return WriteScreenshotWithTimestamp(w, webpData, time.Now())
	}

	// captureAndSend captures a screenshot and writes it as a WebP frame.
	// Returns (isTransient=true, err=nil) when capture fails due to the
	// display being unavailable (monitor off/sleeping, ScreenCaptureKit
	// not ready after VNC disconnect) — the caller may log the event
	// without tripping the circuit breaker.
	// Returns (false, err) when a non-transient write/encode error occurs.
	captureAndSend := func() (bool, error) {
		captured, err := captureImg()
		if err != nil {
			if isDisplayUnavailableFn(err) {
				captureFails = 0 // display-off invalidates prior fail history
				transientFails++
				// Exponential backoff after 3 consecutive transient failures.
				// Transient failures (display sleeping, ScreenCaptureKit not
				// ready after virtual display transitions) are retried
				// indefinitely — they always resolve when the display
				// becomes available again.
				if transientFails > 3 {
					backoff := localBackoffBase * time.Duration(1<<min(transientFails-3, 6))
					if backoff > localBackoffCap {
						backoff = localBackoffCap
					}
					if transientFails == localMaxTransient {
						log.Printf("remoteapp: capture: display unavailable (%d consecutive, still retrying with %v backoff): %v",
							transientFails, backoff, err)
						writeLog("warn", fmt.Sprintf("display unavailable (%d consecutive, still retrying): %v",
							transientFails, err))
					}
					log.Printf("remoteapp: capture: display unavailable (%d consecutive, backing off %v): %v",
						transientFails, backoff, err)
					writeLog("warn", fmt.Sprintf("display unavailable (%d, retry in %v): %v",
						transientFails, backoff, err))
					select {
					case <-time.After(backoff):
					case <-ctx.Done():
						return false, ctx.Err()
					}
				} else {
					log.Printf("remoteapp: capture: display unavailable (%d consecutive): %v",
						transientFails, err)
					writeLog("warn", fmt.Sprintf("display unavailable (refresh to retry): %v", err))
				}
				return true, nil
			}
			transientFails = 0 // non-display error resets transient counter
			captureFails++
			if captureFails >= maxConsecutiveCaptureFails {
				writeLog("error", fmt.Sprintf("capture circuit breaker: %d consecutive failures: %v", captureFails, err))
				return false, fmt.Errorf("capture failed %d consecutive times: %w", captureFails, err)
			}
			log.Printf("remoteapp: capture: %v (attempt %d/%d)", err, captureFails, maxConsecutiveCaptureFails)
			writeLog("warn", fmt.Sprintf("capture failed (attempt %d/%d): %v", captureFails, maxConsecutiveCaptureFails, err))
			return false, nil // non-fatal
		}
		captureFails = 0   // reset on success
		transientFails = 0 // reset on success

		buf.Reset()
		if err := webp.Encode(&buf, captured, defaultEncoderOpts); err != nil {
			encodeFails++
			if encodeFails >= maxConsecutiveEncodeFails {
				writeLog("error", fmt.Sprintf("webp encode circuit breaker: %d consecutive failures: %v", encodeFails, err))
				return false, fmt.Errorf("webp encode failed %d consecutive times: %w", encodeFails, err)
			}
			log.Printf("remoteapp: webp encode: %v (attempt %d/%d)", err, encodeFails, maxConsecutiveEncodeFails)
			writeLog("warn", fmt.Sprintf("webp encode failed (attempt %d/%d): %v", encodeFails, maxConsecutiveEncodeFails, err))
			return false, nil // non-fatal
		}
		encodeFails = 0 // reset on success

		if err := writeScreenshot(buf.Bytes()); err != nil {
			return false, err
		}
		lastFrameAt = time.Now()
		return false, nil
	}

	// maybeCapture triggers a capture, respecting the streaming rate cap.
	// When force=true and streaming is active, the capture is skipped if
	// less than the current FPS interval has elapsed since the last frame
	// (coalesce force-refresh into the tick schedule). When not streaming,
	// force captures immediately.
	maybeCapture := func(force bool, isStreaming bool, currentFPS int) error {
		interval := fpsToInterval(currentFPS)
		if force && isStreaming && !lastFrameAt.IsZero() && time.Since(lastFrameAt) < interval {
			return nil // coalesced: streaming tick will deliver the next frame
		}
		_, err := captureAndSend()
		return err
	}

	// Pre-flight: verify screen recording permission on platforms that
	// support the check. On macOS (CGO) this calls CGPreflightScreenCaptureAccess;
	// on other platforms the hook is a no-op.
	if err := checkScreenAccessFn(); err != nil {
		writeLog("error", err.Error())
		return err
	}

	writeLog("info", "capture started (manual refresh only)")

	// Initial capture on startup so the frontend receives the first frame.
	if transient, err := captureAndSend(); err != nil {
		return err
	} else if transient {
		writeLog("info", "display unavailable at startup, will retry on next manual refresh")
	}

	// isStreaming tracks the current streaming state.
	// ticker is non-nil only while streaming.
	// currentMaxFPS tracks the live FPS cap for the ticker.
	isStreaming := false
	currentMaxFPS := defaultMaxFPS
	var ticker *time.Ticker
	var tickC <-chan time.Time

	// fpsTimer fires once per second for FPS metric reporting.
	var fpsTimerC <-chan time.Time
	var fpsTimer *time.Ticker

	for {
		select {
		case <-ctx.Done():
			if ticker != nil {
				ticker.Stop()
			}
			if fpsTimer != nil {
				fpsTimer.Stop()
			}
			writeLog("info", "capture stopped (context canceled)")
			return ctx.Err()
		case on, ok := <-streaming:
			if !ok {
				// Channel closed: stop any active ticker before disabling the case.
				if ticker != nil {
					ticker.Stop()
					ticker = nil
					tickC = nil
				}
				if fpsTimer != nil {
					fpsTimer.Stop()
					fpsTimer = nil
					fpsTimerC = nil
				}
				isStreaming = false
				streaming = nil // disable select case
				continue
			}
			if on == isStreaming {
				continue // no state change
			}
			isStreaming = on
			if isStreaming {
				currentMaxFPS = defaultMaxFPS
				ticker = time.NewTicker(fpsToInterval(currentMaxFPS))
				tickC = ticker.C
				fpsTimer = time.NewTicker(time.Second)
				fpsTimerC = fpsTimer.C
				writeLog("info", fmt.Sprintf("streaming started (%d FPS cap)", currentMaxFPS))
			} else {
				if ticker != nil {
					ticker.Stop()
					ticker = nil
					tickC = nil
				}
				if fpsTimer != nil {
					fpsTimer.Stop()
					fpsTimer = nil
					fpsTimerC = nil
				}
				writeLog("info", "streaming stopped")
			}
		case newFPS, ok := <-maxFPS:
			if !ok {
				maxFPS = nil // disable select case
				continue
			}
			if newFPS < minFPS {
				newFPS = minFPS
			}
			if newFPS > maxFPSLimit {
				newFPS = maxFPSLimit
			}
			currentMaxFPS = newFPS
			if isStreaming && ticker != nil {
				ticker.Reset(fpsToInterval(currentMaxFPS))
				writeLog("info", fmt.Sprintf("streaming FPS adjusted to %d", currentMaxFPS))
			}
		case <-fpsTimerC:
			if isStreaming && fpsCallback != nil {
				fpsCallback(currentMaxFPS)
			}
		case <-tickC:
			if err := maybeCapture(false, true, currentMaxFPS); err != nil {
				return err
			}
		case <-forceCapture:
			writeLog("info", "force capture requested")
			if err := maybeCapture(true, isStreaming, currentMaxFPS); err != nil {
				return err
			}
		}
	}
}

// GetScreenSize returns the primary display dimensions.
func GetScreenSize() (width, height int) {
	return robotgo.GetScreenSize()
}

// Enabled reports whether the remote app feature is compiled in.
func Enabled() bool { return true }
