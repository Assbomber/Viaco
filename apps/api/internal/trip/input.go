package trip

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// Limits for hosted trips. Most are mirrored by CHECK constraints in the database.
const (
	MinOpenSeats        = 1
	MaxOpenSeats        = 8 // the DB allows up to 50, so this can grow (e.g. per travel mode) without a migration
	MinDestinations     = 1
	MaxDestinations     = 10
	MinDurationDays     = 1
	MaxDurationDays     = 60 // mirrored by trips_end_date_range
	MaxSummaryLen       = 2000
	MaxItineraryItems   = 30
	MaxItineraryTitle   = 120
	MaxItineraryDesc    = 1000
	MaxCoverImageKeyLen = 256
	MaxDepartureDaysOut = 365
	// MaxCostPerSeatMinor is a sanity cap against typos and overflow, not a business rule.
	MaxCostPerSeatMinor = 10_000_000_000
)

// departureGraceDays lets a host in a time zone behind UTC pick their local "today".
const departureGraceDays = 1

// SupportedCurrencies are the ISO 4217 codes a host can price a trip in.
var SupportedCurrencies = map[string]bool{
	"INR": true, "USD": true, "EUR": true, "GBP": true, "AED": true,
	"SGD": true, "THB": true, "JPY": true, "AUD": true, "CAD": true, "IDR": true, "NPR": true,
}

// zeroDecimalCurrencies have no minor unit (ISO 4217 exponent 0).
var zeroDecimalCurrencies = map[string]bool{"JPY": true}

// MinorUnitsPerMajor is 100 for most currencies (paise, cents), 1 for JPY.
func MinorUnitsPerMajor(currency string) int64 {
	if zeroDecimalCurrencies[currency] {
		return 1
	}
	return 100
}

var cityIDPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// CreateTripInput is the body of POST /v1/trips (the "Host a Live Route" form).
type CreateTripInput struct {
	OriginCityID string `json:"origin_city_id"`
	// Destinations in travel order; the last one is the final destination.
	Destinations     []DestinationInput   `json:"destinations"`
	DepartureDate    Date                 `json:"departure_date"`
	DurationDays     int                  `json:"duration_days"`
	OpenSeats        int                  `json:"open_seats"`
	Currency         string               `json:"currency"`
	CostPerSeatMinor int64                `json:"cost_per_seat_minor"`
	Summary          string               `json:"summary"`
	CoverImageKey    *string              `json:"cover_image_key"` // from POST /v1/uploads
	Itinerary        []ItineraryItemInput `json:"itinerary"`
}

// DestinationInput is one row of the destinations editor. The dates are the
// host's tentative plan: when the trip reaches the city and when it leaves.
// The final destination has no departure date (nil): the trip ends there, just
// as the origin has no arrival date.
type DestinationInput struct {
	CityID        string `json:"city_id"`
	ArrivalDate   Date   `json:"arrival_date"`
	DepartureDate *Date  `json:"departure_date"`
}

// ItineraryItemInput is one row of the itinerary editor.
type ItineraryItemInput struct {
	Title       string `json:"title"`
	Description string `json:"description"`
}

// FinalDestination is the last destination's city id ("" if there is none).
func (in CreateTripInput) FinalDestination() string {
	if len(in.Destinations) == 0 {
		return ""
	}
	return in.Destinations[len(in.Destinations)-1].CityID
}

// FinalArrival is when the trip reaches its final destination (zero if unknown).
func (in CreateTripInput) FinalArrival() Date {
	if len(in.Destinations) == 0 {
		return Date{}
	}
	return in.Destinations[len(in.Destinations)-1].ArrivalDate
}

// EndDate is the last day of the trip.
func (in CreateTripInput) EndDate() Date {
	return in.DepartureDate.AddDays(in.DurationDays - 1)
}

