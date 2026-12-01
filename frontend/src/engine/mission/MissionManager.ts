import * as THREE from 'three';
import type {
  AIAlertState,
  FactionId,
  MinimapEntity,
  MissionDifficulty,
  MissionId,
  MissionRating,
  ObjectiveMarker,
  SquadCommand,
  SquadRoleMemberStatus,
  TacticalNavigationState,
} from '../../contracts/game.contracts';
import type { AssetRegistry } from '../renderer/AssetRegistry';
import type { TacticalMapDefinition } from '../map/MapTypes';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { SpatialAudioEngine } from '../audio/SpatialAudioEngine';
import type { MapRenderer } from '../renderer/MapRenderer';
import { CaptureZoneManager, type CaptureZoneState } from './CaptureZoneManager';
import { ConvoyController } from './ConvoyController';
import {
  EnemyAIController,
  type CombatTargetCandidate,
  type MissionEnemyUnit,
} from './EnemyAIController';
import {
  getMissionDefinitionById,
  type MissionDefinition,
} from './MissionDefinition';
import { MissionEventSystem } from './MissionEventSystem';
import { buildMissionNavigationState } from './MissionNavigationGuide';
import { MissionProgressTracker } from './MissionProgressTracker';
import { NPCController } from './NPCController';
import { ObjectiveManager, type ObjectiveRuntimeState } from './ObjectiveManager';
import { SquadManager } from './SquadManager';

export interface MissionDebriefSummary {
  readonly missionId: MissionId;
  readonly codeName: string;
  readonly title: string;
  readonly titleMm: string;
  readonly difficulty: MissionDifficulty;
  readonly victory: boolean;
  readonly failureReason: string | null;
  readonly durationSec: number;
  readonly kills: number;
  readonly headshots: number;
  readonly squadAlive: number;
  readonly squadTotal: number;
  readonly rating: MissionRating;
  readonly xpAwarded: number;
  readonly creditsAwarded: number;
  readonly newlyUnlockedMission: MissionId | null;
  readonly completedObjectives: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly titleMm: string;
    readonly optional: boolean;
    readonly completed: boolean;
  }>;
}

/**
 * Modular Top-Level Tactical Mission Manager.
 * Coordinates AIStateMachine / EnemyAIController, CaptureZoneManager, ObjectiveManager,
 * SquadManager, NPCController, and MissionProgressTracker independently of React UI.
 */
export class MissionManager {
  public readonly events = new MissionEventSystem();
  public readonly enemyAI: EnemyAIController;
  public readonly captureZones: CaptureZoneManager;
  public readonly convoy: ConvoyController;
  public readonly objectives = new ObjectiveManager();
  public readonly squad: SquadManager;
  public readonly npc: NPCController;

  public activeMission: MissionDefinition = getMissionDefinitionById('op_01_river_outpost');
  public difficulty: MissionDifficulty = 'VETERAN';
  public status: 'IDLE' | 'ACTIVE' | 'COMPLETED' | 'FAILED' = 'IDLE';
  public failureReason: string | null = null;
  public debriefSummary: MissionDebriefSummary | null = null;

  public elapsedSec = 0;
  public survivalElapsedSec = 0;
  public killsCount = 0;
  public headshotsCount = 0;
  public vehiclesDestroyedCount = 0;

  private playerFaction: FactionId = 'EAO';
  private enemyFaction: FactionId = 'TATMADAW';
  private nextWaveIdx = 0;
  private waveCooldownSec = 0;
  private wavesCleared = 0;
  private activeWaveSpawnedIds = new Set<string>();
  private readonly sectorDefeatedCounts = new Map<string, number>();

  public latestNotification: {
    readonly title: string;
    readonly subtitle?: string;
    readonly tone: 'info' | 'warning' | 'danger' | 'success';
    readonly timestamp: number;
  } | null = null;

  private readonly stateListeners = new Set<() => void>();

