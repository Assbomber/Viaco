// Command worker runs Viaco background jobs.
//
//   - Map snapshots: every minute, rebuilds the live map's 30, 60 and 90-day
//     views from the daily counters (map_leg_days, map_city_days).
//   - Reconcile: at start-up and every 24 hours, recomputes the search and map
//     tables from trips and repairs any difference. Any drift is logged as an
//     error: trip writes keep them exact, so it means a bug.
//   - Chat retention: every hour, deletes the chat of trips that closed almost
//     30 days ago (chat.RetentionLimit).
//
// The API runs migrations; until they are applied, jobs fail and retry on
// their next tick. Several workers may run: each job takes a database lock,
// and a worker that does not get it skips that run.
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/chat"
	"github.com/Assbomber/Viaco/apps/api/internal/mapfeed"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/telemetry"
	"github.com/Assbomber/Viaco/apps/api/internal/projection"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	snapshotEvery  = time.Minute
	reconcileEvery = 24 * time.Hour
	purgeEvery     = time.Hour
	jobTimeout     = 5 * time.Minute
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("load config", "err", err)
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	shutdownTelemetry, err := telemetry.Setup(ctx, cfg.Telemetry, cfg.Env)
	if err != nil {
		slog.Error("init telemetry", "err", err)
		os.Exit(1)
	}
	defer func() {
		// Flush telemetry on exit without hanging if the collector is down.
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := shutdownTelemetry(shutdownCtx); err != nil {
			slog.Error("telemetry shutdown error", "err", err)
		}
	}()

	if cfg.Database.URL == "" {
		slog.Error("DATABASE_URL not set")
		os.Exit(1)
	}
	pool, err := database.Connect(ctx, cfg.Database)
	if err != nil {
		slog.Error("connect database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	slog.Info("worker started")
	reconcile(ctx, pool)
	buildSnapshots(ctx, pool)
	purgeChats(ctx, pool)

	snapshots := time.NewTicker(snapshotEvery)
	defer snapshots.Stop()
	reconciles := time.NewTicker(reconcileEvery)
	defer reconciles.Stop()
	purges := time.NewTicker(purgeEvery)
	defer purges.Stop()
	for {
		select {
		case <-ctx.Done():
			slog.Info("worker stopped")
			return
		case <-snapshots.C:
			buildSnapshots(ctx, pool)
		case <-reconciles.C:
			reconcile(ctx, pool)
		case <-purges.C:
			purgeChats(ctx, pool)
		}
	}
}

func buildSnapshots(ctx context.Context, pool *pgxpool.Pool) {
	ctx, cancel := context.WithTimeout(ctx, jobTimeout)
	defer cancel()
	start := time.Now()
	built, err := mapfeed.BuildSnapshots(ctx, pool, utcToday())
	switch {
	case err != nil:
		slog.ErrorContext(ctx, "build map snapshots", "err", err)
	case built:
		slog.DebugContext(ctx, "map snapshots built", "took", time.Since(start))
	}
}

func reconcile(ctx context.Context, pool *pgxpool.Pool) {
	ctx, cancel := context.WithTimeout(ctx, jobTimeout)
	defer cancel()
	start := time.Now()
	drift, err := projection.Reconcile(ctx, pool)
	switch {
	case err != nil:
		slog.ErrorContext(ctx, "reconcile search and map tables", "err", err)
	case drift == nil:
		slog.InfoContext(ctx, "reconcile skipped: another worker is running it")
	case drift.Total() > 0:
		slog.ErrorContext(ctx, "search and map tables drifted from trips; repaired",
			"rows", drift.Total(), "by_table", map[string]int64(drift), "took", time.Since(start))
	default:
		slog.InfoContext(ctx, "search and map tables match trips", "took", time.Since(start))
	}
}

func purgeChats(ctx context.Context, pool *pgxpool.Pool) {
	ctx, cancel := context.WithTimeout(ctx, jobTimeout)
	defer cancel()
	deleted, overdue, err := chat.Purge(ctx, pool, time.Now())
	switch {
	case err != nil:
		slog.ErrorContext(ctx, "purge closed trip chats", "err", err, "deleted_conversations", deleted)
	case overdue > 0:
		slog.ErrorContext(ctx, "chats are stored past their retention limit", "conversations", overdue)
	default:
		slog.InfoContext(ctx, "purged closed trip chats", "deleted_conversations", deleted)
	}
}

// utcToday is the first day of the map windows; GET /v1/map/routes uses the
// same UTC date.
func utcToday() time.Time {
	now := time.Now().UTC()
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}
