package trip

import (
	"errors"
	"time"
)

// Status is the lifecycle state of a trip.
type Status string

const (
	StatusDraft     Status = "draft"
	StatusPublished Status = "published"
	StatusCancelled Status = "cancelled"
	StatusCompleted Status = "completed"
)

var (
	// ErrNotFound is returned when a trip does not exist (or is not visible).
	ErrNotFound = errors.New("trip not found")
	// ErrForbidden is returned when a user acts on a trip they do not host.
	ErrForbidden = errors.New("not the host of this trip")
	// ErrNotCancellable is returned when cancelling a trip that is not published.
	ErrNotCancellable = errors.New("only published trips can be cancelled")
)

// UnknownCityError is returned by the store when a referenced city does not exist.
type UnknownCityError struct {
	Field string // "origin_city_id" or "destination_city_id"
}

func (e *UnknownCityError) Error() string { return "unknown city in " + e.Field }

// City is a place a route can start or end in.
type City struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Region      string  `json:"region"`
	CountryCode string  `json:"country_code"`
	Latitude    float64 `json:"latitude"`
	Longitude   float64 `json:"longitude"`
}

// Host is the public profile of a trip's host.
type Host struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
}

// ItineraryItem is one step of a trip's plan, in display order.
type ItineraryItem struct {
	Position    int    `json:"position"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

// Trip is a route hosted by a user. Money is in minor units of Currency
// (e.g. paise for INR).
type Trip struct {
	ID               string          `json:"id"`
	Host             Host            `json:"host"`
	Origin           City            `json:"origin"`
	Destination      City            `json:"destination"`
	DepartureDate    Date            `json:"departure_date"`
	OpenSeats        int             `json:"open_seats"`
	SeatsFilled      int             `json:"seats_filled"`
	SeatsAvailable   int             `json:"seats_available"`
	Currency         string          `json:"currency"`
	CostPerSeatMinor int64           `json:"cost_per_seat_minor"`
	EstTotalMinor    int64           `json:"estimated_total_minor"`
	Summary          string          `json:"summary"`
	CoverImageURL    *string         `json:"cover_image_url"`
	Status           Status          `json:"status"`
	Itinerary        []ItineraryItem `json:"itinerary,omitempty"` // detail responses only
	PublishedAt      *time.Time      `json:"published_at"`
	CreatedAt        time.Time       `json:"created_at"`
	UpdatedAt        time.Time       `json:"updated_at"`
}

// fillDerived sets the fields computed from stored columns.
func (t *Trip) fillDerived() {
	t.SeatsAvailable = t.OpenSeats - t.SeatsFilled
	t.EstTotalMinor = EstimatedTotalMinor(t.CostPerSeatMinor, t.OpenSeats)
}

// EstimatedTotalMinor is the trip's total estimated cost: the per-seat split
// times every seat, the host's included.
func EstimatedTotalMinor(costPerSeatMinor int64, openSeats int) int64 {
	return costPerSeatMinor * int64(openSeats+1)
}

// ListFilter narrows and pages the public trip listing.
type ListFilter struct {
	OriginCityID      string
	DestinationCityID string
	DepartureFrom     Date // inclusive
	DepartureTo       *Date
	Limit             int
	After             *Cursor
}
