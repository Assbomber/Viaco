package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/mapfeed"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/telemetry"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

func newServer(cfg config.Config, pool *pgxpool.Pool) *echo.Echo {
	e := echo.New()
	e.Logger = slog.Default()
	e.Use(middleware.RequestID())
	e.Use(telemetry.EchoMiddleware(cfg.Telemetry.ServiceName))
	e.Use(middleware.RequestLogger())
	e.Use(middleware.Recover())
	if cfg.Web.URL != "" {
		e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
			AllowOrigins:     []string{cfg.Web.URL},
			AllowCredentials: true,
			AllowHeaders:     []string{echo.HeaderOrigin, echo.HeaderContentType, echo.HeaderAccept},
			AllowMethods:     []string{http.MethodGet, http.MethodHead, http.MethodPost, http.MethodDelete, http.MethodOptions},
		}))
	}

	e.GET("/healthz", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})

	initHandlers(cfg, e, pool)
	return e
}

func initHandlers(cfg config.Config, e *echo.Echo, pool *pgxpool.Pool) {
	var googleProvider auth.OAuthProvider
	if cfg.Auth.Google.ClientID != "" && cfg.Auth.Google.ClientSecret != "" {
		initCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		var err error
		googleProvider, err = auth.NewGoogleProvider(initCtx, cfg.Auth.Google)
		cancel()
		if err != nil {
			slog.Error("init google oauth provider", "err", err)
			os.Exit(1)
		}
		slog.Info("google oauth enabled")
	} else {
		slog.Warn("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not set; Google login disabled")
	}

	// Auth handlers Init
	authStore := auth.NewPostgresStore(pool)
	authHandler := auth.NewHandler(authStore, googleProvider, cfg.Auth, cfg.Web.URL)
	authHandler.RegisterRoutes(e.Group("/auth"))

	// New Handlers go below ----------

	// Versioned public API.
	v1 := e.Group("/v1")

	// Trips: hosted routes, their itinerary and the cities they connect.
	tripHandler := trip.NewHandler(trip.NewPostgresStore(pool))
	tripHandler.RegisterRoutes(v1, authHandler.RequireAuth)

	// Live map: published trips aggregated into corridors.
	mapHandler := mapfeed.NewHandler(mapfeed.NewPostgresStore(pool))
	mapHandler.RegisterRoutes(v1.Group("/map"))
}
