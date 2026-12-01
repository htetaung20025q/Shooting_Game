import { Client as ColyseusClient, type Room as ColyseusRoom } from 'colyseus.js';
import * as THREE from 'three';
import {
  HEAL_CONSTANTS,
  SIMULATION_CONSTANTS,
  type ClientInputCommand,
  type MultiplayerMapId,
  type MultiplayerMode,
  type RoomLifecycleStatus,
  type SharedVehicleTypeId,
  type TeamSide,
} from '../../../../shared/multiplayerTypes';
import { SHARED_WEAPON_SPECS, type SharedWeaponId } from '../../../../shared/weaponSpecs';
import type {
  HitboxRegion,
  KillFeedEntry,
  MinimapEntity,
  ScoreboardRow,
  WeaponId,
} from '../../contracts/game.contracts';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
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
  stance: 'STAND' | 'CROUCH' | 'SPRINT';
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
  mapId?: MultiplayerMapId;
  status: RoomLifecycleStatus;
  hostPlayerId: string;
  maxPlayers: number;
  scoreLimit: number;
  matchDurationSec: number;
  countdownSec: number;
  matchTimerSec: number;
  tatmadawScore: number;
  eaoScore: number;
  winnerTeam: string;
  winnerPlayerId: string;
  serverTick: number;
  players: Map<string, ColyseusPlayerSchemaLike>;
  vehicles?: Map<string, ColyseusVehicleSchemaLike>;
}

export interface PrivateLobbyPlayerView {
  readonly playerId: string;
  readonly callsign: string;
  readonly team: TeamSide;
  readonly isHost: boolean;
  readonly isBot?: boolean;
  readonly ready: boolean;
  readonly connected: boolean;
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
  readonly mapId: MultiplayerMapId;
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
  readonly winnerTeam: string;
  readonly winnerPlayerId: string;
  readonly players: readonly PrivateLobbyPlayerView[];
  readonly lastError: string | null;
}

export interface ColyseusCallbacks {
  onLobbyStateChanged: (snapshot: PrivateLobbySnapshot) => void;
  onMatchCountdown: (seconds: number) => void;
  onMatchStarted: (payload: {
    mode: MultiplayerMode;
    mapId: MultiplayerMapId;
    localTeam: TeamSide;
    spawnX: number;
    spawnY: number;
    spawnZ: number;
    spawnYaw: number;
    scoreLimit: number;
    durationSec: number;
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
      mapId: 'sector_zero',
      status: 'LOBBY',
      hostPlayerId: '',
      selfPlayerId: '',
      maxPlayers: 2,
      scoreLimit: 10,
      matchDurationSec: SIMULATION_CONSTANTS.DEFAULT_MATCH_DURATION_SEC,
      countdownSec: 0,
      matchTimerSec: SIMULATION_CONSTANTS.DEFAULT_MATCH_DURATION_SEC,
      tatmadawScore: 0,
      eaoScore: 0,
      winnerTeam: '',
      winnerPlayerId: '',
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
    mapId: state.mapId ?? 'sector_zero',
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
    winnerTeam: state.winnerTeam ?? '',
    winnerPlayerId: state.winnerPlayerId ?? '',
    players,
    lastError: meta.lastError,
  };
}

export function formatLobbySnapshotHash(snap: PrivateLobbySnapshot): string {
  const safeCountdown = Number.isFinite(snap.countdownSec) ? snap.countdownSec : 0;
  return `${snap.inRoom}|${snap.status}|${snap.roomCode}|${snap.mapId}|${safeCountdown.toFixed(1)}|${snap.tatmadawScore}|${snap.eaoScore}|${snap.scoreLimit}|${snap.matchDurationSec}|${snap.lastError}|${snap.players.map((p) => `${p.playerId}:${p.team}:${p.ready}:${p.connected}:${p.kills}`).join(',')}`;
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

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly callbacks: ColyseusCallbacks
  ) {}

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
      (pkt: { mode: MultiplayerMode; mapId?: MultiplayerMapId; durationSec: number; scoreLimit: number }) => {
        this.reconciliation.clear();
        this.lastSelfAlive = true;
        const self = room.state.players?.get(this.selfPlayerId);
        if (self) {
          this.selfTeam = self.team;
          this.callbacks.onMatchStarted({
            mode: pkt.mode,
            mapId: pkt.mapId ?? room.state.mapId ?? 'sector_zero',
            localTeam: self.team,
            spawnX: self.x,
            spawnY: self.y,
            spawnZ: self.z,
            spawnYaw: self.yaw,
            scoreLimit: pkt.scoreLimit,
            durationSec: pkt.durationSec,
          });
        }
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
            crouched: p.stance === 'CROUCH',
            sprinting: p.stance === 'SPRINT',
            alive: p.alive,
            reloading: p.isReloading,
            weaponId: p.activeWeaponId,
          },
          wasAlive: p.alive,
          equippedWeaponId: p.activeWeaponId,
          vehicleId: p.vehicleId ?? '',
          seatIndex: Number.isFinite(p.seatIndex) ? (p.seatIndex as number) : -1,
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
    return closest;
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
    mapId?: MultiplayerMapId
  ): void {
    this.room?.send('lobby:update_config', { matchDurationSec, scoreLimit, mapId });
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
    this.publishLobbySnapshot(true);
  }
}

export { SHARED_WEAPON_SPECS };
