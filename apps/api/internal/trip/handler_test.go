package trip

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/upload"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v5"
)

const (
	hostToken  = "host-token"
	otherToken = "other-token"
	hostID     = "11111111-1111-1111-1111-111111111111"
	tripID     = "22222222-2222-2222-2222-222222222222"
)

// fakeAuthStore resolves two fixed session tokens; everything else is unused.
type fakeAuthStore struct{ auth.Store }

func (fakeAuthStore) GetUserBySessionToken(_ context.Context, raw string) (auth.User, error) {
	switch raw {
	case hostToken:
		return auth.User{ID: hostID, Name: "Host"}, nil
	case otherToken:
		return auth.User{ID: "33333333-3333-3333-3333-333333333333", Name: "Other"}, nil
	}
	return auth.User{}, auth.ErrSessionNotFound
}

type fakeStore struct {
	trips        []Trip
	matches      []TripMatch
	matchTotal   int64
	calendarDays []CalendarDay
	created      *CreateTripInput
	lastList     ListFilter
	lastSearch   SearchFilter
	lastCalendar CalendarFilter
	cancelled    map[string]bool
	announced    []string
	// last city search
	searchKey   string
	searchLimit int
}

func (s *fakeStore) SearchCalendar(_ context.Context, f CalendarFilter) ([]CalendarDay, error) {
	s.lastCalendar = f
	return s.calendarDays, nil
}

func (s *fakeStore) SearchTrips(_ context.Context, f SearchFilter) (SearchResult, error) {
	s.lastSearch = f
	out := s.matches
	if f.Limit < len(out) {
		out = out[:f.Limit]
	}
	total := s.matchTotal
	if total == 0 {
		total = int64(len(s.matches))
	}
	return SearchResult{Mode: f.Mode(), Total: total, Matches: out}, nil
}

func (s *fakeStore) SearchCities(_ context.Context, key string, limit int) ([]City, error) {
	s.searchKey, s.searchLimit = key, limit
	return []City{{ID: "sao-paulo", Name: "São Paulo", CountryCode: "BR"}}, nil
}

func (s *fakeStore) CreateTrip(_ context.Context, host string, in CreateTripInput) (Trip, error) {
	if in.OriginCityID == "atlantis" {
		return Trip{}, &UnknownCityError{Field: "origin_city_id"}
	}
	for i, d := range in.Destinations {
		if d.CityID == "atlantis" {
			return Trip{}, &UnknownCityError{Field: fmt.Sprintf("destinations[%d].city_id", i)}
		}
	}
	s.created = &in
	t := Trip{ID: tripID, Host: Host{ID: host}, OpenSeats: in.OpenSeats, CostPerSeatMinor: in.CostPerSeatMinor,
		Currency: in.Currency, DepartureDate: in.DepartureDate, EndDate: in.EndDate(), Status: StatusPublished, CoverImageKey: in.CoverImageKey}
	t.fillDerived()
	return t, nil
}

func (s *fakeStore) GetTrip(_ context.Context, id string) (Trip, error) {
	for _, t := range s.trips {
		if t.ID == id {
			return t, nil
		}
	}
	return Trip{}, ErrNotFound
}

func (s *fakeStore) ListTrips(_ context.Context, f ListFilter) ([]Trip, error) {
	s.lastList = f
	if f.Limit < len(s.trips) {
		return s.trips[:f.Limit], nil
	}
	return s.trips, nil
}

func (s *fakeStore) ListHostTrips(context.Context, string, int) ([]Trip, error) { return nil, nil }

func (s *fakeStore) CancelTrip(_ context.Context, id, host string) error {
	if id != tripID {
		return ErrNotFound
	}
	if host != hostID {
		return ErrForbidden
	}
	if s.cancelled[id] {
		return ErrNotCancellable
	}
	s.cancelled[id] = true
	return nil
}

// fakeCovers accepts keys listed in valid and serves them from a fixed host.
type fakeCovers struct{ valid map[string]bool }

func (f fakeCovers) VerifyTripCover(_ context.Context, _ string, key string) error {
	if !f.valid[key] {
		return &upload.ErrInvalidKey{Reason: "is not an upload of yours"}
	}
	return nil
}

func (fakeCovers) URL(key string) string { return "https://cdn.test/" + key }

func (fakeCovers) Delete(context.Context, string) error { return nil }

