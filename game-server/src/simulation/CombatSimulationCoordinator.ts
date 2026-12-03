import type { Client } from '@colyseus/core';
import type { Logger } from 'pino';
import {
  HEAL_CONSTANTS,
  MULTIPLAYER_MAP_SPECS,
  SIMULATION_CONSTANTS,
  type AllySquadOrder,
  type HitboxZone,
  type MultiplayerMapId,
  type PlayerStance,
} from '../../../shared/multiplayerTypes.js';
import { clampNumber, sampleMapWalkableHeight } from '../../../shared/terrainMath.js';
import { SHARED_WEAPON_SPECS, type SharedWeaponId } from '../../../shared/weaponSpecs.js';
import type { MatchController } from '../rooms/MatchController.js';
import type { GameState } from '../state/GameState.js';
import type { PlayerState } from '../state/PlayerState.js';
import { AntiCheatService } from './AntiCheat.js';
import { DamageSystem, type DamageSourceWeaponId } from './DamageSystem.js';
import {
  forwardVectorFromAngles,
  HitDetectionSystem,
  type TargetPlayerSnapshot,
  type Vec3,
} from './HitDetection.js';
import { InputValidator } from './InputValidator.js';
import { MovementSystem } from './MovementSystem.js';
import { RespawnSystem } from './RespawnSystem.js';
import { SnapshotManager } from './SnapshotManager.js';
import { VehicleSystem } from './VehicleSystem.js';
import { WeaponSystem } from './WeaponSystem.js';
import { ZombieSimulationSystem, type ZombieCallbacks } from './ZombieSimulationSystem.js';

export interface CombatBroadcaster {
  broadcast(type: string, message?: unknown): void;
  sendToPlayer(playerId: string, type: string, message?: unknown): void;
  getAllClients?: () => Iterable<Client>;
}

function deterministicHashFloat(seedStr: string, index: number): number {
  let h = 2166136261 ^ index;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000 - 0.5;
}

interface BotRuntimeAiState {
  fireCooldownSec: number;
  strafeSign: 1 | -1;
  strafeFlipTimerSec: number;
  shotSeq: number;
}

interface PendingArtilleryShell {
  readonly attackerId: string;
  readonly attackerTeam: string;
  readonly attackerCallsign: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  remainingSec: number;
}

export class CombatSimulationCoordinator {
  public readonly inputValidator = new InputValidator();
  public readonly antiCheat: AntiCheatService;
  public readonly snapshots = new SnapshotManager();
  public readonly movement = new MovementSystem();
  public readonly weapons = new WeaponSystem();
  public readonly hitDetection = new HitDetectionSystem();
  public readonly damage = new DamageSystem();
  public readonly respawns = new RespawnSystem();
  public readonly vehicles = new VehicleSystem();
  public readonly zombies = new ZombieSimulationSystem();

  private readonly botAi = new Map<string, BotRuntimeAiState>();
  private readonly pendingArtilleryShells: PendingArtilleryShell[] = [];
  private readonly artilleryLastFireMs = new Map<string, number>();
  private readonly artillerySalvosUsed = new Map<string, number>();
  private eventSeq = 0;
  private activeState: GameState | null = null;

  public constructor(
    logger: Logger,
    private readonly broadcaster: CombatBroadcaster
  ) {
    this.antiCheat = new AntiCheatService(logger);
  }

  public onPlayerJoined(player: PlayerState): void {
    this.movement.initPlayer(player.playerId);
    this.weapons.initPlayer(player);
  }

  public onPlayerRemoved(playerId: string, state?: GameState): void {
    if (state) {
      const player = state.players.get(playerId);
      if (player) {
        this.vehicles.vacatePlayerFromAnyVehicle(state, player, this.movement.getWorldColliders());
      }
    }
    this.movement.clearPlayer(playerId);
    this.weapons.clearPlayer(playerId);
    this.snapshots.clearPlayer(playerId);
    this.antiCheat.clearPlayer(playerId);
    this.botAi.delete(playerId);
    this.artilleryLastFireMs.delete(playerId);
    this.artillerySalvosUsed.delete(playerId);
  }

  public setMapId(mapId: MultiplayerMapId): void {
    this.movement.setMapId(mapId);
  }

  public onMatchStarted(state: GameState): void {
    this.activeState = state;
    this.setMapId(state.mapId);
    this.botAi.clear();
    this.pendingArtilleryShells.length = 0;
    this.artilleryLastFireMs.clear();
    this.artillerySalvosUsed.clear();
    this.snapshots.clearAll();
    this.vehicles.spawnInitialVehicles(state);
    if (state.mode === 'ZOMBIE_COOP') {
      this.zombies.initializeCity(state);
    } else {
      this.zombies.clearCity(state);
    }
    const nowMs = Date.now();
    state.players.forEach((p) => {
      this.movement.initPlayer(p.playerId);
      this.weapons.refillAllAmmo(p);
      this.snapshots.recordPlayerSample(p.playerId, {
        timestampMs: nowMs,
        serverTick: state.serverTick,
        x: p.x,
        y: p.y,
        z: p.z,
        stance: p.stance as PlayerStance,
        alive: p.alive,
      });
    });
  }

  public onRoundStarted(state: GameState): void {
    this.botAi.clear();
    this.pendingArtilleryShells.length = 0;
    this.artilleryLastFireMs.clear();
    this.artillerySalvosUsed.clear();
    this.snapshots.clearAll();
    this.vehicles.spawnInitialVehicles(state);
    const nowMs = Date.now();
    state.players.forEach((p) => {
      this.movement.initPlayer(p.playerId);
      this.weapons.refillAllAmmo(p);
      this.snapshots.recordPlayerSample(p.playerId, {
        timestampMs: nowMs,
        serverTick: state.serverTick,
        x: p.x,
        y: p.y,
        z: p.z,
        stance: p.stance as PlayerStance,
        alive: p.alive,
      });
    });
  }

