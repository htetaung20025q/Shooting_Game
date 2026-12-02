import type { ColliderBoxSpec } from '../../../shared/mapLayout.js';
import {
  HEAL_CONSTANTS,
  SIMULATION_CONSTANTS,
  type AllySquadOrder,
  type HitboxZone,
  type MultiplayerMapId,
  type ZombieArchetypeId,
} from '../../../shared/multiplayerTypes.js';
import { getMapBoundsHalfX, getMapBoundsHalfZ, sampleMapWalkableHeight } from '../../../shared/terrainMath.js';
import {
  ALLY_SOLDIER_TEMPLATES,
  ZOMBIE_ARCHETYPES,
  ZOMBIE_CITY_STAGES,
  type ZombieEnemySpawnSpec,
} from '../../../shared/zombieOutbreak.js';
import { AllySoldierState } from '../state/AllySoldierState.js';
import type { GameState } from '../state/GameState.js';
import { KillFeedEntrySchema } from '../state/GameState.js';
import { CivilianState } from '../state/CivilianState.js';
import type { PlayerState } from '../state/PlayerState.js';
import { ReconZoneState } from '../state/ReconZoneState.js';
import { ZombieState } from '../state/ZombieState.js';
import type { Vec3 } from './HitDetection.js';
import type { VehicleSystem } from './VehicleSystem.js';

export interface ZombieRayHitResult {
  readonly zombieId: string;
  readonly distance: number;
  readonly zone: HitboxZone;
  readonly point: Vec3;
}

export interface ZombieCallbacks {
  onHitConfirmed?(attackerId: string, targetId: string, zone: HitboxZone, damage: number, fatal: boolean): void;
  onPlayerDamagedByZombie?(victim: PlayerState, attackerZombieId: string, origin: Vec3): void;
  onAllyShotFx?(allyId: string, origin: Vec3, endPoint: Vec3): void;
  onSquadOrderChanged?(order: AllySquadOrder, seatedCount: number, totalAlive: number): void;
  onReconCompleted?(zoneId: string, zoneName: string): void;
  onCivilianSaved?(civilianId: string, rescuerId: string): void;
  onWaveSpawned?(wave: number, count: number): void;
  onCityLiberated?(mapId: MultiplayerMapId): void;
  onHoldoutFailed?(): void;
}

interface AllyInternalMeta {
  fireCooldownSec: number;
  baseCooldownSec: number;
  fireDamage: number;
  fireRangeM: number;
  formationIdx: number;
}

interface ZombieInternalMeta {
  homeX: number;
  homeZ: number;
  patrolAngle: number;
  attackCooldownSec: number;
  deathDespawnSec: number;
  alerted: boolean;
}

function intersectSphere(origin: Vec3, dir: Vec3, center: Vec3, radius: number, maxDist: number): number | null {
  const ocX = origin.x - center.x;
  const ocY = origin.y - center.y;
  const ocZ = origin.z - center.z;
  const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const tNear = -b - sqrtD;
  if (tNear > 0.02 && tNear <= maxDist) return tNear;
  const tFar = -b + sqrtD;
  return tFar > 0.02 && tFar <= maxDist ? tFar : null;
}

function intersectVerticalCylinder(
  origin: Vec3,
  dir: Vec3,
  baseCenter: Vec3,
  height: number,
  radius: number,
  maxDist: number
): number | null {
  const ox = origin.x - baseCenter.x;
  const oz = origin.z - baseCenter.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = 2 * (ox * dir.x + oz * dir.z);
  const c = ox * ox + oz * oz - radius * radius;
  if (a < 1e-8) return null;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const tCandidates = [(-b - sqrtD) / (2 * a), (-b + sqrtD) / (2 * a)];
  let best: number | null = null;
  for (const t of tCandidates) {
    if (t <= 0.02 || t > maxDist) continue;
    const hitY = origin.y + dir.y * t;
    if (hitY >= baseCenter.y && hitY <= baseCenter.y + height) {
      if (best === null || t < best) best = t;
    }
  }
  return best;
}

export class ZombieSimulationSystem {
  private readonly meta = new Map<string, ZombieInternalMeta>();
  private readonly allyMeta = new Map<string, AllyInternalMeta>();
  private queuedWaves: ZombieEnemySpawnSpec[] = [];
  private zombieSeq = 0;
  private allySeq = 0;
  private liberatedNotified = false;
  private failedNotified = false;
  private feedSeq = 0;

  public clearCity(state: GameState): void {
    state.zombies.clear();
    state.civilians.clear();
    state.reconZones.clear();
    state.allySoldiers.clear();
    this.meta.clear();
    this.allyMeta.clear();
    this.queuedWaves = [];
    this.liberatedNotified = false;
    this.failedNotified = false;
    state.alliesAlive = 0;
    state.alliesSeated = 0;
  }

