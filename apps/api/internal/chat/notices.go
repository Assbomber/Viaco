package chat

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TripNotices tells a trip's crew, and travelers waiting to join, that the
// trip changed.
type TripNotices struct {
	pool   *pgxpool.Pool
	events Publisher
}

// NewTripNotices announces trip changes on events.
func NewTripNotices(pool *pgxpool.Pool, events Publisher) *TripNotices {
	return &TripNotices{pool: pool, events: events}
}

// PostUpdate adds the host's notice to the crew chat, inside the transaction
// that changes the trip. It does nothing if there is no crew chat.
func (n *TripNotices) PostUpdate(ctx context.Context, tx pgx.Tx, tripID, hostID, body string) error {
	// As for messages: lock the conversation so that ids follow commit order.
	var conversationID string
	err := tx.QueryRow(ctx, `
		SELECT id FROM chat_conversations WHERE trip_id = $1 AND kind = 'crew' FOR NO KEY UPDATE
	`, tripID).Scan(&conversationID)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return fmt.Errorf("find crew conversation: %w", err)
	}
	if runes := []rune(body); len(runes) > MaxBodyLen {
		body = string(runes[:MaxBodyLen-1]) + "…"
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO chat_messages (conversation_id, sender_id, client_msg_id, body, kind)
		VALUES ($1, $2, gen_random_uuid(), $3, $4)
	`, conversationID, hostID, body, MessageTripUpdate); err != nil {
		return fmt.Errorf("insert trip notice: %w", err)
	}
	return nil
}

// TripChanged makes open pages reload. Like every event it is best effort: the
// change is already committed.
func (n *TripNotices) TripChanged(ctx context.Context, tripID string) {
	// Announce it even if the request ended.
	ctx = context.WithoutCancel(ctx)
	rows, err := n.pool.Query(ctx, `
		SELECT host_id::text FROM trips WHERE id = $1
		UNION ALL
		SELECT user_id::text FROM trip_memberships WHERE trip_id = $1 AND status IN ('approved', 'pending')
	`, tripID)
	var audience []string
	if err == nil {
		audience, err = pgx.CollectRows(rows, pgx.RowTo[string])
	}
	if err != nil {
		slog.ErrorContext(ctx, "list audience of changed trip", "err", err, "trip_id", tripID)
		return
	}
	n.events.Publish(ctx, Event{Type: EventMembership, TripID: tripID, Audience: audience})
}
