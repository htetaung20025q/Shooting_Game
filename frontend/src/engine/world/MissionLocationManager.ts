import * as THREE from 'three';
import type {
  FactionId,
  MinimapEntity,
  MissionDifficulty,
  ObjectiveMarker,
  OpenWorldMissionId,
  RegionId,
  SoldierRole,
  TacticalMapWaypoint,
  TacticalNavigationState,
} from '../../contracts/game.contracts';
import type { SpatialAudioEngine } from '../audio/SpatialAudioEngine';
import type { TacticalMapDefinition } from '../map/MapTypes';
import { ConvoyController } from '../mission/ConvoyController';
import {
  type CombatTargetCandidate,
  EnemyAIController,
  type MissionEnemyUnit,
} from '../mission/EnemyAIController';
import type { MissionConvoyVehicleSpec, MissionEnemySpawnSpec } from '../mission/MissionDefinition';
import type { MissionEventSystem } from '../mission/MissionEventSystem';
import { computeBearingDeg } from '../mission/MissionNavigationGuide';
import type { SquadManager } from '../mission/SquadManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { MapRenderer } from '../renderer/MapRenderer';
import type { PassengerSystem } from '../vehicle/PassengerSystem';
import { getVehicleDescriptor } from '../vehicle/VehicleConfig';
import { evaluateVehicleCoverForTarget } from '../vehicle/VehicleCoverSystem';
import type { DrivableVehicleRuntime, VehicleManager } from '../vehicle/VehicleManager';
import {
  OPEN_WORLD_BRIDGES,
  sampleOpenWorldRiverCenterX,
  sampleOpenWorldTriangleWalkableHeight,
  sampleOpenWorldWalkableHeight,
} from './OpenWorldHeightfield';
import type { OpenWorldMissionSpec, WorldManager } from './WorldManager';

export interface OpenWorldMissionOutcome {
  readonly missionId: OpenWorldMissionId;
  readonly codeName: string;
  readonly title: string;
  readonly titleMm: string;
  readonly difficulty: MissionDifficulty;
  readonly durationSec: number;
  readonly kills: number;
  readonly headshots: number;
  readonly vehiclesDestroyed: number;
  readonly xpAwarded: number;
  readonly creditsAwarded: number;
  readonly newlyUnlockedRegions: readonly RegionId[];
  readonly nextMissionId: OpenWorldMissionId | null;
}

export interface OpenWorldMissionHudState {
  readonly missionId: OpenWorldMissionId;
  readonly codeName: string;
  readonly title: string;
  readonly titleMm: string;
  readonly category: OpenWorldMissionSpec['category'];
  readonly stage: WorldManager['journeyStage'];
  readonly arrivedAtLocation: boolean;
  readonly distanceToObjectiveMeters: number;
  readonly enemiesAlive: number;
  readonly enemiesTotal: number;
  readonly convoyAlive: number;
  readonly convoyTotal: number;
  readonly captureProgressPct: number;
  readonly rescueProgressPct: number;
  readonly needsCapture: boolean;
  readonly needsRescue: boolean;
  readonly canRescueNow: boolean;
  readonly outcome: OpenWorldMissionOutcome | null;
}

/**
 * Orchestrates Location-Based Open-World Missions & the Playable Journey Flow:
 * BRIEFING -> VEHICLE STAGING & SQUAD BOARDING -> GPS DRIVE -> ARRIVAL & DISEMBARK -> COMBAT -> REWARDS & UNLOCKS.
 */
export class MissionLocationManager {
  public readonly enemyAI: EnemyAIController;
  public readonly convoy: ConvoyController;
  public activeMission: OpenWorldMissionSpec | null = null;
  public difficulty: MissionDifficulty = 'VETERAN';
  public enemyFaction: FactionId = 'EAO';
  public elapsedSec = 0;
  public killsCount = 0;
  public headshotsCount = 0;
  public vehiclesDestroyedCount = 0;

  public arrivedAtTarget = false;
  public captureProgress = 0;
  public rescueProgress = 0;
  public activeWaypointIdx = 0;
  public completedOutcome: OpenWorldMissionOutcome | null = null;

  private beaconGroup: THREE.Group | null = null;
  private zoneRingMesh: THREE.Mesh | null = null;