  public handleSelectLoadout(player: PlayerState, state: GameState, raw: unknown): boolean {
    if (state.status !== 'LOBBY' && state.status !== 'COUNTDOWN') return false;
    const parsed = this.inputValidator.validateLoadoutUpdate(raw);
    if (!parsed.ok) return false;
    return this.weapons.setLoadout(player, parsed.primaryId, parsed.secondaryId, parsed.heavyId);
  }

  public handleMoveInput(
    player: PlayerState,
    raw: unknown,
    nowMs = Date.now(),
    allowTranslationOrState: boolean | GameState = true,
    stateArg?: GameState
  ): void {
    const allowTranslation =
      typeof allowTranslationOrState === 'boolean' ? allowTranslationOrState : true;
    const state =
      typeof allowTranslationOrState === 'boolean' ? stateArg : allowTranslationOrState;
    if (!this.antiCheat.checkInputRateLimit(player.playerId, nowMs)) {
      return;
    }

    const validated = this.inputValidator.validateMoveInput(raw, player.lastAckSeq);
    if (!validated.ok) {
      if (validated.reason === 'DUPLICATE_OR_STALE_SEQ') {
        this.antiCheat.recordViolation(player.playerId, 'STALE_OR_REPLAYED_SEQ');
      }
      return;
    }

    const cmd = validated.cmd;
    this.weapons.selectSlot(player, cmd.weaponSlot);

    if (!player.alive) {
      player.lastAckSeq = cmd.seq;
      player.yaw = cmd.yaw;
      player.pitch = cmd.pitch;
      return;
    }

    if (!allowTranslation) {
      player.lastAckSeq = cmd.seq;
      player.yaw = cmd.yaw;
      player.pitch = cmd.pitch;
      player.vx = 0;
      player.vy = 0;
      player.vz = 0;
      return;
    }

    if (player.vehicleId) {
      player.lastAckSeq = cmd.seq;
      if (player.seatIndex !== 0) {
        player.yaw = cmd.yaw;
        player.pitch = cmd.pitch;
      }
      return;
    }

    const prevX = player.x;
    const prevZ = player.z;
    const speedMult = this.weapons.getMoveSpeedMultiplier(player.playerId);
    const vehicleSource = state?.vehicles ?? this.activeState?.vehicles;
    this.movement.stepPlayerInput(player, cmd, speedMult, vehicleSource?.values());

    this.antiCheat.validateMovementDelta(
      player.playerId,
      prevX,
      prevZ,
      player.x,
      player.z,
      cmd.dt,
      SIMULATION_CONSTANTS.SPEED_SPRINT * speedMult * 1.15
    );
  }

  public handleReload(player: PlayerState, raw: unknown, nowMs = Date.now()): void {
    const validated = this.inputValidator.validateReloadCommand(raw);
    if (!validated.ok) return;

    const started = this.weapons.startReload(player, validated.cmd.weaponId, nowMs);
    if (started) {
      this.broadcaster.broadcast('combat:reload_fx', {
        eventId: ++this.eventSeq,
        playerId: player.playerId,
        weaponId: validated.cmd.weaponId,
      });
    }
  }

  public handleVehicleInteract(state: GameState, player: PlayerState, raw: unknown): void {
    if (!this.antiCheat.checkInputRateLimit(player.playerId, Date.now(), 40)) return;
    const validated = this.inputValidator.validateVehicleInteract(raw);
    if (!validated.ok) return;

    const res = this.vehicles.toggleInteract(
      state,
      player,
      validated.cmd.vehicleId,
      this.movement.getWorldColliders()
    );
    if (!res.ok) {
      this.broadcaster.sendToPlayer(player.playerId, 'room:error', { message: res.reason });
    }
  }

  public handleVehicleDrive(
    state: GameState,
    player: PlayerState,
    raw: unknown,
    nowMs = Date.now()
  ): void {
    if (!this.antiCheat.checkInputRateLimit(player.playerId, nowMs, 90)) return;
    const validated = this.inputValidator.validateVehicleDrive(raw);
    if (!validated.ok) return;

    this.vehicles.handleDriveInput(state, player, validated.cmd, nowMs);
  }

