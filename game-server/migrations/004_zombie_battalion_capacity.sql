-- PostgreSQL Schema Migration 004: Expanded Zombie Outbreak Battalion Co-Op Capacity (up to 10 human players)

ALTER TABLE game_rooms DROP CONSTRAINT IF EXISTS game_rooms_check;

ALTER TABLE game_rooms
  ADD CONSTRAINT game_rooms_check
  CHECK (
    (mode = 'DUEL_1V1' AND max_players = 2) OR
    (mode = 'TEAM_5V5' AND max_players = 10) OR
    (mode = 'ZOMBIE_COOP' AND max_players BETWEEN 4 AND 10)
  );
