//go:build integration

package trip_test

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/db"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Run with: make test-db (needs make infra-up). Each run uses a scratch database.

func TestIntegrationSearchTrips(t *testing.T) {
	ctx := context.Background()
	pool := scratchDB(t, ctx)

	if err := database.Migrate(ctx, pool, db.Migrations); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	host := seedFixture(t, ctx, pool)
	store := trip.NewPostgresStore(pool)

	d0 := today().AddDate(0, 0, 10)
	d := func(offset int) trip.Date { return trip.Date{Time: d0.AddDate(0, 0, offset)} }

	// Build a hand-checked route dataset mirroring Trip_matching_POC's edge cases:
	//   t1 (overlap)     : Chandigarh (dep d0-1) -> Delhi (arr d0, dep d0) -> Mumbai (arr d0+1, dep d0+1) -> Bengaluru (arr d0+3)
	//   t2 (exact)       : Delhi (dep d0) -> Mumbai (arr d0+1)
	//   t3 (convergence) : Jaipur (dep d0-1) -> Mumbai (arr d0)
	//   t4 (dedup exact) : Delhi (dep d0) -> Mumbai (arr d0)  [matches exact AND convergence on d0 -> exact wins]
	//   t5 (reverse)     : Mumbai (dep d0) -> Delhi (arr d0+1) [must NOT match Delhi -> Mumbai]
	//   t6 (cancelled)   : Delhi (dep d0) -> Mumbai (arr d0+1) [cancelled -> must disappear]
	//   t7 (full)        : Delhi (dep d0) -> Mumbai (arr d0+1) [seats_filled == open_seats -> excluded]
	//   t8 (waypoint arr): Jaipur (dep d0-1) -> Mumbai (arr d0, dep d0+1) -> Goa (arr d0+2) [waypoint arrival at Mumbai on d0]
	t1 := createRoute(t, ctx, store, host, []stopSpec{
		{"chandigarh", nil, ptr(d(-1))},
		{"delhi", ptr(d(0)), ptr(d(0))},
		{"mumbai", ptr(d(1)), ptr(d(1))},
		{"bengaluru", ptr(d(3)), nil},
	}, 3)
	t2 := createRoute(t, ctx, store, host, []stopSpec{
		{"delhi", nil, ptr(d(0))},
		{"mumbai", ptr(d(1)), nil},
	}, 3)
	t3 := createRoute(t, ctx, store, host, []stopSpec{
		{"jaipur", nil, ptr(d(-1))},
		{"mumbai", ptr(d(0)), nil},
	}, 3)
	t4 := createRoute(t, ctx, store, host, []stopSpec{
		{"delhi", nil, ptr(d(0))},
		{"mumbai", ptr(d(0)), nil},
	}, 3)
	t5 := createRoute(t, ctx, store, host, []stopSpec{
		{"mumbai", nil, ptr(d(0))},
		{"delhi", ptr(d(1)), nil},
	}, 3)
	t6 := createRoute(t, ctx, store, host, []stopSpec{
		{"delhi", nil, ptr(d(0))},
		{"mumbai", ptr(d(1)), nil},
	}, 3)
	if err := store.CancelTrip(ctx, t6.ID, host); err != nil {
		t.Fatalf("cancel t6: %v", err)
	}
	t7 := createRoute(t, ctx, store, host, []stopSpec{
		{"delhi", nil, ptr(d(0))},
		{"mumbai", ptr(d(1)), nil},
	}, 2)
	if _, err := pool.Exec(ctx, `UPDATE trips SET seats_filled = open_seats WHERE id = $1`, t7.ID); err != nil {
		t.Fatalf("fill t7: %v", err)
	}
	t8 := createRoute(t, ctx, store, host, []stopSpec{
		{"jaipur", nil, ptr(d(-1))},
		{"mumbai", ptr(d(0)), ptr(d(1))},
		{"goa", ptr(d(2)), nil},
	}, 3)

	name := map[string]string{
		t1.ID: "t1", t2.ID: "t2", t3.ID: "t3", t4.ID: "t4",
		t5.ID: "t5", t6.ID: "t6", t7.ID: "t7", t8.ID: "t8",
	}
	grouped := func(res trip.SearchResult) map[trip.MatchType]map[string]bool {
		g := map[trip.MatchType]map[string]bool{}
		for _, m := range res.Matches {
			if g[m.MatchType] == nil {
				g[m.MatchType] = map[string]bool{}
			}
			g[m.MatchType][name[m.ID]] = true
		}
		return g
	}

	t.Run("origin_destination tiers, dedup, cancel and full filters", func(t *testing.T) {
		res, err := store.SearchTrips(ctx, trip.SearchFilter{
			OriginCityID: "delhi", DestinationCityID: "mumbai", Date: ptr(d(0)), Limit: 20,
		})
		if err != nil {
			t.Fatal(err)
		}
		if res.Mode != trip.ModeOriginDestination || res.Total != 5 {
			t.Fatalf("got mode=%s total=%d, want origin_destination total=5", res.Mode, res.Total)
		}
		want := map[trip.MatchType]map[string]bool{
			trip.MatchExact:       {"t2": true, "t4": true},
			trip.MatchOverlap:     {"t1": true},
			trip.MatchConvergence: {"t3": true, "t8": true},
		}
		if got := grouped(res); !reflect.DeepEqual(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}

		// Verify join_at / leave_at for overlap match t1.
		for _, m := range res.Matches {
			if m.ID == t1.ID {
				if m.JoinAt == nil || m.JoinAt.City.ID != "delhi" || m.JoinAt.Date.String() != d(0).String() {
					t.Fatalf("t1 join_at mismatch: %+v", m.JoinAt)
				}
				if m.LeaveAt == nil || m.LeaveAt.City.ID != "mumbai" || m.LeaveAt.Date.String() != d(1).String() {
					t.Fatalf("t1 leave_at mismatch: %+v", m.LeaveAt)
				}
			}
			if m.ID == t3.ID {
				if m.JoinAt != nil || m.LeaveAt == nil || m.LeaveAt.City.ID != "mumbai" || m.LeaveAt.Date.String() != d(0).String() {
					t.Fatalf("t3 convergence join/leave mismatch: join=%+v leave=%+v", m.JoinAt, m.LeaveAt)
				}
			}
		}
	})

	t.Run("direction matters", func(t *testing.T) {
		res, err := store.SearchTrips(ctx, trip.SearchFilter{
			OriginCityID: "mumbai", DestinationCityID: "delhi", Date: ptr(d(0)), Limit: 20,
		})
		if err != nil {
			t.Fatal(err)
		}
		// t1 passes Delhi -> Mumbai, so it must NOT match overlap for Mumbai -> Delhi;
		// it only appears as convergence because it arrives at Delhi on d0 from Chandigarh.
		want := map[trip.MatchType]map[string]bool{
			trip.MatchExact:       {"t5": true},
			trip.MatchConvergence: {"t1": true},
		}
		if got := grouped(res); !reflect.DeepEqual(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}
	})

	t.Run("origin_only", func(t *testing.T) {
		res, err := store.SearchTrips(ctx, trip.SearchFilter{OriginCityID: "delhi", Date: ptr(d(0)), Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		want := map[trip.MatchType]map[string]bool{
			trip.MatchExact:   {"t2": true, "t4": true},
			trip.MatchOverlap: {"t1": true},
		}
		if got := grouped(res); !reflect.DeepEqual(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}
		for _, m := range res.Matches {
			if m.JoinAt == nil || m.LeaveAt != nil {
				t.Fatalf("origin_only expects join_at only, got join=%+v leave=%+v", m.JoinAt, m.LeaveAt)
			}
		}
	})

	t.Run("destination_only distinguishes waypoint overlap vs final convergence", func(t *testing.T) {
		res, err := store.SearchTrips(ctx, trip.SearchFilter{DestinationCityID: "mumbai", Date: ptr(d(0)), Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		want := map[trip.MatchType]map[string]bool{
			trip.MatchOverlap:     {"t8": true},
			trip.MatchConvergence: {"t3": true, "t4": true},
		}
		if got := grouped(res); !reflect.DeepEqual(got, want) {
			t.Fatalf("got %v, want %v", got, want)
		}
		for _, m := range res.Matches {
			if m.JoinAt != nil || m.LeaveAt == nil {
				t.Fatalf("destination_only expects leave_at only, got join=%+v leave=%+v", m.JoinAt, m.LeaveAt)
			}
		}
	})

	t.Run("any date returns upcoming trips and deduplicates across tiers", func(t *testing.T) {
		res, err := store.SearchTrips(ctx, trip.SearchFilter{
			OriginCityID: "delhi", DestinationCityID: "mumbai", MinDate: today().AddDays(-1), Limit: 20,
		})
		if err != nil {
			t.Fatal(err)
		}
		want := map[trip.MatchType]map[string]bool{
			trip.MatchExact:       {"t2": true, "t4": true},
			trip.MatchOverlap:     {"t1": true},
			trip.MatchConvergence: {"t3": true, "t8": true},
		}
		if got := grouped(res); !reflect.DeepEqual(got, want) {
			t.Fatalf("any date got %v, want %v", got, want)
		}
		// With MinDate = d(1), t3 and t4 (arriving d0) and departure matches on d0 drop out;
		// t1 and t2 both arrive at Mumbai on d0+1 so they appear as convergence!
		resLater, err := store.SearchTrips(ctx, trip.SearchFilter{
			OriginCityID: "delhi", DestinationCityID: "mumbai", MinDate: d(1), Limit: 20,
		})
		if err != nil {
			t.Fatal(err)
		}
		wantLater := map[trip.MatchType]map[string]bool{
			trip.MatchConvergence: {"t1": true, "t2": true},
		}
		if got := grouped(resLater); !reflect.DeepEqual(got, wantLater) {
			t.Fatalf("any date MinDate=d1 got %v, want %v", got, wantLater)
		}
	})

	t.Run("keyset pagination across tiers has no duplicates and preserves total", func(t *testing.T) {
		var after *trip.SearchCursor
		seen := map[string]bool{}
		for range 10 {
			res, err := store.SearchTrips(ctx, trip.SearchFilter{
				OriginCityID: "delhi", DestinationCityID: "mumbai", Date: ptr(d(0)), Limit: 2, After: after,
			})
			if err != nil {
				t.Fatal(err)
			}
			if res.Total != 5 {
				t.Fatalf("expected total_matches=5 on every page, got %d", res.Total)
			}
			if len(res.Matches) == 0 {
				break
			}
			for _, m := range res.Matches {
				if seen[m.ID] {
					t.Fatalf("duplicate trip %s across pages", name[m.ID])
				}
				seen[m.ID] = true
			}
			last := res.Matches[len(res.Matches)-1]
			p := 3
			switch last.MatchType {
			case trip.MatchExact:
				p = 1
			case trip.MatchOverlap:
				p = 2
			}
			after = &trip.SearchCursor{Priority: p, DepartureDate: last.DepartureDate, ID: last.ID}
		}
		if len(seen) != 5 {
			t.Fatalf("expected 5 unique trips across pages, got %d", len(seen))
		}
	})

	t.Run("multi-stop same start and end is overlap, not exact", func(t *testing.T) {
		// Direct: Jammu -> Mumbai (2 stops, ds.position = 1) -> exact
		direct := createRoute(t, ctx, store, host, []stopSpec{
			{"jammu", nil, ptr(d(5))},
			{"mumbai", ptr(d(7)), nil},
		}, 3)
		// Multi-stop: Jammu -> Delhi -> Jaipur -> Mumbai (4 stops, ds.position = 3) -> overlap
		viaStops := createRoute(t, ctx, store, host, []stopSpec{
			{"jammu", nil, ptr(d(5))},
			{"delhi", ptr(d(5)), ptr(d(6))},
			{"jaipur", ptr(d(6)), ptr(d(6))},
			{"mumbai", ptr(d(7)), nil},
		}, 3)

		res, err := store.SearchTrips(ctx, trip.SearchFilter{
			OriginCityID: "jammu", DestinationCityID: "mumbai", Date: ptr(d(5)), Limit: 20,
		})
		if err != nil {
			t.Fatal(err)
		}
		if res.Total != 2 {
			t.Fatalf("got total=%d, want 2", res.Total)
		}
		byID := map[string]trip.MatchType{}
		for _, m := range res.Matches {
			byID[m.ID] = m.MatchType
		}
		if byID[direct.ID] != trip.MatchExact {
			t.Fatalf("direct Jammu->Mumbai: got %q, want exact", byID[direct.ID])
		}
		if byID[viaStops.ID] != trip.MatchOverlap {
			t.Fatalf("multi-stop Jammu->Delhi->Jaipur->Mumbai: got %q, want overlap", byID[viaStops.ID])
		}
	})

	t.Run("no matches returns zero cleanly", func(t *testing.T) {
		res, err := store.SearchTrips(ctx, trip.SearchFilter{OriginCityID: "bengaluru", Date: ptr(d(0)), Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		if res.Total != 0 || len(res.Matches) != 0 {
			t.Fatalf("expected empty result, got total=%d len=%d", res.Total, len(res.Matches))
		}
	})

	t.Run("search calendar reads search_day_counts accurately", func(t *testing.T) {
		calDay := d(12)
		createRoute(t, ctx, store, host, []stopSpec{
			{"delhi", nil, ptr(calDay)},
			{"jaipur", ptr(calDay), ptr(calDay)},
			{"mumbai", ptr(calDay), nil},
		}, 3)

		// All scope: 1 bookable trip, 1 traveler (host), 3 open seats.
		allDays, err := store.SearchCalendar(ctx, trip.CalendarFilter{From: calDay, To: calDay})
		if err != nil {
			t.Fatal(err)
		}
		if len(allDays) != 1 || allDays[0].Trips != 1 || allDays[0].Travelers != 1 || allDays[0].Seats != 3 || allDays[0].PrimaryTier != trip.MatchExact {
			t.Fatalf("all scope unexpected: %+v", allDays)
		}

		// From waypoint (jaipur): tier 2 -> overlap.
		fromDays, err := store.SearchCalendar(ctx, trip.CalendarFilter{OriginCityID: "jaipur", From: calDay, To: calDay})
		if err != nil {
			t.Fatal(err)
		}
		if len(fromDays) != 1 || fromDays[0].PrimaryTier != trip.MatchOverlap || fromDays[0].Tiers.Overlap.Travelers != 1 {
			t.Fatalf("from waypoint unexpected: %+v", fromDays)
		}

		// To destination (mumbai): tier 3 -> convergence.
		toDays, err := store.SearchCalendar(ctx, trip.CalendarFilter{DestinationCityID: "mumbai", From: calDay, To: calDay})
		if err != nil {
			t.Fatal(err)
		}
		if len(toDays) != 1 || toDays[0].PrimaryTier != trip.MatchConvergence || toDays[0].Tiers.Convergence.Travelers != 1 {
			t.Fatalf("to destination unexpected: %+v", toDays)
		}

		// Both (delhi -> mumbai on same day): no double counting in headline counts.
		bothDays, err := store.SearchCalendar(ctx, trip.CalendarFilter{OriginCityID: "delhi", DestinationCityID: "mumbai", From: calDay, To: calDay})
		if err != nil {
			t.Fatal(err)
		}
		if len(bothDays) != 1 || bothDays[0].Trips != 1 || bothDays[0].Travelers != 1 || bothDays[0].PrimaryTier != trip.MatchExact || bothDays[0].Tiers.Convergence.Trips != 1 {
			t.Fatalf("both scope unexpected: %+v", bothDays)
		}
	})
}

type stopSpec struct {
	city   string
	arrive *trip.Date
	depart *trip.Date
}

func ptr(d trip.Date) *trip.Date { return &d }

func createRoute(t *testing.T, ctx context.Context, store *trip.PostgresStore, host string, stops []stopSpec, openSeats int) trip.Trip {
	t.Helper()
	dep := *stops[0].depart
	lastArr := *stops[len(stops)-1].arrive
	in := trip.CreateTripInput{
		OriginCityID:     stops[0].city,
		DepartureDate:    dep,
		DurationDays:     trip.DurationDays(dep, lastArr),
		OpenSeats:        openSeats,
		Currency:         "INR",
		CostPerSeatMinor: 150000,
		Summary:          "search integration test",
	}
	for _, s := range stops[1:] {
		in.Destinations = append(in.Destinations, trip.DestinationInput{
			CityID:        s.city,
			ArrivalDate:   *s.arrive,
			DepartureDate: s.depart,
		})
	}
	got, err := store.CreateTrip(ctx, host, in)
	if err != nil {
		t.Fatalf("create route %+v: %v", stops, err)
	}
	return got
}

func seedFixture(t *testing.T, ctx context.Context, pool *pgxpool.Pool) string {
	t.Helper()
	for i, c := range []string{"chandigarh", "jammu", "delhi", "jaipur", "mumbai", "goa", "bengaluru"} {
		if _, err := pool.Exec(ctx, `INSERT INTO cities (id, geonames_id, name, country_code, latitude, longitude)
			VALUES ($1, $2, initcap($1), 'IN', 20, 75)`, c, i+1); err != nil {
			t.Fatal(err)
		}
	}
	var hostID string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name) VALUES ('host@example.test', 'host') RETURNING id`).Scan(&hostID); err != nil {
		t.Fatal(err)
	}
	return hostID
}

func today() trip.Date {
	n := time.Now().UTC()
	return trip.Date{Time: time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, time.UTC)}
}

func scratchDB(t *testing.T, ctx context.Context) *pgxpool.Pool {
	t.Helper()
	base := os.Getenv("DATABASE_URL")
	if base == "" {
		t.Skip("DATABASE_URL not set")
	}
	admin, err := pgxpool.New(ctx, base)
	if err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("viaco_search_it_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, `CREATE DATABASE `+name); err != nil {
		t.Fatalf("create scratch database: %v", err)
	}
	u, err := url.Parse(base)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	pool, err := pgxpool.New(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		if _, err := admin.Exec(context.Background(), `DROP DATABASE `+name+` WITH (FORCE)`); err != nil {
			t.Logf("drop scratch database %s: %v", name, err)
		}
		admin.Close()
	})
	return pool
}