  public constructor(
    assets: AssetRegistry,
    sceneRoot: THREE.Group,
    public readonly progressTracker: MissionProgressTracker
  ) {
    this.enemyAI = new EnemyAIController(assets, sceneRoot, this.events);
    this.captureZones = new CaptureZoneManager(sceneRoot, this.events);
    this.convoy = new ConvoyController(assets, sceneRoot, this.events);
    this.squad = new SquadManager(assets, sceneRoot, this.events);
    this.npc = new NPCController(assets, sceneRoot, this.events);

    this.events.on('ENEMY_DEFEATED', ({ sectorTag }) => {
      if (sectorTag) {
        this.sectorDefeatedCounts.set(
          sectorTag,
          (this.sectorDefeatedCounts.get(sectorTag) ?? 0) + 1
        );
      }
    });

    this.events.on('PROP_DESTROYED', ({ modelPath }) => {
      if (
        modelPath.includes('apc_vehicle') ||
        modelPath.includes('military_truck') ||
        modelPath.includes('ford_raptor')
      ) {
        this.vehiclesDestroyedCount += 1;
        this.events.emit('MISSION_NOTIFICATION', {
          title: modelPath.includes('ford_raptor')
            ? 'VIP COMMAND MOTORCADE VEHICLE NEUTRALIZED'
            : 'ENEMY ARMORED VEHICLE DESTROYED',
          subtitle: 'OBJECTIVE PROGRESS UPDATED',
          tone: 'success',
        });
      }
    });

    this.events.on('AI_STATE_CHANGED', ({ prevState, nextState, callsign }) => {
      if (prevState === 'NEUTRAL' && nextState === 'ALERT') {
        this.events.emit('MISSION_NOTIFICATION', {
          title: `HOSTILE SENTRY ALERTED (${callsign})`,
          subtitle: 'ENEMY SQUAD INVESTIGATING DISTURBANCE',
          tone: 'warning',
        });
      } else if (prevState !== 'COMBAT' && nextState === 'COMBAT') {
        this.events.emit('MISSION_NOTIFICATION', {
          title: 'ENEMY GARRISON ENGAGING IN COMBAT',
          tone: 'danger',
        });
      }
    });

    this.events.on('MISSION_NOTIFICATION', (n) => {
      this.latestNotification = {
        ...n,
        timestamp: performance.now(),
      };
      this.emitChange();
    });
  }

  public onChange(fn: () => void): () => void {
    this.stateListeners.add(fn);
    return () => {
      this.stateListeners.delete(fn);
    };
  }

  private emitChange(): void {
    for (const fn of this.stateListeners) fn();
  }

  public startMission(
    missionId: MissionId,
    difficulty: MissionDifficulty,
    playerFaction: FactionId
  ): MissionDefinition {
    if (!this.progressTracker.isMissionUnlocked(missionId)) {
      throw new Error(`Mission ${missionId} is locked. Complete prerequisite mission first.`);
    }

    const def = getMissionDefinitionById(missionId);
    this.activeMission = def;
    this.difficulty = difficulty;
    this.playerFaction = playerFaction;
    this.enemyFaction = playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';

    this.clearRuntimeEntities();

    this.status = 'ACTIVE';
    this.failureReason = null;
    this.debriefSummary = null;
    this.elapsedSec = 0;
    this.survivalElapsedSec = 0;
    this.killsCount = 0;
    this.headshotsCount = 0;
    this.vehiclesDestroyedCount = 0;
    this.nextWaveIdx = 0;
    this.wavesCleared = 0;
    this.activeWaveSpawnedIds.clear();
    this.sectorDefeatedCounts.clear();

    this.enemyAI.configureDifficulty(difficulty);
    // CRITICAL REQUIREMENT: All initial mission enemies start in NEUTRAL state!
    this.enemyAI.spawnEnemies(def.initialEnemies, this.enemyFaction);

    if (def.waves.length > 0) {
      this.waveCooldownSec = def.waves[0].triggerDelaySec;
    }

    this.captureZones.initializeZones(def.captureZones);
    this.objectives.initialize(def);
    this.squad.spawnSquad(def.squadSize, this.playerFaction, def.playerSpawn);

    if (def.npc) {
      this.npc.spawnNpc(def.npc, this.playerFaction);
    }
    if (def.defenseTarget) {
      this.npc.spawnDefenseTarget(def.defenseTarget);
    }
    if (def.convoyVehicles && def.convoyVehicles.length > 0) {
      this.convoy.spawnConvoy(def.convoyVehicles);
    }

    this.events.emit('MISSION_NOTIFICATION', {
      title: `${def.codeName} // ${def.title}`,
      subtitle: 'ENEMY GARRISON IS NEUTRAL — INFILTRATE & COMPLETE OBJECTIVES',
      tone: 'info',
    });

    this.emitChange();
    return def;
  }

