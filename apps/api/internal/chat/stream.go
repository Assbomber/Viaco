package chat

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/labstack/echo/v5"
)

const (
	// streamHeartbeat keeps proxies from closing an idle stream.
	streamHeartbeat = 15 * time.Second
	// streamMaxAge ends a stream so that the client reconnects and its session
	// is checked again.
	streamMaxAge = 10 * time.Minute
	// maxStreamsPerUser bounds open tabs per API instance.
	maxStreamsPerUser = 6
)

type streamLimiter struct {
	mu    sync.Mutex
	open  map[string]int
	limit int
}

func newStreamLimiter(limit int) *streamLimiter {
	return &streamLimiter{open: map[string]int{}, limit: limit}
}

func (l *streamLimiter) acquire(userID string) (release func(), ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.open[userID] >= l.limit {
		return nil, false
	}
	l.open[userID]++
	return func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		if l.open[userID]--; l.open[userID] == 0 {
			delete(l.open, userID)
		}
	}, true
}

// Stream sends the user's events as Server-Sent Events. It first sends a
// "ready" event: the client then reloads what it shows, which covers anything
// that changed while it was not connected.
func (h *Handler) Stream(c *echo.Context) error {
	return withUser(c, func(userID string) error {
		release, ok := h.streams.acquire(userID)
		if !ok {
			return httpx.Error(c, http.StatusTooManyRequests, "too many open chat connections")
		}
		defer release()
		events, unsubscribe := h.broker.Subscribe()
		defer unsubscribe()

		w := c.Response()
		header := w.Header()
		header.Set(echo.HeaderContentType, "text/event-stream")
		// no-transform stops proxies from compressing, and so buffering, the stream.
		header.Set("Cache-Control", "private, no-store, no-transform")
		header.Set("X-Accel-Buffering", "no")
		w.WriteHeader(http.StatusOK)

		flusher := http.NewResponseController(w)
		write := func(frame string) bool {
			if _, err := fmt.Fprint(w, frame); err != nil {
				return false
			}
			return flusher.Flush() == nil
		}
		if !write("event: ready\ndata: {}\n\n") {
			return nil
		}

		heartbeat := time.NewTicker(streamHeartbeat)
		defer heartbeat.Stop()
		expired := time.After(streamMaxAge)
		ctx := c.Request().Context()
		for {
			select {
			case <-ctx.Done():
				return nil
			case <-expired:
				return nil
			case <-heartbeat.C:
				if !write(": ping\n\n") {
					return nil
				}
			case payload, open := <-events:
				if !open {
					return nil
				}
				frame, ok := frameFor(userID, payload)
				if ok && !write(frame) {
					return nil
				}
			}
		}
	})
}

// frameFor renders an event for userID, if they are in its audience.
func frameFor(userID string, payload []byte) (string, bool) {
	var ev Event
	if err := json.Unmarshal(payload, &ev); err != nil {
		slog.Error("decode chat event", "err", err)
		return "", false
	}
	if !slices.Contains(ev.Audience, userID) {
		return "", false
	}
	ev.Audience = nil
	data, err := json.Marshal(ev)
	if err != nil {
		slog.Error("encode chat event", "err", err)
		return "", false
	}
	return "data: " + string(data) + "\n\n", true
}
