package mapfeed

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// maxCorridors bounds the payload; the busiest corridors win.
const maxCorridors = 500

// Store defines persistence operations required by the map feed.
type Store interface {
	// Corridors aggregates published trips departing in [from, from+days).
	Corridors(ctx context.Context, from time.Time, days int) ([]Corridor, []Hub, error)
	// LegTrips lists the published trips travelling fromCity -> toCity as one
	// leg and departing in [from, from+days), in the map's line order.
	LegTrips(ctx context.Context, fromCity, toCity string, from time.Time, days int) ([]LegTrip, error)
	// MultiStopTrips lists the published multi-stop trips (at least one stop
	// between start and end) that stop at city and depart in [from, from+days),
	// each with its whole route.
	MultiStopTrips(ctx context.Context, city string, from time.Time, days int) ([]MultiStopTrip, error)
}

// maxLegTrips bounds GET /v1/map/legs; a line on the map is never denser.
const maxLegTrips = 100

// maxMultiStopTrips bounds GET /v1/map/multi-stop-trips.
const maxMultiStopTrips = 100

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

// SnapshotWindows are the windows the worker precomputes: the map's 30, 60
// and 90-day choices. Other windows are summed from the daily counters.
var SnapshotWindows = []int{30, 60, 90}

// snapshotMaxAge is how old a snapshot may be before requests fall back to
// the daily counters (the worker rebuilds every minute).
const snapshotMaxAge = 5 * time.Minute

