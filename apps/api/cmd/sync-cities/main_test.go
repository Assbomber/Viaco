package main

import (
	"maps"
	"testing"
)

func TestParseCountries(t *testing.T) {
	got, err := parseCountries(" in, NP ")
	if err != nil || !maps.Equal(got, map[string]bool{"IN": true, "NP": true}) {
		t.Fatalf("parseCountries = %v, %v", got, err)
	}
	if got, err := parseCountries(""); got != nil || err != nil {
		t.Fatalf("empty list should mean every country, got %v, %v", got, err)
	}
	for _, bad := range []string{"IND", "I", "IN,,NP", "1N"} {
		if _, err := parseCountries(bad); err == nil {
			t.Errorf("parseCountries(%q): want an error", bad)
		}
	}
}
