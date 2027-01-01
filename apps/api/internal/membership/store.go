package membership

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/Assbomber/Viaco/apps/api/internal/chat"
	"github.com/Assbomber/Viaco/apps/api/internal/projection"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// maxListed caps the crew and request lists (a trip has at most 50 seats).
const maxListed = 100

// Store defines persistence operations required by the membership handlers.
// Every method authorizes the acting user itself. Writes return the events
// announcing them.
type Store interface {
	Viewer(ctx context.Context, tripID, userID string) (Viewer, error)
	Request(ctx context.Context, tripID, userID, clientMsgID, message string) ([]chat.Event, error)
	Withdraw(ctx context.Context, tripID, userID string) ([]chat.Event, error)
	Leave(ctx context.Context, tripID, userID string) ([]chat.Event, error)
	Approve(ctx context.Context, tripID, hostID, userID string) ([]chat.Event, error)
	Decline(ctx context.Context, tripID, hostID, userID string) ([]chat.Event, error)
	Remove(ctx context.Context, tripID, hostID, userID string) ([]chat.Event, error)
	Crew(ctx context.Context, tripID, viewerID string) ([]Member, error)
	Requests(ctx context.Context, tripID, hostID string) ([]JoinRequest, error)
}

// Conversations is the part of chat that membership changes write to, inside
// their transaction (implemented by chat.PostgresStore).
type Conversations interface {
	EnsureCrew(ctx context.Context, tx pgx.Tx, tripID string) error
	OpenRequest(ctx context.Context, tx pgx.Tx, tripID, requesterID, clientMsgID, body string) (conversationID string, messageID int64, err error)
}

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool          *pgxpool.Pool
	conversations Conversations
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool, conversations Conversations) *PostgresStore {
	return &PostgresStore{pool: pool, conversations: conversations}
}

func lockTrip(ctx context.Context, tx pgx.Tx, tripID string, lock trip.LockStrength) (trip.State, error) {
	state, err := trip.LockState(ctx, tx, tripID, lock)
	if errors.Is(err, trip.ErrNotFound) {
		return trip.State{}, ErrNotFound
	}
	return state, err
}

func status(ctx context.Context, tx pgx.Tx, tripID, userID string) (Status, error) {
	var s Status
	err := tx.QueryRow(ctx, `SELECT status FROM trip_memberships WHERE trip_id = $1 AND user_id = $2`,
		tripID, userID).Scan(&s)
	if errors.Is(err, pgx.ErrNoRows) {
		return StatusNone, nil
	}
	if err != nil {
		return "", fmt.Errorf("get membership: %w", err)
	}
	return s, nil
}

// Viewer returns userID's relationship with a trip.
func (s *PostgresStore) Viewer(ctx context.Context, tripID, userID string) (Viewer, error) {
	var v Viewer
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		state, err := lockTrip(ctx, tx, tripID, trip.LockForShare)
		if err != nil {
			return err
		}
		if userID == state.HostID {
			v.Status = StatusHost
			return nil
		}
		if v.Status, err = status(ctx, tx, tripID, userID); err != nil {
			return err
		}
		v.CanRequest = checkRequest(state, userID, v.Status) == nil
		return nil
	})
	return v, err
}