  public handleArtilleryFire(
    state: GameState,
    attacker: PlayerState,
    raw: unknown,
    nowMs = Date.now()
  ): void {
    if (!this.antiCheat.checkInputRateLimit(attacker.playerId, nowMs, 20)) return;
    if (state.status !== 'IN_PROGRESS') return;
    if (state.roundPhase !== 'ACTIVE') return;
    if (!attacker.alive || attacker.vehicleId) return;

    const validated = this.inputValidator.validateArtilleryFire(raw);
    if (!validated.ok) return;
    const cmd = validated.cmd;

    if (!this.antiCheat.checkUniqueShotId(attacker.playerId, cmd.strikeId)) {
      return;
    }

    const lastMs = this.artilleryLastFireMs.get(attacker.playerId) ?? 0;
    if (nowMs - lastMs < 7_500) {
      return;
    }
    const usedSalvos = this.artillerySalvosUsed.get(attacker.playerId) ?? 0;
    if (usedSalvos >= 6) {
      return;
    }
    this.artilleryLastFireMs.set(attacker.playerId, nowMs);
    this.artillerySalvosUsed.set(attacker.playerId, usedSalvos + 1);

    const mapSpec = MULTIPLAYER_MAP_SPECS[state.mapId] ?? MULTIPLAYER_MAP_SPECS.sector_zero;
    const halfSpan = Math.max(80, mapSpec.sizeMeters * 0.5 - 6);
    const tx = clampNumber(cmd.targetX, -halfSpan, halfSpan);
    const tz = clampNumber(cmd.targetZ, -halfSpan, halfSpan);

    // Deterministic 3-shell 120mm HE mortar barrage with realistic dispersion
    const shells: Array<{ readonly x: number; readonly y: number; readonly z: number; readonly delaySec: number }> = [];
    for (let i = 0; i < 3; i++) {
      const ang = (deterministicHashFloat(cmd.strikeId, i * 2) + 0.5) * Math.PI * 2;
      const rad = i === 0 ? 1.5 : 3.2 + (deterministicHashFloat(cmd.strikeId, i * 2 + 1) + 0.5) * 4.5;
      const sx = clampNumber(tx + Math.cos(ang) * rad, -halfSpan, halfSpan);
      const sz = clampNumber(tz + Math.sin(ang) * rad, -halfSpan, halfSpan);
      const sy = sampleMapWalkableHeight(state.mapId, sx, sz);
      const delaySec = Number((2.1 + i * 0.65).toFixed(2));
      shells.push({ x: sx, y: sy, z: sz, delaySec });
      this.pendingArtilleryShells.push({
        attackerId: attacker.playerId,
        attackerTeam: attacker.team,
        attackerCallsign: attacker.callsign,
        x: sx,
        y: sy,
        z: sz,
        remainingSec: delaySec,
      });
    }

    this.broadcaster.broadcast('combat:artillery_launch', {
      eventId: ++this.eventSeq,
      attackerId: attacker.playerId,
      attackerTeam: attacker.team,
      attackerCallsign: attacker.callsign,
      origin: [attacker.x, attacker.y + 1.0, attacker.z],
      targetX: tx,
      targetZ: tz,
      shells,
    });
  }

  private stepPendingArtillery(state: GameState, dt: number): void {
    if (this.pendingArtilleryShells.length === 0) return;
    if (state.roundPhase !== 'ACTIVE') {
      this.pendingArtilleryShells.length = 0;
      return;
    }

    for (let i = this.pendingArtilleryShells.length - 1; i >= 0; i--) {
      const sh = this.pendingArtilleryShells[i];
      sh.remainingSec -= dt;
      if (sh.remainingSec > 0) continue;

      this.pendingArtilleryShells.splice(i, 1);
      const attacker = state.players.get(sh.attackerId);
      const blastPos: Vec3 = { x: sh.x, y: sh.y, z: sh.z };

      if (attacker) {
        this.resolveCustomExplosion(state, attacker, 'artillery_120mm', blastPos, 185, 13.5);
      }
      this.broadcaster.broadcast('combat:artillery_impact', {
        eventId: ++this.eventSeq,
        attackerId: sh.attackerId,
        attackerTeam: sh.attackerTeam,
        pos: [sh.x, sh.y, sh.z],
        radius: 13.5,
      });
    }
  }

  public handleTankFire(
    state: GameState,
    attacker: PlayerState,
    raw: unknown,
    nowMs = Date.now()
  ): void {
    if (!this.antiCheat.checkInputRateLimit(attacker.playerId, nowMs, 40)) return;
    const validated = this.inputValidator.validateTankFire(raw);
    if (!validated.ok) return;
    const cmd = validated.cmd;

    if (!this.antiCheat.checkUniqueShotId(attacker.playerId, cmd.shotId)) {
      return;
    }

    const prep = this.vehicles.prepareTankFire(state, attacker, cmd);
    if (!prep.ok) return;

    const colliders = this.movement.getWorldColliders();
    const rewindMs = Math.max(0, Math.min(250, attacker.pingMs * 0.5 + SIMULATION_CONSTANTS.DEFAULT_INTERP_BUFFER_MS));
    const enemyTargets = this.collectLagCompensatedTargets(state, attacker, nowMs, rewindMs);

    let impactDist = this.hitDetection.castWorldRayDistance(
      prep.muzzleOrigin,
      prep.dir,
      colliders,
      prep.maxRangeMeters,
      state.mapId
    );

    const directPlayerHit = this.hitDetection.raycastPlayers(
      prep.muzzleOrigin,
      prep.dir,
      impactDist,
      enemyTargets
    );
    if (directPlayerHit && directPlayerHit.distance < impactDist) {
      impactDist = directPlayerHit.distance;
    }

    const directVehicleHit = this.vehicles.raycastVehicles(
      state,
      prep.muzzleOrigin,
      prep.dir,
      impactDist,
      prep.vehicle.vehicleId
    );
    if (directVehicleHit && directVehicleHit.distance < impactDist) {
      impactDist = directVehicleHit.distance;
    }

    if (state.mode === 'ZOMBIE_COOP') {
      this.zombies.notifyNoiseAt(state, prep.muzzleOrigin.x, prep.muzzleOrigin.z, 115);
      const directZombieHit = this.zombies.raycastZombies(
        state,
        prep.muzzleOrigin,
        prep.dir,
        impactDist
      );
      if (directZombieHit && directZombieHit.distance < impactDist) {
        impactDist = directZombieHit.distance;
      }
    }

    const blastPos: Vec3 = {
      x: prep.muzzleOrigin.x + prep.dir.x * impactDist,
      y: prep.muzzleOrigin.y + prep.dir.y * impactDist,
      z: prep.muzzleOrigin.z + prep.dir.z * impactDist,
    };

    this.broadcaster.broadcast('vehicle:tank_shot_fx', {
      eventId: ++this.eventSeq,
      attackerId: attacker.playerId,
      vehicleId: prep.vehicle.vehicleId,
      weaponId: prep.weaponId,
      team: attacker.team,
      origin: [prep.muzzleOrigin.x, prep.muzzleOrigin.y, prep.muzzleOrigin.z],
      endPoint: [blastPos.x, blastPos.y, blastPos.z],
      shotId: cmd.shotId,
    });

    // Apply direct armor hit + splash damage to players & enemy vehicles
    if (directVehicleHit && Math.abs(directVehicleHit.distance - impactDist) < 0.35) {
      this.damageVehicleAndBroadcast(
        state,
        attacker,
        directVehicleHit.vehicle.vehicleId,
        prep.vehicleDirectDamage,
        blastPos
      );
    }
    this.resolveCustomExplosion(
      state,
      attacker,
      prep.weaponId,
      blastPos,
      prep.infantrySplashDamage,
      prep.splashRadiusMeters,
      directVehicleHit?.vehicle.vehicleId ?? prep.vehicle.vehicleId
    );
  }