// Corridors returns the busiest legs in the window and every city they touch.
//
// A leg is one hop between consecutive stops of a trip, so Mumbai -> Pune ->
// Goa adds to Mumbai->Pune and Pune->Goa, and the map draws the route as it
// is travelled. A trip is in the window when it departs in [from, from+days).
//
// It reads the worker's snapshot when one exists for this window, starts on
// from and is fresh; otherwise it sums the per-day counters (map_leg_days,
// map_city_days), which hold the same totals.
func (s *PostgresStore) Corridors(ctx context.Context, from time.Time, days int) ([]Corridor, []Hub, error) {
	var fresh bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM map_snapshot_meta
			WHERE window_days = $1 AND as_of = $2::date AND built_at > now() - make_interval(secs => $3)
		)`, days, from, snapshotMaxAge.Seconds()).Scan(&fresh)
	if err != nil {
		return nil, nil, fmt.Errorf("check map snapshot: %w", err)
	}

	var corridorsSQL, hubsSQL string
	var args []any
	if fresh {
		corridorsSQL = `
			SELECT from_city_id, to_city_id, trips, travelers, seats_available,
			       to_char(next_departure, 'YYYY-MM-DD')
			FROM map_snapshot_legs
			WHERE window_days = $1
			ORDER BY travelers DESC, from_city_id, to_city_id
			LIMIT $2`
		hubsSQL = `
			SELECT c.id, c.name, c.region, c.country_code, c.latitude, c.longitude, coalesce(sc.travelers, 0)
			FROM cities c
			LEFT JOIN map_snapshot_cities sc ON sc.window_days = $2 AND sc.city_id = c.id
			WHERE c.id = ANY($1)
			ORDER BY c.name`
		args = []any{days}
	} else {
		corridorsSQL = `
			SELECT from_city_id, to_city_id, sum(trips)::int, sum(travelers)::int, sum(seats_available)::int,
			       to_char(min(leg_date), 'YYYY-MM-DD')
			FROM map_leg_days
			WHERE day >= $1::date AND day < $1::date + $2::int
			GROUP BY from_city_id, to_city_id
			ORDER BY sum(travelers) DESC, from_city_id, to_city_id
			LIMIT $3`
		hubsSQL = `
			SELECT c.id, c.name, c.region, c.country_code, c.latitude, c.longitude, coalesce(tr.travelers, 0)
			FROM cities c
			LEFT JOIN (
				SELECT city_id, sum(travelers)::int AS travelers
				FROM map_city_days
				WHERE city_id = ANY($1) AND day >= $2::date AND day < $2::date + $3::int
				GROUP BY city_id
			) tr ON tr.city_id = c.id
			WHERE c.id = ANY($1)
			ORDER BY c.name`
		args = []any{from, days}
	}

	rows, err := s.pool.Query(ctx, corridorsSQL, append(args, maxCorridors)...)
	if err != nil {
		return nil, nil, fmt.Errorf("aggregate corridors: %w", err)
	}
	corridors, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Corridor, error) {
		var c Corridor
		err := r.Scan(&c.OriginCityID, &c.DestinationCityID, &c.Trips, &c.Travelers, &c.SeatsAvailable, &c.NextDeparture)
		c.ID = c.OriginCityID + "__" + c.DestinationCityID
		return c, err
	})
	if err != nil {
		return nil, nil, fmt.Errorf("scan corridors: %w", err)
	}
	if len(corridors) == 0 {
		return []Corridor{}, []Hub{}, nil
	}

	seen := make(map[string]bool)
	ids := make([]string, 0, len(corridors))
	for _, c := range corridors {
		for _, id := range []string{c.OriginCityID, c.DestinationCityID} {
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}

	// Each trip in the window counts once per city it starts in, stops at or
	// ends in.
	rows, err = s.pool.Query(ctx, hubsSQL, append([]any{ids}, args...)...)
	if err != nil {
		return nil, nil, fmt.Errorf("list hubs: %w", err)
	}
	hubs, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Hub, error) {
		var h Hub
		err := r.Scan(&h.ID, &h.Name, &h.Region, &h.CountryCode, &h.Latitude, &h.Longitude, &h.Travelers)
		return h, err
	})
	if err != nil {
		return nil, nil, fmt.Errorf("scan hubs: %w", err)
	}
	return corridors, hubs, nil
}

// LegTrips returns the trips behind one corridor, in the order the map draws
// its lines: by the date they leave the leg's first city, then by trip id. A
// trip counts when it departs in the window, the same rule as Corridors.
func (s *PostgresStore) LegTrips(ctx context.Context, fromCity, toCity string, from time.Time, days int) ([]LegTrip, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT t.id, to_char(a.departure_date, 'YYYY-MM-DD'), o.name, d.name, u.name,
		       t.open_seats - t.seats_filled, t.currency, t.cost_per_seat_minor
		FROM trip_stops a
		JOIN trip_stops b ON b.trip_id = a.trip_id AND b.position = a.position + 1
		JOIN trips t ON t.id = a.trip_id
		JOIN cities o ON o.id = t.origin_city_id
		JOIN cities d ON d.id = t.destination_city_id
		JOIN users u ON u.id = t.host_id
		WHERE a.city_id = $1 AND b.city_id = $2
		  AND a.departure_date >= $3::date -- a leg starts on or after its trip's departure (idx_trip_stops_city_departure)
		  AND t.status = 'published'
		  AND t.departure_date >= $3::date AND t.departure_date < $3::date + $4::int
		ORDER BY a.departure_date, t.id
		LIMIT $5`, fromCity, toCity, from, days, maxLegTrips)
	if err != nil {
		return nil, fmt.Errorf("list leg trips: %w", err)
	}
	trips, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (LegTrip, error) {
		var lt LegTrip
		err := r.Scan(&lt.TripID, &lt.LegDate, &lt.OriginName, &lt.DestinationName, &lt.HostName,
			&lt.SeatsAvailable, &lt.Currency, &lt.CostPerSeatMinor)
		return lt, err
	})
	if err != nil {
		return nil, fmt.Errorf("scan leg trips: %w", err)
	}
	return trips, nil
}

