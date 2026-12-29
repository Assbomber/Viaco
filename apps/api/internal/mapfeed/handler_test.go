package mapfeed

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/labstack/echo/v5"
)

type fakeStore struct {
	from     time.Time
	days     int
	legFrom  string
	legTo    string
	legTrips []LegTrip
	city     string
	multi    []MultiStopTrip
}

func (s *fakeStore) MultiStopTrips(_ context.Context, city string, from time.Time, days int) ([]MultiStopTrip, error) {
	s.city, s.from, s.days = city, from, days
	return s.multi, nil
}

func (s *fakeStore) LegTrips(_ context.Context, fromCity, toCity string, from time.Time, days int) ([]LegTrip, error) {
	s.legFrom, s.legTo, s.from, s.days = fromCity, toCity, from, days
	return s.legTrips, nil
}

func (s *fakeStore) Corridors(_ context.Context, from time.Time, days int) ([]Corridor, []Hub, error) {
	s.from, s.days = from, days
	return []Corridor{{ID: "goa__mumbai", OriginCityID: "goa", DestinationCityID: "mumbai", Trips: 2, Travelers: 5}},
		[]Hub{{ID: "goa", Travelers: 5}, {ID: "mumbai", Travelers: 5}}, nil
}

func newTestServer(store Store) *echo.Echo {
	e := echo.New()
	h := NewHandler(store)
	h.now = func() time.Time { return time.Date(2027, 1, 10, 18, 30, 0, 0, time.UTC) }
	h.RegisterRoutes(e.Group("/v1/map"))
	return e
}

func get(e *echo.Echo, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

func TestRoutesDefaultsToNinetyDaysFromToday(t *testing.T) {
	store := &fakeStore{}
	rec := get(newTestServer(store), "/v1/map/routes")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body)
	}
	if store.days != 90 || !store.from.Equal(time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("unexpected window: from %v, %d days", store.from, store.days)
	}
	if cc := rec.Header().Get("Cache-Control"); cc == "" {
		t.Fatalf("expected a Cache-Control header")
	}
	var snap Snapshot
	if err := json.Unmarshal(rec.Body.Bytes(), &snap); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if snap.WindowDays != 90 || len(snap.Routes) != 1 || len(snap.Hubs) != 2 {
		t.Fatalf("unexpected snapshot: %+v", snap)
	}
}

func TestRoutesValidatesDays(t *testing.T) {
	store := &fakeStore{}
	e := newTestServer(store)
	if rec := get(e, "/v1/map/routes?days=30"); rec.Code != http.StatusOK || store.days != 30 {
		t.Fatalf("expected 200 with 30 days, got %d / %d", rec.Code, store.days)
	}
	for _, bad := range []string{"0", "366", "abc"} {
		if rec := get(e, "/v1/map/routes?days="+bad); rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("days=%s: expected 422, got %d", bad, rec.Code)
		}
	}
}

func TestLegsListsTripsOnTheLeg(t *testing.T) {
	store := &fakeStore{legTrips: []LegTrip{{TripID: "t1", LegDate: "2027-01-12"}, {TripID: "t2", LegDate: "2027-01-14"}}}
	rec := get(newTestServer(store), "/v1/map/legs?from=mumbai&to=goa&days=30")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body)
	}
	if store.legFrom != "mumbai" || store.legTo != "goa" || store.days != 30 ||
		!store.from.Equal(time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("unexpected query: %s -> %s from %v, %d days", store.legFrom, store.legTo, store.from, store.days)
	}
	var body LegTrips
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body.WindowDays != 30 || len(body.Trips) != 2 || body.Trips[0].TripID != "t1" {
		t.Fatalf("unexpected body: %+v", body)
	}
}

func TestLegsValidatesQuery(t *testing.T) {
	e := newTestServer(&fakeStore{})
	for _, path := range []string{"/v1/map/legs?to=goa", "/v1/map/legs?from=mumbai", "/v1/map/legs?from=mumbai&to=goa&days=0"} {
		if rec := get(e, path); rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("%s: expected 422, got %d", path, rec.Code)
		}
	}
}

func TestMultiStopTripsListsTripsWithTheirRoutes(t *testing.T) {
	store := &fakeStore{multi: []MultiStopTrip{{
		TripID: "t1", DepartureDate: "2027-01-12",
		Stops: []RouteStop{{CityID: "bengaluru"}, {CityID: "kochi"}, {CityID: "goa"}},
	}}}
	rec := get(newTestServer(store), "/v1/map/multi-stop-trips?city=kochi&days=60")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body)
	}
	if store.city != "kochi" || store.days != 60 || !store.from.Equal(time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("unexpected query: %s from %v, %d days", store.city, store.from, store.days)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("expected no-cache, got %q", cc)
	}
	var body MultiStopTrips
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body.WindowDays != 60 || len(body.Trips) != 1 || len(body.Trips[0].Stops) != 3 {
		t.Fatalf("unexpected body: %+v", body)
	}
}

func TestMultiStopTripsValidatesQuery(t *testing.T) {
	e := newTestServer(&fakeStore{})
	for _, path := range []string{"/v1/map/multi-stop-trips", "/v1/map/multi-stop-trips?city=kochi&days=0", "/v1/map/multi-stop-trips?city=kochi&days=999"} {
		if rec := get(e, path); rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("%s: expected 422, got %d", path, rec.Code)
		}
	}
}
