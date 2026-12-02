import { Client as ColyseusClient, type Room as ColyseusRoom } from 'colyseus.js';
import * as THREE from 'three';
import {
  HEAL_CONSTANTS,
  SIMULATION_CONSTANTS,
  type AllySquadOrder,
  type ClientInputCommand,
  type DuelRuleset,
  type MultiplayerMapId,
  type MultiplayerMode,
  type PlayerStance,
  type RoomLifecycleStatus,
  type RoundPhase,
  type SharedVehicleTypeId,
  type TeamSide,
  type ZombieCityPhase,
  type ZombieMissionStyle,
} from '../../../../shared/multiplayerTypes';
import { getNextZombieCityMapId, ZOMBIE_ARCHETYPES, ZOMBIE_CITY_STAGES } from '../../../../shared/zombieOutbreak';
import { SHARED_WEAPON_SPECS, type SharedWeaponId } from '../../../../shared/weaponSpecs';
import type {
  HitboxRegion,
  KillFeedEntry,
  MinimapEntity,
  ScoreboardRow,
  WeaponId,
  ZombieHudState,
} from '../../contracts/game.contracts';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import {
  ZombieOutbreakVisuals,
  type ReplicatedAllySoldierLike,
  type ReplicatedCivilianLike,
  type ReplicatedReconZoneLike,
  type ReplicatedZombieLike,
} from '../combat/ZombieOutbreakVisuals';
import { ObjectPool } from '../core/ObjectPool';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { VehicleManager } from '../vehicle/VehicleManager';
import { WEAPON_REGISTRY } from '../weapons/WeaponRegistry';
import {
  createClientKinematicReplayStep,
  ReconciliationBuffer,
  type KinematicReplayStep,
} from './ReconciliationBuffer';
import {
  RemoteInterpolationBuffer,
  type InterpolatedEntityPose,
} from './RemoteInterpolationBuffer';

export interface ColyseusPlayerSchemaLike {
  playerId: string;
  sessionId: string;
  callsign: string;
  team: TeamSide;
  isHost: boolean;
  isBot?: boolean;
  ready: boolean;
  connected: boolean;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  stance: PlayerStance;
  hp: number;
  maxHp: number;
  activeSlot: number;
  activeWeaponId: SharedWeaponId;
  ammoInMag: number;
  ammoReserve: number;
  isReloading: boolean;
  medkits?: number;
  isHealing?: boolean;
  healProgress?: number;
  vehicleId?: string;
  seatIndex?: number;
  spawnProtectSec: number;
  respawnTimerSec: number;
  roundWins?: number;
  roundDamageDealt?: number;
  kills: number;
  deaths: number;
  headshots: number;
  damageDealt: number;
  score: number;
  lastAckSeq: number;
  pingMs: number;
}

export interface ColyseusVehicleSchemaLike {
  vehicleId: string;
  typeId: SharedVehicleTypeId;
  initialTeam: TeamSide;
  occupyingTeam: '' | TeamSide;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitchRad: number;
  rollRad: number;
  speedMps: number;
  rotorRpm?: number;
  turretYaw: number;
  cannonPitch: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  respawnTimerSec: number;
  cannonCooldownSec: number;
  driverPlayerId: string;
  occupantIds?: { length: number; [idx: number]: string; forEach?: (cb: (val: string) => void) => void };
}

export interface ColyseusGameStateLike {
  roomId: string;
  mode: MultiplayerMode;
  ruleset?: DuelRuleset;
  mapId?: MultiplayerMapId;
  mapVersion?: string;
  status: RoomLifecycleStatus;
  hostPlayerId: string;
  maxPlayers: number;
  scoreLimit: number;
  matchDurationSec: number;
  countdownSec: number;
  matchTimerSec: number;
  tatmadawScore: number;
  eaoScore: number;
  roundNumber?: number;
  roundPhase?: RoundPhase;
  roundPhaseTimerSec?: number;
  sidesSwitched?: boolean;
  roundWinnerTeam?: string;
  captureOwner?: string;
  captureLeadingTeam?: string;
  captureProgress?: number;
  captureContested?: boolean;
  zombieCityStage?: number;
  zombieMissionStyle?: ZombieMissionStyle;
  zombiePhase?: ZombieCityPhase;
  zombieWave?: number;
  zombieTotalInCity?: number;
  zombieKilledInCity?: number;
  civiliansSaved?: number;
  civiliansTotal?: number;
  reconCompleted?: number;
  reconTotal?: number;
  allySquadCount?: number;
  allySquadOrder?: AllySquadOrder;
  alliesAlive?: number;
  alliesSeated?: number;
  holdoutHp?: number;
  holdoutMaxHp?: number;
  liberatedCitiesCsv?: string;
  winnerTeam: string;
  winnerPlayerId: string;
  serverTick: number;
  players: Map<string, ColyseusPlayerSchemaLike>;
  vehicles?: Map<string, ColyseusVehicleSchemaLike>;
  allySoldiers?: Map<string, ReplicatedAllySoldierLike>;
  zombies?: Map<string, ReplicatedZombieLike>;
  civilians?: Map<string, ReplicatedCivilianLike>;
  reconZones?: Map<string, ReplicatedReconZoneLike>;
}

export interface PrivateLobbyPlayerView {
  readonly playerId: string;
  readonly callsign: string;
  readonly team: TeamSide;
  readonly isHost: boolean;
  readonly isBot?: boolean;
  readonly ready: boolean;
  readonly connected: boolean;
  readonly roundWins?: number;
  readonly kills: number;
  readonly deaths: number;
  readonly headshots: number;
  readonly score: number;
  readonly pingMs: number;
}

export interface PrivateLobbySnapshot {
  readonly inRoom: boolean;
  readonly colyseusRoomId: string;
  readonly dbRoomId: string;
  readonly roomCode: string | null;
  readonly mode: MultiplayerMode;
  readonly ruleset: DuelRuleset;
  readonly mapId: MultiplayerMapId;
  readonly mapVersion?: string;
  readonly status: RoomLifecycleStatus;
  readonly hostPlayerId: string;
  readonly selfPlayerId: string;
  readonly maxPlayers: number;
  readonly scoreLimit: number;
  readonly matchDurationSec: number;
  readonly countdownSec: number;
  readonly matchTimerSec: number;
  readonly tatmadawScore: number;
  readonly eaoScore: number;
  readonly roundNumber: number;
  readonly roundPhase: RoundPhase;
  readonly roundPhaseTimerSec: number;
  readonly sidesSwitched: boolean;
  readonly roundWinnerTeam: string;
  readonly captureOwner: string;
  readonly captureLeadingTeam: string;
  readonly captureProgress: number;
  readonly captureContested: boolean;
  readonly winnerTeam: string;
  readonly winnerPlayerId: string;
  readonly zombieCityStage: number;
  readonly zombiePhase: ZombieCityPhase;
  readonly zombieWave: number;
  readonly zombieKilledInCity: number;
  readonly zombieTotalInCity: number;
  readonly civiliansSaved: number;
  readonly civiliansTotal: number;
  readonly reconCompleted: number;
  readonly reconTotal: number;
  readonly allySquadCount?: number;
  readonly liberatedCities: readonly MultiplayerMapId[];
  readonly players: readonly PrivateLobbyPlayerView[];
  readonly lastError: string | null;
}

