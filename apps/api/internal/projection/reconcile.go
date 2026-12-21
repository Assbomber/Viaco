package projection

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// derived describes one derived table: how to rebuild it from trips, its key
// and its value columns.
type derived struct {
	table   string
	rebuild string   // SELECT returning the table's columns in order
	key     []string // primary key
	values  []string // every other column (empty for trip_segments)
}

// Each rebuild SELECT is the sum of the table's contribution SELECT
// (projection.go) over every trip; keep the two in step.
var tables = []derived{
	{
		table: "trip_segments",
		rebuild: `
			SELECT a.trip_id, a.position, b.position, a.city_id, b.city_id, a.departure_date
			FROM trips t
			JOIN trip_stops a ON a.trip_id = t.id AND a.departure_date IS NOT NULL
			JOIN trip_stops b ON b.trip_id = t.id AND b.position > a.position
			WHERE NOT (a.city_id = t.origin_city_id AND b.city_id = t.destination_city_id)`,
		key:    []string{"trip_id", "board_position", "alight_position"},
		values: []string{"board_city_id", "alight_city_id", "board_date"},
	},
	{
		table: "search_day_counts",
		rebuild: `
			SELECT x.scope, x.city_id, x.day, x.tier, t.currency,
			       count(*)::int, sum(1 + t.seats_filled)::int, sum(t.open_seats - t.seats_filled)::int,
			       sum(t.cost_per_seat_minor * (t.open_seats - t.seats_filled))::bigint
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
			WHERE t.status = 'published' AND t.open_seats > t.seats_filled
			GROUP BY x.scope, x.city_id, x.day, x.tier, t.currency`,
		key:    []string{"scope", "city_id", "day", "tier", "currency"},
		values: []string{"trips", "travelers", "seats", "seat_price_sum_minor"},
	},
	{
		table: "map_leg_days",
		rebuild: `
			SELECT t.departure_date, a.city_id, b.city_id, a.departure_date,
			       count(*)::int, sum(1 + t.seats_filled)::int, sum(t.open_seats - t.seats_filled)::int
			FROM trips t
			JOIN trip_stops a ON a.trip_id = t.id
			JOIN trip_stops b ON b.trip_id = t.id AND b.position = a.position + 1
			WHERE t.status = 'published'
			GROUP BY 1, 2, 3, 4`,
		key:    []string{"day", "from_city_id", "to_city_id", "leg_date"},
		values: []string{"trips", "travelers", "seats_available"},
	},
	{
		table: "map_city_days",
		rebuild: `
			SELECT t.departure_date, s.city_id, sum(1 + t.seats_filled)::int
			FROM trips t
			JOIN trip_stops s ON s.trip_id = t.id
			WHERE t.status = 'published'
			GROUP BY 1, 2`,
		key:    []string{"day", "city_id"},
		values: []string{"travelers"},
	},
}

// Drift is the number of rows Reconcile found wrong (missing, extra or with
// different values), per table. With in-transaction projections it should
// always be 0.
type Drift map[string]int64

// Total is the sum of rows found wrong in every table.
func (d Drift) Total() int64 {
	var n int64
	for _, v := range d {
		n += v
	}
	return n
}

// Reconcile recomputes every derived table from trips and repairs any
// difference, in one transaction.
//
// It takes SHARE ROW EXCLUSIVE locks on the derived tables, in the same order
// trip writes touch them (segments, then the counters), so it cannot deadlock
// with them: trip writes wait for it, and it waits for trip writes already in
// progress. lock_timeout keeps it from queueing ahead of writers for long when
// a write is slow. At 1M trips the whole run takes a few seconds.
//
// When another process is already reconciling, it returns a nil Drift and no
// error.
func Reconcile(ctx context.Context, pool *pgxpool.Pool) (Drift, error) {
	var drift Drift
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var mine bool
		if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(hashtext('viaco:reconcile'))`).Scan(&mine); err != nil || !mine {
			return err
		}
		drift = Drift{}
		if _, err := tx.Exec(ctx, `SET LOCAL lock_timeout = '10s'`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `LOCK TABLE trip_segments, search_day_counts, map_leg_days, map_city_days
			IN SHARE ROW EXCLUSIVE MODE`); err != nil {
			return fmt.Errorf("lock derived tables: %w", err)
		}
		for _, d := range tables {
			n, err := reconcileTable(ctx, tx, d)
			if err != nil {
				return fmt.Errorf("reconcile %s: %w", d.table, err)
			}
			drift[d.table] = n
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return drift, nil
}

func reconcileTable(ctx context.Context, tx pgx.Tx, d derived) (int64, error) {
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE expected ON COMMIT DROP AS SELECT * FROM `+d.table+` WITH NO DATA`); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO expected `+d.rebuild); err != nil {
		return 0, err
	}

	match := make([]string, len(d.key))
	for i, k := range d.key {
		match[i] = fmt.Sprintf("e.%s = d.%s", k, k)
	}
	set := make([]string, len(d.values))
	for i, v := range d.values {
		set[i] = fmt.Sprintf("%s = excluded.%s", v, v)
	}
	keyMatch := strings.Join(match, " AND ")
	keys, vals := strings.Join(d.key, ", "), strings.Join(d.values, ", ")
	valsDiffer := fmt.Sprintf("(%s) IS DISTINCT FROM (%s)", prefixed(d.values, d.table+"."), prefixed(d.values, "excluded."))

	// Rows that should not exist.
	tag, err := tx.Exec(ctx, `DELETE FROM `+d.table+` d WHERE NOT EXISTS (SELECT 1 FROM expected e WHERE `+keyMatch+`)`)
	if err != nil {
		return 0, err
	}
	removed := tag.RowsAffected()

	// Rows missing or with different values.
	tag, err = tx.Exec(ctx, `INSERT INTO `+d.table+` (`+keys+`, `+vals+`)
		SELECT `+keys+`, `+vals+` FROM expected
		ON CONFLICT (`+keys+`) DO UPDATE SET `+strings.Join(set, ", ")+` WHERE `+valsDiffer)
	if err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `DROP TABLE expected`); err != nil {
		return 0, err
	}
	return removed + tag.RowsAffected(), nil
}

func prefixed(cols []string, prefix string) string {
	out := make([]string, len(cols))
	for i, c := range cols {
		out[i] = prefix + c
	}
	return strings.Join(out, ", ")
}
