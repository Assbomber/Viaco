// Command worker runs Viaco background jobs (map snapshots, notifications, emails).
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	slog.Info("worker started")
	<-ctx.Done()
	slog.Info("worker stopped")
}
