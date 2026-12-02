import { matchMaker } from '@colyseus/core';

type SeatReservation = Awaited<ReturnType<typeof matchMaker.reserveSeatFor>>;
import { randomBytes } from 'node:crypto';
import type { Logger } from 'pino';
import {
  SIMULATION_CONSTANTS,
  type DuelRuleset,
  type MultiplayerMode,
  type PlayerIdentityRecord,
  type PrivateMatchConfig,
  type TeamSide,
} from '../../../shared/multiplayerTypes.js';
import type { MatchRepository } from '../db/repositories/MatchRepository.js';
import type { PlayerRepository } from '../db/repositories/PlayerRepository.js';
import type { RoomRepository } from '../db/repositories/RoomRepository.js';
import {
  setRoomRuntimeServices,
  type RoomRuntimeServices,
  type ServerRoomCreationGrant,
} from '../rooms/BaseGameRoom.js';
import type { AuthenticationService } from './Authentication.js';
import type { ReconnectionManager } from './ReconnectionManager.js';
import type { RoomCodeService } from './RoomCodeService.js';
import { getMapVersionForId } from '../../../shared/gisMapRegistry.js';
import { TeamBalancer } from './TeamBalancer.js';

export class RoomAccessError extends Error {
  public constructor(message: string, public readonly statusCode: number = 400) {
    super(message);
    this.name = 'RoomAccessError';
  }
}

interface ActivePrivateRoomIndex {
  readonly colyseusRoomId: string;
  readonly dbRoomId: string;
  readonly codeHash: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
}

export interface CreateRoomResponse {
  readonly dbRoomId: string;
  readonly colyseusRoomId: string;
  readonly roomCode: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly config: PrivateMatchConfig;
  readonly roomEntryToken: string;
  readonly reservation: SeatReservation;
}

export interface JoinRoomResponse {
  readonly dbRoomId: string;
  readonly colyseusRoomId: string;
  readonly mode: MultiplayerMode;
  readonly maxPlayers: number;
  readonly roomEntryToken: string;
  readonly reservation: SeatReservation;
}

export class RoomManager {
  private readonly creationGrants = new Map<string, ServerRoomCreationGrant>();
  private readonly roomsByCodeHash = new Map<string, ActivePrivateRoomIndex>();
  private readonly roomsByColyseusId = new Map<string, ActivePrivateRoomIndex>();

  public constructor(
    private readonly playerRepo: PlayerRepository,
    private readonly roomRepo: RoomRepository,
    private readonly matchRepo: MatchRepository,
    private readonly authService: AuthenticationService,
    private readonly roomCodeService: RoomCodeService,
    private readonly reconnectionManager: ReconnectionManager,
    private readonly logger: Logger,
    private readonly timingConfig: {
      readonly tickRateHz: number;
      readonly snapshotRateHz: number;
      readonly reconnectGraceSec: number;
    }
  ) {
    const services: RoomRuntimeServices = {
      playerRepo: this.playerRepo,
      roomRepo: this.roomRepo,
      matchRepo: this.matchRepo,
      authService: this.authService,
      roomCodeService: this.roomCodeService,
      reconnectionManager: this.reconnectionManager,
      logger: this.logger,
      tickRateHz: this.timingConfig.tickRateHz,
      snapshotRateHz: this.timingConfig.snapshotRateHz,
      reconnectGraceSec: this.timingConfig.reconnectGraceSec,
      consumeCreationGrant: (grantToken: string) => {
        const grant = this.creationGrants.get(grantToken) ?? null;
        if (grant) this.creationGrants.delete(grantToken);
        return grant;
      },
      notifyRoomDisposed: (colyseusRoomId: string, _dbRoomId: string, codeHash: string) => {
        this.roomsByColyseusId.delete(colyseusRoomId);
        this.roomsByCodeHash.delete(codeHash);
      },
    };
    setRoomRuntimeServices(services);
  }

  public get activeRoomCount(): number {
    return this.roomsByColyseusId.size;
  }

