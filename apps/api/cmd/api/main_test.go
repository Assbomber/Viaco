package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/realtime"
)

func TestHealthz(t *testing.T) {
	e := newServer(config.Config{Web: config.WebConfig{URL: "http://localhost:3000"}}, nil, realtime.NewHub())

	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("expected Content-Type application/json, got %q", ct)
	}
	if body := strings.TrimSpace(rec.Body.String()); body != `{"status":"ok"}` {
		t.Fatalf("expected body %q, got %q", `{"status":"ok"}`, body)
	}
}

func TestHealthzMethodNotAllowed(t *testing.T) {
	e := newServer(config.Config{Web: config.WebConfig{URL: "http://localhost:3000"}}, nil, realtime.NewHub())

	req := httptest.NewRequest(http.MethodPost, "/healthz", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected status %d, got %d", http.StatusMethodNotAllowed, rec.Code)
	}
}
