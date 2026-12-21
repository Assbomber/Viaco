package trip

import (
	"slices"
	"testing"
)

func TestNormalizeCityName(t *testing.T) {
	for in, want := range map[string]string{
		"São Paulo":          "sao paulo",
		"  New   York City ": "new york city",
		"St. John's":         "st john s",
		"Mumbaî":             "mumbai",
		"Frankfurt-am-Main":  "frankfurt am main",
		"50%_off":            "50 off", // LIKE wildcards never survive
		"Düsseldorf":         "dusseldorf",
		"!!!":                "",
	} {
		if got := NormalizeCityName(in); got != want {
			t.Errorf("NormalizeCityName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestSearchNames(t *testing.T) {
	got := searchNames([]string{"Mumbai", "Mumbai"}, []string{"Mumbaî", "Bombay", "BOM", "mu0bai", "Мумбаи", "M", "bombay"})
	want := []cityName{{"mumbai", true}, {"bombay", false}, {"bom", false}}
	if !slices.Equal(got, want) {
		t.Fatalf("searchNames = %v, want %v (deduped, own name first, Latin letters only, no digits, 2+ characters)", got, want)
	}
}

func TestSlugify(t *testing.T) {
	for in, want := range map[string]string{
		"Sao Paulo":         "sao-paulo",
		"Frankfurt am Main": "frankfurt-am-main",
		"St. John's":        "st-john-s",
	} {
		if got := Slugify(in); got != want {
			t.Errorf("Slugify(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAssignCityIDs(t *testing.T) {
	cities := []CatalogCity{
		{GeonamesID: 1, SlugName: "Hyderabad", CountryCode: "PK", Region: "Sindh", Population: 1_900_000},
		{GeonamesID: 2, SlugName: "Hyderabad", CountryCode: "IN", Region: "Telangana", Population: 7_000_000},
		{GeonamesID: 3, SlugName: "Delhi", CountryCode: "US", Region: "California", Population: 10_000},
		{GeonamesID: 4, SlugName: "Delhi", CountryCode: "IN", Region: "Delhi", Population: 11_000_000},
		{GeonamesID: 5, SlugName: "Delhi", CountryCode: "US", Region: "New York", Population: 3_000},
		{GeonamesID: 6, SlugName: "Delhi", CountryCode: "US", Region: "New York", Population: 1_000},
		{GeonamesID: 7, SlugName: "Mumbai", CountryCode: "IN", Population: 12_000_000},
		{GeonamesID: 8, SlugName: "東京", CountryCode: "JP", Population: 100},
	}
	// Mumbai was synced before under an older id; it keeps it.
	existing := map[int64]string{7: "bombay"}
	taken := map[string]bool{"bombay": true}

	got := assignCityIDs(cities, existing, taken)
	want := []string{
		"hyderabad-pk", "hyderabad", // the bigger city gets the plain slug
		"delhi-us", "delhi", "delhi-us-new-york", "delhi-6",
		"bombay", "place",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("assignCityIDs = %v, want %v", got, want)
	}
	for _, id := range want {
		if !taken[id] {
			t.Errorf("%q should be marked taken", id)
		}
	}

	// A second sync hands out the same ids.
	existing = map[int64]string{}
	for i, c := range cities {
		existing[c.GeonamesID] = got[i]
	}
	if again := assignCityIDs(cities, existing, map[string]bool{}); !slices.Equal(again, got) {
		t.Fatalf("ids changed on resync: %v", again)
	}
}
