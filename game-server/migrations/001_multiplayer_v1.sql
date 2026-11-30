-- PostgreSQL Schema for VANGUARD: Private Online Multiplayer V1.0
-- Bridges cleanly with existing `users` table (UUID identity) when present without duplicating identities.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY,
  legacy_user_id VARCHAR(36) UNIQUE NULL,
  username VARCHAR(32) NOT NULL UNIQUE,
  callsign VARCHAR(24) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_players_legacy_user_id ON players (legacy_user_id);
CREATE INDEX IF NOT EXISTS ix_players_callsign ON players (callsign);

CREATE TABLE IF NOT EXISTS game_rooms (
  id UUID PRIMARY KEY,
  -- Security Rule: NEVER store plain room codes in PostgreSQL; store HMAC-SHA256 hex digest only.
  room_code_hash CHAR(64) NOT NULL UNIQUE,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('DUEL_1V1', 'TEAM_5V5')),
  max_players SMALLINT NOT NULL CHECK (
    (mode = 'DUEL_1V1' AND max_players = 2) OR
    (mode = 'TEAM_5V5' AND max_players = 10)
  ),
  host_player_id UUID NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  status VARCHAR(16) NOT NULL CHECK (status IN ('LOBBY', 'COUNTDOWN', 'IN_PROGRESS', 'ENDED', 'CLOSED')),
  config_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS ix_game_rooms_status_mode ON game_rooms (status, mode);
CREATE INDEX IF NOT EXISTS ix_game_rooms_host_player_id ON game_rooms (host_player_id);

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

CREATE TABLE IF NOT EXISTS match_players (
  id UUID PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES mp_matches(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  team VARCHAR(16) NOT NULL CHECK (team IN ('TATMADAW', 'EAO')),
  kills INTEGER NOT NULL DEFAULT 0 CHECK (kills >= 0),
  deaths INTEGER NOT NULL DEFAULT 0 CHECK (deaths >= 0),
  headshots INTEGER NOT NULL DEFAULT 0 CHECK (headshots >= 0),
  damage_dealt INTEGER NOT NULL DEFAULT 0 CHECK (damage_dealt >= 0),
  score INTEGER NOT NULL DEFAULT 0,
  result VARCHAR(12) NOT NULL CHECK (result IN ('WIN', 'LOSS', 'DRAW')),
  CONSTRAINT uq_mp_match_player UNIQUE (match_id, player_id)
);

CREATE INDEX IF NOT EXISTS ix_match_players_player_id ON match_players (player_id);
CREATE INDEX IF NOT EXISTS ix_match_players_match_id ON match_players (match_id);

CREATE TABLE IF NOT EXISTS player_statistics (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  duel_wins INTEGER NOT NULL DEFAULT 0 CHECK (duel_wins >= 0),
  duel_losses INTEGER NOT NULL DEFAULT 0 CHECK (duel_losses >= 0),
  team_wins INTEGER NOT NULL DEFAULT 0 CHECK (team_wins >= 0),
  team_losses INTEGER NOT NULL DEFAULT 0 CHECK (team_losses >= 0),
  total_kills INTEGER NOT NULL DEFAULT 0 CHECK (total_kills >= 0),
  total_deaths INTEGER NOT NULL DEFAULT 0 CHECK (total_deaths >= 0),
  total_headshots INTEGER NOT NULL DEFAULT 0 CHECK (total_headshots >= 0),
  total_damage_dealt BIGINT NOT NULL DEFAULT 0 CHECK (total_damage_dealt >= 0),
  total_matches INTEGER NOT NULL DEFAULT 0 CHECK (total_matches >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
