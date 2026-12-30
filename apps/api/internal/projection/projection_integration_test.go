//go:build integration

package projection_test

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/db"
	"github.com/Assbomber/Viaco/apps/api/internal/mapfeed"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/projection"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Run with: make test-db (needs make infra-up). Each run uses its own scratch
// database, dropped at the end; the app database is never touched.

var cities = []string{"mumbai", "pune", "goa", "kochi", "delhi", "jaipur"}

func TestIntegrationProjections(t *testing.T) {
	ctx := context.Background()
	pool := scratchDB(t, ctx)

	if err := database.Migrate(ctx, pool, db.Migrations); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	seedCitiesAndHosts(t, ctx, pool)

	// A trip written without the projections (by hand, or by an API instance
	// running older code during a deploy) is found and repaired by Reconcile.
	insertTripWithoutProjections(t, ctx, pool)
	drift, err := projection.Reconcile(ctx, pool)
	if err != nil {
		t.Fatal(err)
	}
	if drift["trip_segments"] == 0 || drift["search_day_counts"] == 0 || drift["map_leg_days"] == 0 || drift["map_city_days"] == 0 {
		t.Fatalf("expected drift in every table for an unprojected trip, got %v", drift)
	}
	requireNoDrift(t, ctx, pool, "after repairing an unprojected trip")

	store := trip.NewPostgresStore(pool)
	day := trip.Date{Time: today().AddDate(0, 0, 10)}

	// Mumbai -> Pune -> Goa -> Kochi: 6 stop pairs, minus the full route.
	tr := createTrip(t, ctx, store, hostID(t, ctx, pool, "host-a"), day, "mumbai", "pune", "goa", "kochi")
	var segments int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM trip_segments WHERE trip_id = $1`, tr.ID).Scan(&segments); err != nil {
		t.Fatal(err)
	}
	if segments != 5 {
		t.Fatalf("segments: got %d, want 5", segments)
	}
	requireNoDrift(t, ctx, pool, "after one create")

	t.Run("cancel rules", func(t *testing.T) {
		if err := store.CancelTrip(ctx, tr.ID, hostID(t, ctx, pool, "host-b")); !errors.Is(err, trip.ErrForbidden) {
			t.Fatalf("cancel by another host: got %v, want ErrForbidden", err)
		}
		// Two cancels at once: exactly one wins, and counters drop once.
		errs := make(chan error, 2)
		for range 2 {
			go func() { errs <- store.CancelTrip(ctx, tr.ID, hostID(t, ctx, pool, "host-a")) }()
		}
		e1, e2 := <-errs, <-errs
		if !((e1 == nil && errors.Is(e2, trip.ErrNotCancellable)) || (e2 == nil && errors.Is(e1, trip.ErrNotCancellable))) {
			t.Fatalf("double cancel: got %v and %v", e1, e2)
		}
		requireNoDrift(t, ctx, pool, "after a double cancel")
	})

	t.Run("concurrent writes on one city and day", func(t *testing.T) {
		// Every trip leaves Mumbai on the same day: all writers share the
		// same counter rows, the worst case for lost updates.
		const writers, perWriter = 8, 15
		var wg sync.WaitGroup
		errs := make(chan error, writers)
		for w := range writers {
			wg.Add(1)
			go func() {
				defer wg.Done()
				host := hostID(t, ctx, pool, fmt.Sprintf("host-%c", 'a'+w%4))
				for i := range perWriter {
					route := []string{"mumbai", cities[1+(w+i)%5], cities[1+(w+i+1)%5]}
					got, err := store.CreateTrip(ctx, host, tripInput(day, route...))
					if err != nil {
						errs <- fmt.Errorf("create: %w", err)
						return
					}
					if i%2 == 0 {
						if err := store.CancelTrip(ctx, got.ID, host); err != nil {
							errs <- fmt.Errorf("cancel: %w", err)
							return
						}
					}
				}
			}()
		}
		wg.Wait()
		close(errs)
		for err := range errs {
			t.Fatal(err)
		}
		requireNoDrift(t, ctx, pool, "after concurrent creates and cancels")

		var zero int
		if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM search_day_counts WHERE trips = 0)
			+ (SELECT count(*) FROM map_leg_days WHERE trips = 0)
			+ (SELECT count(*) FROM map_city_days WHERE travelers = 0)`).Scan(&zero); err != nil {
			t.Fatal(err)
		}
		if zero != 0 {
			t.Fatalf("%d counter rows left at 0", zero)
		}
	})

	t.Run("reconcile repairs drift", func(t *testing.T) {
		if _, err := pool.Exec(ctx, `UPDATE search_day_counts SET trips = trips + 7
			WHERE (scope, city_id, day) = ('from', 'mumbai', $1::date)`, day.Time); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `DELETE FROM map_city_days WHERE city_id = 'pune'`); err != nil {
			t.Fatal(err)
		}
		drift, err := projection.Reconcile(ctx, pool)
		if err != nil {
			t.Fatal(err)
		}
		if drift["search_day_counts"] != 1 || drift["map_city_days"] == 0 {
			t.Fatalf("drift not detected: %v", drift)
		}
		requireNoDrift(t, ctx, pool, "after repair")
	})

	t.Run("map snapshot and fallback match the live totals", func(t *testing.T) {
		maps := mapfeed.NewPostgresStore(pool)
		from := today().Time

		wantRoutes, wantHubs := liveMap(t, ctx, pool, from, 30)

		// No snapshot yet: summed from the daily counters.
		gotRoutes, gotHubs, err := maps.Corridors(ctx, from, 30)
		if err != nil {
			t.Fatal(err)
		}
		compareMap(t, "fallback", gotRoutes, gotHubs, wantRoutes, wantHubs)

		if built, err := mapfeed.BuildSnapshots(ctx, pool, from); err != nil || !built {
			t.Fatalf("build snapshots: built=%v err=%v", built, err)
		}
		// Make sure the snapshot, not the fallback, answers next.
		if _, err := pool.Exec(ctx, `TRUNCATE map_leg_days, map_city_days`); err != nil {
			t.Fatal(err)
		}
		gotRoutes, gotHubs, err = maps.Corridors(ctx, from, 30)
		if err != nil {
			t.Fatal(err)
		}
		compareMap(t, "snapshot", gotRoutes, gotHubs, wantRoutes, wantHubs)
		if len(gotRoutes) == 0 {
			t.Fatal("expected routes in the snapshot")
		}

		if _, err := projection.Reconcile(ctx, pool); err != nil {
			t.Fatal(err)
		}
		requireNoDrift(t, ctx, pool, "after rebuilding the truncated counters")
	})

	t.Run("a new trip is on the map at once, even with a fresh snapshot", func(t *testing.T) {
		maps := mapfeed.NewPostgresStore(pool)
		from := today().Time
		if built, err := mapfeed.BuildSnapshots(ctx, pool, from); err != nil || !built {
			t.Fatalf("build snapshots: built=%v err=%v", built, err)
		}

		tr := createTrip(t, ctx, store, hostID(t, ctx, pool, "host-a"), trip.Date{Time: from.AddDate(0, 0, 5)}, "delhi", "jaipur")

		routes, _, err := maps.Corridors(ctx, from, 30)
		if err != nil {
			t.Fatal(err)
		}
		found := false
		for _, r := range routes {
			found = found || (r.OriginCityID == "delhi" && r.DestinationCityID == "jaipur")
		}
		if !found {
			t.Fatal("the new trip's leg is missing from the map: the snapshot was not invalidated")
		}

		legs, err := maps.LegTrips(ctx, "delhi", "jaipur", from, 30)
		if err != nil {
			t.Fatal(err)
		}
		// Other tests share the database and may have trips on this leg too.
		var got *mapfeed.LegTrip
		for i := range legs {
			if legs[i].TripID == tr.ID {
				got = &legs[i]
			}
		}
		if got == nil || got.LegDate != tr.DepartureDate.Format("2006-01-02") || got.OriginName != "Delhi" || got.HostName != "host-a" {
			t.Fatalf("leg trips: got %+v, want the new trip", legs)
		}
		reverse, err := maps.LegTrips(ctx, "jaipur", "delhi", from, 30)
		if err != nil {
			t.Fatal(err)
		}
		for _, l := range reverse {
			if l.TripID == tr.ID {
				t.Fatalf("reverse leg lists the new trip: %+v", l)
			}
		}
	})

	t.Run("multi-stop trips through a city come with their whole route", func(t *testing.T) {
		maps := mapfeed.NewPostgresStore(pool)
		from := today().Time
		day := trip.Date{Time: from.AddDate(0, 0, 7)}
		multi := createTrip(t, ctx, store, hostID(t, ctx, pool, "host-a"), day, "pune", "delhi", "jaipur")
		direct := createTrip(t, ctx, store, hostID(t, ctx, pool, "host-a"), day, "delhi", "goa")

		find := func(city string) *mapfeed.MultiStopTrip {
			t.Helper()
			trips, err := maps.MultiStopTrips(ctx, city, from, 30)
			if err != nil {
				t.Fatal(err)
			}
			var got *mapfeed.MultiStopTrip
			for i := range trips {
				if trips[i].TripID == direct.ID {
					t.Fatalf("%s: a direct trip is listed as multi-stop", city)
				}
				if trips[i].TripID == multi.ID {
					got = &trips[i]
				}
			}
			return got
		}

		// A stop on the way, and the final stop, both count.
		for _, city := range []string{"delhi", "jaipur", "pune"} {
			got := find(city)
			if got == nil {
				t.Fatalf("%s: the multi-stop trip is missing", city)
			}
			var ids []string
			for _, s := range got.Stops {
				ids = append(ids, s.CityID)
			}
			if !reflect.DeepEqual(ids, []string{"pune", "delhi", "jaipur"}) || got.OriginName != "Pune" || got.DestinationName != "Jaipur" {
				t.Fatalf("%s: got stops %v (%s -> %s), want pune -> delhi -> jaipur", city, ids, got.OriginName, got.DestinationName)
			}
		}
		if find("mumbai") != nil {
			t.Fatal("mumbai: listed a trip that doesn't stop there")
		}
		// Outside the window: not listed.
		trips, err := maps.MultiStopTrips(ctx, "delhi", from.AddDate(0, 0, 8), 30)
		if err != nil {
			t.Fatal(err)
		}
		for _, tr := range trips {
			if tr.TripID == multi.ID {
				t.Fatal("a trip departing before the window is listed")
			}
		}
	})
}

