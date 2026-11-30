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

        await tx.query(
          `INSERT INTO player_statistics (
             player_id, duel_wins, duel_losses, team_wins, team_losses,
             total_kills, total_deaths, total_headshots, total_damage_dealt, total_matches, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, NOW())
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
          ]
        );
      }

      await tx.query(
        `UPDATE game_rooms SET status = 'ENDED' WHERE id = $1 AND status IN ('IN_PROGRESS', 'COUNTDOWN');`,
        [input.roomId]
      );
    });
  }
}