  public initializeCity(state: GameState): void {
    this.clearCity(state);
    const stage = ZOMBIE_CITY_STAGES[state.mapId] ?? ZOMBIE_CITY_STAGES.city_district;

    state.zombieCityStage = stage.stageOrder;
    state.zombieMissionStyle = stage.missionStyle;
    state.zombiePhase = 'RECON';
    state.zombieWave = 1;
    state.zombieTotalInCity = stage.zombies.length;
    state.zombieKilledInCity = 0;
    state.reconCompleted = 0;
    state.reconTotal = stage.reconZones.length;
    state.civiliansTotal = stage.civilians.length;
    state.holdoutHp = 1000;
    state.holdoutMaxHp = 1000;
    state.allySquadOrder = stage.missionStyle === 'HOLDOUT_DEFENSE' ? 'DEFEND_HOLDOUT' : 'FOLLOW';

    for (const rz of stage.reconZones) {
      const zone = new ReconZoneState();
      zone.zoneId = rz.id;
      zone.code = rz.code;
      zone.name = rz.name;
      zone.nameMm = rz.nameMm;
      zone.x = rz.x;
      zone.y = sampleMapWalkableHeight(state.mapId, rz.x, rz.z);
      zone.z = rz.z;
      zone.radiusMeters = rz.radiusMeters;
      zone.scanProgress = 0;
      zone.scanned = false;
      zone.cleared = false;
      state.reconZones.set(zone.zoneId, zone);
    }

    let initialSaved = 0;
    for (const civSpec of stage.civilians) {
      const civ = new CivilianState();
      civ.civilianId = civSpec.id;
      civ.name = civSpec.name;
      civ.nameMm = civSpec.nameMm;
      civ.districtId = civSpec.districtId;
      civ.aiState = civSpec.atSanctuary ? 'SAFE' : 'SHELTERING';
      if (civSpec.atSanctuary) initialSaved++;
      civ.x = civSpec.x;
      civ.y = sampleMapWalkableHeight(state.mapId, civSpec.x, civSpec.z);
      civ.z = civSpec.z;
      civ.yaw = Math.atan2(stage.safeZonePos[0] - civSpec.x, stage.safeZonePos[1] - civSpec.z);
      civ.hp = 100;
      civ.maxHp = 100;
      civ.escortPlayerId = '';
      state.civilians.set(civ.civilianId, civ);
    }
    state.civiliansSaved = initialSaved;

    // Spawn configurable Allied Soldier Battalion (0..24) neatly beside Military Trucks & Sanctuary
    const desiredAllies = Math.max(
      0,
      Math.min(SIMULATION_CONSTANTS.ZOMBIE_MAX_ALLY_SQUAD, Math.round(state.allySquadCount))
    );
    const boundsX = getMapBoundsHalfX(state.mapId) - 4;
    const boundsZ = getMapBoundsHalfZ(state.mapId) - 4;
    for (let i = 0; i < desiredAllies; i++) {
      const tpl = ALLY_SOLDIER_TEMPLATES[i % ALLY_SOLDIER_TEMPLATES.length];
      const ring = Math.floor(i / 8);
      const ang = ((i % 8) / 8) * Math.PI * 2 + ring * 0.4;
      const rad = 6.5 + ring * 3.8;
      const sx = Math.max(-boundsX, Math.min(boundsX, stage.safeZonePos[0] + Math.cos(ang) * rad));
      const sz = Math.max(-boundsZ, Math.min(boundsZ, stage.safeZonePos[1] + Math.sin(ang) * rad));

      const ally = new AllySoldierState();
      ally.allyId = `ally_${++this.allySeq}`;
      ally.callsign = `${tpl.callsign}-${i + 1}`;
      ally.role = tpl.role;
      ally.aiState = state.allySquadOrder === 'DEFEND_HOLDOUT' ? 'DEFEND' : 'FOLLOW';
      ally.x = sx;
      ally.z = sz;
      ally.y = sampleMapWalkableHeight(state.mapId, sx, sz);
      ally.yaw = ang;
      ally.hp = tpl.maxHp;
      ally.maxHp = tpl.maxHp;
      ally.vehicleId = '';
      ally.seatIndex = -1;
      ally.isFiring = false;

      state.allySoldiers.set(ally.allyId, ally);
      this.allyMeta.set(ally.allyId, {
        fireCooldownSec: (i % 5) * 0.12,
        baseCooldownSec: tpl.fireCooldownSec,
        fireDamage: tpl.fireDamage,
        fireRangeM: tpl.fireRangeM,
        formationIdx: i,
      });
    }
    state.alliesAlive = desiredAllies;
    state.alliesSeated = 0;

    const wave1Specs = stage.zombies.filter((z) => z.wave === 1);
    this.queuedWaves = stage.zombies.filter((z) => z.wave > 1);
    // In City 1 HOLDOUT_DEFENSE, wave 1 immediately advances on the city holdout perimeter
    const immediateSiege = stage.missionStyle === 'HOLDOUT_DEFENSE';
    for (const zSpec of wave1Specs) {
      this.spawnSingleZombie(state, zSpec, immediateSiege);
    }
  }

