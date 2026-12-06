// Command seed loads realistic dev data: reference cities, a set of fake host
// accounts and ~170 hosted trips, so the live map and trip APIs have something
// to show. Trips go through the same validation and store code as
// POST /v1/trips. It refuses to run with APP_ENV=prod.
//
//	go run ./cmd/seed           # seed once (no-op if seed trips already exist)
//	go run ./cmd/seed -reset    # replace previously seeded trips
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Assbomber/Viaco/apps/api/db"
	"github.com/Assbomber/Viaco/apps/api/internal/auth"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/jackc/pgx/v5/pgxpool"
)

// seedProvider marks the identities (and so the users) created by this command.
const seedProvider = "seed"

func main() {
	reset := flag.Bool("reset", false, "delete previously seeded trips and seed again")
	randSeed := flag.Uint64("rand", 42, "random seed, for reproducible data")
	flag.Parse()

	if err := run(*reset, *randSeed); err != nil {
		slog.Error("seed failed", "err", err)
		os.Exit(1)
	}
}

func run(reset bool, randSeed uint64) error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}
	if cfg.Env == "prod" {
		return fmt.Errorf("refusing to seed with APP_ENV=prod")
	}
	if cfg.Database.URL == "" {
		return fmt.Errorf("DATABASE_URL not set")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := database.Connect(ctx, cfg.Database)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()
	if err := database.Migrate(ctx, pool, db.Migrations); err != nil {
		return fmt.Errorf("run migrations: %w", err)
	}

	trips := trip.NewPostgresStore(pool)

	// 1. Cities.
	for _, c := range seedCities {
		if errs := c.Validate(); errs != nil {
			return fmt.Errorf("invalid seed city %q: %v", c.ID, errs)
		}
	}
	if err := trips.UpsertCities(ctx, seedCities); err != nil {
		return err
	}
	slog.Info("cities ready", "count", len(seedCities))

	// 2. Hosts.
	hostIDs, err := upsertHosts(ctx, auth.NewPostgresStore(pool))
	if err != nil {
		return err
	}

	// 3. Trips.
	var existing int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM trips WHERE host_id = ANY($1)`, hostIDs).Scan(&existing); err != nil {
		return fmt.Errorf("count seeded trips: %w", err)
	}
	if existing > 0 && !reset {
		slog.Info("seed trips already exist; run with -reset to replace them", "count", existing)
		return nil
	}
	if existing > 0 {
		if _, err := pool.Exec(ctx, `DELETE FROM trips WHERE host_id = ANY($1)`, hostIDs); err != nil {
			return fmt.Errorf("delete seeded trips: %w", err)
		}
		slog.Info("deleted previously seeded trips", "count", existing)
	}

	created, err := seedTrips(ctx, pool, trips, hostIDs, rand.New(rand.NewPCG(randSeed, randSeed^0x9e3779b97f4a7c15)))
	if err != nil {
		return err
	}
	slog.Info("seed complete", "trips", created, "hosts", len(hostIDs))
	return nil
}

func upsertHosts(ctx context.Context, store *auth.PostgresStore) ([]string, error) {
	ids := make([]string, 0, len(seedHosts))
	for _, h := range seedHosts {
		u, err := store.UpsertOAuthUser(ctx, auth.OAuthProfile{
			Provider:       seedProvider,
			ProviderUserID: h.Email,
			Email:          h.Email,
			Name:           h.Name,
		})
		if err != nil {
			return nil, fmt.Errorf("upsert seed host %s: %w", h.Email, err)
		}
		ids = append(ids, u.ID)
	}
	return ids, nil
}

func seedTrips(ctx context.Context, pool *pgxpool.Pool, store *trip.PostgresStore, hostIDs []string, rng *rand.Rand) (int, error) {
	cities := make(map[string]trip.City, len(seedCities))
	for _, c := range seedCities {
		cities[c.ID] = c
	}
	today := trip.NewDate(time.Now().UTC())

	created := 0
	for _, corridor := range seedCorridors {
		from, to := cities[corridor.From], cities[corridor.To]
		currency := currencyByCountry[from.CountryCode]

		for range corridor.Trips {
			cost := corridor.MinCost + rng.Int64N(corridor.MaxCost-corridor.MinCost+1)
			cost = cost / 50 * 50 // round like a person would
			costMinor := cost * 100
			if zeroDecimalCurrencies[currency] {
				costMinor = cost
			}

			in := trip.CreateTripInput{
				OriginCityID:      from.ID,
				DestinationCityID: to.ID,
				DepartureDate:     today.AddDays(1 + rng.IntN(88)),
				OpenSeats:         2 + rng.IntN(5),
				Currency:          currency,
				CostPerSeatMinor:  costMinor,
				Summary:           fmt.Sprintf("%s to %s: %s. Looking for easy-going travel buddies to split costs and plans.", from.Name, to.Name, corridor.Theme),
				Itinerary:         itinerary(from, to, rng),
			}
			in.Normalize()
			if errs := in.Validate(today); errs != nil {
				return created, fmt.Errorf("invalid seed trip %s->%s: %v", from.ID, to.ID, errs)
			}

			host := hostIDs[rng.IntN(len(hostIDs))]
			t, err := store.CreateTrip(ctx, host, in)
			if err != nil {
				return created, fmt.Errorf("create trip %s->%s: %w", from.ID, to.ID, err)
			}

			// Simulate travelers who joined, until memberships exist.
			if filled := rng.IntN(in.OpenSeats + 1); filled > 0 {
				if _, err := pool.Exec(ctx, `UPDATE trips SET seats_filled = $2 WHERE id = $1`, t.ID, filled); err != nil {
					return created, fmt.Errorf("fill seats: %w", err)
				}
			}
			created++
		}
	}
	return created, nil
}

func itinerary(from, to trip.City, rng *rand.Rand) []trip.ItineraryItemInput {
	middle := []trip.ItineraryItemInput{
		{Title: "Local food walk", Description: "Street food and a market crawl, split as we go."},
		{Title: "Free day", Description: "Explore on your own or tag along: no fixed plans."},
		{Title: "Sunrise viewpoint", Description: "Early start for the best light, breakfast after."},
		{Title: "Heritage tour", Description: "Old town, museums and a guided walk."},
		{Title: "Day trip", Description: "Shared cab to a nearby spot, back by evening."},
	}
	items := []trip.ItineraryItemInput{{
		Title:       "Meet up in " + from.Name,
		Description: "Meet at the agreed spot, quick intros, then we head out together.",
	}}
	rng.Shuffle(len(middle), func(i, j int) { middle[i], middle[j] = middle[j], middle[i] })
	items = append(items, middle[:1+rng.IntN(3)]...)
	items = append(items, trip.ItineraryItemInput{
		Title:       "Arrive in " + to.Name,
		Description: "Check in, settle the shared costs and plan the last evening together.",
	})
	return items
}
