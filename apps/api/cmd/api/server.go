package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/chat"
	"github.com/Assbomber/Viaco/apps/api/internal/mapfeed"
	"github.com/Assbomber/Viaco/apps/api/internal/membership"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/storage"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/telemetry"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/Assbomber/Viaco/apps/api/internal/upload"
	"github.com/Assbomber/Viaco/apps/api/internal/user"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v5"
	"github.com/labstack/echo/v5/middleware"
)

func newServer(cfg config.Config, pool *pgxpool.Pool, broker chat.Broker) *echo.Echo {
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
			AllowMethods:     []string{http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodOptions},
		}))
	}

	e.GET("/healthz", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})

	initHandlers(cfg, e, pool, broker)
	return e
}

func initHandlers(cfg config.Config, e *echo.Echo, pool *pgxpool.Pool, broker chat.Broker) {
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

	// Uploads: presigned URLs for user files (trip cover images) in object storage.
	uploads := initUploads(cfg)
	upload.NewHandler(uploads).RegisterRoutes(v1, authHandler.RequireAuth)

	// Chat events, delivered to open pages through the broker.
	events := chat.NewEvents(broker)

	// Trips: hosted routes, their itinerary and the cities they connect.
	var covers trip.CoverImages
	if uploads != nil {
		covers = uploads
	}
	tripStore := trip.NewPostgresStore(pool)
	tripHandler := trip.NewHandler(tripStore, covers, chat.NewTripNotices(pool, events))
	tripHandler.RegisterRoutes(v1, authHandler.RequireAuth)

	// Traveler profiles: details, wishlist, postcards and achievements from hosted trips.
	var photos user.Photos
	if uploads != nil {
		photos = uploads
	}
	user.NewHandler(user.NewPostgresStore(pool), tripStore, photos).RegisterRoutes(v1, authHandler.RequireAuth)

	// Join requests, crew membership and trip chat.
	chatStore := chat.NewPostgresStore(pool)
	membership.NewHandler(membership.NewPostgresStore(pool, chatStore), events).RegisterRoutes(v1, authHandler.RequireAuth)
	chat.NewHandler(chatStore, events, broker).RegisterRoutes(v1, authHandler.RequireAuth)

	// Live map: published trips aggregated into corridors.
	mapHandler := mapfeed.NewHandler(mapfeed.NewPostgresStore(pool))
	mapHandler.RegisterRoutes(v1.Group("/map"))
}

// initUploads connects object storage, or returns nil (uploads disabled) when
// it is not configured. In dev it also creates and configures the bucket.
func initUploads(cfg config.Config) *upload.Service {
	if !cfg.Storage.Enabled() {
		slog.Warn("object storage not configured (STORAGE_ENDPOINT / STORAGE_ACCESS_KEY_ID / STORAGE_SECRET_ACCESS_KEY); uploads disabled")
		return nil
	}
	client, err := storage.New(cfg.Storage)
	if err != nil {
		slog.Error("init object storage", "err", err)
		os.Exit(1)
	}
	if cfg.Storage.EnsureBucket {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		err := client.EnsureBucket(ctx, upload.PublicPrefixes(), []string{cfg.Web.URL})
		cancel()
		if err != nil {
			// Keep the API up (the map and browsing don't need storage); uploads will fail until fixed.
			slog.Error("prepare storage bucket; is `make infra-up` running?", "err", err, "bucket", cfg.Storage.Bucket)
		}
	}
	slog.Info("object storage enabled", "endpoint", cfg.Storage.Endpoint, "bucket", cfg.Storage.Bucket)
	return upload.NewService(client)
}
