import * as THREE from 'three';
import type {
  AllySoldierAiState,
  AllySoldierRole,
  CivilianAiState,
  MultiplayerMapId,
  ZombieAiState,
  ZombieArchetypeId,
} from '../../../../shared/multiplayerTypes';
import { ZOMBIE_ARCHETYPES, ZOMBIE_CITY_STAGES } from '../../../../shared/zombieOutbreak';
import type { WeaponId } from '../../contracts/game.contracts';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { VehicleManager } from '../vehicle/VehicleManager';
import { OperatorRigVisual } from './OperatorRigVisual';

export interface ReplicatedAllySoldierLike {
  allyId: string;
  callsign: string;
  role: AllySoldierRole;
  aiState: AllySoldierAiState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  vehicleId: string;
  seatIndex: number;
  isFiring: boolean;
}

export interface ReplicatedZombieLike {
  zombieId: string;
  archetype: ZombieArchetypeId;
  aiState: ZombieAiState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speedMps: number;
}

export interface ReplicatedCivilianLike {
  civilianId: string;
  name: string;
  nameMm: string;
  aiState: CivilianAiState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
}

export interface ReplicatedReconZoneLike {
  zoneId: string;
  name: string;
  nameMm?: string;
  x: number;
  y: number;
  z: number;
  radiusMeters: number;
  scanProgress: number;
  scanned: boolean;
  cleared: boolean;
}

const SHARED_ZOMBIE_MATS: Partial<Record<ZombieArchetypeId, THREE.MeshStandardMaterial>> = {};
let sharedEyeGeo: THREE.SphereGeometry | null = null;
let sharedEyeMat: THREE.MeshBasicMaterial | null = null;
let sharedCivMarkerGeo: THREE.OctahedronGeometry | null = null;
let sharedCivMat: THREE.MeshStandardMaterial | null = null;
let sharedCivShelterMat: THREE.MeshBasicMaterial | null = null;
let sharedCivSafeMat: THREE.MeshBasicMaterial | null = null;

function getZombieMaterial(archetype: ZombieArchetypeId): THREE.MeshStandardMaterial {
  const existing = SHARED_ZOMBIE_MATS[archetype];
  if (existing) return existing;

  const palette: Record<ZombieArchetypeId, { color: number; emissive: number; ei: number }> = {
    WALKER: { color: 0x5c6d56, emissive: 0x220808, ei: 0.25 },
    RUNNER: { color: 0x7a4842, emissive: 0x55120c, ei: 0.45 },
    BRUTE: { color: 0x3b3532, emissive: 0x6b1414, ei: 0.6 },
    ALPHA_BOSS: { color: 0x2a1418, emissive: 0xb91c1c, ei: 0.85 },
  };
  const cfg = palette[archetype];
  const mat = new THREE.MeshStandardMaterial({
    color: cfg.color,
    roughness: 0.88,
    metalness: 0.08,
    emissive: cfg.emissive,
    emissiveIntensity: cfg.ei,
  });
  SHARED_ZOMBIE_MATS[archetype] = mat;
  return mat;
}

function getEyeResources(): { geo: THREE.SphereGeometry; mat: THREE.MeshBasicMaterial } {
  if (!sharedEyeGeo) sharedEyeGeo = new THREE.SphereGeometry(0.035, 6, 6);
  if (!sharedEyeMat) sharedEyeMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
  return { geo: sharedEyeGeo, mat: sharedEyeMat };
}

function getCivilianResources(): {
  bodyMat: THREE.MeshStandardMaterial;
  markerGeo: THREE.OctahedronGeometry;
  shelterMat: THREE.MeshBasicMaterial;
  safeMat: THREE.MeshBasicMaterial;
} {
  if (!sharedCivMat) {
    sharedCivMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      roughness: 0.78,
      metalness: 0.05,
    });
  }
  if (!sharedCivMarkerGeo) sharedCivMarkerGeo = new THREE.OctahedronGeometry(0.11, 0);
  if (!sharedCivShelterMat) {
    sharedCivShelterMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.88,
    });
  }
  if (!sharedCivSafeMat) {
    sharedCivSafeMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.88,
    });
  }
  return {
    bodyMat: sharedCivMat,
    markerGeo: sharedCivMarkerGeo,
    shelterMat: sharedCivShelterMat,
    safeMat: sharedCivSafeMat,
  };
}