export interface ColyseusCallbacks {
  onLobbyStateChanged: (snapshot: PrivateLobbySnapshot) => void;
  onMatchCountdown: (seconds: number) => void;
  onMatchStarted: (payload: {
    mode: MultiplayerMode;
    ruleset: DuelRuleset;
    mapId: MultiplayerMapId;
    mapVersion?: string;
    localTeam: TeamSide;
    spawnX: number;
    spawnY: number;
    spawnZ: number;
    spawnYaw: number;
    scoreLimit: number;
    durationSec: number;
    roundNumber: number;
    roundPhase: RoundPhase;
    roundPhaseTimerSec: number;
  }) => void;
  onRoundStarted?: (payload: {
    roundNumber: number;
    sidesSwitched: boolean;
    localTeam: TeamSide;
    spawnX: number;
    spawnY: number;
    spawnZ: number;
    spawnYaw: number;
    tatmadawScore: number;
    eaoScore: number;
    matchTimerSec: number;
    roundPhase: RoundPhase;
    roundPhaseTimerSec: number;
  }) => void;
  onRoundEnded?: (payload: {
    roundNumber: number;
    winnerTeam: TeamSide | 'DRAW';
    tatmadawScore: number;
    eaoScore: number;
    sidesSwitchedNext: boolean;
  }) => void;
  onServerReconcilePosition: (x: number, y: number, z: number, hardSnap: boolean) => void;
  onAuthoritativeSelfSync: (sync: {
    hp: number;
    alive: boolean;
    respawnTimerSec: number;
    activeWeaponId: WeaponId;
    ammoInMag: number;
    ammoReserve: number;
    isReloading: boolean;
    medkits: number;
    isHealing: boolean;
    healProgress: number;
    vehicleId: string;
    seatIndex: number;
    tatmadawScore: number;
    eaoScore: number;
    matchTimerSec: number;
    scoreLimit: number;
    ruleset: DuelRuleset;
    roundNumber: number;
    roundPhase: RoundPhase;
    roundPhaseTimerSec: number;
    sidesSwitched: boolean;
    roundWinnerTeam: string;
    captureOwner: string;
    captureLeadingTeam: string;
    captureProgress: number;
    captureContested: boolean;
    kills: number;
    deaths: number;
    headshots: number;
    score: number;
  }) => void;
  onTankShotFx?: (fx: {
    eventId: number;
    attackerId: string;
    vehicleId: string;
    weaponId?: 'tank_cannon' | 'heli_cannon';
    team: TeamSide;
    origin: THREE.Vector3;
    endPoint: THREE.Vector3;
  }) => void;
  onVehicleDestroyedFx?: (fx: {
    eventId: number;
    vehicleId: string;
    pos: THREE.Vector3;
  }) => void;
  onArtilleryLaunchFx?: (fx: {
    eventId: number;
    attackerId: string;
    attackerTeam: TeamSide;
    origin: THREE.Vector3;
    targetX: number;
    targetZ: number;
  }) => void;
  onArtilleryImpactFx?: (fx: {
    eventId: number;
    attackerId: string;
    attackerTeam: TeamSide;
    pos: THREE.Vector3;
    radius: number;
  }) => void;
  onHealCompleted?: (pkt: { hp: number; medkits: number; eventId: number }) => void;
  onRemoteShotFx: (fx: {
    eventId: number;
    attackerId: string;
    team: TeamSide;
    weaponId: WeaponId;
    isExplosive: boolean;
    origin: THREE.Vector3;
    dir: THREE.Vector3;
    endPoint: THREE.Vector3;
  }) => void;
  onRemoteReloadFx: (fx: { eventId: number; playerId: string; weaponId: WeaponId; pos: THREE.Vector3 }) => void;
  onRemoteFootstepFx?: (pos: THREE.Vector3, sprinting: boolean, crouched: boolean) => void;
  onHitConfirmed: (hitbox: HitboxRegion, fatal: boolean, damage: number, eventId: number) => void;
  onLocalDamageTaken: (hpRemaining: number, origin: THREE.Vector3, damage: number, eventId: number) => void;
  onKillEvent: (entry: KillFeedEntry, isLocalVictim: boolean, eventId: number) => void;
  onPlayerRespawned: (pos: THREE.Vector3, yaw: number, eventId: number) => void;
  onMatchEnded: (summary: {
    winnerTeam: TeamSide | 'DRAW';
    winnerPlayerId: string | null;
    tatmadawScore: number;
    eaoScore: number;
    durationSec: number;
  }) => void;
}

interface RemoteVisualSlot {
  readonly playerId: string;
  team: TeamSide;
  callsign: string;
  rig: OperatorRigVisual;
  poolKey: 'TATMADAW' | 'EAO';
  readonly interp: RemoteInterpolationBuffer;
  readonly poseScratch: InterpolatedEntityPose;
  wasAlive: boolean;
  equippedWeaponId: WeaponId;
  vehicleId: string;
  seatIndex: number;
  stepTimer: number;
}

/**
 * Authoritative Event-ID Deduplicator to guarantee repeated or buffered WebSocket events
 * never trigger duplicate audio playback or kill feed entries.
 */
export class EventDeduplicator {
  private readonly seenSet = new Set<number>();
  private readonly order: number[] = [];

  public constructor(private readonly maxEntries = 256) {}

  public markAndCheckNew(eventId: number): boolean {
    if (this.seenSet.has(eventId)) return false;
    this.seenSet.add(eventId);
    this.order.push(eventId);
    if (this.order.length > this.maxEntries) {
      const oldest = this.order.shift();
      if (oldest !== undefined) this.seenSet.delete(oldest);
    }
    return true;
  }

  public clear(): void {
    this.seenSet.clear();
    this.order.length = 0;
  }
}

export function buildLobbySnapshotFromSchema(
  state: Partial<ColyseusGameStateLike> | undefined,
  meta: {
    readonly colyseusRoomId: string;
    readonly dbRoomId: string;
    readonly roomCode: string | null;
    readonly selfPlayerId: string;
    readonly selfPingMs: number;
    readonly lastError: string | null;
  } | null
): PrivateLobbySnapshot {
  if (!state || !meta) {
    return {
      inRoom: false,
      colyseusRoomId: '',
      dbRoomId: '',
      roomCode: null,
      mode: 'DUEL_1V1',
      ruleset: 'ELIMINATION_BO5',
      mapId: 'border_battlefield',
      status: 'LOBBY',
      hostPlayerId: '',
      selfPlayerId: '',
      maxPlayers: 2,
      scoreLimit: 3,
      matchDurationSec: SIMULATION_CONSTANTS.DEFAULT_MATCH_DURATION_SEC,
      countdownSec: 0,
      matchTimerSec: SIMULATION_CONSTANTS.DEFAULT_MATCH_DURATION_SEC,
      tatmadawScore: 0,
      eaoScore: 0,
      roundNumber: 1,
      roundPhase: 'ACTIVE',
      roundPhaseTimerSec: 0,
      sidesSwitched: false,
      roundWinnerTeam: '',
      captureOwner: '',
      captureLeadingTeam: '',
      captureProgress: 0,
      captureContested: false,
      winnerTeam: '',
      winnerPlayerId: '',
      zombieCityStage: 1,
      zombiePhase: 'RECON',
      zombieWave: 1,
      zombieKilledInCity: 0,
      zombieTotalInCity: 0,
      civiliansSaved: 0,
      civiliansTotal: 0,
      reconCompleted: 0,
      reconTotal: 0,
      liberatedCities: [],
      players: [],
      lastError: meta?.lastError ?? null,
    };
  }

  const players: PrivateLobbyPlayerView[] = [];
  state.players?.forEach((p) => {
    players.push({
      playerId: p.playerId ?? '',
      callsign: p.callsign ?? 'OPERATOR',
      team: p.team ?? 'TATMADAW',
      isHost: Boolean(p.isHost),
      isBot: Boolean(p.isBot),
      ready: Boolean(p.ready),
      connected: p.connected ?? true,
      roundWins: Number.isFinite(p.roundWins) ? p.roundWins : 0,
      kills: Number.isFinite(p.kills) ? p.kills : 0,
      deaths: Number.isFinite(p.deaths) ? p.deaths : 0,
      headshots: Number.isFinite(p.headshots) ? p.headshots : 0,
      score: Number.isFinite(p.score) ? p.score : 0,
      pingMs:
        p.playerId === meta.selfPlayerId
          ? meta.selfPingMs
          : Number.isFinite(p.pingMs)
            ? p.pingMs
            : 0,
    });
  });

  const matchDurationSec = Number.isFinite(state.matchDurationSec)
    ? (state.matchDurationSec as number)
    : SIMULATION_CONSTANTS.DEFAULT_MATCH_DURATION_SEC;

  return {
    inRoom: true,
    colyseusRoomId: meta.colyseusRoomId,
    dbRoomId: meta.dbRoomId,
    roomCode: meta.roomCode,
    mode: state.mode ?? 'DUEL_1V1',
    ruleset: state.ruleset ?? 'DEATHMATCH',
    mapId: state.mapId ?? 'sector_zero',
    mapVersion: state.mapVersion ?? '1.0.0',
    status: state.status ?? 'LOBBY',
    hostPlayerId: state.hostPlayerId ?? '',
    selfPlayerId: meta.selfPlayerId,
    maxPlayers: Number.isFinite(state.maxPlayers) ? (state.maxPlayers as number) : 2,
    scoreLimit: Number.isFinite(state.scoreLimit) ? (state.scoreLimit as number) : 10,
    matchDurationSec,
    countdownSec: Number.isFinite(state.countdownSec) ? (state.countdownSec as number) : 0,
    matchTimerSec: Number.isFinite(state.matchTimerSec)
      ? Math.ceil(state.matchTimerSec as number)
      : matchDurationSec,
    tatmadawScore: Number.isFinite(state.tatmadawScore) ? (state.tatmadawScore as number) : 0,
    eaoScore: Number.isFinite(state.eaoScore) ? (state.eaoScore as number) : 0,
    roundNumber: Number.isFinite(state.roundNumber) ? (state.roundNumber as number) : 1,
    roundPhase: state.roundPhase ?? 'ACTIVE',
    roundPhaseTimerSec: Number.isFinite(state.roundPhaseTimerSec)
      ? (state.roundPhaseTimerSec as number)
      : 0,
    sidesSwitched: Boolean(state.sidesSwitched),
    roundWinnerTeam: state.roundWinnerTeam ?? '',
    captureOwner: state.captureOwner ?? '',
    captureLeadingTeam: state.captureLeadingTeam ?? '',
    captureProgress: Number.isFinite(state.captureProgress)
      ? (state.captureProgress as number)
      : 0,
    captureContested: Boolean(state.captureContested),
    winnerTeam: state.winnerTeam ?? '',
    winnerPlayerId: state.winnerPlayerId ?? '',
    zombieCityStage: Number.isFinite(state.zombieCityStage) ? (state.zombieCityStage as number) : 1,
    zombiePhase: state.zombiePhase ?? 'RECON',
    zombieWave: Number.isFinite(state.zombieWave) ? (state.zombieWave as number) : 1,
    zombieKilledInCity: Number.isFinite(state.zombieKilledInCity)
      ? (state.zombieKilledInCity as number)
      : 0,
    zombieTotalInCity: Number.isFinite(state.zombieTotalInCity)
      ? (state.zombieTotalInCity as number)
      : 0,
    civiliansSaved: Number.isFinite(state.civiliansSaved) ? (state.civiliansSaved as number) : 0,
    civiliansTotal: Number.isFinite(state.civiliansTotal) ? (state.civiliansTotal as number) : 0,
    reconCompleted: Number.isFinite(state.reconCompleted) ? (state.reconCompleted as number) : 0,
    reconTotal: Number.isFinite(state.reconTotal) ? (state.reconTotal as number) : 0,
    allySquadCount: Number.isFinite(state.allySquadCount)
      ? (state.allySquadCount as number)
      : SIMULATION_CONSTANTS.ZOMBIE_DEFAULT_ALLY_SQUAD,
    liberatedCities: (state.liberatedCitiesCsv ?? '')
      .split(',')
      .filter((x): x is MultiplayerMapId => Boolean(x)),
    players,
    lastError: meta.lastError,
  };
}

