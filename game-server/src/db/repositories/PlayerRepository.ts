import { randomUUID } from 'node:crypto';
import type {
  MultiplayerMapId,
  MultiplayerMode,
  PlayerIdentityRecord,
  PlayerMatchHistoryItem,
  PlayerStatisticsRecord,
  ZombieCityProgressRecord,
} from '../../../../shared/multiplayerTypes.js';
import type { DatabaseClient, SqlExecutor } from '../pool.js';

interface PlayerRow {
  readonly id: string;
  readonly legacy_user_id: string | null;
  readonly username: string;
  readonly callsign: string;
  readonly created_at: Date | string;
  readonly updated_at: Date | string;
}

interface StatsRow {
  readonly player_id: string;
  readonly duel_wins: number;
  readonly duel_losses: number;
  readonly team_wins: number;
  readonly team_losses: number;
  readonly total_kills: number;
  readonly total_deaths: number;
  readonly total_headshots: number;
  readonly total_damage_dealt: string | number;
  readonly total_matches: number;
  readonly zombie_kills: number;
  readonly cities_liberated: number;
  readonly civilians_rescued: number;
  readonly updated_at: Date | string;
}

interface ZombieCityRow {
  readonly city_id: MultiplayerMapId;
  readonly liberated_count: number;
  readonly zombies_killed: number;
  readonly civilians_saved: number;
  readonly best_clear_sec: number | null;
  readonly last_liberated_at: Date | string;
}