func newTestServer(store *fakeStore) *echo.Echo {
	return newTestServerWithCovers(store, nil)
}

func newTestServerWithCovers(store *fakeStore, covers CoverImages) *echo.Echo {
	e := echo.New()
	authHandler := auth.NewHandler(fakeAuthStore{}, nil, config.AuthConfig{CookieName: "viaco_session"}, "")
	h := NewHandler(store, covers, store)
	h.now = func() time.Time { return time.Date(2027, 1, 10, 12, 0, 0, 0, time.UTC) }
	h.RegisterRoutes(e.Group("/v1"), authHandler.RequireAuth)
	return e
}

// TripChanged records the announcement, so that fakeStore can stand in for the
// crew.
func (s *fakeStore) TripChanged(_ context.Context, id string) {
	s.announced = append(s.announced, id)
}

func (s *fakeStore) PostUpdate(context.Context, pgx.Tx, string, string, string) error { return nil }

func (s *fakeStore) UpdateTrip(context.Context, string, string, UpdateTripInput, Date, PostNotice) (Updated, error) {
	return Updated{}, ErrNotFound
}

func do(e *echo.Echo, method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	if token != "" {
		req.AddCookie(&http.Cookie{Name: "viaco_session", Value: token})
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

const validBody = `{
	"origin_city_id": "bengaluru",
	"destinations": [
		{"city_id": "goa", "arrival_date": "2027-01-21", "departure_date": "2027-01-21"},
		{"city_id": "hampi", "arrival_date": "2027-01-22"}
	],
	"departure_date": "2027-01-20", "duration_days": 3, "open_seats": 3,
	"currency": "inr", "cost_per_seat_minor": 450000,
	"summary": "Weekend", "itinerary": [{"title": "Day 1", "description": "Drive"}, {"title": "", "description": ""}]
}`

func TestCreateTripRequiresAuth(t *testing.T) {
	e := newTestServer(&fakeStore{})
	if rec := do(e, http.MethodPost, "/v1/trips", "", validBody); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}
}

func TestCreateTrip(t *testing.T) {
	store := &fakeStore{}
	e := newTestServer(store)

	rec := do(e, http.MethodPost, "/v1/trips", hostToken, validBody)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body)
	}
	if loc := rec.Header().Get(echo.HeaderLocation); loc != "/v1/trips/"+tripID {
		t.Fatalf("unexpected Location %q", loc)
	}
	if store.created == nil || store.created.Currency != "INR" || len(store.created.Itinerary) != 1 ||
		store.created.FinalDestination() != "hampi" {
		t.Fatalf("expected normalized input to reach the store, got %+v", store.created)
	}

	var got Trip
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if got.Host.ID != hostID || got.EstTotalMinor != 1800000 || got.DepartureDate.String() != "2027-01-20" ||
		got.EndDate.String() != "2027-01-22" || got.DurationDays != 3 {
		t.Fatalf("unexpected trip: %+v", got)
	}
}

func TestCreateTripRejectsInvalidInput(t *testing.T) {
	e := newTestServer(&fakeStore{})
	cases := []struct {
		name, body, field string
		status            int
	}{
		{"malformed json", `{`, "", http.StatusBadRequest},
		{"unknown field", `{"seats": 3}`, "", http.StatusBadRequest},
		{"past date", strings.Replace(validBody, "2027-01-20", "2027-01-01", 1), "departure_date", http.StatusUnprocessableEntity},
		{"unknown city", strings.Replace(validBody, `"bengaluru"`, `"atlantis"`, 1), "origin_city_id", http.StatusUnprocessableEntity},
		{"unknown destination", strings.Replace(validBody, `"hampi"`, `"atlantis"`, 1), "destinations[1].city_id", http.StatusUnprocessableEntity},
		{"duplicate destination", strings.Replace(validBody, `"hampi"`, `"goa"`, 1), "destinations[1].city_id", http.StatusUnprocessableEntity},
		{"old destination_city_id field", strings.Replace(validBody, `"origin_city_id"`, `"destination_city_id": "goa", "origin_city_id"`, 1), "", http.StatusBadRequest},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := do(e, http.MethodPost, "/v1/trips", hostToken, tc.body)
			if rec.Code != tc.status {
				t.Fatalf("expected %d, got %d: %s", tc.status, rec.Code, rec.Body)
			}
			var body struct{ Fields map[string]string }
			_ = json.Unmarshal(rec.Body.Bytes(), &body)
			if tc.field != "" && body.Fields[tc.field] == "" {
				t.Fatalf("expected an error on %q, got %s", tc.field, rec.Body)
			}
		})
	}
}

