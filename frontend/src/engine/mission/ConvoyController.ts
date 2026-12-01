import * as THREE from 'three';
import type { MinimapEntity } from '../../contracts/game.contracts';
import { sampleWalkableSurfaceHeight } from '../map/TerrainHeightfield';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { VehicleCoverMaterialKind } from '../vehicle/VehicleConfig';
import { type CoverVehicleTarget, raycastVehiclesObb } from '../vehicle/VehicleCoverSystem';
import { computeYawFromDirection } from '../vehicle/VehiclePhysics';
import type { MissionConvoyVehicleSpec } from './MissionDefinition';
import type { MissionEventSystem } from './MissionEventSystem';

export interface ActiveConvoyVehicle {
  readonly spec: MissionConvoyVehicleSpec;
  readonly group: THREE.Group;
  readonly pos: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  started: boolean;
  waypointIdx: number;
  wreckFireGroup: THREE.Group | null;
  flameMesh: THREE.Mesh | null;
  smokeMesh: THREE.Mesh | null;
}

export interface ConvoyRaycastHit {
  readonly vehicle: ActiveConvoyVehicle;
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly normal?: THREE.Vector3;
  readonly material?: VehicleCoverMaterialKind;
}

/**
 * Controls Moving & Stationary Mission Convoy Vehicles (Military Trucks & APCs)
 * for Valley Ambush and Hilltop Raid operations.
 */
export class ConvoyController {
  public readonly vehicles: ActiveConvoyVehicle[] = [];
  private wreckTimeSec = 0;
  private sampleWalkableY: (x: number, z: number) => number = sampleWalkableSurfaceHeight;

  public constructor(
    private readonly assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly events: MissionEventSystem
  ) {}

  public setTerrainSampler(
    sampleWalkableY: (x: number, z: number) => number = sampleWalkableSurfaceHeight
  ): void {
    this.sampleWalkableY = sampleWalkableY;
  }

  public clearAll(): void {
    for (const v of this.vehicles) {
      this.sceneRoot.remove(v.group);
      if (v.wreckFireGroup) {
        this.sceneRoot.remove(v.wreckFireGroup);
      }
    }
    this.vehicles.length = 0;
  }

  public spawnConvoy(specs: readonly MissionConvoyVehicleSpec[]): void {
    this.clearAll();

    for (const spec of specs) {
      const startPt = spec.waypoints[0] ?? [0, 0];
      const nextPt = spec.waypoints[1] ?? startPt;
      const y = this.sampleWalkableY(startPt[0], startPt[1]);
      const pos = new THREE.Vector3(startPt[0], y, startPt[1]);
      // APC & Military Truck GLB models face local -Z: align -Z with direction (dx, dz)
      const yaw = computeYawFromDirection(nextPt[0] - startPt[0], nextPt[1] - startPt[1]);

      const modelPath =
        spec.kind === 'COMMAND_SUV'
          ? '/assets/models/ford_raptor.glb'
          : spec.kind === 'APC'
            ? '/assets/models/apc_vehicle.glb'
            : '/assets/models/military_truck.glb';
      const group = this.assets.cloneModel(modelPath);
      group.position.copy(pos);
      group.rotation.y = yaw;
      this.sceneRoot.add(group);

      this.vehicles.push({
        spec,
        group,
        pos,
        yaw,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        destroyed: false,
        started: spec.startDelaySec <= 0,
        waypointIdx: spec.waypoints.length > 1 ? 1 : 0,
        wreckFireGroup: null,
        flameMesh: null,
        smokeMesh: null,
      });
    }
  }

