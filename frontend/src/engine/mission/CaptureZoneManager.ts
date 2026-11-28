import * as THREE from 'three';
import { sampleWalkableSurfaceHeight } from '../map/TerrainHeightfield';
import type { MissionCaptureZoneSpec } from './MissionDefinition';
import type { MissionEventSystem } from './MissionEventSystem';

export interface CaptureZoneState {
  readonly id: string;
  readonly name: string;
  readonly nameMm: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly captureDurationSec: number;
  readonly requiredEnemiesDefeatedInSector?: {
    readonly sectorTag: string;
    readonly count: number;
  };
  progress: number; // 0.0 .. 1.0
  owner: 'ENEMY' | 'NEUTRAL' | 'ALLY';
  isContested: boolean;
  isEligible: boolean;
  enemyCount: number;
  allyCount: number;
  completed: boolean;
}

/**
 * Functional Capture-Zone Objective Manager:
 * - Tracks zone boundaries, allied/enemy presence, eligibility, contestation, and ownership.
 * - Strictly PAUSES capture progress whenever enemies contest the zone (`enemyCount > 0`).
 * - Renders live 3D glowing perimeter rings & beacon poles in the rainforest scene.
 */
export class CaptureZoneManager {
  public readonly zones: CaptureZoneState[] = [];
  private readonly visuals = new Map<
    string,
    { group: THREE.Group; ringMat: THREE.MeshBasicMaterial; beaconMat: THREE.MeshBasicMaterial }
  >();

  public constructor(
    private readonly sceneRoot: THREE.Group,
    private readonly events: MissionEventSystem
  ) {}

  public initializeZones(specs: readonly MissionCaptureZoneSpec[]): void {
    this.clearZones();

    for (const spec of specs) {
      const y = sampleWalkableSurfaceHeight(spec.x, spec.z);
      const state: CaptureZoneState = {
        id: spec.id,
        name: spec.name,
        nameMm: spec.nameMm,
        x: spec.x,
        y,
        z: spec.z,
        radius: spec.radius,
        captureDurationSec: spec.captureDurationSec,
        requiredEnemiesDefeatedInSector: spec.requiredEnemiesDefeatedInSector,
        progress: 0,
        owner: spec.initialOwner,
        isContested: false,
        isEligible: !spec.requiredEnemiesDefeatedInSector,
        enemyCount: 0,
        allyCount: 0,
        completed: false,
      };
      this.zones.push(state);

      // Build 3D Tactical Perimeter Ring + Center Signal Beacon
      const group = new THREE.Group();
      group.position.set(spec.x, y + 0.09, spec.z);

      const ringGeo = new THREE.RingGeometry(spec.radius - 0.32, spec.radius, 48);
      ringGeo.rotateX(-Math.PI * 0.5);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);

      const beaconGeo = new THREE.CylinderGeometry(0.14, 0.14, 7.5, 12, 1, true);
      beaconGeo.translate(0, 3.75, 0);
      const beaconMat = new THREE.MeshBasicMaterial({
        color: 0xe69d24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);

      group.add(ringMesh, beaconMesh);
      this.sceneRoot.add(group);
      this.visuals.set(spec.id, { group, ringMat, beaconMat });
    }
  }

  public clearZones(): void {
    for (const v of this.visuals.values()) {
      this.sceneRoot.remove(v.group);
    }
    this.visuals.clear();
    this.zones.length = 0;
  }

