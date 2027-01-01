package chat

import (
	"context"
	"encoding/json"
	"log/slog"
)

// Broker carries events to every API instance (platform/realtime implements it
// on Postgres; another transport only has to satisfy this interface).
type Broker interface {
	Publish(ctx context.Context, payload []byte) error
	Subscribe() (<-chan []byte, func())
}

// EventType says what changed.
type EventType string

const (
	EventMessage        EventType = "message"
	EventMessageDeleted EventType = "message_deleted"
	// EventMembership means a trip's requests or members changed.
	EventMembership EventType = "membership"
)

// Event tells clients to reload something. It carries ids only, never content.
type Event struct {
	Type           EventType `json:"type"`
	TripID         string    `json:"trip_id"`
	ConversationID string    `json:"conversation_id,omitempty"`
	MessageID      int64     `json:"message_id,omitempty"`
	// Audience are the users who may receive the event, decided under the same
	// lock as the change. It is not sent to clients.
	Audience []string `json:"audience,omitempty"`
}

// Events publishes chat and membership events.
type Events struct{ broker Broker }

// NewEvents publishes on broker.
func NewEvents(broker Broker) *Events { return &Events{broker: broker} }

// Publish announces a committed change. Delivery is best effort: the change is
// already stored and clients reload when they reconnect, so failures are only
// logged.
func (e *Events) Publish(ctx context.Context, ev Event) {
	payload, err := json.Marshal(ev)
	if err == nil {
		// The change is committed: announce it even if the request was cancelled.
		err = e.broker.Publish(context.WithoutCancel(ctx), payload)
	}
	if err != nil {
		slog.ErrorContext(ctx, "publish chat event", "err", err, "type", ev.Type, "trip_id", ev.TripID)
	}
}
