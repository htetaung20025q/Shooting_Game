import type {
  CustomBattleStyle,
  OpenWorldMissionId,
  RegionId,
} from '../../contracts/game.contracts';
import { computeBearingDeg } from '../mission/MissionNavigationGuide';
import { WORLD_REGIONS, type WorldRegionDefinition } from './RegionManager';
import {
  OPEN_WORLD_HALF,
  OPEN_WORLD_MISSIONS,
  OPEN_WORLD_RIVER_POLYLINE,
  OPEN_WORLD_ROADS,
  OPEN_WORLD_SIZE,
  type OpenWorldMissionSpec,
  type OpenWorldRoadSegment,
  type WorldManager,
} from './WorldManager';

export type WorldMissionUiStatus = 'LOCKED' | 'READY' | 'ACTIVE' | 'COMPLETED';

export interface WorldMapMissionPin {
  readonly spec: OpenWorldMissionSpec;
  readonly normX: number;
  readonly normY: number;
  readonly status: WorldMissionUiStatus;
  readonly distanceFromPlayerMeters: number;
  readonly bearingFromPlayerDeg: number;
}

export interface WorldMapRegionPin {
  readonly spec: WorldRegionDefinition;
  readonly normX: number;
  readonly normY: number;
  readonly normRadius: number;
  readonly unlocked: boolean;
  readonly activeMissionCount: number;
  readonly completedMissionCount: number;
}

export interface WorldMapSnapshot {
  readonly worldSizeMeters: number;
  readonly regions: readonly WorldMapRegionPin[];
  readonly missions: readonly WorldMapMissionPin[];
  readonly roads: ReadonlyArray<{
    readonly spec: OpenWorldRoadSegment;
    readonly normPoints: ReadonlyArray<readonly [number, number]>;
  }>;
  readonly riverNormPoints: ReadonlyArray<readonly [number, number]>;
  readonly playerMarker: {
    readonly x: number;
    readonly z: number;
    readonly yaw: number;
    readonly normX: number;
    readonly normY: number;
  };
  readonly vehicleMarker: {
    readonly x: number;
    readonly z: number;
    readonly yaw: number;
    readonly normX: number;
    readonly normY: number;
  };
  readonly destinationMarker: {
    readonly missionId: OpenWorldMissionId;
    readonly x: number;
    readonly z: number;
    readonly normX: number;
    readonly normY: number;
    readonly distanceMeters: number;
    readonly bearingDeg: number;
    readonly routeNormPoints: ReadonlyArray<readonly [number, number]>;
  };
  readonly selectedRegion: WorldRegionDefinition;
  readonly selectedMission: OpenWorldMissionSpec;
  readonly selectedMissionStatus: WorldMissionUiStatus;
  readonly plannerMode: 'PRESET' | 'CUSTOM';
  readonly customScenario: {
    readonly stagingRegion: WorldRegionDefinition;
    readonly stagingNorm: readonly [number, number];
    readonly enemyPins: ReadonlyArray<{
      readonly x: number;
      readonly z: number;
      readonly normX: number;
      readonly normY: number;
    }>;
    readonly allyCount: number;
    readonly enemyCount: number;
    readonly enemyArmorCount: number;
    readonly battleStyle: CustomBattleStyle;
    readonly convoyVehiclesRequired: number;
    readonly seatsPerVehicle: number;
  };
}

/**
 * Pure Coordinate & Telemetry Mapper for the Open-World Map UI.
 * Maps actual 3D world positions [-540..+540] onto [0..1] map coordinates,
 * computes real distances & compass bearings, and connects markers strictly to gameplay locations.
 */
export class WorldMapSystem {
  public constructor(private readonly worldManager: WorldManager) {}

  public worldToNormalized(x: number, z: number): readonly [number, number] {
    const nx = Math.max(0, Math.min(1, (x + OPEN_WORLD_HALF) / OPEN_WORLD_SIZE));
    const ny = Math.max(0, Math.min(1, (z + OPEN_WORLD_HALF) / OPEN_WORLD_SIZE));
    return [nx, ny];
  }