  public constructor(
    assets: AssetRegistry,
    private readonly sceneRoot: THREE.Group,
    private readonly events: MissionEventSystem
  ) {
    this.enemyAI = new EnemyAIController(assets, sceneRoot, events);
    this.enemyAI.setTerrainSamplers(
      sampleOpenWorldWalkableHeight,
      sampleOpenWorldRiverCenterX,
      OPEN_WORLD_BRIDGES.map((b) => b.z)
    );
    this.convoy = new ConvoyController(assets, sceneRoot, events);
    this.convoy.setTerrainSampler(sampleOpenWorldWalkableHeight);
  }

  public clearRuntime(): void {
    this.activeMission = null;
    this.arrivedAtTarget = false;
    this.captureProgress = 0;
    this.rescueProgress = 0;
    this.activeWaypointIdx = 0;
    this.elapsedSec = 0;
    this.killsCount = 0;
    this.headshotsCount = 0;
    this.vehiclesDestroyedCount = 0;
    this.completedOutcome = null;
    this.enemyAI.clearAll();
    this.convoy.clearAll();
    if (this.beaconGroup) {
      this.sceneRoot.remove(this.beaconGroup);
      this.beaconGroup = null;
    }
    this.zoneRingMesh = null;
  }

  public startMissionJourney(
    missionId: OpenWorldMissionId,
    playerFaction: FactionId,
    difficulty: MissionDifficulty,
    worldManager: WorldManager,
    vehicleManager: VehicleManager,
    squadManager: SquadManager,
    passengerSystem: PassengerSystem
  ): {
    readonly playerPos: readonly [number, number, number];
    readonly playerYaw: number;
    readonly vehicle: DrivableVehicleRuntime;
    readonly spec: OpenWorldMissionSpec;
  } {
    this.clearRuntime();
    const isCustomBattle = missionId === 'ow_custom_battle';
    const spec = worldManager.getMissionById(missionId);
    if (!isCustomBattle) {
      worldManager.selectedMissionId = spec.id;
      worldManager.selectedRegionId = spec.regionId;
    }
    this.activeMission = spec;
    this.difficulty = difficulty;
    this.enemyFaction = playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';

    this.enemyAI.configureDifficulty(difficulty);
    passengerSystem.clear();
    vehicleManager.clearAll();
    squadManager.clearSquad();

    // 1. Spawn Lead Vehicle + Overflow AI Escort Convoy Vehicles + Player & Allies (up to 30 allies)
    const startReg = worldManager.regions.getRegion(spec.startBaseRegion);
    const [padX, padZ, padYaw] = startReg.vehicleStagingPad;
    const vehDesc = getVehicleDescriptor(worldManager.selectedVehicleId);
    const seatsPerVeh = Math.max(1, vehDesc.seats.length);
    const allyTotal = isCustomBattle ? worldManager.customAllyCount : 4;
    const aiCompanionCount = Math.max(0, allyTotal - 1);
    const vehiclesRequired = Math.max(1, Math.ceil((aiCompanionCount + 1) / seatsPerVeh));

    const sinYaw = Math.sin(padYaw);
    const cosYaw = Math.cos(padYaw);
    const stagedVehicles: DrivableVehicleRuntime[] = [];

    for (let vIdx = 0; vIdx < vehiclesRequired; vIdx++) {
      // Back spacing along +Z local tail (+sin(yaw), +cos(yaw)) keeps convoy neatly lined behind lead truck
      const backDist = vIdx * 12.8;
      const vx = padX + sinYaw * backDist;
      const vz = padZ + cosYaw * backDist;
      const vy = sampleOpenWorldTriangleWalkableHeight(vx, vz);
      const veh = vehicleManager.spawnVehicle({
        id: `ow_mission_veh_${spec.id}_${vIdx}`,
        typeId: worldManager.selectedVehicleId,
        faction: worldManager.selectedVehicleId === 'military_truck' ? 'TATMADAW' : playerFaction,
        hasCanopy: worldManager.selectedTruckCanopy,
        convoyRole: vIdx === 0 ? 'PLAYER_LEAD' : 'AI_ESCORT',
        convoyOrderIndex: vIdx,
        pos: [vx, vy, vz],
        yaw: padYaw,
      });
      stagedVehicles.push(veh);
    }
    const vehicle = stagedVehicles[0];

    const pX = padX - cosYaw * 3.4;
    const pZ = padZ + sinYaw * 3.4;
    const pY = sampleOpenWorldWalkableHeight(pX, pZ) + 0.25;

    squadManager.spawnSquad(
      aiCompanionCount,
      playerFaction,
      { x: pX, z: pZ, yaw: padYaw },
      sampleOpenWorldWalkableHeight,
      (idx) => {
        // Place overflow soldiers beside the specific truck whose seat they occupy
        const vehIdx =
          idx < seatsPerVeh - 1 ? 0 : 1 + Math.floor((idx - (seatsPerVeh - 1)) / seatsPerVeh);
        const ownerVeh = stagedVehicles[Math.min(vehIdx, stagedVehicles.length - 1)] ?? vehicle;
        const sideSign = idx % 2 === 0 ? -1 : 1;
        const lat = 2.8 + (idx % 3) * 0.6;
        const back = -1.2 + (idx % 4) * 1.1;
        return {
          x: ownerVeh.physics.pos.x + cosYaw * sideSign * lat + sinYaw * back,
          z: ownerVeh.physics.pos.z - sinYaw * sideSign * lat + cosYaw * back,
        };
      }
    );

    // 2. Spawn Destination Flare Ring & Tactical Garrison (across custom enemy pins if CUSTOM mode)
    this.buildObjectiveBeacon(spec);
    this.spawnMissionGarrisonAndConvoy(
      spec,
      isCustomBattle ? worldManager.customEnemyPins : undefined
    );

    // Start Journey in BOARDING_SQUAD stage (waiting for player [E] drive & convoy rollout!)
    worldManager.setJourneyStage('BOARDING_SQUAD');
    this.events.emit('MISSION_NOTIFICATION', {
      title:
        vehiclesRequired > 1
          ? `${spec.codeName} // ${vehiclesRequired}-VEHICLE CONVOY STAGED (${allyTotal} ALLIES)`
          : `${spec.codeName} // VEHICLE STAGED`,
      subtitle:
        vehiclesRequired > 1
          ? 'PRESS [E] TO LEAD CONVOY — ESCORT TRUCKS WILL TRANSPORT OVERFLOW SOLDIERS'
          : 'PRESS [E] TO DRIVE & TRANSPORT YOUR SQUAD TO THE OBJECTIVE',
      tone: 'info',
    });

    return {
      playerPos: [pX, pY, pZ],
      playerYaw: padYaw - 1.15,
      vehicle,
      spec,
    };
  }

