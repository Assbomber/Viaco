package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"golang.org/x/oauth2"
)

func TestNewGoogleProviderMissingConfig(t *testing.T) {
	_, err := NewGoogleProvider(context.Background(), config.GoogleOAuthConfig{})
	if err == nil {
		t.Fatalf("expected error when google oauth config is empty")
	}
}

func TestGoogleProviderAuthCodeURL(t *testing.T) {
	// Serve a minimal OIDC discovery document locally so tests make no external network calls.
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/.well-known/openid-configuration" {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"issuer":                 srv.URL,
				"authorization_endpoint": srv.URL + "/auth",
				"token_endpoint":         srv.URL + "/token",
				"jwks_uri":               srv.URL + "/jwks",
			})
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	provider, err := newGoogleProviderWithIssuer(context.Background(), config.GoogleOAuthConfig{
		ClientID:     "test-client-id",
		ClientSecret: "test-client-secret",
		RedirectURL:  "http://localhost:8080/auth/google/callback",
	}, srv.URL)
	if err != nil {
		t.Fatalf("newGoogleProviderWithIssuer() error = %v", err)
	}

	verifier := oauth2.GenerateVerifier()
	rawURL := provider.AuthCodeURL("my-state", verifier, "my-nonce")

	u, err := url.Parse(rawURL)
	if err != nil {
		t.Fatalf("parse auth url: %v", err)
	}
	q := u.Query()
	if q.Get("client_id") != "test-client-id" {
		t.Fatalf("expected client_id=test-client-id, got %q", q.Get("client_id"))
	}
	if q.Get("state") != "my-state" {
		t.Fatalf("expected state=my-state, got %q", q.Get("state"))
	}
	if q.Get("nonce") != "my-nonce" {
		t.Fatalf("expected nonce=my-nonce, got %q", q.Get("nonce"))
	}
	if q.Get("code_challenge_method") != "S256" || q.Get("code_challenge") == "" {
		t.Fatalf("expected PKCE S256 code_challenge in URL, got method=%q challenge=%q",
			q.Get("code_challenge_method"), q.Get("code_challenge"))
	}
	if !strings.Contains(q.Get("scope"), "openid") || !strings.Contains(q.Get("scope"), "email") {
		t.Fatalf("expected openid and email scopes, got %q", q.Get("scope"))
	}
}
