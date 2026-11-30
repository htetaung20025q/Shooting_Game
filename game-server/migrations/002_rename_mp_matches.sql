-- Upgrade legacy game-server databases that created `matches` under 001 before it was renamed to `mp_matches`
-- to avoid colliding with FastAPI's `matches` table when sharing a single PostgreSQL database.

DO $$
BEGIN
  IF NOT EXISTS (
       SELECT 1
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_name = 'mp_matches'
     )
     AND EXISTS (
       SELECT 1
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'matches'
         AND column_name = 'room_id'
     ) THEN
    ALTER TABLE matches RENAME TO mp_matches;
    IF EXISTS (
         SELECT 1
         FROM pg_indexes
         WHERE schemaname = current_schema()
           AND indexname = 'ix_matches_room_id'
       )
       AND NOT EXISTS (
         SELECT 1
         FROM pg_indexes
         WHERE schemaname = current_schema()
           AND indexname = 'ix_mp_matches_room_id'
       ) THEN
      ALTER INDEX ix_matches_room_id RENAME TO ix_mp_matches_room_id;
    END IF;
    IF EXISTS (
         SELECT 1
         FROM pg_indexes
         WHERE schemaname = current_schema()
           AND indexname = 'ix_matches_ended_at_desc'
       )
       AND NOT EXISTS (
         SELECT 1
         FROM pg_indexes
         WHERE schemaname = current_schema()
           AND indexname = 'ix_mp_matches_ended_at_desc'
       ) THEN
      ALTER INDEX ix_matches_ended_at_desc RENAME TO ix_mp_matches_ended_at_desc;
    END IF;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS mp_matches (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES game_rooms(id) ON DELETE CASCADE,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('DUEL_1V1', 'TEAM_5V5')),
  winner_team VARCHAR(16) NULL CHECK (winner_team IN ('TATMADAW', 'EAO', 'DRAW') OR winner_team IS NULL),
  winner_player_id UUID NULL REFERENCES players(id) ON DELETE SET NULL,
  tatmadaw_score INTEGER NOT NULL DEFAULT 0 CHECK (tatmadaw_score >= 0),
  eao_score INTEGER NOT NULL DEFAULT 0 CHECK (eao_score >= 0),
  duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS ix_mp_matches_room_id ON mp_matches (room_id);
CREATE INDEX IF NOT EXISTS ix_mp_matches_ended_at_desc ON mp_matches (ended_at DESC);