  private buildObjectiveBeacon(spec: OpenWorldMissionSpec): void {
    const [tx, tz] = spec.missionLocation;
    const ty = sampleOpenWorldWalkableHeight(tx, tz);
    const group = new THREE.Group();
    group.position.set(tx, ty, tz);

    const ringGeo = new THREE.RingGeometry(
      Math.max(4, spec.arrivalRadiusMeters * 0.45),
      Math.max(4.7, spec.arrivalRadiusMeters * 0.45 + 0.8),
      40
    );
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe69d24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.18;
    group.add(ring);
    this.zoneRingMesh = ring;

    const beamGeo = new THREE.CylinderGeometry(0.32, 0.75, 42, 12, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xe69d24,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 21;
    group.add(beam);

    this.sceneRoot.add(group);
    this.beaconGroup = group;
  }

  private spawnMissionGarrisonAndConvoy(
    spec: OpenWorldMissionSpec,
    customPins?: ReadonlyArray<readonly [number, number]>
  ): void {
    const pins =
      customPins && customPins.length > 0 ? customPins : ([spec.missionLocation] as const);
    const [tx, tz] = pins[0];
    const enemySpecs: MissionEnemySpawnSpec[] = [];
    const roles: readonly SoldierRole[] =
      this.enemyFaction === 'EAO'
        ? ['RIFLEMAN', 'HEAVY', 'SUPPORT', 'SQUAD_LEADER', 'AIR_FORCE']
        : ['RIFLEMAN', 'HEAVY', 'SUPPORT', 'SQUAD_LEADER'];

    for (let i = 0; i < spec.enemyCount; i++) {
      const pocket = pins[i % pins.length];
      const countInPocket = Math.ceil(spec.enemyCount / pins.length);
      const localIdx = Math.floor(i / pins.length);
      const angle = (localIdx / Math.max(1, countInPocket)) * Math.PI * 2;
      const tier = Math.floor(localIdx / 8);
      const isSniperMission = spec.category === 'SNIPER_OVERWATCH';
      const isVipMission = spec.category === 'VIP_ASSASSINATION';
      const ringRadius = isSniperMission
        ? 28.0 + tier * 16.0 + (localIdx % 4) * 8.0
        : 7.5 + tier * 5.5 + (localIdx % 3) * 2.8;
      const sniperShiftX = isSniperMission && spec.regionId === 'MOUNTAIN' ? 12 : isSniperMission ? -46 : 0;
      const sniperShiftZ = isSniperMission && spec.regionId === 'MOUNTAIN' ? -38 : 0;
      const sx = pocket[0] + sniperShiftX + Math.cos(angle) * ringRadius;
      const sz = pocket[1] + sniperShiftZ + Math.sin(angle) * ringRadius;
      const isHvt = (isVipMission || isSniperMission) && i === 0;
      const isSniperUnit = isSniperMission && i > 0 && i % 3 === 0;
      enemySpecs.push({
        x: sx,
        z: sz,
        yaw: angle + Math.PI,
        role: isHvt ? 'SQUAD_LEADER' : roles[i % roles.length],
        patrolRadius: isHvt ? 4.5 : 6.5 + (i % 3) * 2.5,
        sectorTag: spec.regionId,
        isHvt,
        isSniper: isSniperUnit,
        customCallsign: isHvt ? 'VIP-COMMANDER [HVT]' : isSniperUnit ? `SNIPER-SPOTTER-${i}` : undefined,
        hpMultiplier: isHvt ? 1.55 : 1.0,
      });
    }
    this.enemyAI.spawnEnemies(enemySpecs, this.enemyFaction);

    if (spec.convoyVehicleCount > 0) {
      const convoySpecs: MissionConvoyVehicleSpec[] = [];
      const wps = spec.routeWaypoints;
      const startPt =
        spec.convoyApproachOrigin ?? (wps.length >= 2 ? wps[wps.length - 2] : [tx + 34, tz - 26]);
      const isVipConvoy = spec.category === 'VIP_ASSASSINATION';
      for (let vIdx = 0; vIdx < spec.convoyVehicleCount; vIdx++) {
        const offsetAngle = isVipConvoy ? 0 : (vIdx - (spec.convoyVehicleCount - 1) * 0.5) * 0.32;
        const dx = startPt[0] - tx;
        const dz = startPt[1] - tz;
        const len = Math.max(1, Math.hypot(dx, dz));
        const distBack = isVipConvoy ? 95 + vIdx * 18 : 16 + vIdx * 11;
        const ux = (dx / len) * distBack;
        const uz = (dz / len) * distBack;
        const vx = tx + ux * Math.cos(offsetAngle) - uz * Math.sin(offsetAngle);
        const vz = tz + ux * Math.sin(offsetAngle) + uz * Math.cos(offsetAngle);
        const kind: MissionConvoyVehicleSpec['kind'] =
          isVipConvoy && vIdx === 1 ? 'COMMAND_SUV' : vIdx % 2 === 1 ? 'APC' : 'TRUCK';
        convoySpecs.push({
          id: `ow_convoy_${spec.id}_${vIdx + 1}`,
          kind,
          callsign:
            kind === 'COMMAND_SUV'
              ? 'VIP COMMANDER SUV [HVT]'
              : `HOSTILE-${kind}-${vIdx + 1}`,
          maxHp: kind === 'COMMAND_SUV' ? 280 : kind === 'APC' ? 420 : 320,
          speedMps: isVipConvoy ? 7.4 : spec.category === 'HIGHWAY_OPERATIONS' ? 6.8 : 4.2,
          startDelaySec: (isVipConvoy ? 5.5 : 1.5) + vIdx * 2.2,
          waypoints: isVipConvoy
            ? [
                [vx, vz],
                [tx + (dx / len) * 28, tz + (dz / len) * 28],
                [tx, tz],
                [tx - (dx / len) * 26, tz - (dz / len) * 26],
              ]
            : [
                [vx, vz],
                [tx + (vIdx - 0.5) * 8, tz + (vIdx - 0.5) * 6],
                [tx - ux * 0.4, tz - uz * 0.4],
              ],
        });
      }
      this.convoy.spawnConvoy(convoySpecs);
    }
  }

  public isZoneCaptureCategory(cat: OpenWorldMissionSpec['category']): boolean {
    return (
      cat === 'CAMP_CAPTURE' ||
      cat === 'RIVER_CROSSING' ||
      cat === 'MOUNTAIN_OPERATIONS'
    );
  }

  public step(
    dt: number,
    playerFeetPos: THREE.Vector3,
    playerYaw: number,
    playerCrouched: boolean,
    playerAlive: boolean,
    interactHeld: boolean,
    playerFaction: FactionId,
    vehicleManager: VehicleManager,
    squadManager: SquadManager,
    passengerSystem: PassengerSystem,
    worldManager: WorldManager,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld,
    audio: SpatialAudioEngine,
    mapRenderer: MapRenderer,
    onDamagePlayer: (
      dmg: number,
      attackerPos: THREE.Vector3,
      callsign: string,
      faction: FactionId
    ) => void,
    onEnemyKilledBySquad: (enemy: MissionEnemyUnit, killerCallsign: string) => void,
    onLaunchRocket: (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      faction: FactionId,
      callsign: string,
      weaponId?: 'rpg7_launcher' | 'm79_launcher'
    ) => void
  ): { readonly missionCompletedNow: boolean } {
    if (!this.activeMission || this.completedOutcome) {
      return { missionCompletedNow: false };
    }

    const spec = this.activeMission;
    this.elapsedSec += dt;

    // 1. GPS Waypoint Progression
    if (this.activeWaypointIdx < spec.routeWaypoints.length) {
      const [wx, wz] = spec.routeWaypoints[this.activeWaypointIdx];
      if (Math.hypot(playerFeetPos.x - wx, playerFeetPos.z - wz) <= 28.0) {
        this.activeWaypointIdx++;
      }
    }

    const activePlayerVeh = vehicleManager.getPlayerVehicle();
    if (worldManager.journeyStage === 'BOARDING_SQUAD' && activePlayerVeh) {
      worldManager.setJourneyStage('DRIVING_TO_MISSION');
    }

    // 2. Arrival Detection & Automatic Squad Disembarkation
    const distToObj = Math.hypot(
      playerFeetPos.x - spec.missionLocation[0],
      playerFeetPos.z - spec.missionLocation[1]
    );
    if (!this.arrivedAtTarget && distToObj <= spec.arrivalRadiusMeters) {
      this.arrivedAtTarget = true;
      worldManager.setJourneyStage('MISSION_COMBAT');
      this.events.emit('MISSION_NOTIFICATION', {
        title: `ARRIVED AT ${spec.codeName}`,
        subtitle: 'ENGAGE HOSTILES & COMPLETE LOCATION OBJECTIVES',
        tone: 'warning',
      });
    }

    // Hold escort rollout briefly while troops finish climbing aboard, resume once seated
    const convoyVehs = vehicleManager.getConvoyVehicles();
    vehicleManager.setConvoyHaltedForBoarding(
      passengerSystem.hasAnyBoardingInProgress(convoyVehs)
    );

    // Once arrived inside mission zone, halt convoy & dismount ALL vehicles automatically when lead slows or exits
    if (
      this.arrivedAtTarget &&
      activePlayerVeh &&
      Math.abs(activePlayerVeh.physics.forwardSpeedMps) < 8.5 &&
      passengerSystem.hasAnyConvoyPassengers(convoyVehs)
    ) {
      vehicleManager.setConvoyFollowEnabled(false);
      passengerSystem.orderDisembarkConvoy(
        convoyVehs,
        squadManager.members,
        sampleOpenWorldWalkableHeight
      );
      this.events.emit('MISSION_NOTIFICATION', {
        title:
          convoyVehs.length > 1
            ? `CONVOY HALTED (${convoyVehs.length} VEHICLES) — ALL TROOPS DEPLOYING`
            : 'SQUAD DISEMBARKED AT OBJECTIVE',
        tone: 'info',
      });
    }

    // 3. Step Combat AI (enemies + companion squad + mission convoy + OBB vehicle cover)
    const vehicleCoverTargets = [
      ...vehicleManager.getCoverTargets(),
      ...this.convoy.getCoverTargets(),
    ];
    const targets: CombatTargetCandidate[] = [];
    if (playerAlive) {
      targets.push({
        id: 'PLAYER',
        kind: 'PLAYER',
        feetPos: playerFeetPos.clone(),
        eyePos: new THREE.Vector3(playerFeetPos.x, playerFeetPos.y + 1.52, playerFeetPos.z),
        crouched: playerCrouched,
      });
    }
    for (const sm of squadManager.members) {
      if (!sm.alive) continue;
      targets.push({
        id: sm.id,
        kind: 'ALLY_SQUAD',
        feetPos: sm.pos.clone(),
        eyePos: new THREE.Vector3(sm.pos.x, sm.pos.y + 1.52, sm.pos.z),
        crouched: sm.crouched,
      });
    }

    this.enemyAI.update(
      dt,
      targets,
      physics,
      audio,
      mapRenderer,
      (target, damage, attacker) => {
        if (target.kind === 'PLAYER') {
          onDamagePlayer(damage, attacker.pos, attacker.callsign, attacker.faction);
        } else if (target.kind === 'ALLY_SQUAD') {
          const ally = squadManager.members.find((m) => m.id === target.id);
          const allyDmg = ally
            ? Math.max(
                1,
                Math.round(
                  damage *
                    evaluateVehicleCoverForTarget(
                      attacker.pos,
                      ally.pos,
                      ally.crouched,
                      vehicleCoverTargets
                    ).damageMultiplier
                )
              )
            : damage;
          squadManager.applyDamageToMember(target.id, allyDmg);
        }
      },
      onLaunchRocket,
      vehicleCoverTargets
    );

    squadManager.update(
      dt,
      playerFeetPos,
      playerYaw,
      playerCrouched,
      this.enemyAI.units,
      physics,
      audio,
      mapRenderer,
      (enemy, damage, attackerPos, attackerMember) => {
        const res = this.enemyAI.applyDamage(
          enemy,
          damage,
          'TORSO',
          attackerPos,
          mapDef,
          physics
        );
        if (res.fatal) {
          onEnemyKilledBySquad(enemy, attackerMember.callsign);
        }
      },
      onLaunchRocket,
      {
        sampleWalkableHeight: sampleOpenWorldWalkableHeight,
        sampleRiverCenterX: sampleOpenWorldRiverCenterX,
        bridges: OPEN_WORLD_BRIDGES,
        mapDef,
      }
    );

    if (this.arrivedAtTarget || distToObj < 220) {
      this.convoy.update(dt, this.elapsedSec);
    }

    // 4. Objective Evaluation
    const enemyCounts = this.enemyAI.getCounts();
    const convoyAlive = this.convoy.vehicles.filter((v) => !v.destroyed).length;
    const needsCapture = this.isZoneCaptureCategory(spec.category);
    const needsRescue = spec.category === 'VILLAGE_SECURITY';

    if (needsCapture) {
      const playerInside = distToObj <= Math.max(14, spec.arrivalRadiusMeters * 0.55);
      const enemiesInside = this.enemyAI.units.filter(
        (u) =>
          u.fsm.state !== 'DEFEATED' &&
          Math.hypot(u.pos.x - spec.missionLocation[0], u.pos.z - spec.missionLocation[1]) <=
            spec.arrivalRadiusMeters * 0.75
      ).length;

      if (playerAlive && playerInside && enemiesInside === 0) {
        this.captureProgress = Math.min(1, this.captureProgress + dt / 6.0);
      } else if (enemiesInside > 0) {
        this.captureProgress = Math.max(0, this.captureProgress - dt * 0.08);
      }
    }

    if (needsRescue) {
      const nearCivilians = distToObj <= 12.0;
      const canRescue = enemyCounts.alive <= Math.floor(enemyCounts.total * 0.35);
      if (playerAlive && nearCivilians && canRescue && interactHeld) {
        this.rescueProgress = Math.min(1, this.rescueProgress + dt / 2.2);
      }
    }

    if (this.zoneRingMesh && this.zoneRingMesh.material instanceof THREE.MeshBasicMaterial) {
      this.zoneRingMesh.material.color.setHex(
        this.captureProgress >= 1 || (!needsCapture && enemyCounts.alive === 0)
          ? 0x22c55e
          : this.arrivedAtTarget
            ? 0x38bdf8
            : 0xe69d24
      );
    }

    // 5. Check Full Mission Victory Condition
    const allEnemiesDown = enemyCounts.alive === 0;
    const allConvoyDown = spec.convoyVehicleCount === 0 || convoyAlive === 0;
    const zoneDone = !needsCapture || this.captureProgress >= 1;
    const rescueDone = !needsRescue || this.rescueProgress >= 1;

    if (allEnemiesDown && allConvoyDown && zoneDone && rescueDone) {
      const newlyUnlockedRegions = worldManager.recordOpenWorldMissionComplete(spec.id);
      const allMissions = worldManager.getAllMissions();
      const nextMission =
        allMissions.find((m) => !worldManager.isMissionCompleted(m.id) && worldManager.isMissionUnlocked(m.id)) ??
        null;

      const diffMult = this.difficulty === 'ELITE' ? 1.5 : this.difficulty === 'VETERAN' ? 1.2 : 1.0;
      this.completedOutcome = {
        missionId: spec.id,
        codeName: spec.codeName,
        title: spec.title,
        titleMm: spec.titleMm,
        difficulty: this.difficulty,
        durationSec: Math.round(this.elapsedSec),
        kills: this.killsCount,
        headshots: this.headshotsCount,
        vehiclesDestroyed: this.vehiclesDestroyedCount,
        xpAwarded: Math.round(spec.rewards.baseXp * diffMult),
        creditsAwarded: Math.round(spec.rewards.baseCredits * diffMult),
        newlyUnlockedRegions,
        nextMissionId: nextMission?.id ?? null,
      };
      audio.missionAudio.triggerMissionVictorySequence({
        missionId: 'op_01_river_outpost',
        missionType: 'OUTPOST_CAPTURE',
        playerFaction,
      });
      return { missionCompletedNow: true };
    }

    return { missionCompletedNow: false };
  }

  public getNavigationState(
    playerX: number,
    playerZ: number,
    playerMounted: boolean,
    journeyStage: WorldManager['journeyStage']
  ): TacticalNavigationState | null {
    const spec = this.activeMission;
    if (!spec) return null;

    const allPoints = [...spec.routeWaypoints, spec.missionLocation];
    const clampedIdx = Math.min(this.activeWaypointIdx, allPoints.length - 1);
    const [targetX, targetZ] = allPoints[clampedIdx];
    const dist = Math.round(Math.hypot(targetX - playerX, targetZ - playerZ));
    const bearingDeg = computeBearingDeg(playerX, playerZ, targetX, targetZ);

    const stepWaypoints: TacticalMapWaypoint[] = allPoints.map((pt, idx) => ({
      id: `ow_wp_${idx}`,
      stepNumber: idx + 1,
      x: pt[0],
      z: pt[1],
      radiusMeters: idx === allPoints.length - 1 ? spec.arrivalRadiusMeters : 24,
      labelEn: idx === allPoints.length - 1 ? spec.codeName : `ROUTE CHECKPOINT ${idx + 1}`,
      labelMm: idx === allPoints.length - 1 ? spec.titleMm : `လမ်းကြောင်း စစ်ဆေးရေး ${idx + 1}`,
      status:
        idx < clampedIdx ? 'COMPLETED' : idx === clampedIdx ? 'ACTIVE' : 'UPCOMING',
      kind: idx === allPoints.length - 1 ? ('COMBAT' as const) : ('OBJECTIVE' as const),
    }));

    const isBoardingPrompt = journeyStage === 'BOARDING_SQUAD' && !playerMounted;
    const headlineEn = isBoardingPrompt
      ? `PRESS [E] TO DRIVE VEHICLE TO ${spec.codeName}`
      : !this.arrivedAtTarget
        ? `DRIVE TO OBJECTIVE (${Math.round(Math.hypot(spec.missionLocation[0] - playerX, spec.missionLocation[1] - playerZ))}m)`
        : spec.category === 'VILLAGE_SECURITY' && this.rescueProgress < 1
          ? 'CLEAR OCCUPIERS & HOLD [E] TO RESCUE VILLAGERS'
          : this.isZoneCaptureCategory(spec.category)
            ? 'ELIMINATE GARRISON & SECURE OBJECTIVE ZONE'
            : 'ELIMINATE ALL HOSTILE FORCES & VEHICLES';

    const headlineMm = isBoardingPrompt
      ? `${spec.titleMm} သို့ မောင်းနှင်ရန် [E] နှိပ်ပါ`
      : !this.arrivedAtTarget
        ? `စစ်ဆင်ရေးနယ်မြေသို့ မောင်းနှင်ပါ (${Math.round(Math.hypot(spec.missionLocation[0] - playerX, spec.missionLocation[1] - playerZ))}m)`
        : 'ရန်သူများကို ချေမှုန်းပြီး ရည်မှန်းချက်ကို ပြီးမြောက်အောင် ဆောင်ရွက်ပါ';

    return {
      activeStepNumber: clampedIdx + 1,
      totalSteps: allPoints.length,
      headlineEn,
      headlineMm,
      subtextEn: playerMounted
        ? 'FOLLOW ROUTE WAYPOINTS • SQUAD RIDES INSIDE VEHICLE'
        : this.arrivedAtTarget
          ? 'SQUAD DISEMBARKED • COMPLETE MISSION OBJECTIVES'
          : 'MOUNT VEHICLE WITH [E] TO TRANSPORT SQUAD',
      subtextMm: playerMounted
        ? 'GPS လမ်းညွှန်အတိုင်း မောင်းနှင်ပါ — တပ်စိတ်ကားပေါ်လိုက်ပါနေသည်'
        : 'မောင်းနှင်ရန် [E] နှိပ်ပါ',
      targetX,
      targetZ,
      distanceMeters: dist,
      bearingDeg,
      activePathPoints: [[playerX, playerZ], ...allPoints.slice(clampedIdx)],
      stepWaypoints,
    };
  }

  public getObjectiveMarkers(playerFaction: FactionId): ObjectiveMarker[] {
    if (!this.activeMission) return [];
    return [
      {
        id: this.activeMission.id,
        label: this.activeMission.codeName,
        x: this.activeMission.missionLocation[0],
        y: sampleOpenWorldWalkableHeight(
          this.activeMission.missionLocation[0],
          this.activeMission.missionLocation[1]
        ),
        z: this.activeMission.missionLocation[1],
        owner:
          this.captureProgress >= 1
            ? playerFaction
            : 'NEUTRAL',
        captureProgress: this.captureProgress,
      },
    ];
  }

  public getMinimapEntities(squad: SquadManager | null): MinimapEntity[] {
    const out: MinimapEntity[] = [];
    if (squad) out.push(...squad.getMinimapEntities());
    out.push(...this.enemyAI.getMinimapEntities());
    out.push(...this.convoy.getMinimapEntities());
    return out;
  }

  public getHudState(playerFeetPos: THREE.Vector3, worldManager: WorldManager): OpenWorldMissionHudState | null {
    if (!this.activeMission) return null;
    const spec = this.activeMission;
    const enemyCounts = this.enemyAI.getCounts();
    const convoyTotal = this.convoy.vehicles.length;
    const convoyAlive = this.convoy.vehicles.filter((v) => !v.destroyed).length;
    const dist = Math.round(
      Math.hypot(
        playerFeetPos.x - spec.missionLocation[0],
        playerFeetPos.z - spec.missionLocation[1]
      )
    );
    return {
      missionId: spec.id,
      codeName: spec.codeName,
      title: spec.title,
      titleMm: spec.titleMm,
      category: spec.category,
      stage: worldManager.journeyStage,
      arrivedAtLocation: this.arrivedAtTarget,
      distanceToObjectiveMeters: dist,
      enemiesAlive: enemyCounts.alive,
      enemiesTotal: enemyCounts.total,
      convoyAlive,
      convoyTotal,
      captureProgressPct: Math.round(this.captureProgress * 100),
      rescueProgressPct: Math.round(this.rescueProgress * 100),
      needsCapture: this.isZoneCaptureCategory(spec.category),
      needsRescue: spec.category === 'VILLAGE_SECURITY',
      canRescueNow:
        spec.category === 'VILLAGE_SECURITY' &&
        dist <= 12.0 &&
        enemyCounts.alive <= Math.floor(enemyCounts.total * 0.35),
      outcome: this.completedOutcome,
    };
  }

  public notifySoundStimulus(origin: THREE.Vector3, radius: number, faction: FactionId): void {
    this.events.emit('HOSTILE_SHOT_FIRED', {
      origin: [origin.x, origin.y, origin.z],
      soundRadius: radius,
      shooterFaction: faction,
    });
  }

  public notifyExplosion(origin: THREE.Vector3, radius: number, faction: FactionId): void {
    this.events.emit('EXPLOSION_DETONATED', {
      origin: [origin.x, origin.y, origin.z],
      radius,
      attackerFaction: faction,
    });
  }

  public dispose(): void {
    this.clearRuntime();
    this.enemyAI.dispose();
  }
}
