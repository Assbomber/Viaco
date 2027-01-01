package user

import (
	"context"
	"errors"
	"fmt"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Store defines persistence operations required by the profile handlers.
type Store interface {
	GetAccount(ctx context.Context, userID string) (Account, error)
	SaveDetails(ctx context.Context, userID string, d Details) error
	Wishlist(ctx context.Context, userID string) ([]WishlistCity, error)
	SetWishlist(ctx context.Context, userID string, cityIDs []string) error
	HiddenTrips(ctx context.Context, userID string) (map[string]bool, error)
	SetTripHidden(ctx context.Context, userID, tripID string, hidden bool) error
	Postcards(ctx context.Context, userID string) ([]Postcard, error)
	AddPostcard(ctx context.Context, userID, cityID, key, caption string) error
	PostcardKey(ctx context.Context, userID, id string) (string, error)
	DeletePostcard(ctx context.Context, userID, id string) error
	ReportPostcard(ctx context.Context, reporterID, id string) error
}

// PostgresStore implements Store backed by PostgreSQL.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore creates a PostgresStore using the provided connection pool.
func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

// GetAccount returns a user with their profile details.
func (s *PostgresStore) GetAccount(ctx context.Context, userID string) (Account, error) {
	if uuid.Validate(userID) != nil {
		return Account{}, ErrNotFound
	}
	var (
		a                          Account
		cityID, name, region, code *string
		lat, lon                   *float64
	)
	err := s.pool.QueryRow(ctx, `
		SELECT u.id, u.name, u.avatar_url, u.email, u.email_verified, u.created_at,
		       coalesce(p.bio, ''), coalesce(p.languages, '{}'), coalesce(p.travel_styles, '{}'), coalesce(p.pace, ''),
		       c.id, c.name, c.region, c.country_code, c.latitude, c.longitude
		FROM users u
		LEFT JOIN user_profiles p ON p.user_id = u.id
		LEFT JOIN cities c ON c.id = p.home_city_id
		WHERE u.id = $1
	`, userID).Scan(&a.ID, &a.Name, &a.AvatarURL, &a.Email, &a.EmailVerified, &a.MemberSince,
		&a.Bio, &a.Languages, &a.TravelStyles, &a.Pace,
		&cityID, &name, &region, &code, &lat, &lon)
	if errors.Is(err, pgx.ErrNoRows) {
		return Account{}, ErrNotFound
	}
	if err != nil {
		return Account{}, fmt.Errorf("get account: %w", err)
	}
	if cityID != nil {
		a.HomeCity = &trip.City{ID: *cityID, Name: *name, Region: *region, CountryCode: *code, Latitude: *lat, Longitude: *lon}
	}
	return a, nil
}

// SaveDetails replaces the editable profile. d must be normalized and valid.
func (s *PostgresStore) SaveDetails(ctx context.Context, userID string, d Details) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO user_profiles (user_id, bio, home_city_id, languages, travel_styles, pace)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (user_id) DO UPDATE SET
			bio = EXCLUDED.bio, home_city_id = EXCLUDED.home_city_id, languages = EXCLUDED.languages,
			travel_styles = EXCLUDED.travel_styles, pace = EXCLUDED.pace, updated_at = now()
	`, userID, d.Bio, d.HomeCityID, d.Languages, d.TravelStyles, d.Pace)
	return cityError("save profile", err)
}

// Wishlist returns the user's dream destinations in the order they chose.
func (s *PostgresStore) Wishlist(ctx context.Context, userID string) ([]WishlistCity, error) {
	// yesterday (UTC) covers hosts and travelers in time zones behind UTC.
	rows, err := s.pool.Query(ctx, `
		SELECT c.id, c.name, c.region, c.country_code, c.latitude, c.longitude,
		       (SELECT count(*) FROM trip_stops st JOIN trips t ON t.id = st.trip_id
		        WHERE st.city_id = c.id AND st.position > 0 AND t.status = 'published'
		          AND t.host_id <> w.user_id AND t.seats_filled < t.open_seats
		          AND t.departure_date >= (now() AT TIME ZONE 'utc')::date - 1)
		FROM user_wishlist_cities w
		JOIN cities c ON c.id = w.city_id
		WHERE w.user_id = $1
		ORDER BY w.position
	`, userID)
	if err != nil {
		return nil, fmt.Errorf("list wishlist: %w", err)
	}
	list, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (WishlistCity, error) {
		var w WishlistCity
		c := &w.City
		err := r.Scan(&c.ID, &c.Name, &c.Region, &c.CountryCode, &c.Latitude, &c.Longitude, &w.UpcomingTrips)
		return w, err
	})
	if err != nil {
		return nil, fmt.Errorf("scan wishlist: %w", err)
	}
	return list, nil
}

// SetWishlist replaces the user's dream destinations. cityIDs must be distinct.
func (s *PostgresStore) SetWishlist(ctx context.Context, userID string, cityIDs []string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Serializes concurrent saves by one user.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, userID); err != nil {
			return fmt.Errorf("lock user: %w", err)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM user_wishlist_cities WHERE user_id = $1`, userID); err != nil {
			return fmt.Errorf("clear wishlist: %w", err)
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO user_wishlist_cities (user_id, city_id, position)
			SELECT $1, city_id, position FROM unnest($2::text[]) WITH ORDINALITY AS w(city_id, position)
		`, userID, cityIDs)
		return cityError("save wishlist", err)
	})
}

// HiddenTrips returns the ids of the trips the user keeps off their public profile.
func (s *PostgresStore) HiddenTrips(ctx context.Context, userID string) (map[string]bool, error) {
	rows, err := s.pool.Query(ctx, `SELECT trip_id::text FROM user_hidden_trips WHERE user_id = $1`, userID)
	if err != nil {
		return nil, fmt.Errorf("list hidden trips: %w", err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, fmt.Errorf("scan hidden trips: %w", err)
	}
	hidden := make(map[string]bool, len(ids))
	for _, id := range ids {
		hidden[id] = true
	}
	return hidden, nil
}

// SetTripHidden hides or shows a trip the user hosts or joined on their public profile.
func (s *PostgresStore) SetTripHidden(ctx context.Context, userID, tripID string, hidden bool) error {
	if uuid.Validate(tripID) != nil {
		return ErrNotFound
	}
	var own bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (
			SELECT 1 FROM trips WHERE id = $1 AND host_id = $2
			UNION ALL
			SELECT 1 FROM trip_memberships WHERE trip_id = $1 AND user_id = $2 AND status = 'approved')`,
		tripID, userID).Scan(&own); err != nil {
		return fmt.Errorf("check trip owner: %w", err)
	}
	if !own {
		return ErrNotFound
	}
	query := `DELETE FROM user_hidden_trips WHERE user_id = $1 AND trip_id = $2`
	if hidden {
		query = `INSERT INTO user_hidden_trips (user_id, trip_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`
	}
	if _, err := s.pool.Exec(ctx, query, userID, tripID); err != nil {
		return fmt.Errorf("set trip visibility: %w", err)
	}
	return nil
}

// cityError turns a foreign key violation on a city into ErrUnknownCity.
func cityError(op string, err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" {
		return ErrUnknownCity
	}
	if err != nil {
		return fmt.Errorf("%s: %w", op, err)
	}
	return nil
}
