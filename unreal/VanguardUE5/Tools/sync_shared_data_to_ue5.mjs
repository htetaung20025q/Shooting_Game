#!/usr/bin/env node
/**
 * Deterministic Single-Source-of-Truth Exporter:
 * Translates VANGUARD `shared/weaponSpecs.ts` and `shared/bagoRealRoadsAndLakes.ts`
 * directly into Unreal Engine 5 DataTable JSON files under `Content/Data/` using
 * exact UE5 Left-Handed Z-Up Centimeters (`UE_X = Three_X * 100`, `UE_Y = Three_Z * 100`).
 * Zero edits to existing shared or browser game files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const outDir = path.resolve(__dirname, '../Content/Data');
fs.mkdirSync(outDir, { recursive: true });

// 1. Dynamically load shared TypeScript modules using tsx from game-server or fallback regex parser
const tsxLoader = path.join(repoRoot, 'game-server/node_modules/tsx/dist/loader.mjs');
const weaponsSrc = path.join(repoRoot, 'shared/weaponSpecs.ts');
const bagoSrc = path.join(repoRoot, 'shared/bagoRealRoadsAndLakes.ts');

const { SHARED_WEAPON_SPECS, ALL_SHARED_WEAPON_IDS } = await import(weaponsSrc);
const { BAGO_REAL_NAMED_ROADS, BAGO_REAL_LAKES } = await import(bagoSrc);

const CATEGORY_MAP = {
  'ASSAULT RIFLE': 'AssaultRifle',
  'LIGHT MACHINE GUN': 'LightMachineGun',
  'SUBMACHINE GUN': 'SubmachineGun',
  'SNIPER RIFLE': 'SniperRifle',
  'SHOTGUN': 'Shotgun',
  'SIDEARM': 'Sidearm',
  'HEAVY LAUNCHER': 'HeavyLauncher',
};

const PROJ_MAP = {
  HITSCAN: 'Hitscan',
  ROCKET: 'Rocket',
  GRENADE: 'Grenade',
  DRONE: 'Drone',
  HOMING_MISSILE: 'HomingMissile',
};

const weaponRows = ALL_SHARED_WEAPON_IDS.map((id) => {
  const s = SHARED_WEAPON_SPECS[id];
  return {
    Name: s.id,
    WeaponId: s.id,
    DisplayName: s.name,
    Category: CATEGORY_MAP[s.category] ?? 'AssaultRifle',
    Caliber: s.caliber,
    ProjectileType: PROJ_MAP[s.projectileType ?? 'HITSCAN'] ?? 'Hitscan',
    BaseDamage: s.damage,
    HeadshotMultiplier: s.headshotMultiplier,
    LimbMultiplier: s.limbMultiplier,
    RPM: s.rpm,
    MagazineSize: s.magazineSize,
    MaxReserveAmmo: s.maxReserveAmmo,
    ReloadDurationSec: s.reloadDurationSec,
    EffectiveRangeMeters: s.effectiveRangeMeters,
    MaxRangeMeters: s.maxRangeMeters,
    Pellets: s.pellets,
    SplashRadiusMeters: s.splashRadiusMeters ?? 0,
    LockOnRangeMeters: s.lockOnRangeMeters ?? 0,
    LockOnDurationSec: s.lockOnDurationSec ?? 0,
    LockOnConeDeg: s.lockOnConeDeg ?? 0,
    UnlockLevel: s.unlockLevel,
    UnlockCostCredits: s.unlockCostCredits,
  };
});

const roadRows = BAGO_REAL_NAMED_ROADS.map((r) => ({
  Name: r.id,
  OsmName: r.osmName,
  HighwayClass: r.hw,
  NameEn: r.nameEn,
  NameMm: r.nameMm,
  LabelPosCm: { X: Math.round(r.labelX * 100), Y: Math.round(r.labelZ * 100) },
  AngleRad: r.angleRad,
  LengthMeters: r.lengthM,
}));

const lakeRows = BAGO_REAL_LAKES.map((l) => ({
  Name: l.id,
  OsmId: l.osmId,
  WaterKind: l.kind,
  NameEn: l.nameEn,
  NameMm: l.nameMm,
  CentroidPosCm: { X: Math.round(l.cx * 100), Y: Math.round(l.cz * 100) },
  AreaSqMeters: l.areaSqM,
}));

fs.writeFileSync(path.join(outDir, 'DT_VanguardWeapons.json'), JSON.stringify(weaponRows, null, 2));
fs.writeFileSync(path.join(outDir, 'DT_BagoRealRoads.json'), JSON.stringify(roadRows, null, 2));
fs.writeFileSync(path.join(outDir, 'DT_BagoRealLakes.json'), JSON.stringify(lakeRows, null, 2));

console.log('Exported UE5 DataTables cleanly:', {
  weapons: weaponRows.length,
  bagoRoads: roadRows.length,
  bagoLakes: lakeRows.length,
  tsxAvailable: fs.existsSync(tsxLoader),
});