  public handleRescueCivilian(state: GameState, player: PlayerState, nowMs = Date.now()): void {
    if (!this.antiCheat.checkInputRateLimit(player.playerId, nowMs, 20)) return;
    const res = this.zombies.handleRescueInteract(state, player, this.buildZombieCallbacks(state));
    if (!res.ok) {
      this.broadcaster.sendToPlayer(player.playerId, 'room:error', { message: res.reason });
    }
  }

  public handleZombieSquadOrder(
    state: GameState,
    player: PlayerState,
    order: AllySquadOrder | 'CYCLE',
    nowMs = Date.now()
  ): void {
    if (!this.antiCheat.checkInputRateLimit(player.playerId, nowMs, 10)) return;
    if (state.mode !== 'ZOMBIE_COOP' || state.status !== 'IN_PROGRESS' || !player.alive) return;
    this.zombies.handleSquadOrder(
      state,
      order,
      player,
      this.vehicles,
      this.movement.getWorldColliders(),
      this.buildZombieCallbacks(state)
    );
  }

  public handleStartHeal(state: GameState, player: PlayerState, nowMs = Date.now()): void {
    if (!this.antiCheat.checkInputRateLimit(player.playerId, nowMs, 30)) return;
    if (state.status !== 'IN_PROGRESS' || !player.alive) return;
    if (state.ruleset === 'ELIMINATION_BO5') return;
    if (player.isHealing || player.medkits <= 0 || player.hp >= player.maxHp) return;

    player.isHealing = true;
    player.healProgress = 0;
  }

