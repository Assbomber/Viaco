package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/labstack/echo/v5"
)

type fakeGoogleProvider struct {
	profile          OAuthProfile
	gotCode          string
	gotPKCEVerifier  string
	gotExpectedNonce string
}

func (f *fakeGoogleProvider) AuthCodeURL(state, pkceVerifier, nonce string) string {
	v := url.Values{}
	v.Set("state", state)
	v.Set("nonce", nonce)
	return "https://accounts.google.com/o/oauth2/v2/auth?" + v.Encode()
}

func (f *fakeGoogleProvider) ExchangeAndVerify(_ context.Context, code, pkceVerifier, expectedNonce string) (OAuthProfile, error) {
	f.gotCode = code
	f.gotPKCEVerifier = pkceVerifier
	f.gotExpectedNonce = expectedNonce
	return f.profile, nil
}

type fakeStore struct {
	users    map[string]User
	sessions map[string]string // hash -> userID
}

func newFakeStore() *fakeStore {
	return &fakeStore{
		users:    make(map[string]User),
		sessions: make(map[string]string),
	}
}

func (s *fakeStore) UpsertOAuthUser(_ context.Context, profile OAuthProfile) (User, error) {
	u := User{
		ID:            "user-1",
		Email:         profile.Email,
		EmailVerified: profile.EmailVerified,
		Name:          profile.Name,
		AvatarURL:     profile.AvatarURL,
	}
	s.users[u.ID] = u
	return u, nil
}

func (s *fakeStore) CreateSession(_ context.Context, userID string, ttl time.Duration) (string, Session, error) {
	raw, hash, err := generateSessionToken()
	if err != nil {
		return "", Session{}, err
	}
	s.sessions[hash] = userID
	return raw, Session{TokenHash: hash, UserID: userID, ExpiresAt: time.Now().Add(ttl)}, nil
}

func (s *fakeStore) GetUserBySessionToken(_ context.Context, rawToken string) (User, error) {
	userID, ok := s.sessions[hashToken(rawToken)]
	if !ok {
		return User{}, ErrSessionNotFound
	}
	return s.users[userID], nil
}

func (s *fakeStore) DeleteSession(_ context.Context, rawToken string) error {
	delete(s.sessions, hashToken(rawToken))
	return nil
}

func (s *fakeStore) DeleteUserSessions(_ context.Context, userID string) error {
	for h, uid := range s.sessions {
		if uid == userID {
			delete(s.sessions, h)
		}
	}
	return nil
}