func TestListTripsPaginates(t *testing.T) {
	d, _ := ParseDate("2027-01-15")
	store := &fakeStore{trips: []Trip{
		{ID: "aaaaaaaa-0000-0000-0000-000000000001", DepartureDate: d},
		{ID: "aaaaaaaa-0000-0000-0000-000000000002", DepartureDate: d},
		{ID: "aaaaaaaa-0000-0000-0000-000000000003", DepartureDate: d},
	}}
	e := newTestServer(store)

	rec := do(e, http.MethodGet, "/v1/trips?limit=2&origin=goa", "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body)
	}
	var page struct {
		Data       []Trip `json:"data"`
		NextCursor string `json:"next_cursor"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(page.Data) != 2 || page.NextCursor == "" {
		t.Fatalf("expected 2 trips and a next cursor, got %d / %q", len(page.Data), page.NextCursor)
	}
	if store.lastList.Limit != 3 || store.lastList.OriginCityID != "goa" || store.lastList.DepartureFrom.String() != "2027-01-10" {
		t.Fatalf("unexpected filter: %+v", store.lastList)
	}
	cur, err := DecodeCursor(page.NextCursor)
	if err != nil || cur.ID != page.Data[1].ID {
		t.Fatalf("cursor should point at the last returned trip, got %+v (%v)", cur, err)
	}

	if rec := do(e, http.MethodGet, "/v1/trips?limit=0&from=nope", "", ""); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422, got %d", rec.Code)
	}
}

func TestSearchCities(t *testing.T) {
	store := &fakeStore{}
	e := newTestServer(store)

	rec := do(e, http.MethodGet, "/v1/cities?q=S%C3%A3o%20Paulo!&limit=5", "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body)
	}
	if store.searchKey != "sao paulo" || store.searchLimit != 5 {
		t.Fatalf("expected the normalized query to reach the store, got %q (limit %d)", store.searchKey, store.searchLimit)
	}
	if !strings.Contains(rec.Body.String(), `"id":"sao-paulo"`) || rec.Header().Get("Cache-Control") == "" {
		t.Fatalf("unexpected response: %s", rec.Body)
	}

	do(e, http.MethodGet, "/v1/cities?q=goa", "", "")
	if store.searchLimit != DefaultCitySearchMax {
		t.Fatalf("expected the default limit, got %d", store.searchLimit)
	}

	for _, path := range []string{
		"/v1/cities",
		"/v1/cities?q=%20%2C.",
		"/v1/cities?q=" + strings.Repeat("a", MaxCitySearchLen+1),
		"/v1/cities?q=goa&limit=0",
		"/v1/cities?q=goa&limit=21",
	} {
		if rec := do(e, http.MethodGet, path, "", ""); rec.Code != http.StatusUnprocessableEntity {
			t.Errorf("%s: expected 422, got %d", path, rec.Code)
		}
	}
}

func TestGetTripNotFound(t *testing.T) {
	e := newTestServer(&fakeStore{})
	if rec := do(e, http.MethodGet, "/v1/trips/"+tripID, "", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec.Code)
	}
}

func TestCancelTrip(t *testing.T) {
	store := &fakeStore{cancelled: map[string]bool{}}
	e := newTestServer(store)
	steps := []struct {
		token  string
		id     string
		status int
	}{
		{"", tripID, http.StatusUnauthorized},
		{otherToken, tripID, http.StatusForbidden},
		{hostToken, "33333333-0000-0000-0000-000000000000", http.StatusNotFound},
		{hostToken, tripID, http.StatusNoContent},
		{hostToken, tripID, http.StatusConflict},
	}
	for i, s := range steps {
		if rec := do(e, http.MethodDelete, "/v1/trips/"+s.id, s.token, ""); rec.Code != s.status {
			t.Fatalf("step %d: expected %d, got %d: %s", i, s.status, rec.Code, rec.Body)
		}
	}
	// Only the successful cancellation is announced.
	if len(store.announced) != 1 || store.announced[0] != tripID {
		t.Fatalf("announced %v", store.announced)
	}
}

func TestCreateTripCoverImage(t *testing.T) {
	const key = "trip-covers/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.webp"
	withCover := strings.Replace(validBody, `"summary"`, `"cover_image_key": "`+key+`", "summary"`, 1)

	t.Run("uploads not configured", func(t *testing.T) {
		rec := do(newTestServer(&fakeStore{}), http.MethodPost, "/v1/trips", hostToken, withCover)
		if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "cover_image_key") {
			t.Fatalf("expected 422 on cover_image_key, got %d: %s", rec.Code, rec.Body)
		}
	})

	t.Run("key not owned or not uploaded", func(t *testing.T) {
		e := newTestServerWithCovers(&fakeStore{}, fakeCovers{})
		rec := do(e, http.MethodPost, "/v1/trips", hostToken, withCover)
		if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "is not an upload of yours") {
			t.Fatalf("expected 422 with reason, got %d: %s", rec.Code, rec.Body)
		}
	})

	t.Run("valid key is stored and returned as a URL", func(t *testing.T) {
		store := &fakeStore{}
		e := newTestServerWithCovers(store, fakeCovers{valid: map[string]bool{key: true}})
		rec := do(e, http.MethodPost, "/v1/trips", hostToken, withCover)
		if rec.Code != http.StatusCreated {
			t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body)
		}
		if store.created == nil || store.created.CoverImageKey == nil || *store.created.CoverImageKey != key {
			t.Fatalf("expected the key to reach the store, got %+v", store.created)
		}
		var got map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &got)
		if got["cover_image_url"] != "https://cdn.test/"+key {
			t.Fatalf("unexpected cover_image_url %v", got["cover_image_url"])
		}
		if _, leaked := got["cover_image_key"]; leaked {
			t.Fatalf("storage key should not be part of the response")
		}
	})
}

func TestSearchTripsHandler(t *testing.T) {
	d, _ := ParseDate("2027-01-20")
	coverKey := "trip-covers/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.webp"
	store := &fakeStore{
		matches: []TripMatch{
			{Trip: Trip{ID: "aaaaaaaa-0000-0000-0000-000000000001", DepartureDate: d, CoverImageKey: &coverKey}, MatchType: MatchExact},
			{Trip: Trip{ID: "aaaaaaaa-0000-0000-0000-000000000002", DepartureDate: d}, MatchType: MatchOverlap},
			{Trip: Trip{ID: "aaaaaaaa-0000-0000-0000-000000000003", DepartureDate: d}, MatchType: MatchConvergence},
		},
		matchTotal: 3,
	}
	e := newTestServerWithCovers(store, fakeCovers{valid: map[string]bool{coverKey: true}})

	rec := do(e, http.MethodGet, "/v1/trips/search?origin=delhi&destination=mumbai&date=2027-01-20&limit=2", "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body)
	}
	var resp SearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if resp.Mode != ModeOriginDestination || resp.TotalMatches != 3 || len(resp.Data) != 2 || resp.NextCursor == "" {
		t.Fatalf("unexpected search response: %+v", resp)
	}
	if resp.Data[0].CoverImageURL == nil || *resp.Data[0].CoverImageURL != "https://cdn.test/"+coverKey {
		t.Fatalf("expected cover_image_url to be resolved, got %+v", resp.Data[0].CoverImageURL)
	}
	if store.lastSearch.Limit != 3 || store.lastSearch.OriginCityID != "delhi" || store.lastSearch.DestinationCityID != "mumbai" {
		t.Fatalf("unexpected search filter: %+v", store.lastSearch)
	}
	cur, err := DecodeSearchCursor(resp.NextCursor)
	if err != nil || cur.Priority != 2 || cur.ID != resp.Data[1].ID || cur.DepartureDate.String() != "2027-01-20" {
		t.Fatalf("unexpected cursor: %+v (%v)", cur, err)
	}

	// Single-place modes and optional (any) date.
	if rec := do(e, http.MethodGet, "/v1/trips/search?origin=delhi&date=2027-01-20", "", ""); rec.Code != http.StatusOK || store.lastSearch.Mode() != ModeOriginOnly {
		t.Fatalf("origin_only failed: code=%d mode=%s", rec.Code, store.lastSearch.Mode())
	}
	if rec := do(e, http.MethodGet, "/v1/trips/search?destination=mumbai&date=2027-01-20", "", ""); rec.Code != http.StatusOK || store.lastSearch.Mode() != ModeDestinationOnly {
		t.Fatalf("destination_only failed: code=%d mode=%s", rec.Code, store.lastSearch.Mode())
	}
	if rec := do(e, http.MethodGet, "/v1/trips/search?origin=delhi&destination=mumbai", "", ""); rec.Code != http.StatusOK || store.lastSearch.Date != nil || store.lastSearch.MinDate.String() != "2027-01-09" {
		t.Fatalf("any-date search failed: code=%d filter=%+v", rec.Code, store.lastSearch)
	}

	// Validation errors.
	for _, path := range []string{
		"/v1/trips/search",
		"/v1/trips/search?date=2027-01-20",
		"/v1/trips/search?origin=delhi&date=20-01-2027",
		"/v1/trips/search?origin=delhi&date=2027-01-01",
		"/v1/trips/search?origin=delhi&destination=delhi&date=2027-01-20",
		"/v1/trips/search?origin=Bad!&date=2027-01-20",
		"/v1/trips/search?origin=delhi&date=2027-01-20&limit=0",
		"/v1/trips/search?origin=delhi&date=2027-01-20&limit=101",
		"/v1/trips/search?origin=delhi&date=2027-01-20&cursor=nope",
	} {
		if rec := do(e, http.MethodGet, path, "", ""); rec.Code != http.StatusUnprocessableEntity {
			t.Errorf("%s: expected 422, got %d: %s", path, rec.Code, rec.Body)
		}
	}
}

func TestSearchCalendarHandler(t *testing.T) {
	d, _ := ParseDate("2027-01-15")
	store := &fakeStore{
		calendarDays: []CalendarDay{
			{
				Date:        d,
				Trips:       2,
				Travelers:   5,
				Seats:       4,
				PrimaryTier: MatchExact,
				Tiers: CalendarTiers{
					Exact:   CalendarTierCount{Trips: 1, Travelers: 3, Seats: 2},
					Overlap: CalendarTierCount{Trips: 1, Travelers: 2, Seats: 2},
				},
			},
		},
	}
	e := newTestServer(store)

	rec := do(e, http.MethodGet, "/v1/trips/calendar?origin=delhi&destination=mumbai&from=2027-01-01&to=2027-01-31", "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body)
	}
	var resp CalendarResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if resp.Scope != CalendarScopeBoth || len(resp.Days) != 1 || resp.Days[0].Travelers != 5 || resp.Days[0].PrimaryTier != MatchExact {
		t.Fatalf("unexpected calendar response: %+v", resp)
	}
	if store.lastCalendar.From.String() != "2027-01-01" || store.lastCalendar.To.String() != "2027-01-31" {
		t.Fatalf("unexpected filter: %+v", store.lastCalendar)
	}
	if got := rec.Header().Get("Cache-Control"); got == "" {
		t.Fatalf("expected Cache-Control header")
	}

	// Default range and single/all scopes.
	if rec := do(e, http.MethodGet, "/v1/trips/calendar", "", ""); rec.Code != http.StatusOK || store.lastCalendar.Scope() != CalendarScopeAll {
		t.Fatalf("all scope failed: code=%d scope=%s", rec.Code, store.lastCalendar.Scope())
	}
	if rec := do(e, http.MethodGet, "/v1/trips/calendar?origin=delhi", "", ""); rec.Code != http.StatusOK || store.lastCalendar.Scope() != CalendarScopeFrom {
		t.Fatalf("from scope failed: code=%d scope=%s", rec.Code, store.lastCalendar.Scope())
	}
	if rec := do(e, http.MethodGet, "/v1/trips/calendar?destination=mumbai", "", ""); rec.Code != http.StatusOK || store.lastCalendar.Scope() != CalendarScopeTo {
		t.Fatalf("to scope failed: code=%d scope=%s", rec.Code, store.lastCalendar.Scope())
	}

	// Validation errors.
	for _, path := range []string{
		"/v1/trips/calendar?from=bad",
		"/v1/trips/calendar?to=bad",
		"/v1/trips/calendar?from=2027-02-01&to=2027-01-31",
		"/v1/trips/calendar?from=2027-01-01&to=2027-04-01",
		"/v1/trips/calendar?origin=delhi&destination=delhi",
		"/v1/trips/calendar?origin=Bad!",
	} {
		if rec := do(e, http.MethodGet, path, "", ""); rec.Code != http.StatusUnprocessableEntity {
			t.Errorf("%s: expected 422, got %d: %s", path, rec.Code, rec.Body)
		}
	}
}