interface MatchHistoryRow {
  readonly match_id: string;
  readonly mode: MultiplayerMode;
  readonly team: 'TATMADAW' | 'EAO';
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly damage_dealt: number;
  readonly score: number;
  readonly result: 'WIN' | 'LOSS' | 'DRAW';
  readonly tatmadaw_score: number;
  readonly eao_score: number;
  readonly duration_sec: number;
  readonly ended_at: Date | string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapPlayerRow(row: PlayerRow): PlayerIdentityRecord {
  return {
    id: row.id,
    legacyUserId: row.legacy_user_id,
    username: row.username,
    callsign: row.callsign,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export class PlayerRepository {
  public constructor(private readonly db: DatabaseClient) {}

  /**
   * Bridges existing `users.id` UUIDs (from FastAPI JWTs) into `players` + `player_statistics`
   * without duplicating player identities, safely handling concurrent first-login requests.
   */
  public async upsertLinkedPlayer(input: {
    legacyUserId: string;
    username: string;
    callsign: string;
  }): Promise<PlayerIdentityRecord> {
    const attemptUpsert = async (
      username: string,
      callsign: string
    ): Promise<PlayerIdentityRecord> =>
      this.db.withTransaction(async (tx: SqlExecutor) => {
        const existing = await tx.query<PlayerRow>(
          `SELECT id, legacy_user_id, username, callsign, created_at, updated_at
           FROM players
           WHERE legacy_user_id = $1
           LIMIT 1;`,
          [input.legacyUserId]
        );

        if (existing.rows.length > 0) {
          const current = existing.rows[0];
          if (current.username !== username || current.callsign !== callsign) {
            const updated = await tx.query<PlayerRow>(
              `UPDATE players
               SET username = $2, callsign = $3, updated_at = NOW()
               WHERE id = $1
               RETURNING id, legacy_user_id, username, callsign, created_at, updated_at;`,
              [current.id, username, callsign]
            );
            return mapPlayerRow(updated.rows[0]);
          }
          return mapPlayerRow(current);
        }

        const playerId = UUID_REGEX.test(input.legacyUserId) ? input.legacyUserId : randomUUID();
        const upserted = await tx.query<PlayerRow>(
          `INSERT INTO players (id, legacy_user_id, username, callsign)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (legacy_user_id) DO UPDATE SET
             username = EXCLUDED.username,
             callsign = EXCLUDED.callsign,
             updated_at = NOW()
           RETURNING id, legacy_user_id, username, callsign, created_at, updated_at;`,
          [playerId, input.legacyUserId, username, callsign]
        );

        const row = upserted.rows[0];
        await tx.query(
          `INSERT INTO player_statistics (player_id)
           VALUES ($1)
           ON CONFLICT (player_id) DO NOTHING;`,
          [row.id]
        );

        return mapPlayerRow(row);
      });

    try {
      return await attemptUpsert(input.username, input.callsign);
    } catch (err: unknown) {
      const pgCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (pgCode !== '23505') {
        throw err;
      }

      // Concurrent first-login race on players_pkey or unique username/callsign:
      // 1) If the row for this legacyUserId now exists, return it directly.
      const raced = await this.findByLegacyUserId(input.legacyUserId);
      if (raced) {
        await this.db.query(
          `INSERT INTO player_statistics (player_id)
           VALUES ($1)
           ON CONFLICT (player_id) DO NOTHING;`,
          [raced.id]
        );
        return raced;
      }

      // 2) If a different player already owns the same username/callsign, disambiguate cleanly.
      const suffix = input.legacyUserId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4) || '0001';
      const safeUsername = `${input.username.slice(0, 27)}_${suffix}`;
      const safeCallsign = `${input.callsign.slice(0, 19)}_${suffix.toUpperCase()}`;
      return attemptUpsert(safeUsername, safeCallsign);
    }
  }

  public async findById(playerId: string): Promise<PlayerIdentityRecord | null> {
    const res = await this.db.query<PlayerRow>(
      `SELECT id, legacy_user_id, username, callsign, created_at, updated_at
       FROM players WHERE id = $1 LIMIT 1;`,
      [playerId]
    );
    return res.rows.length > 0 ? mapPlayerRow(res.rows[0]) : null;
  }

  public async findByLegacyUserId(legacyUserId: string): Promise<PlayerIdentityRecord | null> {
    const res = await this.db.query<PlayerRow>(
      `SELECT id, legacy_user_id, username, callsign, created_at, updated_at
       FROM players WHERE legacy_user_id = $1 LIMIT 1;`,
      [legacyUserId]
    );
    return res.rows.length > 0 ? mapPlayerRow(res.rows[0]) : null;
  }

  public async getStatistics(playerId: string): Promise<PlayerStatisticsRecord | null> {
    const res = await this.db.query<StatsRow>(
      `SELECT player_id, duel_wins, duel_losses, team_wins, team_losses,
              total_kills, total_deaths, total_headshots, total_damage_dealt,
              total_matches, zombie_kills, cities_liberated, civilians_rescued, updated_at
       FROM player_statistics
       WHERE player_id = $1
       LIMIT 1;`,
      [playerId]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      playerId: row.player_id,
      duelWins: row.duel_wins,
      duelLosses: row.duel_losses,
      teamWins: row.team_wins,
      teamLosses: row.team_losses,
      totalKills: row.total_kills,
      totalDeaths: row.total_deaths,
      totalHeadshots: row.total_headshots,
      totalDamageDealt: Number(row.total_damage_dealt),
      totalMatches: row.total_matches,
      zombieKills: row.zombie_kills,
      citiesLiberated: row.cities_liberated,
      civiliansRescued: row.civilians_rescued,
      updatedAt: toIsoString(row.updated_at),
    };
  }

  public async getZombieCityProgress(playerId: string): Promise<readonly ZombieCityProgressRecord[]> {
    const res = await this.db.query<ZombieCityRow>(
      `SELECT city_id, liberated_count, zombies_killed, civilians_saved, best_clear_sec, last_liberated_at
       FROM zombie_city_progress
       WHERE player_id = $1
       ORDER BY last_liberated_at DESC;`,
      [playerId]
    );
    return res.rows.map((r) => ({
      cityId: r.city_id,
      liberatedCount: r.liberated_count,
      zombiesKilled: r.zombies_killed,
      civiliansSaved: r.civilians_saved,
      bestClearSec: r.best_clear_sec,
      lastLiberatedAt: toIsoString(r.last_liberated_at),
    }));
  }

  public async getRecentMatchHistory(
    playerId: string,
    limit = 15
  ): Promise<readonly PlayerMatchHistoryItem[]> {
    const clampedLimit = Math.max(1, Math.min(50, limit));
    const res = await this.db.query<MatchHistoryRow>(
      `SELECT m.id AS match_id,
              m.mode,
              mp.team,
              mp.kills,
              mp.deaths,
              mp.headshots,
              mp.damage_dealt,
              mp.score,
              mp.result,
              m.tatmadaw_score,
              m.eao_score,
              m.duration_sec,
              m.ended_at
       FROM match_players mp
       INNER JOIN mp_matches m ON m.id = mp.match_id
       WHERE mp.player_id = $1
         AND m.ended_at IS NOT NULL
       ORDER BY m.ended_at DESC
       LIMIT $2;`,
      [playerId, clampedLimit]
    );

    return res.rows.map((r) => ({
      matchId: r.match_id,
      mode: r.mode,
      team: r.team,
      kills: r.kills,
      deaths: r.deaths,
      headshots: r.headshots,
      damageDealt: r.damage_dealt,
      score: r.score,
      result: r.result,
      tatmadawScore: r.tatmadaw_score,
      eaoScore: r.eao_score,
      durationSec: r.duration_sec,
      endedAt: toIsoString(r.ended_at),
    }));
  }
}
