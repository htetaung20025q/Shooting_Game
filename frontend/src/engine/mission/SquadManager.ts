import * as THREE from 'three';
import type {
  FactionId,
  MinimapEntity,
  SoldierRole,
  SquadCommand,
  SquadRoleMemberStatus,
} from '../../contracts/game.contracts';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { SpatialAudioEngine, SoundId } from '../audio/SpatialAudioEngine';
import type { MapRenderer } from '../renderer/MapRenderer';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import {
  LANDMARKS,
  sampleRiverCenterX,
  sampleWalkableSurfaceHeight,
} from '../map/TerrainHeightfield';
import type { TacticalMapDefinition } from '../map/MapTypes';
import type { PassengerSystem } from '../vehicle/PassengerSystem';
import type { MissionEnemyUnit } from './EnemyAIController';
import type { MissionEventSystem } from './MissionEventSystem';
import { type NavBridgeNode, SquadNavigation } from './SquadNavigation';

export interface AlliedSquadMember {
  readonly id: string;
  readonly callsign: string;
  readonly faction: FactionId;
  readonly role: SoldierRole;
  readonly rig: OperatorRigVisual;
  readonly pos: THREE.Vector3;
  readonly formationOffset: readonly [number, number]; // local [right, back] relative to leader
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  crouched: boolean;
  ammoInMag: number;
  magCapacity: number;
  burstRemaining: number;
  reloadTimer: number;
  fireCooldown: number;
  rocketCooldown: number;
  fireSound: SoundId;
  lastVisibleEnemyId?: string | null;
}

// Strictly NO AIR_FORCE in Myanmar Army (TATMADAW)
const TATMADAW_ALLY_ROLES: readonly SoldierRole[] = [
  'SQUAD_LEADER',
  'HEAVY',
  'SUPPORT',
  'RIFLEMAN',
];

// EAO Forces include exclusive AIR_FORCE UAV specialist
const EAO_ALLY_ROLES: readonly SoldierRole[] = [
  'SQUAD_LEADER',
  'AIR_FORCE',
  'HEAVY',
  'SUPPORT',
];

const FORMATION_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2.8, 2.4],
  [2.8, 2.4],
  [0.0, 4.2],
  [-5.2, 4.6],
  [5.2, 4.6],
  [-2.8, 6.8],
  [2.8, 6.8],
  [-5.8, 7.2],
  [5.8, 7.2],
  [0.0, 9.0],
];

// Lateral-Forward Assault Skirmish Line Offsets [right, back] used once combat breaks out so allies have clear LOS!
const COMBAT_SKIRMISH_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-3.8, -2.2],
  [3.8, -2.2],
  [-6.6, -1.2],
  [6.6, -1.2],
  [-2.2, -3.4],
  [2.2, -3.4],
  [-8.5, 0.4],
  [8.5, 0.4],
  [-4.8, 1.4],
  [4.8, 1.4],
];

function computeFormationOffset(index: number): readonly [number, number] {
  if (index < FORMATION_OFFSETS.length) {
    return FORMATION_OFFSETS[index];
  }
  const tier = Math.floor((index - FORMATION_OFFSETS.length) / 6) + 1;
  const col = (index - FORMATION_OFFSETS.length) % 6;
  const side = col % 2 === 0 ? -1 : 1;
  const lane = Math.floor(col / 2) + 1;
  return [side * (lane * 2.9 + (tier % 2) * 0.8), 9.0 + tier * 2.8];
}

function computeSkirmishOffset(index: number): readonly [number, number] {
  if (index < COMBAT_SKIRMISH_OFFSETS.length) {
    return COMBAT_SKIRMISH_OFFSETS[index];
  }
  const tier = Math.floor((index - COMBAT_SKIRMISH_OFFSETS.length) / 8) + 1;
  const col = (index - COMBAT_SKIRMISH_OFFSETS.length) % 8;
  const side = col % 2 === 0 ? -1 : 1;
  const lane = Math.floor(col / 2) + 1;
  return [side * (lane * 3.1 + 1.4), -3.8 + tier * 2.6];
}

/**
 * Allied 3D Human Squad System:
 * - Supports 1..29 AI allies (up to 30v30 with player) with staggered LOS optimization.
 * - Uses full 11-bone articulated 3D human character models (OperatorRigVisual).
 * - Supports FOLLOW [G], HOLD POSITION [H], and REGROUP [J] commands.
 * - Obeys strict Stealth Rules of Engagement: allies NEVER fire at NEUTRAL enemies,
 *   preserving player stealth until hostilities begin!
 */
