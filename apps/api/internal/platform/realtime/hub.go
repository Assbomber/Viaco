// Package realtime fans messages out to live subscribers, in one process (Hub)
// or across several API instances (Postgres).
package realtime

import (
	"context"
	"errors"
	"sync"
)

// subscriberBuffer is how far a subscriber may fall behind before it is
// disconnected, so that one slow client never blocks the others.
const subscriberBuffer = 64

// ErrClosed is returned when publishing on a closed broker.
var ErrClosed = errors.New("realtime: broker is closed")

// Hub delivers published payloads to the subscribers in this process. Delivery
// is best effort: a subscriber whose channel closes has missed messages and
// must reload what it shows before subscribing again.
type Hub struct {
	mu     sync.Mutex
	subs   map[chan []byte]struct{}
	closed bool
}

// NewHub returns an empty Hub.
func NewHub() *Hub {
	return &Hub{subs: map[chan []byte]struct{}{}}
}

// Publish delivers payload to every current subscriber.
func (h *Hub) Publish(_ context.Context, payload []byte) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return ErrClosed
	}
	for ch := range h.subs {
		select {
		case ch <- payload:
		default:
			h.drop(ch)
		}
	}
	return nil
}

// Subscribe returns a channel of payloads and a function that ends the
// subscription. The channel closes when the subscription ends for any reason.
func (h *Hub) Subscribe() (<-chan []byte, func()) {
	ch := make(chan []byte, subscriberBuffer)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		close(ch)
		return ch, func() {}
	}
	h.subs[ch] = struct{}{}
	return ch, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		h.drop(ch)
	}
}

// Disconnect ends every subscription, for example after messages were lost.
func (h *Hub) Disconnect() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		h.drop(ch)
	}
}

// Close ends every subscription and refuses new ones, so that long-lived
// requests finish when the server shuts down.
func (h *Hub) Close() {
	h.mu.Lock()
	h.closed = true
	h.mu.Unlock()
	h.Disconnect()
}

// drop removes and closes ch once. h.mu must be held.
func (h *Hub) drop(ch chan []byte) {
	if _, ok := h.subs[ch]; ok {
		delete(h.subs, ch)
		close(ch)
	}
}
