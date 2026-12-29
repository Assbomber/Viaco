// Package projection keeps the tables derived from trips exact.
//
// trip_segments, search_day_counts, map_leg_days and map_city_days are a pure
// function of trips and trip_stops (migration 000002). Every trip write calls
// Apply in its own transaction: Remove with the trip as it was, then the
// change, then Add with the trip as it is now. Reconcile recomputes everything
// from trips and repairs any difference; the worker runs it at start-up and
// nightly.
package projection

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Sign says whether Apply adds a trip's contribution or removes it.
type Sign int

const (
	Add    Sign = 1
	Remove Sign = -1
)

// counter is one counter table and the rows one trip contributes to it.
type counter struct {
	table  string
	key    []string
	values []string
	// contribution selects the trip's rows (key columns, then value columns)
	// for trip $1 in its current state, in key order. Its filters decide which
	// trips count: published for the map, bookable for the calendar.
	contribution string
}

var counters = []counter{
	{
		table:  "search_day_counts",
		key:    []string{"scope", "city_id", "day", "tier", "currency"},
		values: []string{"trips", "travelers", "seats", "seat_price_sum_minor"},
		contribution: `
			SELECT x.scope, x.city_id, x.day, x.tier, t.currency,
			       1, 1 + t.seats_filled, t.open_seats - t.seats_filled,
			       t.cost_per_seat_minor * (t.open_seats - t.seats_filled)
			FROM trips t
			CROSS JOIN LATERAL (
			    SELECT 'all' AS scope, '' AS city_id, t.departure_date AS day, 0::smallint AS tier
			    UNION ALL
			    SELECT 'from', s.city_id, s.departure_date, CASE WHEN s.position = 0 THEN 1 ELSE 2 END::smallint
			    FROM trip_stops s WHERE s.trip_id = t.id AND s.departure_date IS NOT NULL
			    UNION ALL
			    SELECT 'to', s.city_id, s.arrival_date, 3::smallint
			    FROM trip_stops s WHERE s.trip_id = t.id AND s.arrival_date IS NOT NULL
			) x
			WHERE t.id = $1 AND t.status = 'published' AND t.open_seats > t.seats_filled
			ORDER BY 1, 2, 3, 4, 5`,
	},
	{
		table:  "map_leg_days",
		key:    []string{"day", "from_city_id", "to_city_id", "leg_date"},
		values: []string{"trips", "travelers", "seats_available"},
		contribution: `
			SELECT t.departure_date, a.city_id, b.city_id, a.departure_date,
			       1, 1 + t.seats_filled, t.open_seats - t.seats_filled
			FROM trips t
			JOIN trip_stops a ON a.trip_id = t.id
			JOIN trip_stops b ON b.trip_id = t.id AND b.position = a.position + 1
			WHERE t.id = $1 AND t.status = 'published'
			ORDER BY 1, 2, 3, 4`,
	},
	{
		table:  "map_city_days",
		key:    []string{"day", "city_id"},
		values: []string{"travelers"},
		contribution: `
			SELECT t.departure_date, s.city_id, 1 + t.seats_filled
			FROM trips t
			JOIN trip_stops s ON s.trip_id = t.id
			WHERE t.id = $1 AND t.status = 'published'
			ORDER BY 1, 2`,
	},
}

// Apply adds (Add) or removes (Remove) one trip's contribution to the counter
// tables, as the trip and its stops are now in tx. When the trip already
// exists, the caller must hold its row lock (SELECT ... FOR UPDATE), so the
// same trip is never applied twice at once. It also marks the worker's map
// snapshots stale, so the map shows the change on its next read.
//
// Both directions are safe under concurrent writers on the same rows, and
// touch rows in key order, table by table, so writers cannot deadlock:
//
//   - Add upserts (INSERT ... ON CONFLICT DO UPDATE): a conflicting row is
//     locked and added to at its latest value.
//   - Remove reads the trip's rows, then decrements each by primary key, which
//     also works on the latest value, and deletes the rows it brought to 0.
//     It never inserts, so the >= 0 CHECKs hold: a decrement that would go
//     negative means the counters had drifted, and the write fails loudly.
func Apply(ctx context.Context, tx pgx.Tx, tripID string, sign Sign) error {
	switch sign {
	case Add:
		batch := &pgx.Batch{}
		for _, c := range counters {
			batch.Queue(c.upsert(), tripID)
		}
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return fmt.Errorf("add trip to counters: %w", err)
		}
	case Remove:
		for _, c := range counters {
			if err := c.remove(ctx, tx, tripID); err != nil {
				return fmt.Errorf("remove trip from %s: %w", c.table, err)
			}
		}
	default:
		return fmt.Errorf("projection: invalid sign %d", sign)
	}
	return invalidateMapSnapshots(ctx, tx)
}

