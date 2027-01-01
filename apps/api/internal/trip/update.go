package trip

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/Assbomber/Viaco/apps/api/internal/projection"
	"github.com/jackc/pgx/v5"
)

// PostNotice tells a trip's crew about a change, inside the transaction that
// makes it.
type PostNotice func(ctx context.Context, tx pgx.Tx, tripID, hostID, body string) error

// Updated is the result of an edit.
type Updated struct {
	Trip    Trip
	Changed bool
	// ReplacedCoverKey is the cover no longer used, to be deleted.
	ReplacedCoverKey *string
}

// UpdateTrip edits an open trip on behalf of its host. The input must already
// be normalized; it is validated here, against the locked trip, because what
// may change depends on its seats and dates. Crew members, if any, are told
// through notify.
func (s *PostgresStore) UpdateTrip(ctx context.Context, id, hostID string, in UpdateTripInput, today Date, notify PostNotice) (Updated, error) {
	var result Updated
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		state, err := LockState(ctx, tx, id, LockForUpdate)
		switch {
		case err != nil:
			return err
		case state.HostID != hostID:
			return ErrForbidden
		case !state.Open:
			return ErrNotEditable
		}
		before, err := getTrip(ctx, tx, id)
		if err != nil {
			return err
		}
		if in.KeepCoverImage {
			in.CoverImageKey = before.CoverImageKey
		}
		if fields := in.ValidateEdit(before, today); fields != nil {
			return &InvalidError{Fields: fields}
		}
		// Cities already on the route stay valid even if since deactivated.
		onRoute := map[string]bool{}
		for _, stop := range before.Stops {
			onRoute[stop.City.ID] = true
		}
		if err := checkCities(ctx, tx, in.CreateTripInput, onRoute); err != nil {
			return err
		}

		// Search and map tables: remove the old trip, change it, add the new one.
		if err := projection.Apply(ctx, tx, id, projection.Remove); err != nil {
			return err
		}
		if err := replaceTrip(ctx, tx, id, in.CreateTripInput); err != nil {
			return err
		}
		if err := projection.Apply(ctx, tx, id, projection.Add); err != nil {
			return err
		}

		after, err := getTrip(ctx, tx, id)
		if err != nil {
			return err
		}
		changes := describeChanges(before, after)
		if len(changes) == 0 {
			// Roll nothing back: the rewrite left the trip as it was.
			result = Updated{Trip: after}
			return nil
		}
		result = Updated{Trip: after, Changed: true}
		if !equalKeys(before.CoverImageKey, after.CoverImageKey) {
			result.ReplacedCoverKey = before.CoverImageKey
		}
		if after.SeatsFilled > 0 {
			return notify(ctx, tx, id, hostID, "Trip updated: "+strings.Join(changes, "; ")+".")
		}
		return nil
	})
	return result, err
}

// replaceTrip overwrites a trip's details, route and itinerary.
func replaceTrip(ctx context.Context, tx pgx.Tx, id string, in CreateTripInput) error {
	for _, table := range []string{"trip_segments", "trip_stops", "trip_itinerary_items"} {
		if _, err := tx.Exec(ctx, `DELETE FROM `+table+` WHERE trip_id = $1`, id); err != nil {
			return fmt.Errorf("clear %s: %w", table, err)
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE trips SET
			origin_city_id = $2, destination_city_id = $3, departure_date = $4, end_date = $5, open_seats = $6,
			currency = $7, cost_per_seat_minor = $8, summary = $9, cover_image_key = $10, updated_at = now()
		WHERE id = $1
	`, id, in.OriginCityID, in.FinalDestination(), in.DepartureDate.Time, in.EndDate().Time, in.OpenSeats,
		in.Currency, in.CostPerSeatMinor, in.Summary, in.CoverImageKey); err != nil {
		return fmt.Errorf("update trip: %w", err)
	}
	return writeRoute(ctx, tx, id, in)
}

// ErrNotEditable is returned when editing a trip that has closed.
var ErrNotEditable = errors.New("only published trips that have not ended can be edited")
