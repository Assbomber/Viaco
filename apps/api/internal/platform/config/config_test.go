package config

import (
	"testing"
	"time"
)

func TestLoadDevDefaults(t *testing.T) {
	t.Setenv("APP_ENV", "dev")
	t.Setenv("API_PORT", "")
	t.Setenv("WEB_URL", "")
	t.Setenv("COOKIE_SECURE", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if cfg.Env != "dev" {
		t.Fatalf("expected env dev, got %q", cfg.Env)
	}
	if cfg.Server.Port != "8080" {
		t.Fatalf("expected port 8080, got %q", cfg.Server.Port)
	}
	if cfg.Auth.CookieSecure {
		t.Fatalf("expected cookie_secure=false in dev")
	}
	if cfg.Auth.SessionTTL != 7*24*time.Hour {
		t.Fatalf("expected session_ttl 168h, got %v", cfg.Auth.SessionTTL)
	}
}

func TestLoadProdDefaultsAndValidation(t *testing.T) {
	t.Setenv("APP_ENV", "prod")
	t.Setenv("DATABASE_URL", "")
	t.Setenv("COOKIE_SECURE", "")

	if _, err := Load(); err == nil {
		t.Fatalf("expected error when DATABASE_URL is missing in prod")
	}

	t.Setenv("DATABASE_URL", "postgres://user:pass@db:5432/viaco")
	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if !cfg.Auth.CookieSecure {
		t.Fatalf("expected cookie_secure=true in prod")
	}
	if cfg.Database.MaxConns != 25 {
		t.Fatalf("expected prod max_conns=25, got %d", cfg.Database.MaxConns)
	}
}

func TestLoadEnvOverrides(t *testing.T) {
	t.Setenv("APP_ENV", "dev")
	t.Setenv("API_PORT", "9090")
	t.Setenv("GOOGLE_CLIENT_ID", "test-client-id")
	t.Setenv("COOKIE_SECURE", "true")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if cfg.Server.Port != "9090" {
		t.Fatalf("expected overridden port 9090, got %q", cfg.Server.Port)
	}
	if cfg.Auth.Google.ClientID != "test-client-id" {
		t.Fatalf("expected GOOGLE_CLIENT_ID override, got %q", cfg.Auth.Google.ClientID)
	}
	if !cfg.Auth.CookieSecure {
		t.Fatalf("expected COOKIE_SECURE override to true")
	}
}

func TestLoadInvalidEnv(t *testing.T) {
	t.Setenv("APP_ENV", "staging")
	if _, err := Load(); err == nil {
		t.Fatalf("expected error for unsupported APP_ENV")
	}
}
