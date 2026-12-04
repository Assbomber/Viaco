package auth

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v5"
)

const userContextKey = "auth_user"

// RequireAuth is an Echo middleware that validates the session cookie against the Store
// and attaches the logged-in User to the request context.
func (h *Handler) RequireAuth(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c *echo.Context) error {
		cookie, err := c.Cookie(h.cfg.CookieName)
		if err != nil || cookie.Value == "" {
			return c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		}

		user, err := h.store.GetUserBySessionToken(c.Request().Context(), cookie.Value)
		if err != nil {
			if errors.Is(err, ErrSessionNotFound) {
				return c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			}
			return c.JSON(http.StatusInternalServerError, map[string]string{"error": "internal server error"})
		}

		c.Set(userContextKey, user)
		return next(c)
	}
}

// CurrentUser extracts the authenticated User placed into the Echo context by RequireAuth.
func CurrentUser(c *echo.Context) (User, bool) {
	u, ok := c.Get(userContextKey).(User)
	return u, ok
}
