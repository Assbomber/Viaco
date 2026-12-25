// Package geonames reads the GeoNames data dumps (https://download.geonames.org/export/dump/)
// that the city catalog is built from. GeoNames data is licensed CC BY 4.0.
package geonames

import (
	"bufio"
	"fmt"
	"io"
	"strconv"
	"strings"
)

// Place is one place from a GeoNames dump.
type Place struct {
	ID          int64 // geonameid
	Name        string
	ASCIIName   string
	Latitude    float64
	Longitude   float64
	FeatureCode string // e.g. PPL, PPLA, PPLC (https://www.geonames.org/export/codes.html)
	CountryCode string // ISO 3166-1 alpha-2
	Admin1Code  string // first-level division (state, province) within the country
	Population  int64
}

// Admin1Key is the key of a first-level division in Admin1 names, e.g. "IN.19".
func (p Place) Admin1Key() string { return p.CountryCode + "." + p.Admin1Code }

// excludedFeatureCodes are populated-place codes that are not destinations:
// city sections (neighbourhoods) and historical, abandoned or destroyed places.
var excludedFeatureCodes = map[string]bool{
	"PPLX": true, "PPLH": true, "PPLQ": true, "PPLW": true, "PPLCH": true,
}

// maxLineBytes fits the longest rows: alternatenames can run to 10,000 characters.
const maxLineBytes = 1 << 20

// ReadCities parses a cities dump (cities1000.txt, cities5000.txt, ...) and
// returns its places, skipping those that are not destinations.
func ReadCities(r io.Reader) ([]Place, error) {
	var places []Place
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), maxLineBytes)
	for line := 1; sc.Scan(); line++ {
		p, err := parseCity(sc.Text())
		if err != nil {
			return nil, fmt.Errorf("line %d: %w", line, err)
		}
		if excludedFeatureCodes[p.FeatureCode] {
			continue
		}
		places = append(places, p)
	}
	if err := sc.Err(); err != nil {
		return nil, fmt.Errorf("read cities: %w", err)
	}
	return places, nil
}

// parseCity parses one row of the geoname table (19 tab-separated columns).
// Its alternatenames column (4th) is not read: it has every name in every
// language with no language tag. ReadAlternateNames reads tagged names.
func parseCity(row string) (Place, error) {
	f := strings.Split(row, "\t")
	if len(f) != 19 {
		return Place{}, fmt.Errorf("want 19 columns, got %d", len(f))
	}
	id, err := strconv.ParseInt(f[0], 10, 64)
	if err != nil {
		return Place{}, fmt.Errorf("geonameid: %w", err)
	}
	lat, err := strconv.ParseFloat(f[4], 64)
	if err != nil {
		return Place{}, fmt.Errorf("latitude: %w", err)
	}
	lng, err := strconv.ParseFloat(f[5], 64)
	if err != nil {
		return Place{}, fmt.Errorf("longitude: %w", err)
	}
	var population int64
	if f[14] != "" {
		if population, err = strconv.ParseInt(f[14], 10, 64); err != nil {
			return Place{}, fmt.Errorf("population: %w", err)
		}
	}
	return Place{
		ID:          id,
		Name:        f[1],
		ASCIIName:   f[2],
		Latitude:    lat,
		Longitude:   lng,
		FeatureCode: f[7],
		CountryCode: f[8],
		Admin1Code:  f[10],
		Population:  population,
	}, nil
}

// ReadAdmin1 parses admin1CodesASCII.txt into a map from Admin1Key ("IN.19")
// to the division's name ("Karnataka").
func ReadAdmin1(r io.Reader) (map[string]string, error) {
	names := map[string]string{}
	sc := bufio.NewScanner(r)
	for line := 1; sc.Scan(); line++ {
		f := strings.Split(sc.Text(), "\t")
		if len(f) != 4 {
			return nil, fmt.Errorf("admin1 line %d: want 4 columns, got %d", line, len(f))
		}
		names[f[0]] = f[1]
	}
	if err := sc.Err(); err != nil {
		return nil, fmt.Errorf("read admin1: %w", err)
	}
	return names, nil
}

// ReadAlternateNames parses an alternate names file in the V2 format
// (alternateNamesV2.txt, or a country's alternatenames/XX.txt) and returns,
// for each place in places, its names in the given languages, in file order.
// Languages are GeoNames codes: an ISO 639 code such as "en", or a pseudo
// code such as "iata" (airport code), "abbr" or "link" (a URL).
func ReadAlternateNames(r io.Reader, languages map[string]bool, places map[int64]bool) (map[int64][]string, error) {
	names := map[int64][]string{}
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), maxLineBytes)
	for line := 1; sc.Scan(); line++ {
		// alternateNameId, geonameid, isolanguage, alternate name, isPreferredName,
		// isShortName, isColloquial, isHistoric, from, to.
		f := strings.Split(sc.Text(), "\t")
		if len(f) != 10 {
			return nil, fmt.Errorf("alternate names line %d: want 10 columns, got %d", line, len(f))
		}
		if !languages[f[2]] || f[3] == "" {
			continue
		}
		id, err := strconv.ParseInt(f[1], 10, 64)
		if err != nil {
			return nil, fmt.Errorf("alternate names line %d: geonameid: %w", line, err)
		}
		if places[id] {
			names[id] = append(names[id], f[3])
		}
	}
	if err := sc.Err(); err != nil {
		return nil, fmt.Errorf("read alternate names: %w", err)
	}
	return names, nil
}