  public clearRuntimeEntities(): void {
    this.enemyAI.clearAll();
    this.captureZones.clearZones();
    this.convoy.clearAll();
    this.squad.clearSquad();
    this.npc.clearAll();
    this.status = 'IDLE';
    this.emitChange();
  }

  public issueSquadCommand(cmd: SquadCommand, playerFeetPos: THREE.Vector3): void {
    if (this.status !== 'ACTIVE') return;
    this.squad.issueCommand(cmd, playerFeetPos);
    this.emitChange();
  }

  public notifyPlayerWeaponFired(origin: THREE.Vector3, soundRadius: number): void {
    if (this.status !== 'ACTIVE') return;
    this.events.emit('HOSTILE_SHOT_FIRED', {
      origin: [origin.x, origin.y, origin.z],
      soundRadius,
      shooterFaction: this.playerFaction,
    });
  }

  public notifyExplosion(
    origin: THREE.Vector3,
    radius: number,
    attackerFaction: FactionId
  ): void {
    if (this.status !== 'ACTIVE') return;
    this.events.emit('EXPLOSION_DETONATED', {
      origin: [origin.x, origin.y, origin.z],
      radius,
      attackerFaction,
    });
  }

  public notifyPropDestroyed(propId: string, modelPath: string, pos: THREE.Vector3): void {
    if (this.status !== 'ACTIVE') return;
    this.events.emit('PROP_DESTROYED', {
      propId,
      modelPath,
      position: [pos.x, pos.y, pos.z],
    });
  }

  public onPlayerDefeated(): void {
    if (this.status !== 'ACTIVE') return;
    this.triggerMissionFailure('OPERATOR KILLED IN ACTION');
  }

  public triggerMissionFailure(reason: string): void {
    if (this.status !== 'ACTIVE') return;
    this.status = 'FAILED';
    this.failureReason = reason;
    const surv = this.squad.getSurvivalRatio();
    this.debriefSummary = {
      missionId: this.activeMission.id,
      codeName: this.activeMission.codeName,
      title: this.activeMission.title,
      titleMm: this.activeMission.titleMm,
      difficulty: this.difficulty,
      victory: false,
      failureReason: reason,
      durationSec: Math.round(this.elapsedSec),
      kills: this.killsCount,
      headshots: this.headshotsCount,
      squadAlive: surv.alive,
      squadTotal: surv.total,
      rating: 'C',
      xpAwarded: 0,
      creditsAwarded: 0,
      newlyUnlockedMission: null,
      completedObjectives: this.objectives.states.map((s) => ({
        id: s.spec.id,
        title: s.spec.title,
        titleMm: s.spec.titleMm,
        optional: s.spec.optional,
        completed: s.status === 'COMPLETED',
      })),
    };
    this.emitChange();
  }

