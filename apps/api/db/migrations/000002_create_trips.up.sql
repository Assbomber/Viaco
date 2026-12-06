-- Hosted routes ("Host a Live Route"): reference cities, trips and their itinerary.

-- Cities a route can start or end in: the "From City" / "To City" dropdowns and
-- the map's hub coordinates come from here. Schema only: rows are managed as data
-- (the dev seeder today, an admin API later), never by migrations.
CREATE TABLE IF NOT EXISTS cities (
    id           TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name         TEXT NOT NULL,
    region       TEXT NOT NULL DEFAULT '',
    country_code CHAR(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
    latitude     DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude    DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    is_active    BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cities_active_name
    ON cities (name) WHERE is_active;

-- A route hosted by a user. Money is stored in minor units (e.g. paise for INR)
-- to avoid floating-point rounding; the total estimate is derived, not stored.
CREATE TABLE IF NOT EXISTS trips (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    host_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    origin_city_id      TEXT NOT NULL REFERENCES cities(id),
    destination_city_id TEXT NOT NULL REFERENCES cities(id),
    departure_date      DATE NOT NULL,
    open_seats          SMALLINT NOT NULL CHECK (open_seats BETWEEN 1 AND 50),
    seats_filled        SMALLINT NOT NULL DEFAULT 0,
    currency            CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    cost_per_seat_minor BIGINT NOT NULL CHECK (cost_per_seat_minor >= 0),
    summary             TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 2000),
    cover_image_url     TEXT CHECK (cover_image_url IS NULL OR char_length(cover_image_url) <= 2048),
    status              TEXT NOT NULL DEFAULT 'published'
                        CHECK (status IN ('draft', 'published', 'cancelled', 'completed')),
    published_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT trips_distinct_cities CHECK (origin_city_id <> destination_city_id),
    CONSTRAINT trips_seats_filled_range CHECK (seats_filled BETWEEN 0 AND open_seats)
);

-- Public listing and the live map: published trips by departure date.
CREATE INDEX IF NOT EXISTS idx_trips_published_departure
    ON trips (departure_date, id) WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_trips_corridor
    ON trips (origin_city_id, destination_city_id, departure_date) WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_trips_host
    ON trips (host_id, created_at DESC);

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
