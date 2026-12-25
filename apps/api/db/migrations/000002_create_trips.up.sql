-- Hosted routes ("Host a Live Route"): reference cities, trips, their route
-- (ordered stops) and their itinerary.

-- Trigram matching for fuzzy city search (a trusted extension shipped with Postgres).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Cities a route can start in or visit: the city pickers and the map's hub
-- coordinates come from here. Rows are reference data from GeoNames, loaded by
-- `make sync-cities` (cmd/sync-cities), not by migrations.
--   * id is a readable slug ("mumbai", "hyderabad-pk") used in URLs and trip
--     rows; it never changes once assigned.
--   * geonames_id is the source key the sync matches on.
--   * population ranks search results (bigger places first).
--   * A city that leaves the catalog is deleted, or deactivated (hidden from
--     search) if trips still go through it.
CREATE TABLE IF NOT EXISTS cities (
    id           TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    geonames_id  BIGINT NOT NULL UNIQUE,
    name         TEXT NOT NULL,
    region       TEXT NOT NULL DEFAULT '',
    country_code CHAR(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
    latitude     DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude    DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    population   BIGINT NOT NULL DEFAULT 0 CHECK (population >= 0),
    is_active    BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every name a city can be found by (its name and alternate names such as
-- "Bangalore" or "Bombay"), normalized by the API: lower case, no accents,
-- punctuation as single spaces (trip.NormalizeCityName). is_primary marks the
-- city's own name, which ranks above alternate names: "leh" finds Leh before
-- Le Havre, whose airport code is LEH.
CREATE TABLE IF NOT EXISTS city_names (
    city_id    TEXT NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
    search     TEXT NOT NULL CHECK (search <> ''),
    is_primary BOOLEAN NOT NULL,
    PRIMARY KEY (city_id, search)
);

-- City search (GET /v1/cities?q=): prefix, similarity and word-similarity matches.
CREATE INDEX IF NOT EXISTS idx_city_names_search
    ON city_names USING gin (search gin_trgm_ops);

-- A route hosted by a user.
--   * Money is in minor units (e.g. paise for INR) to avoid floating-point
--     rounding; the total estimate is derived, not stored.
--   * origin_city_id / destination_city_id are the first and last stop in
--     trip_stops (written in the same transaction): they keep simple listing
--     and filtering to one table.
--   * open_seats is bounded loosely here (1..50); the product limit lives in
--     the API (trip.MaxOpenSeats), so it can change without a migration.
--   * The cover image is an object storage key (POST /v1/uploads), not a URL:
--     the public URL is derived at read time, so the storage host or CDN can
--     change without rewriting rows, and trips can't point at arbitrary
--     third-party images.
--   * Trip length ("Trip Duration (days)") is end_date - departure_date + 1, 1..60.
CREATE TABLE IF NOT EXISTS trips (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    host_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    origin_city_id      TEXT NOT NULL REFERENCES cities(id),
    destination_city_id TEXT NOT NULL REFERENCES cities(id),
    departure_date      DATE NOT NULL,
    end_date            DATE NOT NULL,
    open_seats          SMALLINT NOT NULL CHECK (open_seats BETWEEN 1 AND 50),
    seats_filled        SMALLINT NOT NULL DEFAULT 0,
    currency            CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    cost_per_seat_minor BIGINT NOT NULL CHECK (cost_per_seat_minor >= 0),
    summary             TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
    cover_image_key     TEXT,
    status              TEXT NOT NULL DEFAULT 'published'
                        CHECK (status IN ('draft', 'published', 'cancelled', 'completed')),
    published_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT trips_distinct_cities CHECK (origin_city_id <> destination_city_id),
    CONSTRAINT trips_seats_filled_range CHECK (seats_filled BETWEEN 0 AND open_seats),
    CONSTRAINT trips_end_date_range
        CHECK (end_date >= departure_date AND end_date <= departure_date + 59),
    CONSTRAINT trips_cover_image_key_format CHECK (
        cover_image_key IS NULL
        OR cover_image_key ~ '^trip-covers/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
    )
);

-- Public listing and the live map: published trips by departure date.
CREATE INDEX IF NOT EXISTS idx_trips_published_departure
    ON trips (departure_date, id) WHERE status = 'published';

-- Listing filtered by origin and final destination (GET /v1/trips?origin=&destination=).
CREATE INDEX IF NOT EXISTS idx_trips_corridor
    ON trips (origin_city_id, destination_city_id, departure_date) WHERE status = 'published';

-- A host's own trips, newest first (GET /v1/me/trips).
CREATE INDEX IF NOT EXISTS idx_trips_host
    ON trips (host_id, created_at DESC);

-- A trip's route ("Destinations (in travel order)"): position 0 is the origin,
-- positions 1..10 are destinations, the last one is the final destination.
-- Dates are the host's tentative plan:
--   * the origin has no arrival and departs on the trip's departure_date;
--   * each destination in between has an arrival and a departure;
--   * the final destination has an arrival and no departure: the trip ends
--     there. A row can't tell whether it is the last one, so the API enforces
--     this; the checks below cover what a single row can.
-- Dates run in travel order (each arrival on or after the previous departure,
-- checked by the API), and the final arrival is on or before trips.end_date. A
-- city is visited once per trip and the route never returns to the origin.
CREATE TABLE IF NOT EXISTS trip_stops (
    trip_id        UUID     NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    position       SMALLINT NOT NULL CHECK (position BETWEEN 0 AND 10),
    city_id        TEXT     NOT NULL REFERENCES cities(id),
    arrival_date   DATE,
    departure_date DATE,
    PRIMARY KEY (trip_id, position),
    CONSTRAINT trip_stops_city_once UNIQUE (trip_id, city_id),
    CONSTRAINT trip_stops_arrival_except_origin CHECK ((position = 0) = (arrival_date IS NULL)),
    CONSTRAINT trip_stops_origin_departs CHECK (position <> 0 OR departure_date IS NOT NULL),
    CONSTRAINT trip_stops_departs_after_arrival CHECK (departure_date >= arrival_date)
);

-- Ordered day-by-day plan for a trip ("Trip Itinerary").
CREATE TABLE IF NOT EXISTS trip_itinerary_items (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    position    SMALLINT NOT NULL CHECK (position >= 0),
    title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (trip_id, position)
);

-- ---------------------------------------------------------------------------
-- Search and live map: indexes and derived tables that keep every trip read
-- proportional to the rows it returns (docs: search-feature/09).
--
-- The derived tables are a pure function of trips and trip_stops:
--   trip_segments      every (board, alight) pair of a route, except the full route
--   search_day_counts  per-day counts of bookable trips (published, seats left)
--   map_leg_days       per-day totals of published trips per leg (consecutive stops)
--   map_city_days      per-day travelers of published trips per city
-- The trip store keeps them exact in the same transaction as each trip write
-- (internal/projection). The worker rebuilds the map snapshots every minute and
-- reconciles the derived tables against trips at start-up and nightly.
-- ---------------------------------------------------------------------------

-- 1. Search: city + date ranges on the route.
CREATE INDEX IF NOT EXISTS idx_trip_stops_city_departure
    ON trip_stops (city_id, departure_date) INCLUDE (trip_id, position)
    WHERE departure_date IS NOT NULL;          -- the final destination has none
CREATE INDEX IF NOT EXISTS idx_trip_stops_city_arrival
    ON trip_stops (city_id, arrival_date) INCLUDE (trip_id, position)
    WHERE arrival_date IS NOT NULL;            -- the origin has none
CREATE INDEX IF NOT EXISTS idx_trips_host_departure
    ON trips (host_id, departure_date) WHERE status = 'published';

-- 2. Search, Overlap: board at A, alight at B later on the route. The full
--    route (origin to final destination) is Exact and is read from trips.
CREATE TABLE IF NOT EXISTS trip_segments (
    trip_id         UUID     NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    board_position  SMALLINT NOT NULL,
    alight_position SMALLINT NOT NULL,
    board_city_id   TEXT     NOT NULL REFERENCES cities(id),
    alight_city_id  TEXT     NOT NULL REFERENCES cities(id),
    board_date      DATE     NOT NULL,         -- departure from the boarding city
    PRIMARY KEY (trip_id, board_position, alight_position),
    CONSTRAINT trip_segments_forward CHECK (alight_position > board_position)
);
CREATE INDEX IF NOT EXISTS idx_trip_segments_pair
    ON trip_segments (board_city_id, alight_city_id, board_date)
    INCLUDE (trip_id, board_position, alight_position);

-- 3. Search calendar: per-day counts of bookable trips by scope, tier and currency.
--    all:  day = trip departure,           tier 0, city_id ''
--    from: day = departure from the city,  tier 1 (origin, Exact) or 2 (on the way, Overlap)
--    to:   day = arrival at the city,      tier 3 (Convergence)
--    Counters may pass through 0 inside a transaction; the writer deletes the
--    rows it brought to 0, so every stored row has trips > 0 at commit.
CREATE TABLE IF NOT EXISTS search_day_counts (
    scope                TEXT     NOT NULL CHECK (scope IN ('all', 'from', 'to')),
    city_id              TEXT     NOT NULL DEFAULT '',
    day                  DATE     NOT NULL,
    tier                 SMALLINT NOT NULL CHECK (tier BETWEEN 0 AND 3),
    currency             CHAR(3)  NOT NULL,
    trips                INTEGER  NOT NULL CHECK (trips >= 0),
    travelers            INTEGER  NOT NULL CHECK (travelers >= 0),  -- 1 + seats_filled per trip
    seats                INTEGER  NOT NULL CHECK (seats >= 0),      -- open_seats - seats_filled
    seat_price_sum_minor BIGINT   NOT NULL CHECK (seat_price_sum_minor >= 0), -- cost_per_seat_minor x seats
    PRIMARY KEY (scope, city_id, day, tier, currency)
);

-- 4. Live map: per-day totals of published trips, keyed by the trip's departure.
CREATE TABLE IF NOT EXISTS map_leg_days (
    day             DATE    NOT NULL,          -- the trip's departure (the map window)
    from_city_id    TEXT    NOT NULL REFERENCES cities(id),
    to_city_id      TEXT    NOT NULL REFERENCES cities(id),
    leg_date        DATE    NOT NULL,          -- departure from from_city_id
    trips           INTEGER NOT NULL CHECK (trips >= 0),
    travelers       INTEGER NOT NULL CHECK (travelers >= 0),
    seats_available INTEGER NOT NULL CHECK (seats_available >= 0),
    PRIMARY KEY (day, from_city_id, to_city_id, leg_date)
);
CREATE TABLE IF NOT EXISTS map_city_days (
    day       DATE    NOT NULL,
    city_id   TEXT    NOT NULL REFERENCES cities(id),
    travelers INTEGER NOT NULL CHECK (travelers >= 0),
    PRIMARY KEY (day, city_id)
);

-- 5. Live map snapshots: what GET /v1/map/routes reads for the UI's 30, 60
--    and 90-day views. Rebuilt by the worker every minute.
CREATE TABLE IF NOT EXISTS map_snapshot_legs (
    window_days     SMALLINT NOT NULL,
    from_city_id    TEXT     NOT NULL,
    to_city_id      TEXT     NOT NULL,
    trips           INTEGER  NOT NULL,
    travelers       INTEGER  NOT NULL,
    seats_available INTEGER  NOT NULL,
    next_departure  DATE     NOT NULL,
    PRIMARY KEY (window_days, from_city_id, to_city_id)
);
CREATE INDEX IF NOT EXISTS idx_map_snapshot_legs_rank
    ON map_snapshot_legs (window_days, travelers DESC, from_city_id, to_city_id);
CREATE TABLE IF NOT EXISTS map_snapshot_cities (
    window_days SMALLINT NOT NULL,
    city_id     TEXT     NOT NULL,
    travelers   INTEGER  NOT NULL,
    PRIMARY KEY (window_days, city_id)
);
CREATE TABLE IF NOT EXISTS map_snapshot_meta (
    window_days SMALLINT    PRIMARY KEY,
    as_of       DATE        NOT NULL,          -- first day of the window (UTC)
    built_at    TIMESTAMPTZ NOT NULL
);