  public handleSquadOrder(
    state: GameState,
    requested: AllySquadOrder | 'CYCLE',
    requester: PlayerState,
    vehicleSystem: VehicleSystem,
    colliders: readonly ColliderBoxSpec[],
    callbacks: ZombieCallbacks = {}
  ): AllySquadOrder {
    if (state.mode !== 'ZOMBIE_COOP' || state.status !== 'IN_PROGRESS') {
      return state.allySquadOrder;
    }
    const nextOrder: AllySquadOrder =
      requested === 'CYCLE'
        ? state.allySquadOrder === 'LOAD_TRUCKS'
          ? 'FOLLOW'
          : state.allySquadOrder === 'FOLLOW'
            ? 'LOAD_TRUCKS'
            : 'LOAD_TRUCKS'
        : requested;

    state.allySquadOrder = nextOrder;
    let alive = 0;
    let seated = 0;

    state.allySoldiers.forEach((ally) => {
      if (ally.hp <= 0 || ally.aiState === 'DEAD') return;
      alive++;
      if (nextOrder === 'LOAD_TRUCKS') {
        if (ally.vehicleId) {
          seated++;
        } else if (vehicleSystem.boardAllyIntoVehicle(state, ally, requester.vehicleId || undefined)) {
          seated++;
        } else {
          ally.aiState = 'BOARDING';
        }
      } else {
        if (ally.vehicleId) {
          vehicleSystem.disembarkAllyFromVehicle(state, ally, colliders);
        }
        ally.aiState = nextOrder === 'DEFEND_HOLDOUT' ? 'DEFEND' : 'FOLLOW';
      }
    });

    state.alliesAlive = alive;
    state.alliesSeated = seated;
    callbacks.onSquadOrderChanged?.(nextOrder, seated, alive);
    return nextOrder;
  }

  private spawnSingleZombie(state: GameState, spec: ZombieEnemySpawnSpec, startAlerted: boolean): ZombieState {
    const cfg = ZOMBIE_ARCHETYPES[spec.archetype];
    const z = new ZombieState();
    z.zombieId = `zom_${++this.zombieSeq}`;
    z.archetype = spec.archetype;
    z.aiState = startAlerted ? 'HUNT' : 'PATROL';
    z.districtId = spec.districtId;
    z.wave = spec.wave;
    z.x = spec.x;
    z.z = spec.z;
    z.y = sampleMapWalkableHeight(state.mapId, spec.x, spec.z);
    z.yaw = (this.zombieSeq * 1.37) % (Math.PI * 2);
    z.hp = cfg.maxHp;
    z.maxHp = cfg.maxHp;
    z.speedMps = startAlerted ? cfg.speedMps : cfg.speedMps * 0.42;

    state.zombies.set(z.zombieId, z);
    this.meta.set(z.zombieId, {
      homeX: spec.x,
      homeZ: spec.z,
      patrolAngle: z.yaw,
      attackCooldownSec: 0,
      deathDespawnSec: 0,
      alerted: startAlerted,
    });
    return z;
  }

  public notifyNoiseAt(state: GameState, x: number, z: number, radiusMeters: number): void {
    if (state.mode !== 'ZOMBIE_COOP' || state.status !== 'IN_PROGRESS') return;
    state.zombies.forEach((zom) => {
      if (zom.aiState === 'DEAD') return;
      const cfg = ZOMBIE_ARCHETYPES[zom.archetype as ZombieArchetypeId];
      const effectiveRadius = Math.max(radiusMeters, cfg.hearingRadiusM);
      if (Math.hypot(zom.x - x, zom.z - z) <= effectiveRadius) {
        const meta = this.meta.get(zom.zombieId);
        if (meta) meta.alerted = true;
        if (zom.aiState === 'PATROL' || zom.aiState === 'IDLE') {
          zom.aiState = 'HUNT';
        }
      }
    });
  }

  public handleRescueInteract(
    state: GameState,
    player: PlayerState,
    callbacks: ZombieCallbacks = {}
  ): { ok: true; civilianId: string } | { ok: false; reason: string } {
    if (state.mode !== 'ZOMBIE_COOP' || state.status !== 'IN_PROGRESS' || !player.alive) {
      return { ok: false, reason: 'Rescue unavailable right now' };
    }

    let nearest: CivilianState | null = null;
    let nearestDist: number = SIMULATION_CONSTANTS.ZOMBIE_RESCUE_RADIUS_METERS;
    state.civilians.forEach((civ) => {
      if (civ.aiState !== 'SHELTERING') return;
      const dist = Math.hypot(civ.x - player.x, civ.z - player.z);
      if (dist <= nearestDist) {
        nearestDist = dist;
        nearest = civ;
      }
    });

    const target = nearest as CivilianState | null;
    if (!target) {
      return { ok: false, reason: 'No trapped civilian within 4.5m' };
    }

    target.aiState = 'FOLLOWING';
    target.escortPlayerId = player.playerId;
    player.score += 35;
    callbacks.onCivilianSaved?.(target.civilianId, player.playerId);
    return { ok: true, civilianId: target.civilianId };
  }