// invalidateMapSnapshots marks the worker's map snapshots stale, so map reads
// fall back to the counters just written (and see this trip at once) until
// the worker's next rebuild. Only rows still marked fresh are touched, so a
// burst of writes doesn't keep rewriting the same rows.
func invalidateMapSnapshots(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, `UPDATE map_snapshot_meta SET built_at = '-infinity' WHERE built_at <> '-infinity'`); err != nil {
		return fmt.Errorf("invalidate map snapshots: %w", err)
	}
	return nil
}

func (c counter) upsert() string {
	set := make([]string, len(c.values))
	for i, v := range c.values {
		set[i] = fmt.Sprintf("%s = cur.%s + excluded.%s", v, v, v)
	}
	return `INSERT INTO ` + c.table + ` AS cur ` + c.contribution + `
		ON CONFLICT (` + strings.Join(c.key, ", ") + `) DO UPDATE SET ` + strings.Join(set, ", ")
}

func (c counter) remove(ctx context.Context, tx pgx.Tx, tripID string) error {
	rows, err := tx.Query(ctx, c.contribution, tripID)
	if err != nil {
		return err
	}
	contrib, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) ([]any, error) { return r.Values() })
	if err != nil {
		return err
	}
	if len(contrib) == 0 {
		return nil
	}

	// $1..$k are the key, $k+1.. the values to subtract.
	k := len(c.key)
	where := make([]string, k)
	for i, col := range c.key {
		where[i] = fmt.Sprintf("%s = $%d", col, i+1)
	}
	set := make([]string, len(c.values))
	for i, v := range c.values {
		set[i] = fmt.Sprintf("%s = %s - $%d", v, v, k+i+1)
	}
	update := `UPDATE ` + c.table + ` SET ` + strings.Join(set, ", ") + ` WHERE ` + strings.Join(where, " AND ")
	// The first value column is the trip count (travelers for map_city_days):
	// at 0 no trip contributes to the row any more.
	deleteEmpty := `DELETE FROM ` + c.table + ` WHERE ` + strings.Join(where, " AND ") + ` AND ` + c.values[0] + ` = 0`

	batch := &pgx.Batch{}
	for _, row := range contrib {
		batch.Queue(update, row...)
		batch.Queue(deleteEmpty, row[:k]...)
	}
	br := tx.SendBatch(ctx, batch)
	defer br.Close()
	for _, row := range contrib {
		tag, err := br.Exec()
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return fmt.Errorf("counter row %v is missing: the counters drifted (run the reconcile job)", row[:k])
		}
		if _, err := br.Exec(); err != nil {
			return err
		}
	}
	return br.Close()
}

// InsertSegments inserts every (board, alight) pair of the trip's route except
// the full route. Call it after the trip's stops are written. Segments exist
// for trips in any status: search filters on trips.status.
func InsertSegments(ctx context.Context, tx pgx.Tx, tripID string) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO trip_segments (trip_id, board_position, alight_position, board_city_id, alight_city_id, board_date)
		SELECT a.trip_id, a.position, b.position, a.city_id, b.city_id, a.departure_date
		FROM trips t
		JOIN trip_stops a ON a.trip_id = t.id AND a.departure_date IS NOT NULL
		JOIN trip_stops b ON b.trip_id = t.id AND b.position > a.position
		WHERE t.id = $1
		  AND NOT (a.city_id = t.origin_city_id AND b.city_id = t.destination_city_id)
	`, tripID)
	if err != nil {
		return fmt.Errorf("insert trip segments: %w", err)
	}
	return nil
}