  public normalizedToWorld(nx: number, ny: number): readonly [number, number] {
    const x = nx * OPEN_WORLD_SIZE - OPEN_WORLD_HALF;
    const z = ny * OPEN_WORLD_SIZE - OPEN_WORLD_HALF;
    return [x, z];
  }

  public hitTestRegionOrMission(
    nx: number,
    ny: number
  ):
    | { readonly kind: 'CUSTOM_PIN'; readonly x: number; readonly z: number }
    | { readonly kind: 'MISSION'; readonly missionId: OpenWorldMissionId; readonly regionId: RegionId }
    | { readonly kind: 'REGION'; readonly regionId: RegionId }
    | null {
    const [wx, wz] = this.normalizedToWorld(nx, ny);

    if (this.worldManager.plannerMode === 'CUSTOM') {
      return { kind: 'CUSTOM_PIN', x: wx, z: wz };
    }

    // Priority 1: Direct click near a real mission location pin (< 55m world radius)
    let closestMission: OpenWorldMissionSpec | null = null;
    let closestMDist = 55;
    for (const m of OPEN_WORLD_MISSIONS) {
      const d = Math.hypot(wx - m.missionLocation[0], wz - m.missionLocation[1]);
      if (d < closestMDist) {
        closestMDist = d;
        closestMission = m;
      }
    }
    if (closestMission) {
      return {
        kind: 'MISSION',
        missionId: closestMission.id,
        regionId: closestMission.regionId,
      };
    }

    // Priority 2: Click inside any region territory
    const region = this.worldManager.regions.resolveRegionAtPosition(wx, wz);
    return { kind: 'REGION', regionId: region.id };
  }

