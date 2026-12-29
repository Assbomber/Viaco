-- Traveler profiles: the editable details, dream destinations and the trips a
-- user keeps off their public profile. Ranks, badges and the city passport are
-- not stored: they are computed from trips when a profile is read.

CREATE TABLE IF NOT EXISTS user_profiles (
    user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    bio           TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 300),
    home_city_id  TEXT REFERENCES cities(id),
    languages     TEXT[] NOT NULL DEFAULT '{}',
    travel_styles TEXT[] NOT NULL DEFAULT '{}',
    pace          TEXT NOT NULL DEFAULT '' CHECK (pace IN ('', 'relaxed', 'balanced', 'packed')),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_wishlist_cities (
    user_id  UUID     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    city_id  TEXT     NOT NULL REFERENCES cities(id),
    position SMALLINT NOT NULL,
    PRIMARY KEY (user_id, city_id)
);

CREATE TABLE IF NOT EXISTS user_hidden_trips (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, trip_id)
);
