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
	g.GET("/legs", h.Legs)
	g.GET("/multi-stop-trips", h.MultiStopTrips)
}

// windowDays reads the optional `days` query parameter (1-365, default 90).
func windowDays(c *echo.Context) (int, bool) {
	v := c.QueryParam("days")
	if v == "" {
		return defaultWindowDays, true
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 1 || n > maxWindowDays {
		return 0, false
	}
	return n, true
}

// today is the start of the map's window: the current UTC date.
func (h *Handler) today() time.Time {
	now := h.now().UTC()
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}

// Legs lists the trips behind one corridor (`from` -> `to`) departing in the
// next `days` days, in the order the map draws them as lines, so a click on
// line i opens trip i.
func (h *Handler) Legs(c *echo.Context) error {
	ctx := c.Request().Context()

	errs := map[string]string{}
	from, to := c.QueryParam("from"), c.QueryParam("to")
	if from == "" {
		errs["from"] = "is required"
	}
	if to == "" {
		errs["to"] = "is required"
	}
	days, ok := windowDays(c)
	if !ok {
		errs["days"] = "must be between 1 and " + strconv.Itoa(maxWindowDays)
	}
	if len(errs) > 0 {
		return httpx.ValidationFailed(c, errs)
	}

	trips, err := h.store.LegTrips(ctx, from, to, h.today(), days)
	if err != nil {
		slog.ErrorContext(ctx, "map leg trips", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to load trips for this route")
	}
	// Read on a click, right after the map refreshed: always current.
	c.Response().Header().Set("Cache-Control", "no-cache")
	return c.JSON(http.StatusOK, LegTrips{WindowDays: days, Trips: trips})
}

// MultiStopTrips lists the multi-stop trips that stop at `city` and depart in
// the next `days` days, each with its whole route, so the map can draw them
// when that city is picked.
func (h *Handler) MultiStopTrips(c *echo.Context) error {
	ctx := c.Request().Context()

	errs := map[string]string{}
	city := c.QueryParam("city")
	if city == "" {
		errs["city"] = "is required"
	}
	days, ok := windowDays(c)
	if !ok {
		errs["days"] = "must be between 1 and " + strconv.Itoa(maxWindowDays)
	}
	if len(errs) > 0 {
		return httpx.ValidationFailed(c, errs)
	}

	trips, err := h.store.MultiStopTrips(ctx, city, h.today(), days)
	if err != nil {
		slog.ErrorContext(ctx, "map multi-stop trips", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to load multi-stop trips")
	}
	// Read when a city is picked, possibly right after a publish: always current.
	c.Response().Header().Set("Cache-Control", "no-cache")
	return c.JSON(http.StatusOK, MultiStopTrips{WindowDays: days, Trips: trips})
}

// Routes returns the corridors of trips departing in the next `days` days
// (1-365, default 90) and the cities they connect.
func (h *Handler) Routes(c *echo.Context) error {
	ctx := c.Request().Context()

	days, ok := windowDays(c)
	if !ok {
		return httpx.ValidationFailed(c, map[string]string{"days": "must be between 1 and " + strconv.Itoa(maxWindowDays)})
	}

	today := h.today()
	routes, hubs, err := h.store.Corridors(ctx, today, days)
	if err != nil {
		slog.ErrorContext(ctx, "map corridors", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to load map routes")
	}

	// Cheap to recompute but polled by every open map: allow brief shared caching.
	c.Response().Header().Set("Cache-Control", "public, max-age=15, stale-while-revalidate=60")
	return c.JSON(http.StatusOK, Snapshot{
		WindowDays:  days,
		GeneratedAt: h.now().UTC(),
		Hubs:        hubs,
		Routes:      routes,
	})
}
