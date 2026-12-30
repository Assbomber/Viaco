package trip

import (
	"context"
	"fmt"
)

const (
	maxCalendarSpanDays = 62
)

// CalendarScope describes which search_day_counts rows back a calendar query.
type CalendarScope string

const (
	CalendarScopeAll  CalendarScope = "all"
	CalendarScopeFrom CalendarScope = "from"
	CalendarScopeTo   CalendarScope = "to"
	CalendarScopeBoth CalendarScope = "both"
)

// CalendarFilter selects a date window (inclusive) and optional origin/destination
// city IDs for GET /v1/trips/calendar.
type CalendarFilter struct {
	OriginCityID      string
	DestinationCityID string
	From              Date
	To                Date
}

// Scope returns the calendar scope implied by which city IDs are set.
func (f CalendarFilter) Scope() CalendarScope {
	switch {
	case f.OriginCityID != "" && f.DestinationCityID != "":
		return CalendarScopeBoth
	case f.OriginCityID != "":
		return CalendarScopeFrom
	case f.DestinationCityID != "":
		return CalendarScopeTo
	default:
		return CalendarScopeAll
	}
}

// CalendarTierCount holds bookable trip counts aggregated from search_day_counts.
type CalendarTierCount struct {
	Trips     int `json:"trips"`
	Travelers int `json:"travelers"`
	Seats     int `json:"seats"`
}

// CalendarTiers splits a day's counts into the three search match tiers.
type CalendarTiers struct {
	Exact       CalendarTierCount `json:"exact"`
	Overlap     CalendarTierCount `json:"overlap"`
	Convergence CalendarTierCount `json:"convergence"`
}

// CalendarDay is one day with at least one bookable trip in search_day_counts.
type CalendarDay struct {
	Date        Date          `json:"date"`
	Trips       int           `json:"trips"`
	Travelers   int           `json:"travelers"`
	Seats       int           `json:"seats"`
	PrimaryTier MatchType     `json:"primary_tier"`
	Tiers       CalendarTiers `json:"tiers"`
}

// CalendarResponse is the JSON body returned by GET /v1/trips/calendar.
type CalendarResponse struct {
	From  Date          `json:"from"`
	To    Date          `json:"to"`
	Scope CalendarScope `json:"scope"`
	Days  []CalendarDay `json:"days"`
}

// SearchCalendar reads per-day bookable trip/traveler/seat counts directly from
// the pre-aggregated search_day_counts table using its primary key range scan:
//
//   - all:  scope='all', city_id=” (tier 0 -> exact)
//   - from: scope='from', city_id=origin (tier 1 -> exact, tier 2 -> overlap)
//   - to:   scope='to', city_id=destination (tier 3 -> convergence)
//   - both: union of 'from' (tiers 1, 2) and 'to' (tier 3). The headline
//     trips/travelers/seats prefer 'from' when present on that day so a single
//     trip departing and arriving the same day is never double-counted.
func (s *PostgresStore) SearchCalendar(ctx context.Context, f CalendarFilter) ([]CalendarDay, error) {
	scope := f.Scope()

	var (
		query string
		args  []any
	)
	switch scope {
	case CalendarScopeAll:
		query = `
			SELECT day, tier,
			       sum(trips)::int AS trips,
			       sum(travelers)::int AS travelers,
			       sum(seats)::int AS seats
			FROM search_day_counts
			WHERE scope = 'all' AND city_id = '' AND day BETWEEN $1::date AND $2::date
			GROUP BY day, tier
			ORDER BY day, tier`
		args = []any{f.From.Time, f.To.Time}
	case CalendarScopeFrom:
		query = `
			SELECT day, tier,
			       sum(trips)::int AS trips,
			       sum(travelers)::int AS travelers,
			       sum(seats)::int AS seats
			FROM search_day_counts
			WHERE scope = 'from' AND city_id = $1 AND day BETWEEN $2::date AND $3::date
			GROUP BY day, tier
			ORDER BY day, tier`
		args = []any{f.OriginCityID, f.From.Time, f.To.Time}
	case CalendarScopeTo:
		query = `
			SELECT day, tier,
			       sum(trips)::int AS trips,
			       sum(travelers)::int AS travelers,
			       sum(seats)::int AS seats
			FROM search_day_counts
			WHERE scope = 'to' AND city_id = $1 AND day BETWEEN $2::date AND $3::date
			GROUP BY day, tier
			ORDER BY day, tier`
		args = []any{f.DestinationCityID, f.From.Time, f.To.Time}
	default:
		query = `
			SELECT day, tier,
			       sum(trips)::int AS trips,
			       sum(travelers)::int AS travelers,
			       sum(seats)::int AS seats
			FROM search_day_counts
			WHERE ((scope = 'from' AND city_id = $1) OR (scope = 'to' AND city_id = $2))
			  AND day BETWEEN $3::date AND $4::date
			GROUP BY day, tier
			ORDER BY day, tier`
		args = []any{f.OriginCityID, f.DestinationCityID, f.From.Time, f.To.Time}
	}

	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("search calendar (%s): %w", scope, err)
	}
	defer rows.Close()

	var days []CalendarDay
	for rows.Next() {
		var (
			d         Date
			tier      int16
			trips     int
			travelers int
			seats     int
		)
		if err := rows.Scan(&d.Time, &tier, &trips, &travelers, &seats); err != nil {
			return nil, fmt.Errorf("scan search calendar row: %w", err)
		}
		if len(days) == 0 || !days[len(days)-1].Date.Equal(d.Time) {
			days = append(days, CalendarDay{Date: d})
		}
		cur := &days[len(days)-1]
		switch tier {
		case 0, 1:
			cur.Tiers.Exact.Trips += trips
			cur.Tiers.Exact.Travelers += travelers
			cur.Tiers.Exact.Seats += seats
		case 2:
			cur.Tiers.Overlap.Trips += trips
			cur.Tiers.Overlap.Travelers += travelers
			cur.Tiers.Overlap.Seats += seats
		case 3:
			cur.Tiers.Convergence.Trips += trips
			cur.Tiers.Convergence.Travelers += travelers
			cur.Tiers.Convergence.Seats += seats
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("search calendar (%s): %w", scope, err)
	}

	for i := range days {
		finalizeCalendarDay(&days[i], scope)
	}
	if days == nil {
		days = []CalendarDay{}
	}
	return days, nil
}

func finalizeCalendarDay(d *CalendarDay, scope CalendarScope) {
	ex, ov, cv := d.Tiers.Exact, d.Tiers.Overlap, d.Tiers.Convergence
	switch {
	case ex.Trips > 0:
		d.PrimaryTier = MatchExact
	case ov.Trips > 0:
		d.PrimaryTier = MatchOverlap
	default:
		d.PrimaryTier = MatchConvergence
	}

	if scope == CalendarScopeBoth && (ex.Trips > 0 || ov.Trips > 0) {
		d.Trips = ex.Trips + ov.Trips
		d.Travelers = ex.Travelers + ov.Travelers
		d.Seats = ex.Seats + ov.Seats
		return
	}
	d.Trips = ex.Trips + ov.Trips + cv.Trips
	d.Travelers = ex.Travelers + ov.Travelers + cv.Travelers
	d.Seats = ex.Seats + ov.Seats + cv.Seats
}
