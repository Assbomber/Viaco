package trip

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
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
	trips     []Trip
	created   *CreateTripInput
	lastList  ListFilter
	cancelled map[string]bool
}

func (s *fakeStore) ListCities(context.Context) ([]City, error) {
	return []City{{ID: "goa", Name: "Goa", CountryCode: "IN"}}, nil
}

func (s *fakeStore) CreateTrip(_ context.Context, host string, in CreateTripInput) (Trip, error) {
	if in.OriginCityID == "atlantis" {
		return Trip{}, &UnknownCityError{Field: "origin_city_id"}
	}
	s.created = &in
	t := Trip{ID: tripID, Host: Host{ID: host}, OpenSeats: in.OpenSeats, CostPerSeatMinor: in.CostPerSeatMinor,
		Currency: in.Currency, DepartureDate: in.DepartureDate, Status: StatusPublished}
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

func newTestServer(store *fakeStore) *echo.Echo {
	e := echo.New()
	authHandler := auth.NewHandler(fakeAuthStore{}, nil, config.AuthConfig{CookieName: "viaco_session"}, "")
	h := NewHandler(store)
	h.now = func() time.Time { return time.Date(2027, 1, 10, 12, 0, 0, 0, time.UTC) }
	h.RegisterRoutes(e.Group("/v1"), authHandler.RequireAuth)
	return e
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
	"origin_city_id": "bengaluru", "destination_city_id": "goa",
	"departure_date": "2027-01-20", "open_seats": 3,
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
	if store.created == nil || store.created.Currency != "INR" || len(store.created.Itinerary) != 1 {
		t.Fatalf("expected normalized input to reach the store, got %+v", store.created)
	}

	var got Trip
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if got.Host.ID != hostID || got.EstTotalMinor != 1800000 || got.DepartureDate.String() != "2027-01-20" {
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

func TestGetTripNotFound(t *testing.T) {
	e := newTestServer(&fakeStore{})
	if rec := do(e, http.MethodGet, "/v1/trips/"+tripID, "", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec.Code)
	}
}

func TestCancelTrip(t *testing.T) {
	e := newTestServer(&fakeStore{cancelled: map[string]bool{}})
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
}