// Request asks to join a trip and sends the host the first message.
func (s *PostgresStore) Request(ctx context.Context, tripID, userID, clientMsgID, message string) ([]chat.Event, error) {
	var events []chat.Event
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Serializes one traveler's requests, so the pending cap holds.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE`, userID); err != nil {
			return fmt.Errorf("lock user: %w", err)
		}
		state, err := lockTrip(ctx, tx, tripID, trip.LockForUpdate)
		if err != nil {
			return err
		}
		current, err := status(ctx, tx, tripID, userID)
		if err != nil {
			return err
		}
		if err := checkRequest(state, userID, current); err != nil {
			return err
		}
		var pending int
		if err := tx.QueryRow(ctx, `
			SELECT count(*) FROM trip_memberships m
			JOIN trips t ON t.id = m.trip_id
			WHERE m.user_id = $1 AND m.status = 'pending' AND t.status = 'published' AND t.closes_at > now()
		`, userID).Scan(&pending); err != nil {
			return fmt.Errorf("count pending requests: %w", err)
		}
		if pending >= maxPendingRequests {
			return ErrTooManyRequests
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO trip_memberships (trip_id, user_id, status) VALUES ($1, $2, 'pending')
			ON CONFLICT (trip_id, user_id) DO UPDATE
			SET status = 'pending', requested_at = now(), updated_at = now()
		`, tripID, userID); err != nil {
			return fmt.Errorf("save request: %w", err)
		}
		conversationID, messageID, err := s.conversations.OpenRequest(ctx, tx, tripID, userID, clientMsgID, message)
		if err != nil {
			return err
		}
		audience := []string{state.HostID, userID}
		events = []chat.Event{
			{Type: chat.EventMembership, TripID: tripID, Audience: audience},
			{Type: chat.EventMessage, TripID: tripID, ConversationID: conversationID, MessageID: messageID, Audience: audience},
		}
		return nil
	})
	return events, err
}

// Withdraw takes back the user's pending request.
func (s *PostgresStore) Withdraw(ctx context.Context, tripID, userID string) ([]chat.Event, error) {
	return s.apply(ctx, withdraw, tripID, userID, userID)
}

// Leave gives up the user's seat.
func (s *PostgresStore) Leave(ctx context.Context, tripID, userID string) ([]chat.Event, error) {
	return s.apply(ctx, leave, tripID, userID, userID)
}

// Approve gives a pending traveler a seat and a place in the crew chat.
func (s *PostgresStore) Approve(ctx context.Context, tripID, hostID, userID string) ([]chat.Event, error) {
	return s.apply(ctx, approve, tripID, hostID, userID)
}

// Decline turns a pending request down.
func (s *PostgresStore) Decline(ctx context.Context, tripID, hostID, userID string) ([]chat.Event, error) {
	return s.apply(ctx, decline, tripID, hostID, userID)
}

// Remove takes a member off the trip for good.
func (s *PostgresStore) Remove(ctx context.Context, tripID, hostID, userID string) ([]chat.Event, error) {
	return s.apply(ctx, remove, tripID, hostID, userID)
}

// apply performs a transition of userID's membership on behalf of actorID. The
// trip row lock serializes it with other membership changes and cancellation.
func (s *PostgresStore) apply(ctx context.Context, t transition, tripID, actorID, userID string) ([]chat.Event, error) {
	if uuid.Validate(userID) != nil {
		return nil, ErrNotFound
	}
	var events []chat.Event
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		state, err := lockTrip(ctx, tx, tripID, trip.LockForUpdate)
		if err != nil {
			return err
		}
		if err := t.checkActor(state, actorID); err != nil {
			return err
		}
		current, err := status(ctx, tx, tripID, userID)
		if err != nil {
			return err
		}
		if err := t.checkMember(state, current); err != nil {
			return err
		}
		if t.seats != 0 {
			if err := changeSeats(ctx, tx, tripID, t.seats); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `
			UPDATE trip_memberships SET status = $3, updated_at = now() WHERE trip_id = $1 AND user_id = $2
		`, tripID, userID, t.to); err != nil {
			return fmt.Errorf("update membership: %w", err)
		}
		if t.to == StatusApproved {
			if err := s.conversations.EnsureCrew(ctx, tx, tripID); err != nil {
				return err
			}
		}
		audience, err := chat.CrewIDs(ctx, tx, tripID)
		if err != nil {
			return err
		}
		if !slices.Contains(audience, userID) {
			audience = append(audience, userID)
		}
		events = []chat.Event{{Type: chat.EventMembership, TripID: tripID, Audience: audience}}
		return nil
	})
	return events, err
}

// changeSeats adjusts seats_filled, keeping the search and map tables exact.
func changeSeats(ctx context.Context, tx pgx.Tx, tripID string, delta int) error {
	if err := projection.Apply(ctx, tx, tripID, projection.Remove); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE trips SET seats_filled = seats_filled + $2, updated_at = now() WHERE id = $1
	`, tripID, delta); err != nil {
		return fmt.Errorf("update seats: %w", err)
	}
	return projection.Apply(ctx, tx, tripID, projection.Add)
}

// Crew lists the host and members. Only they may see it.
func (s *PostgresStore) Crew(ctx context.Context, tripID, viewerID string) ([]Member, error) {
	var list []Member
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		state, err := lockTrip(ctx, tx, tripID, trip.LockForShare)
		if err != nil {
			return err
		}
		if viewerID != state.HostID {
			current, err := status(ctx, tx, tripID, viewerID)
			if err != nil {
				return err
			}
			if current != StatusApproved {
				return ErrForbidden
			}
		}
		rows, err := tx.Query(ctx, `
			SELECT u.id, u.name, u.avatar_url, crew.host
			FROM (
				SELECT host_id AS user_id, true AS host, created_at AS joined_at FROM trips WHERE id = $1
				UNION ALL
				SELECT user_id, false, updated_at FROM trip_memberships WHERE trip_id = $1 AND status = 'approved'
			) crew
			JOIN users u ON u.id = crew.user_id
			ORDER BY crew.host DESC, crew.joined_at, u.id
			LIMIT $2
		`, tripID, maxListed)
		if err != nil {
			return fmt.Errorf("list crew: %w", err)
		}
		list, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (Member, error) {
			var m Member
			err := r.Scan(&m.ID, &m.Name, &m.AvatarURL, &m.Host)
			return m, err
		})
		if err != nil {
			return fmt.Errorf("scan crew: %w", err)
		}
		return nil
	})
	return list, err
}

// Requests lists a trip's pending requests for its host, oldest first.
func (s *PostgresStore) Requests(ctx context.Context, tripID, hostID string) ([]JoinRequest, error) {
	var list []JoinRequest
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		state, err := lockTrip(ctx, tx, tripID, trip.LockForShare)
		if err != nil {
			return err
		}
		if hostID != state.HostID {
			return ErrForbidden
		}
		if !state.Open {
			return nil // requests lapse when the trip closes
		}
		rows, err := tx.Query(ctx, `
			SELECT u.id, u.name, u.avatar_url, c.id, coalesce(first.body, '')
			FROM trip_memberships m
			JOIN users u ON u.id = m.user_id
			JOIN chat_conversations c ON c.trip_id = m.trip_id AND c.kind = 'request' AND c.requester_id = m.user_id
			LEFT JOIN LATERAL (
				SELECT body FROM chat_messages x
				WHERE x.conversation_id = c.id AND x.sender_id = m.user_id AND x.created_at >= m.requested_at
				ORDER BY x.id LIMIT 1
			) first ON true
			WHERE m.trip_id = $1 AND m.status = 'pending'
			ORDER BY m.requested_at, u.id
			LIMIT $2
		`, tripID, maxListed)
		if err != nil {
			return fmt.Errorf("list requests: %w", err)
		}
		list, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (JoinRequest, error) {
			var j JoinRequest
			err := r.Scan(&j.Traveler.ID, &j.Traveler.Name, &j.Traveler.AvatarURL, &j.ConversationID, &j.Message)
			return j, err
		})
		if err != nil {
			return fmt.Errorf("scan requests: %w", err)
		}
		return nil
	})
	return list, err
}