  public handleFire(
    state: GameState,
    attacker: PlayerState,
    raw: unknown,
    nowMs = Date.now()
  ): void {
    if (!this.antiCheat.checkInputRateLimit(attacker.playerId, nowMs, 90)) return;
    if (state.status !== 'IN_PROGRESS' || state.roundPhase === 'PRE_ROUND' || state.roundPhase === 'ROUND_END') {
      return;
    }
    if (attacker.seatIndex === 0) return;

    const parsed = this.inputValidator.validateFireCommand(raw);
    if (!parsed.ok) return;
    const cmd = parsed.cmd;

    if (!this.antiCheat.checkUniqueShotId(attacker.playerId, cmd.shotId)) {
      return;
    }

    const shotCheck = this.weapons.validateAndConsumeShot(attacker, cmd.weaponId, nowMs);
    if (!shotCheck.ok) {
      const violationMap = {
        PLAYER_DEAD: 'INVALID_FIRE_STATE',
        RELOADING: 'RELOAD_IN_PROGRESS_FIRE',
        WEAPON_MISMATCH: 'WEAPON_MISMATCH',
        FIRE_RATE_EXCEEDED: 'FIRE_RATE_EXCEEDED',
        EMPTY_MAGAZINE: 'EMPTY_MAG_FIRE_ATTEMPT',
      } as const;
      this.antiCheat.recordViolation(attacker.playerId, violationMap[shotCheck.reason], {
        weaponId: cmd.weaponId,
      });
      return;
    }

    attacker.isHealing = false;
    attacker.healProgress = 0;
    attacker.yaw = cmd.yaw;
    attacker.pitch = cmd.pitch;

    const spec = SHARED_WEAPON_SPECS[cmd.weaponId];
    const origin = this.hitDetection.getPlayerEyeOrigin(
      attacker.x,
      attacker.y,
      attacker.z,
      attacker.stance as PlayerStance
    );
    const centerDir = forwardVectorFromAngles(cmd.yaw, cmd.pitch);

    const interpRewindMs = cmd.interpDelayMs ?? SIMULATION_CONSTANTS.DEFAULT_INTERP_BUFFER_MS;
    const rewindMs = Math.max(0, Math.min(250, attacker.pingMs * 0.5 + interpRewindMs));
    const enemyTargets = this.collectLagCompensatedTargets(state, attacker, nowMs, rewindMs);
    const colliders = this.movement.getWorldColliders();

    let worldRayDist = this.hitDetection.castWorldRayDistance(
      origin,
      centerDir,
      colliders,
      spec.maxRangeMeters,
      state.mapId
    );

    const vehicleHit = this.vehicles.raycastVehicles(
      state,
      origin,
      centerDir,
      worldRayDist,
      attacker.vehicleId || undefined
    );
    if (vehicleHit && vehicleHit.distance < worldRayDist) {
      worldRayDist = vehicleHit.distance;
    }

    if (state.mode === 'ZOMBIE_COOP') {
      const gunshotRadius = spec.isRocketLauncher ? 105 : spec.category === 'SNIPER RIFLE' ? 90 : 62;
      this.zombies.notifyNoiseAt(state, attacker.x, attacker.z, gunshotRadius);
    }

    // For explosive ordnance (RPG-7, M79, Drone Bomber), detonate on direct player or zombie hits too!
    if (spec.isRocketLauncher) {
      const directHit = this.hitDetection.raycastPlayers(origin, centerDir, worldRayDist, enemyTargets);
      if (directHit && directHit.distance < worldRayDist) {
        worldRayDist = directHit.distance;
      }
      if (state.mode === 'ZOMBIE_COOP') {
        const directZom = this.zombies.raycastZombies(state, origin, centerDir, worldRayDist);
        if (directZom && directZom.distance < worldRayDist) {
          worldRayDist = directZom.distance;
        }
      }
    }

    const fxEndPoint: Vec3 = {
      x: origin.x + centerDir.x * worldRayDist,
      y: origin.y + centerDir.y * worldRayDist,
      z: origin.z + centerDir.z * worldRayDist,
    };

    this.broadcaster.broadcast('combat:shot_fx', {
      eventId: ++this.eventSeq,
      attackerId: attacker.playerId,
      team: attacker.team,
      weaponId: cmd.weaponId,
      isExplosive: Boolean(spec.isRocketLauncher),
      origin: [origin.x, origin.y, origin.z],
      dir: [centerDir.x, centerDir.y, centerDir.z],
      endPoint: [fxEndPoint.x, fxEndPoint.y, fxEndPoint.z],
      shotId: cmd.shotId,
    });

    if (spec.isRocketLauncher) {
      if (vehicleHit && Math.abs(vehicleHit.distance - worldRayDist) < 0.35) {
        this.damageVehicleAndBroadcast(
          state,
          attacker,
          vehicleHit.vehicle.vehicleId,
          Math.max(180, Math.round(spec.damage * 2.2)),
          fxEndPoint
        );
      }
      this.resolveExplosiveHit(state, attacker, cmd.weaponId, fxEndPoint, vehicleHit?.vehicle.vehicleId);
      return;
    }

    if (
      vehicleHit &&
      Math.abs(vehicleHit.distance - worldRayDist) < 0.25 &&
      vehicleHit.vehicle.occupyingTeam !== attacker.team
    ) {
      const armorDmg = vehicleHit.vehicle.typeId === 'tank' ? Math.max(4, Math.round(spec.damage * 0.22)) : spec.damage;
      this.damageVehicleAndBroadcast(state, attacker, vehicleHit.vehicle.vehicleId, armorDmg, fxEndPoint);
    }

    const damageAccumulator = new Map<
      string,
      { victim: PlayerState; damage: number; bestZone: HitboxZone }
    >();
    const zombieDamageAccumulator = new Map<
      string,
      { damage: number; bestZone: HitboxZone }
    >();

    for (let pelletIdx = 0; pelletIdx < spec.pellets; pelletIdx++) {
      let rayDir = centerDir;
      if (spec.pellets > 1) {
        const spreadAngle = cmd.ads ? spec.adsSpreadRad : spec.hipSpreadRad;
        const jYaw = deterministicHashFloat(cmd.shotId, pelletIdx * 2) * spreadAngle;
        const jPitch = deterministicHashFloat(cmd.shotId, pelletIdx * 2 + 1) * spreadAngle;
        rayDir = forwardVectorFromAngles(cmd.yaw + jYaw, cmd.pitch + jPitch);
        worldRayDist = this.hitDetection.castWorldRayDistance(
          origin,
          rayDir,
          colliders,
          spec.maxRangeMeters,
          state.mapId
        );
      }

      const hit = this.hitDetection.raycastPlayers(origin, rayDir, worldRayDist, enemyTargets);
      const zHit =
        state.mode === 'ZOMBIE_COOP'
          ? this.zombies.raycastZombies(state, origin, rayDir, hit ? hit.distance : worldRayDist)
          : null;

      if (zHit && (!hit || zHit.distance < hit.distance)) {
        const dmg = Math.max(1, Math.round(spec.damage));
        const prevZ = zombieDamageAccumulator.get(zHit.zombieId);
        if (!prevZ) {
          zombieDamageAccumulator.set(zHit.zombieId, { damage: dmg, bestZone: zHit.zone });
        } else {
          prevZ.damage += dmg;
          if (zHit.zone === 'HEAD' || (prevZ.bestZone === 'LIMB' && zHit.zone === 'TORSO')) {
            prevZ.bestZone = zHit.zone;
          }
        }
        continue;
      }

      if (!hit) continue;

      const victim = state.players.get(hit.playerId);
      if (!victim) continue;

      const dmg = this.damage.computeWeaponDamage(cmd.weaponId, hit.zone, hit.distance);
      const prev = damageAccumulator.get(victim.playerId);
      if (!prev) {
        damageAccumulator.set(victim.playerId, {
          victim,
          damage: dmg,
          bestZone: hit.zone,
        });
      } else {
        prev.damage += dmg;
        if (hit.zone === 'HEAD' || (prev.bestZone === 'LIMB' && hit.zone === 'TORSO')) {
          prev.bestZone = hit.zone;
        }
      }
    }

    if (zombieDamageAccumulator.size > 0) {
      const cb = this.buildZombieCallbacks(state);
      for (const [zombieId, entry] of zombieDamageAccumulator.entries()) {
        this.zombies.applyDamageToZombie(
          state,
          attacker,
          zombieId,
          entry.damage,
          entry.bestZone,
          cmd.weaponId,
          cb
        );
      }
    }

    for (const entry of damageAccumulator.values()) {
      this.applyAndBroadcastDamage(
        state,
        attacker,
        entry.victim,
        entry.damage,
        entry.bestZone,
        cmd.weaponId,
        origin
      );
    }
  }

  public recordUnauthorizedMessage(playerId: string, msgType: string | number): void {
    this.antiCheat.recordViolation(playerId, 'UNAUTHORIZED_MESSAGE_TYPE', { msgType });
  }

