package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Store defines persistence operations required by the auth handlers.
type Store interface {
	UpsertOAuthUser(ctx context.Context, profile OAuthProfile) (User, error)
	CreateSession(ctx context.Context, userID string, ttl time.Duration) (rawToken string, session Session, err error)
	GetUserBySessionToken(ctx context.Context, rawToken string) (User, error)
	DeleteSession(ctx context.Context, rawToken string) error
	DeleteUserSessions(ctx context.Context, userID string) error
}

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

// UpsertOAuthUser finds an existing user by (provider, provider_user_id), links an existing
// verified-email user if present, or creates a new user + identity row atomically.
func (s *PostgresStore) UpsertOAuthUser(ctx context.Context, profile OAuthProfile) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 1. Primary lookup: by (provider, provider_user_id) — stable even if the user changes their email.
	var u User
	err = tx.QueryRow(ctx, `
		SELECT u.id, u.email, u.email_verified, u.name, u.avatar_url, u.created_at, u.updated_at
		FROM user_identities ui
		JOIN users u ON u.id = ui.user_id
		WHERE ui.provider = $1 AND ui.provider_user_id = $2
	`, profile.Provider, profile.ProviderUserID).Scan(
		&u.ID, &u.Email, &u.EmailVerified, &u.Name, &u.AvatarURL, &u.CreatedAt, &u.UpdatedAt,
	)
	if err == nil {
		if err := tx.Commit(ctx); err != nil {
			return User{}, fmt.Errorf("commit tx: %w", err)
		}
		return u, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return User{}, fmt.Errorf("lookup user identity: %w", err)
	}

	// 2. If the provider verified this email, link to an existing Viaco account with the same email.
	var foundByEmail bool
	if profile.EmailVerified && profile.Email != "" {
		err = tx.QueryRow(ctx, `
			SELECT id, email, email_verified, name, avatar_url, created_at, updated_at
			FROM users
			WHERE email = $1
		`, profile.Email).Scan(
			&u.ID, &u.Email, &u.EmailVerified, &u.Name, &u.AvatarURL, &u.CreatedAt, &u.UpdatedAt,
		)
		if err == nil {
			foundByEmail = true
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return User{}, fmt.Errorf("lookup user by email: %w", err)
		}
	}

	// 3. Otherwise, create a brand-new user row.
	if !foundByEmail {
		err = tx.QueryRow(ctx, `
			INSERT INTO users (email, email_verified, name, avatar_url)
			VALUES ($1, $2, $3, $4)
			RETURNING id, email, email_verified, name, avatar_url, created_at, updated_at
		`, profile.Email, profile.EmailVerified, profile.Name, profile.AvatarURL).Scan(
			&u.ID, &u.Email, &u.EmailVerified, &u.Name, &u.AvatarURL, &u.CreatedAt, &u.UpdatedAt,
		)
		if err != nil {
			return User{}, fmt.Errorf("insert user: %w", err)
		}
	}

	// 4. Record the external identity link.
	_, err = tx.Exec(ctx, `
		INSERT INTO user_identities (user_id, provider, provider_user_id, email)
		VALUES ($1, $2, $3, $4)
	`, u.ID, profile.Provider, profile.ProviderUserID, profile.Email)
	if err != nil {
		return User{}, fmt.Errorf("insert user identity: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit tx: %w", err)
	}
	return u, nil
}

// CreateSession generates a new random session token, stores its hash in Postgres,
// and returns the raw token (for the HttpOnly cookie) alongside the stored Session.
func (s *PostgresStore) CreateSession(ctx context.Context, userID string, ttl time.Duration) (string, Session, error) {
	raw, hash, err := generateSessionToken()
	if err != nil {
		return "", Session{}, err
	}

	expiresAt := time.Now().UTC().Add(ttl)
	var sess Session
	err = s.pool.QueryRow(ctx, `
		INSERT INTO sessions (token_hash, user_id, expires_at)
		VALUES ($1, $2, $3)
		RETURNING token_hash, user_id, expires_at, created_at
	`, hash, userID, expiresAt).Scan(
		&sess.TokenHash, &sess.UserID, &sess.ExpiresAt, &sess.CreatedAt,
	)
	if err != nil {
		return "", Session{}, fmt.Errorf("insert session: %w", err)
	}

	return raw, sess, nil
}

// GetUserBySessionToken looks up an active (non-expired) session by its raw cookie token
// and returns the owning User.
func (s *PostgresStore) GetUserBySessionToken(ctx context.Context, rawToken string) (User, error) {
	if rawToken == "" {
		return User{}, ErrSessionNotFound
	}

	hash := hashToken(rawToken)
	var u User
	err := s.pool.QueryRow(ctx, `
		SELECT u.id, u.email, u.email_verified, u.name, u.avatar_url, u.created_at, u.updated_at
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > now()
	`, hash).Scan(
		&u.ID, &u.Email, &u.EmailVerified, &u.Name, &u.AvatarURL, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrSessionNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("get user by session: %w", err)
	}
	return u, nil
}

// DeleteSession revokes a single session by its raw cookie token.
func (s *PostgresStore) DeleteSession(ctx context.Context, rawToken string) error {
	if rawToken == "" {
		return nil
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, hashToken(rawToken))
	if err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}

// DeleteUserSessions revokes all active sessions for a user ("log out all devices").
func (s *PostgresStore) DeleteUserSessions(ctx context.Context, userID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID)
	if err != nil {
		return fmt.Errorf("delete user sessions: %w", err)
	}
	return nil
}
