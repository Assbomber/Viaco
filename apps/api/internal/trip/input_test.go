package trip

import (
	"strings"
	"testing"
)

func validInput(today Date) CreateTripInput {
	return CreateTripInput{
		OriginCityID:      "bengaluru",
		DestinationCityID: "goa",
		DepartureDate:     today.AddDays(7),
		OpenSeats:         3,
		Currency:          "INR",
		CostPerSeatMinor:  450000,
		Itinerary:         []ItineraryItemInput{{Title: "Day 1", Description: "Drive"}},
	}
}

func TestValidateAcceptsValidInput(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	in := validInput(today)
	if errs := in.Validate(today); errs != nil {
		t.Fatalf("expected no errors, got %v", errs)
	}
}

func TestValidateRejectsInvalidFields(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	cases := map[string]func(*CreateTripInput){
		"origin_city_id":      func(in *CreateTripInput) { in.OriginCityID = "" },
		"destination_city_id": func(in *CreateTripInput) { in.DestinationCityID = in.OriginCityID },
		"departure_date":      func(in *CreateTripInput) { in.DepartureDate = today.AddDays(-2) },
		"open_seats":          func(in *CreateTripInput) { in.OpenSeats = 0 },
		"currency":            func(in *CreateTripInput) { in.Currency = "XYZ" },
		"cost_per_seat_minor": func(in *CreateTripInput) { in.CostPerSeatMinor = -1 },
		"summary":             func(in *CreateTripInput) { in.Summary = strings.Repeat("a", MaxSummaryLen+1) },
		"cover_image_url":     func(in *CreateTripInput) { u := "javascript:alert(1)"; in.CoverImageURL = &u },
		"itinerary[0].title":  func(in *CreateTripInput) { in.Itinerary[0].Title = "" },
		"itinerary[0].description": func(in *CreateTripInput) {
			in.Itinerary[0].Description = strings.Repeat("a", MaxItineraryDesc+1)
		},
	}
	for field, mutate := range cases {
		t.Run(field, func(t *testing.T) {
			in := validInput(today)
			mutate(&in)
			errs := in.Validate(today)
			if _, ok := errs[field]; !ok || len(errs) != 1 {
				t.Fatalf("expected exactly an error on %q, got %v", field, errs)
			}
		})
	}
}

func TestValidateAllowsYesterdayForTimeZonesBehindUTC(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	in := validInput(today)
	in.DepartureDate = today.AddDays(-1)
	if errs := in.Validate(today); errs != nil {
		t.Fatalf("expected no errors, got %v", errs)
	}
}

func TestNormalize(t *testing.T) {
	blank := "  "
	in := CreateTripInput{
		OriginCityID:  " goa ",
		Currency:      " inr",
		Summary:       "  hello  ",
		CoverImageURL: &blank,
		Itinerary: []ItineraryItemInput{
			{Title: " Day 1 ", Description: " drive "},
			{Title: " ", Description: ""},
			{Title: "Day 2"},
		},
	}
	in.Normalize()
	if in.OriginCityID != "goa" || in.Currency != "INR" || in.Summary != "hello" {
		t.Fatalf("unexpected normalized input: %+v", in)
	}
	if in.CoverImageURL != nil {
		t.Fatalf("expected blank cover image URL to become nil")
	}
	if len(in.Itinerary) != 2 || in.Itinerary[0].Title != "Day 1" || in.Itinerary[0].Description != "drive" {
		t.Fatalf("unexpected itinerary: %+v", in.Itinerary)
	}
}

func TestEstimatedTotalIncludesHostSeat(t *testing.T) {
	if got := EstimatedTotalMinor(450000, 3); got != 1800000 {
		t.Fatalf("expected 1800000, got %d", got)
	}
}

func TestCursorRoundTrip(t *testing.T) {
	d, _ := ParseDate("2027-02-01")
	c := Cursor{DepartureDate: d, ID: "42b46aa9-0342-438d-b20e-8e3e046dfbba"}
	got, err := DecodeCursor(c.Encode())
	if err != nil || got.ID != c.ID || got.DepartureDate.String() != "2027-02-01" {
		t.Fatalf("round trip failed: %+v, %v", got, err)
	}
	for _, bad := range []string{"", "!!", "bm90LWEtY3Vyc29y"} {
		if _, err := DecodeCursor(bad); err == nil {
			t.Fatalf("expected error for cursor %q", bad)
		}
	}
}

func TestCityValidate(t *testing.T) {
	ok := City{ID: "new-york", Name: "New York", CountryCode: "US", Latitude: 40.7, Longitude: -74}
	if errs := ok.Validate(); errs != nil {
		t.Fatalf("expected valid city, got %v", errs)
	}
	bad := City{ID: "New York", CountryCode: "usa", Latitude: 91, Longitude: 181}
	if errs := bad.Validate(); len(errs) != 5 {
		t.Fatalf("expected 5 errors, got %v", errs)
	}
}