  public raycastZombies(
    state: GameState,
    origin: Vec3,
    dir: Vec3,
    maxDist: number
  ): ZombieRayHitResult | null {
    if (state.mode !== 'ZOMBIE_COOP') return null;
    let best: ZombieRayHitResult | null = null;

    state.zombies.forEach((zom) => {
      if (zom.aiState === 'DEAD') return;
      const cfg = ZOMBIE_ARCHETYPES[zom.archetype as ZombieArchetypeId];
      const limit = best ? best.distance : maxDist;

      const headRadius = 0.24 * cfg.scale;
      const headCenterY = zom.y + 1.58 * cfg.scale;
      const headT = intersectSphere(
        origin,
        dir,
        { x: zom.x, y: headCenterY, z: zom.z },
        headRadius,
        limit
      );
      if (headT !== null) {
        best = {
          zombieId: zom.zombieId,
          distance: headT,
          zone: 'HEAD',
          point: {
            x: origin.x + dir.x * headT,
            y: origin.y + dir.y * headT,
            z: origin.z + dir.z * headT,
          },
        };
        return;
      }

      const torsoT = intersectVerticalCylinder(
        origin,
        dir,
        { x: zom.x, y: zom.y + 0.85 * cfg.scale, z: zom.z },
        0.65 * cfg.scale,
        cfg.bodyRadiusM,
        limit
      );
      if (torsoT !== null) {
        best = {
          zombieId: zom.zombieId,
          distance: torsoT,
          zone: 'TORSO',
          point: {
            x: origin.x + dir.x * torsoT,
            y: origin.y + dir.y * torsoT,
            z: origin.z + dir.z * torsoT,
          },
        };
        return;
      }

      const limbT = intersectVerticalCylinder(
        origin,
        dir,
        { x: zom.x, y: zom.y, z: zom.z },
        0.85 * cfg.scale,
        cfg.bodyRadiusM,
        limit
      );
      if (limbT !== null) {
        best = {
          zombieId: zom.zombieId,
          distance: limbT,
          zone: 'LIMB',
          point: {
            x: origin.x + dir.x * limbT,
            y: origin.y + dir.y * limbT,
            z: origin.z + dir.z * limbT,
          },
        };
      }
    });

    return best;
  }

  public applyDamageToZombie(
    state: GameState,
    attacker: PlayerState,
    zombieId: string,
    rawDamage: number,
    zone: HitboxZone,
    weaponId: string,
    callbacks: ZombieCallbacks = {}
  ): void {
    const zom = state.zombies.get(zombieId);
    if (!zom || zom.aiState === 'DEAD') return;

    const zoneMult = zone === 'HEAD' ? 1.95 : zone === 'LIMB' ? 0.75 : 1.0;
    const damageApplied = Math.max(1, Math.round(rawDamage * zoneMult));
    const nextHp = Math.max(0, zom.hp - damageApplied);
    zom.hp = nextHp;

    const meta = this.meta.get(zombieId);
    if (meta) {
      meta.alerted = true;
    }
    if (nextHp > 0 && zom.aiState === 'PATROL') {
      zom.aiState = 'HUNT';
    }

    const fatal = nextHp <= 0;
    attacker.damageDealt += damageApplied;
    if (zone === 'HEAD') attacker.headshots += 1;

    if (fatal) {
      const cfg = ZOMBIE_ARCHETYPES[zom.archetype as ZombieArchetypeId];
      zom.aiState = 'DEAD';
      zom.speedMps = 0;
      if (meta) meta.deathDespawnSec = 2.0;
      attacker.kills += 1;
      attacker.score += cfg.scoreReward;
      state.zombieKilledInCity += 1;
      state.tatmadawScore = state.zombieKilledInCity;

      const entry = new KillFeedEntrySchema();
      entry.id = `kf_zom_${++this.feedSeq}`;
      entry.killerCallsign = attacker.callsign;
      entry.killerTeam = 'TATMADAW';
      entry.victimCallsign = cfg.label;
      entry.victimTeam = 'EAO';
      entry.weaponId = weaponId;
      entry.headshot = zone === 'HEAD';
      entry.serverTick = state.serverTick;
      state.killFeed.push(entry);
      if (state.killFeed.length > 20) state.killFeed.shift();
    }

    callbacks.onHitConfirmed?.(attacker.playerId, zombieId, zone, damageApplied, fatal);
  }

  public applyExplosionDamageToZombies(
    state: GameState,
    attacker: PlayerState,
    blastPos: Vec3,
    maxDamage: number,
    radius: number,
    weaponId: string,
    callbacks: ZombieCallbacks = {}
  ): void {
    if (state.mode !== 'ZOMBIE_COOP') return;
    const zombieIds: string[] = [];
    state.zombies.forEach((zom) => {
      if (zom.aiState !== 'DEAD') zombieIds.push(zom.zombieId);
    });
    for (const id of zombieIds) {
      const zom = state.zombies.get(id);
      if (!zom || zom.aiState === 'DEAD') continue;
      const dist = Math.hypot(zom.x - blastPos.x, zom.y + 0.9 - blastPos.y, zom.z - blastPos.z);
      if (dist > radius) continue;
      const falloff = Math.max(0.25, 1 - dist / radius);
      this.applyDamageToZombie(
        state,
        attacker,
        id,
        Math.max(15, Math.round(maxDamage * falloff)),
        'TORSO',
        weaponId,
        callbacks
      );
    }
  }

  private applyAllyDamageToZombie(
    state: GameState,
    ally: AllySoldierState,
    zom: ZombieState,
    rawDamage: number,
    callbacks: ZombieCallbacks
  ): void {
    if (zom.aiState === 'DEAD') return;
    const nextHp = Math.max(0, zom.hp - Math.max(1, Math.round(rawDamage)));
    zom.hp = nextHp;
    const meta = this.meta.get(zom.zombieId);
    if (meta) meta.alerted = true;
    if (nextHp > 0 && zom.aiState === 'PATROL') zom.aiState = 'HUNT';

    if (nextHp <= 0) {
      const cfg = ZOMBIE_ARCHETYPES[zom.archetype as ZombieArchetypeId];
      zom.aiState = 'DEAD';
      zom.speedMps = 0;
      if (meta) meta.deathDespawnSec = 2.0;
      state.zombieKilledInCity += 1;
      state.tatmadawScore = state.zombieKilledInCity;

      const entry = new KillFeedEntrySchema();
      entry.id = `kf_zom_${++this.feedSeq}`;
      entry.killerCallsign = ally.callsign;
      entry.killerTeam = 'TATMADAW';
      entry.victimCallsign = cfg.label;
      entry.victimTeam = 'EAO';
      entry.weaponId = ally.role === 'SUPPORT' ? 'm249_saw' : ally.role === 'HEAVY' ? 'scar_h_battle' : 'ma1_carbine';
      entry.headshot = false;
      entry.serverTick = state.serverTick;
      state.killFeed.push(entry);
      if (state.killFeed.length > 20) state.killFeed.shift();
    }

    callbacks.onAllyShotFx?.(
      ally.allyId,
      { x: ally.x, y: ally.y + 1.48, z: ally.z },
      { x: zom.x, y: zom.y + 1.15, z: zom.z }
    );
  }

