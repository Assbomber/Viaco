package trip

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

// MatchType describes how a trip matched a search query, ranked best first.
type MatchType string

const (
	MatchExact       MatchType = "exact"
	MatchOverlap     MatchType = "overlap"
	MatchConvergence MatchType = "convergence"
)

// SearchMode identifies which search query was executed.
type SearchMode string

const (
	ModeOriginDestination SearchMode = "origin_destination"
	ModeOriginOnly        SearchMode = "origin_only"
	ModeDestinationOnly   SearchMode = "destination_only"
)

var matchTypeByPriority = map[int]MatchType{
	1: MatchExact,
	2: MatchOverlap,
	3: MatchConvergence,
}

// SearchStop is where a traveller boards or alights on a matched trip.
type SearchStop struct {
	City City `json:"city"`
	Date Date `json:"date"`
}

// TripMatch is one search result: a published, bookable trip plus how it matched.
type TripMatch struct {
	Trip
	MatchType MatchType   `json:"match_type"`
	JoinAt    *SearchStop `json:"join_at"`
	LeaveAt   *SearchStop `json:"leave_at"`
}

// SearchResponse is the JSON body returned by GET /v1/trips/search.
type SearchResponse struct {
	Mode         SearchMode  `json:"mode"`
	Date         *Date       `json:"date,omitempty"`
	TotalMatches int64       `json:"total_matches"`
	Data         []TripMatch `json:"data"`
	NextCursor   string      `json:"next_cursor,omitempty"`
}

// SearchResult is returned by Store.SearchTrips before cursor slicing and presentation.
type SearchResult struct {
	Mode    SearchMode
	Total   int64
	Matches []TripMatch
}

// SearchFilter specifies a trip search request. At least one of OriginCityID or
// DestinationCityID must be set. When Date is nil ("any date"), upcoming trips
// from MinDate onward are matched; when Date is set, exact date matching runs.
type SearchFilter struct {
	OriginCityID      string
	DestinationCityID string
	Date              *Date // nil = any upcoming date (>= MinDate)
	MinDate           Date  // lower bound when Date is nil (typically yesterday UTC)
	Limit             int
	After             *SearchCursor
}

// Mode returns the search mode implied by which city IDs are set.
func (f SearchFilter) Mode() SearchMode {
	switch {
	case f.OriginCityID != "" && f.DestinationCityID != "":
		return ModeOriginDestination
	case f.OriginCityID != "":
		return ModeOriginOnly
	default:
		return ModeDestinationOnly
	}
}

// SearchCursor is the keyset position of the last match on the previous page,
// matching ORDER BY (priority, departure_date, id).
type SearchCursor struct {
	Priority      int
	DepartureDate Date
	ID            string
}

// Encode returns the opaque, URL-safe form of the search cursor.
func (c SearchCursor) Encode() string {
	raw := strconv.Itoa(c.Priority) + "|" + c.DepartureDate.String() + "|" + c.ID
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

// DecodeSearchCursor parses a cursor produced by SearchCursor.Encode.
func DecodeSearchCursor(s string) (SearchCursor, error) {
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return SearchCursor{}, errors.New("invalid cursor")
	}
	parts := strings.Split(string(raw), "|")
	if len(parts) != 3 {
		return SearchCursor{}, errors.New("invalid cursor")
	}
	priority, err := strconv.Atoi(parts[0])
	if err != nil || priority < 1 || priority > 3 {
		return SearchCursor{}, errors.New("invalid cursor")
	}
	d, err := ParseDate(parts[1])
	if err != nil {
		return SearchCursor{}, errors.New("invalid cursor")
	}
	if !isUUID(parts[2]) {
		return SearchCursor{}, errors.New("invalid cursor")
	}
	return SearchCursor{Priority: priority, DepartureDate: d, ID: parts[2]}, nil
}

// Search matching rules (ported from the multi-stop matching POC onto Viaco's schema):
//   - Only bookable trips match: status = 'published' AND open_seats > seats_filled.
//   - origin_destination:
//       1 exact       : direct 2-stop route origin -> destination (ds.position = 1) (trips, idx_trips_corridor)
//       2 overlap     : multi-stop origin -> ... -> destination (ds.position > 1) OR forward sub-route (trip_segments, idx_trip_segments_pair)
//       3 convergence : arrives at destination (trip_stops, idx_trip_stops_city_arrival)
//   - origin_only:
//       1 exact       : origin stop (position = 0) departing on date (trip_stops, idx_trip_stops_city_departure)
//       2 overlap     : waypoint stop (position > 0) departing on date (trip_stops, idx_trip_stops_city_departure)
//   - destination_only:
//       2 overlap     : waypoint stop arriving on date (trip_stops, idx_trip_stops_city_arrival)
//       3 convergence : final destination arriving on date (trip_stops, idx_trip_stops_city_arrival)
//
// DISTINCT ON (trip_id) keeps each trip once under its best (lowest priority) match.
// A trip can visit any city at most once (UNIQUE (trip_id, city_id) on trip_stops),
// so each candidate rule produces at most one row per trip.

