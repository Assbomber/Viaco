DROP TABLE IF EXISTS chat_reports, chat_read_state, chat_messages, chat_conversations, trip_memberships;
DROP INDEX IF EXISTS idx_trips_closes_at;
ALTER TABLE trips DROP COLUMN IF EXISTS closes_at, DROP COLUMN IF EXISTS cancelled_at;
