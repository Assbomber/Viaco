package auth

import (
	"errors"
	"time"
)

// ErrSessionNotFound is returned when a session token does not exist or has expired.
var ErrSessionNotFound = errors.New("session not found")

// User represents a Viaco user account.
type User struct {
	ID            string    `json:"id"`
	Email         string    `json:"email"`
	EmailVerified bool      `json:"email_verified"`
	Name          string    `json:"name"`
	AvatarURL     string    `json:"avatar_url"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

// OAuthProfile is the verified identity returned by an external OIDC provider (e.g. Google).
type OAuthProfile struct {
	Provider       string
	ProviderUserID string // OIDC "sub" claim — stable unique ID from the provider
	Email          string
	EmailVerified  bool
	Name           string
	AvatarURL      string
}

// Session represents a stored server-side login session.
type Session struct {
	TokenHash string
	UserID    string
	ExpiresAt time.Time
	CreatedAt time.Time
}
