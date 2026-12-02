import type { Server } from '@colyseus/core';
import { Client, Room, type AuthContext } from '@colyseus/core';
import type { Logger } from 'pino';
import { z } from 'zod';
import {
  SIMULATION_CONSTANTS,
  type MultiplayerMode,
  type PlayerIdentityRecord,
  type PrivateMatchConfig,
  type TeamSide,
} from '../../../shared/multiplayerTypes.js';
import { getMapVersionForId } from '../../../shared/gisMapRegistry.js';
import type { MatchRepository } from '../db/repositories/MatchRepository.js';
import type { PlayerRepository } from '../db/repositories/PlayerRepository.js';
import type { RoomRepository } from '../db/repositories/RoomRepository.js';
import type { AuthenticationService } from '../services/Authentication.js';
import type { ReconnectionManager } from '../services/ReconnectionManager.js';
import type { RoomCodeService } from '../services/RoomCodeService.js';
import { TeamBalancer } from '../services/TeamBalancer.js';
import { GameState } from '../state/GameState.js';
import { PlayerState } from '../state/PlayerState.js';
import { CombatSimulationCoordinator } from '../simulation/CombatSimulationCoordinator.js';
import { MatchController } from './MatchController.js';

export interface ServerRoomCreationGrant {
  readonly dbRoomId: string;
  readonly codeHash: string;
  readonly mode: MultiplayerMode;
  readonly hostPlayerId: string;
  readonly config: PrivateMatchConfig;
  readonly expiresAtMs: number;
}

export interface RoomRuntimeServices {
  readonly playerRepo: PlayerRepository;
  readonly roomRepo: RoomRepository;
  readonly matchRepo: MatchRepository;
  readonly authService: AuthenticationService;
  readonly roomCodeService: RoomCodeService;
  readonly reconnectionManager: ReconnectionManager;
  readonly logger: Logger;
  readonly tickRateHz: number;
  readonly snapshotRateHz: number;
  readonly reconnectGraceSec: number;
  consumeCreationGrant(grantToken: string): ServerRoomCreationGrant | null;
  notifyRoomDisposed(roomId: string, dbRoomId: string, codeHash: string): void;
}

const LobbyReadySchema = z.object({
  ready: z.boolean(),
});

const SelectTeamSchema = z.object({
  team: z.enum(['TATMADAW', 'EAO']),
});

const UpdateConfigSchema = z.object({
  matchDurationSec: z.number().int().min(120).max(1200).optional(),
  scoreLimit: z.number().int().min(3).max(150).optional(),
  mapId: z.enum(['bago_east', 'border_battlefield', 'sector_zero', 'city_district', 'highland_village']).optional(),
  ruleset: z.enum(['ELIMINATION_BO5', 'SECTOR_CONTROL', 'DEATHMATCH']).optional(),
  allySquadCount: z.number().int().min(0).max(SIMULATION_CONSTANTS.ZOMBIE_MAX_ALLY_SQUAD).optional(),
});

const ZombieSquadOrderSchema = z.object({
  order: z.enum(['FOLLOW', 'LOAD_TRUCKS', 'DEFEND_HOLDOUT', 'CYCLE']).default('CYCLE'),
});

const RoomAuthOptionsSchema = z.object({
  roomEntryToken: z.string().min(16),
  preferredTeam: z.enum(['TATMADAW', 'EAO']).optional(),
});

export interface RoomClientAuthData {
  readonly player: PlayerIdentityRecord;
  readonly preferredTeam?: TeamSide;
}

let activeRuntimeServices: RoomRuntimeServices | null = null;

export function setRoomRuntimeServices(services: RoomRuntimeServices | null): void {
  activeRuntimeServices = services;
}

export function getRoomRuntimeServices(): RoomRuntimeServices {
  if (!activeRuntimeServices) {
    throw new Error('RoomRuntimeServices has not been initialized on this server process');
  }
  return activeRuntimeServices;
}

export interface CombatTickHooks {
  onBeforeSimulationStep?(dt: number): void;
  onPlayerInput?(player: PlayerState, rawMessage: unknown): void;
  onPlayerFire?(player: PlayerState, rawMessage: unknown): void;
  onPlayerReload?(player: PlayerState, rawMessage: unknown): void;
  onVehicleInteract?(player: PlayerState, rawMessage: unknown): void;
  onVehicleDrive?(player: PlayerState, rawMessage: unknown): void;
  onTankFire?(player: PlayerState, rawMessage: unknown): void;
  onArtilleryFire?(player: PlayerState, rawMessage: unknown): void;
  onPlayerHeal?(player: PlayerState): void;
  onZombieRescue?(player: PlayerState): void;
  onPlayerJoinCombatSetup?(player: PlayerState): void;
}

