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
import { sampleWalkableSurfaceHeight } from '../map/TerrainHeightfield';
import type { MissionEnemyUnit } from './EnemyAIController';
import type { MissionEventSystem } from './MissionEventSystem';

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
  fireCooldown: number;
  fireSound: SoundId;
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

/**
 * Allied 3D Human Squad System:
 * - Uses full 11-bone articulated 3D human character models (OperatorRigVisual).
 * - Supports FOLLOW [G], HOLD POSITION [H], and REGROUP [J] commands.
 * - Obeys strict Stealth Rules of Engagement: allies NEVER fire at NEUTRAL enemies,
 *   preserving player stealth until hostilities begin!
 */
export class SquadManager {
  public readonly members: AlliedSquadMember[] = [];
  public activeCommand: SquadCommand = 'FOLLOW';
  public readonly holdAnchor = new THREE.Vector3();
  public casualtiesCount = 0;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly events: MissionEventSystem
  ) {}

  public spawnSquad(
    count: number,
    faction: FactionId,
    playerSpawn: { readonly x: number; readonly z: number; readonly yaw: number }
  ): void {
    this.clearSquad();
    this.activeCommand = 'FOLLOW';
    this.casualtiesCount = 0;
    this.holdAnchor.set(
      playerSpawn.x,
      sampleWalkableSurfaceHeight(playerSpawn.x, playerSpawn.z),
      playerSpawn.z
    );

    const roster = faction === 'TATMADAW' ? TATMADAW_ALLY_ROLES : EAO_ALLY_ROLES;
    const prefix = faction === 'TATMADAW' ? 'MM-ALLY' : 'EAO-ALLY';

    for (let i = 0; i < count; i++) {
      const role = roster[i % roster.length];
      const offset = FORMATION_OFFSETS[i % FORMATION_OFFSETS.length];
      const rig = new OperatorRigVisual(this.assets, faction, true, role);
      this.sceneRoot.add(rig.root);

      const wx = playerSpawn.x + offset[0];
      const wz = playerSpawn.z + offset[1];
      const wy = sampleWalkableSurfaceHeight(wx, wz);
      const startPos = new THREE.Vector3(wx, wy, wz);
      rig.root.position.copy(startPos);
      rig.root.rotation.y = playerSpawn.yaw;

      const maxHp = role === 'HEAVY' ? 135 : 120;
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
        fireCooldown: 0.35 + i * 0.18,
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
    onDamageEnemy: (enemy: MissionEnemyUnit, damage: number, attackerPos: THREE.Vector3) => void
  ): void {
    const cosY = Math.cos(playerYaw);
    const sinY = Math.sin(playerYaw);
    let allRegrouped = this.activeCommand === 'REGROUP';

    for (let idx = 0; idx < this.members.length; idx++) {
      const m = this.members[idx];
      if (!m.alive) {
        m.rig.updateAnimation(dt, m.pos, m.yaw, 0, false, true, false, false);
        continue;
      }

      m.fireCooldown = Math.max(0, m.fireCooldown - dt);

      // Compute formation destination according to active command
      let goalX: number;
      let goalZ: number;
      let moveSpeedCap = 4.5;

      if (this.activeCommand === 'HOLD') {
        const ang = (idx / Math.max(1, this.members.length)) * Math.PI * 1.4 - 0.7;
        goalX = this.holdAnchor.x + Math.cos(ang) * 2.6;
        goalZ = this.holdAnchor.z + Math.sin(ang) * 2.6;
        moveSpeedCap = 4.2;
      } else if (this.activeCommand === 'REGROUP') {
        const tightX = m.formationOffset[0] * 0.55;
        const tightZ = m.formationOffset[1] * 0.55;
        goalX = playerFeetPos.x + tightX * cosY + tightZ * sinY;
        goalZ = playerFeetPos.z - tightX * sinY + tightZ * cosY;
        moveSpeedCap = 5.8;
      } else {
        const [rx, bz] = m.formationOffset;
        goalX = playerFeetPos.x + rx * cosY + bz * sinY;
        goalZ = playerFeetPos.z - rx * sinY + bz * cosY;
        moveSpeedCap = 4.65;
      }

      const dx = goalX - m.pos.x;
      const dz = goalZ - m.pos.z;
      const distToGoal = Math.hypot(dx, dz);
      if (this.activeCommand === 'REGROUP' && distToGoal > 2.4) {
        allRegrouped = false;
      }

      let moveSpeed = 0;
      if (distToGoal > 1.35) {
        const stepSpeed = distToGoal > 7.0 ? moveSpeedCap : moveSpeedCap * 0.78;
        const dirX = dx / distToGoal;
        const dirZ = dz / distToGoal;
        m.yaw = this.dampAngle(m.yaw, Math.atan2(-dirX, -dirZ), 9.5, dt);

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
          sampleWalkableSurfaceHeight(m.pos.x, m.pos.z),
          14,
          dt
        );
        m.crouched = false;
      } else {
        m.crouched = this.activeCommand === 'HOLD' ? true : playerCrouched;
      }

      // Stealth-Disciplined Target Acquisition: ONLY engage enemies already in COMBAT!
      const mEye = new THREE.Vector3(m.pos.x, m.pos.y + 1.55, m.pos.z);
      let bestEnemy: { unit: MissionEnemyUnit; dist: number } | null = null;

      for (const e of enemies) {
        if (e.fsm.state !== 'COMBAT') continue;
        const eEye = new THREE.Vector3(e.pos.x, e.pos.y + 1.45, e.pos.z);
        const toE = eEye.clone().sub(mEye);
        const dist = toE.length();
        if (dist > 68 || (bestEnemy && dist >= bestEnemy.dist)) continue;
        toE.divideScalar(Math.max(dist, 0.001));
        if (physics.castWorldRay(mEye, toE, dist - 0.5) === null) {
          bestEnemy = { unit: e, dist };
        }
      }

      let isAiming = false;
      if (bestEnemy) {
        isAiming = true;
        const ex = bestEnemy.unit.pos.x - m.pos.x;
        const ez = bestEnemy.unit.pos.z - m.pos.z;
        m.yaw = this.dampAngle(m.yaw, Math.atan2(-ex, -ez), 10.5, dt);

        if (m.fireCooldown <= 0) {
          m.fireCooldown = m.role === 'SUPPORT' ? 0.24 : 0.48 + Math.random() * 0.28;
          m.rig.triggerMuzzleFlash();
          audio.play3D(m.fireSound, mEye, 0.55, 4.0, 70.0, 0.05);
          const targetPt = new THREE.Vector3(
            bestEnemy.unit.pos.x,
            bestEnemy.unit.pos.y + 1.28,
            bestEnemy.unit.pos.z
          );
          mapRenderer.spawnTracer(mEye, targetPt);
          if (Math.random() < 0.42) {
            onDamageEnemy(bestEnemy.unit, m.role === 'SUPPORT' ? 11 : 14, m.pos);
          }
        }
      }

      m.rig.updateAnimation(dt, m.pos, m.yaw, moveSpeed, m.crouched, false, isAiming, false);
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
    return this.members.map((m) => ({
      id: m.id,
      callsign: m.callsign,
      role: m.role,
      alive: m.alive,
      hpPct: Math.round((m.hp / m.maxHp) * 100),
    }));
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
