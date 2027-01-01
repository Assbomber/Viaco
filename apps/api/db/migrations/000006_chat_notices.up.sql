-- Crew chats also hold notices written by the system, such as "the host changed
-- the dates". They are sent in the host's name.
ALTER TABLE chat_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'user'
    CHECK (kind IN ('user', 'trip_update'));
