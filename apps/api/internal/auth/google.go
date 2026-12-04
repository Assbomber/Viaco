package auth

import (
	"context"
	"fmt"

	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/coreos/go-oidc/v3/oidc"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
	"golang.org/x/oauth2"
)

const (
	googleIssuerURL = "https://accounts.google.com"
	ProviderGoogle  = "google"
)

// OAuthProvider abstracts an OIDC login provider (e.g. Google) so handlers can be unit-tested
// without making real network calls.
type OAuthProvider interface {
	AuthCodeURL(state, pkceVerifier, nonce string) string
	ExchangeAndVerify(ctx context.Context, code, pkceVerifier, expectedNonce string) (OAuthProfile, error)
}

// GoogleProvider implements OAuthProvider using Google's OAuth 2.0 + OpenID Connect endpoints.
type GoogleProvider struct {
	oauth2Config *oauth2.Config
	verifier     *oidc.IDTokenVerifier
}

// NewGoogleProvider discovers Google's OIDC metadata (endpoints + JWKS public keys)
// and configures an OAuth 2.0 client and ID token verifier.
func NewGoogleProvider(ctx context.Context, cfg config.GoogleOAuthConfig) (*GoogleProvider, error) {
	return newGoogleProviderWithIssuer(ctx, cfg, googleIssuerURL)
}

func newGoogleProviderWithIssuer(ctx context.Context, cfg config.GoogleOAuthConfig, issuerURL string) (*GoogleProvider, error) {
	if cfg.ClientID == "" || cfg.ClientSecret == "" || cfg.RedirectURL == "" {
		return nil, fmt.Errorf("google oauth client_id, client_secret, and redirect_url are required")
	}

	provider, err := oidc.NewProvider(ctx, issuerURL)
	if err != nil {
		return nil, fmt.Errorf("discover google oidc provider: %w", err)
	}

	return &GoogleProvider{
		oauth2Config: &oauth2.Config{
			ClientID:     cfg.ClientID,
			ClientSecret: cfg.ClientSecret,
			RedirectURL:  cfg.RedirectURL,
			Endpoint:     provider.Endpoint(),
			Scopes:       []string{oidc.ScopeOpenID, "email", "profile"},
		},
		verifier: provider.Verifier(&oidc.Config{
			ClientID: cfg.ClientID,
		}),
	}, nil
}

// AuthCodeURL builds the Google consent screen URL with CSRF state, PKCE S256 challenge, and OIDC nonce.
func (p *GoogleProvider) AuthCodeURL(state, pkceVerifier, nonce string) string {
	return p.oauth2Config.AuthCodeURL(
		state,
		oauth2.S256ChallengeOption(pkceVerifier),
		oidc.Nonce(nonce),
	)
}

// ExchangeAndVerify trades the authorization code + PKCE verifier for tokens at Google's token endpoint,
// cryptographically verifies the returned ID token (signature, iss, aud, exp, nonce),
// and extracts the user's identity claims.
func (p *GoogleProvider) ExchangeAndVerify(ctx context.Context, code, pkceVerifier, expectedNonce string) (_ OAuthProfile, err error) {
	ctx, span := otel.Tracer("viaco/auth").Start(ctx, "google.ExchangeAndVerify",
		trace.WithSpanKind(trace.SpanKindClient),
		trace.WithAttributes(attribute.String("auth.provider", ProviderGoogle)),
	)
	defer func() {
		if err != nil {
			span.RecordError(err)
			span.SetStatus(codes.Error, err.Error())
		}
		span.End()
	}()

	token, err := p.oauth2Config.Exchange(ctx, code, oauth2.VerifierOption(pkceVerifier))
	if err != nil {
		return OAuthProfile{}, fmt.Errorf("exchange authorization code: %w", err)
	}

	rawIDToken, ok := token.Extra("id_token").(string)
	if !ok || rawIDToken == "" {
		return OAuthProfile{}, fmt.Errorf("google token response missing id_token")
	}

	idToken, err := p.verifier.Verify(ctx, rawIDToken)
	if err != nil {
		return OAuthProfile{}, fmt.Errorf("verify google id_token: %w", err)
	}

	if expectedNonce != "" && idToken.Nonce != expectedNonce {
		return OAuthProfile{}, fmt.Errorf("id_token nonce mismatch")
	}

	var claims struct {
		Subject       string `json:"sub"`
		Email         string `json:"email"`
		EmailVerified bool   `json:"email_verified"`
		Name          string `json:"name"`
		Picture       string `json:"picture"`
	}
	if err := idToken.Claims(&claims); err != nil {
		return OAuthProfile{}, fmt.Errorf("parse id_token claims: %w", err)
	}
	if claims.Subject == "" {
		return OAuthProfile{}, fmt.Errorf("id_token missing sub claim")
	}

	return OAuthProfile{
		Provider:       ProviderGoogle,
		ProviderUserID: claims.Subject,
		Email:          claims.Email,
		EmailVerified:  claims.EmailVerified,
		Name:           claims.Name,
		AvatarURL:      claims.Picture,
	}, nil
}
