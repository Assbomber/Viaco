package trip

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"golang.org/x/text/unicode/norm"
)

// City search limits.
const (
	MaxCitySearchLen     = 100
	DefaultCitySearchMax = 8
	MaxCitySearchResults = 20
	// fuzzyMinRunes is the shortest search that also matches misspellings;
	// trigram similarity is unreliable on shorter input, so those match by prefix only.
	fuzzyMinRunes = 3
)

// NormalizeCityName is the form city names are searched in: lower case,
// accents removed, punctuation turned into single spaces ("São Paulo" ->
// "sao paulo", "St. John's" -> "st john s"). City names and search input go
// through the same function, so they compare like for like. The result holds
// only letters, digits and spaces, so it needs no escaping inside LIKE.
func NormalizeCityName(s string) string {
	var b strings.Builder
	space := false
	for _, r := range norm.NFKD.String(s) {
		switch {
		case unicode.Is(unicode.Mn, r): // combining accent left over by NFKD
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			if space && b.Len() > 0 {
				b.WriteByte(' ')
			}
			space = false
			b.WriteRune(unicode.ToLower(r))
		default:
			space = true
		}
	}
	return b.String()
}

// searchable reports whether a normalized name is worth indexing: at least two
// characters, Latin letters only (what hosts type) and no digits (codes and
// transliteration artefacts such as "mu0bai" appear in GeoNames names).
func searchable(name string) bool {
	if utf8.RuneCountInString(name) < 2 {
		return false
	}
	for _, r := range name {
		if r == ' ' {
			continue
		}
		if !unicode.IsLetter(r) || !unicode.Is(unicode.Latin, r) {
			return false
		}
	}
	return true
}

// cityName is one searchable form of a city's name.
type cityName struct {
	search  string
	primary bool // the city's own name, not an alternate name
}

// searchNames returns the distinct searchable forms of a city's own names
// (its name and ASCII spelling) and its alternate names; a form that is both
// counts as its own name.
func searchNames(own, alternate []string) []cityName {
	out := make([]cityName, 0, len(own)+len(alternate))
	seen := make(map[string]bool, len(own)+len(alternate))
	add := func(names []string, primary bool) {
		for _, n := range names {
			key := NormalizeCityName(n)
			if seen[key] || !searchable(key) {
				continue
			}
			seen[key] = true
			out = append(out, cityName{key, primary})
		}
	}
	add(own, true)
	add(alternate, false)
	return out
}

// CatalogCity is a city from the reference catalog (GeoNames), as synced into
// the cities table.
type CatalogCity struct {
	GeonamesID  int64
	Name        string   // display name, e.g. "São Paulo"
	SlugName    string   // name the id slug is made from, e.g. "Sao Paulo"
	Names       []string // alternate names and spellings, e.g. "Bombay" for Mumbai
	Region      string   // first-level division, e.g. "Karnataka"; "" for a region itself
	CountryCode string
	Latitude    float64
	Longitude   float64
	Population  int64
}

// Slugify turns a name into a city id slug ("Sao Paulo" -> "sao-paulo").
func Slugify(name string) string {
	return strings.ReplaceAll(NormalizeCityName(name), " ", "-")
}

// assignCityIDs gives every city its id. A city that was synced before keeps
// its id (existing, by GeoNames id), so ids never change. A new city gets the
// slug of its name; if that is taken it gets the country code added
// ("hyderabad-pk"), then the region ("delhi-us-ca"), then its GeoNames id.
// Cities are handled most populous first, so the best-known place gets the
// plain slug. taken holds the ids already in use and is updated.
func assignCityIDs(cities []CatalogCity, existing map[int64]string, taken map[string]bool) []string {
	order := make([]int, len(cities))
	for i := range order {
		order[i] = i
	}
	slices.SortStableFunc(order, func(a, b int) int {
		if c := cmp.Compare(cities[b].Population, cities[a].Population); c != 0 {
			return c
		}
		return cmp.Compare(cities[a].GeonamesID, cities[b].GeonamesID)
	})

	ids := make([]string, len(cities))
	for _, i := range order {
		c := cities[i]
		if id, ok := existing[c.GeonamesID]; ok {
			ids[i] = id
			continue
		}
		base := Slugify(c.SlugName)
		if !cityIDPattern.MatchString(base) { // empty, or letters outside a-z
			base = "place"
		}
		cc := strings.ToLower(c.CountryCode)
		for _, candidate := range []string{
			base,
			base + "-" + cc,
			strings.TrimSuffix(base+"-"+cc+"-"+Slugify(c.Region), "-"),
			base + "-" + strconv.FormatInt(c.GeonamesID, 10),
		} {
			if !taken[candidate] && cityIDPattern.MatchString(candidate) {
				ids[i] = candidate
				break
			}
		}
		taken[ids[i]] = true
	}
	return ids
}

