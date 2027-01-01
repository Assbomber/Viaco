package chat

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Store defines persistence operations required by the chat handlers. Every
// method authorizes userID itself.
type Store interface {
	Conversations(ctx context.Context, userID, tripID string) ([]Conversation, error)
	Messages(ctx context.Context, userID, conversationID string, before int64, limit int) ([]Message, error)
	Send(ctx context.Context, userID, conversationID, clientMsgID, body string) (Sent, error)
	Delete(ctx context.Context, userID string, messageID int64) (Event, error)
	Report(ctx context.Context, userID string, messageID int64) error
	MarkRead(ctx context.Context, userID, conversationID string, messageID int64) error
}

// Sent is a stored message and the event announcing it. Event is nil when the
// send was a retry of an already stored message.
type Sent struct {
	Message Message
	Event   *Event
}

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

// Conversations lists the user's conversations on open trips, most recently
// active first. tripID, if not empty, limits them to one trip.
func (s *PostgresStore) Conversations(ctx context.Context, userID, tripID string) ([]Conversation, error) {
	var onlyTrip *string
	if tripID != "" {
		if uuid.Validate(tripID) != nil {
			return []Conversation{}, nil
		}
		onlyTrip = &tripID
	}
	rows, err := s.pool.Query(ctx, `
		WITH mine AS (
			SELECT id FROM chat_conversations WHERE requester_id = $1
			UNION
			SELECT c.id FROM trips t JOIN chat_conversations c ON c.trip_id = t.id WHERE t.host_id = $1
			UNION
			SELECT c.id FROM trip_memberships m
			JOIN chat_conversations c ON c.trip_id = m.trip_id AND c.kind = 'crew'
			WHERE m.user_id = $1 AND m.status = 'approved'
		)
		SELECT c.id, c.kind, t.id, t.host_id, o.name, d.name, t.closes_at,
		       p.id, p.name, p.avatar_url,
		       c.kind = 'crew' OR coalesce(rm.status = 'pending', false),
		       last.id, last.kind, last.client_msg_id, last.body, last.deleted_at IS NOT NULL, last.created_at,
		       su.id, su.name, su.avatar_url,
		       (SELECT count(*) FROM (
		            SELECT 1 FROM chat_messages x
		            WHERE x.conversation_id = c.id AND x.sender_id <> $1 AND x.deleted_at IS NULL
		              AND x.id > coalesce(r.last_read_message_id, 0)
		            LIMIT $3
		        ) unread)
		FROM mine
		JOIN chat_conversations c ON c.id = mine.id
		JOIN trips t ON t.id = c.trip_id AND t.status = 'published' AND t.closes_at > now()
		JOIN cities o ON o.id = t.origin_city_id
		JOIN cities d ON d.id = t.destination_city_id
		LEFT JOIN users p ON c.kind = 'request'
		     AND p.id = CASE WHEN t.host_id = $1 THEN c.requester_id ELSE t.host_id END
		LEFT JOIN trip_memberships rm ON rm.trip_id = c.trip_id AND rm.user_id = c.requester_id
		LEFT JOIN LATERAL (
			SELECT * FROM chat_messages x WHERE x.conversation_id = c.id ORDER BY x.id DESC LIMIT 1
		) last ON true
		LEFT JOIN users su ON su.id = last.sender_id
		LEFT JOIN chat_read_state r ON r.conversation_id = c.id AND r.user_id = $1
		WHERE $2::uuid IS NULL OR c.trip_id = $2
		ORDER BY coalesce(last.created_at, c.created_at) DESC, c.id
		LIMIT $4
	`, userID, onlyTrip, maxUnread, maxConversations)
	if err != nil {
		return nil, fmt.Errorf("list conversations: %w", err)
	}
	list, err := pgx.CollectRows(rows, scanConversation)
	if err != nil {
		return nil, fmt.Errorf("scan conversations: %w", err)
	}
	return list, nil
}