export function formatLobbySnapshotHash(snap: PrivateLobbySnapshot): string {
  const safeCountdown = Number.isFinite(snap.countdownSec) ? snap.countdownSec : 0;
  return `${snap.inRoom}|${snap.status}|${snap.roomCode}|${snap.ruleset}|${snap.mapId}|${safeCountdown.toFixed(1)}|${snap.tatmadawScore}|${snap.eaoScore}|${snap.roundNumber}|${snap.roundPhase}|${snap.sidesSwitched}|${snap.scoreLimit}|${snap.matchDurationSec}|${snap.allySquadCount ?? 0}|${snap.zombiePhase}|${snap.reconCompleted}/${snap.reconTotal}|${snap.civiliansSaved}/${snap.civiliansTotal}|${snap.zombieKilledInCity}|${snap.liberatedCities.join(',')}|${snap.lastError}|${snap.players.map((p) => `${p.playerId}:${p.team}:${p.ready}:${p.connected}:${p.kills}:${p.roundWins ?? 0}`).join(',')}`;
}

export class ColyseusMultiplayerManager {
  private sdkClient: ColyseusClient | null = null;
  private room: ColyseusRoom<ColyseusGameStateLike> | null = null;
  private lastSeatMeta: {
    dbRoomId: string;
    colyseusRoomId: string;
    roomCode: string | null;
    playerId: string;
  } | null = null;

  public connected = false;
  public selfPlayerId = '';
  public selfTeam: TeamSide = 'EAO';
  public pingMs = 0;

  private seq = 0;
  private lastSelfAlive = true;
  private lastLobbyPublishMs = 0;
  private lastLobbyHash = '';
  private lastError: string | null = null;
  private pingIntervalId: number | null = null;
  private reconnectToken: string | null = null;
  private interpBufferMs: number = SIMULATION_CONSTANTS.DEFAULT_INTERP_BUFFER_MS;
  private lastPatchArrivalMs = 0;
  private smoothedPatchIntervalMs = 1000 / SIMULATION_CONSTANTS.SNAPSHOT_RATE_HZ;
  private smoothedPatchJitterMs = 6;
  private pendingAckDirty = false;

  private readonly reconciliation = new ReconciliationBuffer(128);
  private readonly eventDedup = new EventDeduplicator(256);
  private readonly remoteSlots = new Map<string, RemoteVisualSlot>();
  private readonly rigPools = new Map<'TATMADAW' | 'EAO', ObjectPool<OperatorRigVisual>>();

  // Pre-allocated scratch vectors for zero per-frame allocations
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();

