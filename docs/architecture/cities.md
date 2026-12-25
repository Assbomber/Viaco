# Cities: catalog and search

Cities come from [GeoNames](https://www.geonames.org/) (CC BY 4.0) and live in our own Postgres. A sync command loads them, and a fuzzy search endpoint feeds the city pickers. There is no third-party service at runtime, no API key and no cost.

## Loading the catalog

```bash
make sync-cities                    # India only (the default for now): ~7k cities
make sync-cities COUNTRIES=IN,NP    # several countries (ISO 3166-1 alpha-2, comma-separated)
make sync-cities COUNTRIES=         # every country: ~162k cities, ~20 s
```

`cmd/sync-cities` downloads `cities1000.zip`, `admin1CodesASCII.txt` and the alternate names (`alternatenames/IN.zip` for each country in `COUNTRIES`, or `alternateNamesV2.zip` for every country) from GeoNames. To use files already on disk, run `go run ./cmd/sync-cities -data DIR` with the same layout. It runs the migrations first, so it works on an empty database.

**Run it after setting up a database, and again whenever the catalog should change.** Re-running is safe:

- Cities are matched by `geonames_id`, so they **keep their `id`** and only their data is updated.
- A city that is no longer in the catalog (for example after narrowing `COUNTRIES`) is **deleted**. If a trip goes through it, it is **deactivated** instead: the trip keeps its city, but search no longer offers it.
- Everything happens in **one transaction**. Searches keep working while it runs.
- If `COUNTRIES` matches nothing, it refuses to run, so a typo can't empty the table.

What gets loaded:

- **Places:** populated places with over 1,000 people, without city sections or historical places.
- **Hand-picked regions:** a few places travellers name as destinations, such as Goa (a state), are listed in `extraPlaces` in `cmd/sync-cities`.
- **Names:** each place's own name plus its English names, current and former ("Bombay", "Bangalore", "Darjeeling"), normalized into `city_names`. They come from GeoNames' language-tagged alternate names (`alternatenames/XX.zip` per country, or `alternateNamesV2.zip` for every country); names in other languages and airport codes are left out.

## City ids

Ids are readable slugs used in URLs and trip rows, and **they never change once given**:

1. The slug of the place's ASCII name (`bengaluru`, `sao-paulo`).
2. If that's taken, the country code is added (`hyderabad-pk`).
3. Then the region (`delhi-us-new-york`).
4. Then the GeoNames id.

Places are handled most populous first, so the best-known place gets the plain slug.

## Search: `GET /v1/cities?q=banglore&limit=8`

- **Normalization:** input and names go through `trip.NormalizeCityName`: lower case, accents removed, punctuation turned into single spaces. So "São Paulo!" matches "sao paulo".
- **Matching** (`trip.PostgresStore.SearchCities`): prefix match, trigram similarity (`pg_trgm` `%`) and word similarity (`<%`), all using one GIN index on `city_names.search`. Input under 3 characters uses the prefix match only.
- **Ranking tiers**, each tier ordered by population:
  1. the city's own name equals the input;
  2. an alternate name equals it;
  3. an own name starts with it;
  4. an alternate name starts with it;
  5. close spellings, closest first.

  Examples: "leh" gives Leh, then Lehragaga. "banglore", "bombay" and "darjeeling" find Bengaluru, Mumbai and Darjiling.
- **Responses** are cacheable for an hour.
- **Known limitation:** population is not travel fame. "manali" lists Manali, Tamil Nadu (a Chennai suburb, id `manali`) above the hill station in Himachal Pradesh (`manali-in`). Results show the state, so the host can still tell them apart.

## Web

`apps/web/src/features/trips/components/CityPicker.tsx` is the searchable city field (a WAI-ARIA combobox) used in Host a Route.

- It searches from 2 characters, after a 200 ms pause, and cancels stale requests.
- Each result reads "Name · Region, Country".
- It credits GeoNames, as the CC BY 4.0 licence requires.

## Code

| Path | What |
|---|---|
| `apps/api/internal/geonames` | Parses the GeoNames dump files |
| `apps/api/internal/trip/cities.go` | Normalization, id assignment, `SyncCities`, `SearchCities` |
| `apps/api/cmd/sync-cities` | The sync command: download, country filter, hand-picked regions |
| `apps/api/db/migrations/000002_create_trips.up.sql` | `cities`, `city_names`, the trigram index |