export abstract class BaseGameRoom extends Room<GameState, { mode: MultiplayerMode }, Record<string, unknown>, RoomClientAuthData> {
  protected services!: RoomRuntimeServices;
  protected matchController!: MatchController;
  protected dbRoomId = '';
  protected codeHash = '';

  protected readonly playerIdBySessionId = new Map<string, string>();
  protected readonly clientByPlayerId = new Map<string, Client>();
  protected simulation!: CombatSimulationCoordinator;
  protected combatHooks: CombatTickHooks = {};

  protected abstract get expectedMode(): MultiplayerMode;

  public async onCreate(options: Record<string, unknown>): Promise<void> {
    this.services = getRoomRuntimeServices();

    const creationGrantToken =
      typeof options?.creationGrantToken === 'string' ? options.creationGrantToken : '';
    const grant = this.services.consumeCreationGrant(creationGrantToken);
    if (!grant || grant.mode !== this.expectedMode || grant.expiresAtMs < Date.now()) {
      throw new Error('Private rooms can only be created via authenticated RoomManager');
    }

    this.dbRoomId = grant.dbRoomId;
    this.codeHash = grant.codeHash;
    this.autoDispose = true;
    this.maxClients = TeamBalancer.getMaxTotalPlayers(grant.mode);
    this.patchRate = Math.round(1000 / this.services.snapshotRateHz);
    await this.setPrivate(true);

    const state = new GameState();
    state.roomId = grant.dbRoomId;
    state.mode = grant.mode;
    state.mapId = grant.config.mapId;
    state.mapVersion = grant.config.mapVersion ?? getMapVersionForId(grant.config.mapId);
    state.ruleset =
      grant.mode === 'TEAM_5V5'
        ? 'DEATHMATCH'
        : grant.config.ruleset ??
          (grant.config.mapId === 'border_battlefield' ? 'ELIMINATION_BO5' : 'DEATHMATCH');
    state.status = 'LOBBY';
    state.hostPlayerId = grant.hostPlayerId;
    state.maxPlayers = this.maxClients;
    state.scoreLimit = grant.config.scoreLimit;
    state.matchDurationSec = grant.config.matchDurationSec;
    state.matchTimerSec = grant.config.matchDurationSec;
    state.allySquadCount =
      grant.mode === 'ZOMBIE_COOP'
        ? Math.max(
            0,
            Math.min(
              SIMULATION_CONSTANTS.ZOMBIE_MAX_ALLY_SQUAD,
              grant.config.allySquadCount ?? SIMULATION_CONSTANTS.ZOMBIE_DEFAULT_ALLY_SQUAD
            )
          )
        : 0;
    this.setState(state);

    this.matchController = new MatchController(
      this.state,
      this.services.roomRepo,
      this.services.matchRepo,
      this.services.logger,
      {
        onMatchCountdownStarted: (seconds) => {
          this.broadcast('match:countdown', { seconds });
        },
        onMatchStarted: (matchId) => {
          this.simulation.onMatchStarted(this.state);
          this.broadcast('match:started', {
            matchId,
            mode: this.state.mode,
            ruleset: this.state.ruleset,
            mapId: this.state.mapId,
            mapVersion: this.state.mapVersion,
            durationSec: this.state.matchDurationSec,
            scoreLimit: this.state.scoreLimit,
            roundNumber: this.state.roundNumber,
          });
        },
        onRoundStarted: (roundNumber, sidesSwitched) => {
          this.simulation.onRoundStarted(this.state);
          this.broadcast('round:started', {
            roundNumber,
            sidesSwitched,
            tatmadawScore: this.state.tatmadawScore,
            eaoScore: this.state.eaoScore,
          });
        },
        onRoundEnded: (summary) => {
          this.broadcast('round:ended', summary);
        },
        onMatchEnded: (summary) => {
          this.broadcast('match:ended', summary);
        },
      }
    );

    this.simulation = new CombatSimulationCoordinator(this.services.logger, {
      broadcast: (type, message) => this.broadcast(type, message),
      sendToPlayer: (playerId, type, message) => {
        const targetClient = this.clientByPlayerId.get(playerId);
        targetClient?.send(type, message);
      },
    });
    this.simulation.setMapId(this.state.mapId);

    this.combatHooks = {
      onPlayerJoinCombatSetup: (player) => this.simulation.onPlayerJoined(player),
      onBeforeSimulationStep: (dt) =>
        this.simulation.stepSimulation(this.state, dt, this.matchController),
      onPlayerInput: (player, raw) =>
        this.simulation.handleMoveInput(
          player,
          raw,
          Date.now(),
          this.state.roundPhase !== 'PRE_ROUND',
          this.state
        ),
      onPlayerFire: (player, raw) => this.simulation.handleFire(this.state, player, raw),
      onPlayerReload: (player, raw) => this.simulation.handleReload(player, raw),
      onVehicleInteract: (player, raw) => this.simulation.handleVehicleInteract(this.state, player, raw),
      onVehicleDrive: (player, raw) => this.simulation.handleVehicleDrive(this.state, player, raw),
      onTankFire: (player, raw) => this.simulation.handleTankFire(this.state, player, raw),
      onArtilleryFire: (player, raw) => this.simulation.handleArtilleryFire(this.state, player, raw),
      onPlayerHeal: (player) => this.simulation.handleStartHeal(this.state, player),
      onZombieRescue: (player) => this.simulation.handleRescueCivilian(this.state, player),
    };

    this.registerLobbyAndCombatHandlers();

    const fixedStepMs = 1000 / this.services.tickRateHz;
    this.setSimulationInterval((deltaMs) => {
      void this.stepServerSimulation(deltaMs);
    }, fixedStepMs);

    this.services.logger.info(
      { colyseusRoomId: this.roomId, dbRoomId: this.dbRoomId, mode: this.state.mode },
      'Private game room created'
    );
  }