func scanConversation(row pgx.CollectableRow) (Conversation, error) {
	var (
		c                                  Conversation
		otherID, otherName, otherAvatar    *string
		lastID                             *int64
		clientID, body                     *string
		kind                               *MessageKind
		deleted                            bool
		createdAt                          *time.Time
		senderID, senderName, senderAvatar *string
	)
	err := row.Scan(&c.ID, &c.Kind, &c.Trip.ID, &c.Trip.HostID, &c.Trip.OriginName, &c.Trip.DestinationName, &c.Trip.ClosesAt,
		&otherID, &otherName, &otherAvatar, &c.Writable,
		&lastID, &kind, &clientID, &body, &deleted, &createdAt,
		&senderID, &senderName, &senderAvatar, &c.Unread)
	if err != nil {
		return Conversation{}, err
	}
	if otherID != nil {
		c.Counterpart = &Person{ID: *otherID, Name: *otherName, AvatarURL: *otherAvatar}
	}
	if lastID != nil {
		c.LastMessage = &Message{
			ID: *lastID, ConversationID: c.ID, Kind: *kind, ClientMsgID: *clientID, Body: *body, Deleted: deleted, CreatedAt: *createdAt,
			Sender: Person{ID: *senderID, Name: *senderName, AvatarURL: *senderAvatar},
		}
	}
	return c, nil
}

// room is a conversation as one viewer sees it, with its trip locked.
type room struct {
	tripID      string
	kind        Kind
	hostID      string
	requesterID *string
	access      access
}