// Normalize trims free text, upper-cases the currency and drops empty
// itinerary rows (blank rows left in the editor).
func (in *CreateTripInput) Normalize() {
	in.OriginCityID = strings.TrimSpace(in.OriginCityID)
	for i := range in.Destinations {
		in.Destinations[i].CityID = strings.TrimSpace(in.Destinations[i].CityID)
	}
	in.Currency = strings.ToUpper(strings.TrimSpace(in.Currency))
	in.Summary = strings.TrimSpace(in.Summary)
	if in.CoverImageKey != nil {
		k := strings.TrimSpace(*in.CoverImageKey)
		if k == "" {
			in.CoverImageKey = nil
		} else {
			in.CoverImageKey = &k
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
// message per invalid field, or nil if the input is valid. Destination errors
// are keyed by row ("destinations[1].arrival_date") so the form can show them
// next to the right field.
func (in CreateTripInput) Validate(today Date) map[string]string {
	errs := map[string]string{}

	switch {
	case in.OriginCityID == "":
		errs["origin_city_id"] = "is required"
	case !cityIDPattern.MatchString(in.OriginCityID):
		errs["origin_city_id"] = "is not a valid city id"
	}

	departureOK := false
	switch {
	case in.DepartureDate.IsZero():
		errs["departure_date"] = "is required"
	case in.DepartureDate.Before(today.AddDays(-departureGraceDays).Time):
		errs["departure_date"] = "must not be in the past"
	case in.DepartureDate.After(today.AddDays(MaxDepartureDaysOut).Time):
		errs["departure_date"] = fmt.Sprintf("must be within %d days", MaxDepartureDaysOut)
	default:
		departureOK = true
	}

	in.validateDestinations(errs, departureOK)

	switch {
	case in.DurationDays < MinDurationDays || in.DurationDays > MaxDurationDays:
		errs["duration_days"] = fmt.Sprintf("must be between %d and %d days", MinDurationDays, MaxDurationDays)
	case departureOK:
		// The trip lasts at least until it reaches the final destination.
		if last := in.FinalArrival(); !last.IsZero() && !last.Before(in.DepartureDate.Time) {
			if need := DurationDays(in.DepartureDate, last); need <= MaxDurationDays && in.DurationDays < need {
				errs["duration_days"] = fmt.Sprintf("must be at least %d days to cover your arrival at the final destination", need)
			}
		}
	}

	if in.OpenSeats < MinOpenSeats || in.OpenSeats > MaxOpenSeats {
		errs["open_seats"] = fmt.Sprintf("must be between %d and %d", MinOpenSeats, MaxOpenSeats)
	}

	if !SupportedCurrencies[in.Currency] {
		errs["currency"] = "is not a supported currency"
	} else if in.CostPerSeatMinor < MinorUnitsPerMajor(in.Currency) || in.CostPerSeatMinor > MaxCostPerSeatMinor {
		// At least one whole unit (₹1, $1, ¥1): routes are cost-sharing, not free rides.
		errs["cost_per_seat_minor"] = "must be at least 1"
	}

	switch n := utf8.RuneCountInString(in.Summary); {
	case n == 0:
		errs["summary"] = "is required"
	case n > MaxSummaryLen:
		errs["summary"] = fmt.Sprintf("must be at most %d characters", MaxSummaryLen)
	}

	// Ownership and existence of the object are checked by the handler (upload.Verify).
	if in.CoverImageKey != nil && len(*in.CoverImageKey) > MaxCoverImageKeyLen {
		errs["cover_image_key"] = fmt.Sprintf("must be at most %d characters", MaxCoverImageKeyLen)
	}

	switch {
	case len(in.Itinerary) == 0:
		errs["itinerary"] = "must have at least 1 item"
	case len(in.Itinerary) > MaxItineraryItems:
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

// validateDestinations checks the destination rows: known-format city ids, no
// city twice (the origin included), and tentative dates in travel order (each
// arrival on or after the previous departure, each departure on or after its
// arrival), all within the trip's day limit. Every destination but the final
// one has a departure date; the final one has none.
func (in CreateTripInput) validateDestinations(errs map[string]string, departureOK bool) {
	switch {
	case len(in.Destinations) < MinDestinations:
		errs["destinations"] = fmt.Sprintf("must have at least %d destination", MinDestinations)
		return
	case len(in.Destinations) > MaxDestinations:
		errs["destinations"] = fmt.Sprintf("must have at most %d destinations", MaxDestinations)
		return
	}

	seen := map[string]bool{in.OriginCityID: true}
	// prev is the latest date so far: the trip's departure, then each stop's dates.
	prev := in.DepartureDate
	prevIsTripDeparture := true
	for i, d := range in.Destinations {
		key := fmt.Sprintf("destinations[%d]", i)
		switch {
		case d.CityID == "":
			errs[key+".city_id"] = "is required"
		case !cityIDPattern.MatchString(d.CityID):
			errs[key+".city_id"] = "is not a valid city id"
		case d.CityID == in.OriginCityID:
			errs[key+".city_id"] = "is your origin city; pick a different destination"
		case seen[d.CityID]:
			errs[key+".city_id"] = "appears more than once in the trip"
		}
		seen[d.CityID] = true

		switch {
		case d.ArrivalDate.IsZero():
			errs[key+".arrival_date"] = "is required"
		case departureOK && d.ArrivalDate.Before(prev.Time):
			if prevIsTripDeparture {
				errs[key+".arrival_date"] = "must not be before the departure date"
			} else {
				errs[key+".arrival_date"] = "must not be before leaving the previous stop"
			}
		case departureOK && DurationDays(in.DepartureDate, d.ArrivalDate) > MaxDurationDays:
			errs[key+".arrival_date"] = fmt.Sprintf("must be within %d days of the departure date", MaxDurationDays)
		}
		if !d.ArrivalDate.IsZero() {
			prev, prevIsTripDeparture = d.ArrivalDate, false
		}

		leave := d.DepartureDate
		switch {
		case i == len(in.Destinations)-1:
			if leave != nil {
				errs[key+".departure_date"] = "must be empty: the trip ends at the final destination"
			}
		case leave == nil || leave.IsZero():
			errs[key+".departure_date"] = "is required"
		case !d.ArrivalDate.IsZero() && leave.Before(d.ArrivalDate.Time):
			errs[key+".departure_date"] = "must not be before the arrival date"
		case departureOK && leave.Before(prev.Time):
			errs[key+".departure_date"] = "must not be before leaving the previous stop"
		case departureOK && DurationDays(in.DepartureDate, *leave) > MaxDurationDays:
			errs[key+".departure_date"] = fmt.Sprintf("must be within %d days of the departure date", MaxDurationDays)
		}
		if leave != nil && !leave.IsZero() {
			prev, prevIsTripDeparture = *leave, false
		}
	}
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