  public step(
    state: GameState,
    dt: number,
    _colliders: readonly ColliderBoxSpec[],
    callbacks: ZombieCallbacks = {},
    vehicleSystem?: VehicleSystem
  ): void {
    if (state.mode !== 'ZOMBIE_COOP' || state.status !== 'IN_PROGRESS') return;

    const stage = ZOMBIE_CITY_STAGES[state.mapId] ?? ZOMBIE_CITY_STAGES.city_district;
    const boundsX = getMapBoundsHalfX(state.mapId);
    const boundsZ = getMapBoundsHalfZ(state.mapId);

    // 1. Step Recon Zones (player proximity scans infected city districts)
    let scannedCount = 0;
    state.reconZones.forEach((rz) => {
      if (rz.scanned) {
        scannedCount++;
        return;
      }
      let scannerInside = false;
      state.players.forEach((p) => {
        if (!p.alive) return;
        if (Math.hypot(p.x - rz.x, p.z - rz.z) <= rz.radiusMeters) {
          scannerInside = true;
        }
      });
      if (scannerInside) {
        rz.scanProgress = Math.min(
          1,
          rz.scanProgress + dt / SIMULATION_CONSTANTS.ZOMBIE_RECON_DURATION_SEC
        );
        if (rz.scanProgress >= 1) {
          rz.scanned = true;
          scannedCount++;
          state.players.forEach((p) => {
            if (p.alive) p.score += 40;
          });
          // Reveal & wake district zombies so recon connects directly to clearing combat
          state.zombies.forEach((zom) => {
            if (zom.aiState !== 'DEAD' && zom.districtId === rz.zoneId) {
              const m = this.meta.get(zom.zombieId);
              if (m) m.alerted = true;
              if (zom.aiState === 'PATROL') zom.aiState = 'HUNT';
            }
          });
          callbacks.onReconCompleted?.(rz.zoneId, rz.name);
        }
      }
    });
    state.reconCompleted = scannedCount;

    // 2. Step Wave Escalation (Wave 1 -> Wave 2 on Recon/Clear -> Wave 3 Alpha Boss)
    let aliveZombies = 0;
    const districtAliveCounts = new Map<string, number>();
    state.zombies.forEach((zom) => {
      if (zom.aiState !== 'DEAD') {
        aliveZombies++;
        districtAliveCounts.set(zom.districtId, (districtAliveCounts.get(zom.districtId) ?? 0) + 1);
      }
    });

    if (state.zombieWave === 1 && (scannedCount >= 1 || aliveZombies === 0)) {
      const wave2Specs = this.queuedWaves.filter((w) => w.wave === 2);
      if (wave2Specs.length > 0) {
        this.queuedWaves = this.queuedWaves.filter((w) => w.wave > 2);
        for (const sp of wave2Specs) {
          this.spawnSingleZombie(state, sp, true);
        }
        state.zombieWave = 2;
        state.zombiePhase = 'CLEARING';
        aliveZombies += wave2Specs.length;
        callbacks.onWaveSpawned?.(2, wave2Specs.length);
      }
    } else if (state.zombieWave === 2 && aliveZombies === 0 && scannedCount >= state.reconTotal) {
      const wave3Specs = this.queuedWaves.filter((w) => w.wave === 3);
      if (wave3Specs.length > 0) {
        this.queuedWaves = [];
        for (const sp of wave3Specs) {
          this.spawnSingleZombie(state, sp, true);
        }
        state.zombieWave = 3;
        state.zombiePhase = 'BOSS_WAVE';
        aliveZombies += wave3Specs.length;
        callbacks.onWaveSpawned?.(3, wave3Specs.length);
      }
    }

    // Update recon district cleared flags
    state.reconZones.forEach((rz) => {
      rz.cleared = rz.scanned && (districtAliveCounts.get(rz.zoneId) ?? 0) === 0;
    });

    // 3. Step Zombies (Patrol / Hunt Players or nearby Civilians / Melee Attack)
    const toDelete: string[] = [];
    state.zombies.forEach((zom) => {
      const meta = this.meta.get(zom.zombieId);
      if (!meta) return;

      if (zom.aiState === 'DEAD') {
        meta.deathDespawnSec -= dt;
        if (meta.deathDespawnSec <= 0) {
          toDelete.push(zom.zombieId);
        }
        return;
      }

      if (meta.attackCooldownSec > 0) {
        meta.attackCooldownSec = Math.max(0, meta.attackCooldownSec - dt);
      }

      const cfg = ZOMBIE_ARCHETYPES[zom.archetype as ZombieArchetypeId];

      // Find nearest alive survivor player or foot allied soldier
      let targetPlayer: PlayerState | null = null;
      let targetPlayerDist = Infinity;
      state.players.forEach((p) => {
        if (!p.alive) return;
        const d = Math.hypot(p.x - zom.x, p.z - zom.z);
        if (d < targetPlayerDist) {
          targetPlayerDist = d;
          targetPlayer = p;
        }
      });

      let targetAlly: AllySoldierState | null = null;
      let targetAllyDist = Infinity;
      state.allySoldiers.forEach((a) => {
        if (a.hp <= 0 || a.aiState === 'DEAD' || a.vehicleId) return;
        const d = Math.hypot(a.x - zom.x, a.z - zom.z);
        if (d < targetAllyDist) {
          targetAllyDist = d;
          targetAlly = a;
        }
      });

      const foundPlayer = targetPlayer as PlayerState | null;
      const foundAlly = targetAlly as AllySoldierState | null;
      const nearestDefenderDist = Math.min(targetPlayerDist, targetAllyDist);
      if (nearestDefenderDist <= cfg.detectRadiusM) {
        meta.alerted = true;
      }

      if (!meta.alerted) {
        // Calm district patrol around infected zone until scouted/noise
        meta.patrolAngle = (meta.patrolAngle + dt * 0.55) % (Math.PI * 2);
        const destX = meta.homeX + Math.cos(meta.patrolAngle) * 5.2;
        const destZ = meta.homeZ + Math.sin(meta.patrolAngle) * 5.2;
        const dx = destX - zom.x;
        const dz = destZ - zom.z;
        const len = Math.hypot(dx, dz);
        const patrolSpeed = cfg.speedMps * 0.38;
        if (len > 0.25) {
          zom.x = Math.max(-boundsX, Math.min(boundsX, zom.x + (dx / len) * patrolSpeed * dt));
          zom.z = Math.max(-boundsZ, Math.min(boundsZ, zom.z + (dz / len) * patrolSpeed * dt));
          zom.y = sampleMapWalkableHeight(state.mapId, zom.x, zom.z);
          zom.yaw = Math.atan2(dx, dz);
          zom.speedMps = patrolSpeed;
        } else {
          zom.speedMps = 0;
        }
        zom.aiState = 'PATROL';
        return;
      }

      // Engage closest foot AI soldier if nearer than human player
      if (foundAlly && targetAllyDist < targetPlayerDist) {
        const dx = foundAlly.x - zom.x;
        const dz = foundAlly.z - zom.z;
        const dist = Math.max(0.001, Math.hypot(dx, dz));
        zom.yaw = Math.atan2(dx, dz);

        if (dist <= cfg.attackRangeM) {
          zom.aiState = 'ATTACK';
          zom.speedMps = 0;
          if (meta.attackCooldownSec <= 0) {
            meta.attackCooldownSec = cfg.attackCooldownSec;
            foundAlly.hp = Math.max(0, foundAlly.hp - cfg.attackDamage);
            if (foundAlly.hp <= 0) {
              foundAlly.aiState = 'DEAD';
              foundAlly.isFiring = false;
            }
          }
          return;
        }
        zom.aiState = 'HUNT';
        zom.speedMps = cfg.speedMps;
        const stepDist = Math.min(dist, cfg.speedMps * dt);
        zom.x = Math.max(-boundsX, Math.min(boundsX, zom.x + (dx / dist) * stepDist));
        zom.z = Math.max(-boundsZ, Math.min(boundsZ, zom.z + (dz / dist) * stepDist));
        zom.y = sampleMapWalkableHeight(state.mapId, zom.x, zom.z);
        return;
      }

      // In City 1 HOLDOUT_DEFENSE, if zombies are close to the Holdout Sanctuary and no player is right next to them, assault the perimeter!
      if (state.zombieMissionStyle === 'HOLDOUT_DEFENSE' && targetPlayerDist > 16) {
        const sDx = stage.safeZonePos[0] - zom.x;
        const sDz = stage.safeZonePos[1] - zom.z;
        const sDist = Math.max(0.001, Math.hypot(sDx, sDz));
        if (sDist <= 12.5) {
          zom.yaw = Math.atan2(sDx, sDz);
          zom.aiState = 'ATTACK';
          zom.speedMps = 0;
          if (meta.attackCooldownSec <= 0) {
            meta.attackCooldownSec = cfg.attackCooldownSec;
            state.holdoutHp = Math.max(0, state.holdoutHp - Math.round(cfg.attackDamage * 0.7));
            if (state.holdoutHp <= 0 && !this.failedNotified) {
              this.failedNotified = true;
              state.zombiePhase = 'FAILED';
              callbacks.onHoldoutFailed?.();
            }
          }
          return;
        }
        if (sDist < targetPlayerDist) {
          zom.yaw = Math.atan2(sDx, sDz);
          zom.aiState = 'HUNT';
          zom.speedMps = cfg.speedMps;
          const stepDist = Math.min(sDist, cfg.speedMps * dt);
          zom.x = Math.max(-boundsX, Math.min(boundsX, zom.x + (sDx / sDist) * stepDist));
          zom.z = Math.max(-boundsZ, Math.min(boundsZ, zom.z + (sDz / sDist) * stepDist));
          zom.y = sampleMapWalkableHeight(state.mapId, zom.x, zom.z);
          return;
        }
      }

      // Check if attacking a player directly
      if (foundPlayer) {
        const dx = foundPlayer.x - zom.x;
        const dz = foundPlayer.z - zom.z;
        const dist = Math.max(0.001, Math.hypot(dx, dz));
        zom.yaw = Math.atan2(dx, dz);

        if (dist <= cfg.attackRangeM) {
          zom.aiState = 'ATTACK';
          zom.speedMps = 0;
          if (meta.attackCooldownSec <= 0 && foundPlayer.spawnProtectSec <= 0) {
            meta.attackCooldownSec = cfg.attackCooldownSec;
            const nextHp = Math.max(0, foundPlayer.hp - cfg.attackDamage);
            foundPlayer.hp = nextHp;
            foundPlayer.isHealing = false;
            foundPlayer.healProgress = 0;
            callbacks.onPlayerDamagedByZombie?.(foundPlayer, zom.zombieId, {
              x: zom.x,
              y: zom.y + 1.4,
              z: zom.z,
            });
            if (nextHp <= 0) {
              foundPlayer.alive = false;
              foundPlayer.deaths += 1;
              foundPlayer.respawnTimerSec = SIMULATION_CONSTANTS.RESPAWN_DELAY_SEC;
            }
          }
          return;
        }

        zom.aiState = 'HUNT';
        zom.speedMps = cfg.speedMps;
        const stepDist = Math.min(dist, cfg.speedMps * dt);
        zom.x = Math.max(-boundsX, Math.min(boundsX, zom.x + (dx / dist) * stepDist));
        zom.z = Math.max(-boundsZ, Math.min(boundsZ, zom.z + (dz / dist) * stepDist));
        zom.y = sampleMapWalkableHeight(state.mapId, zom.x, zom.z);
      }
    });

    for (const id of toDelete) {
      state.zombies.delete(id);
      this.meta.delete(id);
    }

    // 3b. Step Allied Soldier Battalion (Truck Boarding / Convoy Fire / Tactical Follow & Holdout Defense)
    let alliesAliveCount = 0;
    let alliesSeatedCount = 0;
    let commander: PlayerState | null = state.players.get(state.hostPlayerId) ?? null;
    if (!commander || !commander.alive) {
      commander = null;
      state.players.forEach((p) => {
        if (!commander && p.alive) commander = p;
      });
    }
    const leadPlayer = commander as PlayerState | null;

    state.allySoldiers.forEach((ally) => {
      if (ally.hp <= 0 || ally.aiState === 'DEAD') {
        ally.isFiring = false;
        return;
      }
      alliesAliveCount++;
      const aMeta = this.allyMeta.get(ally.allyId);
      if (!aMeta) return;
      aMeta.fireCooldownSec = Math.max(0, aMeta.fireCooldownSec - dt);
      ally.isFiring = false;

      // Nearest alive zombie in firing range
      const effRange = ally.vehicleId ? Math.min(30, aMeta.fireRangeM) : aMeta.fireRangeM;
      let bestZom: ZombieState | null = null;
      let bestZomDist = effRange;
      state.zombies.forEach((z) => {
        if (z.aiState === 'DEAD') return;
        const d = Math.hypot(z.x - ally.x, z.z - ally.z);
        if (d < bestZomDist) {
          bestZomDist = d;
          bestZom = z;
        }
      });

      if (ally.vehicleId) {
        alliesSeatedCount++;
        ally.aiState = 'SEATED';
        // Soldiers seated in open Military Truck beds can still fire suppressive bursts at nearby zombies!
        const targetZ = bestZom as ZombieState | null;
        if (targetZ && aMeta.fireCooldownSec <= 0) {
          aMeta.fireCooldownSec = aMeta.baseCooldownSec * 1.45;
          ally.isFiring = true;
          this.applyAllyDamageToZombie(state, ally, targetZ, aMeta.fireDamage * 0.75, callbacks);
        }
        return;
      }

      if (state.allySquadOrder === 'LOAD_TRUCKS' && vehicleSystem) {
        const truck = vehicleSystem.findNearestOpenTruckForAlly(
          state,
          ally.x,
          ally.z,
          leadPlayer?.vehicleId || undefined
        );
        if (truck) {
          const dx = truck.x - ally.x;
          const dz = truck.z - ally.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= 6.5 && vehicleSystem.boardAllyIntoVehicle(state, ally, truck.vehicleId)) {
            alliesSeatedCount++;
            return;
          }
          if (dist > 0.2) {
            const sprintSpd = 6.6;
            const step = Math.min(dist, sprintSpd * dt);
            ally.x = Math.max(-boundsX, Math.min(boundsX, ally.x + (dx / dist) * step));
            ally.z = Math.max(-boundsZ, Math.min(boundsZ, ally.z + (dz / dist) * step));
            ally.y = sampleMapWalkableHeight(state.mapId, ally.x, ally.z);
            ally.yaw = Math.atan2(dx, dz);
            ally.aiState = 'BOARDING';
            return;
          }
        }
      }

      // Engage nearby zombies with authoritative gunfire
      const targetZ = bestZom as ZombieState | null;
      if (targetZ) {
        ally.yaw = Math.atan2(targetZ.x - ally.x, targetZ.z - ally.z);
        ally.aiState = 'COMBAT';
        if (aMeta.fireCooldownSec <= 0) {
          aMeta.fireCooldownSec = aMeta.baseCooldownSec;
          ally.isFiring = true;
          this.applyAllyDamageToZombie(state, ally, targetZ, aMeta.fireDamage, callbacks);
        }
        // Backpedal slightly if zombie gets dangerously close
        if (bestZomDist < 5.5) {
          const bx = ally.x - targetZ.x;
          const bz = ally.z - targetZ.z;
          const bl = Math.max(0.01, Math.hypot(bx, bz));
          ally.x = Math.max(-boundsX, Math.min(boundsX, ally.x + (bx / bl) * 2.6 * dt));
          ally.z = Math.max(-boundsZ, Math.min(boundsZ, ally.z + (bz / bl) * 2.6 * dt));
          ally.y = sampleMapWalkableHeight(state.mapId, ally.x, ally.z);
        }
        return;
      }

      // Move in clean tactical formation around Holdout Sanctuary or Commander
      const anchorX =
        state.allySquadOrder === 'DEFEND_HOLDOUT' || !leadPlayer ? stage.safeZonePos[0] : leadPlayer.x;
      const anchorZ =
        state.allySquadOrder === 'DEFEND_HOLDOUT' || !leadPlayer ? stage.safeZonePos[1] : leadPlayer.z;
      const ring = Math.floor(aMeta.formationIdx / 8);
      const ang = ((aMeta.formationIdx % 8) / 8) * Math.PI * 2 + ring * 0.4;
      const rad = (state.allySquadOrder === 'DEFEND_HOLDOUT' ? 10.0 : 5.5) + ring * 3.4;
      const slotX = Math.max(-boundsX, Math.min(boundsX, anchorX + Math.cos(ang) * rad));
      const slotZ = Math.max(-boundsZ, Math.min(boundsZ, anchorZ + Math.sin(ang) * rad));
      const dx = slotX - ally.x;
      const dz = slotZ - ally.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.6) {
        const moveSpd = dist > 14 ? 6.5 : 4.6;
        const step = Math.min(dist, moveSpd * dt);
        ally.x = Math.max(-boundsX, Math.min(boundsX, ally.x + (dx / dist) * step));
        ally.z = Math.max(-boundsZ, Math.min(boundsZ, ally.z + (dz / dist) * step));
        ally.y = sampleMapWalkableHeight(state.mapId, ally.x, ally.z);
        ally.yaw = Math.atan2(dx, dz);
      }
      ally.aiState = state.allySquadOrder === 'DEFEND_HOLDOUT' ? 'DEFEND' : 'FOLLOW';
    });
    state.alliesAlive = alliesAliveCount;
    state.alliesSeated = alliesSeatedCount;

    // 4. Step Civilians (FOLLOWING moves safely behind rescuer; reaching Safe Zone rescues!)
    let savedCount = 0;
    state.civilians.forEach((civ) => {
      if (civ.aiState === 'SAFE') {
        savedCount++;
        return;
      }
      if (civ.aiState !== 'FOLLOWING') return;

      const safeDist = Math.hypot(stage.safeZonePos[0] - civ.x, stage.safeZonePos[1] - civ.z);
      if (safeDist <= 15) {
        civ.aiState = 'SAFE';
        savedCount++;
        const rescuer = state.players.get(civ.escortPlayerId);
        if (rescuer) {
          rescuer.score += 100;
          rescuer.hp = Math.min(rescuer.maxHp, rescuer.hp + 25);
          rescuer.medkits = Math.min(HEAL_CONSTANTS.MAX_MEDKITS, rescuer.medkits + 1);
          callbacks.onCivilianSaved?.(civ.civilianId, rescuer.playerId);
        }
        return;
      }

      const escort = state.players.get(civ.escortPlayerId);
      if (!escort || !escort.alive) {
        civ.aiState = 'SHELTERING';
        civ.escortPlayerId = '';
        return;
      }

      const dx = escort.x - civ.x;
      const dz = escort.z - civ.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 3.2) {
        const moveSpeed = Math.min(5.1, dist * 1.4);
        civ.x = Math.max(-boundsX, Math.min(boundsX, civ.x + (dx / dist) * moveSpeed * dt));
        civ.z = Math.max(-boundsZ, Math.min(boundsZ, civ.z + (dz / dist) * moveSpeed * dt));
        civ.y = sampleMapWalkableHeight(state.mapId, civ.x, civ.z);
        civ.yaw = Math.atan2(dx, dz);
      }
    });
    state.civiliansSaved = savedCount;

    // 5. Check City Liberation Completion!
    if (
      !this.liberatedNotified &&
      state.reconCompleted >= state.reconTotal &&
      state.zombieWave >= 3 &&
      aliveZombies === 0 &&
      this.queuedWaves.length === 0
    ) {
      this.liberatedNotified = true;
      // Evacuate all surviving sheltered/following civilians once the whole city is cleared
      let finalSaved = 0;
      state.civilians.forEach((civ) => {
        if (civ.aiState !== 'DEAD') {
          civ.aiState = 'SAFE';
          finalSaved++;
        }
      });
      state.civiliansSaved = finalSaved;
      state.zombiePhase = 'LIBERATED';

      const existing = state.liberatedCitiesCsv
        ? state.liberatedCitiesCsv.split(',').filter(Boolean)
        : [];
      if (!existing.includes(state.mapId)) {
        existing.push(state.mapId);
      }
      state.liberatedCitiesCsv = existing.join(',');
      callbacks.onCityLiberated?.(state.mapId);
    }
  }
}
