package auth

import (
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/labstack/echo/v5"
	"golang.org/x/oauth2"
)

const (
	oauthStateCookieName = "viaco_oauth_state"
	oauthStateTTL        = 10 * time.Minute
	oauthStateBytes      = 32
)

// oauthStatePayload is stored in a short-lived HttpOnly cookie during the Google redirect
// so the callback can verify CSRF state, PKCE verifier, and OIDC nonce.
type oauthStatePayload struct {
	State    string `json:"state"`
	Verifier string `json:"verifier"`
	Nonce    string `json:"nonce"`
}

// Handler serves authentication HTTP endpoints.
type Handler struct {
	store  Store
	google OAuthProvider
	cfg    config.AuthConfig
	webURL string
}

// NewHandler wires the auth HTTP handlers with their store, OAuth provider, and config.
func NewHandler(store Store, google OAuthProvider, cfg config.AuthConfig, webURL string) *Handler {
	return &Handler{
		store:  store,
		google: google,
		cfg:    cfg,
		webURL: webURL,
	}
}

// RegisterRoutes mounts auth endpoints onto the given route group (typically "/auth").
func (h *Handler) RegisterRoutes(g *echo.Group) {
	g.GET("/google/login", h.GoogleLogin)
	g.GET("/google/callback", h.GoogleCallback)
	g.GET("/me", h.Me, h.RequireAuth)
	g.POST("/logout", h.Logout)
}

// GoogleLogin starts the Sign in with Google flow:
// 1. Generates state (CSRF), PKCE verifier, and OIDC nonce.
// 2. Saves them in a short-lived HttpOnly cookie.
// 3. Redirects the browser to Google's sign-in/consent page.
func (h *Handler) GoogleLogin(c *echo.Context) error {
	if h.google == nil {
		return c.JSON(http.StatusServiceUnavailable, map[string]string{"error": "google login is not configured"})
	}

	ctx := c.Request().Context()
	state, err := generateRandomString(oauthStateBytes)
	if err != nil {
		slog.ErrorContext(ctx, "generate oauth state", "err", err)
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to start login"})
	}
	nonce, err := generateRandomString(oauthStateBytes)
	if err != nil {
		slog.ErrorContext(ctx, "generate oauth nonce", "err", err)
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to start login"})
	}
	verifier := oauth2.GenerateVerifier()

	rawPayload, err := json.Marshal(oauthStatePayload{
		State:    state,
		Verifier: verifier,
		Nonce:    nonce,
	})
	if err != nil {
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to start login"})
	}

	c.SetCookie(&http.Cookie{
		Name:     oauthStateCookieName,
		Value:    base64.RawURLEncoding.EncodeToString(rawPayload),
		Path:     "/auth/google/callback",
		MaxAge:   int(oauthStateTTL.Seconds()),
		HttpOnly: true,
		Secure:   h.cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})

	return c.Redirect(http.StatusFound, h.google.AuthCodeURL(state, verifier, nonce))
}

// GoogleCallback finishes the Sign in with Google flow:
// 1. Verifies the state cookie matches the ?state= query param and clears the cookie.
// 2. Exchanges ?code= with Google and verifies the returned ID token.
// 3. Finds or creates the Viaco user in Postgres.
// 4. Creates a server-side session, sets the HttpOnly session cookie, and redirects to the web app.
func (h *Handler) GoogleCallback(c *echo.Context) error {
	if h.google == nil {
		return c.JSON(http.StatusServiceUnavailable, map[string]string{"error": "google login is not configured"})
	}

	if oauthErr := c.QueryParam("error"); oauthErr != "" {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "google login cancelled or denied"})
	}

	stateCookie, err := c.Cookie(oauthStateCookieName)
	// Always clear the one-time OAuth state cookie immediately.
	c.SetCookie(&http.Cookie{
		Name:     oauthStateCookieName,
		Value:    "",
		Path:     "/auth/google/callback",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   h.cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})
	if err != nil || stateCookie.Value == "" {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "missing oauth state cookie"})
	}

	decoded, err := base64.RawURLEncoding.DecodeString(stateCookie.Value)
	if err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid oauth state cookie"})
	}
	var payload oauthStatePayload
	if err := json.Unmarshal(decoded, &payload); err != nil {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "invalid oauth state cookie"})
	}

	queryState := c.QueryParam("state")
	if queryState == "" || subtle.ConstantTimeCompare([]byte(queryState), []byte(payload.State)) != 1 {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "oauth state mismatch"})
	}

	code := c.QueryParam("code")
	if code == "" {
		return c.JSON(http.StatusBadRequest, map[string]string{"error": "missing authorization code"})
	}

	ctx := c.Request().Context()
	profile, err := h.google.ExchangeAndVerify(ctx, code, payload.Verifier, payload.Nonce)
	if err != nil {
		slog.ErrorContext(ctx, "google exchange and verify failed", "err", err)
		return c.JSON(http.StatusUnauthorized, map[string]string{"error": "google authentication failed"})
	}

	user, err := h.store.UpsertOAuthUser(ctx, profile)
	if err != nil {
		slog.ErrorContext(ctx, "upsert oauth user failed", "err", err)
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to sign in"})
	}

	rawToken, _, err := h.store.CreateSession(ctx, user.ID, h.cfg.SessionTTL)
	if err != nil {
		slog.ErrorContext(ctx, "create session failed", "err", err)
		return c.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to create session"})
	}

	c.SetCookie(&http.Cookie{
		Name:     h.cfg.CookieName,
		Value:    rawToken,
		Path:     "/",
		MaxAge:   int(h.cfg.SessionTTL.Seconds()),
		HttpOnly: true,
		Secure:   h.cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})

	return c.Redirect(http.StatusFound, h.webURL)
}

// Me returns the currently authenticated user.
func (h *Handler) Me(c *echo.Context) error {
	user, ok := CurrentUser(c)
	if !ok {
		return c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
	}
	return c.JSON(http.StatusOK, user)
}

// Logout revokes the current session in Postgres and clears the browser cookie.
func (h *Handler) Logout(c *echo.Context) error {
	if cookie, err := c.Cookie(h.cfg.CookieName); err == nil && cookie.Value != "" {
		if err := h.store.DeleteSession(c.Request().Context(), cookie.Value); err != nil {
			slog.ErrorContext(c.Request().Context(), "delete session failed", "err", err)
			return c.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to log out"})
		}
	}

	c.SetCookie(&http.Cookie{
		Name:     h.cfg.CookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   h.cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
	})

	return c.NoContent(http.StatusNoContent)
}
