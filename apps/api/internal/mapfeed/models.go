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
	// Travelers departing from or arriving at this city within the window.
	Travelers int `json:"travelers"`
}

// Corridor aggregates the published trips between two cities in one direction.
type Corridor struct {
	ID                string `json:"id"`
	OriginCityID      string `json:"origin_city_id"`
	DestinationCityID string `json:"destination_city_id"`
	Trips             int    `json:"trips"`
	// Travelers counts each trip's host plus its filled seats.
	Travelers      int    `json:"travelers"`
	SeatsAvailable int    `json:"seats_available"`
	NextDeparture  string `json:"next_departure"` // YYYY-MM-DD
}

// Snapshot is the response of GET /v1/map/routes.
type Snapshot struct {
	WindowDays  int        `json:"window_days"`
	GeneratedAt time.Time  `json:"generated_at"`
	Hubs        []Hub      `json:"hubs"`
	Routes      []Corridor `json:"routes"`
}
