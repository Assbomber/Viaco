package realtime

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const listenRetryDelay = 2 * time.Second

// Postgres is a broker shared by every process on the same database, using
// LISTEN/NOTIFY. It needs a session-level connection (not a transaction-mode
// pooler). Payloads are limited to 8000 bytes.
type Postgres struct {
	*Hub
	pool    *pgxpool.Pool
	channel string
}

// NewPostgres returns a broker on the named channel. Run delivers its messages.
func NewPostgres(pool *pgxpool.Pool, channel string) *Postgres {
	return &Postgres{Hub: NewHub(), pool: pool, channel: channel}
}

// Publish sends payload to the subscribers of every process.
func (p *Postgres) Publish(ctx context.Context, payload []byte) error {
	if _, err := p.pool.Exec(ctx, `SELECT pg_notify($1, $2)`, p.channel, string(payload)); err != nil {
		return fmt.Errorf("notify %s: %w", p.channel, err)
	}
	return nil
}

// Run listens until ctx ends, reconnecting after failures. ready, if not nil,
// is closed once the first LISTEN is in place.
func (p *Postgres) Run(ctx context.Context, ready chan<- struct{}) {
	for {
		err := p.listen(ctx, func() {
			if ready != nil {
				close(ready)
				ready = nil
			}
		})
		if ctx.Err() != nil {
			return
		}
		slog.ErrorContext(ctx, "realtime listener failed; reconnecting", "channel", p.channel, "err", err)
		// Messages sent while disconnected are lost: make clients reload.
		p.Disconnect()
		select {
		case <-ctx.Done():
			return
		case <-time.After(listenRetryDelay):
		}
	}
}

// listen forwards notifications to the hub on its own connection, outside the
// pool, because it stays busy for the life of the process.
func (p *Postgres) listen(ctx context.Context, listening func()) error {
	conn, err := pgx.ConnectConfig(ctx, p.pool.Config().ConnConfig.Copy())
	if err != nil {
		return fmt.Errorf("connect: %w", err)
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.Background(), listenRetryDelay)
		defer cancel()
		_ = conn.Close(closeCtx)
	}()
	if _, err := conn.Exec(ctx, "LISTEN "+pgx.Identifier{p.channel}.Sanitize()); err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	listening()
	for {
		n, err := conn.WaitForNotification(ctx)
		if err != nil {
			return fmt.Errorf("wait for notification: %w", err)
		}
		if err := p.Hub.Publish(ctx, []byte(n.Payload)); err != nil {
			return err
		}
	}
}
