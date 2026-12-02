import { randomUUID } from 'node:crypto';
import type { CompletedMatchInput } from '../../../../shared/multiplayerTypes.js';
import type { DatabaseClient, SqlExecutor } from '../pool.js';

interface ExistingMatchRow {
  readonly id: string;
}

export class MatchRepository {
  public constructor(private readonly db: DatabaseClient) {}

  /**
   * Atomically persists completed match, per-player stats rows, cumulative `player_statistics`,
   * and marks `game_rooms` ENDED inside a single PostgreSQL transaction (idempotent on `matchId`).
   */
  public async recordCompletedMatchAtomic(input: CompletedMatchInput): Promise<void> {
    await this.db.withTransaction(async (tx: SqlExecutor) => {
      const dupCheck = await tx.query<ExistingMatchRow>(
        'SELECT id FROM mp_matches WHERE id = $1 LIMIT 1;',
        [input.matchId]
      );
      if (dupCheck.rows.length > 0) {
        return;
      }

      await tx.query(
        `INSERT INTO mp_matches (
           id, room_id, mode, winner_team, winner_player_id,
           tatmadaw_score, eao_score, duration_sec, started_at, ended_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
        [
          input.matchId,
          input.roomId,
          input.mode,
          input.winnerTeam,
          input.winnerPlayerId,
          input.tatmadawScore,
          input.eaoScore,
          input.durationSec,
          input.startedAt.toISOString(),
          input.endedAt.toISOString(),
        ]
      );

      for (const p of input.players) {
        await tx.query(
          `INSERT INTO match_players (
             id, match_id, player_id, team, kills, deaths, headshots, damage_dealt, score, result
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (match_id, player_id) DO NOTHING;`,
          [
            randomUUID(),
            input.matchId,
            p.playerId,
            p.team,
            p.kills,
            p.deaths,
            p.headshots,
            p.damageDealt,
            p.score,
            p.result,
          ]
        );

        const isDuelWin = input.mode === 'DUEL_1V1' && p.result === 'WIN' ? 1 : 0;
        const isDuelLoss = input.mode === 'DUEL_1V1' && p.result === 'LOSS' ? 1 : 0;
        const isTeamWin = input.mode === 'TEAM_5V5' && p.result === 'WIN' ? 1 : 0;
        const isTeamLoss = input.mode === 'TEAM_5V5' && p.result === 'LOSS' ? 1 : 0;
        const isZombieWin = input.mode === 'ZOMBIE_COOP' && p.result === 'WIN' ? 1 : 0;
        const zombieKillsInc = input.mode === 'ZOMBIE_COOP' ? p.kills : 0;
        const civiliansSavedInc = isZombieWin ? (input.zombieCityClear?.civiliansSaved ?? 0) : 0;

        await tx.query(
          `INSERT INTO player_statistics (
             player_id, duel_wins, duel_losses, team_wins, team_losses,
             total_kills, total_deaths, total_headshots, total_damage_dealt, total_matches,
             zombie_kills, cities_liberated, civilians_rescued, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11, $12, NOW())
           ON CONFLICT (player_id) DO UPDATE SET
             duel_wins = player_statistics.duel_wins + EXCLUDED.duel_wins,
             duel_losses = player_statistics.duel_losses + EXCLUDED.duel_losses,
             team_wins = player_statistics.team_wins + EXCLUDED.team_wins,
             team_losses = player_statistics.team_losses + EXCLUDED.team_losses,
             total_kills = player_statistics.total_kills + EXCLUDED.total_kills,
             total_deaths = player_statistics.total_deaths + EXCLUDED.total_deaths,
             total_headshots = player_statistics.total_headshots + EXCLUDED.total_headshots,
             total_damage_dealt = player_statistics.total_damage_dealt + EXCLUDED.total_damage_dealt,
             total_matches = player_statistics.total_matches + 1,
             zombie_kills = player_statistics.zombie_kills + EXCLUDED.zombie_kills,
             cities_liberated = player_statistics.cities_liberated + EXCLUDED.cities_liberated,
             civilians_rescued = player_statistics.civilians_rescued + EXCLUDED.civilians_rescued,
             updated_at = NOW();`,
          [
            p.playerId,
            isDuelWin,
            isDuelLoss,
            isTeamWin,
            isTeamLoss,
            p.kills,
            p.deaths,
            p.headshots,
            p.damageDealt,
            zombieKillsInc,
            isZombieWin,
            civiliansSavedInc,
          ]
        );

        if (isZombieWin && input.zombieCityClear) {
          await tx.query(
            `INSERT INTO zombie_city_progress (
               id, player_id, city_id, liberated_count, zombies_killed, civilians_saved,
               best_clear_sec, first_liberated_at, last_liberated_at
             ) VALUES ($1, $2, $3, 1, $4, $5, $6, NOW(), NOW())
             ON CONFLICT (player_id, city_id) DO UPDATE SET
               liberated_count = zombie_city_progress.liberated_count + 1,
               zombies_killed = zombie_city_progress.zombies_killed + EXCLUDED.zombies_killed,
               civilians_saved = GREATEST(zombie_city_progress.civilians_saved, EXCLUDED.civilians_saved),
               best_clear_sec = CASE
                 WHEN zombie_city_progress.best_clear_sec IS NULL THEN EXCLUDED.best_clear_sec
                 ELSE LEAST(zombie_city_progress.best_clear_sec, EXCLUDED.best_clear_sec)
               END,
               last_liberated_at = NOW();`,
            [
              randomUUID(),
              p.playerId,
              input.zombieCityClear.cityId,
              input.zombieCityClear.zombiesKilled,
              input.zombieCityClear.civiliansSaved,
              input.durationSec,
            ]
          );
        }
      }

      await tx.query(
        `UPDATE game_rooms SET status = 'ENDED' WHERE id = $1 AND status IN ('IN_PROGRESS', 'COUNTDOWN');`,
        [input.roomId]
      );
    });
  }
}