// liveMap is the map query before the counter tables: it adds up trips directly.
func liveMap(t *testing.T, ctx context.Context, pool *pgxpool.Pool, from time.Time, days int) ([]mapfeed.Corridor, map[string]int) {
	t.Helper()
	rows, err := pool.Query(ctx, `
		SELECT a.city_id, b.city_id, count(*)::int, sum(1 + t.seats_filled)::int,
		       sum(t.open_seats - t.seats_filled)::int, to_char(min(a.departure_date), 'YYYY-MM-DD')
		FROM trips t
		JOIN trip_stops a ON a.trip_id = t.id
		JOIN trip_stops b ON b.trip_id = t.id AND b.position = a.position + 1
		WHERE t.status = 'published' AND t.departure_date >= $1::date AND t.departure_date < $1::date + $2::int
		GROUP BY a.city_id, b.city_id
		ORDER BY 4 DESC, 1, 2
		LIMIT 500`, from, days)
	if err != nil {
		t.Fatal(err)
	}
	var routes []mapfeed.Corridor
	for rows.Next() {
		var c mapfeed.Corridor
		if err := rows.Scan(&c.OriginCityID, &c.DestinationCityID, &c.Trips, &c.Travelers, &c.SeatsAvailable, &c.NextDeparture); err != nil {
			t.Fatal(err)
		}
		c.ID = c.OriginCityID + "__" + c.DestinationCityID
		routes = append(routes, c)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	hubs := map[string]int{}
	rows, err = pool.Query(ctx, `
		SELECT s.city_id, sum(1 + t.seats_filled)::int
		FROM trips t JOIN trip_stops s ON s.trip_id = t.id
		WHERE t.status = 'published' AND t.departure_date >= $1::date AND t.departure_date < $1::date + $2::int
		GROUP BY s.city_id`, from, days)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			t.Fatal(err)
		}
		hubs[id] = n
	}
	return routes, hubs
}