// enter authorizes userID on a conversation. The trip stays share-locked until
// tx ends, so membership and closure cannot change under the caller.
func enter(ctx context.Context, tx pgx.Tx, userID, conversationID string) (room, error) {
	if uuid.Validate(conversationID) != nil {
		return room{}, ErrNotFound
	}
	var r room
	err := tx.QueryRow(ctx, `SELECT trip_id, kind, requester_id FROM chat_conversations WHERE id = $1`,
		conversationID).Scan(&r.tripID, &r.kind, &r.requesterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return room{}, ErrNotFound
	}
	if err != nil {
		return room{}, fmt.Errorf("get conversation: %w", err)
	}
	state, err := trip.LockState(ctx, tx, r.tripID, trip.LockForShare)
	if err != nil {
		return room{}, err
	}
	r.hostID = state.HostID
	p := participation{kind: r.kind, isHost: userID == state.HostID, isRequester: r.requesterID != nil && *r.requesterID == userID}
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM trip_memberships WHERE trip_id = $1 AND user_id = $2 AND status = 'approved'),
		       EXISTS (SELECT 1 FROM trip_memberships WHERE trip_id = $1 AND user_id = $3 AND status = 'pending')
	`, r.tripID, userID, r.requesterID).Scan(&p.isMember, &p.requesterPending); err != nil {
		return room{}, fmt.Errorf("get participation: %w", err)
	}
	if r.access = accessTo(p); r.access == accessNone {
		return room{}, ErrNotFound
	}
	if !state.Open {
		return room{}, ErrClosed
	}
	return r, nil
}

// audience are the users of a conversation.
func (r room) audience(ctx context.Context, tx pgx.Tx) ([]string, error) {
	if r.kind == KindRequest {
		return []string{r.hostID, *r.requesterID}, nil
	}
	return CrewIDs(ctx, tx, r.tripID)
}

// CrewIDs returns the host and approved members of a trip.
func CrewIDs(ctx context.Context, tx pgx.Tx, tripID string) ([]string, error) {
	rows, err := tx.Query(ctx, `
		SELECT host_id::text FROM trips WHERE id = $1
		UNION ALL
		SELECT user_id::text FROM trip_memberships WHERE trip_id = $1 AND status = 'approved'
	`, tripID)
	if err != nil {
		return nil, fmt.Errorf("list crew: %w", err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, fmt.Errorf("scan crew: %w", err)
	}
	return ids, nil
}

const selectMessage = `
	SELECT m.id, m.conversation_id, m.kind, m.client_msg_id, m.body, m.deleted_at IS NOT NULL, m.created_at,
	       u.id, u.name, u.avatar_url
	FROM chat_messages m
	JOIN users u ON u.id = m.sender_id`

func scanMessage(row pgx.CollectableRow) (Message, error) {
	var m Message
	err := row.Scan(&m.ID, &m.ConversationID, &m.Kind, &m.ClientMsgID, &m.Body, &m.Deleted, &m.CreatedAt,
		&m.Sender.ID, &m.Sender.Name, &m.Sender.AvatarURL)
	return m, err
}

func queryMessages(ctx context.Context, tx pgx.Tx, where string, args ...any) ([]Message, error) {
	rows, err := tx.Query(ctx, selectMessage+" "+where, args...)
	if err != nil {
		return nil, fmt.Errorf("list messages: %w", err)
	}
	list, err := pgx.CollectRows(rows, scanMessage)
	if err != nil {
		return nil, fmt.Errorf("scan messages: %w", err)
	}
	return list, nil
}

// Messages returns up to limit messages older than before (0 for the newest),
// newest first.
func (s *PostgresStore) Messages(ctx context.Context, userID, conversationID string, before int64, limit int) ([]Message, error) {
	var list []Message
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := enter(ctx, tx, userID, conversationID); err != nil {
			return err
		}
		var err error
		list, err = queryMessages(ctx, tx,
			`WHERE m.conversation_id = $1 AND ($2 = 0 OR m.id < $2) ORDER BY m.id DESC LIMIT $3`,
			conversationID, before, limit)
		return err
	})
	return list, err
}

// Send stores a message. A retry with the same clientMsgID returns the message
// already stored.
func (s *PostgresStore) Send(ctx context.Context, userID, conversationID, clientMsgID, body string) (Sent, error) {
	var sent Sent
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		r, err := enter(ctx, tx, userID, conversationID)
		if err != nil {
			return err
		}
		if r.access != accessWrite {
			return ErrReadOnly
		}
		id, created, err := appendMessage(ctx, tx, userID, conversationID, clientMsgID, body)
		if err != nil {
			return err
		}
		list, err := queryMessages(ctx, tx, `WHERE m.id = $1`, id)
		if err != nil {
			return err
		}
		sent.Message = list[0]
		if !created {
			return nil
		}
		audience, err := r.audience(ctx, tx)
		if err != nil {
			return err
		}
		sent.Event = &Event{Type: EventMessage, TripID: r.tripID, ConversationID: conversationID, MessageID: id, Audience: audience}
		return nil
	})
	return sent, err
}

// appendMessage adds a message to a conversation the caller has authorized.
// created is false for a retry.
func appendMessage(ctx context.Context, tx pgx.Tx, userID, conversationID, clientMsgID, body string) (id int64, created bool, err error) {
	// Writers take turns per conversation, so ids follow commit order.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM chat_conversations WHERE id = $1 FOR NO KEY UPDATE`, conversationID); err != nil {
		return 0, false, fmt.Errorf("lock conversation: %w", err)
	}
	var existing string
	err = tx.QueryRow(ctx, `SELECT id, conversation_id FROM chat_messages WHERE sender_id = $1 AND client_msg_id = $2`,
		userID, clientMsgID).Scan(&id, &existing)
	switch {
	case err == nil && existing == conversationID:
		return id, false, nil
	case err == nil:
		return 0, false, ErrDuplicate
	case !errors.Is(err, pgx.ErrNoRows):
		return 0, false, fmt.Errorf("find message: %w", err)
	}

	var recent int
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM chat_messages
		WHERE sender_id = $1 AND kind = 'user' AND created_at > now() - make_interval(secs => $2)
	`, userID, rateWindow.Seconds()).Scan(&recent); err != nil {
		return 0, false, fmt.Errorf("count recent messages: %w", err)
	}
	if recent >= rateLimit {
		return 0, false, ErrRateLimited
	}
	if err := tx.QueryRow(ctx, `
		INSERT INTO chat_messages (conversation_id, sender_id, client_msg_id, body)
		VALUES ($1, $2, $3, $4) RETURNING id
	`, conversationID, userID, clientMsgID, body).Scan(&id); err != nil {
		return 0, false, fmt.Errorf("insert message: %w", err)
	}
	return id, true, nil
}

// EnsureCrew creates a trip's crew conversation if it has none yet.
func (s *PostgresStore) EnsureCrew(ctx context.Context, tx pgx.Tx, tripID string) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO chat_conversations (trip_id, kind) VALUES ($1, 'crew')
		ON CONFLICT (trip_id) WHERE kind = 'crew' DO NOTHING
	`, tripID); err != nil {
		return fmt.Errorf("create crew conversation: %w", err)
	}
	return nil
}

