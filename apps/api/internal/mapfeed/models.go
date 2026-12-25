package mapfeed

import "time"

// Hub is a city on the map with the traffic passing through it.
type Hub struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Region      string  `json:"region"`
	CountryCode string  `json:"country_code"`
	Latitude    float64 `json:"latitude"`
	Longitude   float64 `json:"longitude"`
	// Travelers on trips that start in, stop at or end in this city within
	// the window (each trip counted once).
	Travelers int `json:"travelers"`
}

// Corridor aggregates the legs of published trips between two cities in one
// direction. A leg is one hop between consecutive stops of a trip, so a
// multi-destination trip adds to several corridors.
type Corridor struct {
	ID                string `json:"id"`
	OriginCityID      string `json:"origin_city_id"`
	DestinationCityID string `json:"destination_city_id"`
	Trips             int    `json:"trips"`
	// Travelers counts each trip's host plus its filled seats.
	Travelers      int    `json:"travelers"`
	SeatsAvailable int    `json:"seats_available"`
	NextDeparture  string `json:"next_departure"` // YYYY-MM-DD, earliest date a trip starts this leg
}

// Snapshot is the response of GET /v1/map/routes.
type Snapshot struct {
	WindowDays  int        `json:"window_days"`
	GeneratedAt time.Time  `json:"generated_at"`
	Hubs        []Hub      `json:"hubs"`
	Routes      []Corridor `json:"routes"`
}