func compareMap(t *testing.T, label string, routes []mapfeed.Corridor, hubs []mapfeed.Hub, wantRoutes []mapfeed.Corridor, wantHubs map[string]int) {
	t.Helper()
	if len(routes) == 0 && len(wantRoutes) == 0 {
		return
	}
	if !reflect.DeepEqual(routes, wantRoutes) {
		t.Fatalf("%s routes differ from the live query:\n got  %+v\n want %+v", label, routes, wantRoutes)
	}
	for _, h := range hubs {
		if h.Travelers != wantHubs[h.ID] {
			t.Fatalf("%s hub %s: got %d travelers, want %d", label, h.ID, h.Travelers, wantHubs[h.ID])
		}
	}
}

func requireNoDrift(t *testing.T, ctx context.Context, pool *pgxpool.Pool, when string) {
	t.Helper()
	drift, err := projection.Reconcile(ctx, pool)
	if err != nil {
		t.Fatalf("reconcile %s: %v", when, err)
	}
	if drift.Total() != 0 {
		t.Fatalf("drift %s: %v", when, drift)
	}
}

func createTrip(t *testing.T, ctx context.Context, store *trip.PostgresStore, hostID string, day trip.Date, route ...string) trip.Trip {
	t.Helper()
	got, err := store.CreateTrip(ctx, hostID, tripInput(day, route...))
	if err != nil {
		t.Fatalf("create trip: %v", err)
	}
	return got
}