// OpenRequest writes a traveler's join message to their conversation with the
// host, creating it on the first request.
func (s *PostgresStore) OpenRequest(ctx context.Context, tx pgx.Tx, tripID, requesterID, clientMsgID, body string) (conversationID string, messageID int64, err error) {
	err = tx.QueryRow(ctx, `
		INSERT INTO chat_conversations (trip_id, kind, requester_id) VALUES ($1, 'request', $2)
		ON CONFLICT (trip_id, requester_id) WHERE kind = 'request' DO UPDATE SET trip_id = EXCLUDED.trip_id
		RETURNING id
	`, tripID, requesterID).Scan(&conversationID)
	if err != nil {
		return "", 0, fmt.Errorf("create request conversation: %w", err)
	}
	messageID, _, err = appendMessage(ctx, tx, requesterID, conversationID, clientMsgID, body)
	return conversationID, messageID, err
}

// messageRoom authorizes userID on the conversation of a message someone wrote.
// Notices can be neither deleted nor reported.
func messageRoom(ctx context.Context, tx pgx.Tx, userID string, messageID int64) (r room, conversationID, senderID string, deleted bool, err error) {
	var kind MessageKind
	err = tx.QueryRow(ctx, `SELECT conversation_id, sender_id, deleted_at IS NOT NULL, kind FROM chat_messages WHERE id = $1`,
		messageID).Scan(&conversationID, &senderID, &deleted, &kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return room{}, "", "", false, ErrNotFound
	}
	if err != nil {
		return room{}, "", "", false, fmt.Errorf("get message: %w", err)
	}
	r, err = enter(ctx, tx, userID, conversationID)
	if err == nil && kind != MessageUser {
		err = ErrForbidden
	}
	return r, conversationID, senderID, deleted, err
}

// Delete erases a message's text. Senders delete their own; the host may also
// delete any crew message.
func (s *PostgresStore) Delete(ctx context.Context, userID string, messageID int64) (Event, error) {
	var ev Event
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		r, conversationID, senderID, _, err := messageRoom(ctx, tx, userID, messageID)
		if err != nil {
			return err
		}
		if r.access != accessWrite {
			return ErrReadOnly
		}
		if senderID != userID && !(r.kind == KindCrew && userID == r.hostID) {
			return ErrForbidden
		}
		if _, err := tx.Exec(ctx, `
			UPDATE chat_messages SET body = '', deleted_at = coalesce(deleted_at, now()) WHERE id = $1
		`, messageID); err != nil {
			return fmt.Errorf("delete message: %w", err)
		}
		audience, err := r.audience(ctx, tx)
		if err != nil {
			return err
		}
		ev = Event{Type: EventMessageDeleted, TripID: r.tripID, ConversationID: conversationID, MessageID: messageID, Audience: audience}
		return nil
	})
	return ev, err
}

// Report flags someone else's message for review.
func (s *PostgresStore) Report(ctx context.Context, userID string, messageID int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		_, _, senderID, deleted, err := messageRoom(ctx, tx, userID, messageID)
		switch {
		case err != nil:
			return err
		case deleted:
			return ErrNotFound
		case senderID == userID:
			return ErrForbidden
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO chat_reports (message_id, reporter_id) VALUES ($1, $2) ON CONFLICT DO NOTHING
		`, messageID, userID); err != nil {
			return fmt.Errorf("report message: %w", err)
		}
		return nil
	})
}

// MarkRead records that the user has read up to messageID. It never moves back.
func (s *PostgresStore) MarkRead(ctx context.Context, userID, conversationID string, messageID int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := enter(ctx, tx, userID, conversationID); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `
			INSERT INTO chat_read_state (conversation_id, user_id, last_read_message_id)
			SELECT conversation_id, $2, id FROM chat_messages WHERE id = $3 AND conversation_id = $1
			ON CONFLICT (conversation_id, user_id) DO UPDATE
			SET last_read_message_id = GREATEST(chat_read_state.last_read_message_id, EXCLUDED.last_read_message_id)
		`, conversationID, userID, messageID)
		if err != nil {
			return fmt.Errorf("mark read: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}
