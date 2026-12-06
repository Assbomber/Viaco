package trip

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Store defines persistence operations required by the trip handlers.
type Store interface {
	ListCities(ctx context.Context) ([]City, error)
	CreateTrip(ctx context.Context, hostID string, in CreateTripInput) (Trip, error)
	GetTrip(ctx context.Context, id string) (Trip, error)
	ListTrips(ctx context.Context, f ListFilter) ([]Trip, error)
	ListHostTrips(ctx context.Context, hostID string, limit int) ([]Trip, error)
	CancelTrip(ctx context.Context, id, hostID string) error
}

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

// ListCities returns every active city, alphabetically.
func (s *PostgresStore) ListCities(ctx context.Context) ([]City, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, name, region, country_code, latitude, longitude
		FROM cities
		WHERE is_active
		ORDER BY name
	`)
	if err != nil {
		return nil, fmt.Errorf("list cities: %w", err)
	}
	cities, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (City, error) {
		var c City
		err := r.Scan(&c.ID, &c.Name, &c.Region, &c.CountryCode, &c.Latitude, &c.Longitude)
		return c, err
	})
	if err != nil {
		return nil, fmt.Errorf("scan cities: %w", err)
	}
	return cities, nil
}

// CreateTrip publishes a trip and its itinerary in one transaction.
// The input must already be normalized and validated.
func (s *PostgresStore) CreateTrip(ctx context.Context, hostID string, in CreateTripInput) (Trip, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Trip{}, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var id string
	err = tx.QueryRow(ctx, `
		INSERT INTO trips (
			host_id, origin_city_id, destination_city_id, departure_date, open_seats,
			currency, cost_per_seat_minor, summary, cover_image_url, status, published_at
		)
		SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, 'published', now()
		WHERE EXISTS (SELECT 1 FROM cities WHERE id = $2 AND is_active)
		  AND EXISTS (SELECT 1 FROM cities WHERE id = $3 AND is_active)
		RETURNING id
	`, hostID, in.OriginCityID, in.DestinationCityID, in.DepartureDate.Time, in.OpenSeats,
		in.Currency, in.CostPerSeatMinor, in.Summary, in.CoverImageURL,
	).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Trip{}, s.unknownCity(ctx, in)
	}
	if err != nil {
		return Trip{}, fmt.Errorf("insert trip: %w", err)
	}

	if len(in.Itinerary) > 0 {
		batch := &pgx.Batch{}
		for i, it := range in.Itinerary {
			batch.Queue(`
				INSERT INTO trip_itinerary_items (trip_id, position, title, description)
				VALUES ($1, $2, $3, $4)
			`, id, i, it.Title, it.Description)
		}
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return Trip{}, fmt.Errorf("insert itinerary: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return Trip{}, fmt.Errorf("commit tx: %w", err)
	}
	return s.GetTrip(ctx, id)
}

// unknownCity reports which of the input's cities is missing or inactive.
func (s *PostgresStore) unknownCity(ctx context.Context, in CreateTripInput) error {
	var originOK bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM cities WHERE id = $1 AND is_active)`,
		in.OriginCityID).Scan(&originOK)
	if err != nil {
		return fmt.Errorf("check origin city: %w", err)
	}
	if !originOK {
		return &UnknownCityError{Field: "origin_city_id"}
	}
	return &UnknownCityError{Field: "destination_city_id"}
}

// tripColumns selects a trip with its host and both cities; scanned by scanTrip.
const tripColumns = `
	t.id, t.departure_date, t.open_seats, t.seats_filled, t.currency, t.cost_per_seat_minor,
	t.summary, t.cover_image_url, t.status, t.published_at, t.created_at, t.updated_at,
	u.id, u.name, u.avatar_url,
	o.id, o.name, o.region, o.country_code, o.latitude, o.longitude,
	d.id, d.name, d.region, d.country_code, d.latitude, d.longitude`

const tripJoins = `
	FROM trips t
	JOIN users  u ON u.id = t.host_id
	JOIN cities o ON o.id = t.origin_city_id
	JOIN cities d ON d.id = t.destination_city_id`

func scanTrip(row pgx.Row) (Trip, error) {
	var t Trip
	err := row.Scan(
		&t.ID, &t.DepartureDate.Time, &t.OpenSeats, &t.SeatsFilled, &t.Currency, &t.CostPerSeatMinor,
		&t.Summary, &t.CoverImageURL, &t.Status, &t.PublishedAt, &t.CreatedAt, &t.UpdatedAt,
		&t.Host.ID, &t.Host.Name, &t.Host.AvatarURL,
		&t.Origin.ID, &t.Origin.Name, &t.Origin.Region, &t.Origin.CountryCode, &t.Origin.Latitude, &t.Origin.Longitude,
		&t.Destination.ID, &t.Destination.Name, &t.Destination.Region, &t.Destination.CountryCode,
		&t.Destination.Latitude, &t.Destination.Longitude,
	)
	if err != nil {
		return Trip{}, err
	}
	t.fillDerived()
	return t, nil
}