  public stepSimulation(
    state: GameState,
    dt: number,
    matchController: MatchController,
    nowMs = Date.now()
  ): void {
    if (state.status !== 'IN_PROGRESS') return;

    this.weapons.stepReloadTimers(state.players.values(), nowMs);
    this.activeState = state;
    this.vehicles.stepVehicles(
      state,
      dt,
      this.movement.getWorldColliders(),
      nowMs,
      (impact) => {
        this.applyAndBroadcastDamage(
          state,
          impact.driver,
          impact.victim,
          impact.damage,
          'TORSO',
          'vehicle_ram',
          impact.impactPoint
        );
      }
    );
    this.stepHealing(state, dt);
    this.stepPendingArtillery(state, dt);
    this.stepTestBots(state, dt, nowMs);
    if (state.mode === 'ZOMBIE_COOP') {
      this.zombies.step(
        state,
        dt,
        this.movement.getWorldColliders(),
        this.buildZombieCallbacks(state, matchController),
        this.vehicles
      );
    }

    this.respawns.stepRespawns(
      state.players.values(),
      dt,
      matchController,
      this.weapons,
      (respawnedPlayer) => {
        this.broadcaster.broadcast('combat:respawned', {
          eventId: ++this.eventSeq,
          playerId: respawnedPlayer.playerId,
          pos: [respawnedPlayer.x, respawnedPlayer.y, respawnedPlayer.z],
          yaw: respawnedPlayer.yaw,
        });
      },
      state.ruleset === 'ELIMINATION_BO5'
    );

    state.players.forEach((p) => {
      this.snapshots.recordPlayerSample(p.playerId, {
        timestampMs: nowMs,
        serverTick: state.serverTick,
        x: p.x,
        y: p.y,
        z: p.z,
        stance: p.stance as PlayerStance,
        alive: p.alive,
      });
    });
  }

  private collectLagCompensatedTargets(
    state: GameState,
    attacker: PlayerState,
    nowMs: number,
    rewindMs: number
  ): TargetPlayerSnapshot[] {
    const out: TargetPlayerSnapshot[] = [];
    state.players.forEach((p) => {
      if (p.playerId === attacker.playerId || p.team === attacker.team || !p.alive) return;
      const rewound = this.snapshots.sampleAtTime(p.playerId, nowMs, rewindMs);
      if (rewound && rewound.alive) {
        out.push({
          playerId: p.playerId,
          x: rewound.x,
          y: rewound.y,
          z: rewound.z,
          stance: rewound.stance,
        });
      } else {
        out.push({
          playerId: p.playerId,
          x: p.x,
          y: p.y,
          z: p.z,
          stance: p.stance as PlayerStance,
        });
      }
    });
    return out;
  }

  private stepHealing(state: GameState, dt: number): void {
    state.players.forEach((p) => {
      if (!p.alive || !p.isHealing) {
        if (p.isHealing) {
          p.isHealing = false;
          p.healProgress = 0;
        }
        return;
      }
      if (p.medkits <= 0 || p.hp >= p.maxHp) {
        p.isHealing = false;
        p.healProgress = 0;
        return;
      }

      p.healProgress = Math.min(1, p.healProgress + dt / HEAL_CONSTANTS.CHANNEL_DURATION_SEC);
      if (p.healProgress >= 1) {
        p.medkits = Math.max(0, p.medkits - 1);
        p.hp = Math.min(p.maxHp, p.hp + HEAL_CONSTANTS.HEAL_AMOUNT);
        p.isHealing = false;
        p.healProgress = 0;
        this.broadcaster.sendToPlayer(p.playerId, 'combat:heal_fx', {
          eventId: ++this.eventSeq,
          playerId: p.playerId,
          hp: p.hp,
          medkits: p.medkits,
        });
      }
    });
  }

  private resolveExplosiveHit(
    state: GameState,
    attacker: PlayerState,
    weaponId: SharedWeaponId,
    blastPos: Vec3,
    directHitVehicleId?: string
  ): void {
    const spec = SHARED_WEAPON_SPECS[weaponId];
    const radius = spec.splashRadiusMeters ?? 6.5;
    this.resolveCustomExplosion(
      state,
      attacker,
      weaponId,
      blastPos,
      spec.damage,
      radius,
      directHitVehicleId
    );
  }

  private resolveCustomExplosion(
    state: GameState,
    attacker: PlayerState,
    weaponId: DamageSourceWeaponId,
    blastPos: Vec3,
    maxDamage: number,
    radius: number,
    skipSplashVehicleId?: string
  ): void {
    const origin: Vec3 = blastPos;
    state.players.forEach((victim) => {
      if (victim.playerId === attacker.playerId || victim.team === attacker.team || !victim.alive) {
        return;
      }
      const dist = Math.hypot(
        victim.x - blastPos.x,
        victim.y + 0.9 - blastPos.y,
        victim.z - blastPos.z
      );
      if (dist > radius) return;
      const falloff = Math.max(0.2, 1 - dist / radius);
      const splashDmg = Math.max(1, Math.round(maxDamage * falloff));
      this.applyAndBroadcastDamage(state, attacker, victim, splashDmg, 'TORSO', weaponId, origin);
    });

    // Splash damage against nearby enemy/empty vehicles
    state.vehicles.forEach((veh) => {
      if (veh.destroyed || veh.vehicleId === skipSplashVehicleId) return;
      if (veh.occupyingTeam === attacker.team) return;
      const dist = Math.hypot(veh.x - blastPos.x, veh.y + 1.1 - blastPos.y, veh.z - blastPos.z);
      if (dist <= radius + 2.5) {
        const falloff = Math.max(0.2, 1 - dist / (radius + 2.5));
        this.damageVehicleAndBroadcast(
          state,
          attacker,
          veh.vehicleId,
          Math.max(40, Math.round(maxDamage * 2.1 * falloff)),
          blastPos
        );
      }
    });

    if (state.mode === 'ZOMBIE_COOP') {
      this.zombies.applyExplosionDamageToZombies(
        state,
        attacker,
        blastPos,
        maxDamage,
        radius,
        weaponId,
        this.buildZombieCallbacks(state)
      );
    }
  }