interface ZombieRigSlot {
  readonly id: string;
  readonly archetype: ZombieArchetypeId;
  readonly root: THREE.Group;
  readonly model: THREE.Group;
  readonly torso: THREE.Object3D | null;
  readonly head: THREE.Object3D | null;
  readonly leftArm: THREE.Object3D | null;
  readonly rightArm: THREE.Object3D | null;
  readonly leftLeg: THREE.Object3D | null;
  readonly rightLeg: THREE.Object3D | null;
  readonly targetPos: THREE.Vector3;
  targetYaw: number;
  aiState: ZombieAiState;
  speedMps: number;
  phase: number;
  deathBlend: number;
}

interface CivilianRigSlot {
  readonly id: string;
  readonly root: THREE.Group;
  readonly model: THREE.Group;
  readonly marker: THREE.Mesh;
  readonly torso: THREE.Object3D | null;
  readonly leftArm: THREE.Object3D | null;
  readonly rightArm: THREE.Object3D | null;
  readonly leftLeg: THREE.Object3D | null;
  readonly rightLeg: THREE.Object3D | null;
  readonly targetPos: THREE.Vector3;
  targetYaw: number;
  aiState: CivilianAiState;
  phase: number;
}

interface AllyRigSlot {
  readonly id: string;
  readonly rig: OperatorRigVisual;
  readonly targetPos: THREE.Vector3;
  targetYaw: number;
  aiState: AllySoldierAiState;
  vehicleId: string;
  seatIndex: number;
  isFiring: boolean;
}

interface ReconVisualSlot {
  readonly zoneId: string;
  readonly group: THREE.Group;
  readonly ringMat: THREE.MeshBasicMaterial;
  readonly beaconMat: THREE.MeshBasicMaterial;
  scanned: boolean;
  cleared: boolean;
}

/**
 * Renders Colyseus-replicated Zombies, Trapped Civilians, Recon Sector Beacons,
 * and the City Extraction Safe Zone in 3D using pooled, low-draw-call rigs.
 */
export class ZombieOutbreakVisuals {
  public readonly root = new THREE.Group();
  private readonly zombieSlots = new Map<string, ZombieRigSlot>();
  private readonly civilianSlots = new Map<string, CivilianRigSlot>();
  private readonly allySlots = new Map<string, AllyRigSlot>();
  private readonly reconSlots = new Map<string, ReconVisualSlot>();
  private readonly tmpSeatPos = new THREE.Vector3();
  private safeZoneGroup: THREE.Group | null = null;
  private activeSafeZoneMapId: MultiplayerMapId | null = null;

  public constructor(private readonly assets: AssetRegistry) {
    this.root.name = 'zombie_outbreak_visuals';
  }