  private completeMissionSuccess(optionalAllDone: boolean): void {
    if (this.status !== 'ACTIVE') return;
    this.status = 'COMPLETED';
    const surv = this.squad.getSurvivalRatio();
    const durationSec = Math.max(1, Math.round(this.elapsedSec));

    const completedObjectives = this.objectives.states.map((s) => ({
      id: s.spec.id,
      title: s.spec.title,
      titleMm: s.spec.titleMm,
      optional: s.spec.optional,
      completed: s.status === 'COMPLETED',
    }));

    // Immediately set provisional summary, then update when async persistence resolves
    this.debriefSummary = {
      missionId: this.activeMission.id,
      codeName: this.activeMission.codeName,
      title: this.activeMission.title,
      titleMm: this.activeMission.titleMm,
      difficulty: this.difficulty,
      victory: true,
      failureReason: null,
      durationSec,
      kills: this.killsCount,
      headshots: this.headshotsCount,
      squadAlive: surv.alive,
      squadTotal: surv.total,
      rating: optionalAllDone ? 'S' : 'A',
      xpAwarded: this.activeMission.rewards.baseXp,
      creditsAwarded: this.activeMission.rewards.baseCredits,
      newlyUnlockedMission: null,
      completedObjectives,
    };
    this.emitChange();

    void this.progressTracker
      .recordMissionVictory({
        missionId: this.activeMission.id,
        difficulty: this.difficulty,
        durationSec,
        kills: this.killsCount,
        headshots: this.headshotsCount,
        optionalCompleted: optionalAllDone,
        squadSurvivedRatio: surv.ratio,
      })
      .then((res) => {
        if (this.debriefSummary && this.debriefSummary.missionId === this.activeMission.id) {
          this.debriefSummary = {
            ...this.debriefSummary,
            rating: res.rating,
            xpAwarded: res.xpAwarded,
            creditsAwarded: res.creditsAwarded,
            newlyUnlockedMission: res.newlyUnlockedMission,
          };
          this.emitChange();
        }
      });
  }

