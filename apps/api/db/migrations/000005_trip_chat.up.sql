-- Join requests, trip membership and trip chat.

-- When a trip closes: the earlier of its cancellation and the end of the day
-- after it ends (UTC, a buffer for time zones). After closes_at nothing can be
-- done on the trip and its chat is unavailable. Generated, so that the API and
-- the worker share one definition.
ALTER TABLE trips ADD COLUMN cancelled_at TIMESTAMPTZ;
UPDATE trips SET cancelled_at = updated_at WHERE status = 'cancelled';
ALTER TABLE trips ADD COLUMN closes_at TIMESTAMPTZ NOT NULL GENERATED ALWAYS AS (
    LEAST(cancelled_at, (end_date + 2)::timestamp AT TIME ZONE 'UTC')
) STORED;

-- Chat retention: conversations of long-closed trips.
CREATE INDEX idx_trips_closes_at ON trips (closes_at);

-- A traveler's relationship with a trip they do not host. The host is
-- trips.host_id and has no row. seats_filled counts the approved rows.
CREATE TABLE trip_memberships (
    trip_id      UUID        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    user_id      UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       TEXT        NOT NULL
                 CHECK (status IN ('pending', 'approved', 'declined', 'withdrawn', 'left', 'removed')),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX idx_trip_memberships_user ON trip_memberships (user_id, status);

-- One crew conversation per trip, and one private request conversation between
-- the host and each traveler who asked to join.
CREATE TABLE chat_conversations (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id      UUID        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind         TEXT        NOT NULL CHECK (kind IN ('crew', 'request')),
    requester_id UUID        REFERENCES users(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chat_conversations_requester CHECK ((kind = 'request') = (requester_id IS NOT NULL))
);
CREATE INDEX idx_chat_conversations_trip ON chat_conversations (trip_id);
CREATE UNIQUE INDEX idx_chat_conversations_crew
    ON chat_conversations (trip_id) WHERE kind = 'crew';
CREATE UNIQUE INDEX idx_chat_conversations_request
    ON chat_conversations (trip_id, requester_id) WHERE kind = 'request';
CREATE INDEX idx_chat_conversations_requester
    ON chat_conversations (requester_id) WHERE requester_id IS NOT NULL;

-- Ids increase in commit order within a conversation (writers lock the
-- conversation), so they are safe paging and read cursors. A deleted message
-- keeps its row, without its text.
CREATE TABLE chat_messages (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    conversation_id UUID        NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    sender_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_msg_id   UUID        NOT NULL,
    body            TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ,
    CONSTRAINT chat_messages_body
        CHECK (deleted_at IS NOT NULL OR char_length(body) BETWEEN 1 AND 2000),
    CONSTRAINT chat_messages_client_id UNIQUE (sender_id, client_msg_id)
);
CREATE INDEX idx_chat_messages_conversation ON chat_messages (conversation_id, id);
-- Send rate limit.
CREATE INDEX idx_chat_messages_sender ON chat_messages (sender_id, created_at);

CREATE TABLE chat_read_state (
    conversation_id      UUID   NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    user_id              UUID   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_message_id BIGINT NOT NULL,
    PRIMARY KEY (conversation_id, user_id)
);

-- Reports are purged with their message.
CREATE TABLE chat_reports (
    message_id  BIGINT      NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
    reporter_id UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (message_id, reporter_id)
);
