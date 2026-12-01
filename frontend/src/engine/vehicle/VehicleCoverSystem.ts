import * as THREE from 'three';
import type { VehicleTypeId } from '../../contracts/game.contracts';
import {
  DEFAULT_VEHICLE_COVER_MULTIPLIERS,
  getVehicleDescriptor,
  type VehicleCoverDamageMultipliers,
  type VehicleCoverMaterialKind,
  type VehicleCoverStatus,
  type VehicleCoverZoneSpec,
} from './VehicleConfig';

export interface CoverVehicleTarget {
  readonly id: string;
  readonly typeId: VehicleTypeId;
  readonly pos: THREE.Vector3;
  readonly yaw: number;
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly destroyed: boolean;
  readonly glassIntact: boolean;
  readonly hasCanopy?: boolean;
}

export interface VehicleObbRayHit {
  readonly vehicleId: string;
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly zone: VehicleCoverZoneSpec;
  readonly material: VehicleCoverMaterialKind;
  readonly damageMultiplier: number;
}

export interface VehicleCoverEvaluation {
  readonly status: VehicleCoverStatus;
  readonly vehicleId: string | null;
  readonly material: VehicleCoverMaterialKind | null;
  readonly damageMultiplier: number;
  readonly blockingHit: VehicleObbRayHit | null;
}

const tmpOrigin = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpLocalOrigin = new THREE.Vector3();
const tmpLocalDir = new THREE.Vector3();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const tmpQuat = new THREE.Quaternion();
const tmpInvQuat = new THREE.Quaternion();
const tmpLocalNormal = new THREE.Vector3();
const tmpToTarget = new THREE.Vector3();
const tmpChestPos = new THREE.Vector3();
const tmpHeadPos = new THREE.Vector3();

function intersectLocalAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  maxDist: number,
  outNormal: THREE.Vector3
): number | null {
  const rx = ox - cx;
  const ry = oy - cy;
  const rz = oz - cz;

  let tMin = 0;
  let tMax = maxDist;
  let hitAxis = -1;
  let hitSign = 0;

  // X slab
  if (Math.abs(dx) < 1e-7) {
    if (rx < -hx || rx > hx) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (-hx - rx) * invD;
    let t2 = (hx - rx) * invD;
    let s1 = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s1 = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 0;
      hitSign = s1;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dy) < 1e-7) {
    if (ry < -hy || ry > hy) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (-hy - ry) * invD;
    let t2 = (hy - ry) * invD;
    let s1 = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s1 = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 1;
      hitSign = s1;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dz) < 1e-7) {
    if (rz < -hz || rz > hz) return null;
  } else {
    const invD = 1 / dz;
    let t1 = (-hz - rz) * invD;
    let t2 = (hz - rz) * invD;
    let s1 = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s1 = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 2;
      hitSign = s1;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (hitAxis === -1 || tMin < 0 || tMin > maxDist) {
    return null;
  }

  outNormal.set(
    hitAxis === 0 ? hitSign : 0,
    hitAxis === 1 ? hitSign : 0,
    hitAxis === 2 ? hitSign : 0
  );
  return tMin;
}

/**
 * Oriented Bounding Box (OBB) Raycast against all material zones on active vehicles
 * (cab armor, cargo bed, canvas canopy, windshield glass, and tires).
 */
export function raycastVehiclesObb(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  maxDistance: number,
  vehicles: ReadonlyArray<CoverVehicleTarget>,
  multipliers: VehicleCoverDamageMultipliers = DEFAULT_VEHICLE_COVER_MULTIPLIERS,
  ignoreVehicleId?: string | null,
  requireLosBlockerOnly = false
): VehicleObbRayHit | null {
  let closest: VehicleObbRayHit | null = null;
  let bestDist = maxDistance;

  tmpDir.copy(direction).normalize();
  tmpOrigin.copy(origin);

  for (const v of vehicles) {
    if (ignoreVehicleId && v.id === ignoreVehicleId) continue;

    // Fast bounding-sphere broadphase reject (vehicles <= 7m long -> radius <= 4.6m)
    const cx = v.pos.x;
    const cy = v.pos.y + 1.4;
    const cz = v.pos.z;
    const ocX = tmpOrigin.x - cx;
    const ocY = tmpOrigin.y - cy;
    const ocZ = tmpOrigin.z - cz;
    const b = ocX * tmpDir.x + ocY * tmpDir.y + ocZ * tmpDir.z;
    const radius = 4.8;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
    const disc = b * b - c;
    if (disc < 0) continue;
    const sphereNear = Math.max(0, -b - Math.sqrt(disc));
    if (sphereNear > bestDist) continue;

    tmpEuler.set(v.pitchRad, v.yaw, v.rollRad, 'YXZ');
    tmpQuat.setFromEuler(tmpEuler);
    tmpInvQuat.copy(tmpQuat).invert();

    tmpLocalOrigin.copy(tmpOrigin).sub(v.pos).applyQuaternion(tmpInvQuat);
    tmpLocalDir.copy(tmpDir).applyQuaternion(tmpInvQuat).normalize();

    const desc = getVehicleDescriptor(v.typeId);
    for (const zone of desc.coverZones) {
      if (zone.material === 'CANVAS' && v.hasCanopy === false) continue;
      if (requireLosBlockerOnly && !zone.blocksLineOfSight) continue;

      const t = intersectLocalAabb(
        tmpLocalOrigin.x,
        tmpLocalOrigin.y,
        tmpLocalOrigin.z,
        tmpLocalDir.x,
        tmpLocalDir.y,
        tmpLocalDir.z,
        zone.center[0],
        zone.center[1],
        zone.center[2],
        zone.halfExtents[0],
        zone.halfExtents[1],
        zone.halfExtents[2],
        bestDist,
        tmpLocalNormal
      );
      if (t === null || t >= bestDist) continue;

      bestDist = t;
      const effMult =
        zone.material === 'GLASS'
          ? v.glassIntact
            ? multipliers.GLASS_INTACT
            : multipliers.GLASS_SHATTERED
          : zone.material === 'CANVAS'
            ? multipliers.CANVAS
            : zone.material === 'TIRE'
              ? multipliers.TIRE
              : zone.material === 'CARGO_BED'
                ? multipliers.CARGO_BED
                : zone.damageMultiplier;

      closest = {
        vehicleId: v.id,
        distance: t,
        point: tmpOrigin.clone().addScaledVector(tmpDir, t),
        normal: tmpLocalNormal.clone().applyQuaternion(tmpQuat).normalize(),
        zone,
        material: zone.material,
        damageMultiplier: effMult,
      };
    }
  }

  return closest;
}

