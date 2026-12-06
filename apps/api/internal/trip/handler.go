package trip

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/labstack/echo/v5"
)

const (
	defaultPageSize = 20
	maxPageSize     = 100
	maxHostTrips    = 100
)

// Handler serves the trip HTTP endpoints.
type Handler struct {
	store Store
	now   func() time.Time
}

// NewHandler wires the trip HTTP handlers with their store.
func NewHandler(store Store) *Handler {
	return &Handler{store: store, now: time.Now}
}

// RegisterRoutes mounts trip endpoints onto the given route group (typically "/v1").
// requireAuth guards the endpoints that act as the signed-in user.
func (h *Handler) RegisterRoutes(g *echo.Group, requireAuth echo.MiddlewareFunc) {
	g.GET("/cities", h.ListCities)
	g.GET("/trips", h.ListTrips)
	g.POST("/trips", h.CreateTrip, requireAuth)
	g.GET("/trips/:id", h.GetTrip)
	g.DELETE("/trips/:id", h.CancelTrip, requireAuth)
	g.GET("/me/trips", h.ListMyTrips, requireAuth)
}

func (h *Handler) today() Date { return NewDate(h.now().UTC()) }

// ListCities returns the cities a route can connect (the From/To dropdowns).
func (h *Handler) ListCities(c *echo.Context) error {
	ctx := c.Request().Context()
	cities, err := h.store.ListCities(ctx)
	if err != nil {
		slog.ErrorContext(ctx, "list cities", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to list cities")
	}
	c.Response().Header().Set("Cache-Control", "public, max-age=3600")
	return c.JSON(http.StatusOK, httpx.NewList(cities, ""))
}

// CreateTrip publishes a new hosted route for the signed-in user.
func (h *Handler) CreateTrip(c *echo.Context) error {
	ctx := c.Request().Context()
	user, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}

	var in CreateTripInput
	if err := httpx.DecodeJSON(c, &in); err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, httpx.ErrUnsupportedMediaType) {
			status = http.StatusUnsupportedMediaType
		}
		return httpx.Error(c, status, err.Error())
	}
	in.Normalize()
	if fields := in.Validate(h.today()); fields != nil {
		return httpx.ValidationFailed(c, fields)
	}

	t, err := h.store.CreateTrip(ctx, user.ID, in)
	if err != nil {
		var unknown *UnknownCityError
		if errors.As(err, &unknown) {
			return httpx.ValidationFailed(c, map[string]string{unknown.Field: "is not a known city"})
		}
		slog.ErrorContext(ctx, "create trip", "err", err, "user_id", user.ID)
		return httpx.Error(c, http.StatusInternalServerError, "failed to create trip")
	}

	c.Response().Header().Set(echo.HeaderLocation, "/v1/trips/"+t.ID)
	return c.JSON(http.StatusCreated, t)
}

// GetTrip returns one trip with its itinerary.
func (h *Handler) GetTrip(c *echo.Context) error {
	ctx := c.Request().Context()
	t, err := h.store.GetTrip(ctx, c.Param("id"))
	if errors.Is(err, ErrNotFound) {
		return httpx.Error(c, http.StatusNotFound, "trip not found")
	}
	if err != nil {
		slog.ErrorContext(ctx, "get trip", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to get trip")
	}
	return c.JSON(http.StatusOK, t)
}

// ListTrips returns upcoming published trips, paginated by cursor.
//
// Query: origin, destination (city ids), from, to (YYYY-MM-DD departure range;
// from defaults to today), limit (1-100, default 20), cursor (from next_cursor).
func (h *Handler) ListTrips(c *echo.Context) error {
	ctx := c.Request().Context()
	f, fields := h.parseListFilter(c)
	if fields != nil {
		return httpx.ValidationFailed(c, fields)
	}

	pageSize := f.Limit
	f.Limit = pageSize + 1 // one extra row tells us whether there is a next page
	trips, err := h.store.ListTrips(ctx, f)
	if err != nil {
		slog.ErrorContext(ctx, "list trips", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to list trips")
	}

	var next string
	if len(trips) > pageSize {
		trips = trips[:pageSize]
		last := trips[pageSize-1]
		next = Cursor{DepartureDate: last.DepartureDate, ID: last.ID}.Encode()
	}
	return c.JSON(http.StatusOK, httpx.NewList(trips, next))
}

func (h *Handler) parseListFilter(c *echo.Context) (ListFilter, map[string]string) {
	fields := map[string]string{}
	f := ListFilter{
		OriginCityID:      c.QueryParam("origin"),
		DestinationCityID: c.QueryParam("destination"),
		DepartureFrom:     h.today(),
		Limit:             defaultPageSize,
	}
	if f.OriginCityID != "" && !cityIDPattern.MatchString(f.OriginCityID) {
		fields["origin"] = "is not a valid city id"
	}
	if f.DestinationCityID != "" && !cityIDPattern.MatchString(f.DestinationCityID) {
		fields["destination"] = "is not a valid city id"
	}
	if v := c.QueryParam("from"); v != "" {
		d, err := ParseDate(v)
		if err != nil {
			fields["from"] = err.Error()
		} else if d.After(f.DepartureFrom.Time) {
			f.DepartureFrom = d // past departures are never listed
		}
	}
	if v := c.QueryParam("to"); v != "" {
		d, err := ParseDate(v)
		if err != nil {
			fields["to"] = err.Error()
		} else {
			f.DepartureTo = &d
		}
	}
	if v := c.QueryParam("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > maxPageSize {
			fields["limit"] = "must be between 1 and " + strconv.Itoa(maxPageSize)
		} else {
			f.Limit = n
		}
	}
	if v := c.QueryParam("cursor"); v != "" {
		cur, err := DecodeCursor(v)
		if err != nil {
			fields["cursor"] = err.Error()
		} else {
			f.After = &cur
		}
	}
	if len(fields) > 0 {
		return ListFilter{}, fields
	}
	return f, nil
}

// ListMyTrips returns the signed-in user's hosted trips in any status.
func (h *Handler) ListMyTrips(c *echo.Context) error {
	ctx := c.Request().Context()
	user, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	trips, err := h.store.ListHostTrips(ctx, user.ID, maxHostTrips)
	if err != nil {
		slog.ErrorContext(ctx, "list host trips", "err", err, "user_id", user.ID)
		return httpx.Error(c, http.StatusInternalServerError, "failed to list trips")
	}
	return c.JSON(http.StatusOK, httpx.NewList(trips, ""))
}

// CancelTrip cancels one of the signed-in user's published trips.
func (h *Handler) CancelTrip(c *echo.Context) error {
	ctx := c.Request().Context()
	user, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	err := h.store.CancelTrip(ctx, c.Param("id"), user.ID)
	switch {
	case err == nil:
		return c.NoContent(http.StatusNoContent)
	case errors.Is(err, ErrNotFound):
		return httpx.Error(c, http.StatusNotFound, "trip not found")
	case errors.Is(err, ErrForbidden):
		return httpx.Error(c, http.StatusForbidden, err.Error())
	case errors.Is(err, ErrNotCancellable):
		return httpx.Error(c, http.StatusConflict, err.Error())
	default:
		slog.ErrorContext(ctx, "cancel trip", "err", err, "user_id", user.ID)
		return httpx.Error(c, http.StatusInternalServerError, "failed to cancel trip")
	}
}
