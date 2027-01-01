package trip

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/projection"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Store defines persistence operations required by the trip handlers.
type Store interface {
	SearchCities(ctx context.Context, key string, limit int) ([]City, error)
	SearchTrips(ctx context.Context, f SearchFilter) (SearchResult, error)
	SearchCalendar(ctx context.Context, f CalendarFilter) ([]CalendarDay, error)
	CreateTrip(ctx context.Context, hostID string, in CreateTripInput) (Trip, error)
	GetTrip(ctx context.Context, id string) (Trip, error)
	ListTrips(ctx context.Context, f ListFilter) ([]Trip, error)
	ListHostTrips(ctx context.Context, hostID string, limit int) ([]Trip, error)
	CancelTrip(ctx context.Context, id, hostID string) error
	UpdateTrip(ctx context.Context, id, hostID string, in UpdateTripInput, today Date, notify PostNotice) (Updated, error)
}

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

// CreateTrip publishes a trip with its stops and itinerary in one transaction.
// The input must already be normalized and validated.
func (s *PostgresStore) CreateTrip(ctx context.Context, hostID string, in CreateTripInput) (Trip, error) {
	if err := checkCities(ctx, s.pool, in, nil); err != nil {
		return Trip{}, err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Trip{}, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var id string
	err = tx.QueryRow(ctx, `
		INSERT INTO trips (
			host_id, origin_city_id, destination_city_id, departure_date, end_date, open_seats,
			currency, cost_per_seat_minor, summary, cover_image_key, status, published_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'published', now())
		RETURNING id
	`, hostID, in.OriginCityID, in.FinalDestination(), in.DepartureDate.Time, in.EndDate().Time, in.OpenSeats,
		in.Currency, in.CostPerSeatMinor, in.Summary, in.CoverImageKey,
	).Scan(&id)
	if err != nil {
		return Trip{}, fmt.Errorf("insert trip: %w", err)
	}

	if err := writeRoute(ctx, tx, id, in); err != nil {
		return Trip{}, err
	}
	// Search and map tables follow the trip in the same transaction.
	if err := projection.Apply(ctx, tx, id, projection.Add); err != nil {
		return Trip{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Trip{}, fmt.Errorf("commit tx: %w", err)
	}
	return s.GetTrip(ctx, id)
}

// writeRoute inserts a trip's stops, itinerary and search segments. The trip
// must have none.
func writeRoute(ctx context.Context, tx pgx.Tx, id string, in CreateTripInput) error {
	batch := &pgx.Batch{}
	const insertStop = `
		INSERT INTO trip_stops (trip_id, position, city_id, arrival_date, departure_date)
		VALUES ($1, $2, $3, $4, $5)`
	batch.Queue(insertStop, id, 0, in.OriginCityID, nil, in.DepartureDate.Time)
	for i, d := range in.Destinations {
		var leave *time.Time // NULL for the final destination
		if d.DepartureDate != nil {
			leave = &d.DepartureDate.Time
		}
		batch.Queue(insertStop, id, i+1, d.CityID, d.ArrivalDate.Time, leave)
	}
	for i, it := range in.Itinerary {
		batch.Queue(`
			INSERT INTO trip_itinerary_items (trip_id, position, title, description)
			VALUES ($1, $2, $3, $4)
		`, id, i, it.Title, it.Description)
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return fmt.Errorf("insert stops and itinerary: %w", err)
	}
	return projection.InsertSegments(ctx, tx, id)
}

// querier is what reads need: the pool, or a transaction.
type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// checkCities returns an UnknownCityError naming the first origin or
// destination that is not an active city, other than those in allowed.
func checkCities(ctx context.Context, q querier, in CreateTripInput, allowed map[string]bool) error {
	ids := make([]string, 0, len(in.Destinations)+1)
	ids = append(ids, in.OriginCityID)
	for _, d := range in.Destinations {
		ids = append(ids, d.CityID)
	}
	rows, err := q.Query(ctx, `SELECT id FROM cities WHERE id = ANY($1) AND is_active`, ids)
	if err != nil {
		return fmt.Errorf("check cities: %w", err)
	}
	found, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return fmt.Errorf("scan cities: %w", err)
	}
	active := make(map[string]bool, len(found))
	for _, id := range found {
		active[id] = true
	}
	known := func(id string) bool { return active[id] || allowed[id] }
	if !known(in.OriginCityID) {
		return &UnknownCityError{Field: "origin_city_id"}
	}
	for i, d := range in.Destinations {
		if !known(d.CityID) {
			return &UnknownCityError{Field: fmt.Sprintf("destinations[%d].city_id", i)}
		}
	}
	return nil
}

// attachStops loads the stops of every given trip in one query.
func (s *PostgresStore) attachStops(ctx context.Context, trips []Trip) error {
	return attachStops(ctx, s.pool, trips)
}

func attachStops(ctx context.Context, q querier, trips []Trip) error {
	if len(trips) == 0 {
		return nil
	}
	ids := make([]string, len(trips))
	index := make(map[string]int, len(trips))
	for i, t := range trips {
		ids[i] = t.ID
		index[t.ID] = i
		trips[i].Stops = []Stop{}
	}
	rows, err := q.Query(ctx, `
		SELECT s.trip_id, s.position, s.arrival_date, s.departure_date,
		       c.id, c.name, c.region, c.country_code, c.latitude, c.longitude
		FROM trip_stops s
		JOIN cities c ON c.id = s.city_id
		WHERE s.trip_id = ANY($1)
		ORDER BY s.trip_id, s.position
	`, ids)
	if err != nil {
		return fmt.Errorf("list stops: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			tripID  string
			st      Stop
			arrival *time.Time // NULL for the origin
			leave   *time.Time // NULL for the final destination
		)
		if err := rows.Scan(&tripID, &st.Position, &arrival, &leave,
			&st.City.ID, &st.City.Name, &st.City.Region, &st.City.CountryCode, &st.City.Latitude, &st.City.Longitude,
		); err != nil {
			return fmt.Errorf("scan stop: %w", err)
		}
		if arrival != nil {
			st.ArrivalDate = &Date{*arrival}
		}
		if leave != nil {
			st.DepartureDate = &Date{*leave}
		}
		t := &trips[index[tripID]]
		t.Stops = append(t.Stops, st)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("list stops: %w", err)
	}
	return nil
}

// tripColumns selects a trip with its host and both cities; scanned by scanTrip.
const tripColumns = `
	t.id, t.departure_date, t.end_date, t.open_seats, t.seats_filled, t.currency, t.cost_per_seat_minor,
	t.summary, t.cover_image_key, t.status, t.published_at, t.created_at, t.updated_at, t.closes_at,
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
		&t.ID, &t.DepartureDate.Time, &t.EndDate.Time, &t.OpenSeats, &t.SeatsFilled, &t.Currency, &t.CostPerSeatMinor,
		&t.Summary, &t.CoverImageKey, &t.Status, &t.PublishedAt, &t.CreatedAt, &t.UpdatedAt, &t.ClosesAt,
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
	return getTrip(ctx, s.pool, id)
}

func getTrip(ctx context.Context, q querier, id string) (Trip, error) {
	if !isUUID(id) {
		return Trip{}, ErrNotFound
	}
	t, err := scanTrip(q.QueryRow(ctx, `SELECT `+tripColumns+tripJoins+`
		WHERE t.id = $1 AND t.status <> 'draft'`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return Trip{}, ErrNotFound
	}
	if err != nil {
		return Trip{}, fmt.Errorf("get trip: %w", err)
	}
	one := []Trip{t}
	if err := attachStops(ctx, q, one); err != nil {
		return Trip{}, err
	}
	t = one[0]

	rows, err := q.Query(ctx, `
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
	if err := s.attachStops(ctx, trips); err != nil {
		return nil, err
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
	if err := s.attachStops(ctx, trips); err != nil {
		return nil, err
	}
	return trips, nil
}

// ListTravelerTrips returns the trips a user hosts (in any status) or has been
// approved to join, latest departure first.
func (s *PostgresStore) ListTravelerTrips(ctx context.Context, userID string, limit int) ([]Trip, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+tripColumns+tripJoins+`
		WHERE t.id IN (
			SELECT id FROM trips WHERE host_id = $1
			UNION ALL
			SELECT trip_id FROM trip_memberships WHERE user_id = $1 AND status = 'approved'
		)
		ORDER BY t.departure_date DESC, t.id
		LIMIT $2`, userID, limit)
	if err != nil {
		return nil, fmt.Errorf("list traveler trips: %w", err)
	}
	trips, err := collectTrips(rows)
	if err != nil {
		return nil, fmt.Errorf("scan traveler trips: %w", err)
	}
	if err := s.attachStops(ctx, trips); err != nil {
		return nil, err
	}
	return trips, nil
}

// CancelTrip cancels a published trip on behalf of its host. The trip row is
// locked for the transaction, so its counters are removed exactly once even
// when the host cancels twice at the same moment.
func (s *PostgresStore) CancelTrip(ctx context.Context, id, hostID string) error {
	if !isUUID(id) {
		return ErrNotFound
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var host, status string
		var ended bool
		err := tx.QueryRow(ctx, `
			SELECT host_id, status, closes_at <= now() FROM trips
			WHERE id = $1 AND status <> 'draft'
			FOR UPDATE
		`, id).Scan(&host, &status, &ended)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			return ErrNotFound
		case err != nil:
			return fmt.Errorf("lock trip: %w", err)
		case host != hostID:
			return ErrForbidden
		case status != "published" || ended:
			return ErrNotCancellable
		}

		// Remove the trip's counters while it is still published, then cancel it.
		if err := projection.Apply(ctx, tx, id, projection.Remove); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE trips SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1
		`, id); err != nil {
			return fmt.Errorf("cancel trip: %w", err)
		}
		return nil
	})
}