/**
 * Evaluates tactical cover status (SOLID, PARTIAL, GLASS, NONE) along actual attacker-to-defender
 * line-of-sight rays against active vehicles using chest and head probe points.
 */
export function evaluateVehicleCoverForTarget(
  attackerOrigin: THREE.Vector3,
  targetFeetPos: THREE.Vector3,
  targetCrouched: boolean,
  vehicles: ReadonlyArray<CoverVehicleTarget>,
  multipliers: VehicleCoverDamageMultipliers = DEFAULT_VEHICLE_COVER_MULTIPLIERS,
  ignoreVehicleId?: string | null
): VehicleCoverEvaluation {
  if (vehicles.length === 0) {
    return {
      status: 'NONE',
      vehicleId: null,
      material: null,
      damageMultiplier: multipliers.EXPOSED,
      blockingHit: null,
    };
  }

  tmpChestPos.set(
    targetFeetPos.x,
    targetFeetPos.y + (targetCrouched ? 0.68 : 1.08),
    targetFeetPos.z
  );
  tmpHeadPos.set(
    targetFeetPos.x,
    targetFeetPos.y + (targetCrouched ? 1.12 : 1.62),
    targetFeetPos.z
  );

  // Trace ray to chest
  tmpToTarget.copy(tmpChestPos).sub(attackerOrigin);
  const chestDist = tmpToTarget.length();
  const chestHit =
    chestDist > 0.25
      ? raycastVehiclesObb(
          attackerOrigin,
          tmpToTarget.divideScalar(chestDist),
          chestDist - 0.12,
          vehicles,
          multipliers,
          ignoreVehicleId
        )
      : null;

  // Trace ray to head
  tmpToTarget.copy(tmpHeadPos).sub(attackerOrigin);
  const headDist = tmpToTarget.length();
  const headHit =
    headDist > 0.25
      ? raycastVehiclesObb(
          attackerOrigin,
          tmpToTarget.divideScalar(headDist),
          headDist - 0.12,
          vehicles,
          multipliers,
          ignoreVehicleId
        )
      : null;

  if (!chestHit && !headHit) {
    return {
      status: 'NONE',
      vehicleId: null,
      material: null,
      damageMultiplier: multipliers.EXPOSED,
      blockingHit: null,
    };
  }

  // Case 1: Both chest and head blocked by a glass pane (or one glass + none) -> Glass cover
  if (
    (chestHit?.material === 'GLASS' && (!headHit || headHit.material === 'GLASS')) ||
    (headHit?.material === 'GLASS' && !chestHit)
  ) {
    const gHit = headHit ?? chestHit!;
    return {
      status: 'GLASS',
      vehicleId: gHit.vehicleId,
      material: 'GLASS',
      damageMultiplier: gHit.damageMultiplier,
      blockingHit: gHit,
    };
  }

  // Case 2: Both chest and head blocked by solid vehicle geometry -> Full Solid Cover
  if (chestHit && headHit) {
    // If canopy canvas covers upper head over solid cargo bed, treat as partial-to-solid bed protection
    const worstIsCanvas = headHit.material === 'CANVAS' && chestHit.material !== 'CANVAS';
    if (worstIsCanvas) {
      return {
        status: 'PARTIAL',
        vehicleId: chestHit.vehicleId,
        material: chestHit.material,
        damageMultiplier: multipliers.PARTIAL_COVER,
        blockingHit: chestHit,
      };
    }
    const primary = headHit.damageMultiplier >= chestHit.damageMultiplier ? headHit : chestHit;
    return {
      status: 'SOLID',
      vehicleId: primary.vehicleId,
      material: primary.material,
      damageMultiplier: primary.damageMultiplier,
      blockingHit: primary,
    };
  }

  // Case 3: Only chest/lower body blocked while head/upper torso is exposed -> Partial Cover
  const partialHit = chestHit ?? headHit!;
  return {
    status: 'PARTIAL',
    vehicleId: partialHit.vehicleId,
    material: partialHit.material,
    damageMultiplier:
      partialHit.material === 'CANVAS' ? multipliers.CANVAS : multipliers.PARTIAL_COVER,
    blockingHit: partialHit,
  };
}
