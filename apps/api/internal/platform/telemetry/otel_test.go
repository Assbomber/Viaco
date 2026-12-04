package telemetry

import (
	"context"
	"testing"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
)

func TestSetupDisabledIsNoop(t *testing.T) {
	shutdown, err := Setup(context.Background(), config.TelemetryConfig{
		Enabled: false,
	}, "dev")
	if err != nil {
		t.Fatalf("Setup(disabled) error = %v", err)
	}
	if err := shutdown(context.Background()); err != nil {
		t.Fatalf("shutdown() error = %v", err)
	}
}
