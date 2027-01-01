//go:build integration

package realtime_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/realtime"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/realtime/realtimetest"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Two brokers stand for two API instances.
func TestIntegrationPostgresBrokerContract(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL not set")
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	channel := "realtime_test_" + time.Now().Format("150405000000")
	publisher := realtime.NewPostgres(pool, channel)
	subscriber := realtime.NewPostgres(pool, channel)
	ready, done := make(chan struct{}), make(chan struct{})
	go func() { subscriber.Run(ctx, ready); close(done) }()
	t.Cleanup(func() { cancel(); <-done })
	select {
	case <-ready:
	case <-time.After(5 * time.Second):
		t.Fatal("listener did not start")
	}

	realtimetest.Run(t, publisher, subscriber)
}
