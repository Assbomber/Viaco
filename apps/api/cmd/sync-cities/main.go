// Command sync-cities loads the city catalog from GeoNames into the cities
// table: every place with a population over 1,000 (cities1000), with its
// English names for search (searchLanguages), plus a few regions travellers
// name as destinations (see extraPlaces). It is safe to run again: cities
// keep their ids, changed data is updated, and cities that left the catalog
// (for example after narrowing -countries) are removed, or deactivated if
// trips use them.
// Run it after the first migration and whenever the catalog should change.
//
//	go run ./cmd/sync-cities                  # every country, downloaded from GeoNames
//	go run ./cmd/sync-cities -countries IN    # only these countries (comma-separated ISO codes)
//	go run ./cmd/sync-cities -data DIR        # read the files below from DIR instead of downloading them
//
// Files: cities1000.zip, admin1CodesASCII.txt, and the alternate names:
// alternatenames/XX.zip per country with -countries, else alternateNamesV2.zip.
//
// GeoNames data is licensed CC BY 4.0 (https://www.geonames.org/).
package main

import (
	"archive/zip"
	"bytes"
	"context"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/Assbomber/Viaco/apps/api/db"
	"github.com/Assbomber/Viaco/apps/api/internal/geonames"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/config"
	"github.com/Assbomber/Viaco/apps/api/internal/platform/database"
	"github.com/Assbomber/Viaco/apps/api/internal/trip"
)

const (
	defaultSource = "https://download.geonames.org/export/dump"
	citiesFile    = "cities1000" // .zip holding .txt
	admin1File    = "admin1CodesASCII.txt"
	// maxDownload guards against a runaway response. The largest file,
	// alternateNamesV2.zip (every country), is about 200 MB; cities1000.zip is
	// about 11 MB and a country's alternate names a few MB.
	maxDownload = 400 << 20
)

// extraPlaces are destinations people name that GeoNames does not class as
// cities (a state, an island), so they are not in the cities dump. Values are
// copied from their GeoNames records; add more the same way.
var extraPlaces = []geonames.Place{
	{
		ID: 1271157, Name: "Goa", ASCIIName: "Goa", FeatureCode: "ADM1", CountryCode: "IN",
		Latitude: 15.33333, Longitude: 74.08333, Population: 1458545,
	},
	{
		ID: 1650534, Name: "Bali", ASCIIName: "Bali", FeatureCode: "ISL", CountryCode: "ID",
		Latitude: -8.33333, Longitude: 115, Population: 4225384,
	},
}

var countryCode = regexp.MustCompile(`^[A-Z]{2}$`)

func main() {
	dataDir := flag.String("data", "", "read the GeoNames files from this directory instead of downloading them")
	countriesFlag := flag.String("countries", "", "comma-separated ISO 3166-1 alpha-2 codes to load, e.g. IN,NP (default: every country)")
	flag.Parse()

	countries, err := parseCountries(*countriesFlag)
	if err == nil {
		err = run(*dataDir, countries)
	}
	if err != nil {
		slog.Error("sync cities failed", "err", err)
		os.Exit(1)
	}
}

// parseCountries turns "in, np" into {IN, NP}; empty means every country (nil).
func parseCountries(list string) (map[string]bool, error) {
	if strings.TrimSpace(list) == "" {
		return nil, nil
	}
	countries := map[string]bool{}
	for _, c := range strings.Split(list, ",") {
		c = strings.ToUpper(strings.TrimSpace(c))
		if !countryCode.MatchString(c) {
			return nil, fmt.Errorf("-countries: %q is not an ISO 3166-1 alpha-2 code", c)
		}
		countries[c] = true
	}
	return countries, nil
}

func run(dataDir string, countries map[string]bool) error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}
	if cfg.Database.URL == "" {
		return fmt.Errorf("DATABASE_URL not set")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	catalog, err := loadCatalog(ctx, dataDir, countries)
	if err != nil {
		return err
	}
	if len(catalog) == 0 {
		// Syncing nothing would remove every city: almost certainly a typo in -countries.
		return fmt.Errorf("no places match -countries; nothing synced")
	}
	slog.Info("catalog loaded", "places", len(catalog))

	pool, err := database.Connect(ctx, cfg.Database)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()
	if err := database.Migrate(ctx, pool, db.Migrations); err != nil {
		return fmt.Errorf("run migrations: %w", err)
	}

	start := time.Now()
	res, err := trip.NewPostgresStore(pool).SyncCities(ctx, catalog)
	if err != nil {
		return err
	}
	slog.Info("cities synced",
		"cities", res.Cities, "added", res.Added, "removed", res.Removed, "deactivated", res.Deactivated,
		"names", res.Names, "skipped", res.Skipped, "took", time.Since(start).Round(time.Millisecond))
	return nil
}

