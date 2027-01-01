package user

import (
	"math"
	"slices"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
)

// Achievements are computed from the trips a user hosted or joined that have ended.
// Upcoming and cancelled trips earn nothing, so publishing alone can't level up.
type Achievements struct {
	Stats    Stats   `json:"stats"`
	Rank     Rank    `json:"rank"`
	Badges   []Badge `json:"badges"`
	Passport []Stamp `json:"passport"`
}

// Stats totals the completed trips.
type Stats struct {
	Trips      int `json:"trips"`
	Cities     int `json:"cities"`
	Regions    int `json:"regions"`
	DistanceKm int `json:"distance_km"` // straight lines between stops
	DaysOnRoad int `json:"days_on_road"`
}

// Rank is the radar rank, earned by completed trips.
type Rank struct {
	Name     string `json:"name"`
	NextName string `json:"next_name,omitempty"` // empty at the top rank
	NextAt   int    `json:"next_at,omitempty"`   // completed trips needed for it
}

// Badge is one achievement and the progress towards it.
type Badge struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Progress    int    `json:"progress"` // never above Target
	Target      int    `json:"target"`
}

// Stamp is a city in the passport.
type Stamp struct {
	City         trip.City `json:"city"`
	FirstVisited trip.Date `json:"first_visited"`
	Visits       int       `json:"visits"`
}

var ranks = []struct {
	name  string
	trips int
}{{"Scout", 0}, {"Voyager", 3}, {"Pathfinder", 8}, {"Trailblazer", 15}}

// achievements computes what trips (those userID hosted or joined) have earned.
func achievements(trips []trip.Trip, today trip.Date, userID string) Achievements {
	var (
		a          = Achievements{Passport: []Stamp{}}
		distance   float64
		longest    int // most cities after the origin on one trip
		cancelled  int // trips the user hosted and cancelled
		hostedDone int
		routes     = map[string]int{}
		regions    = map[string]bool{}
		stampIndex = map[string]int{}
	)
	done := []trip.Trip{}
	for _, t := range trips {
		switch stateOf(t, today) {
		case TripCompleted:
			done = append(done, t)
			if t.Host.ID == userID {
				hostedDone++
			}
		case TripCancelled:
			if t.Host.ID == userID {
				cancelled++
			}
		}
	}
	slices.SortStableFunc(done, func(x, y trip.Trip) int { return x.DepartureDate.Compare(y.DepartureDate.Time) })

	for _, t := range done {
		a.Stats.Trips++
		a.Stats.DaysOnRoad += trip.DurationDays(t.DepartureDate, t.EndDate)
		longest = max(longest, len(t.Stops)-1)
		routes[t.Origin.ID+">"+t.Destination.ID]++
		for i, s := range t.Stops {
			if i > 0 {
				distance += distanceKm(t.Stops[i-1].City, s.City)
			}
			if s.City.Region != "" {
				regions[s.City.CountryCode+"/"+s.City.Region] = true
			}
			if at, ok := stampIndex[s.City.ID]; ok {
				a.Passport[at].Visits++
				continue
			}
			visited := t.DepartureDate
			if s.ArrivalDate != nil {
				visited = *s.ArrivalDate
			}
			stampIndex[s.City.ID] = len(a.Passport)
			a.Passport = append(a.Passport, Stamp{City: s.City, FirstVisited: visited, Visits: 1})
		}
	}
	a.Stats.Cities = len(a.Passport)
	a.Stats.Regions = len(regions)
	a.Stats.DistanceKm = int(math.Round(distance))

	for i, r := range ranks {
		if a.Stats.Trips < r.trips {
			break
		}
		a.Rank = Rank{Name: r.name}
		if i+1 < len(ranks) {
			a.Rank.NextName, a.Rank.NextAt = ranks[i+1].name, ranks[i+1].trips
		}
	}

	mostRepeated := 0
	for _, n := range routes {
		mostRepeated = max(mostRepeated, n)
	}
	goodHost := hostedDone
	if cancelled > 0 {
		goodHost = 0
	}
	badge := func(id, name, description string, progress, target int) Badge {
		return Badge{ID: id, Name: name, Description: description, Progress: min(progress, target), Target: target}
	}
	a.Badges = []Badge{
		badge("first_route", "First Route", "Complete your first trip", a.Stats.Trips, 1),
		badge("multi_stop", "Stop Collector", "Complete a trip with 3 or more destinations", longest, 3),
		badge("road_regular", "Road Regular", "Complete the same route 3 times", mostRepeated, 3),
		badge("good_host", "Good Host", "Complete 5 trips without ever cancelling", goodHost, 5),
		badge("state_hopper", "State Hopper", "Visit 3 states or regions", a.Stats.Regions, 3),
		badge("explorer", "Explorer", "Visit 10 cities", a.Stats.Cities, 10),
		badge("long_hauler", "Long Hauler", "Travel 1,000 km", a.Stats.DistanceKm, 1000),
	}
	return a
}

func stateOf(t trip.Trip, today trip.Date) TripState {
	switch {
	case t.Status == trip.StatusCancelled:
		return TripCancelled
	case t.EndDate.Before(today.Time):
		return TripCompleted
	case t.DepartureDate.After(today.Time):
		return TripUpcoming
	default:
		return TripOngoing
	}
}

// distanceKm is the great-circle distance between two cities.
func distanceKm(a, b trip.City) float64 {
	const earthRadiusKm, rad = 6371, math.Pi / 180
	dLat := (b.Latitude - a.Latitude) * rad
	dLon := (b.Longitude - a.Longitude) * rad
	h := math.Pow(math.Sin(dLat/2), 2) +
		math.Cos(a.Latitude*rad)*math.Cos(b.Latitude*rad)*math.Pow(math.Sin(dLon/2), 2)
	return 2 * earthRadiusKm * math.Asin(math.Min(1, math.Sqrt(h)))
}
