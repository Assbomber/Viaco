-- Postcards: photos a traveler shares from a city stamped in their passport.
-- The image is an object storage key (POST /v1/uploads), not a URL.
CREATE TABLE IF NOT EXISTS user_postcards (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    city_id    TEXT NOT NULL REFERENCES cities(id),
    image_key  TEXT NOT NULL UNIQUE
               CHECK (image_key ~ '^postcards/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
    caption    TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 140),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_postcards_user ON user_postcards (user_id, created_at);

-- One report per person; enough of them hide a postcard from the public.
CREATE TABLE IF NOT EXISTS postcard_reports (
    postcard_id UUID NOT NULL REFERENCES user_postcards(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (postcard_id, reporter_id)
);
