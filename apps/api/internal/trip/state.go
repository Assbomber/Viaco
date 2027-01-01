package trip

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// LockStrength selects the row lock LockState takes on a trip.
type LockStrength string

const (
	// LockForShare keeps the trip and its membership stable while other
	// readers proceed (sending a message).
	LockForShare LockStrength = "FOR SHARE"
	// LockForUpdate serializes writers (status, seats and membership changes).
	LockForUpdate LockStrength = "FOR UPDATE"
)

// State is what other domains need to know about a trip to authorize actions.
type State struct {
	ID     string
	HostID string
	// Open reports that the trip is published and has not closed. A closed
	// trip is read-only and has no chat.
	Open bool
	// Joinable reports that travelers may still ask to join: the trip is open
	// and its end date has not passed (UTC). Seats are checked separately.
	Joinable       bool
	SeatsAvailable int
}

// LockState reads a trip's State inside tx, locking the trip row until the
// transaction ends. Every write that depends on the trip must take this lock
// first, which also gives all writers the same lock order.
func LockState(ctx context.Context, tx pgx.Tx, tripID string, lock LockStrength) (State, error) {
	if !isUUID(tripID) {
		return State{}, ErrNotFound
	}
	s := State{ID: tripID}
	err := tx.QueryRow(ctx, `
		SELECT host_id,
		       status = 'published' AND closes_at > now(),
		       status = 'published' AND closes_at > now() AND end_date >= (now() AT TIME ZONE 'utc')::date,
		       open_seats - seats_filled
		FROM trips
		WHERE id = $1 AND status <> 'draft'
		`+string(lock), tripID).Scan(&s.HostID, &s.Open, &s.Joinable, &s.SeatsAvailable)
	if errors.Is(err, pgx.ErrNoRows) {
		return State{}, ErrNotFound
	}
	if err != nil {
		return State{}, fmt.Errorf("lock trip: %w", err)
	}
	return s, nil
}
