import * as THREE from 'three';
import type { FactionId, MinimapEntity } from '../../contracts/game.contracts';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import { sampleWalkableSurfaceHeight } from '../map/TerrainHeightfield';
import type { MissionDefenseTargetSpec, MissionNpcSpec } from './MissionDefinition';
import type { MissionEventSystem } from './MissionEventSystem';

export interface ActiveVipNpc {
  readonly spec: MissionNpcSpec;
  readonly rig: OperatorRigVisual;
  readonly pos: THREE.Vector3;
  readonly extractionPos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  isRescued: boolean;
  isExtracted: boolean;
  isKia: boolean;
  rescueHoldProgress: number; // 0.0 .. 1.0 when holding [E]
  canPlayerInteract: boolean;
  waypointIdx: number;
  stuckTimerSec: number;
  lastProgressX: number;
  lastProgressZ: number;
}

export interface ActiveDefenseTarget {
  readonly spec: MissionDefenseTargetSpec;
  readonly group: THREE.Group;
  readonly pos: THREE.Vector3;
  hp: number;
  maxHp: number;
}

/**
 * Controls Rescue / Escort 3D Human VIP NPCs and Base-Defense Supply Cache Objectives.
 */
export class NPCController {
  public vip: ActiveVipNpc | null = null;
  public defenseTarget: ActiveDefenseTarget | null = null;
  private extractionRingGroup: THREE.Group | null = null;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly events: MissionEventSystem
  ) {}

  public clearAll(): void {
    if (this.vip) {
      this.sceneRoot.remove(this.vip.rig.root);
      this.vip = null;
    }
    if (this.extractionRingGroup) {
      this.sceneRoot.remove(this.extractionRingGroup);
      this.extractionRingGroup = null;
    }
    if (this.defenseTarget) {
      this.sceneRoot.remove(this.defenseTarget.group);
      this.defenseTarget = null;
    }
  }

  public spawnNpc(spec: MissionNpcSpec, faction: FactionId): void {
    if (this.vip) {
      this.sceneRoot.remove(this.vip.rig.root);
    }
    const rig = new OperatorRigVisual(this.assets, faction, true, 'SQUAD_LEADER');
    const y = sampleWalkableSurfaceHeight(spec.startX, spec.startZ);
    const pos = new THREE.Vector3(spec.startX, y, spec.startZ);
    rig.root.position.copy(pos);
    this.sceneRoot.add(rig.root);

    const lastWp = spec.waypoints[spec.waypoints.length - 1] ?? [spec.startX, spec.startZ];
    const extY = sampleWalkableSurfaceHeight(lastWp[0], lastWp[1]);
    const extractionPos = new THREE.Vector3(lastWp[0], extY, lastWp[1]);

    // Build visible emerald Extraction Landing Zone ring
    const extGroup = new THREE.Group();
    extGroup.position.set(extractionPos.x, extY + 0.09, extractionPos.z);
    const ringGeo = new THREE.RingGeometry(
      spec.extractionRadius - 0.3,
      spec.extractionRadius,
      40
    );
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    const beaconGeo = new THREE.CylinderGeometry(0.12, 0.12, 6.5, 10, 1, true);
    beaconGeo.translate(0, 3.25, 0);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    extGroup.add(new THREE.Mesh(ringGeo, ringMat), new THREE.Mesh(beaconGeo, beaconMat));
    this.sceneRoot.add(extGroup);
    this.extractionRingGroup = extGroup;

    this.vip = {
      spec,
      rig,
      pos,
      extractionPos,
      yaw: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      isRescued: spec.mode === 'ESCORT_VIP',
      isExtracted: false,
      isKia: false,
      rescueHoldProgress: 0,
      canPlayerInteract: false,
      waypointIdx: 0,
      stuckTimerSec: 0,
      lastProgressX: pos.x,
      lastProgressZ: pos.z,
    };
  }

  public spawnDefenseTarget(spec: MissionDefenseTargetSpec): void {
    if (this.defenseTarget) {
      this.sceneRoot.remove(this.defenseTarget.group);
    }
    const y = sampleWalkableSurfaceHeight(spec.x, spec.z);
    const group = new THREE.Group();
    group.position.set(spec.x, y, spec.z);

    for (const [ox, oz, rot] of [
      [-0.55, -0.35, 0.15],
      [0.55, -0.3, -0.25],
      [0.0, 0.45, 0.8],
    ] as const) {
      const crate = this.assets.cloneModel('/assets/models/destructible_crate.glb');
      crate.position.set(ox, 0, oz);
      crate.rotation.y = rot;
      crate.scale.setScalar(1.22);
      group.add(crate);
    }

    const ringGeo = new THREE.RingGeometry(2.2, 2.5, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.08;
    group.add(ring);

    this.sceneRoot.add(group);
    this.defenseTarget = {
      spec,
      group,
      pos: new THREE.Vector3(spec.x, y, spec.z),
      hp: spec.maxHp,
      maxHp: spec.maxHp,
    };
  }

  public applyVipDamage(damage: number): void {
    if (!this.vip || this.vip.isKia || this.vip.isExtracted) return;
    this.vip.hp = Math.max(0, this.vip.hp - damage);
    this.vip.rig.triggerFlinch();
    if (this.vip.hp <= 0) {
      this.vip.isKia = true;
      this.events.emit('NPC_KIA', {
        npcId: this.vip.spec.id,
        name: this.vip.spec.callsign,
      });
    }
  }

  public applyDefenseDamage(damage: number): void {
    if (!this.defenseTarget || this.defenseTarget.hp <= 0) return;
    this.defenseTarget.hp = Math.max(0, this.defenseTarget.hp - damage);
    this.events.emit('DEFENSE_TARGET_DAMAGED', {
      hp: this.defenseTarget.hp,
      maxHp: this.defenseTarget.maxHp,
    });
  }

  public update(
    dt: number,
    playerFeetPos: THREE.Vector3,
    interactHeld: boolean,
    underCombatFireNearVip: boolean,
    physics: PhysicsWorld
  ): void {
    if (!this.vip) return;
    const v = this.vip;

    if (v.isKia) {
      v.rig.updateAnimation(dt, v.pos, v.yaw, 0, false, true, false, false);
      return;
    }
    if (v.isExtracted) {
      v.rig.root.visible = false;
      return;
    }

    const distToPlayer = Math.hypot(playerFeetPos.x - v.pos.x, playerFeetPos.z - v.pos.z);

    // Phase 1: Captive awaiting [E] Rescue Interaction
    if (!v.isRescued) {
      v.canPlayerInteract = distToPlayer <= 3.8;
      if (v.canPlayerInteract && interactHeld) {
        v.rescueHoldProgress = Math.min(1, v.rescueHoldProgress + dt / 1.35);
        if (v.rescueHoldProgress >= 1) {
          v.isRescued = true;
          v.canPlayerInteract = false;
          this.events.emit('NPC_RESCUED', {
            npcId: v.spec.id,
            name: v.spec.callsign,
          });
          this.events.emit('MISSION_NOTIFICATION', {
            title: `${v.spec.callsign} RESCUED`,
            subtitle: 'ESCORT ALLIED SPECIALIST TO EXTRACTION ZONE',
            tone: 'success',
          });
        }
      } else {
        v.rescueHoldProgress = Math.max(0, v.rescueHoldProgress - dt * 1.5);
      }
      v.rig.updateAnimation(dt, v.pos, v.yaw, 0, true, false, false, false);
      return;
    }

    // Phase 2: Escort Progression toward Waypoints & Extraction Zone
    v.canPlayerInteract = false;
    const distToExtract = Math.hypot(
      v.pos.x - v.extractionPos.x,
      v.pos.z - v.extractionPos.z
    );
    if (distToExtract <= v.spec.extractionRadius) {
      v.isExtracted = true;
      const hpPct = Math.round((v.hp / v.maxHp) * 100);
      this.events.emit('NPC_EXTRACTED', {
        npcId: v.spec.id,
        name: v.spec.callsign,
        hpPct,
      });
      this.events.emit('MISSION_NOTIFICATION', {
        title: `${v.spec.callsign} EXTRACTED SAFELY`,
        tone: 'success',
      });
      return;
    }

    let moveSpeed = 0;
    const crouched = underCombatFireNearVip && distToPlayer > 9.5;
    const playerDistToExtract = Math.hypot(
      playerFeetPos.x - v.extractionPos.x,
      playerFeetPos.z - v.extractionPos.z
    );

    // VIP advances smoothly when escorted within 36m OR when the player scouts ahead toward Extraction!
    const shouldAdvance =
      distToPlayer <= 36.0 || playerDistToExtract <= distToExtract + 6.0;

    if (shouldAdvance && v.waypointIdx < v.spec.waypoints.length) {
      const [wx, wz] = v.spec.waypoints[v.waypointIdx];
      const dx = wx - v.pos.x;
      const dz = wz - v.pos.z;
      const dWp = Math.hypot(dx, dz);

      if (dWp < 3.2 && v.waypointIdx < v.spec.waypoints.length - 1) {
        v.waypointIdx += 1;
        v.stuckTimerSec = 0;
      } else if (dWp > 0.35) {
        const baseDirX = dx / dWp;
        const baseDirZ = dz / dWp;
        const speed = underCombatFireNearVip ? 3.85 : 4.75;

        // 7-ray radial obstacle avoidance around trees, stilt houses, APCs, sandbags & bridge guardrails
        const steerAngles = [0, 0.45, -0.45, 0.92, -0.92, 1.38, -1.38] as const;
        const probe = new THREE.Vector3(v.pos.x, v.pos.y + 1.15, v.pos.z);
        let chosenX: number | null = null;
        let chosenZ: number | null = null;

        for (const angle of steerAngles) {
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const candX = baseDirX * cosA - baseDirZ * sinA;
          const candZ = baseDirX * sinA + baseDirZ * cosA;
          if (physics.castWorldRay(probe, new THREE.Vector3(candX, 0, candZ), 1.05) === null) {
            chosenX = candX;
            chosenZ = candZ;
            break;
          }
        }

        const stepDirX = chosenX ?? baseDirX;
        const stepDirZ = chosenZ ?? baseDirZ;
        const stepScale = chosenX !== null ? 1.0 : v.stuckTimerSec >= 1.1 ? 0.85 : 0.25;

        v.yaw = Math.atan2(-stepDirX, -stepDirZ);
        const stepDist = speed * stepScale * dt;
        v.pos.x += stepDirX * stepDist;
        v.pos.z += stepDirZ * stepDist;
        moveSpeed = speed * stepScale;
        v.pos.y = THREE.MathUtils.damp(
          v.pos.y,
          sampleWalkableSurfaceHeight(v.pos.x, v.pos.z),
          14,
          dt
        );

        // Track displacement for deterministic anti-soft-lock recovery
        const movedSinceCheck = Math.hypot(
          v.pos.x - v.lastProgressX,
          v.pos.z - v.lastProgressZ
        );
        if (movedSinceCheck > 0.45) {
          v.lastProgressX = v.pos.x;
          v.lastProgressZ = v.pos.z;
          v.stuckTimerSec = 0;
        } else {
          v.stuckTimerSec += dt;
        }
      }
    }

    v.rig.updateAnimation(dt, v.pos, v.yaw, moveSpeed, crouched, false, false, false);
  }

  public getMinimapEntities(): MinimapEntity[] {
    const out: MinimapEntity[] = [];
    if (this.vip && !this.vip.isKia && !this.vip.isExtracted) {
      out.push({
        id: this.vip.spec.id,
        x: this.vip.pos.x,
        z: this.vip.pos.z,
        yaw: this.vip.yaw,
        type: 'VIP',
        label: this.vip.spec.callsign,
      });
      out.push({
        id: `${this.vip.spec.id}_ext`,
        x: this.vip.extractionPos.x,
        z: this.vip.extractionPos.z,
        yaw: 0,
        type: 'EXTRACT',
        label: 'EXTRACT LZ',
      });
    }
    if (this.defenseTarget && this.defenseTarget.hp > 0) {
      out.push({
        id: 'def_cache_obj',
        x: this.defenseTarget.pos.x,
        z: this.defenseTarget.pos.z,
        yaw: 0,
        type: 'OBJECTIVE',
        label: 'CACHE',
      });
    }
    return out;
  }
}
