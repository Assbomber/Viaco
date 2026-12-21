// Command sync-cities loads the city catalog from GeoNames into the cities
// table: every place with a population over 1,000 (cities1000), with its
// alternate names for search, plus a few regions travellers name as
// destinations (see extraPlaces). It is safe to run again: cities keep their
// ids, changed data is updated, and cities that left the catalog (for example
// after narrowing -countries) are removed, or deactivated if trips use them.
// Run it after the first migration and whenever the catalog should change.
//
//	go run ./cmd/sync-cities                  # every country, downloaded from GeoNames
//	go run ./cmd/sync-cities -countries IN    # only these countries (comma-separated ISO codes)
//	go run ./cmd/sync-cities -data DIR        # use cities1000.zip and admin1CodesASCII.txt from DIR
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
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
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
	// maxDownload guards against a runaway response; cities1000.zip is about 11 MB.
	maxDownload = 200 << 20
)

// extraPlaces are destinations people name that GeoNames does not class as
// cities (a state, an island), so they are not in the cities dump. Values are
// copied from their GeoNames records; add more the same way.
var extraPlaces = []geonames.Place{
	{
		ID: 1271157, Name: "Goa", ASCIIName: "Goa", FeatureCode: "ADM1", CountryCode: "IN",
		Latitude: 15.33333, Longitude: 74.08333, Population: 1458545,
		AltNames: []string{"State of Goa"},
	},
	{
		ID: 1650534, Name: "Bali", ASCIIName: "Bali", FeatureCode: "ISL", CountryCode: "ID",
		Latitude: -8.33333, Longitude: 115, Population: 4225384,
		AltNames: []string{"Pulau Bali"},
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

	zipRaw, err := fetch(ctx, dataDir, citiesFile+".zip")
	if err != nil {
		return nil, err
	}
	zr, err := zip.NewReader(bytes.NewReader(zipRaw), int64(len(zipRaw)))
	if err != nil {
		return nil, fmt.Errorf("open %s.zip: %w", citiesFile, err)
	}
	f, err := zr.Open(citiesFile + ".txt")
	if err != nil {
		return nil, fmt.Errorf("open %s.txt: %w", citiesFile, err)
	}
	defer f.Close()
	places, err := geonames.ReadCities(f)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", citiesFile, err)
	}

	places = append(places, extraPlaces...)
	catalog := make([]trip.CatalogCity, 0, len(places))
	for _, p := range places {
		if countries != nil && !countries[p.CountryCode] {
			continue
		}
		region := admin1[p.Admin1Key()]
		if p.FeatureCode == "ADM1" || p.FeatureCode == "ISL" {
			region = "" // a state or island is its own region
		}
		catalog = append(catalog, trip.CatalogCity{
			GeonamesID:  p.ID,
			Name:        p.Name,
			SlugName:    p.ASCIIName,
			Names:       p.AltNames,
			Region:      region,
			CountryCode: p.CountryCode,
			Latitude:    p.Latitude,
			Longitude:   p.Longitude,
			Population:  p.Population,
		})
	}
	return catalog, nil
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