  public buildNormalizedConfig(
    mode: MultiplayerMode,
    overrides?: {
      matchDurationSec?: number;
      scoreLimit?: number;
      mapId?: PrivateMatchConfig['mapId'];
      ruleset?: DuelRuleset;
      allySquadCount?: number;
    }
  ): PrivateMatchConfig {
    const mapId =
      overrides?.mapId ?? (mode === 'ZOMBIE_COOP' ? 'city_district' : 'sector_zero');
    const ruleset: DuelRuleset =
      mode === 'TEAM_5V5' || mode === 'ZOMBIE_COOP'
        ? 'DEATHMATCH'
        : overrides?.ruleset ?? (mapId === 'border_battlefield' ? 'ELIMINATION_BO5' : 'DEATHMATCH');

    const defaultScoreLimit =
      mode === 'ZOMBIE_COOP'
        ? 100
        : mode === 'DUEL_1V1'
          ? ruleset === 'ELIMINATION_BO5'
            ? SIMULATION_CONSTANTS.DUEL_BO5_ROUNDS_TO_WIN
            : ruleset === 'SECTOR_CONTROL'
              ? SIMULATION_CONSTANTS.SECTOR_CONTROL_SCORE_LIMIT
              : SIMULATION_CONSTANTS.DUEL_DEFAULT_SCORE_LIMIT
          : SIMULATION_CONSTANTS.TEAM_DEFAULT_SCORE_LIMIT;

    const matchDurationSec = Math.max(
      SIMULATION_CONSTANTS.MIN_MATCH_DURATION_SEC,
      Math.min(
        SIMULATION_CONSTANTS.MAX_MATCH_DURATION_SEC,
        overrides?.matchDurationSec ??
          (mode === 'ZOMBIE_COOP'
            ? 900
            : ruleset === 'ELIMINATION_BO5'
              ? SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC
              : SIMULATION_CONSTANTS.DEFAULT_MATCH_DURATION_SEC)
      )
    );

    const scoreLimit =
      mode === 'ZOMBIE_COOP'
        ? 100
        : ruleset === 'ELIMINATION_BO5'
          ? SIMULATION_CONSTANTS.DUEL_BO5_ROUNDS_TO_WIN
          : ruleset === 'SECTOR_CONTROL'
            ? SIMULATION_CONSTANTS.SECTOR_CONTROL_SCORE_LIMIT
            : mode === 'DUEL_1V1'
              ? Math.max(3, Math.min(30, overrides?.scoreLimit ?? defaultScoreLimit))
              : Math.max(10, Math.min(150, overrides?.scoreLimit ?? defaultScoreLimit));

    const allySquadCount =
      mode === 'ZOMBIE_COOP'
        ? Math.max(
            0,
            Math.min(
              SIMULATION_CONSTANTS.ZOMBIE_MAX_ALLY_SQUAD,
              Math.round(overrides?.allySquadCount ?? SIMULATION_CONSTANTS.ZOMBIE_DEFAULT_ALLY_SQUAD)
            )
          )
        : undefined;

    return {
      mode,
      matchDurationSec,
      scoreLimit,
      mapId,
      mapVersion: getMapVersionForId(mapId),
      ruleset,
      allySquadCount,
    };
  }

  public async createPrivateRoom(
    hostPlayer: PlayerIdentityRecord,
    mode: MultiplayerMode,
    overrides?: {
      matchDurationSec?: number;
      scoreLimit?: number;
      preferredTeam?: TeamSide;
      mapId?: PrivateMatchConfig['mapId'];
      ruleset?: DuelRuleset;
      allySquadCount?: number;
    }
  ): Promise<CreateRoomResponse> {
    if (this.reconnectionManager.hasActiveSession(hostPlayer.id)) {
      throw new RoomAccessError(
        'Player already has an active multiplayer session; leave current room first',
        409
      );
    }

    const maxPlayers = TeamBalancer.getMaxTotalPlayers(mode);
    const config = this.buildNormalizedConfig(mode, overrides);

    let roomCode = '';
    let codeHash = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = this.roomCodeService.generateCode();
      const candidateHash = this.roomCodeService.hashCode(candidate);
      if (!this.roomsByCodeHash.has(candidateHash)) {
        const existingDb = await this.roomRepo.findByCodeHash(candidateHash);
        if (!existingDb) {
          roomCode = candidate;
          codeHash = candidateHash;
          break;
        }
      }
    }
    if (!roomCode || !codeHash) {
      throw new RoomAccessError('Unable to allocate unique private room code', 503);
    }

    const dbRoom = await this.roomRepo.createPrivateRoom({
      roomCodeHash: codeHash,
      mode,
      maxPlayers,
      hostPlayerId: hostPlayer.id,
      config,
    });

