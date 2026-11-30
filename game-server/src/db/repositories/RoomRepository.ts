import { randomUUID } from 'node:crypto';
import type {
  GameRoomRecord,
  MultiplayerMode,
  PrivateMatchConfig,
  RoomLifecycleStatus,
} from '../../../../shared/multiplayerTypes.js';
import type { DatabaseClient } from '../pool.js';

interface GameRoomRow {
  readonly id: string;
  readonly room_code_hash: string;
  readonly mode: MultiplayerMode;
  readonly max_players: number;
  readonly host_player_id: string;
  readonly status: RoomLifecycleStatus;
  readonly config_json: PrivateMatchConfig;
  readonly created_at: Date | string;
  readonly closed_at: Date | string | null;
}

const VALID_TRANSITIONS: Readonly<Record<RoomLifecycleStatus, ReadonlyArray<RoomLifecycleStatus>>> = {
  LOBBY: ['COUNTDOWN', 'CLOSED'],
  COUNTDOWN: ['LOBBY', 'IN_PROGRESS', 'CLOSED'],
  IN_PROGRESS: ['ENDED', 'CLOSED'],
  ENDED: ['LOBBY', 'CLOSED'],
  CLOSED: [],
};

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapRoomRow(row: GameRoomRow): GameRoomRecord {
  return {
    id: row.id,
    roomCodeHash: row.room_code_hash,
    mode: row.mode,
    maxPlayers: row.max_players,
    hostPlayerId: row.host_player_id,
    status: row.status,
    configJson: row.config_json,
    createdAt: toIsoString(row.created_at),
    closedAt: row.closed_at ? toIsoString(row.closed_at) : null,
  };
}

export class RoomRepository {
  public constructor(private readonly db: DatabaseClient) {}

  public async createPrivateRoom(input: {
    roomCodeHash: string;
    mode: MultiplayerMode;
    maxPlayers: number;
    hostPlayerId: string;
    config: PrivateMatchConfig;
  }): Promise<GameRoomRecord> {
    const id = randomUUID();
    const res = await this.db.query<GameRoomRow>(
      `INSERT INTO game_rooms (id, room_code_hash, mode, max_players, host_player_id, status, config_json)
       VALUES ($1, $2, $3, $4, $5, 'LOBBY', $6::jsonb)
       RETURNING id, room_code_hash, mode, max_players, host_player_id, status, config_json, created_at, closed_at;`,
      [id, input.roomCodeHash, input.mode, input.maxPlayers, input.hostPlayerId, JSON.stringify(input.config)]
    );
    return mapRoomRow(res.rows[0]);
  }

  public async findByCodeHash(roomCodeHash: string): Promise<GameRoomRecord | null> {
    const res = await this.db.query<GameRoomRow>(
      `SELECT id, room_code_hash, mode, max_players, host_player_id, status, config_json, created_at, closed_at
       FROM game_rooms
       WHERE room_code_hash = $1
         AND status <> 'CLOSED'
       LIMIT 1;`,
      [roomCodeHash]
    );
    return res.rows.length > 0 ? mapRoomRow(res.rows[0]) : null;
  }

  public async findById(roomId: string): Promise<GameRoomRecord | null> {
    const res = await this.db.query<GameRoomRow>(
      `SELECT id, room_code_hash, mode, max_players, host_player_id, status, config_json, created_at, closed_at
       FROM game_rooms
       WHERE id = $1
       LIMIT 1;`,
      [roomId]
    );
    return res.rows.length > 0 ? mapRoomRow(res.rows[0]) : null;
  }

  public async transitionStatus(
    roomId: string,
    expectedCurrent: RoomLifecycleStatus,
    nextStatus: RoomLifecycleStatus
  ): Promise<GameRoomRecord> {
    const allowed = VALID_TRANSITIONS[expectedCurrent];
    if (!allowed.includes(nextStatus)) {
      throw new Error(`Invalid room transition: ${expectedCurrent} -> ${nextStatus}`);
    }

    const res = await this.db.query<GameRoomRow>(
      `UPDATE game_rooms
       SET status = $3::varchar,
           closed_at = CASE WHEN $3::varchar = 'CLOSED' THEN NOW() ELSE closed_at END
       WHERE id = $1 AND status = $2
       RETURNING id, room_code_hash, mode, max_players, host_player_id, status, config_json, created_at, closed_at;`,
      [roomId, expectedCurrent, nextStatus]
    );
    if (res.rows.length === 0) {
      throw new Error(`Concurrent room transition conflict for room ${roomId} from ${expectedCurrent}`);
    }
    return mapRoomRow(res.rows[0]);
  }

  public async updateConfig(roomId: string, config: PrivateMatchConfig): Promise<void> {
    await this.db.query(
      `UPDATE game_rooms SET config_json = $2::jsonb WHERE id = $1 AND status = 'LOBBY';`,
      [roomId, JSON.stringify(config)]
    );
  }
}