// tripInput builds a valid trip: one day per leg, the final stop with no departure.
func tripInput(day trip.Date, route ...string) trip.CreateTripInput {
	in := trip.CreateTripInput{
		OriginCityID:     route[0],
		DepartureDate:    day,
		DurationDays:     2 * len(route),
		OpenSeats:        3,
		Currency:         "INR",
		CostPerSeatMinor: 150000,
		Summary:          "integration test",
	}
	for i, city := range route[1:] {
		d := trip.DestinationInput{CityID: city, ArrivalDate: trip.Date{Time: day.AddDate(0, 0, 2*i+1)}}
		if i < len(route)-2 {
			leave := trip.Date{Time: day.AddDate(0, 0, 2*i+2)}
			d.DepartureDate = &leave
		}
		in.Destinations = append(in.Destinations, d)
	}
	return in
}

func insertTripWithoutProjections(t *testing.T, ctx context.Context, pool *pgxpool.Pool) {
	t.Helper()
	d := today().AddDate(0, 0, 3)
	_, err := pool.Exec(ctx, `
		WITH tr AS (
			INSERT INTO trips (host_id, origin_city_id, destination_city_id, departure_date, end_date,
			                   open_seats, currency, cost_per_seat_minor, status, published_at)
			VALUES ($1, 'delhi', 'goa', $2::date, $2::date + 4, 4, 'INR', 90000, 'published', now())
			RETURNING id
		)
		INSERT INTO trip_stops (trip_id, position, city_id, arrival_date, departure_date)
		SELECT id, p, c, a, l FROM tr, (VALUES
			(0, 'delhi',  NULL::date,        $2::date),
			(1, 'jaipur', $2::date + 1,      $2::date + 2),
			(2, 'goa',    $2::date + 4,      NULL::date)) v(p, c, a, l)`,
		hostID(t, ctx, pool, "host-a"), d)
	if err != nil {
		t.Fatalf("insert trip without projections: %v", err)
	}
}

func seedCitiesAndHosts(t *testing.T, ctx context.Context, pool *pgxpool.Pool) {
	t.Helper()
	for i, c := range cities {
		if _, err := pool.Exec(ctx, `INSERT INTO cities (id, geonames_id, name, country_code, latitude, longitude)
			VALUES ($1, $2, initcap($1), 'IN', 20, 75)`, c, i+1); err != nil {
			t.Fatal(err)
		}
	}
	for _, h := range []string{"host-a", "host-b", "host-c", "host-d"} {
		if _, err := pool.Exec(ctx, `INSERT INTO users (email, name) VALUES ($1 || '@example.test', $1)`, h); err != nil {
			t.Fatal(err)
		}
	}
}

func hostID(t *testing.T, ctx context.Context, pool *pgxpool.Pool, name string) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(ctx, `SELECT id FROM users WHERE name = $1`, name).Scan(&id); err != nil {
		t.Errorf("host %s: %v", name, err)
	}
	return id
}

func today() trip.Date {
	n := time.Now().UTC()
	return trip.Date{Time: time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, time.UTC)}
}

// scratchDB creates an empty database next to DATABASE_URL's and drops it after the test.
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
	name := fmt.Sprintf("viaco_it_%d", time.Now().UnixNano())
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