// MultiStopTrips returns the multi-stop trips that stop at city, soonest
// departure first, each with its stops in route order. A trip counts when it
// departs in the window, the same rule as Corridors.
func (s *PostgresStore) MultiStopTrips(ctx context.Context, city string, from time.Time, days int) ([]MultiStopTrip, error) {
	rows, err := s.pool.Query(ctx, `
		WITH picked AS (
			SELECT t.id, t.departure_date
			FROM trips t
			WHERE t.status = 'published'
			  AND t.departure_date >= $2::date AND t.departure_date < $2::date + $3::int
			  -- stops at the city: leaves it or arrives there (idx_trip_stops_city_*)
			  AND EXISTS (
				SELECT 1 FROM trip_stops s
				WHERE s.trip_id = t.id AND s.city_id = $1
				  AND (s.departure_date >= $2::date OR s.arrival_date >= $2::date))
			  -- multi-stop: a third stop exists (positions start at 0)
			  AND EXISTS (SELECT 1 FROM trip_stops x WHERE x.trip_id = t.id AND x.position = 2)
			ORDER BY t.departure_date, t.id
			LIMIT $4
		)
		SELECT t.id, to_char(t.departure_date, 'YYYY-MM-DD'), o.name, d.name, u.name,
		       t.open_seats - t.seats_filled, t.currency, t.cost_per_seat_minor,
		       c.id, c.name, c.latitude, c.longitude
		FROM picked p
		JOIN trips t ON t.id = p.id
		JOIN cities o ON o.id = t.origin_city_id
		JOIN cities d ON d.id = t.destination_city_id
		JOIN users u ON u.id = t.host_id
		JOIN trip_stops st ON st.trip_id = t.id
		JOIN cities c ON c.id = st.city_id
		ORDER BY p.departure_date, t.id, st.position`, city, from, days, maxMultiStopTrips)
	if err != nil {
		return nil, fmt.Errorf("list multi-stop trips: %w", err)
	}
	defer rows.Close()

	trips := []MultiStopTrip{}
	for rows.Next() {
		var t MultiStopTrip
		var stop RouteStop
		if err := rows.Scan(&t.TripID, &t.DepartureDate, &t.OriginName, &t.DestinationName, &t.HostName,
			&t.SeatsAvailable, &t.Currency, &t.CostPerSeatMinor,
			&stop.CityID, &stop.Name, &stop.Latitude, &stop.Longitude); err != nil {
			return nil, fmt.Errorf("scan multi-stop trips: %w", err)
		}
		// Rows come grouped by trip: start a new trip when the id changes.
		if n := len(trips); n == 0 || trips[n-1].TripID != t.TripID {
			trips = append(trips, t)
		}
		last := &trips[len(trips)-1]
		last.Stops = append(last.Stops, stop)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read multi-stop trips: %w", err)
	}
	return trips, nil
}

// BuildSnapshots rebuilds the map snapshot of every window in SnapshotWindows
// for windows starting on today, in one transaction: readers see the old
// snapshot or the new one, never a mix. When another worker is already
// building, it returns false without doing anything.
func BuildSnapshots(ctx context.Context, pool *pgxpool.Pool, today time.Time) (built bool, err error) {
	err = pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(hashtext('viaco:map_snapshots'))`).Scan(&built); err != nil || !built {
			return err
		}
		// Trip writes mark the snapshots stale (projection.Apply). Holding this
		// lock makes a write that lands during the build wait and mark the new
		// snapshot stale after it commits, instead of being missed by it. Map
		// reads (ACCESS SHARE) are not blocked.
		if _, err := tx.Exec(ctx, `LOCK TABLE map_snapshot_meta IN EXCLUSIVE MODE`); err != nil {
			return fmt.Errorf("lock map snapshots: %w", err)
		}
		for _, w := range SnapshotWindows {
			batch := &pgx.Batch{}
			batch.Queue(`DELETE FROM map_snapshot_legs WHERE window_days = $1::int`, w)
			batch.Queue(`DELETE FROM map_snapshot_cities WHERE window_days = $1::int`, w)
			batch.Queue(`
				INSERT INTO map_snapshot_legs
				SELECT $1::int, from_city_id, to_city_id, sum(trips), sum(travelers), sum(seats_available), min(leg_date)
				FROM map_leg_days
				WHERE day >= $2::date AND day < $2::date + $1::int
				GROUP BY from_city_id, to_city_id
				ORDER BY sum(travelers) DESC, from_city_id, to_city_id
				LIMIT $3`, w, today, maxCorridors)
			batch.Queue(`
				INSERT INTO map_snapshot_cities
				SELECT $1::int, d.city_id, sum(d.travelers)
				FROM map_city_days d
				WHERE d.day >= $2::date AND d.day < $2::date + $1::int
				  AND d.city_id IN (SELECT from_city_id FROM map_snapshot_legs WHERE window_days = $1::int
				                    UNION SELECT to_city_id FROM map_snapshot_legs WHERE window_days = $1::int)
				GROUP BY d.city_id`, w, today)
			batch.Queue(`
				INSERT INTO map_snapshot_meta (window_days, as_of, built_at) VALUES ($1::int, $2::date, now())
				ON CONFLICT (window_days) DO UPDATE SET as_of = excluded.as_of, built_at = excluded.built_at`, w, today)
			if err := tx.SendBatch(ctx, batch).Close(); err != nil {
				return fmt.Errorf("build map snapshot (%d days): %w", w, err)
			}
		}
		return nil
	})
	return built && err == nil, err
}