  private vehicleManager: VehicleManager | null = null;
  private driveSeq = 0;
  private readonly zombieVisuals: ZombieOutbreakVisuals;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly callbacks: ColyseusCallbacks
  ) {
    this.zombieVisuals = new ZombieOutbreakVisuals(assets);
    this.sceneRoot.add(this.zombieVisuals.root);
  }

  public setVehicleManager(vm: VehicleManager | null): void {
    this.vehicleManager = vm;
  }

  public setInterpolationBufferMs(ms: number): void {
    this.interpBufferMs = Math.max(35, Math.min(250, ms));
    for (const slot of this.remoteSlots.values()) {
      slot.interp.setBufferMs(this.interpBufferMs);
    }
  }

  public getInterpolationBufferMs(): number {
    return this.interpBufferMs;
  }

  private getOrCreatePool(team: 'TATMADAW' | 'EAO'): ObjectPool<OperatorRigVisual> {
    let pool = this.rigPools.get(team);
    if (!pool) {
      pool = new ObjectPool<OperatorRigVisual>(
        team === 'TATMADAW' ? 2 : 2,
        () => new OperatorRigVisual(this.assets, team, false, 'RIFLEMAN'),
        (rig) => {
          rig.resetAfterRespawn();
          rig.root.visible = false;
          this.sceneRoot.remove(rig.root);
        }
      );
      this.rigPools.set(team, pool);
    }
    return pool;
  }

  private resolveWsEndpoint(): string {
    const customWs = (import.meta.env.VITE_MP_WS_URL ?? '').trim().replace(/\/+$/, '');
    if (customWs) return customWs;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/colyseus`;
  }

  public async connectWithSeatReservation(params: {
    reservation: Parameters<ColyseusClient['consumeSeatReservation']>[0];
    dbRoomId: string;
    colyseusRoomId: string;
    roomCode: string | null;
    playerId: string;
  }): Promise<void> {
    await this.disconnect(true);

    this.lastSeatMeta = {
      dbRoomId: params.dbRoomId,
      colyseusRoomId: params.colyseusRoomId,
      roomCode: params.roomCode,
      playerId: params.playerId,
    };
    this.selfPlayerId = params.playerId;
    this.lastError = null;
    this.seq = 0;
    this.lastPatchArrivalMs = 0;
    this.smoothedPatchIntervalMs = 1000 / SIMULATION_CONSTANTS.SNAPSHOT_RATE_HZ;
    this.smoothedPatchJitterMs = 6;
    this.interpBufferMs = SIMULATION_CONSTANTS.DEFAULT_INTERP_BUFFER_MS;
    this.pendingAckDirty = false;
    this.reconciliation.clear();
    this.eventDedup.clear();

    const client = new ColyseusClient(this.resolveWsEndpoint());
    this.sdkClient = client;

    const room = await client.consumeSeatReservation<ColyseusGameStateLike>(params.reservation);
    this.bindRoomInstance(room);
  }

  public async tryReconnect(): Promise<boolean> {
    if (!this.sdkClient || !this.reconnectToken) return false;
    try {
      const room = await this.sdkClient.reconnect<ColyseusGameStateLike>(this.reconnectToken);
      this.bindRoomInstance(room);
      return true;
    } catch {
      return false;
    }
  }

  private bindRoomInstance(room: ColyseusRoom<ColyseusGameStateLike>): void {
    this.room = room;
    this.connected = true;
    this.reconnectToken = room.reconnectionToken;

    if (this.pingIntervalId !== null) {
      window.clearInterval(this.pingIntervalId);
    }
    const sendPingSample = (): void => {
      if (this.room && this.connected) {
        this.room.send('net:ping', {
          clientTs: Math.round(performance.now()),
          lastRttMs: this.pingMs,
        });
      }
    };
    sendPingSample();
    this.pingIntervalId = window.setInterval(sendPingSample, 1500);

    room.onMessage('net:pong', (pkt: { clientTs: number }) => {
      const sample = Math.max(1, Math.round(performance.now() - pkt.clientTs));
      this.pingMs = this.pingMs <= 0 ? sample : Math.round(this.pingMs * 0.65 + sample * 0.35);
    });

    room.onMessage('room:welcome', (pkt: { playerId: string; team?: TeamSide }) => {
      this.selfPlayerId = pkt.playerId;
      if (pkt.team) this.selfTeam = pkt.team;
      this.publishLobbySnapshot(true);
    });

    room.onMessage('room:error', (pkt: { message: string }) => {
      this.lastError = pkt.message;
      this.publishLobbySnapshot(true);
    });

    room.onMessage('match:countdown', (pkt: { seconds: number }) => {
      this.callbacks.onMatchCountdown(pkt.seconds);
      this.publishLobbySnapshot(true);
    });

    room.onMessage(
      'match:started',
      (pkt: {
        mode: MultiplayerMode;
        ruleset?: DuelRuleset;
        mapId?: MultiplayerMapId;
        durationSec: number;
        scoreLimit: number;
        roundNumber?: number;
      }) => {
        this.reconciliation.clear();
        this.lastSelfAlive = true;
        const self = room.state.players?.get(this.selfPlayerId);
        if (self) {
          this.selfTeam = self.team;
          const resolvedRuleset: DuelRuleset = pkt.ruleset ?? room.state.ruleset ?? 'DEATHMATCH';
          this.callbacks.onMatchStarted({
            mode: pkt.mode,
            ruleset: resolvedRuleset,
            mapId: pkt.mapId ?? room.state.mapId ?? 'sector_zero',
            mapVersion: (pkt as { mapVersion?: string }).mapVersion ?? room.state.mapVersion ?? '1.0.0',
            localTeam: self.team,
            spawnX: self.x,
            spawnY: self.y,
            spawnZ: self.z,
            spawnYaw: self.yaw,
            scoreLimit: pkt.scoreLimit,
            durationSec: pkt.durationSec,
            roundNumber: pkt.roundNumber ?? room.state.roundNumber ?? 1,
            roundPhase:
              room.state.roundPhase ??
              (resolvedRuleset === 'ELIMINATION_BO5' ? 'PRE_ROUND' : 'ACTIVE'),
            roundPhaseTimerSec:
              room.state.roundPhaseTimerSec ??
              (resolvedRuleset === 'ELIMINATION_BO5' ? SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC : 0),
          });
        }
        this.publishLobbySnapshot(true);
      }
    );

    room.onMessage(
      'round:started',
      (pkt: {
        roundNumber: number;
        sidesSwitched: boolean;
        tatmadawScore: number;
        eaoScore: number;
      }) => {
        this.reconciliation.clear();
        this.lastSelfAlive = true;
        for (const slot of this.remoteSlots.values()) {
          slot.rig.resetAfterRespawn();
        }
        const self = room.state.players?.get(this.selfPlayerId);
        if (self) {
          this.selfTeam = self.team;
          this.callbacks.onRoundStarted?.({
            roundNumber: pkt.roundNumber,
            sidesSwitched: pkt.sidesSwitched,
            localTeam: self.team,
            spawnX: self.x,
            spawnY: self.y,
            spawnZ: self.z,
            spawnYaw: self.yaw,
            tatmadawScore: pkt.tatmadawScore,
            eaoScore: pkt.eaoScore,
            matchTimerSec: room.state.matchTimerSec ?? SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC,
            roundPhase: room.state.roundPhase ?? 'PRE_ROUND',
            roundPhaseTimerSec:
              room.state.roundPhaseTimerSec ?? SIMULATION_CONSTANTS.DUEL_PRE_ROUND_SEC,
          });
        }
        this.publishLobbySnapshot(true);
      }
    );

    room.onMessage(
      'round:ended',
      (pkt: {
        roundNumber: number;
        winnerTeam: TeamSide | 'DRAW';
        tatmadawScore: number;
        eaoScore: number;
        sidesSwitchedNext: boolean;
      }) => {
        this.callbacks.onRoundEnded?.(pkt);
        this.publishLobbySnapshot(true);
      }
    );

    room.onMessage(
      'combat:shot_fx',
      (pkt: {
        eventId: number;
        attackerId: string;
        team?: TeamSide;
        weaponId: WeaponId;
        isExplosive?: boolean;
        origin: [number, number, number];
        dir: [number, number, number];
        endPoint: [number, number, number];
      }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        if (pkt.attackerId === this.selfPlayerId) return;

        const shooterSlot = this.remoteSlots.get(pkt.attackerId);
        shooterSlot?.rig.triggerMuzzleFlash();

        this.tmpVecA.set(pkt.origin[0], pkt.origin[1], pkt.origin[2]);
        this.tmpVecB.set(pkt.dir[0], pkt.dir[1], pkt.dir[2]);
        this.tmpVecC.set(pkt.endPoint[0], pkt.endPoint[1], pkt.endPoint[2]);

        this.callbacks.onRemoteShotFx({
          eventId: pkt.eventId,
          attackerId: pkt.attackerId,
          team: pkt.team ?? shooterSlot?.team ?? 'TATMADAW',
          weaponId: pkt.weaponId,
          isExplosive: Boolean(pkt.isExplosive ?? SHARED_WEAPON_SPECS[pkt.weaponId]?.isRocketLauncher),
          origin: this.tmpVecA.clone(),
          dir: this.tmpVecB.clone(),
          endPoint: this.tmpVecC.clone(),
        });
      }
    );

    room.onMessage(
      'combat:artillery_launch',
      (pkt: {
        eventId: number;
        attackerId: string;
        attackerTeam: TeamSide;
        origin: [number, number, number];
        targetX: number;
        targetZ: number;
      }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        this.callbacks.onArtilleryLaunchFx?.({
          eventId: pkt.eventId,
          attackerId: pkt.attackerId,
          attackerTeam: pkt.attackerTeam,
          origin: new THREE.Vector3(pkt.origin[0], pkt.origin[1], pkt.origin[2]),
          targetX: pkt.targetX,
          targetZ: pkt.targetZ,
        });
      }
    );

    room.onMessage(
      'combat:artillery_impact',
      (pkt: {
        eventId: number;
        attackerId: string;
        attackerTeam: TeamSide;
        pos: [number, number, number];
        radius: number;
      }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        this.callbacks.onArtilleryImpactFx?.({
          eventId: pkt.eventId,
          attackerId: pkt.attackerId,
          attackerTeam: pkt.attackerTeam,
          pos: new THREE.Vector3(pkt.pos[0], pkt.pos[1], pkt.pos[2]),
          radius: pkt.radius,
        });
      }
    );

    room.onMessage(
      'combat:reload_fx',
      (pkt: { eventId: number; playerId: string; weaponId: WeaponId }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        if (pkt.playerId === this.selfPlayerId) return;
        const slot = this.remoteSlots.get(pkt.playerId);
        const pos = slot
          ? new THREE.Vector3(slot.poseScratch.x, slot.poseScratch.y + 1.2, slot.poseScratch.z)
          : new THREE.Vector3();
        this.callbacks.onRemoteReloadFx({
          eventId: pkt.eventId,
          playerId: pkt.playerId,
          weaponId: pkt.weaponId,
          pos,
        });
      }
    );

    room.onMessage(
      'combat:hit_confirmed',
      (pkt: { eventId: number; zone: HitboxRegion; fatal: boolean; damage: number }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        this.callbacks.onHitConfirmed(pkt.zone, pkt.fatal, pkt.damage, pkt.eventId);
      }
    );

    room.onMessage(
      'combat:damage_taken',
      (pkt: {
        eventId: number;
        hpRemaining: number;
        origin: [number, number, number];
        damage: number;
      }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        this.callbacks.onLocalDamageTaken(
          pkt.hpRemaining,
          new THREE.Vector3(pkt.origin[0], pkt.origin[1], pkt.origin[2]),
          pkt.damage,
          pkt.eventId
        );
      }
    );

    room.onMessage(
      'combat:kill_event',
      (pkt: {
        eventId: number;
        killerId: string;
        killerCallsign: string;
        killerTeam: TeamSide;
        victimId: string;
        victimCallsign: string;
        victimTeam: TeamSide;
        weaponId: WeaponId;
        headshot: boolean;
      }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        const weaponName =
          pkt.weaponId === ('tank_cannon' as string)
            ? '105MM TANK CANNON'
            : pkt.weaponId === ('heli_cannon' as string)
              ? '20MM HELI AUTOCANNON'
              : pkt.weaponId === ('vehicle_blast' as string)
                ? 'VEHICLE EXPLOSION'
                : pkt.weaponId === ('vehicle_ram' as string)
                  ? 'VEHICLE IMPACT'
                  : (WEAPON_REGISTRY[pkt.weaponId]?.name ?? pkt.weaponId);
        this.callbacks.onKillEvent(
          {
            id: `${pkt.eventId}`,
            killer: pkt.killerCallsign,
            killerTeam: pkt.killerTeam,
            victim: pkt.victimCallsign,
            victimTeam: pkt.victimTeam,
            weaponName,
            headshot: pkt.headshot,
            isPlayerKiller: pkt.killerId === this.selfPlayerId,
            timestamp: performance.now(),
          },
          pkt.victimId === this.selfPlayerId,
          pkt.eventId
        );
      }
    );

    room.onMessage(
      'combat:respawned',
      (pkt: { eventId: number; playerId: string; pos: [number, number, number]; yaw: number }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        if (pkt.playerId === this.selfPlayerId) {
          this.lastSelfAlive = true;
          this.reconciliation.clear();
          this.callbacks.onPlayerRespawned(
            new THREE.Vector3(pkt.pos[0], pkt.pos[1], pkt.pos[2]),
            pkt.yaw,
            pkt.eventId
          );
        } else {
          const remote = this.remoteSlots.get(pkt.playerId);
          remote?.rig.resetAfterRespawn();
        }
      }
    );

    room.onMessage(
      'match:ended',
      (pkt: {
        winnerTeam: TeamSide | 'DRAW';
        winnerPlayerId: string | null;
        tatmadawScore: number;
        eaoScore: number;
        durationSec: number;
      }) => {
        this.callbacks.onMatchEnded(pkt);
        this.publishLobbySnapshot(true);
      }
    );

    room.onMessage(
      'vehicle:tank_shot_fx',
      (pkt: {
        eventId: number;
        attackerId: string;
        vehicleId: string;
        weaponId?: 'tank_cannon' | 'heli_cannon';
        team: TeamSide;
        origin: [number, number, number];
        endPoint: [number, number, number];
      }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        this.vehicleManager?.triggerTankRecoil(pkt.vehicleId);
        this.callbacks.onTankShotFx?.({
          eventId: pkt.eventId,
          attackerId: pkt.attackerId,
          vehicleId: pkt.vehicleId,
          weaponId: pkt.weaponId,
          team: pkt.team,
          origin: new THREE.Vector3(pkt.origin[0], pkt.origin[1], pkt.origin[2]),
          endPoint: new THREE.Vector3(pkt.endPoint[0], pkt.endPoint[1], pkt.endPoint[2]),
        });
      }
    );

    room.onMessage(
      'vehicle:destroyed_fx',
      (pkt: { eventId: number; vehicleId: string; pos: [number, number, number] }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        this.callbacks.onVehicleDestroyedFx?.({
          eventId: pkt.eventId,
          vehicleId: pkt.vehicleId,
          pos: new THREE.Vector3(pkt.pos[0], pkt.pos[1], pkt.pos[2]),
        });
      }
    );

    room.onMessage(
      'combat:heal_fx',
      (pkt: { eventId: number; playerId: string; hp: number; medkits: number }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        if (pkt.playerId === this.selfPlayerId) {
          this.callbacks.onHealCompleted?.(pkt);
        }
      }
    );

    room.onMessage(
      'zombie:ally_shot_fx',
      (pkt: {
        eventId: number;
        allyId: string;
        origin: [number, number, number];
        endPoint: [number, number, number];
      }) => {
        if (!this.eventDedup.markAndCheckNew(pkt.eventId)) return;
        const orig = new THREE.Vector3(pkt.origin[0], pkt.origin[1], pkt.origin[2]);
        const end = new THREE.Vector3(pkt.endPoint[0], pkt.endPoint[1], pkt.endPoint[2]);
        const dir = end.clone().sub(orig).normalize();
        this.callbacks.onRemoteShotFx({
          eventId: pkt.eventId,
          attackerId: pkt.allyId,
          team: 'TATMADAW',
          weaponId: 'ma1_carbine',
          isExplosive: false,
          origin: orig,
          dir,
          endPoint: end,
        });
      }
    );

    room.onStateChange((state) => {
      this.onAuthoritativeStatePatch(state);
    });

    room.onLeave((code) => {
      this.connected = false;
      if (this.pingIntervalId !== null) {
        window.clearInterval(this.pingIntervalId);
        this.pingIntervalId = null;
      }
      if (code === 1000 || code >= 4000) {
        this.publishLobbySnapshot(true);
      } else {
        // Attempt graceful reconnect once on abnormal network close
        void this.tryReconnect();
      }
    });

    this.publishLobbySnapshot(true);
  }

  private onAuthoritativeStatePatch(state: ColyseusGameStateLike): void {
    const nowMs = performance.now();
    if (this.lastPatchArrivalMs > 0) {
      const deltaMs = Math.max(5, Math.min(250, nowMs - this.lastPatchArrivalMs));
      const diff = Math.abs(deltaMs - this.smoothedPatchIntervalMs);
      this.smoothedPatchIntervalMs = this.smoothedPatchIntervalMs * 0.85 + deltaMs * 0.15;
      this.smoothedPatchJitterMs = this.smoothedPatchJitterMs * 0.85 + diff * 0.15;
      // Adaptive interpolation buffer: ~50ms on clean 30Hz LAN/low-jitter links, scales smoothly under jitter
      const adaptiveTarget = Math.max(
        48,
        Math.min(135, Math.round(this.smoothedPatchIntervalMs * 1.35 + this.smoothedPatchJitterMs * 2.0))
      );
      this.interpBufferMs = this.interpBufferMs * 0.8 + adaptiveTarget * 0.2;
    }
    this.lastPatchArrivalMs = nowMs;

    const self = state.players?.get(this.selfPlayerId);

    if (this.vehicleManager && state.vehicles && state.status === 'IN_PROGRESS') {
      state.vehicles.forEach((v) => {
        const occIds: string[] = [];
        const occNames: string[] = [];
        const len = v.occupantIds?.length ?? 0;
        for (let i = 0; i < len; i++) {
          const id = v.occupantIds?.[i] ?? '';
          occIds.push(id);
          if (id) {
            const p = state.players?.get(id);
            occNames.push(p?.callsign ?? id);
          }
        }
        this.vehicleManager?.syncNetworkVehicle({
          id: v.vehicleId,
          typeId: v.typeId,
          faction: v.initialTeam,
          x: v.x,
          y: v.y,
          z: v.z,
          yaw: v.yaw,
          pitchRad: v.pitchRad,
          rollRad: v.rollRad,
          speedMps: v.speedMps,
          rotorRpm: v.rotorRpm,
          turretYaw: v.turretYaw,
          cannonPitch: v.cannonPitch,
          hp: v.hp,
          maxHp: v.maxHp,
          destroyed: v.destroyed,
          cannonCooldownSec: v.cannonCooldownSec,
          occupantIds: occIds,
          occupantCallsigns: occNames,
        });
      });
    }

    if (state.mode === 'ZOMBIE_COOP' && state.status === 'IN_PROGRESS') {
      this.zombieVisuals.root.visible = true;
      this.zombieVisuals.syncState(
        state.mapId ?? 'city_district',
        state.zombies,
        state.civilians,
        state.reconZones,
        state.allySoldiers
      );
    } else {
      this.zombieVisuals.clearAll();
      this.zombieVisuals.root.visible = false;
    }

    if (self) {
      this.pendingAckDirty = true;
      this.selfTeam = self.team ?? this.selfTeam;
      const selfVehId = self.vehicleId ?? '';
      const selfSeat = Number.isFinite(self.seatIndex) ? (self.seatIndex as number) : -1;
      if (state.status === 'IN_PROGRESS') {
        this.vehicleManager?.syncLocalNetworkOccupancy(selfVehId, selfSeat);
      }
      this.callbacks.onAuthoritativeSelfSync({
        hp: Number.isFinite(self.hp) ? self.hp : 100,
        alive: self.alive ?? true,
        respawnTimerSec: Number.isFinite(self.respawnTimerSec) ? self.respawnTimerSec : 0,
        activeWeaponId: self.activeWeaponId ?? 'ma1_carbine',
        ammoInMag: Number.isFinite(self.ammoInMag) ? self.ammoInMag : 0,
        ammoReserve: Number.isFinite(self.ammoReserve) ? self.ammoReserve : 0,
        isReloading: Boolean(self.isReloading),
        medkits: Number.isFinite(self.medkits) ? (self.medkits as number) : HEAL_CONSTANTS.STARTING_MEDKITS,
        isHealing: Boolean(self.isHealing),
        healProgress: Number.isFinite(self.healProgress) ? (self.healProgress as number) : 0,
        vehicleId: selfVehId,
        seatIndex: selfSeat,
        tatmadawScore: Number.isFinite(state.tatmadawScore) ? state.tatmadawScore : 0,
        eaoScore: Number.isFinite(state.eaoScore) ? state.eaoScore : 0,
        matchTimerSec: Number.isFinite(state.matchTimerSec) ? state.matchTimerSec : 480,
        scoreLimit: Number.isFinite(state.scoreLimit) ? state.scoreLimit : 10,
        ruleset: state.ruleset ?? 'DEATHMATCH',
        roundNumber: Number.isFinite(state.roundNumber) ? (state.roundNumber as number) : 1,
        roundPhase: state.roundPhase ?? 'ACTIVE',
        roundPhaseTimerSec: Number.isFinite(state.roundPhaseTimerSec)
          ? (state.roundPhaseTimerSec as number)
          : 0,
        sidesSwitched: Boolean(state.sidesSwitched),
        roundWinnerTeam: state.roundWinnerTeam ?? '',
        captureOwner: state.captureOwner ?? '',
        captureLeadingTeam: state.captureLeadingTeam ?? '',
        captureProgress: Number.isFinite(state.captureProgress)
          ? (state.captureProgress as number)
          : 0,
        captureContested: Boolean(state.captureContested),
        kills: Number.isFinite(self.kills) ? self.kills : 0,
        deaths: Number.isFinite(self.deaths) ? self.deaths : 0,
        headshots: Number.isFinite(self.headshots) ? self.headshots : 0,
        score: Number.isFinite(self.score) ? self.score : 0,
      });

      if (!this.lastSelfAlive && self.alive) {
        this.lastSelfAlive = true;
        this.reconciliation.clear();
        this.callbacks.onPlayerRespawned(new THREE.Vector3(self.x, self.y, self.z), self.yaw, -1);
      } else {
        this.lastSelfAlive = self.alive;
      }
    }

    // Update remote player interpolation buffers & pooled visual rigs
    const seenIds = new Set<string>();
    state.players?.forEach((p, id) => {
      if (id === this.selfPlayerId) return;
      seenIds.add(id);

      let slot = this.remoteSlots.get(id);
      const isFriendly = p.team === this.selfTeam;
      if (!slot || slot.poolKey !== p.team) {
        if (slot) {
          this.getOrCreatePool(slot.poolKey).release(slot.rig);
          this.remoteSlots.delete(id);
        }
        const rig = this.getOrCreatePool(p.team).acquire();
        rig.setAllyStatus(isFriendly);
        rig.equipWeaponVisual(p.activeWeaponId, this.assets);
        rig.root.visible = state.status === 'IN_PROGRESS';
        this.sceneRoot.add(rig.root);

        const interp = new RemoteInterpolationBuffer(this.interpBufferMs);
        slot = {
          playerId: id,
          team: p.team,
          callsign: p.callsign,
          rig,
          poolKey: p.team,
          interp,
          poseScratch: {
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: p.yaw,
            horizontalSpeed: 0,
            crouched: p.stance === 'CROUCH' || p.stance === 'PRONE',
            sprinting: p.stance === 'SPRINT',
            alive: p.alive,
            reloading: p.isReloading,
            weaponId: p.activeWeaponId,
          },
          wasAlive: p.alive,
          equippedWeaponId: p.activeWeaponId,
          vehicleId: p.vehicleId ?? '',
          seatIndex: Number.isFinite(p.seatIndex) ? (p.seatIndex as number) : -1,
          stepTimer: 0,
        };
        this.remoteSlots.set(id, slot);
      } else {
        slot.rig.setAllyStatus(isFriendly);
        slot.callsign = p.callsign;
        slot.team = p.team;
        slot.vehicleId = p.vehicleId ?? '';
        slot.seatIndex = Number.isFinite(p.seatIndex) ? (p.seatIndex as number) : -1;
        slot.rig.root.visible = state.status === 'IN_PROGRESS';
        if (slot.equippedWeaponId !== p.activeWeaponId) {
          slot.equippedWeaponId = p.activeWeaponId;
          slot.rig.equipWeaponVisual(p.activeWeaponId, this.assets);
        }
      }

      slot.interp.setBufferMs(this.interpBufferMs);
      slot.interp.pushSnapshot({
        timestampMs: nowMs,
        x: p.x,
        y: p.y,
        z: p.z,
        vx: Number.isFinite(p.vx) ? p.vx : undefined,
        vy: Number.isFinite(p.vy) ? p.vy : undefined,
        vz: Number.isFinite(p.vz) ? p.vz : undefined,
        yaw: p.yaw,
        stance: p.stance,
        alive: p.alive,
        isReloading: p.isReloading,
        weaponId: p.activeWeaponId,
      });
    });

    for (const [id, slot] of this.remoteSlots) {
      if (!seenIds.has(id)) {
        slot.interp.clear();
        this.getOrCreatePool(slot.poolKey).release(slot.rig);
        this.remoteSlots.delete(id);
      }
    }

    // Throttle React lobby updates so 20 Hz gameplay patches never flood React!
    const shouldThrottleLobby = state.status === 'IN_PROGRESS';
    if (!shouldThrottleLobby || nowMs - this.lastLobbyPublishMs >= 250) {
      this.publishLobbySnapshot(false);
    }
  }

  public reconcileLocalPlayer(
    currentFeetPos: THREE.Vector3,
    weaponSlotIds?: readonly [SharedWeaponId, SharedWeaponId, SharedWeaponId],
    replayStep?: KinematicReplayStep
  ): void {
    if (!this.pendingAckDirty) return;
    this.pendingAckDirty = false;
    const state = this.room?.state;
    const self = state?.players?.get(this.selfPlayerId);
    if (!self || !self.alive || state?.status !== 'IN_PROGRESS') return;
    if (self.vehicleId) {
      this.reconciliation.clear();
      return;
    }

    const activeMapId: MultiplayerMapId = state.mapId ?? 'sector_zero';
    const effectiveReplay =
      replayStep ??
      (weaponSlotIds
        ? createClientKinematicReplayStep(self.vx, self.vy, self.vz, weaponSlotIds, activeMapId)
        : undefined);

    const adj = this.reconciliation.reconcile(
      self.lastAckSeq,
      self.x,
      self.y,
      self.z,
      currentFeetPos.x,
      currentFeetPos.y,
      currentFeetPos.z,
      effectiveReplay
    );
    if (adj.shouldCorrect) {
      this.callbacks.onServerReconcilePosition(
        adj.targetX,
        adj.targetY,
        adj.targetZ,
        adj.hardSnap
      );
    }
  }

  public sendMoveInputFrame(
    cmdWithoutSeq: Omit<ClientInputCommand, 'seq'>,
    predictedPos: THREE.Vector3
  ): number {
    if (!this.room || !this.connected) return 0;
    const seq = ++this.seq;
    const cmd: ClientInputCommand = { seq, ...cmdWithoutSeq };
    this.reconciliation.pushFrame({
      seq,
      dt: cmd.dt,
      cmd,
      predictedX: predictedPos.x,
      predictedY: predictedPos.y,
      predictedZ: predictedPos.z,
    });
    this.room.send('combat:input', cmd);
    return seq;
  }

  public sendFireCommand(yaw: number, pitch: number, ads: boolean, weaponId: WeaponId): void {
    if (!this.room || !this.connected) return;
    const shotId = `${this.selfPlayerId.slice(0, 6)}_${this.seq}_${Math.random().toString(36).slice(2, 7)}`;
    this.room.send('combat:fire', {
      seq: this.seq,
      shotId,
      yaw,
      pitch,
      ads,
      weaponId,
      interpDelayMs: Math.round(this.interpBufferMs),
    });
  }

  public raycastRemotePlayers(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number
  ): { distance: number; point: THREE.Vector3; region: HitboxRegion; playerId: string } | null {
    let closest: {
      distance: number;
      point: THREE.Vector3;
      region: HitboxRegion;
      playerId: string;
    } | null = null;
    for (const slot of this.remoteSlots.values()) {
      if (!slot.poseScratch.alive || slot.team === this.selfTeam) continue;
      const hit = slot.rig.intersectRay(
        origin,
        dir,
        closest ? closest.distance : maxDist,
        slot.poseScratch.crouched
      );
      if (hit && (!closest || hit.distance < closest.distance)) {
        closest = { ...hit, playerId: slot.playerId };
      }
    }

    if (this.room?.state.mode === 'ZOMBIE_COOP') {
      const limit = closest ? closest.distance : maxDist;
      this.room.state.zombies?.forEach((z) => {
        if (z.aiState === 'DEAD') return;
        const scale = ZOMBIE_ARCHETYPES[z.archetype]?.scale ?? 1.0;
        const toZomX = z.x - origin.x;
        const toZomY = z.y + 1.05 * scale - origin.y;
        const toZomZ = z.z - origin.z;
        const proj = toZomX * dir.x + toZomY * dir.y + toZomZ * dir.z;
        if (proj <= 0.05 || proj > limit) return;
        const px = origin.x + dir.x * proj;
        const py = origin.y + dir.y * proj;
        const pz = origin.z + dir.z * proj;
        const radSq = Math.pow(0.48 * scale, 2);
        const horizSq = (px - z.x) * (px - z.x) + (pz - z.z) * (pz - z.z);
        if (horizSq <= radSq && py >= z.y && py <= z.y + 1.9 * scale) {
          closest = {
            distance: proj,
            point: new THREE.Vector3(px, py, pz),
            region: py >= z.y + 1.4 * scale ? 'HEAD' : 'TORSO',
            playerId: z.zombieId,
          };
        }
      });
    }
    return closest;
  }

  public sendZombieRescue(): void {
    if (!this.room || !this.connected) return;
    this.room.send('zombie:rescue', {});
  }

  public sendZombieSquadOrder(order: AllySquadOrder | 'CYCLE' = 'CYCLE'): void {
    if (!this.room || !this.connected) return;
    this.room.send('zombie:squad_order', { order });
  }

  public sendHostAdvanceZombieCity(mapId?: MultiplayerMapId): void {
    if (!this.room || !this.connected) return;
    this.room.send('zombie:advance_city', mapId ? { mapId } : {});
  }

  public getZombieHudState(playerX: number, playerZ: number): ZombieHudState | null {
    const state = this.room?.state;
    if (!state || state.mode !== 'ZOMBIE_COOP') return null;

    const mapId: MultiplayerMapId = state.mapId ?? 'city_district';
    const stage = ZOMBIE_CITY_STAGES[mapId] ?? ZOMBIE_CITY_STAGES.city_district;
    let zombiesAlive = 0;
    state.zombies?.forEach((z) => {
      if (z.aiState !== 'DEAD') zombiesAlive++;
    });

    let civiliansFollowing = 0;
    let nearestShelterDist: number = SIMULATION_CONSTANTS.ZOMBIE_RESCUE_RADIUS_METERS;
    let nearbyCivName: string | null = null;
    state.civilians?.forEach((c) => {
      if (c.aiState === 'FOLLOWING') civiliansFollowing++;
      if (c.aiState === 'SHELTERING') {
        const d = Math.hypot(c.x - playerX, c.z - playerZ);
        if (d <= nearestShelterDist) {
          nearestShelterDist = d;
          nearbyCivName = c.name;
        }
      }
    });

    let activeReconPct = 0;
    let activeReconName: string | null = null;
    state.reconZones?.forEach((rz) => {
      if (!rz.scanned && Math.hypot(rz.x - playerX, rz.z - playerZ) <= rz.radiusMeters) {
        activeReconPct = Math.round(rz.scanProgress * 100);
        activeReconName = rz.name;
      }
    });

    const liberatedCities = (state.liberatedCitiesCsv ?? '')
      .split(',')
      .filter((x): x is MultiplayerMapId => Boolean(x));

    return {
      active: true,
      cityStage: state.zombieCityStage ?? stage.stageOrder,
      missionStyle: state.zombieMissionStyle ?? stage.missionStyle,
      cityName: stage.name,
      cityNameMm: stage.nameMm,
      holdoutLabel: stage.holdoutLabel,
      holdoutLabelMm: stage.holdoutLabelMm,
      holdoutHp: state.holdoutHp ?? 1000,
      holdoutMaxHp: state.holdoutMaxHp ?? 1000,
      phase: state.zombiePhase ?? 'RECON',
      wave: state.zombieWave ?? 1,
      zombiesAlive,
      zombiesKilled: state.zombieKilledInCity ?? 0,
      zombiesTotal: state.zombieTotalInCity ?? stage.zombies.length,
      civiliansSaved: state.civiliansSaved ?? 0,
      civiliansFollowing,
      civiliansTotal: state.civiliansTotal ?? stage.civilians.length,
      reconCompleted: state.reconCompleted ?? 0,
      reconTotal: state.reconTotal ?? stage.reconZones.length,
      allySquadCount: state.allySquadCount ?? SIMULATION_CONSTANTS.ZOMBIE_DEFAULT_ALLY_SQUAD,
      alliesAlive: state.alliesAlive ?? 0,
      alliesSeated: state.alliesSeated ?? 0,
      allySquadOrder: state.allySquadOrder ?? 'FOLLOW',
      activeReconProgressPct: activeReconPct,
      activeReconName,
      nearbyRescuePrompt: nearbyCivName ? `[E] RESCUE ${nearbyCivName}` : null,
      liberatedCities,
      nextCityMapId: getNextZombieCityMapId(mapId),
    };
  }

  public getNearestHostile(
    fromX: number,
    fromZ: number
  ): { x: number; z: number; callsign: string; count: number } | null {
    let best: { x: number; z: number; callsign: string; distSq: number } | null = null;
    let count = 0;
    for (const slot of this.remoteSlots.values()) {
      if (!slot.poseScratch.alive || slot.team === this.selfTeam) continue;
      count += 1;
      const dx = slot.poseScratch.x - fromX;
      const dz = slot.poseScratch.z - fromZ;
      const d2 = dx * dx + dz * dz;
      if (!best || d2 < best.distSq) {
        best = { x: slot.poseScratch.x, z: slot.poseScratch.z, callsign: slot.callsign, distSq: d2 };
      }
    }
    return best ? { x: best.x, z: best.z, callsign: best.callsign, count } : null;
  }

  public getSpectatorTarget(
    outPos: THREE.Vector3
  ): { callsign: string; team: TeamSide; yaw: number } | null {
    // Prefer alive teammate first (5v5), then any alive surviving combatant (1v1 elimination follow-cam)
    let fallback: { callsign: string; team: TeamSide; yaw: number; x: number; y: number; z: number } | null =
      null;
    for (const slot of this.remoteSlots.values()) {
      if (!slot.poseScratch.alive) continue;
      if (slot.team === this.selfTeam) {
        outPos.set(slot.poseScratch.x, slot.poseScratch.y, slot.poseScratch.z);
        return { callsign: slot.callsign, team: slot.team, yaw: slot.poseScratch.yaw };
      }
      if (!fallback) {
        fallback = {
          callsign: slot.callsign,
          team: slot.team,
          yaw: slot.poseScratch.yaw,
          x: slot.poseScratch.x,
          y: slot.poseScratch.y,
          z: slot.poseScratch.z,
        };
      }
    }
    if (fallback) {
      outPos.set(fallback.x, fallback.y, fallback.z);
      return { callsign: fallback.callsign, team: fallback.team, yaw: fallback.yaw };
    }
    return null;
  }

  public sendReloadCommand(weaponId: WeaponId): void {
    if (!this.room || !this.connected) return;
    this.room.send('combat:reload', { weaponId });
  }

  public sendHealCommand(): void {
    if (!this.room || !this.connected) return;
    this.room.send('combat:heal', {});
  }

  public sendVehicleInteract(vehicleId?: string): void {
    if (!this.room || !this.connected) return;
    this.room.send('vehicle:interact', vehicleId ? { vehicleId } : {});
  }

  public sendVehicleDriveInput(params: {
    dt: number;
    throttle: number;
    steer: number;
    strafe?: number;
    ascend?: boolean;
    descend?: boolean;
    boost?: boolean;
    handbrake: boolean;
    turretYaw: number;
    cannonPitch: number;
  }): void {
    if (!this.room || !this.connected) return;
    this.room.send('vehicle:drive', {
      seq: ++this.driveSeq,
      dt: params.dt,
      throttle: params.throttle,
      steer: params.steer,
      strafe: params.strafe ?? 0,
      ascend: Boolean(params.ascend),
      descend: Boolean(params.descend),
      boost: Boolean(params.boost),
      handbrake: params.handbrake,
      turretYaw: params.turretYaw,
      cannonPitch: params.cannonPitch,
    });
  }

  public sendTankFireCommand(turretYaw: number, cannonPitch: number): void {
    if (!this.room || !this.connected) return;
    const shotId = `tank_${this.selfPlayerId.slice(0, 6)}_${++this.driveSeq}_${Math.random().toString(36).slice(2, 6)}`;
    this.room.send('vehicle:tank_fire', {
      shotId,
      turretYaw,
      cannonPitch,
    });
  }

  public sendArtilleryFireCommand(targetX: number, targetZ: number): void {
    if (!this.room || !this.connected) return;
    const strikeId = `arty_${this.selfPlayerId.slice(0, 6)}_${++this.driveSeq}_${Math.random().toString(36).slice(2, 6)}`;
    this.room.send('artillery:fire', {
      strikeId,
      targetX,
      targetZ,
    });
  }

  public sendLobbyReady(ready: boolean): void {
    this.room?.send('lobby:ready', { ready });
  }

  public sendSelectTeam(team: TeamSide): void {
    this.room?.send('lobby:select_team', { team });
  }

  public sendSelectLoadout(primaryId: WeaponId, secondaryId: WeaponId, heavyId: WeaponId): void {
    this.room?.send('lobby:select_loadout', { primaryId, secondaryId, heavyId });
  }

  public sendHostUpdateConfig(
    matchDurationSec?: number,
    scoreLimit?: number,
    mapId?: MultiplayerMapId,
    ruleset?: DuelRuleset,
    allySquadCount?: number
  ): void {
    this.room?.send('lobby:update_config', {
      matchDurationSec,
      scoreLimit,
      mapId,
      ruleset,
      allySquadCount,
    });
  }

  public sendHostStartMatch(): void {
    this.room?.send('lobby:start_match', {});
  }

  public sendHostReturnToLobby(): void {
    this.room?.send('lobby:return_to_lobby', {});
  }

  public sendHostAddTestBot(): void {
    this.room?.send('lobby:add_test_bot', {});
  }

  public sendHostRemoveTestBot(): void {
    this.room?.send('lobby:remove_test_bot', {});
  }

  public updateRemoteRendering(dt: number, localCameraPos: THREE.Vector3): void {
    const nowMs = performance.now();
    if (this.room?.state.mode === 'ZOMBIE_COOP') {
      this.zombieVisuals.updateFrame(dt, this.vehicleManager, localCameraPos);
    }
    for (const slot of this.remoteSlots.values()) {
      if (!slot.interp.sampleInto(nowMs, slot.poseScratch)) continue;

      const pose = slot.poseScratch;
      if (!slot.wasAlive && pose.alive) {
        slot.rig.resetAfterRespawn();
      }
      slot.wasAlive = pose.alive;

      this.tmpVecA.set(pose.x, pose.y, pose.z);
      let renderYaw = pose.yaw;
      let isSeated = false;

      if (slot.vehicleId && slot.seatIndex >= 0 && pose.alive && this.vehicleManager) {
        const veh = this.vehicleManager.vehicles.find((v) => v.id === slot.vehicleId);
        const seat = veh?.seats[slot.seatIndex];
        if (veh && seat && !veh.destroyed) {
          seat.anchor.getWorldPosition(this.tmpVecA);
          this.tmpVecA.y -= 0.55;
          renderYaw = veh.physics.yaw + seat.seatYawOffset;
          isSeated = true;
        }
      }

      const dx = this.tmpVecA.x - localCameraPos.x;
      const dy = this.tmpVecA.y - localCameraPos.y;
      const dz = this.tmpVecA.z - localCameraPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      slot.rig.updateAnimation(
        dt,
        this.tmpVecA,
        renderYaw,
        isSeated ? 0 : pose.horizontalSpeed,
        pose.crouched,
        !pose.alive,
        !pose.sprinting,
        pose.reloading,
        distSq,
        isSeated
      );

      if (!isSeated && pose.alive && pose.horizontalSpeed > 1.25 && distSq < 34 * 34) {
        slot.stepTimer -= dt;
        if (slot.stepTimer <= 0) {
          slot.stepTimer = pose.sprinting ? 0.3 : pose.crouched ? 0.56 : 0.42;
          this.callbacks.onRemoteFootstepFx?.(this.tmpVecA, pose.sprinting, pose.crouched);
        }
      } else {
        slot.stepTimer = 0.08;
      }
    }
  }

  public getMinimapEntities(): MinimapEntity[] {
    const out: MinimapEntity[] = [];
    for (const slot of this.remoteSlots.values()) {
      if (!slot.poseScratch.alive) continue;
      out.push({
        id: slot.playerId,
        x: slot.poseScratch.x,
        z: slot.poseScratch.z,
        yaw: slot.poseScratch.yaw,
        type: slot.team === this.selfTeam ? 'ALLY' : 'HOSTILE',
        label: slot.callsign,
      });
    }
    if (this.room?.state.mode === 'ZOMBIE_COOP') {
      const zMapId: MultiplayerMapId = this.room.state.mapId ?? 'city_district';
      const stage = ZOMBIE_CITY_STAGES[zMapId] ?? ZOMBIE_CITY_STAGES.city_district;
      out.push({
        id: 'zombie_safe_zone',
        x: stage.safeZonePos[0],
        z: stage.safeZonePos[1],
        yaw: 0,
        type: 'EXTRACT',
        label: 'SAFE ZONE',
      });
      this.room.state.reconZones?.forEach((rz) => {
        if (!rz.cleared) {
          out.push({
            id: rz.zoneId,
            x: rz.x,
            z: rz.z,
            yaw: 0,
            type: 'RECON_ZONE',
            label: rz.scanned ? 'CLEAR' : 'RECON',
          });
        }
      });
      this.room.state.civilians?.forEach((c) => {
        if (c.aiState === 'DEAD') return;
        out.push({
          id: c.civilianId,
          x: c.x,
          z: c.z,
          yaw: c.yaw,
          type: 'CIVILIAN',
          label: c.aiState === 'SAFE' ? 'SAFE' : c.name,
        });
      });
      this.room.state.allySoldiers?.forEach((a) => {
        if (a.hp <= 0 || a.aiState === 'DEAD') return;
        out.push({
          id: a.allyId,
          x: a.x,
          z: a.z,
          yaw: a.yaw,
          type: 'ALLY',
          label: a.callsign,
        });
      });
      this.room.state.zombies?.forEach((z) => {
        if (z.aiState === 'DEAD') return;
        out.push({
          id: z.zombieId,
          x: z.x,
          z: z.z,
          yaw: z.yaw,
          type: 'ZOMBIE',
          label: z.archetype === 'ALPHA_BOSS' ? 'ALPHA' : undefined,
        });
      });
    }
    return out;
  }

  public getScoreboard(): ScoreboardRow[] {
    const rows: ScoreboardRow[] = [];
    this.room?.state.players?.forEach((p, id) => {
      rows.push({
        id,
        callsign: p.callsign,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths,
        headshots: p.headshots,
        objectives: 0,
        score: p.score,
        pingMs: id === this.selfPlayerId ? this.pingMs : p.pingMs,
        isLocal: id === this.selfPlayerId,
      });
    });
    rows.sort((a, b) => b.score - a.score || b.kills - a.kills);
    return rows;
  }

  public getLobbySnapshot(): PrivateLobbySnapshot {
    const state = this.room?.state;
    if (!this.room || !state || !this.lastSeatMeta) {
      return buildLobbySnapshotFromSchema(undefined, this.lastError ? {
        colyseusRoomId: '',
        dbRoomId: '',
        roomCode: null,
        selfPlayerId: '',
        selfPingMs: 0,
        lastError: this.lastError,
      } : null);
    }

    return buildLobbySnapshotFromSchema(state, {
      colyseusRoomId: this.lastSeatMeta.colyseusRoomId,
      dbRoomId: this.lastSeatMeta.dbRoomId,
      roomCode: this.lastSeatMeta.roomCode,
      selfPlayerId: this.selfPlayerId,
      selfPingMs: this.pingMs,
      lastError: this.lastError,
    });
  }

  private publishLobbySnapshot(force: boolean): void {
    this.lastLobbyPublishMs = performance.now();
    const snap = this.getLobbySnapshot();
    const compactHash = formatLobbySnapshotHash(snap);
    if (!force && compactHash === this.lastLobbyHash) return;
    this.lastLobbyHash = compactHash;
    this.callbacks.onLobbyStateChanged(snap);
  }

  public async disconnect(consented = true): Promise<void> {
    if (this.pingIntervalId !== null) {
      window.clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
    if (this.room) {
      try {
        await this.room.leave(consented);
      } catch {
        // Ignore already-closed room error
      }
      this.room = null;
    }
    this.connected = false;
    this.reconnectToken = null;
    this.lastSeatMeta = null;
    this.lastPatchArrivalMs = 0;
    this.pendingAckDirty = false;
    this.interpBufferMs = SIMULATION_CONSTANTS.DEFAULT_INTERP_BUFFER_MS;
    this.reconciliation.clear();
    this.eventDedup.clear();

    for (const slot of this.remoteSlots.values()) {
      slot.interp.clear();
      this.getOrCreatePool(slot.poolKey).release(slot.rig);
    }
    this.remoteSlots.clear();
    this.zombieVisuals.clearAll();
    this.zombieVisuals.root.visible = false;
    this.publishLobbySnapshot(true);
  }
}

export { SHARED_WEAPON_SPECS };