  private buildZombieCallbacks(
    state: GameState,
    matchController?: MatchController
  ): ZombieCallbacks {
    return {
      onHitConfirmed: (attackerId, targetId, zone, damage, fatal) => {
        this.broadcaster.sendToPlayer(attackerId, 'combat:hit_confirmed', {
          eventId: ++this.eventSeq,
          victimId: targetId,
          zone,
          damage,
          fatal,
        });
      },
      onPlayerDamagedByZombie: (victim, attackerZombieId, origin) => {
        this.broadcaster.sendToPlayer(victim.playerId, 'combat:damage_taken', {
          eventId: ++this.eventSeq,
          attackerId: attackerZombieId,
          hpRemaining: victim.hp,
          origin: [origin.x, origin.y, origin.z],
        });
        if (victim.hp <= 0) {
          this.vehicles.vacatePlayerFromAnyVehicle(state, victim, this.movement.getWorldColliders());
        }
      },
      onReconCompleted: (zoneId, zoneName) => {
        this.broadcaster.broadcast('zombie:recon_completed', {
          eventId: ++this.eventSeq,
          zoneId,
          zoneName,
          reconCompleted: state.reconCompleted,
          reconTotal: state.reconTotal,
        });
      },
      onCivilianSaved: (civilianId, rescuerId) => {
        this.broadcaster.broadcast('zombie:civilian_saved', {
          eventId: ++this.eventSeq,
          civilianId,
          rescuerId,
          civiliansSaved: state.civiliansSaved,
          civiliansTotal: state.civiliansTotal,
        });
      },
      onWaveSpawned: (wave, count) => {
        this.broadcaster.broadcast('zombie:wave_spawned', {
          eventId: ++this.eventSeq,
          wave,
          count,
        });
      },
      onAllyShotFx: (allyId, origin, endPoint) => {
        this.broadcaster.broadcast('zombie:ally_shot_fx', {
          eventId: ++this.eventSeq,
          allyId,
          origin: [origin.x, origin.y, origin.z],
          endPoint: [endPoint.x, endPoint.y, endPoint.z],
        });
      },
      onSquadOrderChanged: (order, seatedCount, totalAlive) => {
        this.broadcaster.broadcast('zombie:squad_order', {
          eventId: ++this.eventSeq,
          order,
          seatedCount,
          totalAlive,
        });
      },
      onCityLiberated: (mapId) => {
        this.broadcaster.broadcast('zombie:city_liberated', {
          eventId: ++this.eventSeq,
          mapId,
          civiliansSaved: state.civiliansSaved,
          zombiesKilled: state.zombieKilledInCity,
          liberatedCitiesCsv: state.liberatedCitiesCsv,
        });
        if (matchController) {
          void matchController.finishMatch('TATMADAW', state.hostPlayerId || null);
        }
      },
      onHoldoutFailed: () => {
        if (matchController) {
          void matchController.finishMatch('EAO', null);
        }
      },
    };
  }

  private damageVehicleAndBroadcast(
    state: GameState,
    attacker: PlayerState,
    vehicleId: string,
    rawDamage: number,
    hitPos: Vec3
  ): void {
    const veh = state.vehicles.get(vehicleId);
    if (!veh || veh.destroyed) return;
    if (veh.occupyingTeam === attacker.team) return;

    const dmgRes = this.vehicles.applyVehicleDamage(
      state,
      veh,
      rawDamage,
      this.movement.getWorldColliders()
    );
    if (!dmgRes) return;

    this.broadcaster.sendToPlayer(attacker.playerId, 'combat:hit_confirmed', {
      eventId: ++this.eventSeq,
      victimId: vehicleId,
      zone: 'TORSO',
      damage: dmgRes.damageApplied,
      fatal: dmgRes.destroyedNow,
    });

    if (dmgRes.destroyedNow) {
      this.broadcaster.broadcast('vehicle:destroyed_fx', {
        eventId: ++this.eventSeq,
        vehicleId: dmgRes.vehicleId,
        pos: [dmgRes.blastCenter.x, dmgRes.blastCenter.y, dmgRes.blastCenter.z],
      });
      for (const ejected of dmgRes.ejectedVictims) {
        this.applyAndBroadcastDamage(
          state,
          attacker,
          ejected,
          85,
          'TORSO',
          'vehicle_blast',
          hitPos
        );
      }
    }
  }

  private applyAndBroadcastDamage(
    state: GameState,
    attacker: PlayerState,
    victim: PlayerState,
    rawDamage: number,
    zone: HitboxZone,
    weaponId: DamageSourceWeaponId,
    origin: Vec3
  ): void {
    const res = this.damage.applyDamage(
      state,
      attacker,
      victim,
      rawDamage,
      zone,
      weaponId,
      SIMULATION_CONSTANTS.RESPAWN_DELAY_SEC
    );
    if (!res) return;

    if (res.fatal) {
      this.vehicles.vacatePlayerFromAnyVehicle(state, victim, this.movement.getWorldColliders());
    }

    this.broadcaster.sendToPlayer(attacker.playerId, 'combat:hit_confirmed', {
      eventId: ++this.eventSeq,
      victimId: victim.playerId,
      zone: res.zone,
      damage: res.damageApplied,
      fatal: res.fatal,
    });

    this.broadcaster.sendToPlayer(victim.playerId, 'combat:damage_taken', {
      eventId: ++this.eventSeq,
      attackerId: attacker.playerId,
      hpRemaining: res.victimHpRemaining,
      origin: [origin.x, origin.y, origin.z],
      damage: res.damageApplied,
    });

    if (res.fatal) {
      this.broadcaster.broadcast('combat:kill_event', {
        eventId: ++this.eventSeq,
        killerId: attacker.playerId,
        killerCallsign: attacker.callsign,
        killerTeam: attacker.team,
        victimId: victim.playerId,
        victimCallsign: victim.callsign,
        victimTeam: victim.team,
        weaponId,
        headshot: zone === 'HEAD',
      });
    }
  }