  public syncState(
    mapId: MultiplayerMapId,
    zombies: Map<string, ReplicatedZombieLike> | undefined,
    civilians: Map<string, ReplicatedCivilianLike> | undefined,
    reconZones: Map<string, ReplicatedReconZoneLike> | undefined,
    allySoldiers?: Map<string, ReplicatedAllySoldierLike>
  ): void {
    this.ensureSafeZoneVisual(mapId);

    // 1. Sync Zombies
    const activeZomIds = new Set<string>();
    zombies?.forEach((z) => {
      activeZomIds.add(z.zombieId);
      let slot = this.zombieSlots.get(z.zombieId);
      if (!slot) {
        slot = this.createZombieSlot(z);
        this.zombieSlots.set(z.zombieId, slot);
        this.root.add(slot.root);
      }
      slot.targetPos.set(z.x, z.y, z.z);
      slot.targetYaw = z.yaw;
      slot.aiState = z.aiState;
      slot.speedMps = z.speedMps;
    });
    for (const [id, slot] of this.zombieSlots) {
      if (!activeZomIds.has(id)) {
        this.root.remove(slot.root);
        this.zombieSlots.delete(id);
      }
    }

    // 2. Sync Civilians
    const activeCivIds = new Set<string>();
    civilians?.forEach((c) => {
      activeCivIds.add(c.civilianId);
      let slot = this.civilianSlots.get(c.civilianId);
      if (!slot) {
        slot = this.createCivilianSlot(c);
        this.civilianSlots.set(c.civilianId, slot);
        this.root.add(slot.root);
      }
      slot.targetPos.set(c.x, c.y, c.z);
      slot.targetYaw = c.yaw;
      slot.aiState = c.aiState;
      const civRes = getCivilianResources();
      slot.marker.material = c.aiState === 'SAFE' ? civRes.safeMat : civRes.shelterMat;
      slot.marker.visible = c.aiState !== 'DEAD';
    });
    for (const [id, slot] of this.civilianSlots) {
      if (!activeCivIds.has(id)) {
        this.root.remove(slot.root);
        this.civilianSlots.delete(id);
      }
    }

    // 3. Sync Recon Sector Beacons
    const activeReconIds = new Set<string>();
    reconZones?.forEach((rz) => {
      activeReconIds.add(rz.zoneId);
      let slot = this.reconSlots.get(rz.zoneId);
      if (!slot) {
        slot = this.createReconSlot(rz);
        this.reconSlots.set(rz.zoneId, slot);
        this.root.add(slot.group);
      }
      slot.scanned = rz.scanned;
      slot.cleared = rz.cleared;
      if (rz.cleared) {
        slot.ringMat.color.setHex(0x22c55e);
        slot.beaconMat.color.setHex(0x22c55e);
        slot.beaconMat.opacity = 0.14;
      } else if (rz.scanned) {
        slot.ringMat.color.setHex(0x38bdf8);
        slot.beaconMat.color.setHex(0x38bdf8);
        slot.beaconMat.opacity = 0.24;
      } else {
        slot.ringMat.color.setHex(0xef4444);
        slot.beaconMat.color.setHex(0xf59e0b);
        slot.beaconMat.opacity = 0.34;
      }
    });
    for (const [id, slot] of this.reconSlots) {
      if (!activeReconIds.has(id)) {
        this.disposeReconSlot(slot);
        this.reconSlots.delete(id);
      }
    }

    // 4. Sync Allied Soldier Battalion (Foot + Military Truck Seated Riders)
    const activeAllyIds = new Set<string>();
    allySoldiers?.forEach((a) => {
      activeAllyIds.add(a.allyId);
      let slot = this.allySlots.get(a.allyId);
      if (!slot) {
        const rig = new OperatorRigVisual(this.assets, 'TATMADAW', true, a.role);
        const wId: WeaponId =
          a.role === 'SUPPORT' ? 'm249_saw' : a.role === 'HEAVY' ? 'scar_h_battle' : 'ma1_carbine';
        rig.equipWeaponVisual(wId, this.assets);
        rig.root.position.set(a.x, a.y, a.z);
        this.root.add(rig.root);
        slot = {
          id: a.allyId,
          rig,
          targetPos: new THREE.Vector3(a.x, a.y, a.z),
          targetYaw: a.yaw,
          aiState: a.aiState,
          vehicleId: a.vehicleId ?? '',
          seatIndex: Number.isFinite(a.seatIndex) ? a.seatIndex : -1,
          isFiring: Boolean(a.isFiring),
        };
        this.allySlots.set(a.allyId, slot);
      }
      slot.targetPos.set(a.x, a.y, a.z);
      slot.targetYaw = a.yaw;
      slot.aiState = a.aiState;
      slot.vehicleId = a.vehicleId ?? '';
      slot.seatIndex = Number.isFinite(a.seatIndex) ? a.seatIndex : -1;
      if (a.isFiring && !slot.isFiring) {
        slot.rig.triggerMuzzleFlash();
      }
      slot.isFiring = Boolean(a.isFiring);
    });
    for (const [id, slot] of this.allySlots) {
      if (!activeAllyIds.has(id)) {
        this.root.remove(slot.rig.root);
        this.allySlots.delete(id);
      }
    }
  }