func buildSearchCandidates(f SearchFilter) (string, []any) {
	// When Date is set: exact equality (`= $N::date`).
	// When Date is nil ("any date"): upcoming dates (`>= $N::date`).
	op := ">="
	targetDate := f.MinDate.Time
	if f.Date != nil {
		op = "="
		targetDate = f.Date.Time
	}

	switch f.Mode() {
	case ModeOriginDestination:
		sql := `
	SELECT t.id AS trip_id,
	       CASE WHEN ds.position = 1 THEN 1::smallint ELSE 2::smallint END AS priority,
	       t.departure_date,
	       0::smallint AS join_position,
	       ds.position AS alight_position
	FROM trips t
	JOIN trip_stops ds ON ds.trip_id = t.id AND ds.city_id = t.destination_city_id
	WHERE t.origin_city_id = $1
	  AND t.destination_city_id = $2
	  AND t.departure_date ` + op + ` $3::date
	  AND t.status = 'published'
	  AND t.open_seats > t.seats_filled
	UNION ALL
	SELECT seg.trip_id,
	       2::smallint AS priority,
	       t.departure_date,
	       seg.board_position AS join_position,
	       seg.alight_position AS alight_position
	FROM trip_segments seg
	JOIN trips t ON t.id = seg.trip_id
	WHERE seg.board_city_id = $1
	  AND seg.alight_city_id = $2
	  AND seg.board_date ` + op + ` $3::date
	  AND t.status = 'published'
	  AND t.open_seats > t.seats_filled
	UNION ALL
	SELECT s.trip_id,
	       3::smallint AS priority,
	       t.departure_date,
	       NULL::smallint AS join_position,
	       s.position AS alight_position
	FROM trip_stops s
	JOIN trips t ON t.id = s.trip_id
	WHERE s.city_id = $2
	  AND s.arrival_date ` + op + ` $3::date
	  AND t.status = 'published'
	  AND t.open_seats > t.seats_filled`
		return sql, []any{f.OriginCityID, f.DestinationCityID, targetDate}

	case ModeOriginOnly:
		sql := `
	SELECT s.trip_id,
	       CASE WHEN s.position = 0 THEN 1::smallint ELSE 2::smallint END AS priority,
	       t.departure_date,
	       s.position AS join_position,
	       NULL::smallint AS alight_position
	FROM trip_stops s
	JOIN trips t ON t.id = s.trip_id
	WHERE s.city_id = $1
	  AND s.departure_date ` + op + ` $2::date
	  AND t.status = 'published'
	  AND t.open_seats > t.seats_filled`
		return sql, []any{f.OriginCityID, targetDate}

	default:
		sql := `
	SELECT s.trip_id,
	       CASE WHEN s.city_id = t.destination_city_id THEN 3::smallint ELSE 2::smallint END AS priority,
	       t.departure_date,
	       NULL::smallint AS join_position,
	       s.position AS alight_position
	FROM trip_stops s
	JOIN trips t ON t.id = s.trip_id
	WHERE s.city_id = $1
	  AND s.arrival_date ` + op + ` $2::date
	  AND t.status = 'published'
	  AND t.open_seats > t.seats_filled`
		return sql, []any{f.DestinationCityID, targetDate}
	}
}

type rawSearchMeta struct {
	priority  int
	joinPos   *int
	alightPos *int
}

