package trip

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"
)

// Limits for hosted trips. Most are mirrored by CHECK constraints in the database.
const (
	MinOpenSeats        = 1
	MaxOpenSeats        = 50
	MaxSummaryLen       = 2000
	MaxItineraryItems   = 30
	MaxItineraryTitle   = 120
	MaxItineraryDesc    = 1000
	MaxCoverImageURLLen = 2048
	MaxDepartureDaysOut = 365
	// MaxCostPerSeatMinor is a sanity cap against typos and overflow, not a business rule.
	MaxCostPerSeatMinor = 10_000_000_000
)

// departureGraceDays lets a host in a time zone behind UTC pick their local "today".
const departureGraceDays = 1

// SupportedCurrencies are the ISO 4217 codes a host can price a trip in.
var SupportedCurrencies = map[string]bool{
	"INR": true, "USD": true, "EUR": true, "GBP": true, "AED": true,
	"SGD": true, "THB": true, "JPY": true, "AUD": true, "IDR": true, "NPR": true,
}

var cityIDPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// CreateTripInput is the body of POST /v1/trips (the "Host a Live Route" form).
type CreateTripInput struct {
	OriginCityID      string               `json:"origin_city_id"`
	DestinationCityID string               `json:"destination_city_id"`
	DepartureDate     Date                 `json:"departure_date"`
	OpenSeats         int                  `json:"open_seats"`
	Currency          string               `json:"currency"`
	CostPerSeatMinor  int64                `json:"cost_per_seat_minor"`
	Summary           string               `json:"summary"`
	CoverImageURL     *string              `json:"cover_image_url"`
	Itinerary         []ItineraryItemInput `json:"itinerary"`
}

// ItineraryItemInput is one row of the itinerary editor.
type ItineraryItemInput struct {
	Title       string `json:"title"`
	Description string `json:"description"`
}

// Normalize trims free text, upper-cases the currency and drops empty
// itinerary rows (blank rows left in the editor).
func (in *CreateTripInput) Normalize() {
	in.OriginCityID = strings.TrimSpace(in.OriginCityID)
	in.DestinationCityID = strings.TrimSpace(in.DestinationCityID)
	in.Currency = strings.ToUpper(strings.TrimSpace(in.Currency))
	in.Summary = strings.TrimSpace(in.Summary)
	if in.CoverImageURL != nil {
		u := strings.TrimSpace(*in.CoverImageURL)
		if u == "" {
			in.CoverImageURL = nil
		} else {
			in.CoverImageURL = &u
		}
	}
	items := in.Itinerary[:0]
	for _, it := range in.Itinerary {
		it.Title = strings.TrimSpace(it.Title)
		it.Description = strings.TrimSpace(it.Description)
		if it.Title == "" && it.Description == "" {
			continue
		}
		items = append(items, it)
	}
	in.Itinerary = items
}

// Validate checks the (normalized) input against today's date and returns a
// message per invalid field, or nil if the input is valid.
func (in CreateTripInput) Validate(today Date) map[string]string {
	errs := map[string]string{}

	switch {
	case in.OriginCityID == "":
		errs["origin_city_id"] = "is required"
	case !cityIDPattern.MatchString(in.OriginCityID):
		errs["origin_city_id"] = "is not a valid city id"
	}
	switch {
	case in.DestinationCityID == "":
		errs["destination_city_id"] = "is required"
	case !cityIDPattern.MatchString(in.DestinationCityID):
		errs["destination_city_id"] = "is not a valid city id"
	case in.DestinationCityID == in.OriginCityID:
		errs["destination_city_id"] = "must differ from the origin city"
	}

	switch {
	case in.DepartureDate.IsZero():
		errs["departure_date"] = "is required"
	case in.DepartureDate.Before(today.AddDays(-departureGraceDays).Time):
		errs["departure_date"] = "must not be in the past"
	case in.DepartureDate.After(today.AddDays(MaxDepartureDaysOut).Time):
		errs["departure_date"] = fmt.Sprintf("must be within %d days", MaxDepartureDaysOut)
	}

	if in.OpenSeats < MinOpenSeats || in.OpenSeats > MaxOpenSeats {
		errs["open_seats"] = fmt.Sprintf("must be between %d and %d", MinOpenSeats, MaxOpenSeats)
	}

	if !SupportedCurrencies[in.Currency] {
		errs["currency"] = "is not a supported currency"
	}
	if in.CostPerSeatMinor < 0 || in.CostPerSeatMinor > MaxCostPerSeatMinor {
		errs["cost_per_seat_minor"] = "is out of range"
	}

	if utf8.RuneCountInString(in.Summary) > MaxSummaryLen {
		errs["summary"] = fmt.Sprintf("must be at most %d characters", MaxSummaryLen)
	}

	if in.CoverImageURL != nil {
		if msg := validateImageURL(*in.CoverImageURL); msg != "" {
			errs["cover_image_url"] = msg
		}
	}

	if len(in.Itinerary) > MaxItineraryItems {
		errs["itinerary"] = fmt.Sprintf("must have at most %d items", MaxItineraryItems)
	}
	for i, it := range in.Itinerary {
		key := fmt.Sprintf("itinerary[%d]", i)
		switch n := utf8.RuneCountInString(it.Title); {
		case n == 0:
			errs[key+".title"] = "is required"
		case n > MaxItineraryTitle:
			errs[key+".title"] = fmt.Sprintf("must be at most %d characters", MaxItineraryTitle)
		}
		if utf8.RuneCountInString(it.Description) > MaxItineraryDesc {
			errs[key+".description"] = fmt.Sprintf("must be at most %d characters", MaxItineraryDesc)
		}
	}

	if len(errs) == 0 {
		return nil
	}
	return errs
}

// validateImageURL accepts absolute http(s) URLs. Image upload (signed URLs to
// object storage) will produce these; the API never fetches them.
func validateImageURL(raw string) string {
	if len(raw) > MaxCoverImageURLLen {
		return fmt.Sprintf("must be at most %d characters", MaxCoverImageURLLen)
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return "must be an absolute http(s) URL"
	}
	return ""
}

var countryCodePattern = regexp.MustCompile(`^[A-Z]{2}$`)

// Validate checks a city before it is stored and returns a message per invalid field.
func (c City) Validate() map[string]string {
	errs := map[string]string{}
	if !cityIDPattern.MatchString(c.ID) {
		errs["id"] = "must be a lowercase slug, e.g. new-york"
	}
	if strings.TrimSpace(c.Name) == "" {
		errs["name"] = "is required"
	}
	if !countryCodePattern.MatchString(c.CountryCode) {
		errs["country_code"] = "must be an ISO 3166-1 alpha-2 code"
	}
	if c.Latitude < -90 || c.Latitude > 90 {
		errs["latitude"] = "must be between -90 and 90"
	}
	if c.Longitude < -180 || c.Longitude > 180 {
		errs["longitude"] = "must be between -180 and 180"
	}
	if len(errs) == 0 {
		return nil
	}
	return errs
}