func collectTrips(rows pgx.Rows) ([]Trip, error) {
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Trip, error) { return scanTrip(r) })
}

// GetTrip returns a non-draft trip with its itinerary.
func (s *PostgresStore) GetTrip(ctx context.Context, id string) (Trip, error) {
	if !isUUID(id) {
		return Trip{}, ErrNotFound
	}
	t, err := scanTrip(s.pool.QueryRow(ctx, `SELECT `+tripColumns+tripJoins+`
		WHERE t.id = $1 AND t.status <> 'draft'`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return Trip{}, ErrNotFound
	}
	if err != nil {
		return Trip{}, fmt.Errorf("get trip: %w", err)
	}

	rows, err := s.pool.Query(ctx, `
		SELECT position, title, description
		FROM trip_itinerary_items
		WHERE trip_id = $1
		ORDER BY position
	`, id)
	if err != nil {
		return Trip{}, fmt.Errorf("list itinerary: %w", err)
	}
	t.Itinerary, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (ItineraryItem, error) {
		var it ItineraryItem
		err := r.Scan(&it.Position, &it.Title, &it.Description)
		return it, err
	})
	if err != nil {
		return Trip{}, fmt.Errorf("scan itinerary: %w", err)
	}
	return t, nil
}

// ListTrips returns published trips ordered by departure date, using keyset
// pagination on (departure_date, id).
func (s *PostgresStore) ListTrips(ctx context.Context, f ListFilter) ([]Trip, error) {
	var (
		where = []string{"t.status = 'published'"}
		args  []any
	)
	arg := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}

	where = append(where, "t.departure_date >= "+arg(f.DepartureFrom.Time))
	if f.DepartureTo != nil {
		where = append(where, "t.departure_date <= "+arg(f.DepartureTo.Time))
	}
	if f.OriginCityID != "" {
		where = append(where, "t.origin_city_id = "+arg(f.OriginCityID))
	}
	if f.DestinationCityID != "" {
		where = append(where, "t.destination_city_id = "+arg(f.DestinationCityID))
	}
	if f.After != nil {
		where = append(where, fmt.Sprintf("(t.departure_date, t.id) > (%s, %s)",
			arg(f.After.DepartureDate.Time), arg(f.After.ID)))
	}

	query := `SELECT ` + tripColumns + tripJoins + `
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY t.departure_date, t.id
		LIMIT ` + arg(f.Limit)

	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list trips: %w", err)
	}
	trips, err := collectTrips(rows)
	if err != nil {
		return nil, fmt.Errorf("scan trips: %w", err)
	}
	return trips, nil
}

// ListHostTrips returns a host's trips in any status, newest first.
func (s *PostgresStore) ListHostTrips(ctx context.Context, hostID string, limit int) ([]Trip, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+tripColumns+tripJoins+`
		WHERE t.host_id = $1
		ORDER BY t.created_at DESC
		LIMIT $2`, hostID, limit)
	if err != nil {
		return nil, fmt.Errorf("list host trips: %w", err)
	}
	trips, err := collectTrips(rows)
	if err != nil {
		return nil, fmt.Errorf("scan host trips: %w", err)
	}
	return trips, nil
}

// CancelTrip cancels a published trip on behalf of its host.
func (s *PostgresStore) CancelTrip(ctx context.Context, id, hostID string) error {
	if !isUUID(id) {
		return ErrNotFound
	}
	tag, err := s.pool.Exec(ctx, `
		UPDATE trips SET status = 'cancelled', updated_at = now()
		WHERE id = $1 AND host_id = $2 AND status = 'published'
	`, id, hostID)
	if err != nil {
		return fmt.Errorf("cancel trip: %w", err)
	}
	if tag.RowsAffected() == 1 {
		return nil
	}

	// Nothing updated: work out why.
	var host string
	err = s.pool.QueryRow(ctx, `SELECT host_id FROM trips WHERE id = $1 AND status <> 'draft'`, id).Scan(&host)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return ErrNotFound
	case err != nil:
		return fmt.Errorf("lookup trip: %w", err)
	case host != hostID:
		return ErrForbidden
	default:
		return ErrNotCancellable
	}
}

// UpsertCities creates or updates reference cities by id. Used to load city
// data (the dev seeder today, an admin API later); the input must be validated.
func (s *PostgresStore) UpsertCities(ctx context.Context, cities []City) error {
	batch := &pgx.Batch{}
	for _, c := range cities {
		batch.Queue(`
			INSERT INTO cities (id, name, region, country_code, latitude, longitude)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (id) DO UPDATE SET
				name = EXCLUDED.name, region = EXCLUDED.region, country_code = EXCLUDED.country_code,
				latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, is_active = true
		`, c.ID, c.Name, c.Region, c.CountryCode, c.Latitude, c.Longitude)
	}
	if err := s.pool.SendBatch(ctx, batch).Close(); err != nil {
		return fmt.Errorf("upsert cities: %w", err)
	}
	return nil
}
