-- PostgreSQL Schema Migration 003: Zombie Outbreak Co-Op / City Liberation Mode
-- Adds ZOMBIE_COOP (1-4 players) room/match mode support, per-city liberation persistence,
-- and cumulative survivor statistics on player_statistics.

ALTER TABLE game_rooms DROP CONSTRAINT IF EXISTS game_rooms_mode_check;
ALTER TABLE game_rooms DROP CONSTRAINT IF EXISTS game_rooms_check;

ALTER TABLE game_rooms
  ADD CONSTRAINT game_rooms_mode_check
  CHECK (mode IN ('DUEL_1V1', 'TEAM_5V5', 'ZOMBIE_COOP'));

ALTER TABLE game_rooms
  ADD CONSTRAINT game_rooms_check
  CHECK (
    (mode = 'DUEL_1V1' AND max_players = 2) OR
    (mode = 'TEAM_5V5' AND max_players = 10) OR
    (mode = 'ZOMBIE_COOP' AND max_players = 4)
  );

ALTER TABLE mp_matches DROP CONSTRAINT IF EXISTS mp_matches_mode_check;
ALTER TABLE mp_matches
  ADD CONSTRAINT mp_matches_mode_check
  CHECK (mode IN ('DUEL_1V1', 'TEAM_5V5', 'ZOMBIE_COOP'));

ALTER TABLE player_statistics
  ADD COLUMN IF NOT EXISTS zombie_kills INTEGER NOT NULL DEFAULT 0 CHECK (zombie_kills >= 0),
  ADD COLUMN IF NOT EXISTS cities_liberated INTEGER NOT NULL DEFAULT 0 CHECK (cities_liberated >= 0),
  ADD COLUMN IF NOT EXISTS civilians_rescued INTEGER NOT NULL DEFAULT 0 CHECK (civilians_rescued >= 0);

CREATE TABLE IF NOT EXISTS zombie_city_progress (
  id UUID PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  city_id VARCHAR(32) NOT NULL,
  liberated_count INTEGER NOT NULL DEFAULT 0 CHECK (liberated_count >= 0),
  zombies_killed INTEGER NOT NULL DEFAULT 0 CHECK (zombies_killed >= 0),
  civilians_saved INTEGER NOT NULL DEFAULT 0 CHECK (civilians_saved >= 0),
  best_clear_sec INTEGER NULL CHECK (best_clear_sec IS NULL OR best_clear_sec >= 0),
  first_liberated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_liberated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_zombie_player_city UNIQUE (player_id, city_id)
);

CREATE INDEX IF NOT EXISTS ix_zombie_city_progress_player ON zombie_city_progress (player_id);