  public buildSnapshot(): WorldMapSnapshot {
    const wm = this.worldManager;
    const px = wm.playerX;
    const pz = wm.playerZ;
    const [pNormX, pNormY] = this.worldToNormalized(px, pz);
    const [vNormX, vNormY] = this.worldToNormalized(wm.vehicleX, wm.vehicleZ);

    const missions: WorldMapMissionPin[] = OPEN_WORLD_MISSIONS.map((m) => {
      const [nx, ny] = this.worldToNormalized(m.missionLocation[0], m.missionLocation[1]);
      const completed = wm.isMissionCompleted(m.id);
      const unlocked = wm.isMissionUnlocked(m.id);
      const isActive =
        wm.selectedMissionId === m.id &&
        (wm.journeyStage === 'DRIVING_TO_MISSION' || wm.journeyStage === 'MISSION_COMBAT');
      const status: WorldMissionUiStatus = completed
        ? 'COMPLETED'
        : isActive
          ? 'ACTIVE'
          : unlocked
            ? 'READY'
            : 'LOCKED';

      const dist = Math.round(Math.hypot(m.missionLocation[0] - px, m.missionLocation[1] - pz));
      const bearing = computeBearingDeg(px, pz, m.missionLocation[0], m.missionLocation[1]);

      return {
        spec: m,
        normX: nx,
        normY: ny,
        status,
        distanceFromPlayerMeters: dist,
        bearingFromPlayerDeg: bearing,
      };
    });

    const regions: WorldMapRegionPin[] = WORLD_REGIONS.map((r) => {
      const [nx, ny] = this.worldToNormalized(r.center[0], r.center[1]);
      const regMissions = missions.filter((m) => m.spec.regionId === r.id);
      return {
        spec: r,
        normX: nx,
        normY: ny,
        normRadius: r.radiusMeters / OPEN_WORLD_SIZE,
        unlocked: wm.regions.isRegionUnlocked(r.id),
        activeMissionCount: regMissions.length,
        completedMissionCount: regMissions.filter((m) => m.status === 'COMPLETED').length,
      };
    });

    const isCustom = wm.plannerMode === 'CUSTOM';
    const selectedRegion = isCustom
      ? wm.regions.getRegion(wm.customStagingRegionId)
      : wm.regions.getRegion(wm.selectedRegionId);
    const customSpec = isCustom ? wm.buildCustomMissionSpec() : null;
    const selectedMission = customSpec ?? wm.getMissionById(wm.selectedMissionId);
    const selectedPin =
      missions.find((m) => m.spec.id === selectedMission.id) ??
      ({
        spec: selectedMission,
        normX: this.worldToNormalized(
          selectedMission.missionLocation[0],
          selectedMission.missionLocation[1]
        )[0],
        normY: this.worldToNormalized(
          selectedMission.missionLocation[0],
          selectedMission.missionLocation[1]
        )[1],
        status: 'READY' as WorldMissionUiStatus,
        distanceFromPlayerMeters: Math.round(
          Math.hypot(
            selectedMission.missionLocation[0] - px,
            selectedMission.missionLocation[1] - pz
          )
        ),
        bearingFromPlayerDeg: computeBearingDeg(
          px,
          pz,
          selectedMission.missionLocation[0],
          selectedMission.missionLocation[1]
        ),
      } satisfies WorldMapMissionPin);

    const [destNormX, destNormY] = this.worldToNormalized(
      selectedMission.missionLocation[0],
      selectedMission.missionLocation[1]
    );

    const routeNormPoints: Array<readonly [number, number]> = selectedMission.routeWaypoints.map(
      (pt) => this.worldToNormalized(pt[0], pt[1])
    );

    const stagingReg = wm.regions.getRegion(wm.customStagingRegionId);
    const [stNormX, stNormY] = this.worldToNormalized(
      stagingReg.vehicleStagingPad[0],
      stagingReg.vehicleStagingPad[1]
    );
    const convoyReq = wm.getConvoyRequirement();

    return {
      worldSizeMeters: OPEN_WORLD_SIZE,
      regions,
      missions,
      roads: OPEN_WORLD_ROADS.map((spec) => ({
        spec,
        normPoints: spec.points.map((pt) => this.worldToNormalized(pt[0], pt[1])),
      })),
      riverNormPoints: OPEN_WORLD_RIVER_POLYLINE.map((pt) => this.worldToNormalized(pt[0], pt[1])),
      playerMarker: {
        x: px,
        z: pz,
        yaw: wm.playerYaw,
        normX: pNormX,
        normY: pNormY,
      },
      vehicleMarker: {
        x: wm.vehicleX,
        z: wm.vehicleZ,
        yaw: wm.vehicleYaw,
        normX: vNormX,
        normY: vNormY,
      },
      destinationMarker: {
        missionId: selectedMission.id,
        x: selectedMission.missionLocation[0],
        z: selectedMission.missionLocation[1],
        normX: destNormX,
        normY: destNormY,
        distanceMeters: selectedPin.distanceFromPlayerMeters,
        bearingDeg: selectedPin.bearingFromPlayerDeg,
        routeNormPoints,
      },
      selectedRegion,
      selectedMission,
      selectedMissionStatus: isCustom ? 'READY' : selectedPin.status,
      plannerMode: wm.plannerMode,
      customScenario: {
        stagingRegion: stagingReg,
        stagingNorm: [stNormX, stNormY],
        enemyPins: wm.customEnemyPins.map(([ex, ez]) => {
          const [enx, eny] = this.worldToNormalized(ex, ez);
          return { x: ex, z: ez, normX: enx, normY: eny };
        }),
        allyCount: wm.customAllyCount,
        enemyCount: wm.customEnemyCount,
        enemyArmorCount: wm.customEnemyArmorCount,
        battleStyle: wm.customBattleStyle,
        convoyVehiclesRequired: convoyReq.vehicleCount,
        seatsPerVehicle: convoyReq.seatsPerVehicle,
      },
    };
  }
}
