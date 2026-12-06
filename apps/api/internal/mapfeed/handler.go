package mapfeed

import (
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/labstack/echo/v5"
)

const (
	defaultWindowDays = 90
	maxWindowDays     = 365
)

// Handler serves the live map endpoints.
type Handler struct {
	store Store
	now   func() time.Time
}

// NewHandler wires the map feed HTTP handlers with their store.
func NewHandler(store Store) *Handler {
	return &Handler{store: store, now: time.Now}
}

// RegisterRoutes mounts map endpoints onto the given route group (typically "/v1/map").
func (h *Handler) RegisterRoutes(g *echo.Group) {
	g.GET("/routes", h.Routes)
}

// Routes returns the corridors of trips departing in the next `days` days
// (1-365, default 90) and the cities they connect.
func (h *Handler) Routes(c *echo.Context) error {
	ctx := c.Request().Context()

	days := defaultWindowDays
	if v := c.QueryParam("days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > maxWindowDays {
			return httpx.ValidationFailed(c, map[string]string{"days": "must be between 1 and " + strconv.Itoa(maxWindowDays)})
		}
		days = n
	}

	now := h.now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	routes, hubs, err := h.store.Corridors(ctx, today, days)
	if err != nil {
		slog.ErrorContext(ctx, "map corridors", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to load map routes")
	}

	// Cheap to recompute but polled by every open map: allow brief shared caching.
	c.Response().Header().Set("Cache-Control", "public, max-age=15, stale-while-revalidate=60")
	return c.JSON(http.StatusOK, Snapshot{
		WindowDays:  days,
		GeneratedAt: now,
		Hubs:        hubs,
		Routes:      routes,
	})
}
