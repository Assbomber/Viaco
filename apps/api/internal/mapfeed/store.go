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
}

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

// Corridors returns the busiest corridors in the window and every city they touch.
func (s *PostgresStore) Corridors(ctx context.Context, from time.Time, days int) ([]Corridor, []Hub, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT origin_city_id, destination_city_id,
		       count(*)::int                         AS trips,
		       sum(1 + seats_filled)::int            AS travelers,
		       sum(open_seats - seats_filled)::int   AS seats_available,
		       to_char(min(departure_date), 'YYYY-MM-DD') AS next_departure
		FROM trips
		WHERE status = 'published'
		  AND departure_date >= $1::date
		  AND departure_date <  $1::date + $2::int
		GROUP BY origin_city_id, destination_city_id
		ORDER BY travelers DESC, origin_city_id, destination_city_id
		LIMIT $3
	`, from, days, maxCorridors)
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

	traffic := make(map[string]int)
	for _, c := range corridors {
		traffic[c.OriginCityID] += c.Travelers
		traffic[c.DestinationCityID] += c.Travelers
	}
	ids := make([]string, 0, len(traffic))
	for id := range traffic {
		ids = append(ids, id)
	}

	rows, err = s.pool.Query(ctx, `
		SELECT id, name, region, country_code, latitude, longitude
		FROM cities
		WHERE id = ANY($1)
		ORDER BY name
	`, ids)
	if err != nil {
		return nil, nil, fmt.Errorf("list hubs: %w", err)
	}
	hubs, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Hub, error) {
		var h Hub
		err := r.Scan(&h.ID, &h.Name, &h.Region, &h.CountryCode, &h.Latitude, &h.Longitude)
		h.Travelers = traffic[h.ID]
		return h, err
	})
	if err != nil {
		return nil, nil, fmt.Errorf("scan hubs: %w", err)
	}
	return corridors, hubs, nil
}
