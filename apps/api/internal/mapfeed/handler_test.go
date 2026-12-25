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
	from time.Time
	days int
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