export class SquadManager {
  public readonly members: AlliedSquadMember[] = [];
  public readonly navigation = new SquadNavigation();
  public passengerSystem: PassengerSystem | null = null;
  public activeCommand: SquadCommand = 'FOLLOW';
  public readonly holdAnchor = new THREE.Vector3();
  public casualtiesCount = 0;
  private frameTick = 0;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly events: MissionEventSystem
  ) {}

  public setPassengerSystem(ps: PassengerSystem | null): void {
    this.passengerSystem = ps;
  }

  public spawnSquad(
    count: number,
    faction: FactionId,
    playerSpawn: { readonly x: number; readonly z: number; readonly yaw: number },
    walkableHeightSampler: (x: number, z: number) => number = sampleWalkableSurfaceHeight,
    positionOverride?: (index: number) => { readonly x: number; readonly z: number }
  ): void {
    this.clearSquad();
    this.activeCommand = 'FOLLOW';
    this.casualtiesCount = 0;
    this.holdAnchor.set(
      playerSpawn.x,
      walkableHeightSampler(playerSpawn.x, playerSpawn.z),
      playerSpawn.z
    );

    const roster = faction === 'TATMADAW' ? TATMADAW_ALLY_ROLES : EAO_ALLY_ROLES;
    const prefix = faction === 'TATMADAW' ? 'MM-ALLY' : 'EAO-ALLY';

    for (let i = 0; i < count; i++) {
      const role = roster[i % roster.length];
      const offset = computeFormationOffset(i);
      const rig = new OperatorRigVisual(this.assets, faction, true, role);
      this.sceneRoot.add(rig.root);

      const overridePt = positionOverride ? positionOverride(i) : null;
      const wx = overridePt ? overridePt.x : playerSpawn.x + offset[0];
      const wz = overridePt ? overridePt.z : playerSpawn.z + offset[1];
      const wy = walkableHeightSampler(wx, wz);
      const startPos = new THREE.Vector3(wx, wy, wz);
      rig.root.position.copy(startPos);
      rig.root.rotation.y = playerSpawn.yaw;

      // Balanced 1:1 with EnemyAIController base HP
      const maxHp = role === 'HEAVY' ? 115 : role === 'SUPPORT' || role === 'AIR_FORCE' ? 105 : 100;
      const magCapacity = role === 'SUPPORT' ? 60 : 30;
      const fireSound: SoundId =
        role === 'SUPPORT'
          ? faction === 'TATMADAW'
            ? 'lmg_fire'
            : 'pkm_fire'
          : faction === 'TATMADAW'
            ? 'ma1_fire'
            : 'ak_fire';

      const idxTag = String(i + 1).padStart(2, '0');
      this.members.push({
        id: `ally_sq_${i + 1}`,
        callsign: `${prefix}-${idxTag}`,
        faction,
        role,
        rig,
        pos: startPos,
        formationOffset: offset,
        yaw: playerSpawn.yaw,
        hp: maxHp,
        maxHp,
        alive: true,
        crouched: false,
        ammoInMag: magCapacity,
        magCapacity,
        burstRemaining: 0,
        reloadTimer: 0,
        fireCooldown: 0.4 + i * 0.12,
        rocketCooldown: 4.5 + i * 0.85,
        fireSound,
      });
    }
  }

  public clearSquad(): void {
    for (const m of this.members) {
      this.sceneRoot.remove(m.rig.root);
    }
    this.members.length = 0;
    this.casualtiesCount = 0;
  }

  public issueCommand(command: SquadCommand, playerFeetPos: THREE.Vector3): void {
    this.activeCommand = command;
    if (command === 'HOLD') {
      this.holdAnchor.copy(playerFeetPos);
    }
    this.events.emit('SQUAD_ORDER_CHANGED', { command });
    const label =
      command === 'FOLLOW'
        ? 'SQUAD ORDER: FOLLOW IN WEDGE FORMATION'
        : command === 'HOLD'
          ? 'SQUAD ORDER: HOLD & DEFEND POSITION'
          : 'SQUAD ORDER: REGROUP ON LEADER';
    this.events.emit('MISSION_NOTIFICATION', {
      title: label,
      tone: 'info',
    });
  }

  public applyDamageToMember(
    memberId: string,
    damage: number,
    blastOrigin?: THREE.Vector3
  ): void {
    const m = this.members.find((x) => x.id === memberId);
    if (!m || !m.alive) return;

    m.hp = Math.max(0, m.hp - damage);
    m.rig.triggerFlinch();
    if (m.hp <= 0) {
      m.alive = false;
      this.casualtiesCount += 1;
      if (blastOrigin) {
        m.rig.triggerExplosiveBlast(blastOrigin);
      }
      this.events.emit('SQUAD_MEMBER_DOWN', {
        memberId: m.id,
        callsign: m.callsign,
      });
      this.events.emit('MISSION_NOTIFICATION', {
        title: `SQUAD CASUALTY // ${m.callsign} DOWN`,
        tone: 'danger',
      });
    }
  }

  public update(
    dt: number,
    playerFeetPos: THREE.Vector3,
    playerYaw: number,
    playerCrouched: boolean,
    enemies: readonly MissionEnemyUnit[],
    physics: PhysicsWorld,
    audio: SpatialAudioEngine,
    mapRenderer: MapRenderer,
    onDamageEnemy: (
      enemy: MissionEnemyUnit,
      damage: number,
      attackerPos: THREE.Vector3,
      attackerMember: AlliedSquadMember
    ) => void,
    onLaunchRocket?: (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      faction: FactionId,
      callsign: string,
      weaponId?: 'rpg7_launcher' | 'm79_launcher'
    ) => void,
    navOptions?: {
      readonly sampleWalkableHeight?: (x: number, z: number) => number;
      readonly sampleRiverCenterX?: (z: number) => number;
      readonly bridges?: readonly NavBridgeNode[];
      readonly mapDef?: TacticalMapDefinition;
    }
  ): void {
    const cosY = Math.cos(playerYaw);
    const sinY = Math.sin(playerYaw);
    let allRegrouped = this.activeCommand === 'REGROUP';

    const sampleWalk = navOptions?.sampleWalkableHeight ?? sampleWalkableSurfaceHeight;
    const sampleRiverX = navOptions?.sampleRiverCenterX ?? sampleRiverCenterX;
    const bridges: readonly NavBridgeNode[] = navOptions?.bridges ?? [
      { x: sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z), z: LANDMARKS.NORTH_BRIDGE_Z },
      { x: sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z), z: LANDMARKS.SOUTH_BRIDGE_Z },
    ];

    // Stealth check: allies stay silent while all enemies are NEUTRAL, then switch to aggressive assault once alerted/combat!
    this.frameTick = (this.frameTick + 1) & 3;
    const combatEngaged = enemies.some(
      (e) => e.fsm.state === 'COMBAT' || e.fsm.state === 'ALERT'
    );

    for (let idx = 0; idx < this.members.length; idx++) {
      const m = this.members[idx];
      if (!m.alive) {
        m.rig.updateAnimation(dt, m.pos, m.yaw, 0, false, true, false, false);
        continue;
      }

      // Yield transform & animation control to PassengerSystem when riding, boarding, or disembarking
      const pState = this.passengerSystem?.getStatus(m.id).state ?? 'ON_FOOT';
      if (pState !== 'ON_FOOT') {
        allRegrouped = false;
        continue;
      }
      // Restore upright ground orientation cleanly once back ON_FOOT
      m.rig.root.rotation.set(0, m.yaw, 0);

      m.fireCooldown = Math.max(0, m.fireCooldown - dt);
      m.rocketCooldown = Math.max(0, m.rocketCooldown - dt);
      let isReloading = false;
      if (m.reloadTimer > 0) {
        m.reloadTimer = Math.max(0, m.reloadTimer - dt);
        isReloading = true;
        if (m.reloadTimer <= 0) {
          m.ammoInMag = m.magCapacity;
          isReloading = false;
        }
      }

      // Staggered 4-frame LOS raycast caching for smooth 60 FPS in 30v30 firefights
      const mEye = new THREE.Vector3(m.pos.x, m.pos.y + 1.55, m.pos.z);
      let bestVisibleEnemy: { unit: MissionEnemyUnit; dist: number } | null = null;
      let nearestActiveHostile: { unit: MissionEnemyUnit; dist: number } | null = null;

      if (combatEngaged) {
        const runFullRayScan =
          this.members.length <= 8 || (idx + this.frameTick) % 4 === 0 || !m.lastVisibleEnemyId;

        if (!runFullRayScan && m.lastVisibleEnemyId) {
          const cached = enemies.find(
            (e) => e.id === m.lastVisibleEnemyId && e.fsm.state !== 'DEFEATED' && e.hp > 0
          );
          if (cached) {
            const d = cached.pos.distanceTo(m.pos);
            if (d <= 98) {
              bestVisibleEnemy = { unit: cached, dist: d };
              nearestActiveHostile = { unit: cached, dist: d };
            } else {
              m.lastVisibleEnemyId = null;
            }
          } else {
            m.lastVisibleEnemyId = null;
          }
        }

        if (runFullRayScan) {
          for (const e of enemies) {
            if (e.fsm.state !== 'COMBAT' && e.fsm.state !== 'ALERT' && e.fsm.state !== 'SEARCHING') {
              continue;
            }
            const eEye = new THREE.Vector3(e.pos.x, e.pos.y + 1.45, e.pos.z);
            const toE = eEye.clone().sub(mEye);
            const dist = toE.length();
            if (dist < 110 && (!nearestActiveHostile || dist < nearestActiveHostile.dist)) {
              nearestActiveHostile = { unit: e, dist };
            }
            if (dist > 96 || (bestVisibleEnemy && dist >= bestVisibleEnemy.dist)) continue;
            toE.divideScalar(Math.max(dist, 0.001));
            if (physics.castWorldRay(mEye, toE, dist - 0.5) === null) {
              bestVisibleEnemy = { unit: e, dist };
            }
          }
          m.lastVisibleEnemyId = bestVisibleEnemy ? bestVisibleEnemy.unit.id : null;
        }
      } else {
        m.lastVisibleEnemyId = null;
      }

      // Compute tactical destination according to active command & live combat posture
      let goalX: number;
      let goalZ: number;
      let moveSpeedCap = 4.85;

      if (this.activeCommand === 'HOLD') {
        const ang = (idx / Math.max(1, this.members.length)) * Math.PI * 1.4 - 0.7;
        goalX = this.holdAnchor.x + Math.cos(ang) * 2.8;
        goalZ = this.holdAnchor.z + Math.sin(ang) * 2.8;
        moveSpeedCap = 4.4;
      } else if (this.activeCommand === 'REGROUP') {
        const tightX = m.formationOffset[0] * 0.55;
        const tightZ = m.formationOffset[1] * 0.55;
        goalX = playerFeetPos.x + tightX * cosY + tightZ * sinY;
        goalZ = playerFeetPos.z - tightX * sinY + tightZ * cosY;
        moveSpeedCap = 5.8;
      } else if (combatEngaged) {
        const skirmishOffset = computeSkirmishOffset(idx);
        if (!bestVisibleEnemy && nearestActiveHostile && nearestActiveHostile.dist < 85) {
          // Advance aggressively onto flanking firing lane toward the obstructed hostile!
          const toHx = nearestActiveHostile.unit.pos.x - playerFeetPos.x;
          const toHz = nearestActiveHostile.unit.pos.z - playerFeetPos.z;
          const hLen = Math.max(1, Math.hypot(toHx, toHz));
          const pushDist = Math.min(12.0, nearestActiveHostile.dist * 0.35);
          const perpX = -toHz / hLen;
          const perpZ = toHx / hLen;
          const flankSpread = ((idx % 2 === 0 ? -1 : 1) * (3.2 + (idx % 3) * 1.8));
          goalX = playerFeetPos.x + (toHx / hLen) * pushDist + perpX * flankSpread;
          goalZ = playerFeetPos.z + (toHz / hLen) * pushDist + perpZ * flankSpread;
          moveSpeedCap = 5.25;
        } else {
          const [rx, bz] = skirmishOffset;
          goalX = playerFeetPos.x + rx * cosY + bz * sinY;
          goalZ = playerFeetPos.z - rx * sinY + bz * cosY;
          moveSpeedCap = 5.05;
        }
      } else {
        const [rx, bz] = m.formationOffset;
        goalX = playerFeetPos.x + rx * cosY + bz * sinY;
        goalZ = playerFeetPos.z - rx * sinY + bz * cosY;
        moveSpeedCap = 4.65;
      }

      // Route cleanly across river bridges instead of wading waist-deep through river channels
      const [routedX, routedZ] = this.navigation.resolveRiverBridgeWaypoint(
        m.pos.x,
        m.pos.z,
        goalX,
        goalZ,
        bridges,
        sampleRiverX
      );
      goalX = routedX;
      goalZ = routedZ;

      const dx = goalX - m.pos.x;
      const dz = goalZ - m.pos.z;
      const distToGoal = Math.hypot(dx, dz);
      if (this.activeCommand === 'REGROUP' && distToGoal > 2.4) {
        allRegrouped = false;
      }

      let moveSpeed = 0;
      if (distToGoal > 1.35) {
        const stepSpeed = distToGoal > 7.0 ? moveSpeedCap : moveSpeedCap * 0.82;
        let dirX = dx / distToGoal;
        let dirZ = dz / distToGoal;
        if (navOptions?.mapDef) {
          const [sx, sz] = this.navigation.computeAvoidanceSteering(
            m.pos.x,
            m.pos.z,
            dirX,
            dirZ,
            navOptions.mapDef,
            this.members,
            m.id
          );
          dirX = sx;
          dirZ = sz;
        }
        if (!bestVisibleEnemy) {
          m.yaw = this.dampAngle(m.yaw, Math.atan2(-dirX, -dirZ), 9.5, dt);
        }

        const probe = new THREE.Vector3(m.pos.x, m.pos.y + 0.95, m.pos.z);
        if (physics.castWorldRay(probe, new THREE.Vector3(dirX, 0, dirZ), 1.0) === null) {
          m.pos.x += dirX * stepSpeed * dt;
          m.pos.z += dirZ * stepSpeed * dt;
          moveSpeed = stepSpeed;
        } else {
          m.pos.x += -dirZ * stepSpeed * 0.7 * dt;
          m.pos.z += dirX * stepSpeed * 0.7 * dt;
          moveSpeed = stepSpeed * 0.7;
        }
        m.pos.y = THREE.MathUtils.damp(
          m.pos.y,
          sampleWalk(m.pos.x, m.pos.z),
          14,
          dt
        );
        m.crouched = false;
      } else {
        m.crouched = this.activeCommand === 'HOLD' ? true : playerCrouched;
      }

      let isAiming = false;
      if (bestVisibleEnemy) {
        isAiming = true;
        const ex = bestVisibleEnemy.unit.pos.x - m.pos.x;
        const ez = bestVisibleEnemy.unit.pos.z - m.pos.z;
        m.yaw = this.dampAngle(m.yaw, Math.atan2(-ex, -ez), 12.0, dt);

        // Allied HEAVY Soldiers Launch Physical 3D RPG-7 HEAT Rockets at Enemy Targets (matched to Enemy HEAVY)
        if (
          !isReloading &&
          m.role === 'HEAVY' &&
          m.rocketCooldown <= 0 &&
          bestVisibleEnemy.dist >= 12.0 &&
          bestVisibleEnemy.dist <= 72.0 &&
          onLaunchRocket &&
          playerFeetPos.distanceTo(bestVisibleEnemy.unit.pos) > 8.5
        ) {
          const muzzle = new THREE.Vector3(m.pos.x, m.pos.y + 1.44, m.pos.z);
          const aimFeet = new THREE.Vector3(
            bestVisibleEnemy.unit.pos.x,
            bestVisibleEnemy.unit.pos.y + 0.75,
            bestVisibleEnemy.unit.pos.z
          );
          const rocketDir = aimFeet.sub(muzzle).normalize();
          m.rig.triggerMuzzleFlash();
          audio.play3D('rpg_launch', muzzle, 0.95, 6.0, 125.0, 0.04);
          onLaunchRocket(muzzle, rocketDir, m.faction, m.callsign, 'rpg7_launcher');
          m.rocketCooldown = 8.5 + Math.random() * 4.0;
          m.fireCooldown = 1.25;
        } else if (
          !isReloading &&
          (m.role === 'SQUAD_LEADER' || m.role === 'AIR_FORCE') &&
          m.rocketCooldown <= 0 &&
          bestVisibleEnemy.dist >= 12.0 &&
          bestVisibleEnemy.dist <= 52.0 &&
          onLaunchRocket &&
          playerFeetPos.distanceTo(bestVisibleEnemy.unit.pos) > 8.5
        ) {
          const muzzle = new THREE.Vector3(m.pos.x, m.pos.y + 1.44, m.pos.z);
          const aimPt = new THREE.Vector3(
            bestVisibleEnemy.unit.pos.x,
            bestVisibleEnemy.unit.pos.y + 0.9,
            bestVisibleEnemy.unit.pos.z
          );
          const grenDir = aimPt.sub(muzzle).normalize();
          grenDir.y += 0.22 + bestVisibleEnemy.dist * 0.0044;
          grenDir.normalize();
          m.rig.triggerMuzzleFlash();
          audio.play3D('m79_thump', muzzle, 0.92, 6.0, 115.0, 0.04);
          onLaunchRocket(muzzle, grenDir, m.faction, m.callsign, 'm79_launcher');
          m.rocketCooldown = 11.0 + Math.random() * 5.0;
          m.fireCooldown = 1.25;
        } else if (!isReloading && m.fireCooldown <= 0) {
          if (m.ammoInMag <= 0) {
            m.reloadTimer = 2.0;
          } else {
            if (m.burstRemaining <= 0) {
              m.burstRemaining = m.role === 'SUPPORT' ? 5 : 3;
            }
            m.burstRemaining -= 1;
            m.ammoInMag -= 1;
            // Balanced 1:1 with EnemyAIController fire cadence, hit probability & bullet damage
            m.fireCooldown =
              m.burstRemaining > 0
                ? m.role === 'SUPPORT'
                  ? 0.095
                  : 0.13
                : 0.72 + Math.random() * 0.45;
            m.rig.triggerMuzzleFlash();
            audio.play3D(m.fireSound, mEye, 0.68, 5.0, 90.0, 0.05);

            const hitProb = Math.min(
              0.72,
              Math.max(0.14, 0.56 * (1 - bestVisibleEnemy.dist / 88))
            );
            if (Math.random() < hitProb) {
              const targetPt = new THREE.Vector3(
                bestVisibleEnemy.unit.pos.x,
                bestVisibleEnemy.unit.pos.y + 1.35,
                bestVisibleEnemy.unit.pos.z
              );
              mapRenderer.spawnTracer(mEye, targetPt);
              onDamageEnemy(
                bestVisibleEnemy.unit,
                m.role === 'SUPPORT' ? 10 : 12,
                m.pos,
                m
              );
            } else {
              const missPt = new THREE.Vector3(
                bestVisibleEnemy.unit.pos.x + (Math.random() - 0.5) * 2.2,
                bestVisibleEnemy.unit.pos.y + 1.3 + (Math.random() - 0.5) * 1.4,
                bestVisibleEnemy.unit.pos.z + (Math.random() - 0.5) * 2.2
              );
              mapRenderer.spawnTracer(mEye, missPt);
            }
          }
        }
      }

      m.rig.updateAnimation(dt, m.pos, m.yaw, moveSpeed, m.crouched, false, isAiming, isReloading);
    }

    if (this.activeCommand === 'REGROUP' && allRegrouped && this.members.some((m) => m.alive)) {
      this.activeCommand = 'FOLLOW';
    }
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  public getSquadStatuses(): SquadRoleMemberStatus[] {
    return this.members.map((m) => {
      const p = this.passengerSystem?.getStatus(m.id);
      return {
        id: m.id,
        callsign: m.callsign,
        role: m.role,
        alive: m.alive,
        hpPct: Math.round((m.hp / m.maxHp) * 100),
        passengerState: p?.state ?? 'ON_FOOT',
        seatRole: p?.seatRole ?? null,
      };
    });
  }

  public getSurvivalRatio(): { alive: number; total: number; ratio: number } {
    const total = this.members.length;
    if (total === 0) return { alive: 0, total: 0, ratio: 1.0 };
    const alive = this.members.filter((m) => m.alive).length;
    return { alive, total, ratio: alive / total };
  }

  public getMinimapEntities(): MinimapEntity[] {
    return this.members
      .filter((m) => m.alive)
      .map((m) => ({
        id: m.id,
        x: m.pos.x,
        z: m.pos.z,
        yaw: m.yaw,
        type: 'ALLY' as const,
        label: m.callsign,
      }));
  }
}
