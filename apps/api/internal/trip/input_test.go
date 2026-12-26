package trip

import (
	"fmt"
	"strings"
	"testing"
)

// stop is a destination row arriving on arr and leaving on dep.
func stop(city string, arr, dep Date) DestinationInput {
	return DestinationInput{CityID: city, ArrivalDate: arr, DepartureDate: &dep}
}

// final is the final destination row: it has an arrival and no departure.
func final(city string, arr Date) DestinationInput {
	return DestinationInput{CityID: city, ArrivalDate: arr}
}

// validInput departs on day 0, is in Goa days 1-2, reaches Hampi (the end) on
// day 2, and lasts 4 days.
func validInput(today Date) CreateTripInput {
	dep := today.AddDays(7)
	return CreateTripInput{
		OriginCityID: "bengaluru",
		Destinations: []DestinationInput{
			stop("goa", dep.AddDays(1), dep.AddDays(2)),
			final("hampi", dep.AddDays(2)),
		},
		DepartureDate:    dep,
		DurationDays:     4,
		OpenSeats:        3,
		Currency:         "INR",
		CostPerSeatMinor: 450000,
		Summary:          "Weekend loop",
		Itinerary:        []ItineraryItemInput{{Title: "Day 1", Description: "Drive"}},
	}
}

func TestValidateAcceptsValidInput(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	in := validInput(today)
	if errs := in.Validate(today); errs != nil {
		t.Fatalf("expected no errors, got %v", errs)
	}
	if in.FinalDestination() != "hampi" || in.EndDate().String() != "2027-01-20" || in.FinalArrival().String() != "2027-01-19" {
		t.Fatalf("final destination %q, end date %s, final arrival %s", in.FinalDestination(), in.EndDate(), in.FinalArrival())
	}
}

func TestValidateAcceptsNoItinerary(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	for name, items := range map[string][]ItineraryItemInput{
		"omitted":    nil,
		"blank rows": {{Title: " ", Description: ""}},
	} {
		in := validInput(today)
		in.Itinerary = items
		in.Normalize()
		if errs := in.Validate(today); errs != nil {
			t.Errorf("%s: the itinerary is optional, got %v", name, errs)
		}
	}
}

