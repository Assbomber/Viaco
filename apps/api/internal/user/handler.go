package user

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/httpx"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/labstack/echo/v5"
)

// maxProfileTrips bounds the trips read for one profile.
const maxProfileTrips = 1000

// Trips reads the trips a user hosts or joined (implemented by trip.PostgresStore).
type Trips interface {
	ListTravelerTrips(ctx context.Context, userID string, limit int) ([]trip.Trip, error)
}

// Handler serves the profile endpoints.
type Handler struct {
	store  Store
	trips  Trips
	photos Photos // nil when object storage is not configured
	now    func() time.Time
}

// NewHandler wires the profile handlers. photos may be nil, which turns postcards off.
func NewHandler(store Store, trips Trips, photos Photos) *Handler {
	return &Handler{store: store, trips: trips, photos: photos, now: time.Now}
}

// RegisterRoutes mounts profile endpoints onto the given route group (typically "/v1").
func (h *Handler) RegisterRoutes(g *echo.Group, requireAuth echo.MiddlewareFunc) {
	g.GET("/users/:id", h.GetPublicProfile)
	g.GET("/me/profile", h.GetMyProfile, requireAuth)
	g.PUT("/me/profile", h.UpdateMyProfile, requireAuth)
	g.PUT("/me/wishlist", h.UpdateWishlist, requireAuth)
	g.PUT("/me/trips/:id/visibility", h.SetTripVisibility, requireAuth)
	g.POST("/me/postcards", h.AddPostcard, requireAuth)
	g.DELETE("/me/postcards/:id", h.DeletePostcard, requireAuth)
	g.POST("/postcards/:id/report", h.ReportPostcard, requireAuth)
}

// GetPublicProfile returns what anyone may see of a traveler: no email, and
// no hidden, cancelled or in-progress trips (nobody learns where they are now).
// Joined trips appear only once completed, because a trip's crew is private.
func (h *Handler) GetPublicProfile(c *echo.Context) error {
	return h.respond(c, c.Param("id"), false)
}

// GetMyProfile returns the signed-in user's full profile.
func (h *Handler) GetMyProfile(c *echo.Context) error {
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	return h.respond(c, u.ID, true)
}

func (h *Handler) respond(c *echo.Context, userID string, own bool) error {
	ctx := c.Request().Context()
	p, err := h.profile(ctx, userID, own)
	if errors.Is(err, ErrNotFound) {
		return httpx.Error(c, http.StatusNotFound, "traveler not found")
	}
	if err != nil {
		slog.ErrorContext(ctx, "load profile", "err", err, "user_id", userID)
		return httpx.Error(c, http.StatusInternalServerError, "failed to load profile")
	}
	return c.JSON(http.StatusOK, p)
}

func (h *Handler) profile(ctx context.Context, userID string, own bool) (Profile, error) {
	account, err := h.store.GetAccount(ctx, userID)
	if err != nil {
		return Profile{}, err
	}
	trips, err := h.trips.ListTravelerTrips(ctx, account.ID, maxProfileTrips)
	if err != nil {
		return Profile{}, err
	}
	hidden, err := h.store.HiddenTrips(ctx, account.ID)
	if err != nil {
		return Profile{}, err
	}
	wishlist, err := h.store.Wishlist(ctx, account.ID)
	if err != nil {
		return Profile{}, err
	}
	trips = slices.DeleteFunc(trips, func(t trip.Trip) bool {
		return t.Status == trip.StatusDraft || (!own && hidden[t.ID])
	})

	today := trip.NewDate(h.now().UTC())
	p := Profile{Account: account, Wishlist: wishlist, Trips: []TripSummary{}, Achievements: achievements(trips, today, account.ID)}
	if p.Wishlist == nil {
		p.Wishlist = []WishlistCity{}
	}
	p.Postcards = []Postcard{}
	if h.photos != nil {
		postcards, err := h.store.Postcards(ctx, account.ID)
		if err != nil {
			return Profile{}, err
		}
		p.PostcardsEnabled = true
		p.Postcards = visiblePostcards(postcards, p.Passport, own, h.photos.URL)
	}
	if !own {
		p.Email = ""
	}
	for _, t := range trips {
		state := stateOf(t, today)
		hosted := t.Host.ID == account.ID
		if !own && (state == TripCancelled || state == TripOngoing || (!hosted && state != TripCompleted)) {
			continue
		}
		cities := make([]trip.City, len(t.Stops))
		for i, s := range t.Stops {
			cities[i] = s.City
		}
		p.Trips = append(p.Trips, TripSummary{
			ID: t.ID, Hosted: hosted, State: state, DepartureDate: t.DepartureDate, EndDate: t.EndDate,
			Cities: cities, Hidden: hidden[t.ID],
		})
	}
	slices.SortStableFunc(p.Trips, func(a, b TripSummary) int { return b.DepartureDate.Compare(a.DepartureDate.Time) })
	return p, nil
}

// decode reads a JSON body, writing the error response when it can't.
func decode(c *echo.Context, dst any) (ok bool, err error) {
	if err := httpx.DecodeJSON(c, dst); err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, httpx.ErrUnsupportedMediaType) {
			status = http.StatusUnsupportedMediaType
		}
		return false, httpx.Error(c, status, err.Error())
	}
	return true, nil
}

// UpdateMyProfile replaces the editable details.
func (h *Handler) UpdateMyProfile(c *echo.Context) error {
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	var d Details
	if ok, err := decode(c, &d); !ok {
		return err
	}
	d.Normalize()
	if fields := d.Validate(); fields != nil {
		return httpx.ValidationFailed(c, fields)
	}
	return h.saved(c, h.store.SaveDetails(c.Request().Context(), u.ID, d), "home_city_id")
}

// UpdateWishlist replaces the dream destinations.
func (h *Handler) UpdateWishlist(c *echo.Context) error {
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	var in struct {
		CityIDs []string `json:"city_ids"`
	}
	if ok, err := decode(c, &in); !ok {
		return err
	}
	ids := distinct(in.CityIDs)
	if len(ids) > MaxWishlist {
		return httpx.ValidationFailed(c, map[string]string{"city_ids": "must list at most " + strconv.Itoa(MaxWishlist)})
	}
	return h.saved(c, h.store.SetWishlist(c.Request().Context(), u.ID, ids), "city_ids")
}

// SetTripVisibility hides or shows one of the user's trips on their public profile.
func (h *Handler) SetTripVisibility(c *echo.Context) error {
	u, ok := auth.CurrentUser(c)
	if !ok {
		return httpx.Error(c, http.StatusUnauthorized, "unauthorized")
	}
	var in struct {
		Hidden bool `json:"hidden"`
	}
	if ok, err := decode(c, &in); !ok {
		return err
	}
	return h.saved(c, h.store.SetTripHidden(c.Request().Context(), u.ID, c.Param("id"), in.Hidden), "")
}

// saved answers a write: 204, or the error it failed with.
func (h *Handler) saved(c *echo.Context, err error, cityField string) error {
	switch {
	case errors.Is(err, ErrUnknownCity):
		return httpx.ValidationFailed(c, map[string]string{cityField: "is not a known city"})
	case errors.Is(err, ErrNotFound):
		return httpx.Error(c, http.StatusNotFound, "trip not found")
	case err != nil:
		slog.ErrorContext(c.Request().Context(), "save profile", "err", err)
		return httpx.Error(c, http.StatusInternalServerError, "failed to save")
	}
	return c.NoContent(http.StatusNoContent)
}