  public updateFrame(
    dt: number,
    vehicleManager?: VehicleManager | null,
    localCameraPos?: THREE.Vector3
  ): void {
    const blend = Math.min(1, dt * 12);

    for (const slot of this.zombieSlots.values()) {
      slot.root.position.lerp(slot.targetPos, blend);
      slot.root.rotation.y = slot.targetYaw;
      const isDead = slot.aiState === 'DEAD';
      slot.deathBlend = THREE.MathUtils.damp(slot.deathBlend, isDead ? 1 : 0, 8.5, dt);

      if (isDead) {
        slot.model.rotation.x = THREE.MathUtils.lerp(0, Math.PI * 0.46, slot.deathBlend);
        slot.model.position.y = THREE.MathUtils.lerp(0, 0.14, slot.deathBlend);
        continue;
      }

      slot.model.rotation.x = 0;
      slot.model.position.y = 0;
      const moveFactor = Math.min(1.6, slot.speedMps / 2.6);
      slot.phase = (slot.phase + dt * (2.6 + slot.speedMps * 1.45)) % (Math.PI * 2);

      // Hunched necrotic zombie posture + outstretched clawing arms
      if (slot.torso) {
        slot.torso.rotation.x = 0.28 + Math.sin(slot.phase * 2) * 0.05;
        slot.torso.rotation.z = Math.cos(slot.phase) * 0.08 * moveFactor;
      }
      if (slot.head) {
        slot.head.rotation.z = Math.sin(slot.phase * 0.5) * 0.14;
      }
      const swing = Math.sin(slot.phase) * 0.62 * Math.min(1, moveFactor + 0.15);
      if (slot.leftLeg) slot.leftLeg.rotation.x = swing;
      if (slot.rightLeg) slot.rightLeg.rotation.x = -swing;
      const attackPump = slot.aiState === 'ATTACK' ? Math.sin(slot.phase * 2.2) * 0.55 : 0;
      if (slot.leftArm) slot.leftArm.rotation.x = -1.25 + attackPump + Math.sin(slot.phase) * 0.14;
      if (slot.rightArm) slot.rightArm.rotation.x = -1.25 - attackPump - Math.sin(slot.phase) * 0.14;
    }

    for (const civ of this.civilianSlots.values()) {
      civ.root.position.lerp(civ.targetPos, blend);
      civ.root.rotation.y = civ.targetYaw;
      civ.phase = (civ.phase + dt * (civ.aiState === 'FOLLOWING' ? 7.0 : 3.2)) % (Math.PI * 2);
      civ.marker.rotation.y += dt * 2.4;
      civ.marker.position.y = 2.08 + Math.sin(civ.phase) * 0.06;

      if (civ.aiState === 'FOLLOWING') {
        const s = Math.sin(civ.phase) * 0.52;
        if (civ.leftLeg) civ.leftLeg.rotation.x = s;
        if (civ.rightLeg) civ.rightLeg.rotation.x = -s;
        if (civ.leftArm) civ.leftArm.rotation.x = -s * 0.35;
        if (civ.rightArm) civ.rightArm.rotation.x = s * 0.35;
        if (civ.torso) civ.torso.rotation.x = 0.04;
      } else if (civ.aiState === 'SHELTERING') {
        // Waving right arm toward player for help while slightly hunched in shelter
        if (civ.leftLeg) civ.leftLeg.rotation.x = 0;
        if (civ.rightLeg) civ.rightLeg.rotation.x = 0;
        if (civ.torso) civ.torso.rotation.x = 0.12;
        if (civ.rightArm) civ.rightArm.rotation.x = -2.1 + Math.sin(civ.phase * 2) * 0.32;
        if (civ.leftArm) civ.leftArm.rotation.x = -0.25;
      } else {
        if (civ.leftLeg) civ.leftLeg.rotation.x = 0;
        if (civ.rightLeg) civ.rightLeg.rotation.x = 0;
        if (civ.rightArm) civ.rightArm.rotation.x = 0;
        if (civ.leftArm) civ.leftArm.rotation.x = 0;
        if (civ.torso) civ.torso.rotation.x = 0;
      }
    }

    // Update Allied Soldiers (either walking/firing on foot or seated inside Military Truck seats)
    for (const ally of this.allySlots.values()) {
      const isDead = ally.aiState === 'DEAD';
      let isSeated = false;
      let renderYaw = ally.targetYaw;
      this.tmpSeatPos.copy(ally.rig.root.position).lerp(ally.targetPos, blend);

      if (!isDead && ally.vehicleId && ally.seatIndex >= 0 && vehicleManager) {
        const veh = vehicleManager.vehicles.find((v) => v.id === ally.vehicleId);
        const seat = veh?.seats[ally.seatIndex];
        if (veh && seat && !veh.destroyed) {
          seat.anchor.getWorldPosition(this.tmpSeatPos);
          this.tmpSeatPos.y -= 0.55;
          renderYaw = veh.physics.yaw + seat.seatYawOffset;
          isSeated = true;
        }
      }

      const movedDist = ally.rig.root.position.distanceTo(this.tmpSeatPos);
      const speedEst = isSeated ? 0 : Math.min(7.5, movedDist / Math.max(0.008, dt));
      const distSq = localCameraPos
        ? this.tmpSeatPos.distanceToSquared(localCameraPos)
        : undefined;

      ally.rig.updateAnimation(
        dt,
        this.tmpSeatPos,
        renderYaw,
        speedEst,
        false,
        isDead,
        ally.aiState === 'COMBAT' || ally.isFiring,
        false,
        distSq,
        isSeated
      );
    }
  }

