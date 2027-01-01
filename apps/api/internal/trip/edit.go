package trip

import (
	"fmt"
	"slices"
	"strings"
)

// UpdateTripInput is the body of PUT /v1/trips/:id: the whole trip, as on
// creation.
type UpdateTripInput struct {
	CreateTripInput
	// KeepCoverImage leaves the current cover in place. Clients only know its
	// URL, not its key, so they can't send it back in cover_image_key.
	KeepCoverImage bool `json:"keep_cover_image"`
}

// InvalidError reports why an edit is not allowed, field by field.
type InvalidError struct{ Fields map[string]string }

func (e *InvalidError) Error() string { return "validation failed" }

const lockedAfterDeparture = "can't be changed after the trip has departed"

// ValidateEdit checks a normalized edit of current against today's date and
// returns a message per invalid field, or nil.
//
// Before departure anything may change. After it, only the summary, itinerary,
// cover, the stops not yet reached and the end date may change.
func (in UpdateTripInput) ValidateEdit(current Trip, today Date) map[string]string {
	departed := current.DepartureDate.Before(today.Time)
	asOf := today
	if departed {
		// The departure is rightly in the past: validate as of that day.
		asOf = current.DepartureDate
	}
	errs := in.Validate(asOf)
	if errs == nil {
		errs = map[string]string{}
	}
	if in.OpenSeats < current.SeatsFilled {
		errs["open_seats"] = fmt.Sprintf("must be at least %d: that many travelers have joined", current.SeatsFilled)
	}
	if departed {
		in.validateDeparted(current, today, errs)
	}
	if len(errs) == 0 {
		return nil
	}
	return errs
}

func (in UpdateTripInput) validateDeparted(current Trip, today Date, errs map[string]string) {
	lock := func(changed bool, field string) {
		if changed {
			errs[field] = lockedAfterDeparture
		}
	}
	lock(in.OriginCityID != current.Origin.ID, "origin_city_id")
	lock(!in.DepartureDate.Equal(current.DepartureDate.Time), "departure_date")
	lock(in.Currency != current.Currency, "currency")
	lock(in.CostPerSeatMinor != current.CostPerSeatMinor, "cost_per_seat_minor")
	lock(in.OpenSeats != current.OpenSeats, "open_seats")

	old := current.Stops[1:] // the origin is checked above
	const notPast = "must not be in the past"
	for i, stop := range old {
		if reached(stop, today) && i >= len(in.Destinations) {
			errs["destinations"] = "stops already reached can't be removed"
		}
	}
	for i, d := range in.Destinations {
		key := fmt.Sprintf("destinations[%d]", i)
		var before *Stop
		if i < len(old) {
			before = &old[i]
		}
		if before != nil && reached(*before, today) {
			if d.CityID != before.City.ID {
				errs[key+".city_id"] = lockedAfterDeparture
			}
			if !d.ArrivalDate.Equal(before.ArrivalDate.Time) {
				errs[key+".arrival_date"] = lockedAfterDeparture
			}
		} else if d.ArrivalDate.Before(today.Time) {
			errs[key+".arrival_date"] = notPast
		}

		switch {
		case before != nil && before.DepartureDate != nil && before.DepartureDate.Before(today.Time):
			if d.DepartureDate == nil || !d.DepartureDate.Equal(before.DepartureDate.Time) {
				errs[key+".departure_date"] = lockedAfterDeparture
			}
		case d.DepartureDate != nil && d.DepartureDate.Before(today.Time):
			errs[key+".departure_date"] = notPast
		}
	}
	if end := in.EndDate(); !end.Equal(current.EndDate.Time) && end.Before(today.Time) {
		errs["duration_days"] = "the trip can't end in the past"
	}
}

func reached(s Stop, today Date) bool {
	return s.ArrivalDate != nil && !s.ArrivalDate.After(today.Time)
}

// describeChanges says what differs between two versions of a trip, in the
// words of the notice sent to the crew. Empty means nothing changed.
func describeChanges(before, after Trip) []string {
	const day = "2 Jan"
	var changes []string
	add := func(changed bool, text string) {
		if changed {
			changes = append(changes, text)
		}
	}
	names := func(t Trip) string {
		list := make([]string, len(t.Stops))
		for i, s := range t.Stops {
			list[i] = s.City.Name
		}
		return strings.Join(list, " → ")
	}
	sameCity := func(a, b Stop) bool { return a.City.ID == b.City.ID }
	sameDate := func(a, b *Date) bool {
		return a == b || (a != nil && b != nil && a.Equal(b.Time))
	}
	sameStopDates := func(a, b Stop) bool {
		return sameDate(a.ArrivalDate, b.ArrivalDate) && sameDate(a.DepartureDate, b.DepartureDate)
	}

	datesChanged := !before.DepartureDate.Equal(after.DepartureDate.Time) || !before.EndDate.Equal(after.EndDate.Time)
	add(datesChanged, fmt.Sprintf("the dates are now %s – %s", after.DepartureDate.Format(day), after.EndDate.Format(day)))
	if !slices.EqualFunc(before.Stops, after.Stops, sameCity) {
		add(true, "the route is now "+names(after))
	} else {
		add(!datesChanged && !slices.EqualFunc(before.Stops, after.Stops, sameStopDates), "the stop dates changed")
	}
	add(before.Currency != after.Currency || before.CostPerSeatMinor != after.CostPerSeatMinor, "the cost per seat changed")
	add(before.OpenSeats != after.OpenSeats, fmt.Sprintf("the trip now has %d seats", after.OpenSeats))
	add(before.Summary != after.Summary, "the summary changed")
	add(!slices.Equal(before.Itinerary, after.Itinerary), "the itinerary changed")
	add(!equalKeys(before.CoverImageKey, after.CoverImageKey), "the cover photo changed")
	return changes
}

func equalKeys(a, b *string) bool {
	return a == b || (a != nil && b != nil && *a == *b)
}
