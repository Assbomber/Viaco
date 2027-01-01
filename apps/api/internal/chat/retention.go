package chat

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	// RetentionLimit is how long after a trip closes its chat may be stored.
	RetentionLimit = 30 * 24 * time.Hour
	// purgeAfter leaves a day of margin for the hourly purge to run.
	purgeAfter = RetentionLimit - 24*time.Hour
	purgeBatch = 200
)

// Purge deletes the conversations (with their messages, read state and
// reports) of trips that closed long enough before now. It deletes in batches
// and is safe to repeat and to run from several workers at once. overdue counts
// conversations still stored past RetentionLimit, which should be zero.
func Purge(ctx context.Context, pool *pgxpool.Pool, now time.Time) (deleted, overdue int64, err error) {
	for {
		tag, err := pool.Exec(ctx, `
			DELETE FROM chat_conversations WHERE id IN (
				SELECT c.id FROM trips t
				JOIN chat_conversations c ON c.trip_id = t.id
				WHERE t.closes_at <= $1
				LIMIT $2
				FOR UPDATE OF c SKIP LOCKED
			)
		`, now.Add(-purgeAfter), purgeBatch)
		if err != nil {
			return deleted, 0, fmt.Errorf("purge conversations: %w", err)
		}
		deleted += tag.RowsAffected()
		if tag.RowsAffected() < purgeBatch {
			break
		}
	}
	err = pool.QueryRow(ctx, `
		SELECT count(*) FROM trips t
		JOIN chat_conversations c ON c.trip_id = t.id
		WHERE t.closes_at <= $1
	`, now.Add(-RetentionLimit)).Scan(&overdue)
	if err != nil {
		return deleted, 0, fmt.Errorf("count overdue conversations: %w", err)
	}
	return deleted, overdue, nil
}