// loadCatalog reads the GeoNames files and turns them into catalog cities,
// keeping only the given countries (all when countries is nil).
func loadCatalog(ctx context.Context, dataDir string, countries map[string]bool) ([]trip.CatalogCity, error) {
	admin1Raw, err := fetch(ctx, dataDir, admin1File)
	if err != nil {
		return nil, err
	}
	admin1, err := geonames.ReadAdmin1(bytes.NewReader(admin1Raw))
	if err != nil {
		return nil, err
	}

	citiesTxt, err := fetchZipped(ctx, dataDir, citiesFile+".zip", citiesFile+".txt")
	if err != nil {
		return nil, err
	}
	all, err := geonames.ReadCities(citiesTxt)
	citiesTxt.Close()
	if err != nil {
		return nil, fmt.Errorf("%s: %w", citiesFile, err)
	}

	var places []geonames.Place
	ids := map[int64]bool{}
	for _, p := range append(all, extraPlaces...) {
		if countries != nil && !countries[p.CountryCode] {
			continue
		}
		places = append(places, p)
		ids[p.ID] = true
	}

	altNames, err := loadAlternateNames(ctx, dataDir, countries, ids)
	if err != nil {
		return nil, err
	}

	catalog := make([]trip.CatalogCity, 0, len(places))
	for _, p := range places {
		region := admin1[p.Admin1Key()]
		if p.FeatureCode == "ADM1" || p.FeatureCode == "ISL" {
			region = "" // a state or island is its own region
		}
		catalog = append(catalog, trip.CatalogCity{
			GeonamesID:  p.ID,
			Name:        p.Name,
			SlugName:    p.ASCIIName,
			Names:       altNames[p.ID],
			Region:      region,
			CountryCode: p.CountryCode,
			Latitude:    p.Latitude,
			Longitude:   p.Longitude,
			Population:  p.Population,
		})
	}
	return catalog, nil
}

// searchLanguages are the alternate names a city is searchable by, besides
// its own name: English names, current and former ("Bombay" for Mumbai,
// "Darjeeling" for Darjiling). Names in other languages and their
// romanisations are left out, and so are airport codes ("iata"): travellers
// type the English name, and the search already forgives typos.
var searchLanguages = map[string]bool{"en": true}

// loadAlternateNames reads the search names (searchLanguages) of the places
// in ids: from each country's alternate names file, or from the file for
// every country when countries is nil.
func loadAlternateNames(ctx context.Context, dataDir string, countries map[string]bool, ids map[int64]bool) (map[int64][]string, error) {
	files := [][2]string{{"alternateNamesV2.zip", "alternateNamesV2.txt"}}
	if countries != nil {
		files = files[:0]
		for _, c := range slices.Sorted(maps.Keys(countries)) {
			files = append(files, [2]string{"alternatenames/" + c + ".zip", c + ".txt"})
		}
	}
	names := map[int64][]string{}
	for _, f := range files {
		txt, err := fetchZipped(ctx, dataDir, f[0], f[1])
		if err != nil {
			return nil, err
		}
		got, err := geonames.ReadAlternateNames(txt, searchLanguages, ids)
		txt.Close()
		if err != nil {
			return nil, fmt.Errorf("%s: %w", f[0], err)
		}
		maps.Copy(names, got) // countries never share a place
	}
	return names, nil
}

// fetchZipped fetches a zip file (see fetch) and opens the named file in it,
// uncompressed as it is read (the alternate names of every country are about
// 700 MB uncompressed). The caller closes it.
func fetchZipped(ctx context.Context, dataDir, zipName, member string) (io.ReadCloser, error) {
	raw, err := fetch(ctx, dataDir, zipName)
	if err != nil {
		return nil, err
	}
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", zipName, err)
	}
	f, err := zr.Open(member)
	if err != nil {
		return nil, fmt.Errorf("open %s in %s: %w", member, zipName, err)
	}
	return f, nil
}

// fetch reads name from dataDir, or downloads it from GeoNames when dataDir is "".
func fetch(ctx context.Context, dataDir, name string) ([]byte, error) {
	if dataDir != "" {
		b, err := os.ReadFile(filepath.Join(dataDir, name))
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", name, err)
		}
		return b, nil
	}

	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	url := defaultSource + "/" + name
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "viaco-sync-cities")
	slog.Info("downloading", "url", url)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("download %s: %w", name, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("download %s: %s", name, resp.Status)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, maxDownload+1))
	if err != nil {
		return nil, fmt.Errorf("download %s: %w", name, err)
	}
	if len(b) > maxDownload {
		return nil, fmt.Errorf("download %s: larger than %d bytes", name, maxDownload)
	}
	return b, nil
}
