package user

import (
	"testing"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
)

func TestVisiblePostcards(t *testing.T) {
	all := []Postcard{
		{ID: "stamped", CityID: "goa", Key: "a"},
		{ID: "reported", CityID: "goa", Key: "b", UnderReview: true},
		{ID: "hidden-trip", CityID: "leh", Key: "c"}, // Leh left the public passport
	}
	passport := []Stamp{{City: trip.City{ID: "goa"}}}
	url := func(key string) string { return "cdn/" + key }

	public := visiblePostcards(all, passport, false, url)
	if len(public) != 1 || public[0].ID != "stamped" || public[0].URL != "cdn/a" {
		t.Errorf("public postcards = %+v, want only the stamped, unreported one", public)
	}
	if own := visiblePostcards(all, passport, true, url); len(own) != 3 {
		t.Errorf("owner sees %d postcards, want all 3", len(own))
	}
}