  public step(
    dt: number,
    elapsedSec: number,
    alliedPositions: ReadonlyArray<readonly [number, number, number]>,
    enemyPositions: ReadonlyArray<readonly [number, number, number]>,
    sectorDefeatedCounts: ReadonlyMap<string, number>
  ): void {
    for (const z of this.zones) {
      if (z.requiredEnemiesDefeatedInSector) {
        const defeated =
          sectorDefeatedCounts.get(z.requiredEnemiesDefeatedInSector.sectorTag) ?? 0;
        z.isEligible = defeated >= z.requiredEnemiesDefeatedInSector.count;
      } else {
        z.isEligible = true;
      }

      let alliesInside = 0;
      for (const [ax, , az] of alliedPositions) {
        if (Math.hypot(ax - z.x, az - z.z) <= z.radius) {
          alliesInside++;
        }
      }

      let enemiesInside = 0;
      for (const [ex, , ez] of enemyPositions) {
        if (Math.hypot(ex - z.x, ez - z.z) <= z.radius) {
          enemiesInside++;
        }
      }

      const wasContested = z.isContested;
      z.allyCount = alliesInside;
      z.enemyCount = enemiesInside;
      z.isContested = !z.completed && alliesInside > 0 && enemiesInside > 0;

      if (!wasContested && z.isContested) {
        this.events.emit('MISSION_NOTIFICATION', {
          title: `${z.name} CONTESTED`,
          subtitle: 'CAPTURE PAUSED — CLEAR HOSTILES INSIDE PERIMETER',
          tone: 'warning',
        });
      }

      if (!z.completed) {
        if (z.isContested) {
          // Rule: Contested objective strictly pauses capture progress!
        } else if (z.isEligible && alliesInside > 0 && enemiesInside === 0) {
          const squadBoost = 1 + Math.min(0.45, (alliesInside - 1) * 0.18);
          const prevProg = z.progress;
          z.progress = Math.min(1, z.progress + (dt / z.captureDurationSec) * squadBoost);

          if (prevProg === 0 && z.progress > 0) {
            this.events.emit('MISSION_NOTIFICATION', {
              title: `CAPTURING ${z.name}`,
              subtitle: 'HOLD POSITION UNTIL SECTOR OWNERSHIP TRANSFERS',
              tone: 'info',
            });
          }

          if (z.progress >= 1) {
            z.progress = 1;
            z.owner = 'ALLY';
            z.completed = true;
            this.events.emit('CAPTURE_ZONE_COMPLETED', {
              zoneId: z.id,
              name: z.name,
            });
            this.events.emit('MISSION_NOTIFICATION', {
              title: `SECTOR SECURED // ${z.name}`,
              subtitle: 'OWNERSHIP TRANSFERRED TO ALLIED FORCES',
              tone: 'success',
            });
          }
        } else if (alliesInside === 0 && enemiesInside > 0 && z.progress > 0) {
          // Slow enemy recapture decay if player abandons an uncaptured zone with enemies inside
          z.progress = Math.max(0, z.progress - (dt / (z.captureDurationSec * 2.5)));
        }

        this.events.emit('CAPTURE_ZONE_UPDATED', {
          zoneId: z.id,
          name: z.name,
          progress: z.progress,
          isContested: z.isContested,
          owner: z.owner,
          enemyCount: z.enemyCount,
          allyCount: z.allyCount,
          completed: z.completed,
        });
      }

      // Sync 3D Ring & Beacon Visuals
      const vis = this.visuals.get(z.id);
      if (vis) {
        const pulse = 0.62 + Math.sin(elapsedSec * 5.0) * 0.18;
        if (z.completed) {
          vis.ringMat.color.setHex(0x22c55e);
          vis.beaconMat.color.setHex(0x22c55e);
          vis.ringMat.opacity = 0.78;
          vis.beaconMat.opacity = 0.14;
        } else if (z.isContested) {
          vis.ringMat.color.setHex(0xf59e0b);
          vis.beaconMat.color.setHex(0xf59e0b);
          vis.ringMat.opacity = pulse;
          vis.beaconMat.opacity = 0.34;
        } else if (z.allyCount > 0 && z.isEligible) {
          vis.ringMat.color.setHex(0x38bdf8);
          vis.beaconMat.color.setHex(0x38bdf8);
          vis.ringMat.opacity = pulse;
          vis.beaconMat.opacity = 0.3;
        } else {
          vis.ringMat.color.setHex(0xef4444);
          vis.beaconMat.color.setHex(0xe69d24);
          vis.ringMat.opacity = 0.65;
          vis.beaconMat.opacity = 0.24;
        }
      }
    }
  }
}
