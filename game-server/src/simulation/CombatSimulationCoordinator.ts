import type { Client } from '@colyseus/core';
import type { Logger } from 'pino';
import {
  SIMULATION_CONSTANTS,
  type HitboxZone,
  type PlayerStance,
} from '../../../shared/multiplayerTypes.js';
import { SHARED_WEAPON_SPECS, type SharedWeaponId } from '../../../shared/weaponSpecs.js';
import type { MatchController } from '../rooms/MatchController.js';
import type { GameState } from '../state/GameState.js';
import type { PlayerState } from '../state/PlayerState.js';
import { AntiCheatService } from './AntiCheat.js';
import { DamageSystem } from './DamageSystem.js';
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
import { WeaponSystem } from './WeaponSystem.js';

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

export class CombatSimulationCoordinator {
  public readonly inputValidator = new InputValidator();
  public readonly antiCheat: AntiCheatService;
  public readonly snapshots = new SnapshotManager();
  public readonly movement = new MovementSystem();
  public readonly weapons = new WeaponSystem();
  public readonly hitDetection = new HitDetectionSystem();
  public readonly damage = new DamageSystem();
  public readonly respawns = new RespawnSystem();

  private eventSeq = 0;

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

  public onPlayerRemoved(playerId: string): void {
    this.movement.clearPlayer(playerId);
    this.weapons.clearPlayer(playerId);
    this.snapshots.clearPlayer(playerId);
    this.antiCheat.clearPlayer(playerId);
  }

  public onMatchStarted(state: GameState): void {
    this.snapshots.clearAll();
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

  public handleMoveInput(player: PlayerState, raw: unknown, nowMs = Date.now()): void {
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

    const prevX = player.x;
    const prevZ = player.z;
    const speedMult = this.weapons.getMoveSpeedMultiplier(player.playerId);
    this.movement.stepPlayerInput(player, cmd, speedMult);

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

  public handleFire(
    state: GameState,
    attacker: PlayerState,
    raw: unknown,
    nowMs = Date.now()
  ): void {
    if (!this.antiCheat.checkInputRateLimit(attacker.playerId, nowMs, 90)) return;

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
      spec.maxRangeMeters
    );

    // For explosive ordnance (RPG-7, M79, Drone Bomber), detonate on direct player hits too!
    if (spec.isRocketLauncher) {
      const directHit = this.hitDetection.raycastPlayers(origin, centerDir, worldRayDist, enemyTargets);
      if (directHit && directHit.distance < worldRayDist) {
        worldRayDist = directHit.distance;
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
      this.resolveExplosiveHit(state, attacker, cmd.weaponId, fxEndPoint);
      return;
    }

    const damageAccumulator = new Map<
      string,
      { victim: PlayerState; damage: number; bestZone: HitboxZone }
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
          spec.maxRangeMeters
        );
      }

      const hit = this.hitDetection.raycastPlayers(origin, rayDir, worldRayDist, enemyTargets);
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
      }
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

  private resolveExplosiveHit(
    state: GameState,
    attacker: PlayerState,
    weaponId: SharedWeaponId,
    blastPos: Vec3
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
      const splashDmg = this.damage.computeSplashDamage(weaponId, dist);
      if (splashDmg > 0) {
        this.applyAndBroadcastDamage(state, attacker, victim, splashDmg, 'TORSO', weaponId, origin);
      }
    });
  }

  private applyAndBroadcastDamage(
    state: GameState,
    attacker: PlayerState,
    victim: PlayerState,
    rawDamage: number,
    zone: HitboxZone,
    weaponId: SharedWeaponId,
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
}