func TestValidateRejectsInvalidFields(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	cases := map[string]func(*CreateTripInput){
		"origin_city_id": func(in *CreateTripInput) { in.OriginCityID = "" },
		"departure_date": func(in *CreateTripInput) {
			in.DepartureDate = today.AddDays(-2)
			in.Destinations[0] = stop("goa", today.AddDays(-1), today.AddDays(-1))
			in.Destinations[1] = final("hampi", today.AddDays(-1))
		},
		"destinations":            func(in *CreateTripInput) { in.Destinations = nil },
		"destinations[0].city_id": func(in *CreateTripInput) { in.Destinations[0].CityID = "" },
		"destinations[1].city_id": func(in *CreateTripInput) { in.Destinations[1].CityID = "goa" },
		"destinations[1].arrival_date": func(in *CreateTripInput) {
			in.Destinations[1].ArrivalDate = in.DepartureDate.AddDays(1) // before leaving Goa
		},
		"destinations[0].departure_date": func(in *CreateTripInput) {
			dep := in.DepartureDate
			in.Destinations[0].DepartureDate = &dep // before arriving in Goa
		},
		"destinations[1].departure_date": func(in *CreateTripInput) {
			leave := in.Destinations[1].ArrivalDate.AddDays(1)
			in.Destinations[1].DepartureDate = &leave // the final destination has none
		},
		"duration_days":       func(in *CreateTripInput) { in.DurationDays = 2 }, // reaches Hampi on day 3
		"open_seats":          func(in *CreateTripInput) { in.OpenSeats = MaxOpenSeats + 1 },
		"currency":            func(in *CreateTripInput) { in.Currency = "XYZ" },
		"cost_per_seat_minor": func(in *CreateTripInput) { in.CostPerSeatMinor = 99 }, // under ₹1
		"summary":             func(in *CreateTripInput) { in.Summary = "" },
		"cover_image_key":     func(in *CreateTripInput) { k := strings.Repeat("a", MaxCoverImageKeyLen+1); in.CoverImageKey = &k },
		"itinerary": func(in *CreateTripInput) {
			in.Itinerary = make([]ItineraryItemInput, MaxItineraryItems+1)
			for i := range in.Itinerary {
				in.Itinerary[i].Title = "Day"
			}
		},
		"itinerary[0].title": func(in *CreateTripInput) { in.Itinerary[0].Title = "" },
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

func TestValidateDestinationRules(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	sameDay := func(in *CreateTripInput, n int) {
		in.Destinations = nil
		for i := range n - 1 {
			in.Destinations = append(in.Destinations, stop(fmt.Sprintf("city-%d", i), in.DepartureDate, in.DepartureDate))
		}
		in.Destinations = append(in.Destinations, final("last-city", in.DepartureDate))
		in.DurationDays = 1
	}
	cases := []struct {
		name   string
		mutate func(*CreateTripInput)
		fields []string // none = valid
	}{
		{"one destination is a simple trip", func(in *CreateTripInput) {
			in.Destinations = []DestinationInput{final("goa", in.DepartureDate.AddDays(1))}
		}, nil},
		{"a single destination is final, so it has no departure", func(in *CreateTripInput) { in.Destinations = in.Destinations[:1] },
			[]string{"destinations[0].departure_date"}},
		{"everything on the departure day", func(in *CreateTripInput) { sameDay(in, 2) }, nil},
		{"10 destinations are fine", func(in *CreateTripInput) { sameDay(in, MaxDestinations) }, nil},
		{"at most 10 destinations", func(in *CreateTripInput) { sameDay(in, MaxDestinations+1) }, []string{"destinations"}},
		{"origin is not a destination", func(in *CreateTripInput) { in.Destinations[1].CityID = "bengaluru" }, []string{"destinations[1].city_id"}},
		{"arrival before the trip departs", func(in *CreateTripInput) {
			in.Destinations[0].ArrivalDate = in.DepartureDate.AddDays(-1)
		}, []string{"destinations[0].arrival_date"}},
		{"arrival is required", func(in *CreateTripInput) { in.Destinations[0].ArrivalDate = Date{} }, []string{"destinations[0].arrival_date"}},
		{"a stop before the final one needs a departure", func(in *CreateTripInput) { in.Destinations[0].DepartureDate = nil },
			[]string{"destinations[0].departure_date"}},
		{"arriving the day the previous stop is left is fine", func(in *CreateTripInput) {
			in.Destinations[1].ArrivalDate = *in.Destinations[0].DepartureDate
		}, nil},
		{"departure beyond the 60-day limit", func(in *CreateTripInput) {
			late := in.DepartureDate.AddDays(MaxDurationDays)
			in.Destinations[0].DepartureDate = &late
			in.Destinations[1] = final("hampi", late)
			in.DurationDays = MaxDurationDays
		}, []string{"destinations[0].departure_date", "destinations[1].arrival_date"}},
		{"arrival beyond the 60-day limit", func(in *CreateTripInput) {
			in.Destinations[1] = final("hampi", in.DepartureDate.AddDays(MaxDurationDays))
			in.DurationDays = MaxDurationDays
		}, []string{"destinations[1].arrival_date"}},
		{"duration over 60", func(in *CreateTripInput) { in.DurationDays = MaxDurationDays + 1 }, []string{"duration_days"}},
		{"trip may last past the final arrival", func(in *CreateTripInput) { in.DurationDays = 10 }, nil},
		{"JPY minimum is one yen", func(in *CreateTripInput) { in.Currency = "JPY"; in.CostPerSeatMinor = 1 }, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			in := validInput(today)
			tc.mutate(&in)
			errs := in.Validate(today)
			if len(errs) != len(tc.fields) {
				t.Fatalf("expected errors on %v, got %v", tc.fields, errs)
			}
			for _, f := range tc.fields {
				if _, ok := errs[f]; !ok {
					t.Fatalf("expected errors on %v, got %v", tc.fields, errs)
				}
			}
		})
	}
}

func TestValidateAllowsYesterdayForTimeZonesBehindUTC(t *testing.T) {
	today, _ := ParseDate("2027-01-10")
	in := validInput(today)
	in.DepartureDate = today.AddDays(-1)
	in.Destinations[0] = stop("goa", today, today)
	in.Destinations[1] = final("hampi", today)
	in.DurationDays = 2
	if errs := in.Validate(today); errs != nil {
		t.Fatalf("expected no errors, got %v", errs)
	}
}

func TestDurationDays(t *testing.T) {
	a, _ := ParseDate("2026-12-28")
	b, _ := ParseDate("2027-01-02")
	if got := DurationDays(a, b); got != 6 {
		t.Fatalf("expected 6, got %d", got)
	}
	if got := DurationDays(a, a); got != 1 {
		t.Fatalf("expected 1, got %d", got)
	}
}

func TestNormalize(t *testing.T) {
	blank := "  "
	in := CreateTripInput{
		OriginCityID:  " goa ",
		Destinations:  []DestinationInput{{CityID: " hampi "}},
		Currency:      " inr",
		Summary:       "  hello  ",
		CoverImageKey: &blank,
		Itinerary: []ItineraryItemInput{
			{Title: " Day 1 ", Description: " drive "},
			{Title: " ", Description: ""},
			{Title: "Day 2"},
		},
	}
	in.Normalize()
	if in.OriginCityID != "goa" || in.Destinations[0].CityID != "hampi" || in.Currency != "INR" || in.Summary != "hello" {
		t.Fatalf("unexpected normalized input: %+v", in)
	}
	if in.CoverImageKey != nil {
		t.Fatalf("expected blank cover image key to become nil")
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