  public async onAuth(
    _client: Client,
    options: unknown,
    _context: AuthContext
  ): Promise<RoomClientAuthData> {
    if (this.state.status === 'CLOSED') {
      throw new Error('Room is closed');
    }

    const parsed = RoomAuthOptionsSchema.safeParse(options);
    if (!parsed.success) {
      throw new Error('Valid private room entry token is required');
    }

    const claims = this.services.authService.verifyRoomEntryToken(
      parsed.data.roomEntryToken,
      this.roomId
    );
    if (claims.codeHash !== this.codeHash) {
      throw new Error('Room authorization code mismatch');
    }

    const player = await this.services.playerRepo.findById(claims.playerId);
    if (!player) {
      throw new Error('Authenticated player profile not found');
    }

    const existingInRoom = this.state.players.get(player.id);
    if (existingInRoom && existingInRoom.connected) {
      throw new Error('Duplicate session rejected: player already connected in room');
    }

    if (this.services.reconnectionManager.hasActiveSession(player.id, this.roomId)) {
      throw new Error('Duplicate session rejected: player already connected to another room');
    }

    if (!existingInRoom) {
      if (this.state.status !== 'LOBBY') {
        throw new Error('Cannot join match after it has already started');
      }
      if (this.state.players.size >= this.state.maxPlayers) {
        // Allow real challengers to replace a practice bot automatically if room has a test bot
        let evictedBotId: string | null = null;
        this.state.players.forEach((p) => {
          if (p.isBot && !evictedBotId) evictedBotId = p.playerId;
        });
        if (evictedBotId) {
          this.state.players.delete(evictedBotId);
          this.simulation.onPlayerRemoved(evictedBotId);
        } else {
          throw new Error(`Room capacity exceeded (${this.state.maxPlayers} max)`);
        }
      }
    }

    return {
      player,
      preferredTeam: parsed.data.preferredTeam,
    };
  }