// CitySyncResult summarizes a catalog sync.
type CitySyncResult struct {
	Cities      int // cities in the catalog
	Added       int // of which new
	Removed     int // cities no longer in the catalog and used by no trip
	Deactivated int // cities no longer in the catalog but used by trips: kept, hidden from search
	Names       int // searchable names
	Skipped     int // catalog rows that failed validation
}

// SyncCities makes the cities table match the catalog in one transaction:
// new cities are added and known ones updated (matched by GeoNames id, keeping
// their id). A city missing from the catalog is deleted, unless a trip goes
// through it: then it is deactivated, so the trip keeps its city but search no
// longer offers it. Search keeps working throughout.
func (s *PostgresStore) SyncCities(ctx context.Context, catalog []CatalogCity) (CitySyncResult, error) {
	var res CitySyncResult
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return res, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// One sync at a time, so two runs can't hand out the same new id.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('viaco.sync-cities'))`); err != nil {
		return res, fmt.Errorf("lock: %w", err)
	}

	existing := map[int64]string{}
	taken := map[string]bool{}
	rows, err := tx.Query(ctx, `SELECT id, geonames_id FROM cities`)
	if err != nil {
		return res, fmt.Errorf("list cities: %w", err)
	}
	for rows.Next() {
		var (
			id  string
			gid int64
		)
		if err := rows.Scan(&id, &gid); err != nil {
			rows.Close()
			return res, fmt.Errorf("scan city: %w", err)
		}
		existing[gid] = id
		taken[id] = true
	}
	if err := rows.Err(); err != nil {
		return res, fmt.Errorf("list cities: %w", err)
	}

	ids := assignCityIDs(catalog, existing, taken)
	cityRows := make([][]any, 0, len(catalog))
	var nameRows [][]any
	for i, c := range catalog {
		city := City{ID: ids[i], Name: c.Name, Region: c.Region, CountryCode: c.CountryCode, Latitude: c.Latitude, Longitude: c.Longitude}
		names := searchNames([]string{c.Name, c.SlugName}, c.Names)
		if city.Validate() != nil || c.Population < 0 || len(names) == 0 {
			res.Skipped++
			continue
		}
		if _, ok := existing[c.GeonamesID]; !ok {
			res.Added++
		}
		cityRows = append(cityRows, []any{city.ID, c.GeonamesID, city.Name, city.Region, city.CountryCode, city.Latitude, city.Longitude, c.Population})
		for _, n := range names {
			nameRows = append(nameRows, []any{city.ID, n.search, n.primary})
		}
	}
	res.Cities, res.Names = len(cityRows), len(nameRows)

	if _, err := tx.Exec(ctx, `
		CREATE TEMP TABLE city_sync (
			id TEXT, geonames_id BIGINT, name TEXT, region TEXT, country_code TEXT,
			latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, population BIGINT
		) ON COMMIT DROP`); err != nil {
		return res, fmt.Errorf("create staging table: %w", err)
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"city_sync"},
		[]string{"id", "geonames_id", "name", "region", "country_code", "latitude", "longitude", "population"},
		pgx.CopyFromRows(cityRows)); err != nil {
		return res, fmt.Errorf("stage cities: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO cities (id, geonames_id, name, region, country_code, latitude, longitude, population)
		SELECT id, geonames_id, name, region, country_code, latitude, longitude, population FROM city_sync
		ON CONFLICT (geonames_id) DO UPDATE SET
			name = EXCLUDED.name, region = EXCLUDED.region, country_code = EXCLUDED.country_code,
			latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
			population = EXCLUDED.population, is_active = true`); err != nil {
		return res, fmt.Errorf("upsert cities: %w", err)
	}
	// Every trip's origin and destination are among its stops, so trip_stops
	// covers all trip references; profiles and wishlists keep their cities too.
	tag, err := tx.Exec(ctx, `
		DELETE FROM cities c
		WHERE NOT EXISTS (SELECT 1 FROM city_sync s WHERE s.geonames_id = c.geonames_id)
		  AND NOT EXISTS (SELECT 1 FROM trip_stops t WHERE t.city_id = c.id)
		  AND NOT EXISTS (SELECT 1 FROM user_profiles p WHERE p.home_city_id = c.id)
		  AND NOT EXISTS (SELECT 1 FROM user_wishlist_cities w WHERE w.city_id = c.id)
		  AND NOT EXISTS (SELECT 1 FROM user_postcards pc WHERE pc.city_id = c.id)`)
	if err != nil {
		return res, fmt.Errorf("remove cities: %w", err)
	}
	res.Removed = int(tag.RowsAffected())
	tag, err = tx.Exec(ctx, `
		UPDATE cities c SET is_active = false
		WHERE c.is_active AND NOT EXISTS (SELECT 1 FROM city_sync s WHERE s.geonames_id = c.geonames_id)`)
	if err != nil {
		return res, fmt.Errorf("deactivate cities: %w", err)
	}
	res.Deactivated = int(tag.RowsAffected())

	// DELETE rather than TRUNCATE: searches keep reading the old names until commit.
	if _, err := tx.Exec(ctx, `DELETE FROM city_names`); err != nil {
		return res, fmt.Errorf("clear city names: %w", err)
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"city_names"}, []string{"city_id", "search", "is_primary"},
		pgx.CopyFromRows(nameRows)); err != nil {
		return res, fmt.Errorf("insert city names: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return res, fmt.Errorf("commit tx: %w", err)
	}
	return res, nil
}

// SearchCities finds active cities by name for the city pickers. key must be
// NormalizeCityName of the input and not empty.
//
// Ranking tiers: the city's own name equal to the input, then an alternate
// name equal to it ("bombay" -> Mumbai), then own names starting with it, then
// alternate names starting with it, each most populous first; then close
// spellings, closest first ("banglore" -> Bengaluru via "Bangalore", "york" ->
// New York City). Input shorter than fuzzyMinRunes matches by prefix only.
func (s *PostgresStore) SearchCities(ctx context.Context, key string, limit int) ([]City, error) {
	match := `n.search LIKE $1 || '%'`
	if utf8.RuneCountInString(key) >= fuzzyMinRunes {
		// % is trigram similarity, <% word similarity (the input is close to a
		// word in the name); both use idx_city_names_search like the prefix match.
		match = `(n.search LIKE $1 || '%' OR n.search % $1 OR $1 <% n.search)`
	}
	rows, err := s.pool.Query(ctx, `
		SELECT c.id, c.name, c.region, c.country_code, c.latitude, c.longitude
		FROM (
			SELECT n.city_id,
			       min(CASE WHEN n.search = $1           THEN CASE WHEN n.is_primary THEN 0 ELSE 1 END
			                WHEN n.search LIKE $1 || '%' THEN CASE WHEN n.is_primary THEN 2 ELSE 3 END
			                ELSE 4 END) AS tier,
			       max(greatest(similarity(n.search, $1), word_similarity($1, n.search))) AS score
			FROM city_names n
			WHERE `+match+`
			GROUP BY n.city_id
		) m
		JOIN cities c ON c.id = m.city_id AND c.is_active
		ORDER BY m.tier, CASE WHEN m.tier = 4 THEN m.score END DESC NULLS LAST,
		         c.population DESC, c.id
		LIMIT $2
	`, key, limit)
	if err != nil {
		return nil, fmt.Errorf("search cities: %w", err)
	}
	cities, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (City, error) {
		var c City
		err := r.Scan(&c.ID, &c.Name, &c.Region, &c.CountryCode, &c.Latitude, &c.Longitude)
		return c, err
	})
	if err != nil {
		return nil, fmt.Errorf("scan cities: %w", err)
	}
	return cities, nil
}
