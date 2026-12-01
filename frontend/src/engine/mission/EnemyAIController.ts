import * as THREE from 'three';
import type {
  AIAlertState,
  FactionId,
  HitboxRegion,
  MinimapEntity,
  MissionDifficulty,
  SoldierRole,
} from '../../contracts/game.contracts';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { TacticalMapDefinition } from '../map/MapTypes';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { SpatialAudioEngine, SoundId } from '../audio/SpatialAudioEngine';
import type { MapRenderer } from '../renderer/MapRenderer';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import {
  evaluateVehicleCoverForTarget,
  type CoverVehicleTarget,
} from '../vehicle/VehicleCoverSystem';
import {
  LANDMARKS,
  sampleRiverCenterX,
  sampleWalkableSurfaceHeight,
} from '../map/TerrainHeightfield';
import { AIStateMachine, DEFAULT_AI_FSM_CONFIG } from './AIStateMachine';
import type { MissionEnemySpawnSpec } from './MissionDefinition';
import type { MissionEventSystem } from './MissionEventSystem';

export interface MissionEnemyUnit {
  readonly id: string;
  readonly callsign: string;
  readonly faction: FactionId;
  readonly role: SoldierRole;
  readonly isHvt: boolean;
  readonly isSniper: boolean;
  readonly sectorTag?: string;
  readonly rig: OperatorRigVisual;
  readonly fsm: AIStateMachine;
  readonly pos: THREE.Vector3;
  readonly homePos: THREE.Vector3;
  readonly patrolWaypoints: readonly THREE.Vector3[];
  patrolIdx: number;
  idlePauseSec: number;
  yaw: number;
  hp: number;
  maxHp: number;
  crouched: boolean;
  coverTarget: THREE.Vector3 | null;
  coverCrouch: boolean;
  ammoInMag: number;
  magCapacity: number;
  fireSound: SoundId;
  fireCooldown: number;
  rocketCooldown: number;
  burstRemaining: number;
  reloadTimer: number;
  lastVisibleTargetId?: string | null;
}

export interface CombatTargetCandidate {
  readonly id: string;
  readonly kind: 'PLAYER' | 'ALLY_SQUAD' | 'VIP_NPC' | 'DEFENSE_CACHE';
  readonly eyePos: THREE.Vector3;
  readonly feetPos: THREE.Vector3;
  readonly crouched?: boolean;
}

const SQUAD_RADIO_RADIUS_METERS = 42.0;

/**
 * Modular Enemy AI Controller for Tactical Single-Player Missions.
 * Uses AIStateMachine so enemies ALWAYS start in NEUTRAL (calm idle & patrol)
 * and dynamically escalate through ALERT -> COMBAT -> SEARCHING -> DEFEATED.
 */
export class EnemyAIController {
  public readonly units: MissionEnemyUnit[] = [];
  private unitSeq = 0;
  private difficulty: MissionDifficulty = 'VETERAN';
  private sampleWalkableY: (x: number, z: number) => number = sampleWalkableSurfaceHeight;
  private sampleRiverX: (z: number) => number = sampleRiverCenterX;
  private bridgeZs: readonly number[] = [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z];
  private frameTick = 0;
  private readonly unsubFns: Array<() => void> = [];