func findCookie(cookies []*http.Cookie, name string) *http.Cookie {
	for _, c := range cookies {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func TestGoogleLoginCallbackMeAndLogoutFlow(t *testing.T) {
	store := newFakeStore()
	google := &fakeGoogleProvider{
		profile: OAuthProfile{
			Provider:       ProviderGoogle,
			ProviderUserID: "google-sub-123",
			Email:          "traveler@example.com",
			EmailVerified:  true,
			Name:           "Alex Traveler",
			AvatarURL:      "https://example.com/avatar.png",
		},
	}
	cfg := config.AuthConfig{
		SessionTTL:   24 * time.Hour,
		CookieName:   "viaco_session",
		CookieSecure: false,
	}

	e := echo.New()
	h := NewHandler(store, google, cfg, "http://localhost:3000")
	h.RegisterRoutes(e.Group("/auth"))

	// 1. Start login -> redirects to Google and sets state cookie.
	loginReq := httptest.NewRequest(http.MethodGet, "/auth/google/login", nil)
	loginRec := httptest.NewRecorder()
	e.ServeHTTP(loginRec, loginReq)

	if loginRec.Code != http.StatusFound {
		t.Fatalf("expected 302 from /auth/google/login, got %d", loginRec.Code)
	}
	stateCookie := findCookie(loginRec.Result().Cookies(), oauthStateCookieName)
	if stateCookie == nil || !stateCookie.HttpOnly {
		t.Fatalf("expected HttpOnly %s cookie", oauthStateCookieName)
	}
	redirectURL, err := url.Parse(loginRec.Header().Get("Location"))
	if err != nil {
		t.Fatalf("parse redirect Location: %v", err)
	}
	state := redirectURL.Query().Get("state")
	if state == "" {
		t.Fatalf("expected non-empty state in Google redirect URL")
	}

	// 2. Callback with valid state + code -> sets session cookie and redirects to web app.
	cbReq := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code=auth-code-xyz&state="+url.QueryEscape(state), nil)
	cbReq.AddCookie(stateCookie)
	cbRec := httptest.NewRecorder()
	e.ServeHTTP(cbRec, cbReq)

	if cbRec.Code != http.StatusFound {
		t.Fatalf("expected 302 from callback, got %d: %s", cbRec.Code, cbRec.Body.String())
	}
	if loc := cbRec.Header().Get("Location"); loc != "http://localhost:3000" {
		t.Fatalf("expected redirect to web app, got %q", loc)
	}
	if google.gotCode != "auth-code-xyz" || google.gotPKCEVerifier == "" || google.gotExpectedNonce == "" {
		t.Fatalf("expected ExchangeAndVerify to receive code, PKCE verifier, and nonce")
	}
	sessionCookie := findCookie(cbRec.Result().Cookies(), "viaco_session")
	if sessionCookie == nil || sessionCookie.Value == "" || !sessionCookie.HttpOnly {
		t.Fatalf("expected HttpOnly viaco_session cookie")
	}

	// 3. GET /auth/me with session cookie -> returns logged-in user.
	meReq := httptest.NewRequest(http.MethodGet, "/auth/me", nil)
	meReq.AddCookie(sessionCookie)
	meRec := httptest.NewRecorder()
	e.ServeHTTP(meRec, meReq)

	if meRec.Code != http.StatusOK {
		t.Fatalf("expected 200 from /auth/me, got %d", meRec.Code)
	}
	var gotUser User
	if err := json.Unmarshal(meRec.Body.Bytes(), &gotUser); err != nil {
		t.Fatalf("unmarshal /auth/me: %v", err)
	}
	if gotUser.Email != "traveler@example.com" {
		t.Fatalf("expected email traveler@example.com, got %q", gotUser.Email)
	}

	// 4. POST /auth/logout -> revokes session.
	logoutReq := httptest.NewRequest(http.MethodPost, "/auth/logout", nil)
	logoutReq.AddCookie(sessionCookie)
	logoutRec := httptest.NewRecorder()
	e.ServeHTTP(logoutRec, logoutReq)

	if logoutRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 from /auth/logout, got %d", logoutRec.Code)
	}

	// 5. GET /auth/me after logout -> 401 Unauthorized.
	meAfterReq := httptest.NewRequest(http.MethodGet, "/auth/me", nil)
	meAfterReq.AddCookie(sessionCookie)
	meAfterRec := httptest.NewRecorder()
	e.ServeHTTP(meAfterRec, meAfterReq)

	if meAfterRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after logout, got %d", meAfterRec.Code)
	}
}

func TestGoogleCallbackRejectsStateMismatch(t *testing.T) {
	e := echo.New()
	h := NewHandler(newFakeStore(), &fakeGoogleProvider{}, config.AuthConfig{
		SessionTTL: time.Hour,
		CookieName: "viaco_session",
	}, "http://localhost:3000")
	h.RegisterRoutes(e.Group("/auth"))

	// Start login to get a real state cookie.
	loginRec := httptest.NewRecorder()
	e.ServeHTTP(loginRec, httptest.NewRequest(http.MethodGet, "/auth/google/login", nil))
	stateCookie := findCookie(loginRec.Result().Cookies(), oauthStateCookieName)

	// Send callback with a tampered state query parameter.
	cbReq := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code=abc&state=wrong-state", nil)
	cbReq.AddCookie(stateCookie)
	cbRec := httptest.NewRecorder()
	e.ServeHTTP(cbRec, cbReq)

	if cbRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on state mismatch, got %d", cbRec.Code)
	}
}
