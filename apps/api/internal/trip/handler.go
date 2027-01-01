package trip

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"time"
	"unicode/utf8"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/Assbomber/Viaco/apps/api/internal/upload"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v5"
)

const (
	defaultPageSize = 20
	maxPageSize     = 100
	maxHostTrips    = 100
)

// CoverImages verifies uploaded cover images and resolves their public URLs
// (implemented by upload.Service).
type CoverImages interface {
	// VerifyTripCover returns an error whose message is safe for clients
	// (see upload.ErrInvalidKey) when key is not a valid upload of userID's.
	VerifyTripCover(ctx context.Context, userID, key string) error
	URL(key string) string
	Delete(ctx context.Context, key string) error
}

// Crew tells a trip's crew and pending travelers about changes (implemented by
// chat.TripNotices).
type Crew interface {
	// PostUpdate writes a notice to the crew chat inside tx.
	PostUpdate(ctx context.Context, tx pgx.Tx, tripID, hostID, body string) error
	// TripChanged makes open pages reload, after a change is committed.
	TripChanged(ctx context.Context, tripID string)
}

// Handler serves the trip HTTP endpoints.
type Handler struct {
	store  Store
	covers CoverImages // nil when uploads are not configured
	crew   Crew
	now    func() time.Time
}

// NewHandler wires the trip HTTP handlers with their store. covers may be nil,
// in which case trips cannot have cover images.
func NewHandler(store Store, covers CoverImages, crew Crew) *Handler {
	return &Handler{store: store, covers: covers, crew: crew, now: time.Now}
}

// present fills fields derived from other services before a trip is returned.
func (h *Handler) present(t *Trip) {
	t.CoverImageURL = nil
	if t.CoverImageKey != nil && h.covers != nil {
		u := h.covers.URL(*t.CoverImageKey)
		t.CoverImageURL = &u
	}
}

func (h *Handler) presentAll(trips []Trip) {
	for i := range trips {
		h.present(&trips[i])
	}
}

// RegisterRoutes mounts trip endpoints onto the given route group (typically "/v1").
// requireAuth guards the endpoints that act as the signed-in user.
func (h *Handler) RegisterRoutes(g *echo.Group, requireAuth echo.MiddlewareFunc) {
	g.GET("/cities", h.SearchCities)
	g.GET("/trips", h.ListTrips)
	g.GET("/trips/search", h.SearchTrips)
	g.GET("/trips/calendar", h.SearchCalendar)
	g.POST("/trips", h.CreateTrip, requireAuth)
	g.GET("/trips/:id", h.GetTrip)
	g.PUT("/trips/:id", h.UpdateTrip, requireAuth)
	g.DELETE("/trips/:id", h.CancelTrip, requireAuth)
	g.GET("/me/trips", h.ListMyTrips, requireAuth)
}

func (h *Handler) today() Date { return NewDate(h.now().UTC()) }