// SearchTrips runs the 3-mode trip matching query against PostgreSQL.
func (s *PostgresStore) SearchTrips(ctx context.Context, f SearchFilter) (SearchResult, error) {
	mode := f.Mode()
	candidates, args := buildSearchCandidates(f)
	candidateArgs := slices.Clone(args) // preserved for the empty-page count query below

	pageWhere := ""
	if f.After != nil {
		pArg := len(args) + 1
		dArg := len(args) + 2
		idArg := len(args) + 3
		args = append(args, f.After.Priority, f.After.DepartureDate.Time, f.After.ID)
		pageWhere = fmt.Sprintf("WHERE (b.priority, b.departure_date, b.trip_id) > ($%d::smallint, $%d::date, $%d::uuid)", pArg, dArg, idArg)
	}
	limitArg := len(args) + 1
	args = append(args, f.Limit)

	cte := `
		WITH candidates AS (` + candidates + `),
		best AS (
			SELECT DISTINCT ON (c.trip_id)
			       c.trip_id, c.priority, c.departure_date, c.join_position, c.alight_position
			FROM candidates c
			ORDER BY c.trip_id, c.priority, c.join_position NULLS LAST, c.alight_position NULLS LAST
		)`

	query := cte + `,
		totals AS (SELECT count(*)::bigint AS total_matches FROM best),
		page AS (
			SELECT b.* FROM best b
			` + pageWhere + `
			ORDER BY b.priority, b.departure_date, b.trip_id
			LIMIT $` + strconv.Itoa(limitArg) + `
		)
		SELECT tot.total_matches, p.priority, p.join_position, p.alight_position, ` + tripColumns + `
		FROM page p
		CROSS JOIN totals tot
		JOIN trips  t ON t.id = p.trip_id
		JOIN users  u ON u.id = t.host_id
		JOIN cities o ON o.id = t.origin_city_id
		JOIN cities d ON d.id = t.destination_city_id
		ORDER BY p.priority, p.departure_date, p.trip_id`

	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return SearchResult{}, fmt.Errorf("search trips (%s): %w", mode, err)
	}
	defer rows.Close()

	var (
		total int64
		trips []Trip
		metas []rawSearchMeta
	)
	for rows.Next() {
		var (
			rowTotal  int64
			priority  int16
			joinPos   *int16
			alightPos *int16
			t         Trip
		)
		if err := rows.Scan(
			&rowTotal, &priority, &joinPos, &alightPos,
			&t.ID, &t.DepartureDate.Time, &t.EndDate.Time, &t.OpenSeats, &t.SeatsFilled, &t.Currency, &t.CostPerSeatMinor,
			&t.Summary, &t.CoverImageKey, &t.Status, &t.PublishedAt, &t.CreatedAt, &t.UpdatedAt, &t.ClosesAt,
			&t.Host.ID, &t.Host.Name, &t.Host.AvatarURL,
			&t.Origin.ID, &t.Origin.Name, &t.Origin.Region, &t.Origin.CountryCode, &t.Origin.Latitude, &t.Origin.Longitude,
			&t.Destination.ID, &t.Destination.Name, &t.Destination.Region, &t.Destination.CountryCode,
			&t.Destination.Latitude, &t.Destination.Longitude,
		); err != nil {
			return SearchResult{}, fmt.Errorf("scan search result: %w", err)
		}
		t.fillDerived()
		total = rowTotal
		m := rawSearchMeta{priority: int(priority)}
		if joinPos != nil {
			v := int(*joinPos)
			m.joinPos = &v
		}
		if alightPos != nil {
			v := int(*alightPos)
			m.alightPos = &v
		}
		trips = append(trips, t)
		metas = append(metas, m)
	}
	if err := rows.Err(); err != nil {
		return SearchResult{}, fmt.Errorf("search trips (%s): %w", mode, err)
	}

	// If a cursor landed past the final row, fetch the true match count so
	// total_matches stays consistent with earlier pages.
	if len(trips) == 0 && f.After != nil {
		countQuery := cte + ` SELECT count(*)::bigint FROM best`
		if err := s.pool.QueryRow(ctx, countQuery, candidateArgs...).Scan(&total); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return SearchResult{}, fmt.Errorf("count search matches (%s): %w", mode, err)
		}
	}

	if err := s.attachStops(ctx, trips); err != nil {
		return SearchResult{}, err
	}

	matches := make([]TripMatch, len(trips))
	for i, t := range trips {
		meta := metas[i]
		m := TripMatch{
			Trip:      t,
			MatchType: matchTypeByPriority[meta.priority],
		}
		if meta.joinPos != nil {
			if st, ok := findStop(t.Stops, *meta.joinPos); ok && st.DepartureDate != nil {
				m.JoinAt = &SearchStop{City: st.City, Date: *st.DepartureDate}
			}
		}
		if meta.alightPos != nil {
			if st, ok := findStop(t.Stops, *meta.alightPos); ok && st.ArrivalDate != nil {
				m.LeaveAt = &SearchStop{City: st.City, Date: *st.ArrivalDate}
			}
		}
		matches[i] = m
	}

	return SearchResult{
		Mode:    mode,
		Total:   total,
		Matches: matches,
	}, nil
}

func findStop(stops []Stop, position int) (Stop, bool) {
	for _, s := range stops {
		if s.Position == position {
			return s, true
		}
	}
	return Stop{}, false
}

// matchPriority returns the numeric sort priority for a MatchType (1 exact, 2 overlap, 3 convergence).
func matchPriority(mt MatchType) int {
	switch mt {
	case MatchExact:
		return 1
	case MatchOverlap:
		return 2
	default:
		return 3
	}
}
