package user

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Assbomber/Viaco/apps/api/internal/trip"
)

// Limits on the editable profile.
const (
	MaxBioLen      = 300
	MaxLanguages   = 10
	MaxLanguageLen = 30
	MaxWishlist    = 20
)

var travelStyles = []string{"road_trip", "trek", "beach", "backpacking", "city", "nature", "food", "culture", "workation", "pilgrimage"}

var paces = []string{"", "relaxed", "balanced", "packed"}

var (
	// ErrNotFound is returned when a user (or their trip) does not exist.
	ErrNotFound = errors.New("not found")
	// ErrUnknownCity is returned when a referenced city does not exist.
	ErrUnknownCity = errors.New("unknown city")
)

// Details is the body of PUT /v1/me/profile.
type Details struct {
	Bio          string   `json:"bio"`
	HomeCityID   *string  `json:"home_city_id"`
	Languages    []string `json:"languages"`
	TravelStyles []string `json:"travel_styles"`
	Pace         string   `json:"pace"`
}

// Normalize trims text and drops blank and repeated list entries.
func (d *Details) Normalize() {
	d.Bio = strings.TrimSpace(d.Bio)
	d.Languages = distinct(d.Languages)
	d.TravelStyles = distinct(d.TravelStyles)
	if d.HomeCityID != nil && *d.HomeCityID == "" {
		d.HomeCityID = nil
	}
}

// Validate returns a message per invalid field, or nil.
func (d Details) Validate() map[string]string {
	fields := map[string]string{}
	if utf8.RuneCountInString(d.Bio) > MaxBioLen {
		fields["bio"] = "must be at most " + strconv.Itoa(MaxBioLen) + " characters"
	}
	if len(d.Languages) > MaxLanguages {
		fields["languages"] = "must list at most " + strconv.Itoa(MaxLanguages)
	}
	for _, l := range d.Languages {
		if utf8.RuneCountInString(l) > MaxLanguageLen {
			fields["languages"] = "each must be at most " + strconv.Itoa(MaxLanguageLen) + " characters"
		}
	}
	for _, s := range d.TravelStyles {
		if !slices.Contains(travelStyles, s) {
			fields["travel_styles"] = "contains an unknown style"
		}
	}
	if !slices.Contains(paces, d.Pace) {
		fields["pace"] = "must be relaxed, balanced or packed"
	}
	if len(fields) == 0 {
		return nil
	}
	return fields
}

func distinct(in []string) []string {
	out := []string{}
	for _, v := range in {
		if v = strings.TrimSpace(v); v != "" && !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	return out
}

// Account is a user's stored identity and details.
type Account struct {
	ID            string     `json:"id"`
	Name          string     `json:"name"`
	AvatarURL     string     `json:"avatar_url"`
	Email         string     `json:"email,omitempty"` // own profile only
	EmailVerified bool       `json:"email_verified"`
	MemberSince   time.Time  `json:"member_since"`
	Bio           string     `json:"bio"`
	HomeCity      *trip.City `json:"home_city"`
	Languages     []string   `json:"languages"`
	TravelStyles  []string   `json:"travel_styles"`
	Pace          string     `json:"pace"`
}

// WishlistCity is a place the user wants to go next.
type WishlistCity struct {
	City trip.City `json:"city"`
	// UpcomingTrips counts other hosts' bookable trips arriving there.
	UpcomingTrips int `json:"upcoming_trips"`
}

// TripState places a hosted trip in time.
type TripState string

const (
	TripUpcoming  TripState = "upcoming"
	TripOngoing   TripState = "ongoing"
	TripCompleted TripState = "completed"
	TripCancelled TripState = "cancelled"
)

// TripSummary is a hosted or joined trip as listed on a profile.
type TripSummary struct {
	ID            string      `json:"id"`
	Hosted        bool        `json:"hosted"` // false: joined as crew
	State         TripState   `json:"state"`
	DepartureDate trip.Date   `json:"departure_date"`
	EndDate       trip.Date   `json:"end_date"`
	Cities        []trip.City `json:"cities"` // the route in travel order
	Hidden        bool        `json:"hidden"` // kept off the public profile
}

// Profile is a traveler's profile page.
type Profile struct {
	Account
	Trips    []TripSummary  `json:"trips"`
	Wishlist []WishlistCity `json:"wishlist"`
	// PostcardsEnabled is false when object storage is not configured.
	PostcardsEnabled bool       `json:"postcards_enabled"`
	Postcards        []Postcard `json:"postcards"`
	Achievements
}