// SearchCities finds cities by name for the city pickers ("banglore" finds
// Bengaluru). Query: q (required), limit (1-20, default 8).
func (h *Handler) SearchCities(c *echo.Context) error {
	ctx := c.Request().Context()
	q := c.QueryParam("q")
	key := NormalizeCityName(q)
	fields := map[string]string{}
	switch {
	case utf8.RuneCountInString(q) > MaxCitySearchLen:
		fields["q"] = "must be at most " + strconv.Itoa(MaxCitySearchLen) + " characters"
	case key == "":
		fields["q"] = "is required"
	}
	limit := DefaultCitySearchMax
	if v := c.QueryParam("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > MaxCitySearchResults {
			fields["limit"] = "must be between 1 and " + strconv.Itoa(MaxCitySearchResults)
		} else {
			limit = n
		}
	}
	if len(fields) > 0 {
		return httpx.ValidationFailed(c, fields)
	}

	cities, err := h.store.SearchCities(ctx, key, limit)
	if err != nil {
		slog.ErrorContext(ctx, "search cities", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to search cities")
	}
	// The catalog only changes when it is synced, so results can be cached.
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
	if in.CoverImageKey != nil {
		if ok, err := h.verifyCover(c, user.ID, *in.CoverImageKey); !ok {
			return err
		}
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

	h.present(&t)
	c.Response().Header().Set(echo.HeaderLocation, "/v1/trips/"+t.ID)
	return c.JSON(http.StatusCreated, t)
}

// verifyCover checks that key is a cover uploaded by userID. When it isn't, ok
// is false and the response has been written; return err from the handler.
func (h *Handler) verifyCover(c *echo.Context, userID, key string) (ok bool, err error) {
	ctx := c.Request().Context()
	if h.covers == nil {
		return false, httpx.ValidationFailed(c, map[string]string{"cover_image_key": "image uploads are not available"})
	}
	if err := h.covers.VerifyTripCover(ctx, userID, key); err != nil {
		var invalid *upload.ErrInvalidKey
		if errors.As(err, &invalid) {
			return false, httpx.ValidationFailed(c, map[string]string{"cover_image_key": invalid.Reason})
		}
		slog.ErrorContext(ctx, "verify cover image", "err", err, "user_id", userID)
		return false, httpx.Error(c, http.StatusInternalServerError, "failed to check the cover image")
	}
	return true, nil
}

// UpdateTrip edits one of the signed-in user's open trips and tells the crew.
func (h *Handler) UpdateTrip(c *echo.Context) error {
	ctx := c.Request().Context()
	user, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	var in UpdateTripInput
	if ok, err := httpx.Decode(c, &in); !ok {
		return err
	}
	in.Normalize()
	if in.KeepCoverImage {
		in.CoverImageKey = nil // the current key is used instead
	} else if in.CoverImageKey != nil {
		if ok, err := h.verifyCover(c, user.ID, *in.CoverImageKey); !ok {
			return err
		}
	}

	id := c.Param("id")
	res, err := h.store.UpdateTrip(ctx, id, user.ID, in, h.today(), h.crew.PostUpdate)
	var invalid *InvalidError
	var unknown *UnknownCityError
	switch {
	case errors.As(err, &invalid):
		return httpx.ValidationFailed(c, invalid.Fields)
	case errors.As(err, &unknown):
		return httpx.ValidationFailed(c, map[string]string{unknown.Field: "is not a known city"})
	case errors.Is(err, ErrNotFound):
		return httpx.Error(c, http.StatusNotFound, "trip not found")
	case errors.Is(err, ErrForbidden):
		return httpx.Error(c, http.StatusForbidden, err.Error())
	case errors.Is(err, ErrNotEditable):
		return httpx.Error(c, http.StatusConflict, err.Error())
	case err != nil:
		slog.ErrorContext(ctx, "update trip", "err", err, "user_id", user.ID)
		return httpx.Error(c, http.StatusInternalServerError, "failed to update trip")
	}

	if res.Changed {
		h.crew.TripChanged(ctx, id)
	}
	if res.ReplacedCoverKey != nil && h.covers != nil {
		// Best effort: a leftover file is harmless, a failed edit is not.
		if err := h.covers.Delete(context.WithoutCancel(ctx), *res.ReplacedCoverKey); err != nil {
			slog.ErrorContext(ctx, "delete replaced cover image", "err", err, "trip_id", id)
		}
	}
	h.present(&res.Trip)
	return c.JSON(http.StatusOK, res.Trip)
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
	h.present(&t)
	return c.JSON(http.StatusOK, t)
}

// SearchTrips matches published, bookable trips by exact, overlap, or
// convergence rules. When date is provided, matches that exact date; when
// omitted ("any date"), matches all upcoming trips from yesterday (UTC) onward.
//
// Query: origin, destination (city ids; at least one required), date
// (YYYY-MM-DD, optional), limit (1-100, default 20), cursor (from next_cursor).
func (h *Handler) SearchTrips(c *echo.Context) error {
	ctx := c.Request().Context()
	f, fields := h.parseSearchFilter(c)
	if fields != nil {
		return httpx.ValidationFailed(c, fields)
	}

	pageSize := f.Limit
	f.Limit = pageSize + 1 // one extra row tells us whether there is a next page
	res, err := h.store.SearchTrips(ctx, f)
	if err != nil {
		slog.ErrorContext(ctx, "search trips", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to search trips")
	}

	matches := res.Matches
	var next string
	if len(matches) > pageSize {
		matches = matches[:pageSize]
		last := matches[pageSize-1]
		next = SearchCursor{
			Priority:      matchPriority(last.MatchType),
			DepartureDate: last.DepartureDate,
			ID:            last.ID,
		}.Encode()
	}
	if matches == nil {
		matches = []TripMatch{}
	}
	for i := range matches {
		h.present(&matches[i].Trip)
	}
	return c.JSON(http.StatusOK, SearchResponse{
		Mode:         res.Mode,
		Date:         f.Date,
		TotalMatches: res.Total,
		Data:         matches,
		NextCursor:   next,
	})
}

func (h *Handler) parseSearchFilter(c *echo.Context) (SearchFilter, map[string]string) {
	fields := map[string]string{}
	minDate := h.today().AddDays(-departureGraceDays)
	f := SearchFilter{
		OriginCityID:      c.QueryParam("origin"),
		DestinationCityID: c.QueryParam("destination"),
		MinDate:           minDate,
		Limit:             defaultPageSize,
	}
	if f.OriginCityID != "" && !cityIDPattern.MatchString(f.OriginCityID) {
		fields["origin"] = "is not a valid city id"
	}
	if f.DestinationCityID != "" && !cityIDPattern.MatchString(f.DestinationCityID) {
		fields["destination"] = "is not a valid city id"
	}
	if f.OriginCityID == "" && f.DestinationCityID == "" {
		fields["origin"] = "origin or destination is required"
	} else if f.OriginCityID != "" && f.OriginCityID == f.DestinationCityID {
		fields["destination"] = "must differ from origin"
	}
	if v := c.QueryParam("date"); v != "" {
		if d, err := ParseDate(v); err != nil {
			fields["date"] = err.Error()
		} else if d.Before(minDate.Time) {
			fields["date"] = "must not be in the past"
		} else {
			f.Date = &d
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
		cur, err := DecodeSearchCursor(v)
		if err != nil {
			fields["cursor"] = err.Error()
		} else {
			f.After = &cur
		}
	}
	if len(fields) > 0 {
		return SearchFilter{}, fields
	}
	return f, nil
}

// SearchCalendar returns pre-aggregated per-day bookable trip, traveler, and
// seat counts from search_day_counts for the search calendar popover.
//
// Query: origin (optional city id), destination (optional city id),
// from (YYYY-MM-DD, defaults to today UTC), to (YYYY-MM-DD, defaults to from+41d;
// max span 62 days inclusive).
func (h *Handler) SearchCalendar(c *echo.Context) error {
	ctx := c.Request().Context()
	f, fields := h.parseCalendarFilter(c)
	if fields != nil {
		return httpx.ValidationFailed(c, fields)
	}

	days, err := h.store.SearchCalendar(ctx, f)
	if err != nil {
		slog.ErrorContext(ctx, "search calendar", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to load calendar counts")
	}
	if days == nil {
		days = []CalendarDay{}
	}
	c.Response().Header().Set("Cache-Control", "no-store")
	return c.JSON(http.StatusOK, CalendarResponse{
		From:  f.From,
		To:    f.To,
		Scope: f.Scope(),
		Days:  days,
	})
}

func (h *Handler) parseCalendarFilter(c *echo.Context) (CalendarFilter, map[string]string) {
	fields := map[string]string{}
	from := h.today()
	if v := c.QueryParam("from"); v != "" {
		d, err := ParseDate(v)
		if err != nil {
			fields["from"] = err.Error()
		} else {
			from = d
		}
	}
	to := from.AddDays(41)
	if v := c.QueryParam("to"); v != "" {
		d, err := ParseDate(v)
		if err != nil {
			fields["to"] = err.Error()
		} else {
			to = d
		}
	}
	if fields["from"] == "" && fields["to"] == "" {
		if to.Before(from.Time) {
			fields["to"] = "must be on or after from"
		} else if DurationDays(from, to) > maxCalendarSpanDays {
			fields["to"] = "date range must be at most " + strconv.Itoa(maxCalendarSpanDays) + " days"
		}
	}

	origin := c.QueryParam("origin")
	dest := c.QueryParam("destination")
	if origin != "" && !cityIDPattern.MatchString(origin) {
		fields["origin"] = "is not a valid city id"
	}
	if dest != "" && !cityIDPattern.MatchString(dest) {
		fields["destination"] = "is not a valid city id"
	}
	if origin != "" && origin == dest {
		fields["destination"] = "must differ from origin"
	}

	if len(fields) > 0 {
		return CalendarFilter{}, fields
	}
	return CalendarFilter{
		OriginCityID:      origin,
		DestinationCityID: dest,
		From:              from,
		To:                to,
	}, nil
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
	h.presentAll(trips)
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
	h.presentAll(trips)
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
		h.crew.TripChanged(ctx, c.Param("id"))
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