  public onJoin(client: Client, _options: unknown, auth?: RoomClientAuthData): void {
    if (!auth) {
      client.leave(4001);
      return;
    }

    const { player, preferredTeam } = auth;
    this.playerIdBySessionId.set(client.sessionId, player.id);
    this.clientByPlayerId.set(player.id, client);
    this.services.reconnectionManager.registerActiveSession(player.id, this.roomId, client.sessionId);

    const existing = this.state.players.get(player.id);
    if (existing) {
      existing.sessionId = client.sessionId;
      existing.connected = true;
      client.send('room:welcome', {
        playerId: player.id,
        roomId: this.roomId,
        dbRoomId: this.dbRoomId,
        reconnected: true,
      });
      return;
    }

    const assignedTeam = TeamBalancer.pickInitialTeam(
      this.state.mode as MultiplayerMode,
      this.matchController.getTeamCounts(),
      preferredTeam
    );
    if (!assignedTeam) {
      client.leave(4002);
      return;
    }

    const ps = new PlayerState();
    ps.playerId = player.id;
    ps.sessionId = client.sessionId;
    ps.callsign = player.callsign;
    ps.team = assignedTeam;
    ps.isHost = player.id === this.state.hostPlayerId;
    ps.ready = false;
    ps.connected = true;
    ps.alive = true;
    ps.hp = 100;
    ps.maxHp = 100;

    this.matchController.spawnPlayerAtTeamPoint(ps, false);
    this.combatHooks.onPlayerJoinCombatSetup?.(ps);
    this.state.players.set(player.id, ps);

    client.send('room:welcome', {
      playerId: player.id,
      roomId: this.roomId,
      dbRoomId: this.dbRoomId,
      team: ps.team,
      reconnected: false,
    });
  }

  public async onLeave(client: Client, consented?: boolean): Promise<void> {
    const playerId = this.playerIdBySessionId.get(client.sessionId);
    if (!playerId) return;

    this.playerIdBySessionId.delete(client.sessionId);
    const currentClient = this.clientByPlayerId.get(playerId);
    if (currentClient?.sessionId === client.sessionId) {
      this.clientByPlayerId.delete(playerId);
    }

    const ps = this.state.players.get(playerId);
    if (!ps) {
      this.services.reconnectionManager.releaseSession(playerId, this.roomId, client.sessionId);
      return;
    }

    const allowReconnectWindow =
      !consented && this.state.status !== 'CLOSED' && this.state.players.size > 0;

    if (allowReconnectWindow) {
      ps.connected = false;
      this.services.reconnectionManager.markDisconnectedGrace(playerId, this.roomId, client.sessionId);
      try {
        const reconnectedClient = await this.allowReconnection(
          client,
          this.services.reconnectGraceSec
        );
        ps.connected = true;
        ps.sessionId = reconnectedClient.sessionId;
        this.playerIdBySessionId.set(reconnectedClient.sessionId, playerId);
        this.clientByPlayerId.set(playerId, reconnectedClient);
        this.services.reconnectionManager.markReconnected(
          playerId,
          this.roomId,
          reconnectedClient.sessionId
        );
        reconnectedClient.send('room:welcome', {
          playerId,
          roomId: this.roomId,
          dbRoomId: this.dbRoomId,
          team: ps.team,
          reconnected: true,
        });
        return;
      } catch {
        // Reconnection timeout expired — fall through to permanent removal
      }
    }

    this.services.reconnectionManager.releaseSession(playerId, this.roomId, client.sessionId);
    this.simulation.onPlayerRemoved(playerId, this.state);
    this.state.players.delete(playerId);

    if (this.state.status === 'COUNTDOWN') {
      await this.matchController.cancelCountdownToLobby();
    } else if (this.state.status === 'IN_PROGRESS' && this.state.mode === 'DUEL_1V1') {
      // If opponent forfeited in 1v1 Duel during active match, remaining player wins
      if (this.state.players.size === 1) {
        let survivor: PlayerState | null = null;
        this.state.players.forEach((p) => {
          survivor = p;
        });
        const winner = survivor as PlayerState | null;
        if (winner) {
          await this.matchController.finishMatch(winner.team as TeamSide, winner.playerId);
        }
      }
    }
  }

  public async onDispose(): Promise<void> {
    this.state.players.forEach((p) => {
      this.services.reconnectionManager.releaseSession(p.playerId, this.roomId);
    });

    if (this.dbRoomId && this.state.status !== 'CLOSED') {
      try {
        const cur = this.state.status;
        if (cur === 'LOBBY' || cur === 'COUNTDOWN' || cur === 'IN_PROGRESS' || cur === 'ENDED') {
          await this.services.roomRepo.transitionStatus(this.dbRoomId, cur, 'CLOSED');
        }
      } catch (err) {
        this.services.logger.warn({ err, dbRoomId: this.dbRoomId }, 'Room dispose DB close transition warning');
      }
    }

    this.state.status = 'CLOSED';
    this.services.notifyRoomDisposed(this.roomId, this.dbRoomId, this.codeHash);
    this.services.logger.info({ colyseusRoomId: this.roomId, dbRoomId: this.dbRoomId }, 'Private room disposed');
  }

