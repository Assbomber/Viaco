package user

import (
	"testing"
	"time"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
)

func date(month time.Month, day int) trip.Date {
	return trip.Date{Time: time.Date(2026, month, day, 0, 0, 0, 0, time.UTC)}
}

func hosted(status trip.Status, from, to trip.Date, cities ...string) trip.Trip {
	t := trip.Trip{Status: status, DepartureDate: from, EndDate: to}
	for i, id := range cities {
		t.Stops = append(t.Stops, trip.Stop{Position: i, City: trip.City{ID: id, Latitude: float64(i)}})
	}
	t.Origin, t.Destination = t.Stops[0].City, t.Stops[len(t.Stops)-1].City
	return t
}

func TestAchievementsCountOnlyEndedTrips(t *testing.T) {
	today := date(time.June, 10)
	a := achievements([]trip.Trip{
		hosted(trip.StatusPublished, date(time.May, 1), date(time.May, 2), "a", "b"),
		hosted(trip.StatusPublished, date(time.June, 1), date(time.June, 1), "b", "c"),
		hosted(trip.StatusPublished, date(time.June, 9), date(time.June, 10), "d", "e"),  // ongoing
		hosted(trip.StatusPublished, date(time.July, 1), date(time.July, 2), "f", "g"),   // upcoming
		hosted(trip.StatusCancelled, date(time.April, 1), date(time.April, 2), "h", "i"), // cancelled
	}, today, "")

	want := Stats{Trips: 2, Cities: 3, DistanceKm: 222, DaysOnRoad: 3} // one degree of latitude per leg
	if a.Stats != want {
		t.Errorf("stats = %+v, want %+v", a.Stats, want)
	}
	if len(a.Passport) != 3 || a.Passport[1].City.ID != "b" || a.Passport[1].Visits != 2 {
		t.Errorf("passport = %+v, want b visited twice", a.Passport)
	}
	for _, b := range a.Badges {
		if b.ID == "good_host" && b.Progress != 0 {
			t.Errorf("good host progress = %d after a cancellation, want 0", b.Progress)
		}
	}
}

func TestAchievementsRank(t *testing.T) {
	var trips []trip.Trip
	for range 3 {
		trips = append(trips, hosted(trip.StatusPublished, date(time.May, 1), date(time.May, 2), "a", "b"))
	}
	got := achievements(trips, date(time.June, 1), "").Rank
	want := Rank{Name: "Voyager", NextName: "Pathfinder", NextAt: 8}
	if got != want {
		t.Errorf("rank = %+v, want %+v", got, want)
	}
}