  public setTerrainSamplers(
    sampleWalkableY: (x: number, z: number) => number = sampleWalkableSurfaceHeight,
    sampleRiverX: (z: number) => number = sampleRiverCenterX,
    bridgeZs: readonly number[] = [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]
  ): void {
    this.sampleWalkableY = sampleWalkableY;
    this.sampleRiverX = sampleRiverX;
    this.bridgeZs = bridgeZs;
  }

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly events: MissionEventSystem
  ) {
    this.bindEvents();
  }

  private bindEvents(): void {
    this.unsubFns.push(
      this.events.on('HOSTILE_SHOT_FIRED', ({ origin, soundRadius, shooterFaction }) => {
        const originVec = new THREE.Vector3(origin[0], origin[1], origin[2]);
        for (const u of this.units) {
          if (u.faction === shooterFaction || u.fsm.state === 'DEFEATED') continue;
          const dist = u.pos.distanceTo(originVec);
          const res = u.fsm.onHostileSound(origin, dist, soundRadius);
          if (res.changed) {
            this.emitStateTransition(u, res.prev, u.fsm.state);
          }
        }
      }),
      this.events.on('EXPLOSION_DETONATED', ({ origin, radius, attackerFaction }) => {
        const originVec = new THREE.Vector3(origin[0], origin[1], origin[2]);
        const acousticRadius = Math.max(68, radius * 7.5);
        for (const u of this.units) {
          if (u.faction === attackerFaction || u.fsm.state === 'DEFEATED') continue;
          const dist = u.pos.distanceTo(originVec);
          const res = u.fsm.onHostileSound(origin, dist, acousticRadius);
          if (res.changed) {
            this.emitStateTransition(u, res.prev, u.fsm.state);
          }
        }
      }),
      this.events.on('AI_RADIO_BROADCAST', ({ senderId, faction, targetPos, radioRadius }) => {
        const sender = this.units.find((x) => x.id === senderId);
        if (!sender) return;
        for (const u of this.units) {
          if (u.id === senderId || u.faction !== faction || u.fsm.state === 'DEFEATED') continue;
          if (u.pos.distanceTo(sender.pos) <= radioRadius) {
            const escalate = sender.fsm.state === 'COMBAT';
            const res = u.fsm.onSquadRadioAlert(targetPos, escalate);
            if (res.changed) {
              this.emitStateTransition(u, res.prev, u.fsm.state);
            }
          }
        }
      })
    );
  }

  private emitStateTransition(
    unit: MissionEnemyUnit,
    prevState: AIAlertState,
    nextState: AIAlertState
  ): void {
    this.events.emit('AI_STATE_CHANGED', {
      unitId: unit.id,
      callsign: unit.callsign,
      prevState,
      nextState,
      position: [unit.pos.x, unit.pos.y, unit.pos.z],
    });
  }

  public configureDifficulty(difficulty: MissionDifficulty): void {
    this.difficulty = difficulty;
  }

  public clearAll(): void {
    for (const u of this.units) {
      this.sceneRoot.remove(u.rig.root);
    }
    this.units.length = 0;
    this.unitSeq = 0;
  }

  public dispose(): void {
    this.clearAll();
    for (const fn of this.unsubFns) fn();
    this.unsubFns.length = 0;
  }

  public spawnEnemies(
    specs: readonly MissionEnemySpawnSpec[],
    enemyFaction: FactionId,
    startInObjectiveAssaultPos?: readonly [number, number, number]
  ): MissionEnemyUnit[] {
    const spawned: MissionEnemyUnit[] = [];
    const hpMult =
      this.difficulty === 'RECRUIT' ? 0.85 : this.difficulty === 'ELITE' ? 1.2 : 1.0;
    const sightRange =
      this.difficulty === 'RECRUIT' ? 24.0 : this.difficulty === 'ELITE' ? 34.0 : 28.5;

    for (const spec of specs) {
      const idx = ++this.unitSeq;
      // Enforce faction rule: AIR_FORCE strictly ONLY in EAO, never in Myanmar Army (TATMADAW)!
      let role: SoldierRole = spec.role ?? 'RIFLEMAN';
      if (enemyFaction === 'TATMADAW' && role === 'AIR_FORCE') {
        role = 'RIFLEMAN';
      }

      const rig = new OperatorRigVisual(this.assets, enemyFaction, false, role);
      this.sceneRoot.add(rig.root);

      const y = this.sampleWalkableY(spec.x, spec.z);
      const startPos = new THREE.Vector3(spec.x, y, spec.z);
      rig.root.position.copy(startPos);
      rig.root.rotation.y = spec.yaw;

      const r = Math.max(3.5, spec.patrolRadius);
      const patrolWaypoints: THREE.Vector3[] = [
        startPos.clone(),
        new THREE.Vector3(
          spec.x + r,
          this.sampleWalkableY(spec.x + r, spec.z),
          spec.z
        ),
        new THREE.Vector3(
          spec.x + r * 0.4,
          this.sampleWalkableY(spec.x + r * 0.4, spec.z + r * 0.85),
          spec.z + r * 0.85
        ),
        new THREE.Vector3(
          spec.x - r * 0.75,
          this.sampleWalkableY(spec.x - r * 0.75, spec.z - r * 0.5),
          spec.z - r * 0.5
        ),
      ];

      const isHvt = Boolean(spec.isHvt);
      const isSniper = Boolean(spec.isSniper);
      const baseHp =
        role === 'HEAVY'
          ? 115
          : role === 'SUPPORT' || role === 'AIR_FORCE'
            ? 105
            : isHvt
              ? 165
              : 100;
      const maxHp = Math.round(baseHp * hpMult * (spec.hpMultiplier ?? 1.0));
      const magCap = role === 'SUPPORT' ? 60 : 30;
      const fireSound: SoundId =
        role === 'SUPPORT'
          ? enemyFaction === 'TATMADAW'
            ? 'lmg_fire'
            : 'pkm_fire'
          : enemyFaction === 'TATMADAW'
            ? 'ma1_fire'
            : 'ak_fire';

      const fsm = new AIStateMachine({
        ...DEFAULT_AI_FSM_CONFIG,
        sightRangeMeters: isSniper ? sightRange * 1.65 : sightRange,
      });

      if (startInObjectiveAssaultPos) {
        fsm.engageObjectiveAdvance(startInObjectiveAssaultPos);
      }

      const prefix = enemyFaction === 'TATMADAW' ? 'MM' : 'EAO';
      const defaultCallsign = isHvt
        ? `HVT-COMMANDER-${String(idx).padStart(2, '0')}`
        : `${prefix}-${role.slice(0, 3)}-${String(idx).padStart(2, '0')}`;
      const unit: MissionEnemyUnit = {
        id: `msn_enm_${idx}`,
        callsign: spec.customCallsign ?? defaultCallsign,
        faction: enemyFaction,
        role,
        isHvt,
        isSniper,
        sectorTag: spec.sectorTag,
        rig,
        fsm,
        pos: startPos,
        homePos: startPos.clone(),
        patrolWaypoints,
        patrolIdx: 1,
        idlePauseSec: 1.0 + (idx % 3) * 0.85,
        yaw: spec.yaw,
        hp: maxHp,
        maxHp,
        crouched: false,
        coverTarget: null,
        coverCrouch: false,
        ammoInMag: magCap,
        magCapacity: magCap,
        fireSound,
        fireCooldown: 0.45 + Math.random() * 0.4,
        rocketCooldown: 4.5 + Math.random() * 3.5,
        burstRemaining: 0,
        reloadTimer: 0,
      };
      this.units.push(unit);
      spawned.push(unit);
    }
    return spawned;
  }

  public getOverallAlertState(): AIAlertState {
    let hasAlert = false;
    let hasSearching = false;
    let anyAlive = false;

    for (const u of this.units) {
      const st = u.fsm.state;
      if (st === 'DEFEATED') continue;
      anyAlive = true;
      if (st === 'COMBAT') return 'COMBAT';
      if (st === 'ALERT') hasAlert = true;
      else if (st === 'SEARCHING') hasSearching = true;
    }
    if (!anyAlive) return 'NEUTRAL';
    if (hasAlert) return 'ALERT';
    if (hasSearching) return 'SEARCHING';
    return 'NEUTRAL';
  }

  public getCounts(sectorTag?: string): { alive: number; defeated: number; total: number } {
    let alive = 0;
    let defeated = 0;
    for (const u of this.units) {
      if (sectorTag && u.sectorTag !== sectorTag) continue;
      if (u.fsm.state === 'DEFEATED') defeated++;
      else alive++;
    }
    return { alive, defeated, total: alive + defeated };
  }

  public getHvtCounts(): { alive: number; killed: number; total: number } {
    let alive = 0;
    let killed = 0;
    for (const u of this.units) {
      if (!u.isHvt) continue;
      if (u.fsm.state === 'DEFEATED') killed++;
      else alive++;
    }
    return { alive, killed, total: alive + killed };
  }

  public raycastEnemies(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number
  ): {
    unit: MissionEnemyUnit;
    distance: number;
    point: THREE.Vector3;
    region: HitboxRegion;
  } | null {
    let closest: {
      unit: MissionEnemyUnit;
      distance: number;
      point: THREE.Vector3;
      region: HitboxRegion;
    } | null = null;

    for (const u of this.units) {
      if (u.fsm.state === 'DEFEATED') continue;
      const hit = u.rig.intersectRay(
        origin,
        dir,
        closest ? closest.distance : maxDist,
        u.crouched
      );
      if (hit && (!closest || hit.distance < closest.distance)) {
        closest = { unit: u, ...hit };
      }
    }
    return closest;
  }

  public applyDamage(
    unit: MissionEnemyUnit,
    damage: number,
    _region: HitboxRegion,
    attackerPos: THREE.Vector3,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld,
    explosiveBlastOrigin?: THREE.Vector3
  ): { fatal: boolean } {
    if (unit.fsm.state === 'DEFEATED') return { fatal: false };

    unit.hp = Math.max(0, unit.hp - damage);
    unit.rig.triggerFlinch();

    if (unit.hp <= 0) {
      const res = unit.fsm.markDefeated();
      if (explosiveBlastOrigin) {
        unit.rig.triggerExplosiveBlast(explosiveBlastOrigin);
      }
      if (res.changed) {
        this.emitStateTransition(unit, res.prev, 'DEFEATED');
      }
      this.events.emit('ENEMY_DEFEATED', {
        unitId: unit.id,
        callsign: unit.callsign,
        role: unit.role,
        position: [unit.pos.x, unit.pos.y, unit.pos.z],
        sectorTag: unit.sectorTag,
        byExplosion: Boolean(explosiveBlastOrigin),
      });
      // Nearby squadmates within 28m witness the casualty and immediately alert!
      this.events.emit('AI_RADIO_BROADCAST', {
        senderId: unit.id,
        faction: unit.faction,
        targetPos: [attackerPos.x, attackerPos.y, attackerPos.z],
        radioRadius: 28.0,
      });
      return { fatal: true };
    }

    const dmgTransition = unit.fsm.onDamaged([
      attackerPos.x,
      attackerPos.y,
      attackerPos.z,
    ]);
    if (dmgTransition.changed) {
      this.emitStateTransition(unit, dmgTransition.prev, unit.fsm.state);
    }

    // Broadcast tactical radio alert to nearby squadmates
    this.events.emit('AI_RADIO_BROADCAST', {
      senderId: unit.id,
      faction: unit.faction,
      targetPos: [attackerPos.x, attackerPos.y, attackerPos.z],
      radioRadius: SQUAD_RADIO_RADIUS_METERS,
    });

    if (unit.hp < unit.maxHp * 0.55 && !unit.coverTarget) {
      const cover = this.findNearestCover(unit.pos, attackerPos, mapDef, physics);
      if (cover) {
        unit.coverTarget = new THREE.Vector3(cover.pos[0], cover.pos[1], cover.pos[2]);
        unit.coverCrouch = cover.crouchCover;
      }
    }

    return { fatal: false };
  }

  private findNearestCover(
    unitPos: THREE.Vector3,
    threatPos: THREE.Vector3,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld
  ): { pos: readonly [number, number, number]; crouchCover: boolean } | null {
    let best: { pos: readonly [number, number, number]; crouchCover: boolean } | null = null;
    let bestDist = Infinity;

    for (const node of mapDef.coverNodes) {
      const nPos = new THREE.Vector3(node.pos[0], node.pos[1] + 0.9, node.pos[2]);
      const d = unitPos.distanceTo(nPos);
      if (d > 34 || d >= bestDist) continue;
      const toThreat = threatPos.clone().sub(nPos);
      const tLen = toThreat.length();
      if (tLen < 4) continue;
      toThreat.divideScalar(tLen);
      if (physics.castWorldRay(nPos, toThreat, tLen - 0.8) !== null) {
        bestDist = d;
        best = node;
      }
    }
    return best;
  }

  public update(
    dt: number,
    targets: readonly CombatTargetCandidate[],
    physics: PhysicsWorld,
    audio: SpatialAudioEngine,
    mapRenderer: MapRenderer,
    onHitTarget: (
      target: CombatTargetCandidate,
      damage: number,
      unit: MissionEnemyUnit
    ) => void,
    onLaunchRocket: (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      faction: FactionId,
      callsign: string,
      weaponId?: 'rpg7_launcher' | 'm79_launcher'
    ) => void,
    vehicleCoverTargets?: ReadonlyArray<CoverVehicleTarget>
  ): void {
    this.frameTick = (this.frameTick + 1) & 3;
    const accMult =
      this.difficulty === 'RECRUIT' ? 0.72 : this.difficulty === 'ELITE' ? 1.22 : 1.0;
    const dmgMult =
      this.difficulty === 'RECRUIT' ? 0.75 : this.difficulty === 'ELITE' ? 1.2 : 1.0;

    for (let uIdx = 0; uIdx < this.units.length; uIdx++) {
      const u = this.units[uIdx];
      if (u.fsm.state === 'DEFEATED') {
        u.rig.updateAnimation(dt, u.pos, u.yaw, 0, false, true, false, false);
        continue;
      }

      u.fireCooldown = Math.max(0, u.fireCooldown - dt);
      u.rocketCooldown = Math.max(0, u.rocketCooldown - dt);

      // Evaluate closest visible opposing candidate (staggered 4-frame raycast cache when > 8 units)
      const uEye = new THREE.Vector3(u.pos.x, u.pos.y + (u.crouched ? 1.15 : 1.62), u.pos.z);
      const uFwd = new THREE.Vector3(-Math.sin(u.yaw), 0, -Math.cos(u.yaw));

      let bestVisible: {
        cand: CombatTargetCandidate;
        dist: number;
        fwdDot: number;
      } | null = null;

      const runFullScan =
        this.units.length <= 8 ||
        (uIdx + this.frameTick) % 4 === 0 ||
        !u.lastVisibleTargetId;

      if (!runFullScan && u.lastVisibleTargetId) {
        const cached = targets.find((t) => t.id === u.lastVisibleTargetId);
        if (cached) {
          const toC = cached.eyePos.clone().sub(uEye);
          const dist = toC.length();
          if (dist <= 92) {
            const horiz = new THREE.Vector3(toC.x, 0, toC.z).normalize();
            bestVisible = { cand: cached, dist, fwdDot: uFwd.dot(horiz) };
          } else {
            u.lastVisibleTargetId = null;
          }
        } else {
          u.lastVisibleTargetId = null;
        }
      }

      if (runFullScan) {
        for (const cand of targets) {
          // In NEUTRAL state, enemies only visually detect human operators (never inanimate supply boxes!)
          if (u.fsm.state === 'NEUTRAL' && cand.kind === 'DEFENSE_CACHE') continue;

          const toC = cand.eyePos.clone().sub(uEye);
          const dist = toC.length();
          if (dist > 90 || (bestVisible && dist >= bestVisible.dist)) continue;
          const dir = toC.divideScalar(Math.max(dist, 0.001));
          const horiz = new THREE.Vector3(dir.x, 0, dir.z).normalize();
          const fwdDot = uFwd.dot(horiz);

          if (physics.castWorldRay(uEye, dir, dist - 0.55) === null) {
            // Solid vehicle armor/bed blocks stealth detection when patrolling calmly (NEUTRAL)
            if (u.fsm.state === 'NEUTRAL' && vehicleCoverTargets && vehicleCoverTargets.length > 0) {
              const cover = evaluateVehicleCoverForTarget(
                uEye,
                cand.feetPos,
                cand.crouched ?? false,
                vehicleCoverTargets
              );
              if (cover.status === 'SOLID') {
                continue;
              }
            }
            bestVisible = { cand, dist, fwdDot };
          }
        }
        u.lastVisibleTargetId = bestVisible ? bestVisible.cand.id : null;
      }

      const stepRes = u.fsm.step({
        dt,
        hasLineOfSight: bestVisible !== null,
        targetDistance: bestVisible ? bestVisible.dist : 999,
        forwardDotTarget: bestVisible ? bestVisible.fwdDot : -1,
        targetPos: bestVisible
          ? [
              bestVisible.cand.feetPos.x,
              bestVisible.cand.feetPos.y,
              bestVisible.cand.feetPos.z,
            ]
          : null,
      });

      if (stepRes.changed) {
        this.emitStateTransition(u, stepRes.prev, u.fsm.state);
      }

      // Broadcast squad radio once upon entering ALERT or COMBAT
      if (
        (u.fsm.state === 'ALERT' || u.fsm.state === 'COMBAT') &&
        !u.fsm.radioBroadcastSent &&
        u.fsm.lastKnownTargetPos
      ) {
        u.fsm.radioBroadcastSent = true;
        this.events.emit('AI_RADIO_BROADCAST', {
          senderId: u.id,
          faction: u.faction,
          targetPos: u.fsm.lastKnownTargetPos,
          radioRadius: SQUAD_RADIO_RADIUS_METERS,
        });
      }

      let moveSpeed = 0;
      let isAiming = false;
      let isReloading = false;

      if (u.reloadTimer > 0) {
        u.reloadTimer -= dt;
        isReloading = true;
        if (u.reloadTimer <= 0) {
          u.ammoInMag = u.magCapacity;
        }
      }

      switch (u.fsm.state) {
        case 'NEUTRAL': {
          // Calm assigned patrol & idle breathing — NEVER fires at player!
          u.crouched = false;
          if (u.idlePauseSec > 0) {
            u.idlePauseSec -= dt;
            moveSpeed = 0;
          } else {
            const wp = u.patrolWaypoints[u.patrolIdx];
            moveSpeed = this.steerUnitToward(u, wp, 2.25, dt, physics);
            if (Math.hypot(u.pos.x - wp.x, u.pos.z - wp.z) < 1.35) {
              u.patrolIdx = (u.patrolIdx + 1) % u.patrolWaypoints.length;
              u.idlePauseSec = 1.6 + Math.random() * 1.8;
            }
          }
          break;
        }

        case 'ALERT': {
          // Suspicious stance: orient toward stimulus, weapon raised, hold position briefly
          isAiming = true;
          u.crouched = false;
          if (u.fsm.lastKnownTargetPos) {
            const dx = u.fsm.lastKnownTargetPos[0] - u.pos.x;
            const dz = u.fsm.lastKnownTargetPos[2] - u.pos.z;
            const desiredYaw = Math.atan2(-dx, -dz);
            u.yaw = this.dampAngle(u.yaw, desiredYaw, 7.5, dt);
          }
          break;
        }

        case 'SEARCHING': {
          // Cautiously advance to last known position and scan left/right
          isAiming = true;
          u.crouched = false;
          if (u.fsm.lastKnownTargetPos) {
            const goal = new THREE.Vector3(
              u.fsm.lastKnownTargetPos[0],
              u.fsm.lastKnownTargetPos[1],
              u.fsm.lastKnownTargetPos[2]
            );
            const distToGoal = Math.hypot(u.pos.x - goal.x, u.pos.z - goal.z);
            if (distToGoal > 2.4) {
              moveSpeed = this.steerUnitToward(u, goal, 3.1, dt, physics);
            } else {
              u.yaw += Math.sin(u.fsm.stateElapsedSec * 2.1) * 1.15 * dt;
            }
          }
          break;
        }

        case 'COMBAT': {
          isAiming = true;
          if (u.coverTarget) {
            const dCover = Math.hypot(u.pos.x - u.coverTarget.x, u.pos.z - u.coverTarget.z);
            if (dCover > 1.25) {
              moveSpeed = this.steerUnitToward(u, u.coverTarget, 4.5, dt, physics);
              u.crouched = false;
            } else {
              u.coverTarget = null;
              u.crouched = u.coverCrouch;
            }
          } else if (bestVisible) {
            const dx = bestVisible.cand.eyePos.x - u.pos.x;
            const dz = bestVisible.cand.eyePos.z - u.pos.z;
            u.yaw = this.dampAngle(u.yaw, Math.atan2(-dx, -dz), 10.0, dt);

            if (bestVisible.dist > 26.0) {
              moveSpeed = this.steerUnitToward(u, bestVisible.cand.feetPos, 3.6, dt, physics);
              u.crouched = false;
            } else if (bestVisible.dist > 10.0 && (u.role === 'SUPPORT' || u.hp < 68)) {
              u.crouched = true;
            } else if (bestVisible.dist >= 7.5 && bestVisible.dist <= 26.0) {
              // Active tactical combat strafing so Campaign enemies flank & dodge incoming fire
              u.crouched = false;
              const strafeSign = (Math.floor(u.fsm.stateElapsedSec * 0.45) + u.ammoInMag) % 2 === 0 ? 1 : -1;
              const len = Math.max(0.1, Math.hypot(dx, dz));
              const strafeGoal = new THREE.Vector3(
                u.pos.x + (-dz / len) * strafeSign * 2.8,
                u.pos.y,
                u.pos.z + (dx / len) * strafeSign * 2.8
              );
              moveSpeed = this.steerUnitToward(u, strafeGoal, 2.25, dt, physics);
            } else {
              u.crouched = false;
            }

            if (!isReloading) {
              this.tryCombatFire(
                u,
                bestVisible.cand,
                bestVisible.dist,
                accMult,
                dmgMult,
                audio,
                mapRenderer,
                onHitTarget,
                onLaunchRocket,
                vehicleCoverTargets
              );
            }
          } else if (u.fsm.lastKnownTargetPos) {
            const chaseGoal = new THREE.Vector3(
              u.fsm.lastKnownTargetPos[0],
              u.fsm.lastKnownTargetPos[1],
              u.fsm.lastKnownTargetPos[2]
            );
            if (Math.hypot(u.pos.x - chaseGoal.x, u.pos.z - chaseGoal.z) > 3.2) {
              moveSpeed = this.steerUnitToward(u, chaseGoal, 3.85, dt, physics);
            }
          }
          break;
        }
      }

      u.rig.updateAnimation(
        dt,
        u.pos,
        u.yaw,
        moveSpeed,
        u.crouched,
        false,
        isAiming,
        isReloading
      );
    }
  }

  private tryCombatFire(
    u: MissionEnemyUnit,
    target: CombatTargetCandidate,
    distance: number,
    accMult: number,
    dmgMult: number,
    audio: SpatialAudioEngine,
    mapRenderer: MapRenderer,
    onHitTarget: (
      target: CombatTargetCandidate,
      damage: number,
      unit: MissionEnemyUnit
    ) => void,
    onLaunchRocket: (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      faction: FactionId,
      callsign: string,
      weaponId?: 'rpg7_launcher' | 'm79_launcher'
    ) => void,
    vehicleCoverTargets?: ReadonlyArray<CoverVehicleTarget>
  ): void {
    if (u.ammoInMag <= 0) {
      u.reloadTimer = 2.0;
      return;
    }

    const muzzlePos = new THREE.Vector3(u.pos.x, u.pos.y + 1.42, u.pos.z);

    // Heavy Role launches real 3D RPG-7 HEAT rockets; Squad Leader & Air Force lob arcing M79 40mm grenades!
    if (u.role === 'HEAVY' && u.rocketCooldown <= 0 && distance >= 12.0 && distance <= 75.0) {
      u.rocketCooldown = 8.5 + Math.random() * 4.0;
      u.fireCooldown = 1.25;
      const rocketDir = target.eyePos.clone().sub(muzzlePos).normalize();
      rocketDir.x += (Math.random() - 0.5) * 0.035;
      rocketDir.y += 0.018 + (Math.random() - 0.5) * 0.02;
      rocketDir.z += (Math.random() - 0.5) * 0.035;
      rocketDir.normalize();

      u.rig.triggerMuzzleFlash();
      audio.play3D('rpg_launch', muzzlePos, 0.96, 6.0, 125.0, 0.04);
      onLaunchRocket(muzzlePos, rocketDir, u.faction, u.callsign, 'rpg7_launcher');
      return;
    } else if (
      (u.role === 'SQUAD_LEADER' || u.role === 'AIR_FORCE') &&
      u.rocketCooldown <= 0 &&
      distance >= 12.0 &&
      distance <= 52.0
    ) {
      u.rocketCooldown = 11.0 + Math.random() * 5.0;
      u.fireCooldown = 1.25;
      const grenDir = target.eyePos.clone().sub(muzzlePos).normalize();
      grenDir.y += 0.22 + distance * 0.0044;
      grenDir.normalize();

      u.rig.triggerMuzzleFlash();
      audio.play3D('m79_thump', muzzlePos, 0.92, 6.0, 115.0, 0.04);
      onLaunchRocket(muzzlePos, grenDir, u.faction, u.callsign, 'm79_launcher');
      return;
    }

    if (u.fireCooldown > 0) return;

    if (u.burstRemaining <= 0) {
      u.burstRemaining = u.role === 'SUPPORT' ? 5 : 3;
    }
    u.burstRemaining -= 1;
    u.ammoInMag -= 1;
    u.fireCooldown = u.burstRemaining > 0 ? (u.role === 'SUPPORT' ? 0.095 : 0.13) : 0.72 + Math.random() * 0.45;

    u.rig.triggerMuzzleFlash();
    audio.play3D(u.fireSound, muzzlePos, 0.72, 4.0, 82.0, 0.05);

    const hitProb = Math.min(
      0.78,
      Math.max(0.14, 0.56 * (1 - distance / 88)) * accMult
    );
    if (Math.random() < hitProb) {
      let tracerEnd = target.eyePos;
      if (vehicleCoverTargets && vehicleCoverTargets.length > 0) {
        const cov = evaluateVehicleCoverForTarget(
          muzzlePos,
          target.feetPos,
          target.crouched ?? false,
          vehicleCoverTargets
        );
        if (cov.blockingHit && cov.status === 'SOLID') {
          tracerEnd = cov.blockingHit.point;
        }
      }
      mapRenderer.spawnTracer(muzzlePos, tracerEnd);
      const rawDmg = (u.role === 'SUPPORT' ? 10 : 12) * dmgMult;
      onHitTarget(target, Math.max(4, Math.round(rawDmg)), u);
    } else {
      const missPt = target.eyePos
        .clone()
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 1.4,
            (Math.random() - 0.5) * 2.2
          )
        );
      mapRenderer.spawnTracer(muzzlePos, missPt);
    }
  }

  private steerUnitToward(
    u: MissionEnemyUnit,
    goal: THREE.Vector3,
    speed: number,
    dt: number,
    physics: PhysicsWorld
  ): number {
    let goalX = goal.x;
    let goalZ = goal.z;
    // Route across river bridges instead of wading through deep water
    const riverAtUnit = this.sampleRiverX(u.pos.z);
    const riverAtGoal = this.sampleRiverX(goalZ);
    if ((u.pos.x - riverAtUnit) * (goalX - riverAtGoal) < -12 && this.bridgeZs.length > 0) {
      let bridgeZ = this.bridgeZs[0];
      let bestDist = Math.abs(u.pos.z - bridgeZ);
      for (const bz of this.bridgeZs) {
        const d = Math.abs(u.pos.z - bz);
        if (d < bestDist) {
          bestDist = d;
          bridgeZ = bz;
        }
      }
      const bridgeX = this.sampleRiverX(bridgeZ);
      if (Math.abs(u.pos.z - bridgeZ) > 2.2 || Math.abs(u.pos.x - bridgeX) > 9.0) {
        goalX = bridgeX;
        goalZ = bridgeZ;
      }
    }

    const dx = goalX - u.pos.x;
    const dz = goalZ - u.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.25) return 0;

    const dirX = dx / dist;
    const dirZ = dz / dist;
    u.yaw = this.dampAngle(u.yaw, Math.atan2(-dirX, -dirZ), 9.0, dt);

    const probeOrigin = new THREE.Vector3(u.pos.x, u.pos.y + 0.95, u.pos.z);
    const probeDir = new THREE.Vector3(dirX, 0, dirZ);
    if (physics.castWorldRay(probeOrigin, probeDir, 1.05) !== null) {
      const sideX = -dirZ;
      const sideZ = dirX;
      u.pos.x += sideX * speed * 0.75 * dt;
      u.pos.z += sideZ * speed * 0.75 * dt;
      u.pos.y = THREE.MathUtils.damp(
        u.pos.y,
        this.sampleWalkableY(u.pos.x, u.pos.z),
        14,
        dt
      );
      return speed * 0.75;
    }

    u.pos.x += dirX * speed * dt;
    u.pos.z += dirZ * speed * dt;
    u.pos.y = THREE.MathUtils.damp(
      u.pos.y,
      this.sampleWalkableY(u.pos.x, u.pos.z),
      14,
      dt
    );
    return speed;
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  public getMinimapEntities(): MinimapEntity[] {
    const list: MinimapEntity[] = [];
    for (const u of this.units) {
      if (u.fsm.state === 'DEFEATED') continue;
      list.push({
        id: u.id,
        x: u.pos.x,
        z: u.pos.z,
        yaw: u.yaw,
        type: 'HOSTILE',
        label: u.fsm.state === 'NEUTRAL' ? undefined : u.fsm.state,
      });
    }
    return list;
  }
}