  public update(dt: number, elapsedSec: number): void {
    this.wreckTimeSec += dt;

    for (const v of this.vehicles) {
      if (v.destroyed) {
        if (v.flameMesh) {
          const pulse = 0.85 + Math.sin(this.wreckTimeSec * 14 + v.pos.x) * 0.2;
          v.flameMesh.scale.setScalar(pulse);
        }
        if (v.smokeMesh) {
          v.smokeMesh.rotation.y += dt * 0.4;
          v.smokeMesh.position.y = 2.4 + Math.sin(this.wreckTimeSec * 2.2) * 0.25;
        }
        continue;
      }

      if (!v.started) {
        if (elapsedSec >= v.spec.startDelaySec) {
          v.started = true;
          this.events.emit('MISSION_NOTIFICATION', {
            title:
              v.spec.kind === 'COMMAND_SUV'
                ? `VIP MOTORCADE APPROACHING (${v.spec.callsign})`
                : `ENEMY CONVOY SPOTTED (${v.spec.callsign})`,
            subtitle:
              v.spec.kind === 'COMMAND_SUV'
                ? 'HIGH-VALUE COMMANDER VEHICLE IN CONVOY — INTERCEPT & ELIMINATE!'
                : 'HOSTILE VEHICLE ENTERING AMBUSH CORRIDOR',
            tone: 'warning',
          });
        } else {
          continue;
        }
      }

      if (v.spec.speedMps <= 0 || v.waypointIdx >= v.spec.waypoints.length) {
        continue;
      }

      const [tx, tz] = v.spec.waypoints[v.waypointIdx];
      const dx = tx - v.pos.x;
      const dz = tz - v.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= 1.1) {
        if (v.waypointIdx < v.spec.waypoints.length - 1) {
          v.waypointIdx += 1;
        }
        continue;
      }

      const stepDist = Math.min(dist, v.spec.speedMps * dt);
      v.pos.x += (dx / dist) * stepDist;
      v.pos.z += (dz / dist) * stepDist;
      v.pos.y = this.sampleWalkableY(v.pos.x, v.pos.z);

      const targetYaw = computeYawFromDirection(dx, dz);
      const diff = Math.atan2(Math.sin(targetYaw - v.yaw), Math.cos(targetYaw - v.yaw));
      v.yaw += diff * Math.min(1, dt * 4.5);

      // Sample front (-Z) vs rear (+Z) ground elevation for natural hill-climb pitch
      const fwdX = -Math.sin(v.yaw);
      const fwdZ = -Math.cos(v.yaw);
      const frontY = this.sampleWalkableY(v.pos.x + fwdX * 2.1, v.pos.z + fwdZ * 2.1);
      const rearY = this.sampleWalkableY(v.pos.x - fwdX * 2.1, v.pos.z - fwdZ * 2.1);
      const slopePitch = Math.atan2(frontY - rearY, 4.2);

      v.group.position.copy(v.pos);
      v.group.rotation.order = 'YXZ';
      v.group.rotation.y = v.yaw;
      v.group.rotation.x = slopePitch;
    }
  }

  public getCoverTargets(): CoverVehicleTarget[] {
    return this.vehicles.map((v) => ({
      id: v.spec.id,
      typeId:
        v.spec.kind === 'COMMAND_SUV'
          ? 'ford_raptor'
          : v.spec.kind === 'APC'
            ? 'apc_vehicle'
            : 'military_truck',
      pos: v.pos,
      yaw: v.yaw,
      pitchRad: v.group.rotation.x,
      rollRad: v.group.rotation.z,
      destroyed: v.destroyed,
      glassIntact: !v.destroyed,
      hasCanopy: v.spec.kind === 'TRUCK',
    }));
  }

  public raycastVehicles(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number
  ): ConvoyRaycastHit | null {
    const aliveTargets = this.getCoverTargets().filter((t) => !t.destroyed);
    const obbHit = raycastVehiclesObb(origin, dir, maxDist, aliveTargets);
    if (!obbHit) return null;
    const veh = this.vehicles.find((v) => v.spec.id === obbHit.vehicleId);
    if (!veh) return null;
    return {
      vehicle: veh,
      distance: obbHit.distance,
      point: obbHit.point,
      normal: obbHit.normal,
      material: obbHit.material,
    };
  }

  public applyDamage(
    vehicle: ActiveConvoyVehicle,
    damage: number
  ): { readonly justDestroyed: boolean; readonly worldPos: THREE.Vector3 } {
    if (vehicle.destroyed || vehicle.hp <= 0) {
      return { justDestroyed: false, worldPos: vehicle.pos.clone() };
    }

    vehicle.hp = Math.max(0, vehicle.hp - damage);
    if (vehicle.hp > 0) {
      return { justDestroyed: false, worldPos: vehicle.pos.clone() };
    }

    vehicle.destroyed = true;
    const charredMat = new THREE.MeshStandardMaterial({
      color: 0x1b1918,
      roughness: 0.94,
      metalness: 0.28,
      emissive: 0x2b0b02,
      emissiveIntensity: 0.65,
    });
    vehicle.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.material = charredMat;
      }
    });
    vehicle.group.position.y = vehicle.pos.y - 0.16;
    vehicle.group.rotation.x = -0.06;
    vehicle.group.rotation.z = 0.16;

    const fireGroup = new THREE.Group();
    fireGroup.position.set(vehicle.pos.x, vehicle.pos.y + 1.35, vehicle.pos.z);

    const flameMesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.74, 1),
      new THREE.MeshBasicMaterial({
        color: 0xff6818,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    const smokeMesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.15, 1),
      new THREE.MeshBasicMaterial({
        color: 0x262626,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    smokeMesh.position.y = 2.4;

    fireGroup.add(flameMesh, smokeMesh);
    this.sceneRoot.add(fireGroup);
    vehicle.wreckFireGroup = fireGroup;
    vehicle.flameMesh = flameMesh;
    vehicle.smokeMesh = smokeMesh;

    const modelPath =
      vehicle.spec.kind === 'COMMAND_SUV'
        ? '/assets/models/ford_raptor.glb'
        : vehicle.spec.kind === 'APC'
          ? '/assets/models/apc_vehicle.glb'
          : '/assets/models/military_truck.glb';
    this.events.emit('PROP_DESTROYED', {
      propId: vehicle.spec.id,
      modelPath,
      position: [vehicle.pos.x, vehicle.pos.y, vehicle.pos.z],
    });

    return { justDestroyed: true, worldPos: vehicle.pos.clone() };
  }

  public getNearestAliveVehicle(): ActiveConvoyVehicle | null {
    for (const v of this.vehicles) {
      if (!v.destroyed) return v;
    }
    return null;
  }

  public getMinimapEntities(): MinimapEntity[] {
    const res: MinimapEntity[] = [];
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      res.push({
        id: v.spec.id,
        x: v.pos.x,
        z: v.pos.z,
        yaw: v.yaw,
        type: 'VEHICLE',
        label: v.spec.callsign,
      });
    }
    return res;
  }
}
