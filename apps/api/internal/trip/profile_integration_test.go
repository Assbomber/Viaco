//go:build integration

package trip_test

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/Assbomber/Viaco/apps/api/db"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database/dbtest"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
	"github.com/Assbomber/Viaco/apps/api/internal/user"
)

// The profile store lives here to share the scratch database helpers.
func TestIntegrationProfile(t *testing.T) {
	ctx := context.Background()
	pool := dbtest.Scratch(t, ctx)
	if err := database.Migrate(ctx, pool, db.Migrations); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	host := seedFixture(t, ctx, pool)
	trips := trip.NewPostgresStore(pool)
	profiles := user.NewPostgresStore(pool)

	home := "jammu"
	details := user.Details{Bio: "Hills", HomeCityID: &home, Languages: []string{"Hindi"}, TravelStyles: []string{"trek"}, Pace: "relaxed"}
	for range 2 { // insert, then update
		if err := profiles.SaveDetails(ctx, host, details); err != nil {
			t.Fatalf("save details: %v", err)
		}
	}
	account, err := profiles.GetAccount(ctx, host)
	if err != nil || account.HomeCity == nil || account.HomeCity.ID != home || account.Bio != "Hills" {
		t.Fatalf("account = %+v, err = %v", account, err)
	}

	var other string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, name) VALUES ('other@example.test', 'other') RETURNING id`).Scan(&other); err != nil {
		t.Fatal(err)
	}
	d := func(offset int) *trip.Date { return &trip.Date{Time: today().AddDate(0, 0, offset)} }
	route := createRoute(t, ctx, trips, other, []stopSpec{{"delhi", nil, d(5)}, {"goa", d(6), nil}}, 3)

	if err := profiles.SetWishlist(ctx, host, []string{"goa", "chandigarh"}); err != nil {
		t.Fatalf("set wishlist: %v", err)
	}
	if err := profiles.SetWishlist(ctx, host, []string{"nowhere"}); !errors.Is(err, user.ErrUnknownCity) {
		t.Fatalf("unknown city error = %v", err)
	}
	list, err := profiles.Wishlist(ctx, host)
	if err != nil || len(list) != 2 || list[0].City.ID != "goa" || list[0].UpcomingTrips != 1 {
		t.Fatalf("wishlist = %+v, err = %v; a failed save must keep the old list", list, err)
	}

	if err := profiles.SetTripHidden(ctx, host, route.ID, true); !errors.Is(err, user.ErrNotFound) {
		t.Fatalf("hiding someone else's trip = %v, want ErrNotFound", err)
	}
	if err := profiles.SetTripHidden(ctx, other, route.ID, true); err != nil {
		t.Fatalf("hide: %v", err)
	}
	if hidden, err := profiles.HiddenTrips(ctx, other); err != nil || !hidden[route.ID] {
		t.Fatalf("hidden = %v, err = %v", hidden, err)
	}

	// Postcards: the per-city limit, ownership and reports.
	key := func(i int) string {
		return fmt.Sprintf("postcards/%s/00000000-0000-0000-0000-%012d.webp", host, i)
	}
	for i := range user.MaxPostcardsPerCity {
		if err := profiles.AddPostcard(ctx, host, "jaipur", key(i), ""); err != nil {
			t.Fatalf("add postcard %d: %v", i, err)
		}
	}
	if err := profiles.AddPostcard(ctx, host, "jaipur", key(99), ""); !errors.Is(err, user.ErrPostcardLimit) {
		t.Fatalf("over the limit = %v", err)
	}
	if err := profiles.AddPostcard(ctx, host, "goa", key(0), ""); !errors.Is(err, user.ErrPostcardUsed) {
		t.Fatalf("reused upload = %v", err)
	}
	cards, err := profiles.Postcards(ctx, host)
	if err != nil || len(cards) != user.MaxPostcardsPerCity {
		t.Fatalf("postcards = %d, err = %v", len(cards), err)
	}
	card := cards[0].ID
	if _, err := profiles.PostcardKey(ctx, other, card); !errors.Is(err, user.ErrNotFound) {
		t.Fatalf("someone else's key = %v", err)
	}
	if err := profiles.ReportPostcard(ctx, host, card); !errors.Is(err, user.ErrNotFound) {
		t.Fatalf("reporting your own = %v", err)
	}
	for i := range 3 {
		var reporter string
		if err := pool.QueryRow(ctx, `INSERT INTO users (email, name) VALUES ($1, 'r') RETURNING id`,
			fmt.Sprintf("r%d@example.test", i)).Scan(&reporter); err != nil {
			t.Fatal(err)
		}
		for range 2 { // a repeat doesn't count twice
			if err := profiles.ReportPostcard(ctx, reporter, card); err != nil {
				t.Fatalf("report: %v", err)
			}
		}
		cards, err = profiles.Postcards(ctx, host)
		if err != nil || cards[0].UnderReview != (i == 2) {
			t.Fatalf("after %d reporters under_review = %v, err = %v", i+1, cards[0].UnderReview, err)
		}
	}

	// A sync that drops the profile's cities must keep them.
	if _, err := trips.SyncCities(ctx, []trip.CatalogCity{{GeonamesID: 100, Name: "Leh", SlugName: "Leh", CountryCode: "IN"}}); err != nil {
		t.Fatalf("sync cities: %v", err)
	}
	var kept int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM cities WHERE id IN ('jammu', 'chandigarh')`).Scan(&kept); err != nil || kept != 2 {
		t.Fatalf("kept %d profile cities, err = %v", kept, err)
	}
}