    const grantToken = randomBytes(24).toString('hex');
    this.creationGrants.set(grantToken, {
      dbRoomId: dbRoom.id,
      codeHash,
      mode,
      hostPlayerId: hostPlayer.id,
      config,
      expiresAtMs: Date.now() + 15_000,
    });

    const roomType =
      mode === 'DUEL_1V1' ? 'duel_1v1' : mode === 'ZOMBIE_COOP' ? 'zombie_coop' : 'team_5v5';
    let colyseusCache;
    try {
      colyseusCache = await matchMaker.createRoom(roomType, {
        creationGrantToken: grantToken,
      });
    } catch (err) {
      this.creationGrants.delete(grantToken);
      await this.roomRepo.transitionStatus(dbRoom.id, 'LOBBY', 'CLOSED').catch(() => undefined);
      throw err;
    }

    this.roomsByCodeHash.set(codeHash, {
      colyseusRoomId: colyseusCache.roomId,
      dbRoomId: dbRoom.id,
      codeHash,
      mode,
      maxPlayers,
    });
    this.roomsByColyseusId.set(colyseusCache.roomId, {
      colyseusRoomId: colyseusCache.roomId,
      dbRoomId: dbRoom.id,
      codeHash,
      mode,
      maxPlayers,
    });

    const roomEntryToken = this.authService.issueRoomEntryToken(
      hostPlayer.id,
      colyseusCache.roomId,
      codeHash
    );
    const reservation = await matchMaker.reserveSeatFor(colyseusCache, {
      roomEntryToken,
      preferredTeam: overrides?.preferredTeam,
    });

    return {
      dbRoomId: dbRoom.id,
      colyseusRoomId: colyseusCache.roomId,
      roomCode,
      mode,
      maxPlayers,
      config,
      roomEntryToken,
      reservation,
    };
  }

  public async joinPrivateRoomByCode(
    player: PlayerIdentityRecord,
    submittedCode: string,
    preferredTeam?: TeamSide
  ): Promise<JoinRoomResponse> {
    if (!this.roomCodeService.isValidFormat(submittedCode)) {
      throw new RoomAccessError('Invalid room code format', 400);
    }

    const codeHash = this.roomCodeService.hashCode(submittedCode);
    const activeEntry = this.roomsByCodeHash.get(codeHash);
    if (!activeEntry) {
      throw new RoomAccessError('Private room not found or expired', 404);
    }

    if (this.reconnectionManager.hasActiveSession(player.id, activeEntry.colyseusRoomId)) {
      throw new RoomAccessError('Player already has an active session in another room', 409);
    }

    const dbRoom = await this.roomRepo.findByCodeHash(codeHash);
    if (!dbRoom || dbRoom.status === 'CLOSED') {
      throw new RoomAccessError('Private room is no longer active', 410);
    }

    const colyseusCache = await matchMaker.getRoomById(activeEntry.colyseusRoomId);
    if (!colyseusCache) {
      throw new RoomAccessError('Private room instance unavailable', 410);
    }

    const localRoom = matchMaker.getLocalRoomById(activeEntry.colyseusRoomId);
    if (localRoom) {
      const state = localRoom.state as { players?: Map<string, { connected: boolean }>; status?: string; maxPlayers?: number };
      const existingPlayer = state?.players?.get(player.id);
      if (existingPlayer?.connected) {
        throw new RoomAccessError('Duplicate session: player already in this room', 409);
      }
      if (!existingPlayer) {
        if (state?.status !== 'LOBBY') {
          throw new RoomAccessError('Match already in progress; private room locked', 403);
        }
        if ((state?.players?.size ?? 0) >= activeEntry.maxPlayers) {
          throw new RoomAccessError(`Room is full (${activeEntry.maxPlayers}/${activeEntry.maxPlayers})`, 409);
        }
      }
    }

    const roomEntryToken = this.authService.issueRoomEntryToken(
      player.id,
      activeEntry.colyseusRoomId,
      codeHash
    );
    const reservation = await matchMaker.reserveSeatFor(colyseusCache, {
      roomEntryToken,
      preferredTeam,
    });

    return {
      dbRoomId: activeEntry.dbRoomId,
      colyseusRoomId: activeEntry.colyseusRoomId,
      mode: activeEntry.mode,
      maxPlayers: activeEntry.maxPlayers,
      roomEntryToken,
      reservation,
    };
  }
}