  public clearAll(): void {
    for (const slot of this.zombieSlots.values()) this.root.remove(slot.root);
    this.zombieSlots.clear();
    for (const slot of this.civilianSlots.values()) this.root.remove(slot.root);
    this.civilianSlots.clear();
    for (const slot of this.allySlots.values()) this.root.remove(slot.rig.root);
    this.allySlots.clear();
    for (const slot of this.reconSlots.values()) this.disposeReconSlot(slot);
    this.reconSlots.clear();
    if (this.safeZoneGroup) {
      this.root.remove(this.safeZoneGroup);
      this.safeZoneGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (o.material instanceof THREE.Material) o.material.dispose();
        }
      });
      this.safeZoneGroup = null;
      this.activeSafeZoneMapId = null;
    }
  }

  private ensureSafeZoneVisual(mapId: MultiplayerMapId): void {
    if (this.activeSafeZoneMapId === mapId && this.safeZoneGroup) return;
    if (this.safeZoneGroup) {
      this.root.remove(this.safeZoneGroup);
      this.safeZoneGroup = null;
    }
    const stage = ZOMBIE_CITY_STAGES[mapId] ?? ZOMBIE_CITY_STAGES.city_district;
    const g = new THREE.Group();
    const y = this.reconSlots.values().next().value?.group.position.y ?? 1.2;
    g.position.set(stage.safeZonePos[0], y, stage.safeZonePos[1]);

    const ringGeo = new THREE.RingGeometry(13.4, 14.0, 48);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    const beaconGeo = new THREE.CylinderGeometry(0.18, 0.18, 11, 10, 1, true);
    beaconGeo.translate(0, 5.5, 0);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    g.add(new THREE.Mesh(ringGeo, ringMat), new THREE.Mesh(beaconGeo, beaconMat));
    this.root.add(g);
    this.safeZoneGroup = g;
    this.activeSafeZoneMapId = mapId;
  }

  private createZombieSlot(z: ReplicatedZombieLike): ZombieRigSlot {
    const root = new THREE.Group();
    root.position.set(z.x, z.y, z.z);
    root.rotation.y = z.yaw;

    const role = z.archetype === 'BRUTE' || z.archetype === 'ALPHA_BOSS' ? 'HEAVY' : 'RIFLEMAN';
    const model = this.assets.cloneSoldierRoleModel('EAO', role);
    const cfg = ZOMBIE_ARCHETYPES[z.archetype];
    model.scale.setScalar(1.07 * cfg.scale);

    const zMat = getZombieMaterial(z.archetype);
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.material = zMat;
      }
    });

    const head = model.getObjectByName('Head') ?? null;
    if (head) {
      const { geo, mat } = getEyeResources();
      const leftEye = new THREE.Mesh(geo, mat);
      const rightEye = new THREE.Mesh(geo, mat);
      leftEye.position.set(-0.06, 0.08, -0.13);
      rightEye.position.set(0.06, 0.08, -0.13);
      head.add(leftEye, rightEye);
    }

    root.add(model);
    return {
      id: z.zombieId,
      archetype: z.archetype,
      root,
      model,
      torso: model.getObjectByName('Torso') ?? null,
      head,
      leftArm: model.getObjectByName('LeftArm') ?? null,
      rightArm: model.getObjectByName('RightArm') ?? null,
      leftLeg: model.getObjectByName('LeftLeg') ?? null,
      rightLeg: model.getObjectByName('RightLeg') ?? null,
      targetPos: new THREE.Vector3(z.x, z.y, z.z),
      targetYaw: z.yaw,
      aiState: z.aiState,
      speedMps: z.speedMps,
      phase: Math.random() * Math.PI * 2,
      deathBlend: 0,
    };
  }

  private createCivilianSlot(c: ReplicatedCivilianLike): CivilianRigSlot {
    const root = new THREE.Group();
    root.position.set(c.x, c.y, c.z);
    root.rotation.y = c.yaw;

    const model = this.assets.cloneSoldierRoleModel('TATMADAW', 'RIFLEMAN');
    model.scale.setScalar(1.04);
    const civRes = getCivilianResources();
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.material = civRes.bodyMat;
      }
    });

    const marker = new THREE.Mesh(civRes.markerGeo, civRes.shelterMat);
    marker.position.set(0, 2.08, 0);
    root.add(model, marker);

    return {
      id: c.civilianId,
      root,
      model,
      marker,
      torso: model.getObjectByName('Torso') ?? null,
      leftArm: model.getObjectByName('LeftArm') ?? null,
      rightArm: model.getObjectByName('RightArm') ?? null,
      leftLeg: model.getObjectByName('LeftLeg') ?? null,
      rightLeg: model.getObjectByName('RightLeg') ?? null,
      targetPos: new THREE.Vector3(c.x, c.y, c.z),
      targetYaw: c.yaw,
      aiState: c.aiState,
      phase: Math.random() * Math.PI * 2,
    };
  }

  private createReconSlot(rz: ReplicatedReconZoneLike): ReconVisualSlot {
    const group = new THREE.Group();
    group.position.set(rz.x, rz.y + 0.12, rz.z);

    const ringGeo = new THREE.RingGeometry(
      Math.max(1, rz.radiusMeters - 0.38),
      rz.radiusMeters,
      48
    );
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    const beaconGeo = new THREE.CylinderGeometry(0.18, 0.18, 16, 10, 1, true);
    beaconGeo.translate(0, 8, 0);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(ringGeo, ringMat), new THREE.Mesh(beaconGeo, beaconMat));
    return {
      zoneId: rz.zoneId,
      group,
      ringMat,
      beaconMat,
      scanned: rz.scanned,
      cleared: rz.cleared,
    };
  }

  private disposeReconSlot(slot: ReconVisualSlot): void {
    this.root.remove(slot.group);
    slot.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
      }
    });
    slot.ringMat.dispose();
    slot.beaconMat.dispose();
  }
}