  public update(
    dt: number,
    playerFeetPos: THREE.Vector3,
    playerEyePos: THREE.Vector3,
    playerYaw: number,
    playerCrouched: boolean,
    playerAlive: boolean,
    interactHeld: boolean,
    mapDef: TacticalMapDefinition,
    physics: PhysicsWorld,
    audio: SpatialAudioEngine,
    mapRenderer: MapRenderer,
    onDamagePlayer: (
      dmg: number,
      origin: THREE.Vector3,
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
  ): {
    justCompleted: boolean;
    justFailed: boolean;
  } {
    if (this.status !== 'ACTIVE') {
      return { justCompleted: false, justFailed: false };
    }

    this.elapsedSec += dt;
    if (this.activeMission.survivalDurationSec) {
      this.survivalElapsedSec += dt;
    }

    // 1. Check Time Limit Failure
    if (this.elapsedSec >= this.activeMission.timeLimitSec) {
      this.triggerMissionFailure('OPERATION TIME WINDOW EXPIRED');
      return { justCompleted: false, justFailed: true };
    }

    // 2. Step Wave Spawner & Moving Enemy Convoy Vehicles
    this.stepEncounterWaves(dt, playerFeetPos);
    this.convoy.update(dt, this.elapsedSec);

    // 3. Assemble Combat Targets for Enemy AI (allied squadmates placed alongside player so enemies fight the whole squad!)
    const targets: CombatTargetCandidate[] = [];
    for (const m of this.squad.members) {
      if (!m.alive) continue;
      targets.push({
        id: m.id,
        kind: 'ALLY_SQUAD',
        eyePos: new THREE.Vector3(m.pos.x, m.pos.y + 1.5, m.pos.z),
        feetPos: m.pos,
      });
    }
    if (playerAlive) {
      targets.push({
        id: 'player',
        kind: 'PLAYER',
        eyePos: playerEyePos,
        feetPos: playerFeetPos,
      });
    }
    if (this.npc.vip && this.npc.vip.isRescued && !this.npc.vip.isKia && !this.npc.vip.isExtracted) {
      targets.push({
        id: this.npc.vip.spec.id,
        kind: 'VIP_NPC',
        eyePos: new THREE.Vector3(
          this.npc.vip.pos.x,
          this.npc.vip.pos.y + 1.48,
          this.npc.vip.pos.z
        ),
        feetPos: this.npc.vip.pos,
      });
    }
    if (this.npc.defenseTarget && this.npc.defenseTarget.hp > 0) {
      targets.push({
        id: 'defense_cache',
        kind: 'DEFENSE_CACHE',
        eyePos: new THREE.Vector3(
          this.npc.defenseTarget.pos.x,
          this.npc.defenseTarget.pos.y + 0.9,
          this.npc.defenseTarget.pos.z
        ),
        feetPos: this.npc.defenseTarget.pos,
      });
    }

    // 4. Update Enemy AI State Machines & Combat
    this.enemyAI.update(
      dt,
      targets,
      physics,
      audio,
      mapRenderer,
      (target, dmg, attackerUnit) => {
        if (target.kind === 'PLAYER') {
          onDamagePlayer(dmg, attackerUnit.pos, attackerUnit.callsign, attackerUnit.faction);
        } else if (target.kind === 'ALLY_SQUAD') {
          this.squad.applyDamageToMember(target.id, dmg);
        } else if (target.kind === 'VIP_NPC') {
          this.npc.applyVipDamage(dmg);
        } else if (target.kind === 'DEFENSE_CACHE') {
          this.npc.applyDefenseDamage(dmg);
        }
      },
      onLaunchRocket
    );

    // 5. Update Allied 3D Squad (aggressive flanking, burst fire & Heavy RPG support!)
    this.squad.update(
      dt,
      playerFeetPos,
      playerYaw,
      playerCrouched,
      this.enemyAI.units,
      physics,
      audio,
      mapRenderer,
      (enemy, dmg, sqPos, sqMember) => {
        const res = this.enemyAI.applyDamage(enemy, dmg, 'TORSO', sqPos, mapDef, physics);
        if (res.fatal) {
          this.killsCount += 1;
          onEnemyKilledBySquad(enemy, sqMember.callsign);
        }
      },
      onLaunchRocket
    );

    // 6. Update Rescue / Escort VIP NPC
    const combatNearVip =
      this.npc.vip !== null &&
      this.enemyAI.units.some(
        (u) =>
          u.fsm.state === 'COMBAT' &&
          u.pos.distanceTo(this.npc.vip!.pos) < 22.0
      );
    this.npc.update(dt, playerFeetPos, interactHeld, combatNearVip, physics);

    if (this.npc.vip?.isKia) {
      this.triggerMissionFailure(
        `ALLIED VIP ${this.npc.vip.spec.callsign} WAS ELIMINATED`
      );
      return { justCompleted: false, justFailed: true };
    }
    if (this.npc.defenseTarget && this.npc.defenseTarget.hp <= 0) {
      this.triggerMissionFailure(
        `${this.npc.defenseTarget.spec.label} WAS DESTROYED`
      );
      return { justCompleted: false, justFailed: true };
    }

    // 7. Step Capture Zones
    const alliedZonePositions: Array<readonly [number, number, number]> = [];
    if (playerAlive) {
      alliedZonePositions.push([playerFeetPos.x, playerFeetPos.y, playerFeetPos.z]);
    }
    for (const m of this.squad.members) {
      if (m.alive) alliedZonePositions.push([m.pos.x, m.pos.y, m.pos.z]);
    }
    const enemyZonePositions: Array<readonly [number, number, number]> = [];
    for (const u of this.enemyAI.units) {
      if (u.fsm.state !== 'DEFEATED') {
        enemyZonePositions.push([u.pos.x, u.pos.y, u.pos.z]);
      }
    }

    this.captureZones.step(
      dt,
      this.elapsedSec,
      alliedZonePositions,
      enemyZonePositions,
      this.sectorDefeatedCounts
    );

    // 8. Evaluate Mission Objectives
    const counts = this.enemyAI.getCounts();
    const hvtCounts = this.enemyAI.getHvtCounts();
    const vipHpPct = this.npc.vip
      ? Math.round((this.npc.vip.hp / this.npc.vip.maxHp) * 100)
      : 100;
    const defHpPct = this.npc.defenseTarget
      ? Math.round((this.npc.defenseTarget.hp / this.npc.defenseTarget.maxHp) * 100)
      : 100;

    const evalRes = this.objectives.evaluate({
      playerPos: [playerFeetPos.x, playerFeetPos.y, playerFeetPos.z],
      totalEnemiesDefeated: counts.defeated,
      hvtKilled: hvtCounts.killed,
      headshots: this.headshotsCount,
      vehiclesDestroyed: this.vehiclesDestroyedCount,
      wavesCleared: this.wavesCleared,
      totalWaves: this.activeMission.waves.length,
      remainingEnemiesAlive: counts.alive,
      captureZones: this.captureZones.zones,
      npcRescued: this.npc.vip?.isRescued ?? false,
      npcExtracted: this.npc.vip?.isExtracted ?? false,
      npcHpPct: vipHpPct,
      defenseIntegrityPct: defHpPct,
      survivalElapsedSec: this.survivalElapsedSec,
      squadCasualties: this.squad.casualtiesCount,
      overallAlertState: this.enemyAI.getOverallAlertState(),
    });

    for (const title of evalRes.newlyCompletedTitles) {
      this.events.emit('MISSION_NOTIFICATION', {
        title: 'OBJECTIVE COMPLETE',
        subtitle: title,
        tone: 'success',
      });
    }

    if (evalRes.allRequiredComplete) {
      this.completeMissionSuccess(evalRes.allOptionalComplete);
      return { justCompleted: true, justFailed: false };
    }

    this.emitChange();
    return { justCompleted: false, justFailed: false };
  }

  private stepEncounterWaves(dt: number, playerFeetPos: THREE.Vector3): void {
    const waves = this.activeMission.waves;
    if (waves.length === 0) return;

    // Check if active wave units have all been defeated
    if (this.activeWaveSpawnedIds.size > 0) {
      let anyWaveAlive = false;
      for (const id of this.activeWaveSpawnedIds) {
        const u = this.enemyAI.units.find((x) => x.id === id);
        if (u && u.fsm.state !== 'DEFEATED') {
          anyWaveAlive = true;
          break;
        }
      }
      if (!anyWaveAlive) {
        this.activeWaveSpawnedIds.clear();
        this.wavesCleared += 1;
        this.events.emit('WAVE_CLEARED', {
          waveIndex: this.wavesCleared,
          totalWaves: waves.length,
        });
        this.events.emit('MISSION_NOTIFICATION', {
          title: `ASSAULT WAVE ${this.wavesCleared}/${waves.length} REPELLED`,
          tone: 'success',
        });
        if (this.nextWaveIdx < waves.length) {
          this.waveCooldownSec = waves[this.nextWaveIdx].triggerDelaySec;
        }
      }
      return;
    }

    if (this.nextWaveIdx >= waves.length) return;

    this.waveCooldownSec -= dt;
    if (this.waveCooldownSec <= 0) {
      const spec = waves[this.nextWaveIdx];
      this.nextWaveIdx += 1;

      const assaultAnchor: readonly [number, number, number] = this.npc.defenseTarget
        ? [
            this.npc.defenseTarget.pos.x,
            this.npc.defenseTarget.pos.y,
            this.npc.defenseTarget.pos.z,
          ]
        : [playerFeetPos.x, playerFeetPos.y, playerFeetPos.z];

      const spawned = this.enemyAI.spawnEnemies(
        spec.spawns,
        this.enemyFaction,
        assaultAnchor
      );
      for (const u of spawned) {
        this.activeWaveSpawnedIds.add(u.id);
      }

      this.events.emit('WAVE_STARTED', {
        waveIndex: this.nextWaveIdx,
        totalWaves: waves.length,
      });
      this.events.emit('MISSION_NOTIFICATION', {
        title: `HOSTILE WAVE ${this.nextWaveIdx}/${waves.length} INBOUND`,
        subtitle: 'PROTECT OBJECTIVE PERIMETER',
        tone: 'danger',
      });
    }
  }

  public getObjectiveMarkers(): ObjectiveMarker[] {
    const markers: ObjectiveMarker[] = [];
    for (const z of this.captureZones.zones) {
      markers.push({
        id: z.id,
        label: z.name,
        x: z.x,
        y: z.y,
        z: z.z,
        owner: z.completed ? this.playerFaction : 'NEUTRAL',
        captureProgress: z.progress,
      });
    }
    return markers;
  }

  public getMinimapEntities(): MinimapEntity[] {
    return [
      ...this.enemyAI.getMinimapEntities(),
      ...this.squad.getMinimapEntities(),
      ...this.npc.getMinimapEntities(),
      ...this.convoy.getMinimapEntities(),
    ];
  }

  public getSquadRoles(): SquadRoleMemberStatus[] {
    return this.squad.getSquadStatuses();
  }

  public getNavigationState(playerX: number, playerZ: number): TacticalNavigationState {
    return buildMissionNavigationState({
      mission: this.activeMission,
      playerX,
      playerZ,
      objectives: this.objectives.states,
      captureZones: this.captureZones.zones,
      enemies: this.enemyAI.units,
      vip: this.npc.vip,
      defenseTarget: this.npc.defenseTarget,
      convoyVehicles: this.convoy.vehicles,
    });
  }

  public getHudState(): {
    readonly codeName: string;
    readonly title: string;
    readonly titleMm: string;
    readonly type: MissionDefinition['type'];
    readonly difficulty: MissionDifficulty;
    readonly alertState: AIAlertState;
    readonly remainingTimeSec: number;
    readonly objectives: readonly ObjectiveRuntimeState[];
    readonly captureZones: readonly CaptureZoneState[];
    readonly squadCommand: SquadCommand;
    readonly vipPrompt: {
      readonly callsign: string;
      readonly hpPct: number;
      readonly isRescued: boolean;
      readonly canInteract: boolean;
      readonly holdProgress: number;
    } | null;
    readonly defensePrompt: {
      readonly label: string;
      readonly labelMm: string;
      readonly hpPct: number;
    } | null;
    readonly notification: MissionManager['latestNotification'];
  } {
    const now = performance.now();
    return {
      codeName: this.activeMission.codeName,
      title: this.activeMission.title,
      titleMm: this.activeMission.titleMm,
      type: this.activeMission.type,
      difficulty: this.difficulty,
      alertState: this.enemyAI.getOverallAlertState(),
      remainingTimeSec: Math.max(
        0,
        Math.ceil(this.activeMission.timeLimitSec - this.elapsedSec)
      ),
      objectives: this.objectives.states,
      captureZones: this.captureZones.zones,
      squadCommand: this.squad.activeCommand,
      vipPrompt:
        this.npc.vip && !this.npc.vip.isExtracted && !this.npc.vip.isKia
          ? {
              callsign: this.npc.vip.spec.callsign,
              hpPct: Math.round((this.npc.vip.hp / this.npc.vip.maxHp) * 100),
              isRescued: this.npc.vip.isRescued,
              canInteract: this.npc.vip.canPlayerInteract,
              holdProgress: this.npc.vip.rescueHoldProgress,
            }
          : null,
      defensePrompt: this.npc.defenseTarget
        ? {
            label: this.npc.defenseTarget.spec.label,
            labelMm: this.npc.defenseTarget.spec.labelMm,
            hpPct: Math.round(
              (this.npc.defenseTarget.hp / this.npc.defenseTarget.maxHp) * 100
            ),
          }
        : null,
      notification:
        this.latestNotification && now - this.latestNotification.timestamp < 3600
          ? this.latestNotification
          : null,
    };
  }
}
