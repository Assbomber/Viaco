package trip

import (
	"slices"
	"testing"
)

func testDate(day int) Date {
	d, _ := ParseDate("2027-01-01")
	return d.AddDays(day - 1)
}

// editFixture is a trip departing 5 Jan: Delhi -> Jaipur (5th to 7th) -> Goa
// (arriving 9th), with one traveler joined, and an edit that changes nothing.
func editFixture() (Trip, UpdateTripInput) {
	date := func(day int) *Date { d := testDate(day); return &d }
	stop := func(id string, arrive, leave *Date) Stop {
		return Stop{City: City{ID: id, Name: id}, ArrivalDate: arrive, DepartureDate: leave}
	}
	current := Trip{
		Origin:        City{ID: "delhi"},
		Stops:         []Stop{stop("delhi", nil, date(5)), stop("jaipur", date(5), date(7)), stop("goa", date(9), nil)},
		DepartureDate: testDate(5), EndDate: testDate(9),
		OpenSeats: 3, SeatsFilled: 1, Currency: "INR", CostPerSeatMinor: 1000, Summary: "s",
	}
	return current, UpdateTripInput{CreateTripInput: CreateTripInput{
		OriginCityID: "delhi",
		Destinations: []DestinationInput{
			{CityID: "jaipur", ArrivalDate: testDate(5), DepartureDate: date(7)},
			{CityID: "goa", ArrivalDate: testDate(9)},
		},
		DepartureDate: testDate(5), DurationDays: 5, OpenSeats: 3, Currency: "INR", CostPerSeatMinor: 1000, Summary: "s",
	}}
}

func TestValidateEdit(t *testing.T) {
	before, during := testDate(1), testDate(6) // today, relative to the departure on the 5th
	cases := []struct {
		name  string
		today Date
		edit  func(*UpdateTripInput)
		field string // "" when the edit is allowed
	}{
		{"change the cost before departure", before, func(in *UpdateTripInput) { in.CostPerSeatMinor = 2000 }, ""},
		{"fewer seats than joined", before, func(in *UpdateTripInput) { in.OpenSeats = 0 }, "open_seats"},
		{"unchanged after departure", during, func(*UpdateTripInput) {}, ""},
		{"summary after departure", during, func(in *UpdateTripInput) { in.Summary = "new" }, ""},
		{"cost after departure", during, func(in *UpdateTripInput) { in.CostPerSeatMinor = 2000 }, "cost_per_seat_minor"},
		{"departure after departure", during, func(in *UpdateTripInput) { in.DepartureDate = testDate(8) }, "departure_date"},
		{"city already reached", during, func(in *UpdateTripInput) { in.Destinations[0].CityID = "pune" }, "destinations[0].city_id"},
		{"later city", during, func(in *UpdateTripInput) { in.Destinations[1].CityID = "pune" }, ""},
		{"longer stay at the current stop", during, func(in *UpdateTripInput) {
			d := testDate(8)
			in.Destinations[0].DepartureDate = &d
		}, ""},
		{"later end date", during, func(in *UpdateTripInput) { in.DurationDays = 7 }, ""},
		{"later stop moved into the past", testDate(8), func(in *UpdateTripInput) {
			in.Destinations[1].ArrivalDate = testDate(7)
		}, "destinations[1].arrival_date"},
		{"end in the past", testDate(10), func(in *UpdateTripInput) { in.DurationDays = 4 }, "duration_days"},
		{"text only on the day after the end", testDate(10), func(in *UpdateTripInput) { in.Summary = "thanks" }, ""},
	}
	for _, tc := range cases {
		current, in := editFixture()
		tc.edit(&in)
		errs := in.ValidateEdit(current, tc.today)
		if tc.field == "" && errs != nil {
			t.Errorf("%s: refused: %v", tc.name, errs)
		}
		if tc.field != "" && errs[tc.field] == "" {
			t.Errorf("%s: errors = %v, want one for %s", tc.name, errs, tc.field)
		}
	}
}

func TestDescribeChanges(t *testing.T) {
	before, _ := editFixture()
	if got := describeChanges(before, before); len(got) != 0 {
		t.Fatalf("no change described as %v", got)
	}
	after := before
	after.EndDate = testDate(10)
	after.CostPerSeatMinor = 2000
	after.Stops = []Stop{before.Stops[0], before.Stops[2]}
	want := []string{"the dates are now 5 Jan – 10 Jan", "the route is now delhi → goa", "the cost per seat changed"}
	if got := describeChanges(before, after); !slices.Equal(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}
