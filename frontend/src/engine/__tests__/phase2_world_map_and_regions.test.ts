import { describe, expect, it } from 'vitest';
import { WORLD_REGIONS } from '../world/RegionManager';
import {
  OPEN_WORLD_HALF,
  OPEN_WORLD_MISSIONS,
  OPEN_WORLD_ROADS,
  WorldManager,
} from '../world/WorldManager';
import { WorldMapSystem } from '../world/WorldMapSystem';

describe('Phase 2: 7-Region Open-World Architecture & Interactive WorldMapSystem', () => {
  it('defines all 7 geographical regions with distinct bounds, atmospheres, and spatial resolution', () => {
    expect(WORLD_REGIONS).toHaveLength(7);
    const ids = new Set(WORLD_REGIONS.map((r) => r.id));
    expect(ids).toEqual(
      new Set(['FOREST', 'HIGHWAY', 'BORDER', 'RIVER', 'VILLAGE', 'MOUNTAIN', 'MILITARY_CAMP'])
    );

    const wm = new WorldManager();
    for (const reg of WORLD_REGIONS) {
      expect(Math.abs(reg.center[0])).toBeLessThan(OPEN_WORLD_HALF);
      expect(Math.abs(reg.center[1])).toBeLessThan(OPEN_WORLD_HALF);
      const resolved = wm.regions.resolveRegionAtPosition(reg.center[0], reg.center[1]);
      expect(resolved.id).toBe(reg.id);
    }

    // Initially locked frontier regions
    expect(wm.regions.isRegionUnlocked('MILITARY_CAMP')).toBe(true);
    expect(wm.regions.isRegionUnlocked('BORDER')).toBe(false);
    expect(wm.regions.isRegionUnlocked('MOUNTAIN')).toBe(false);
  });

  it('defines all 12 location-based open-world missions across 10 categories with real world coordinates and unlock progression', () => {
    expect(OPEN_WORLD_MISSIONS).toHaveLength(12);
    const categories = new Set(OPEN_WORLD_MISSIONS.map((m) => m.category));
    expect(categories).toEqual(
      new Set([
        'FOREST_OPERATIONS',
        'HIGHWAY_OPERATIONS',
        'BORDER_PATROL',
        'VILLAGE_SECURITY',
        'RIVER_CROSSING',
        'MOUNTAIN_OPERATIONS',
        'CAMP_CAPTURE',
        'CONVOY_ESCORT',
        'VIP_ASSASSINATION',
        'SNIPER_OVERWATCH',
      ])
    );

    const wm = new WorldManager();
    expect(wm.isMissionUnlocked('ow_border_patrol')).toBe(false);
    expect(wm.isMissionUnlocked('ow_mountain_assault')).toBe(false);

    // Completing ow_forest_ambush unlocks BORDER region and ow_border_patrol!
    const unlockedAfterForest = wm.recordOpenWorldMissionComplete('ow_forest_ambush');
    expect(unlockedAfterForest).toContain('BORDER');
    expect(wm.regions.isRegionUnlocked('BORDER')).toBe(true);
    expect(wm.isMissionUnlocked('ow_border_patrol')).toBe(true);

    // Completing ow_river_crossing unlocks MOUNTAIN region and ow_mountain_assault!
    const unlockedAfterRiver = wm.recordOpenWorldMissionComplete('ow_river_crossing');
    expect(unlockedAfterRiver).toContain('MOUNTAIN');
    expect(wm.isMissionUnlocked('ow_mountain_assault')).toBe(true);
  });

  it('projects world coordinates accurately onto WorldMapSystem and measures live distance & hit-testing', () => {
    const wm = new WorldManager();
    const mapSys = new WorldMapSystem(wm);

    wm.updateLiveTransforms({
      playerX: 275,
      playerZ: -155,
      playerYaw: 0,
      vehicleX: 275,
      vehicleZ: -155,
      vehicleYaw: 0,
    });
    wm.selectMission('ow_highway_interdict'); // Location [145, 55]

    const snap = mapSys.buildSnapshot();
    expect(snap.regions).toHaveLength(7);
    expect(snap.missions).toHaveLength(12);
    expect(snap.roads).toHaveLength(OPEN_WORLD_ROADS.length);

    // Exact Euclidean distance between (275, -155) and (145, 55): hypot(-130, 210) ≈ 247m
    const expectedDist = Math.round(Math.hypot(145 - 275, 55 - -155));
    expect(snap.destinationMarker.distanceMeters).toBe(expectedDist);

    // Round-trip projection check + hit-testing mission pin click
    const highwayPin = snap.missions.find((m) => m.spec.id === 'ow_highway_interdict')!;
    const [wx, wz] = mapSys.normalizedToWorld(highwayPin.normX, highwayPin.normY);
    expect(wx).toBeCloseTo(145, 2);
    expect(wz).toBeCloseTo(55, 2);

    const hit = mapSys.hitTestRegionOrMission(highwayPin.normX, highwayPin.normY);
    expect(hit).toEqual({
      kind: 'MISSION',
      missionId: 'ow_highway_interdict',
      regionId: 'HIGHWAY',
    });
  });
});
