import { useSyncExternalStore } from 'react';
import type {
  CustomBattleStyle,
  OpenWorldMissionId,
  RegionId,
  VehicleTypeId,
  WorldTimeOfDay,
} from '../../contracts/game.contracts';
import { WorldManager, type OpenWorldJourneyStage } from './WorldManager';
import { WorldMapSystem, type WorldMapSnapshot } from './WorldMapSystem';

export interface WorldUiSnapshot {
  readonly map: WorldMapSnapshot;
  readonly selectedVehicleId: VehicleTypeId;
  readonly selectedTruckCanopy: boolean;
  readonly customMapTool: 'REPLACE_ENEMY' | 'ADD_ENEMY_PIN';
  readonly timeOfDay: WorldTimeOfDay;
  readonly journeyStage: OpenWorldJourneyStage;
}

/**
 * Decoupled UI Controller exposing immutable Open-World Map & Journey snapshots to React.
 */
export class WorldUIController {
  public readonly worldManager = new WorldManager();
  public readonly mapSystem = new WorldMapSystem(this.worldManager);
  private snapshot: WorldUiSnapshot;
  private readonly listeners = new Set<() => void>();

  public constructor() {
    this.worldManager.onChange(() => this.publish());
    this.snapshot = this.composeSnapshot();
  }

  private composeSnapshot(): WorldUiSnapshot {
    return {
      map: this.mapSystem.buildSnapshot(),
      selectedVehicleId: this.worldManager.selectedVehicleId,
      selectedTruckCanopy: this.worldManager.selectedTruckCanopy,
      customMapTool: this.worldManager.customMapTool,
      timeOfDay: this.worldManager.timeOfDay,
      journeyStage: this.worldManager.journeyStage,
    };
  }

  private publish(): void {
    this.snapshot = this.composeSnapshot();
    for (const fn of this.listeners) fn();
  }

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  public getSnapshot = (): WorldUiSnapshot => this.snapshot;

  public selectRegion(regionId: RegionId): void {
    this.worldManager.selectRegion(regionId);
  }

  public selectMission(missionId: OpenWorldMissionId): void {
    this.worldManager.selectMission(missionId);
  }

  public selectVehicle(vehicleId: VehicleTypeId): void {
    this.worldManager.selectVehicle(vehicleId);
  }

  public setTruckCanopy(enabled: boolean): void {
    this.worldManager.setTruckCanopy(enabled);
  }

  public setTimeOfDay(tod: WorldTimeOfDay): void {
    this.worldManager.setTimeOfDay(tod);
  }

  public setPlannerMode(mode: 'PRESET' | 'CUSTOM'): void {
    this.worldManager.setPlannerMode(mode);
  }

  public setCustomStagingRegion(regionId: RegionId): void {
    this.worldManager.setCustomStagingRegion(regionId);
  }

  public setCustomMapTool(tool: 'REPLACE_ENEMY' | 'ADD_ENEMY_PIN'): void {
    this.worldManager.setCustomMapTool(tool);
  }

  public setCustomBattleStyle(style: CustomBattleStyle): void {
    this.worldManager.setCustomBattleStyle(style);
  }

  public setCustomForceCounts(params: {
    readonly allyCount?: number;
    readonly enemyCount?: number;
    readonly enemyArmorCount?: number;
  }): void {
    this.worldManager.setCustomForceCounts(params);
  }

  public undoCustomEnemyPin(): void {
    this.worldManager.removeLastCustomEnemyPin();
  }

  public clearCustomEnemyPins(): void {
    this.worldManager.clearCustomEnemyPins();
  }

  public handleMapClick(normX: number, normY: number): void {
    const hit = this.mapSystem.hitTestRegionOrMission(normX, normY);
    if (!hit) return;
    if (hit.kind === 'CUSTOM_PIN') {
      this.worldManager.placeCustomEnemyPin(hit.x, hit.z);
    } else if (hit.kind === 'MISSION') {
      this.worldManager.selectMission(hit.missionId);
    } else {
      this.worldManager.selectRegion(hit.regionId);
    }
  }
}

export const worldUiController = new WorldUIController();

export function useWorldMapUi(): WorldUiSnapshot {
  return useSyncExternalStore(
    worldUiController.subscribe,
    worldUiController.getSnapshot,
    worldUiController.getSnapshot
  );
}