  /**
   * Authoritative AI loop for online practice/test enemy bots inside Private Rooms.
   * Uses the exact same MovementSystem, HitDetectionSystem, WeaponSystem & DamageSystem
   * as human players so movement, LOS, damage, kills & respawns behave identically.
   */
  private stepTestBots(state: GameState, dt: number, nowMs: number): void {
    const colliders = this.movement.getWorldColliders();
    state.players.forEach((bot) => {
      if (!bot.isBot || !bot.alive) return;

      let ai = this.botAi.get(bot.playerId);
      if (!ai) {
        ai = {
          fireCooldownSec: 0.75,
          strafeSign: 1,
          strafeFlipTimerSec: 2.2,
          shotSeq: 0,
        };
        this.botAi.set(bot.playerId, ai);
      }

      ai.fireCooldownSec = Math.max(0, ai.fireCooldownSec - dt);
      ai.strafeFlipTimerSec -= dt;
      if (ai.strafeFlipTimerSec <= 0) {
        ai.strafeSign = ai.strafeSign === 1 ? -1 : 1;
        ai.strafeFlipTimerSec = 1.8 + ((ai.shotSeq % 5) * 0.35);
      }

      // Find nearest alive opposing player
      let nearest: PlayerState | null = null;
      let nearestDist = Infinity;
      state.players.forEach((other) => {
        if (other.playerId === bot.playerId || other.team === bot.team || !other.alive) return;
        const d = Math.hypot(other.x - bot.x, other.y - bot.y, other.z - bot.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = other;
        }
      });

      if (!nearest) return;
      const target = nearest as PlayerState;
      const dx = target.x - bot.x;
      const dy = target.y + 1.18 - (bot.y + 1.56);
      const dz = target.z - bot.z;
      const horiz = Math.max(0.01, Math.hypot(dx, dz));
      const desiredYaw = Math.atan2(-dx, -dz);
      const desiredPitch = Math.atan2(dy, horiz);

      // Walk/sprint closer if far away (> 36m), strafe sideways when within duel range (<= 36m)
      const moveForward = nearestDist > 34;
      const moveLeft = nearestDist <= 42 && ai.strafeSign > 0;
      const moveRight = nearestDist <= 42 && ai.strafeSign < 0;
      const speedMult = this.weapons.getMoveSpeedMultiplier(bot.playerId);

      bot.lastAckSeq = (bot.lastAckSeq + 1) >>> 0;
      this.movement.stepPlayerInput(
        bot,
        {
          seq: bot.lastAckSeq,
          dt,
          forward: moveForward,
          backward: false,
          left: moveLeft,
          right: moveRight,
          analogX: 0,
          analogZ: 0,
          sprint: nearestDist > 55,
          crouch: false,
          jump: false,
          ads: nearestDist <= 50,
          yaw: desiredYaw,
          pitch: desiredPitch,
          weaponSlot: 0,
        },
        speedMult
      );

      // Auto-reload when magazine runs empty
      if (bot.ammoInMag <= 0 && !bot.isReloading && bot.ammoReserve > 0) {
        const started = this.weapons.startReload(bot, bot.activeWeaponId, nowMs);
        if (started) {
          this.broadcaster.broadcast('combat:reload_fx', {
            eventId: ++this.eventSeq,
            playerId: bot.playerId,
            weaponId: bot.activeWeaponId,
          });
        }
        return;
      }

      if (bot.isReloading || ai.fireCooldownSec > 0 || nearestDist > 140) return;

      // Check world obstruction LOS before firing
      const eyeOrigin: Vec3 = this.hitDetection.getPlayerEyeOrigin(
        bot.x,
        bot.y,
        bot.z,
        bot.stance as PlayerStance
      );
      const aimDir = forwardVectorFromAngles(desiredYaw, desiredPitch);
      const obstacleDist = this.hitDetection.castWorldRayDistance(
        eyeOrigin,
        aimDir,
        colliders,
        nearestDist + 1.0,
        state.mapId
      );
      if (obstacleDist + 0.6 < nearestDist) {
        ai.fireCooldownSec = 0.25;
        return;
      }

      // Moderate test accuracy jitter so bot provides fair combat feedback without aimbotting
      const jitterYaw = deterministicHashFloat(`bot_${ai.shotSeq}`, 1) * 0.085;
      const jitterPitch = deterministicHashFloat(`bot_${ai.shotSeq}`, 2) * 0.055;
      ai.shotSeq += 1;
      ai.fireCooldownSec = 0.62;

      this.handleFire(
        state,
        bot,
        {
          seq: ai.shotSeq,
          shotId: `bot_shot_${bot.playerId}_${ai.shotSeq}_${nowMs}`,
          yaw: desiredYaw + jitterYaw,
          pitch: desiredPitch + jitterPitch,
          ads: true,
          weaponId: bot.activeWeaponId,
          interpDelayMs: 0,
        },
        nowMs
      );
    });
  }
}
