// Command api starts the Viaco HTTP API server.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"

	"github.com/Assbomber/Viaco/apps/api/db"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/realtime"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/telemetry"
)

// chatChannel is the database notification channel of chat events.
const chatChannel = "viaco_chat"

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

	if cfg.Database.URL == "" {
		slog.Error("DATABASE_URL not set")
		os.Exit(1)
	}
	// Connect to the database
	pool, err := database.Connect(ctx, cfg.Database)
	if err != nil {
		slog.Error("connect database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	// Run the DB migration
	if err := database.Migrate(ctx, pool, db.Migrations); err != nil {
		slog.Error("run migrations", "err", err)
		os.Exit(1)
	}
	slog.Info("database connected and migrated")

	// Live chat events, shared by every API instance through the database.
	broker := realtime.NewPostgres(pool, chatChannel)
	go broker.Run(ctx, nil)

	srv := &http.Server{
		Addr:              ":" + cfg.Server.Port,
		Handler:           newServer(cfg, pool, broker),
		ReadHeaderTimeout: cfg.Server.ReadHeaderTimeout,
	}

	// Ends open event streams, which would otherwise hold up Shutdown.
	srv.RegisterOnShutdown(broker.Close)

	go func() {
		slog.Info("api listening", "env", cfg.Env, "addr", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("server error", "err", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.Server.ShutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		slog.Error("shutdown error", "err", err)
	}
	if err := shutdownTelemetry(shutdownCtx); err != nil {
		slog.Error("telemetry shutdown error", "err", err)
	}
	slog.Info("api stopped")
}