  private registerLobbyAndCombatHandlers(): void {
    this.onMessage('lobby:ready', (client, raw) => {
      if (this.state.status !== 'LOBBY') return;
      const parsed = LobbyReadySchema.safeParse(raw);
      const player = this.resolveConnectedPlayer(client);
      if (!parsed.success || !player) return;
      player.ready = parsed.data.ready;
    });

    this.onMessage('lobby:select_team', (client, raw) => {
      if (this.state.status !== 'LOBBY') return;
      const parsed = SelectTeamSchema.safeParse(raw);
      const player = this.resolveConnectedPlayer(client);
      if (!parsed.success || !player) return;

      // In 1v1 with a practice bot, automatically swap the bot to the vacated opposite side
      let swappedBot: PlayerState | null = null;
      if (this.state.mode === 'DUEL_1V1') {
        this.state.players.forEach((p) => {
          if (p.isBot && p.team === parsed.data.team) {
            swappedBot = p;
          }
        });
      }

      if (swappedBot) {
        const botRef = swappedBot as PlayerState;
        const oldTeam = player.team as TeamSide;
        player.team = parsed.data.team;
        player.ready = false;
        botRef.team = oldTeam;
        this.matchController.spawnPlayerAtTeamPoint(player, false);
        this.matchController.spawnPlayerAtTeamPoint(botRef, false);
        return;
      }

      const allowed = TeamBalancer.canSwitchTeam(
        this.state.mode as MultiplayerMode,
        player.team as TeamSide,
        parsed.data.team,
        this.matchController.getTeamCounts()
      );
      if (!allowed) {
        client.send('room:error', { message: `Team ${parsed.data.team} is full` });
        return;
      }

      player.team = parsed.data.team;
      player.ready = false;
      this.matchController.spawnPlayerAtTeamPoint(player, false);
    });

    this.onMessage('lobby:add_test_bot', (client) => {
      if (this.state.status !== 'LOBBY') return;
      const player = this.resolveConnectedPlayer(client);
      if (!player || player.playerId !== this.state.hostPlayerId) {
        client.send('room:error', { message: 'Only host can add a test enemy' });
        return;
      }
      let existingBot = false;
      this.state.players.forEach((p) => {
        if (p.isBot) existingBot = true;
      });
      if (existingBot) return;

      const hostOpposite: TeamSide = player.team === 'TATMADAW' ? 'EAO' : 'TATMADAW';
      const botTeam = TeamBalancer.pickInitialTeam(
        this.state.mode as MultiplayerMode,
        this.matchController.getTeamCounts(),
        hostOpposite
      );
      if (!botTeam) {
        client.send('room:error', { message: 'Room is already full' });
        return;
      }

      const bot = new PlayerState();
      bot.playerId = 'bot_rival_01';
      bot.sessionId = 'bot_session_01';
      bot.callsign = 'BOT-RIVAL-01';
      bot.team = botTeam;
      bot.isHost = false;
      bot.isBot = true;
      bot.ready = true;
      bot.connected = true;
      bot.alive = true;
      bot.hp = 100;
      bot.maxHp = 100;

      this.matchController.spawnPlayerAtTeamPoint(bot, false);
      this.simulation.onPlayerJoined(bot);
      this.state.players.set(bot.playerId, bot);
    });

    this.onMessage('lobby:remove_test_bot', (client) => {
      if (this.state.status !== 'LOBBY') return;
      const player = this.resolveConnectedPlayer(client);
      if (!player || player.playerId !== this.state.hostPlayerId) {
        client.send('room:error', { message: 'Only host can remove the test enemy' });
        return;
      }
      const botIds: string[] = [];
      this.state.players.forEach((p) => {
        if (p.isBot) botIds.push(p.playerId);
      });
      for (const id of botIds) {
        this.state.players.delete(id);
        this.simulation.onPlayerRemoved(id);
      }
    });

    this.onMessage('lobby:update_config', async (client, raw) => {
      const parsed = UpdateConfigSchema.safeParse(raw);
      const player = this.resolveConnectedPlayer(client);
      if (!parsed.success || !player) return;

      const result = await this.matchController.updateConfig(player.playerId, parsed.data);
      if (!result.ok) {
        client.send('room:error', { message: result.reason });
      } else if (parsed.data.mapId) {
        this.state.mapVersion = getMapVersionForId(this.state.mapId);
        this.simulation.setMapId(this.state.mapId);
      }
    });

    this.onMessage('lobby:start_match', async (client) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player) return;

      const result = await this.matchController.beginCountdown(player.playerId);
      if (!result.ok) {
        client.send('room:error', { message: result.reason });
      }
    });

    this.onMessage('lobby:select_loadout', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player) return;
      const ok = this.simulation.handleSelectLoadout(player, this.state, raw);
      if (!ok) {
        client.send('room:error', { message: 'Invalid loadout or match already in progress' });
      }
    });

    this.onMessage('lobby:return_to_lobby', async (client) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player) return;

      const result = await this.matchController.returnEndedRoomToLobby(player.playerId);
      if (!result.ok) {
        client.send('room:error', { message: result.reason });
      }
    });

    this.onMessage('zombie:advance_city', async (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player) return;
      const requestedMap =
        typeof raw === 'object' && raw !== null && 'mapId' in raw
          ? UpdateConfigSchema.shape.mapId.safeParse((raw as { mapId?: unknown }).mapId)
          : null;
      const res = await this.matchController.advanceToNextZombieCity(
        player.playerId,
        requestedMap?.success ? requestedMap.data : undefined
      );
      if (!res.ok) {
        client.send('room:error', { message: res.reason });
      } else {
        this.broadcast('zombie:city_advanced', { mapId: res.nextMapId });
      }
    });

    this.onMessage('net:ping', (client, raw) => {
      const ts =
        typeof raw === 'object' && raw !== null && 'clientTs' in raw
          ? Number((raw as { clientTs: unknown }).clientTs)
          : 0;
      const pingMs =
        typeof raw === 'object' && raw !== null && 'lastRttMs' in raw
          ? Number((raw as { lastRttMs: unknown }).lastRttMs)
          : NaN;
      const player = this.resolveConnectedPlayer(client);
      if (player && Number.isFinite(pingMs) && pingMs >= 0 && pingMs < 5000) {
        player.pingMs = Math.round(pingMs);
      }
      client.send('net:pong', { clientTs: ts, serverTs: Date.now() });
    });

    this.onMessage('combat:input', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onPlayerInput?.(player, raw);
    });

    this.onMessage('combat:fire', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onPlayerFire?.(player, raw);
    });

    this.onMessage('combat:reload', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onPlayerReload?.(player, raw);
    });

    this.onMessage('combat:heal', (client) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onPlayerHeal?.(player);
    });

    this.onMessage('zombie:rescue', (client) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onZombieRescue?.(player);
    });

    this.onMessage('zombie:squad_order', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      const parsed = ZombieSquadOrderSchema.safeParse(raw ?? {});
      if (!parsed.success) return;
      this.simulation.handleZombieSquadOrder(this.state, player, parsed.data.order);
    });

    this.onMessage('vehicle:interact', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onVehicleInteract?.(player, raw);
    });

    this.onMessage('vehicle:drive', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onVehicleDrive?.(player, raw);
    });

    this.onMessage('vehicle:tank_fire', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onTankFire?.(player, raw);
    });

    this.onMessage('vehicle:heli_fire', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onTankFire?.(player, raw);
    });

    this.onMessage('artillery:fire', (client, raw) => {
      const player = this.resolveConnectedPlayer(client);
      if (!player || this.state.status !== 'IN_PROGRESS') return;
      this.combatHooks.onArtilleryFire?.(player, raw);
    });

    this.onMessage('*', (client, type) => {
      const player = this.resolveConnectedPlayer(client);
      if (player) {
        this.simulation.recordUnauthorizedMessage(player.playerId, type);
      }
      client.send('room:error', { message: `Unauthorized message type rejected` });
    });
  }

  protected resolveConnectedPlayer(client: Client): PlayerState | null {
    const playerId = this.playerIdBySessionId.get(client.sessionId);
    if (!playerId) return null;
    return this.state.players.get(playerId) ?? null;
  }

  private async stepServerSimulation(deltaMs: number): Promise<void> {
    const dt = Math.min(0.1, Math.max(0.001, deltaMs / 1000));
    this.state.serverTick = (this.state.serverTick + 1) >>> 0;
    this.combatHooks.onBeforeSimulationStep?.(dt);
    await this.matchController.stepLifecycle(dt);
  }
}

export function registerMultiplayerRoomTypes(server: Server): void {
  // Imported dynamically in DuelRoom / TeamBattleRoom registration from server index
  void SIMULATION_CONSTANTS;
  void server;
}
