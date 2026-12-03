import * as THREE from 'three';
import {
  SettingsSchema,
  type BagoActivityMode,
  type DamageIndicator,
  type FactionId,
  type GameModeId,
  type GameSettings,
  type HitboxRegion,
  type HudTelemetrySnapshot,
  type KillFeedEntry,
  type MissionDifficulty,
  type MissionId,
  type ObjectiveMarker,
  type OpenWorldMissionId,
  type ScoreboardRow,
  type TacticalMapWaypoint,
  type TacticalNavigationState,
  type TeamId,
  type VehicleCoverHudState,
  type WeaponId,
  type WorldTimeOfDay,
} from '../contracts/game.contracts';
import { QUALITY_PROFILES } from './core/QualityManager';
import { AssetRegistry } from './renderer/AssetRegistry';
import { MapRenderer } from './renderer/MapRenderer';
import { PostProcessingPipeline } from './renderer/PostProcessingPipeline';
import { weaponStudioService } from './renderer/WeaponStudioRenderer';
import {
  HEAL_CONSTANTS,
  SIMULATION_CONSTANTS,
  type DuelRuleset,
  type MultiplayerMapId,
  type RoundPhase,
} from '../../../shared/multiplayerTypes';
import {
  sampleMapRegionName,
  sampleMapTerrainHeight,
  sampleMapWalkableHeight,
} from '../../../shared/terrainMath';
import { sampleNearestBagoRoadName } from '../../../shared/bagoRealRoadsAndLakes';
import { BAGO_EAST_BASES } from '../../../shared/mapLayout';
import {
  getGisCityMapRegistration,
  getMapVersionForId,
  isGisCityMap,
} from '../../../shared/gisMapRegistry';
import { buildBagoEastMapDefinition } from './map/BagoEastMap';
import { buildBorderBattlefieldMapDefinition } from './map/BorderBattlefieldMap';
import { GisCityMapStreamer } from './map/GisCityMapStreamer';
import { loadGisMapManifest } from './map/GisMapManifest';
import { buildCityDistrictMapDefinition } from './map/CityDistrictMap';
import { buildHighlandVillageMapDefinition } from './map/HighlandVillageMap';
import { buildSectorZeroMapDefinition } from './map/SectorZeroMap';
import {
  buildCompiledMapTerrain,
  LANDMARKS,
  sampleMapTriangleWalkableHeight,
  sampleRiverCenterX,
  sampleSectorZeroTriangleWalkableHeight,
  sampleTerrainHeight,
} from './map/TerrainHeightfield';
import {
  buildOpenWorldCompiledTerrain,
  classifyOpenWorldSurface,
  OPEN_WORLD_BRIDGES,
  sampleOpenWorldRiverCenterX,
  sampleOpenWorldTerrainHeight,
  sampleOpenWorldTriangleWalkableHeight,
  sampleOpenWorldWalkableHeight,
} from './world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from './world/OpenWorldMapBuilder';
import { BagoOperationsManager } from './world/BagoOperationsManager';
import {
  ARTILLERY_120MM_CONFIG,
  ArtilleryStrikeSystem,
} from './combat/ArtilleryStrikeSystem';
import { ArtilleryMortarVisual } from './combat/ArtilleryMortarVisual';
import { CityLifeSystem } from './world/CityLifeSystem';
import { EnvironmentManager } from './world/EnvironmentManager';
import { RegionManager } from './world/RegionManager';
import { MissionLocationManager } from './world/MissionLocationManager';
import { worldUiController } from './world/WorldUIController';
import { SquadManager } from './mission/SquadManager';
import { SquadNavigation } from './mission/SquadNavigation';
import { PassengerSystem, type PassengerAgent } from './vehicle/PassengerSystem';
import { getDefaultVehicleForFaction, getVehicleDescriptor } from './vehicle/VehicleConfig';
import {
  evaluateVehicleCoverForTarget,
  type CoverVehicleTarget,
} from './vehicle/VehicleCoverSystem';
import { VehicleManager } from './vehicle/VehicleManager';
import type { VehicleControlInput, VehicleSurfaceKind } from './vehicle/VehiclePhysics';
import type { TacticalMapDefinition } from './map/MapTypes';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { FPSController } from './player/FPSController';
import { FirstPersonCamera } from './camera/FirstPersonCamera';
import { WeaponSystem } from './weapons/WeaponSystem';
import { WeaponViewModel } from './weapons/WeaponViewModel';
import {
  TargetLockSystem,
  stepHomingMissileVelocity,
  type LockableTarget,
  type LockableTargetKind,
} from './weapons/TargetLockSystem';
import { ALL_WEAPON_IDS, WEAPON_REGISTRY } from './weapons/WeaponRegistry';
import { SpatialAudioEngine } from './audio/SpatialAudioEngine';
import { EnemyAISystem, type EnemyBot } from './ai/EnemyAISystem';
import { MultiplayerClient } from './net/MultiplayerClient';
import {
  ColyseusMultiplayerManager,
  type PrivateLobbySnapshot,
} from './net/ColyseusMultiplayerManager';
import { sampleSpawnWorldPos } from './mission/MissionDefinition';
import { MissionManager } from './mission/MissionManager';
import {
  buildRiverAwarePath,
  computeBearingDeg,
} from './mission/MissionNavigationGuide';
import { missionUiController } from './mission/MissionUIController';

const DEFAULT_SETTINGS: GameSettings = {
  language: 'EN_MM',
  touchControls: 'AUTO',
  graphicsPreset: 'HIGH',
  fov: 86,
  mouseSensitivity: 1.0,
  adsSensitivityMultiplier: 0.58,
  masterVolume: 0.85,
  musicVolume: 0.65,
  voiceVolume: 0,
  radioVolume: 0.88,
  weaponVolume: 0.88,
  environmentVolume: 0.6,
  subtitlesEnabled: true,
  sfxVolume: 0.88,
  ambienceVolume: 0.6,
  invertY: false,
  showFps: true,
  ambientOcclusion: true,
  weatherEffects: true,
};

export class GameEngine {
  public readonly assets = new AssetRegistry();
  public readonly physics = new PhysicsWorld();
  public readonly player = new FPSController();
  public readonly fpCamera = new FirstPersonCamera();
  public readonly weapons = new WeaponSystem('ma1_carbine', 'usp45_pistol', 'rpg7_launcher');
  public readonly audio: SpatialAudioEngine;
  public readonly postFx = new PostProcessingPipeline();
  private readonly entitiesRoot = new THREE.Group();
  private readonly regionManager = new RegionManager();
  private readonly environmentManager = new EnvironmentManager(this.regionManager);

  public mapDef: TacticalMapDefinition = buildSectorZeroMapDefinition();
  public mapRenderer!: MapRenderer;
  public viewModel!: WeaponViewModel;
  public aiSystem!: EnemyAISystem;
  public missionManager: MissionManager | null = null;
  public missionLocationManager: MissionLocationManager | null = null;
  public openWorldSquad: SquadManager | null = null;
  public readonly passengerSystem = new PassengerSystem();
  private readonly fallbackSquadNav = new SquadNavigation();
  public readonly bagoOps = new BagoOperationsManager();
  public readonly artillery = new ArtilleryStrikeSystem();
  private artilleryMortar: ArtilleryMortarVisual | null = null;
  private cachedArtilleryAimDist: number | null = null;
  public readonly cityLife = new CityLifeSystem();
  private selectedBagoActivity: BagoActivityMode = 'FREE_ROAM';
  public vehicleManager!: VehicleManager;
  public netClient!: MultiplayerClient;
  public colyseusMp!: ColyseusMultiplayerManager;
  private isOpenWorldActive = false;
  private activeArenaMapId: MultiplayerMapId = 'sector_zero';
  private activeArenaMapVersion = '1.0.0';
  private gisBootGeneration = 0;
  private selectedSoloArenaMapId: MultiplayerMapId = 'city_district';
  private worldTimeOfDay: WorldTimeOfDay = 'DAY';
  public onPrivateLobbyChanged?: (snap: PrivateLobbySnapshot) => void;
  private isPrivateColyseusMp = false;
  private privateLobbyState: PrivateLobbySnapshot | null = null;

  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private canvasEl: HTMLCanvasElement | null = null;

  public settings: GameSettings = { ...DEFAULT_SETTINGS };
  public localCallsign = 'GHOST-01';
  public playerFaction: FactionId = 'EAO';
  public primaryLoadout: WeaponId = 'ma1_carbine';
  public secondaryLoadout: WeaponId = 'usp45_pistol';
  public heavyLoadout: WeaponId = 'rpg7_launcher';

  private readonly activeRockets: Array<{
    weaponId: WeaponId;
    isGrenade: boolean;
    group: THREE.Group;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    age: number;
    smokeTimer: number;
    attackerFaction: FactionId;
    attackerCallsign: string;
    isPlayerAttacker: boolean;
    forcedTargetPos?: THREE.Vector3;
    remainingDist?: number;
    homingTargetId?: string;
    homingTargetKind?: LockableTargetKind;
  }> = [];

  private readonly targetLock = new TargetLockSystem();

  // Autonomous Tactical Quadcopter Bomber Drones (deployed by BOTH factions so enemies also strike from the sky!)
  private readonly activeSkyDrones: Array<{
    id: string;
    faction: FactionId;
    callsign: string;
    group: THREE.Group;
    rotors: THREE.Object3D[];
    attachedBomb: THREE.Object3D | null;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    hp: number;
    hasBomb: boolean;
    rearmTimer: number;
    bombCooldown: number;
    buzzTimer: number;
    respawnTimer: number;
  }> = [];

  // Physical 3D Finned Aerial Mortar Bombs Dropped by Bomber Drones
  private readonly activeFallingBombs: Array<{
    group: THREE.Group;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    age: number;
    attackerFaction: FactionId;
    attackerCallsign: string;
    isPlayerAttacker: boolean;
  }> = [];

  // Playable FPV / Overhead Tactical Bomber Drone Flight State
  private isDroneFpActive = false;
  private readonly droneFpPos = new THREE.Vector3();
  private droneFpBombsRemaining = 0;
  private droneFpBatterySec = 0;
  private droneFpBuzzTimer = 0;
  private playerDroneVisual: {
    group: THREE.Group;
    rotors: THREE.Object3D[];
    attachedBomb: THREE.Object3D | null;
  } | null = null;

  private screenState: HudTelemetrySnapshot['screen'] = 'MAIN_MENU';
  private activeMode: GameModeId = 'SOLO_SKIRMISH';
  private isMultiplayer = false;
  private pointerLocked = false;
  private pointerLockAcquiredAtMs = 0;
  private isFullMapOpen = false;

  // Player & Squad Warfare State
  private health = 100;
  private readonly maxHealth = 100;
  private medkits: number = HEAL_CONSTANTS.STARTING_MEDKITS;
  private readonly maxMedkits = HEAL_CONSTANTS.MAX_MEDKITS;
  private isHealing = false;
  private healProgress = 0;
  private tankOpticZoomHeld = false;
  private heliFireHeld = false;
  private readonly soloRamCooldownMs = new Map<string, number>();
  private touchHeliAscend = false;
  private touchHeliDescend = false;
  private mpVehicleSendAccumulator = 0;
  private timeSinceLastHit = 10;
  private combatStress = 0;
  private respawnCountdown = 0;
  private localKills = 0;
  private localDeaths = 0;
  private localHeadshots = 0;
  private localObjectives = 0;
  private localScore = 0;
  private tatmadawScore = 0;
  private eaoScore = 0;
  private scoreLimit = 35;
  private matchTimerSec = 600;
  private winnerText: string | null = null;
  private mpRuleset: DuelRuleset = 'DEATHMATCH';
  private mpRoundNumber = 1;
  private mpRoundPhase: RoundPhase = 'ACTIVE';
  private mpRoundPhaseTimerSec = 0;
  private mpSidesSwitched = false;
  private mpRoundWinnerTeam = '';
  private mpCaptureOwner = '';
  private mpCaptureLeadingTeam = '';
  private mpCaptureProgress = 0;
  private mpCaptureContested = false;
  private spectatorTargetCallsign: string | null = null;
  private readonly spectatorTargetPos = new THREE.Vector3();
  private readonly spectatorDesiredCamPos = new THREE.Vector3();

  private rangeShotsFired = 0;
  private rangeShotsHit = 0;
  private rangeTargetsHit = 0;

  private readonly propHp = new Map<string, number>();
  private readonly soloZones: Array<{
    id: string;
    label: string;
    x: number;
    y: number;
    z: number;
    radius: number;
    owner: 'TATMADAW' | 'EAO' | 'NEUTRAL';
    progress: number;
  }> = [];

  private readonly listeners = new Set<() => void>();
  private snapshot: HudTelemetrySnapshot;
  private killFeed: KillFeedEntry[] = [];
  private damageIndicators: DamageIndicator[] = [];
  private lastHitmarker: HudTelemetrySnapshot['lastHitmarker'] = null;
  private scoreNotification: HudTelemetrySnapshot['scoreNotification'] = null;

  private physicsAccumulator = 0;
  private netSendAccumulator = 0;
  private mpSteppedPhysicsDt = 0;
  private mpCapturedJump = false;
  private hudPublishAccumulator = 0;
  private indoorProbeTimer = 0;
  private cachedIsIndoors = false;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private shadowFrameCounter = 0;
  private lastShadowCamX = 9999;
  private lastShadowCamZ = 9999;
  private currentFps = 60;
  private elapsedSec = 0;
  private menuOrbitAngle = 0;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private initError: string | null = null;

  public get hasSceneInitStarted(): boolean {
    return this.initialized || this.initPromise !== null || this.initError !== null;
  }
  private domControlsBound = false;
  private interactHeld = false;
  private interactJustPressed = false;
  private handbrakeHeld = false;
  private vehicleMouseDeltaX = 0;
  private vehicleMouseDeltaY = 0;
  private vehicleCoverHud: VehicleCoverHudState | null = null;
  private vehicleCoverHudTimer = 0;
  private passiveCoverProbeTimer = 0;
  private pendingSoloLaunch: { mode: GameModeId; arenaMapId?: MultiplayerMapId } | null = null;
  private pendingCampaignLaunch: {
    readonly missionId: MissionId;
    readonly difficulty: MissionDifficulty;
  } | null = null;

  public constructor() {
    const saved = localStorage.getItem('vanguard_settings_v1');
    if (saved) {
      try {
        const parsed = SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...JSON.parse(saved) });
        this.settings = parsed.success ? parsed.data : { ...DEFAULT_SETTINGS };
      } catch {
        this.settings = { ...DEFAULT_SETTINGS };
      }
    }
    this.audio = new SpatialAudioEngine(this.settings);
    this.audio.bindContextProviders(
      () => this.playerFaction,
      () => {
        if (this.screenState !== 'IN_GAME') return false;
        if (this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager) {
          const st = this.missionManager.enemyAI.getOverallAlertState();
          return st === 'COMBAT' || st === 'ALERT';
        }
        return (
          this.timeSinceLastHit < 8.0 ||
          (this.aiSystem?.bots.some((b) => b.state === 'ATTACK') ?? false)
        );
      }
    );

    // Synchronize HUD ammo display, foley & authoritative multiplayer reload packet immediately!
    this.weapons.onAnimationEvent((ev) => {
      if (ev.type === 'RELOAD_STARTED') {
        this.audio.voiceEvents.onPlayerReloadStarted();
        if (this.isPrivateColyseusMp && this.colyseusMp?.connected) {
          this.flushPrivateMpMoveInput(false);
          this.colyseusMp.sendReloadCommand(ev.weaponId);
        } else if (this.isMultiplayer && this.netClient?.connected) {
          this.netClient.sendReloadEvent(ev.weaponId);
        }
        this.emitSnapshot();
      } else if (ev.type === 'WEAPON_SWITCH_STARTED') {
        this.audio.play2D('weapon_switch', 0.52, 0.04);
      } else if (
        ev.type === 'MAGAZINE_INSERTED' ||
        ev.type === 'SHELL_INSERTED' ||
        ev.type === 'ANIMATION_COMPLETED'
      ) {
        this.emitSnapshot();
      }
    });

    this.snapshot = this.composeSnapshot();
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): HudTelemetrySnapshot => this.snapshot;

  private emitSnapshot(): void {
    this.snapshot = this.composeSnapshot();
    for (const fn of this.listeners) fn();
  }

  public setPlayerFaction(faction: FactionId): void {
    this.playerFaction = faction;
    this.viewModel?.setFaction(faction);
    if (this.screenState === 'MAIN_MENU') {
      worldUiController.selectVehicle(getDefaultVehicleForFaction(faction));
    }
    this.emitSnapshot();
  }

  public async initializeScene(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer
  ): Promise<void> {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.canvasEl = renderer.domElement;

    camera.near = 0.08;
    camera.far = 1200;
    camera.updateProjectionMatrix();

    if (!this.initialized) {
      if (this.initPromise) {
        await this.initPromise;
        // Re-attach remounted scene/camera once in-flight init finishes (React StrictMode safe)
        if (this.mapRenderer && !scene.children.includes(this.mapRenderer.root)) {
          scene.add(this.mapRenderer.root);
          try {
            scene.environment = this.assets.buildEnvironmentMap(renderer);
          } catch {
            // Headless / WebGL fallback
          }
          scene.background = new THREE.Color(0x6d8e9c);
          scene.fog = new THREE.FogExp2(0x9fb8aa, this.isOpenWorldActive ? 0.0018 : 0.0042);
        }
        if (!scene.children.includes(this.entitiesRoot)) {
          scene.add(this.entitiesRoot);
        }
        if (this.viewModel && !camera.children.includes(this.viewModel.rig)) {
          camera.add(this.viewModel.rig);
        }
        if (!scene.children.includes(camera)) {
          scene.add(camera);
        }
        this.emitSnapshot();
        return;
      }

      const runInit = async (): Promise<void> => {
      this.initError = null;
      const profile = QUALITY_PROFILES[this.settings.graphicsPreset];
      const initialPaths = [
        ...this.mapDef.props.map((p) => p.modelPath),
        `/assets/models/${this.weapons.slots[0].weaponId}.glb`,
        `/assets/models/${this.weapons.slots[1].weaponId}.glb`,
        `/assets/models/${this.weapons.slots[2].weaponId}.glb`,
        '/assets/models/ford_raptor.glb',
        '/assets/models/military_truck.glb',
        '/assets/models/apc_vehicle.glb',
      ];
      // Do not block 3D readiness on optional audio prefetch failures
      void this.audio.prefetchRawAudio().catch(() => undefined);
      await Promise.all([
        PhysicsWorld.ensureInitialized(),
        this.assets.preloadCoreAssets(profile.anisotropy, initialPaths),
      ]);

      // Use currently active mounted scene/camera/renderer (StrictMode mount #2 replaces #1 during await!)
      const activeScene = this.scene ?? scene;
      const activeCamera = this.camera ?? camera;
      const activeRenderer = this.renderer ?? renderer;

      // Clear stale scene children if Vite HMR re-created GameEngine on an already-populated R3F scene
      for (const child of [...activeScene.children]) {
        if (child !== activeCamera) {
          activeScene.remove(child);
        }
      }

      const initDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      activeRenderer.setPixelRatio(
        Math.max(0.65, Math.min(initDpr, profile.dprMax) * profile.renderScale)
      );
      try {
        activeScene.environment = profile.fastShaders
          ? null
          : this.assets.buildEnvironmentMap(activeRenderer);
      } catch (err) {
        console.warn('[GameEngine] EnvMap build fallback:', err);
      }
      activeScene.environmentIntensity = profile.envMapIntensity;
      activeCamera.far = Math.min(1200, profile.cameraFarMeters);
      activeCamera.updateProjectionMatrix();

      // Defer studio offscreen thumbnails & non-boot GLBs so first interaction is never blocked
      window.setTimeout(() => {
        try {
          weaponStudioService.ensureAllWeaponPhotographs(this.assets);
        } catch {
          // Non-fatal
        }
        void this.assets
          .warmRemainingModelsInBackground()
          .then(() => {
            weaponStudioService.ensureAllWeaponPhotographs(this.assets);
          })
          .catch(() => undefined);
      }, 150);

      activeRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      activeRenderer.toneMappingExposure = 0.98;
      activeRenderer.shadowMap.enabled = profile.shadowsEnabled;
      activeRenderer.shadowMap.type = THREE.PCFShadowMap;
      activeRenderer.shadowMap.autoUpdate = false;
      activeRenderer.shadowMap.needsUpdate = true;

      this.physics.buildFromMap(this.mapDef);
      this.mapRenderer = new MapRenderer(this.assets, profile);
      this.mapRenderer.buildMap(activeScene, this.mapDef, this.physics.compiledTerrain);
      this.mapRenderer.setWeatherRainEnabled(this.settings.weatherEffects !== false);

      this.viewModel = new WeaponViewModel(this.assets);
      this.viewModel.setFaction(this.playerFaction);
      activeCamera.add(this.viewModel.rig);
      activeScene.add(activeCamera);
      this.viewModel.equipWeapon(this.weapons.activeConfig);

      // Pre-compile combat VFX shaders safely without risking boot readiness
      try {
        this.viewModel.rig.visible = true;
        this.viewModel.setPrewarmVisible(true);
        this.mapRenderer.prewarmCombatShaders(activeRenderer, activeScene, activeCamera);
      } catch (err) {
        console.warn('[GameEngine] Shader prewarm skipped:', err);
      } finally {
        this.viewModel.setPrewarmVisible(false);
        this.viewModel.rig.visible = false;
      }

      activeScene.add(this.entitiesRoot);
      this.artilleryMortar = new ArtilleryMortarVisual(this.entitiesRoot);
      this.aiSystem = new EnemyAISystem(this.assets, this.entitiesRoot);
      this.aiSystem.setPassengerSystem(this.passengerSystem);
      this.missionManager = new MissionManager(
        this.assets,
        this.entitiesRoot,
        missionUiController.progressTracker
      );
      this.missionManager.squad.setPassengerSystem(this.passengerSystem);
      this.missionLocationManager = new MissionLocationManager(
        this.assets,
        this.entitiesRoot,
        this.missionManager.events
      );
      this.openWorldSquad = new SquadManager(
        this.assets,
        this.entitiesRoot,
        this.missionManager.events
      );
      this.openWorldSquad.setPassengerSystem(this.passengerSystem);
      this.vehicleManager = new VehicleManager(this.assets, this.entitiesRoot, this.audio);
      this.audio.voiceEvents.bindMissionEvents(this.missionManager.events);
      this.audio.missionAudio.onEnterMissionBriefing();
      missionUiController.attachMissionManager(this.missionManager);
      void missionUiController.progressTracker.syncFromBackendIfAuthenticated();
      this.colyseusMp = new ColyseusMultiplayerManager(this.assets, this.entitiesRoot, {
        onLobbyStateChanged: (snap) => {
          this.privateLobbyState = snap;
          this.onPrivateLobbyChanged?.(snap);
        },
        onMatchCountdown: () => {
          this.audio.play2D('weapon_switch', 0.6, 0.02);
        },
        onMatchStarted: ({
          mode,
          ruleset,
          mapId,
          mapVersion,
          localTeam,
          spawnX,
          spawnY,
          spawnZ,
          spawnYaw,
          scoreLimit,
          durationSec,
          roundNumber,
          roundPhase,
          roundPhaseTimerSec,
        }) => {
          this.ensureTerrainMode(false, mapId, mapVersion, [spawnX, spawnZ]);
          this.missionManager?.clearRuntimeEntities();
          this.aiSystem.clearBots();
          this.isMultiplayer = true;
          this.isPrivateColyseusMp = true;
          this.activeMode = mode === 'DUEL_1V1' ? 'SOLO_SKIRMISH' : 'TDM';
          this.playerFaction = localTeam;
          this.resetCommonMatchState();
          this.mpRuleset = ruleset;
          this.mpRoundNumber = roundNumber;
          this.mpRoundPhase = roundPhase;
          this.mpRoundPhaseTimerSec = roundPhaseTimerSec;
          if (ruleset === 'ELIMINATION_BO5') {
            this.medkits = 0;
          }
          // Use the exact same clean battlefield visual presentation for the active multiplayer arena
          this.configureObjectiveVisuals('CAMPAIGN_MISSION');
          this.mpSteppedPhysicsDt = 0;
          this.mpCapturedJump = false;
          this.mpVehicleSendAccumulator = 0;
          this.scoreLimit = scoreLimit;
          this.matchTimerSec = durationSec;
          this.viewModel.setFaction(localTeam);
          this.player.resetAt([spawnX, spawnY, spawnZ], this.physics);
          this.fpCamera.setOrientation(spawnYaw, 0);
          this.screenState = 'IN_GAME';
          this.viewModel.rig.visible = true;
          void this.audio.unlockAndInit();
          this.audio.missionAudio.onMissionGameplayStart(localTeam);
          this.requestPointerLock();
          this.emitSnapshot();
        },
        onRoundStarted: ({
          roundNumber,
          sidesSwitched,
          localTeam,
          spawnX,
          spawnY,
          spawnZ,
          spawnYaw,
          tatmadawScore,
          eaoScore,
          matchTimerSec,
          roundPhase,
          roundPhaseTimerSec,
        }) => {
          this.playerFaction = localTeam;
          this.viewModel.setFaction(localTeam);
          this.mpRoundNumber = roundNumber;
          this.mpSidesSwitched = sidesSwitched;
          this.tatmadawScore = tatmadawScore;
          this.eaoScore = eaoScore;
          this.matchTimerSec = matchTimerSec;
          this.mpRoundPhase = roundPhase;
          this.mpRoundPhaseTimerSec = roundPhaseTimerSec;
          this.mpRoundWinnerTeam = '';
          this.health = this.maxHealth;
          this.medkits = this.mpRuleset === 'ELIMINATION_BO5' ? 0 : HEAL_CONSTANTS.STARTING_MEDKITS;
          this.isHealing = false;
          this.healProgress = 0;
          this.respawnCountdown = 0;
          this.spectatorTargetCallsign = null;
          this.weapons.refillAllAmmo();
          this.artillery.reset((g) => this.mapRenderer?.removeSceneGroup(g));
          this.artilleryMortar?.reset();
          this.player.resetAt([spawnX, spawnY, spawnZ], this.physics);
          this.fpCamera.setOrientation(spawnYaw, 0);
          this.scoreNotification = {
            text: `ROUND ${roundNumber} // BATTLE STATIONS`,
            bonus: sidesSwitched ? 'SIDES SWITCHED — NEW STARTING BASE' : null,
            timestamp: performance.now(),
          };
          this.audio.play2D('weapon_switch', 0.72, 0.02);
          this.emitSnapshot();
        },
        onRoundEnded: ({ roundNumber, winnerTeam, tatmadawScore, eaoScore, sidesSwitchedNext }) => {
          this.mpRoundWinnerTeam = winnerTeam;
          this.tatmadawScore = tatmadawScore;
          this.eaoScore = eaoScore;
          const winnerLabel =
            winnerTeam === 'DRAW'
              ? 'ROUND DRAWN'
              : `${winnerTeam === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO FORCES'} WINS ROUND ${roundNumber}`;
          this.scoreNotification = {
            text: winnerLabel,
            bonus: sidesSwitchedNext ? 'SIDES SWITCHING NEXT ROUND' : null,
            timestamp: performance.now(),
          };
          this.emitSnapshot();
        },
        onServerReconcilePosition: (x, y, z) => {
          this.player.feetPos.set(x, y, z);
          this.physics.setPlayerPosition(x, y, z);
        },
        onAuthoritativeSelfSync: (sync) => {
          if (!this.isPrivateColyseusMp) return;
          if (sync.hp < this.health && sync.hp > 0) {
            this.timeSinceLastHit = 0;
          }
          this.health = sync.hp;
          this.medkits = sync.medkits;
          this.isHealing = sync.isHealing;
          this.healProgress = sync.healProgress;
          this.respawnCountdown = sync.alive ? 0 : Math.max(0, sync.respawnTimerSec);
          this.tatmadawScore = sync.tatmadawScore;
          this.eaoScore = sync.eaoScore;
          this.matchTimerSec = sync.matchTimerSec;
          this.scoreLimit = sync.scoreLimit;
          this.mpRuleset = sync.ruleset;
          this.mpRoundNumber = sync.roundNumber;
          this.mpRoundPhase = sync.roundPhase;
          this.mpRoundPhaseTimerSec = sync.roundPhaseTimerSec;
          this.mpSidesSwitched = sync.sidesSwitched;
          this.mpRoundWinnerTeam = sync.roundWinnerTeam;
          this.mpCaptureOwner = sync.captureOwner;
          this.mpCaptureLeadingTeam = sync.captureLeadingTeam;
          this.mpCaptureProgress = sync.captureProgress;
          this.mpCaptureContested = sync.captureContested;
          this.localKills = sync.kills;
          this.localDeaths = sync.deaths;
          this.localHeadshots = sync.headshots;
          this.localScore = sync.score;
          if (sync.vehicleId) {
            this.viewModel.rig.visible = false;
            this.player.input.fireHeld = false;
            this.player.input.adsHeld = false;
          } else {
            this.tankOpticZoomHeld = false;
            this.heliFireHeld = false;
            this.touchHeliAscend = false;
            this.touchHeliDescend = false;
            if (this.screenState === 'IN_GAME' && this.health > 0 && !this.isDroneFpActive) {
              this.viewModel.rig.visible = true;
            }
          }
          const slotChanged = this.weapons.syncAuthoritativeSlotState(
            sync.activeWeaponId,
            sync.ammoInMag,
            sync.ammoReserve,
            sync.isReloading
          );
          if (slotChanged && this.viewModel) {
            this.viewModel.equipWeapon(this.weapons.activeConfig);
          }
        },
        onTankShotFx: (fx) => {
          const muzzle = new THREE.Vector3();
          const hasMuzzle = this.vehicleManager?.getTankMuzzleWorldPos(fx.vehicleId, muzzle) ?? false;
          const startPos = hasMuzzle ? muzzle : fx.origin;
          const isHeli = fx.weaponId === 'heli_cannon';
          if (isHeli) {
            this.audio.play3D('heli_missile_fire', startPos, 1.05, 10, 185, 0.04);
            this.mapRenderer.spawnTracer(startPos, fx.endPoint);
            this.mapRenderer.spawnBlastCraterAndExplosion(fx.endPoint, new THREE.Vector3(0, 1, 0), 0.55);
            this.audio.play3D('explosion', fx.endPoint, 0.72, 8, 135, 0.04);
            if (fx.attackerId === this.colyseusMp?.selfPlayerId && this.camera) {
              this.fpCamera.applyWeaponRecoil(0.65, (Math.random() - 0.5) * 0.25);
            }
          } else {
            this.audio.play3D('rpg_launch', startPos, 1.15, 10, 180, 0.03);
            this.mapRenderer.spawnTracer(startPos, fx.endPoint);
            this.mapRenderer.spawnBlastCraterAndExplosion(fx.endPoint, new THREE.Vector3(0, 1, 0), 1.35);
            this.audio.play3D('explosion', fx.endPoint, 1.35, 9, 175, 0.04);
            if (fx.attackerId === this.colyseusMp?.selfPlayerId && this.camera) {
              this.fpCamera.applyWeaponRecoil(3.4, (Math.random() - 0.5) * 0.9);
            }
          }
        },
        onVehicleDestroyedFx: (fx) => {
          this.mapRenderer.spawnBlastCraterAndExplosion(fx.pos, new THREE.Vector3(0, 1, 0), 1.55);
          this.audio.play3D('explosion', fx.pos, 1.45, 9, 165, 0.04);
        },
        onArtilleryLaunchFx: (fx) => {
          if (fx.attackerId !== this.colyseusMp?.selfPlayerId) {
            this.audio.play3D('rpg_launch', fx.origin, 0.85, 16, 260, 0.04, 0.66);
            const tGroundY = this.sampleActiveTerrainHeight(fx.targetX, fx.targetZ);
            this.audio.play3D(
              'bomb_whistle',
              new THREE.Vector3(fx.targetX, tGroundY + 25, fx.targetZ),
              1.05,
              18,
              240,
              0.03,
              0.84
            );
          }
        },
        onArtilleryImpactFx: (fx) => {
          this.mapRenderer?.spawnBlastCraterAndExplosion(fx.pos, new THREE.Vector3(0, 1, 0), 1.75);
          this.audio.play3D('explosion', fx.pos, 1.45, 14, 240, 0.04);
          const distToPlayer = this.player.feetPos.distanceTo(fx.pos);
          if (distToPlayer < 45) {
            const shake = Math.max(2.0, (1 - distToPlayer / 45) * 14.0);
            this.fpCamera.triggerLandingImpulse(shake);
          }
        },
        onHealCompleted: (pkt) => {
          this.health = pkt.hp;
          this.medkits = pkt.medkits;
          this.isHealing = false;
          this.healProgress = 0;
          this.audio.play2D('reload_mag_in', 0.85, 0.04);
          this.scoreNotification = {
            text: '+55 FIELD MEDKIT APPLIED',
            bonus: `${pkt.medkits} MEDKIT${pkt.medkits === 1 ? '' : 'S'} REMAINING`,
            timestamp: performance.now(),
          };
          this.emitSnapshot();
        },
        onRemoteShotFx: (fx) => {
          const wCfg = WEAPON_REGISTRY[fx.weaponId];
          if (wCfg) {
            this.audio.play3D(
              wCfg.audioFire as Parameters<SpatialAudioEngine['play2D']>[0],
              fx.origin,
              wCfg.isRocketLauncher ? 1.05 : 0.85,
              9.0,
              260.0,
              0.04
            );
          }

          // Explosive ordnance (RPG-7, M79 40mm Grenade, UAV Drone Bomber) -> 3D flying projectile + full fireball explosion!
          if (fx.isExplosive || wCfg?.isRocketLauncher) {
            const dist = fx.origin.distanceTo(fx.endPoint);
            if (fx.weaponId === 'drone_bomber' || dist < 6.0) {
              const upNormal = new THREE.Vector3(0, 1, 0);
              this.detonateExplosiveOrdnance(
                fx.weaponId,
                fx.endPoint,
                upNormal,
                null,
                fx.team,
                'HOSTILE',
                false
              );
            } else {
              const dir = fx.endPoint.clone().sub(fx.origin).normalize();
              const isGrenade = wCfg?.projectileType === 'GRENADE';
              this.spawnOrdnanceProjectile(
                fx.weaponId,
                isGrenade,
                fx.origin.clone().addScaledVector(dir, 0.55),
                dir,
                fx.team,
                'HOSTILE',
                false,
                fx.endPoint.clone()
              );
            }
            return;
          }

          this.mapRenderer.spawnTracer(fx.origin, fx.endPoint);
          // Render bullet impact sparks/decals & 3D impact sound for enemy/allied gunfire
          const worldCheck = this.physics.castWorldRay(
            fx.origin,
            fx.dir,
            fx.origin.distanceTo(fx.endPoint) + 1.5
          );
          if (worldCheck) {
            this.mapRenderer.spawnBulletDecal(
              worldCheck.point,
              worldCheck.normal,
              worldCheck.surfaceType
            );
            this.audio.playSurfaceImpact(worldCheck.surfaceType, worldCheck.point, 0.48);
          } else {
            this.mapRenderer.spawnBulletDecal(
              fx.endPoint,
              fx.dir.clone().negate(),
              'dirt'
            );
          }
        },
        onRemoteReloadFx: (fx) => {
          this.audio.play3D('gun_reload', fx.pos, 0.68, 3.0, 44.0, 0.04);
        },
        onRemoteFootstepFx: (pos, sprinting, crouched) => {
          this.audio.playRemoteFootstep(pos, sprinting, crouched);
        },
        onHitConfirmed: (hitbox, fatal) => {
          const hs = hitbox === 'HEAD';
          this.lastHitmarker = { timestamp: performance.now(), headshot: hs, fatal };
          this.audio.play2D(hs ? 'headshot' : 'hitmarker', 0.85, 0.02);
          if (fatal) {
            this.scoreNotification = {
              text: '+100 ENEMY ELIMINATED',
              bonus: hs ? '+25 HEADSHOT PRECISION' : null,
              timestamp: performance.now(),
            };
          }
          this.emitSnapshot();
        },
        onLocalDamageTaken: (hpRemaining, origin, damage) => {
          this.health = hpRemaining;
          this.timeSinceLastHit = 0;
          this.combatStress = Math.min(1, this.combatStress + 0.45);
          this.audio.play2D('impact_flesh', 0.72, 0.04);
          if (damage > 0) this.recordDamageIndicator(origin, damage);
          this.emitSnapshot();
        },
        onKillEvent: (entry, isLocalVictim) => {
          this.pushKillFeed(
            entry.killer,
            entry.killerTeam,
            entry.victim,
            entry.victimTeam,
            entry.weaponName,
            entry.headshot
          );
          if (isLocalVictim) {
            this.artillery.equipped = false;
            this.artilleryMortar?.stow();
            this.audio.voiceEvents.onMultiplayerCasualty();
          }
        },
        onPlayerRespawned: (pos, yaw) => {
          this.player.resetAt([pos.x, pos.y, pos.z], this.physics);
          this.fpCamera.setOrientation(yaw, 0);
          this.health = this.maxHealth;
          this.respawnCountdown = 0;
          this.weapons.refillAllAmmo();
          this.emitSnapshot();
        },
        onMatchEnded: (summary) => {
          const isZombieMode = this.colyseusMp.getLobbySnapshot().mode === 'ZOMBIE_COOP';
          const localWon =
            summary.winnerTeam !== 'DRAW' &&
            (summary.winnerPlayerId
              ? summary.winnerPlayerId === this.colyseusMp.selfPlayerId
              : summary.winnerTeam === this.playerFaction);
          this.winnerText = isZombieMode
            ? localWon
              ? 'VICTORY // CITY LIBERATED FROM ZOMBIE OUTBREAK'
              : 'DEFEAT // CITY FELL TO ZOMBIE HORDE'
            : summary.winnerTeam === 'DRAW'
              ? 'MATCH TIED // TACTICAL DRAW'
              : localWon
                ? `VICTORY // ${summary.winnerTeam === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO FORCES'} TRIUMPHANT`
                : `DEFEAT // ${summary.winnerTeam === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO FORCES'} VICTORY`;
          if (localWon) {
            this.audio.missionAudio.triggerMissionVictorySequence({
              missionId: 'op_01_river_outpost',
              missionType: 'OUTPOST_CAPTURE',
              playerFaction: this.playerFaction,
            });
          } else {
            this.audio.missionAudio.triggerMissionDefeatSequence(this.playerFaction);
          }
          this.screenState = 'GAME_OVER';
          this.releasePointerLock();
          this.emitSnapshot();
        },
      });

      this.netClient = new MultiplayerClient(this.assets, this.mapRenderer.root, {
        onServerReconcile: (authFeetPos) => {
          this.player.feetPos.copy(authFeetPos);
          this.physics.setPlayerPosition(authFeetPos.x, authFeetPos.y, authFeetPos.z);
        },
        onLocalDamageTaken: (hpRemaining, origin) => {
          const dmg = Math.max(0, this.health - hpRemaining);
          this.health = hpRemaining;
          this.timeSinceLastHit = 0;
          this.combatStress = Math.min(1, this.combatStress + 0.45);
          if (dmg > 0) this.recordDamageIndicator(origin, dmg);
          if (this.health <= 0 && this.respawnCountdown <= 0) {
            this.localDeaths += 1;
            this.respawnCountdown = 3.5;
          }
          this.emitSnapshot();
        },
        onHitConfirmed: (hitbox, fatal) => {
          const hs = hitbox === 'HEAD';
          this.lastHitmarker = { timestamp: performance.now(), headshot: hs, fatal };
          this.audio.play2D(hs ? 'headshot' : 'hitmarker', 0.85, 0.02);
          if (fatal) {
            this.localKills += 1;
            if (hs) this.localHeadshots += 1;
            this.localScore += hs ? 125 : 100;
            this.scoreNotification = {
              text: '+100 ENEMY SOLDIER ELIMINATED',
              bonus: hs ? '+25 HEADSHOT PRECISION' : null,
              timestamp: performance.now(),
            };
          }
          this.emitSnapshot();
        },
        onKillFeed: (killer, killerTeam, victim, victimTeam, weaponId, headshot) => {
          this.pushKillFeed(
            killer,
            killerTeam,
            victim,
            victimTeam,
            WEAPON_REGISTRY[weaponId].name,
            headshot
          );
        },
        onMatchEnded: (winnerText) => {
          this.winnerText = winnerText;
          this.screenState = 'GAME_OVER';
          this.releasePointerLock();
          this.emitSnapshot();
        },
      });

      this.colyseusMp.setVehicleManager(this.vehicleManager);
      this.bindDomControls();
      this.initialized = true;
      if (this.pendingCampaignLaunch) {
        const queuedMission = this.pendingCampaignLaunch;
        this.pendingCampaignLaunch = null;
        this.startCampaignMission(queuedMission.missionId, queuedMission.difficulty);
      } else if (this.pendingSoloLaunch) {
        const queued = this.pendingSoloLaunch;
        this.pendingSoloLaunch = null;
        this.startSoloMatch(queued.mode, queued.arenaMapId);
      } else {
        this.emitSnapshot();
      }
      };

      this.initPromise = runInit();
      try {
        await this.initPromise;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[GameEngine] initializeScene failed:', err);
        this.initError = msg;
        this.emitSnapshot();
        throw err;
      } finally {
        this.initPromise = null;
      }
    } else {
      // Ensure HMR scene/camera remounts stay attached to the preloaded rainforest world
      if (this.mapRenderer && !scene.children.includes(this.mapRenderer.root)) {
        scene.add(this.mapRenderer.root);
        scene.environment = this.assets.buildEnvironmentMap(renderer);
        scene.background = new THREE.Color(0x6d8e9c);
        scene.fog = new THREE.FogExp2(0x9fb8aa, 0.0042);
      }
      if (this.viewModel && !camera.children.includes(this.viewModel.rig)) {
        camera.add(this.viewModel.rig);
      }
      if (!scene.children.includes(camera)) {
        scene.add(camera);
      }
      this.emitSnapshot();
    }
  }

  public renderSceneFrame(): void {
    if (!this.renderer || !this.scene || !this.camera) return;
    const profile = QUALITY_PROFILES[this.settings.graphicsPreset];
    if (profile.shadowsEnabled) {
      this.shadowFrameCounter++;
      const camMoved =
        Math.hypot(
          this.camera.position.x - this.lastShadowCamX,
          this.camera.position.z - this.lastShadowCamZ
        ) >= 2.4;
      const shadowStride = (this.aiSystem?.bots.length ?? 0) > 35 ? 5 : 4;
      if (camMoved || this.shadowFrameCounter >= shadowStride) {
        this.shadowFrameCounter = 0;
        this.lastShadowCamX = this.camera.position.x;
        this.lastShadowCamZ = this.camera.position.z;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    if (profile.postProcessing) {
      const samples = profile.preset === 'ULTRA' || profile.preset === 'HIGH' ? 2 : 0;
      const aoStrength = this.settings.ambientOcclusion !== false ? profile.aoStrength : 0;
      this.postFx.render(this.renderer, this.scene, this.camera, samples, this.combatStress, aoStrength);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private bindDomControls(): void {
    if (this.domControlsBound) return;
    this.domControlsBound = true;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('resize', this.onViewportResize);
    window.addEventListener('orientationchange', this.onViewportResize);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('contextmenu', (e) => {
      if (this.screenState === 'IN_GAME') e.preventDefault();
    });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private lastDetectedTouch = false;
  private lastDetectedPortrait = false;

  private detectHardwareTouch(): boolean {
    if (typeof window === 'undefined') return false;
    const coarse =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const points = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
    return coarse || points || window.innerWidth <= 900;
  }

  public get isPortraitView(): boolean {
    if (typeof window === 'undefined') return false;
    return window.innerHeight > window.innerWidth;
  }

  public get isTouchActive(): boolean {
    if (this.settings.touchControls === 'ON') return true;
    if (this.settings.touchControls === 'OFF') return false;
    return this.detectHardwareTouch();
  }

  private onViewportResize = (): void => {
    const nowTouch = this.detectHardwareTouch();
    const nowPortrait = this.isPortraitView;
    if (nowTouch !== this.lastDetectedTouch || nowPortrait !== this.lastDetectedPortrait) {
      this.lastDetectedTouch = nowTouch;
      this.lastDetectedPortrait = nowPortrait;
      this.emitSnapshot();
    }
  };

  public async requestLandscapeFullscreen(): Promise<void> {
    if (typeof document === 'undefined') return;
    try {
      const docEl = document.documentElement;
      if (!document.fullscreenElement && typeof docEl.requestFullscreen === 'function') {
        await docEl.requestFullscreen();
      }
      const scr = window.screen as Screen & {
        readonly orientation?: { lock?: (mode: string) => Promise<void> };
      };
      if (scr.orientation && typeof scr.orientation.lock === 'function') {
        await scr.orientation.lock('landscape');
      }
    } catch {
      // iOS Safari or non-fullscreen contexts deny programmatic orientation lock gracefully
    } finally {
      this.emitSnapshot();
    }
  }

  private onWindowBlur = (): void => {
    this.clearTransientInputs();
    this.emitSnapshot();
  };

  // ===========================================================================
  // Multi-Touch Mobile Controls API (Decoupled from DOM touch events)
  // ===========================================================================
  public setTouchMoveVector(analogX: number, analogZ: number): void {
    this.player.input.analogMoveX = THREE.MathUtils.clamp(analogX, -1, 1);
    this.player.input.analogMoveZ = THREE.MathUtils.clamp(analogZ, -1, 1);
  }

  public applyTouchLook(dx: number, dy: number): void {
    if (this.screenState !== 'IN_GAME' || this.isFullMapOpen) return;
    if (this.vehicleManager?.getPlayerVehicle()) {
      this.vehicleMouseDeltaX += dx * 1.45;
      this.vehicleMouseDeltaY += (this.settings.invertY ? -dy : dy) * 1.25;
      return;
    }
    const adsBlend = this.viewModel?.adsBlend ?? 0;
    this.fpCamera.consumeMouseLook(
      dx * 1.45,
      dy * 1.25,
      this.settings,
      adsBlend > 0.5,
      adsBlend,
      this.camera?.fov
    );
  }

  public setTouchFire(held: boolean): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME' || this.isFullMapOpen) {
      this.player.input.fireHeld = false;
      this.heliFireHeld = false;
      return;
    }
    const mounted = this.vehicleManager?.getPlayerVehicle();
    if (!mounted && this.artillery.equipped && this.isArtilleryAvailable() && !this.isDroneFpActive) {
      if (held) {
        this.fireArtilleryFromCrosshair();
      }
      this.player.input.fireHeld = false;
      return;
    }
    if (
      this.isPrivateColyseusMp &&
      mounted &&
      (mounted.typeId === 'tank' || mounted.typeId === 'helicopter') &&
      this.vehicleManager?.activePlayerSeatIndex === 0
    ) {
      if (mounted.typeId === 'helicopter') {
        this.heliFireHeld = held;
      }
      if (held) this.tryFireNetworkTankCannon();
      return;
    }
    if (held && !this.player.input.fireHeld) {
      this.player.input.fireJustPressed = true;
    }
    this.player.input.fireHeld = held;
  }

  public setTouchHeliAltitude(ascend: boolean, descend: boolean): void {
    void this.audio.unlockAndInit();
    this.touchHeliAscend = ascend;
    this.touchHeliDescend = descend;
  }

  public setTouchAds(held: boolean): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME' || this.isFullMapOpen) {
      this.player.input.adsHeld = false;
      return;
    }
    this.player.input.adsHeld = held;
    this.emitSnapshot();
  }

  public toggleTouchAds(): void {
    this.setTouchAds(!this.player.input.adsHeld);
  }

  public triggerTouchJump(): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME') return;
    this.player.input.jumpQueued = true;
  }

  public toggleTouchCrouch(): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME') return;
    this.player.input.crouch = !this.player.input.crouch;
    this.emitSnapshot();
  }

  public triggerTouchReload(): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME' || this.isDroneFpActive) return;
    if (this.weapons.startReload()) {
      this.emitSnapshot();
    }
  }

  public setTouchInteract(held: boolean): void {
    void this.audio.unlockAndInit();
    if (held && !this.interactHeld) {
      this.interactJustPressed = true;
    }
    this.interactHeld = held;
  }

  public triggerSelfHeal(): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME' || this.health <= 0 || this.health >= this.maxHealth) return;
    if (this.isPrivateColyseusMp && this.mpRuleset === 'ELIMINATION_BO5') return;
    if (this.isPrivateColyseusMp && this.colyseusMp?.connected) {
      if (this.medkits > 0 && !this.isHealing) {
        this.colyseusMp.sendHealCommand();
        this.audio.play2D('reload_mag_out', 0.5, 0.04);
      }
      return;
    }
    // Solo fallback quick-heal with shared medkit count
    if (this.medkits > 0) {
      this.medkits -= 1;
      this.health = Math.min(this.maxHealth, this.health + HEAL_CONSTANTS.HEAL_AMOUNT);
      this.audio.play2D('reload_mag_in', 0.8, 0.04);
      this.scoreNotification = {
        text: '+55 FIELD MEDKIT APPLIED',
        bonus: `${this.medkits} MEDKIT${this.medkits === 1 ? '' : 'S'} REMAINING`,
        timestamp: performance.now(),
      };
      this.emitSnapshot();
    }
  }

  private tryFireNetworkTankCannon(): void {
    if (!this.isPrivateColyseusMp || !this.colyseusMp?.connected || !this.vehicleManager) return;
    const veh = this.vehicleManager.getPlayerVehicle();
    if (
      !veh ||
      (veh.typeId !== 'tank' && veh.typeId !== 'helicopter') ||
      this.vehicleManager.activePlayerSeatIndex !== 0
    ) {
      return;
    }
    if (veh.cannonCooldownSec > 0.04) return;
    veh.cannonCooldownSec = veh.typeId === 'helicopter' ? 0.18 : 2.4;
    const aim = this.vehicleManager.getNetworkTurretAim();
    if (veh.typeId === 'tank') {
      this.vehicleManager.triggerTankRecoil(veh.id);
    }
    this.colyseusMp.sendTankFireCommand(aim.yaw, aim.pitch);
  }

  public isArtilleryAvailable(): boolean {
    return !this.isMultiplayer || this.isPrivateColyseusMp;
  }

  public selectArtillerySlot(): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME' || !this.isArtilleryAvailable()) return;
    if (this.vehicleManager?.getPlayerVehicle()) return;
    if (this.isDroneFpActive) this.exitDroneFpMode();
    if (!this.artillery.equipped) {
      this.artillery.equipped = true;
      this.player.input.fireHeld = false;
      this.player.input.adsHeld = false;
      this.artilleryMortar?.beginPrepare(
        this.player.feetPos,
        this.fpCamera.yaw,
        (x, z) => this.sampleActiveWalkableHeight(x, z)
      );
      this.audio.play2D('weapon_switch', 0.6, 0.03);
      this.emitSnapshot();
    }
  }

  public pinArtilleryTarget(x: number, z: number): void {
    if (!this.isArtilleryAvailable()) return;
    const halfX = this.mapDef.boundsHalfX ?? this.mapDef.boundsHalfExtent;
    const halfZ = this.mapDef.boundsHalfZ ?? this.mapDef.boundsHalfExtent;
    const pin = this.artillery.setPin(x, z, halfX, halfZ);
    if (pin) {
      this.audio.play2D('weapon_switch', 0.5, 0.03);
      this.emitSnapshot();
    }
  }

  public clearArtilleryPin(): void {
    this.artillery.clearPin();
    this.emitSnapshot();
  }

  private raycastArtilleryAimTarget(): THREE.Vector3 | null {
    if (!this.camera) return null;
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const maxRange = ARTILLERY_120MM_CONFIG.DIRECT_AIM_MAX_RANGE_METERS;
    const hit = this.physics.castWorldRay(origin, dir, maxRange);
    if (hit) {
      return hit.point;
    }
    // Fallback terrain raymarch for long-range terrain / distant hills beyond Rapier collider span
    if (dir.y < -0.015) {
      for (let d = 14; d <= maxRange; d += 8) {
        const px = origin.x + dir.x * d;
        const py = origin.y + dir.y * d;
        const pz = origin.z + dir.z * d;
        const gy = this.sampleActiveTerrainHeight(px, pz);
        if (py <= gy) {
          return new THREE.Vector3(px, gy, pz);
        }
      }
    }
    return null;
  }

  public fireArtilleryAt(targetX: number, targetZ: number): boolean {
    if (this.screenState !== 'IN_GAME' || this.health <= 0 || !this.isArtilleryAvailable()) {
      return false;
    }
    if (this.isPrivateColyseusMp && this.mpRoundPhase !== 'ACTIVE') {
      return false;
    }
    if (this.artillery.equipped && this.artilleryMortar && !this.artilleryMortar.isPrepared) {
      this.audio.play2D('dry_fire', 0.5, 0.02);
      return false;
    }
    const halfX = this.mapDef.boundsHalfX ?? this.mapDef.boundsHalfExtent;
    const halfZ = this.mapDef.boundsHalfZ ?? this.mapDef.boundsHalfExtent;
    const res = this.artillery.fireSalvo({
      targetX,
      targetZ,
      boundsHalfX: halfX,
      boundsHalfZ: halfZ,
      attackerFaction: this.playerFaction,
      attackerCallsign: this.localCallsign,
    });
    if (!res.ok || !res.pin) {
      this.audio.play2D('dry_fire', 0.58, 0.02);
      this.emitSnapshot();
      return false;
    }
    if (this.isPrivateColyseusMp && this.colyseusMp) {
      this.colyseusMp.sendArtilleryFireCommand(res.pin.x, res.pin.z);
    }
    if (this.activeMode === 'BAGO_OPEN_WORLD') {
      this.aiSystem?.notifyPlayerWeaponFiredInRoam();
    }
    this.scoreNotification = {
      text: `120MM ARTILLERY FIRED (${res.pin.x}, ${res.pin.z})`,
      bonus: '3× 120MM HE SHELLS INBOUND • ၁၂၀ မမ ပစ်ခတ်ပြီး',
      timestamp: performance.now(),
    };
    this.emitSnapshot();
    return true;
  }

  public firePinnedArtillery(): boolean {
    const pin = this.artillery.getPin();
    if (!pin) return false;
    return this.fireArtilleryAt(pin.x, pin.z);
  }

  public fireArtilleryFromCrosshair(): boolean {
    const aimPt = this.raycastArtilleryAimTarget();
    if (aimPt) {
      return this.fireArtilleryAt(aimPt.x, aimPt.z);
    }
    const existingPin = this.artillery.getPin();
    if (existingPin) {
      return this.fireArtilleryAt(existingPin.x, existingPin.z);
    }
    this.audio.play2D('dry_fire', 0.55, 0.02);
    return false;
  }

  public switchToWeaponSlot(slotIdx: 0 | 1 | 2): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME') return;
    if (this.isDroneFpActive) this.exitDroneFpMode();
    const wasArtillery = this.artillery.equipped;
    this.artillery.equipped = false;
    this.artilleryMortar?.stow();
    const switched = this.weapons.switchSlot(slotIdx);
    if (switched || wasArtillery) {
      this.viewModel.equipWeapon(this.weapons.activeConfig);
      if (this.isPrivateColyseusMp) this.flushPrivateMpMoveInput(true);
      this.emitSnapshot();
    }
  }

  public toggleDroneMode(): void {
    void this.audio.unlockAndInit();
    if (this.screenState !== 'IN_GAME') return;
    if (this.isDroneFpActive) {
      this.exitDroneFpMode();
    } else if (
      !this.isMultiplayer &&
      (this.playerFaction === 'EAO' ||
        this.activeMode === 'PRACTICE_RANGE' ||
        this.weapons.activeConfig.id === 'drone_bomber')
    ) {
      this.enterDroneFpMode(2);
    }
  }

  private onPointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.canvasEl;
    if (!wasLocked && this.pointerLocked) {
      this.pointerLockAcquiredAtMs = performance.now();
    }
    if (
      wasLocked &&
      !this.pointerLocked &&
      this.screenState === 'IN_GAME' &&
      !this.isFullMapOpen
    ) {
      this.screenState = 'PAUSED';
    }
    this.emitSnapshot();
  };

  public toggleTacticalMap(): void {
    if (this.screenState !== 'IN_GAME') return;
    this.setTacticalMapOpen(!this.isFullMapOpen);
  }

  public setTacticalMapOpen(open: boolean): void {
    if (open && this.screenState !== 'IN_GAME') return;
    this.isFullMapOpen = open;
    if (open) {
      this.clearTransientInputs();
      this.releasePointerLock();
    } else if (this.screenState === 'IN_GAME') {
      this.requestPointerLock();
    }
    this.emitSnapshot();
  }

  public requestPointerLock(): void {
    void this.audio.unlockAndInit();
    if (this.isTouchActive) return;
    if (this.canvasEl && document.pointerLockElement !== this.canvasEl) {
      try {
        // Request raw unadjusted mouse movement (disables OS mouse acceleration for smooth FPS aiming)
        const lockEl = this.canvasEl as HTMLCanvasElement & {
          requestPointerLock(options?: { unadjustedMovement?: boolean }): Promise<void> | void;
        };
        const result = lockEl.requestPointerLock({ unadjustedMovement: true });
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => {
            try {
              void this.canvasEl?.requestPointerLock();
            } catch {
              // Headless browser fallback
            }
          });
        }
      } catch {
        try {
          void this.canvasEl.requestPointerLock();
        } catch {
          // Headless browser fallback
        }
      }
    }
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.screenState !== 'IN_GAME') {
      if (e.code === 'Escape' && this.screenState === 'PAUSED') {
        this.resumeMatch();
      }
      return;
    }

    if (this.isFullMapOpen) {
      if (e.code === 'KeyM' || e.code === 'Escape') {
        e.preventDefault();
        this.setTacticalMapOpen(false);
      } else if (e.code === 'KeyG' && this.activeMode === 'CAMPAIGN_MISSION') {
        this.missionManager?.issueSquadCommand('FOLLOW', this.player.feetPos);
      } else if (e.code === 'KeyH' && this.activeMode === 'CAMPAIGN_MISSION') {
        this.missionManager?.issueSquadCommand('HOLD', this.player.feetPos);
      } else if (e.code === 'KeyJ' && this.activeMode === 'CAMPAIGN_MISSION') {
        this.missionManager?.issueSquadCommand('REGROUP', this.player.feetPos);
      }
      return;
    }

    switch (e.code) {
      case 'KeyM':
        e.preventDefault();
        this.toggleTacticalMap();
        break;
      case 'KeyW':
        this.player.input.forward = true;
        break;
      case 'KeyS':
        this.player.input.backward = true;
        break;
      case 'KeyA':
        this.player.input.left = true;
        break;
      case 'KeyD':
        this.player.input.right = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.player.input.sprint = true;
        break;
      case 'KeyC':
      case 'ControlLeft':
        this.player.input.crouch = true;
        if (this.player.input.prone) this.player.input.prone = false;
        break;
      case 'KeyZ':
        if (!e.repeat) {
          this.player.input.prone = !this.player.input.prone;
          if (this.player.input.prone) this.player.input.crouch = false;
        }
        break;
      case 'Space':
        this.player.input.jumpQueued = true;
        this.handbrakeHeld = true;
        break;
      case 'KeyE':
        if (!e.repeat) this.interactJustPressed = true;
        this.interactHeld = true;
        break;
      case 'KeyG':
        if (this.isPrivateColyseusMp && this.colyseusMp?.connected && !e.repeat) {
          this.colyseusMp.sendZombieSquadOrder('CYCLE');
        } else if (this.activeMode === 'CAMPAIGN_MISSION') {
          this.missionManager?.issueSquadCommand('FOLLOW', this.player.feetPos);
        } else if (this.activeMode === 'OPEN_WORLD' || this.activeMode === 'BAGO_OPEN_WORLD') {
          this.openWorldSquad?.issueCommand('FOLLOW', this.player.feetPos);
        }
        break;
      case 'KeyH':
        if (this.activeMode === 'CAMPAIGN_MISSION') {
          this.missionManager?.issueSquadCommand('HOLD', this.player.feetPos);
        } else if (this.activeMode === 'OPEN_WORLD' || this.activeMode === 'BAGO_OPEN_WORLD') {
          this.openWorldSquad?.issueCommand('HOLD', this.player.feetPos);
        } else if (!e.repeat) {
          this.triggerSelfHeal();
        }
        break;
      case 'KeyJ':
        if (this.isPrivateColyseusMp && this.colyseusMp?.connected && !e.repeat) {
          this.colyseusMp.sendZombieSquadOrder('DEFEND_HOLDOUT');
        } else if (this.activeMode === 'CAMPAIGN_MISSION') {
          this.missionManager?.issueSquadCommand('REGROUP', this.player.feetPos);
        } else if (this.activeMode === 'OPEN_WORLD' || this.activeMode === 'BAGO_OPEN_WORLD') {
          this.openWorldSquad?.issueCommand('REGROUP', this.player.feetPos);
        }
        break;
      case 'KeyT':
        if (!e.repeat && this.vehicleManager) {
          this.toggleSquadVehicleBoarding();
        }
        break;
      case 'KeyX':
        if (this.isDroneFpActive) {
          this.exitDroneFpMode();
        } else if (
          !this.isMultiplayer &&
          (this.playerFaction === 'EAO' ||
            this.activeMode === 'PRACTICE_RANGE' ||
            this.weapons.activeConfig.id === 'drone_bomber')
        ) {
          this.enterDroneFpMode(2);
        }
        break;
      case 'KeyR':
        if (!this.isDroneFpActive && this.weapons.startReload()) {
          this.emitSnapshot();
        }
        break;
      case 'KeyF':
        if (!this.isDroneFpActive && this.weapons.startInspect()) {
          this.audio.play2D('weapon_switch', 0.42, 0.05);
          this.emitSnapshot();
        }
        break;
      case 'KeyV':
        if (this.vehicleManager?.getPlayerVehicle()) {
          if (!e.repeat) {
            this.vehicleManager.toggleCameraMode();
            this.emitSnapshot();
          }
          break;
        }
        this.weapons.cycleFireMode();
        this.audio.play2D('dry_fire', 0.45, 0.02);
        this.emitSnapshot();
        break;
      case 'KeyB':
        this.weapons.cycleFireMode();
        this.audio.play2D('dry_fire', 0.45, 0.02);
        this.emitSnapshot();
        break;
      case 'Digit1':
        this.switchToWeaponSlot(0);
        break;
      case 'Digit2':
        this.switchToWeaponSlot(1);
        break;
      case 'Digit3':
        this.switchToWeaponSlot(2);
        break;
      case 'Digit4':
        if (this.isPrivateColyseusMp || this.isMultiplayer) {
          if (!e.repeat) this.triggerSelfHeal();
          break;
        }
        if (!e.repeat) this.selectArtillerySlot();
        break;
      case 'Digit5':
      case 'Digit6':
      case 'Digit7':
      case 'Digit8':
      case 'Digit9': {
        if (!this.isMultiplayer) {
          if (this.isDroneFpActive) this.exitDroneFpMode();
          const idx = Number(e.code.replace('Digit', '')) - 1;
          const wId = ALL_WEAPON_IDS[idx];
          if (wId) {
            this.weapons.equipSpecificWeapon(wId);
            this.viewModel.equipWeapon(this.weapons.activeConfig);
            this.emitSnapshot();
          }
        }
        break;
      }
      case 'Digit0': {
        if (!this.isMultiplayer) {
          if (this.isDroneFpActive) this.exitDroneFpMode();
          const curIdx = ALL_WEAPON_IDS.indexOf(this.weapons.activeConfig.id);
          const nextId = ALL_WEAPON_IDS[(curIdx + 1) % ALL_WEAPON_IDS.length];
          this.weapons.equipSpecificWeapon(nextId);
          this.viewModel.equipWeapon(this.weapons.activeConfig);
          this.emitSnapshot();
        }
        break;
      }
      case 'Tab':
        e.preventDefault();
        this.player.input.scoreboardHeld = true;
        this.emitSnapshot();
        break;
      case 'Escape':
        this.pauseMatch();
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'KeyW':
        this.player.input.forward = false;
        break;
      case 'KeyS':
        this.player.input.backward = false;
        break;
      case 'KeyA':
        this.player.input.left = false;
        break;
      case 'KeyD':
        this.player.input.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.player.input.sprint = false;
        break;
      case 'KeyC':
      case 'ControlLeft':
        this.player.input.crouch = false;
        break;
      case 'Space':
        this.handbrakeHeld = false;
        break;
      case 'KeyE':
        this.interactHeld = false;
        break;
      case 'Tab':
        e.preventDefault();
        this.player.input.scoreboardHeld = false;
        this.emitSnapshot();
        break;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.screenState !== 'IN_GAME' || this.isFullMapOpen) return;
    void this.audio.unlockAndInit();
    if (!this.pointerLocked && e.target === this.canvasEl) {
      this.requestPointerLock();
    }
    const mountedVeh = this.vehicleManager?.getPlayerVehicle();
    if (mountedVeh) {
      if (
        (mountedVeh.typeId === 'tank' || mountedVeh.typeId === 'helicopter') &&
        this.vehicleManager?.activePlayerSeatIndex === 0
      ) {
        if (e.button === 0 && this.isPrivateColyseusMp) {
          if (mountedVeh.typeId === 'helicopter') {
            this.heliFireHeld = true;
          }
          this.tryFireNetworkTankCannon();
        } else if (e.button === 2) {
          this.tankOpticZoomHeld = true;
          this.emitSnapshot();
        }
      }
      return;
    }
    if (this.artillery.equipped && this.isArtilleryAvailable() && !this.isDroneFpActive && this.health > 0) {
      if (e.button === 0) {
        this.fireArtilleryFromCrosshair();
      } else if (e.button === 2) {
        this.setTacticalMapOpen(true);
      }
      return;
    }
    if (e.button === 0) {
      this.player.input.fireHeld = true;
      this.player.input.fireJustPressed = true;
    } else if (e.button === 2) {
      this.player.input.adsHeld = true;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.player.input.fireHeld = false;
      this.heliFireHeld = false;
    } else if (e.button === 2) {
      this.player.input.adsHeld = false;
      if (this.tankOpticZoomHeld) {
        this.tankOpticZoomHeld = false;
        this.emitSnapshot();
      }
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.screenState !== 'IN_GAME' || !this.pointerLocked) return;
    // Ignore bogus browser jump deltas fired immediately when pointer lock engages
    if (performance.now() - this.pointerLockAcquiredAtMs < 35) return;
    if (this.vehicleManager?.getPlayerVehicle()) {
      this.vehicleMouseDeltaX += e.movementX;
      this.vehicleMouseDeltaY += this.settings.invertY ? -e.movementY : e.movementY;
      return;
    }
    const adsBlend = this.viewModel?.adsBlend ?? 0;
    this.fpCamera.consumeMouseLook(
      e.movementX,
      e.movementY,
      this.settings,
      adsBlend > 0.5,
      adsBlend,
      this.camera?.fov
    );
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.screenState !== 'IN_GAME' || this.isFullMapOpen) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    const totalSlots = this.isArtilleryAvailable() ? 4 : 3;
    const currentIdx = this.artillery.equipped ? 3 : this.weapons.activeSlotIndex;
    const nextIdx = (((currentIdx + dir) % totalSlots) + totalSlots) % totalSlots;
    if (nextIdx === 3) {
      this.selectArtillerySlot();
    } else {
      this.switchToWeaponSlot(nextIdx as 0 | 1 | 2);
    }
  };

  public setLoadout(
    primary: WeaponId,
    secondary: WeaponId,
    heavy: WeaponId = this.heavyLoadout
  ): void {
    this.primaryLoadout = primary;
    this.secondaryLoadout = secondary;
    this.heavyLoadout = heavy;
    this.weapons.configureLoadout(primary, secondary, heavy);
    if (this.viewModel) {
      this.viewModel.equipWeapon(this.weapons.activeConfig);
    }
    if (this.colyseusMp?.connected) {
      this.colyseusMp.sendSelectLoadout(primary, secondary, heavy);
    }
    this.emitSnapshot();
  }

  public updateSettings(next: GameSettings): void {
    const parsed = SettingsSchema.safeParse(next);
    const validated = parsed.success ? parsed.data : { ...this.settings, ...next };
    this.settings = validated;
    localStorage.setItem('vanguard_settings_v1', JSON.stringify(validated));
    this.audio.applySettings(validated);
    const profile = QUALITY_PROFILES[validated.graphicsPreset];
    if (this.renderer) {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      this.renderer.setPixelRatio(
        Math.max(0.65, Math.min(dpr, profile.dprMax) * profile.renderScale)
      );
      this.renderer.shadowMap.enabled = profile.shadowsEnabled;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.scene && this.renderer) {
      this.scene.environment = profile.fastShaders
        ? null
        : this.assets.buildEnvironmentMap(this.renderer);
      this.scene.environmentIntensity = profile.envMapIntensity;
    }
    if (this.camera) {
      const baseFar = this.isOpenWorldActive
        ? 1250
        : this.activeArenaMapId !== 'sector_zero'
          ? 1050
          : 900;
      this.camera.far = Math.min(baseFar, profile.cameraFarMeters);
      this.camera.updateProjectionMatrix();
    }
    if (this.mapRenderer) {
      this.mapRenderer.applyQuality(profile);
      this.mapRenderer.setWeatherRainEnabled(validated.weatherEffects !== false);
    }
    this.emitSnapshot();
  }

  public setSelectedSoloArenaMap(mapId: MultiplayerMapId): void {
    this.selectedSoloArenaMapId = mapId;
    this.emitSnapshot();
  }

  public getSelectedSoloArenaMap(): MultiplayerMapId {
    return this.selectedSoloArenaMapId;
  }

  private ensureTerrainMode(
    useOpenWorld: boolean,
    arenaMapId: MultiplayerMapId = 'sector_zero',
    expectedMapVersion?: string,
    initialFocusXZ?: readonly [number, number]
  ): void {
    const resolvedVersion = expectedMapVersion ?? getMapVersionForId(arenaMapId);
    if (
      !this.scene ||
      !this.mapRenderer ||
      (useOpenWorld === this.isOpenWorldActive &&
        (useOpenWorld ||
          (arenaMapId === this.activeArenaMapId && resolvedVersion === this.activeArenaMapVersion)))
    ) {
      return;
    }
    this.gisBootGeneration++;
    this.mapRenderer.disposeGisCityStreamer();
    this.cityLife.dispose();
    this.entitiesRoot.remove(this.cityLife.root);
    this.physics.clearChunkColliders();
    this.vehicleManager?.clearAll();
    this.scene.remove(this.mapRenderer.root);
    if (useOpenWorld) {
      this.mapDef = buildOpenWorldMapDefinition();
    } else if (arenaMapId === 'bago_east') {
      this.mapDef = buildBagoEastMapDefinition(this.activeMode === 'SOLO_SKIRMISH');
    } else if (arenaMapId === 'border_battlefield') {
      this.mapDef = buildBorderBattlefieldMapDefinition(this.activeMode === 'SOLO_SKIRMISH');
    } else if (arenaMapId === 'city_district') {
      this.mapDef = buildCityDistrictMapDefinition();
    } else if (arenaMapId === 'highland_village') {
      this.mapDef = buildHighlandVillageMapDefinition();
    } else {
      this.mapDef = buildSectorZeroMapDefinition();
    }
    const compiledTerrain = useOpenWorld
      ? buildOpenWorldCompiledTerrain()
      : buildCompiledMapTerrain(arenaMapId);
    this.physics.buildFromMap(this.mapDef, compiledTerrain);
    const profile = QUALITY_PROFILES[this.settings.graphicsPreset];
    this.mapRenderer = new MapRenderer(this.assets, profile);
    this.mapRenderer.buildMap(this.scene, this.mapDef, compiledTerrain);
    this.mapRenderer.setWeatherRainEnabled(this.settings.weatherEffects !== false);
    const isGisCity = !useOpenWorld && isGisCityMap(arenaMapId);
    if (this.camera) {
      this.camera.near = useOpenWorld || isGisCity ? 0.14 : 0.08;
      const baseFar = isGisCity
        ? 1850
        : useOpenWorld
          ? 1250
          : arenaMapId !== 'sector_zero'
            ? 1050
            : 900;
      this.camera.far = isGisCity
        ? Math.max(1200, Math.min(baseFar, profile.cameraFarMeters * 2))
        : Math.min(baseFar, profile.cameraFarMeters);
      this.camera.updateProjectionMatrix();
    }
    this.isOpenWorldActive = useOpenWorld;
    if (!useOpenWorld) {
      this.activeArenaMapId = arenaMapId;
      this.activeArenaMapVersion = resolvedVersion;
      if (isGisCity) {
        const focusX = initialFocusXZ?.[0] ?? this.mapDef.flagBases.TATMADAW[0];
        const focusZ = initialFocusXZ?.[1] ?? this.mapDef.flagBases.TATMADAW[2];
        void this.bootGisCityStreamer(arenaMapId, resolvedVersion, focusX, focusZ);
        if (arenaMapId === 'bago_east') {
          this.cityLife.spawnForBagoEast(96, 28, 54);
          this.entitiesRoot.add(this.cityLife.root);
        }
      }
    }
  }

  private async bootGisCityStreamer(
    mapId: MultiplayerMapId,
    expectedVersion: string,
    focusX: number,
    focusZ: number
  ): Promise<void> {
    const reg = getGisCityMapRegistration(mapId);
    if (!reg) return;
    const bootGen = this.gisBootGeneration;
    try {
      const manifest = await loadGisMapManifest(reg.manifestBaseUrl);
      if (bootGen !== this.gisBootGeneration || !this.mapRenderer) {
        return;
      }
      if (manifest.mapId !== mapId || manifest.mapVersion !== expectedVersion) {
        console.error(
          `[VANGUARD GIS] Map manifest version mismatch: expected ${mapId}@${expectedVersion}, got ${manifest.mapId}@${manifest.mapVersion}`
        );
        return;
      }
      const streamer = new GisCityMapStreamer(reg.manifestBaseUrl, manifest, this.physics, this.assets);
      this.mapRenderer.attachGisCityStreamer(streamer);
      await streamer.initializeAt(focusX, focusZ);
      // Once exact 4m walkable_surface.f32 is registered, snap active player & ground vehicles cleanly onto asphalt
      if (bootGen === this.gisBootGeneration && mapId === 'bago_east') {
        const px = this.player.feetPos.x;
        const pz = this.player.feetPos.z;
        const exactY = sampleMapWalkableHeight('bago_east', px, pz) + 0.15;
        if (this.player.feetPos.y < exactY - 0.1) {
          this.player.feetPos.y = exactY;
        }
        if (this.vehicleManager) {
          for (const veh of this.vehicleManager.vehicles) {
            const vPos = veh.physics.pos;
            const vGround = sampleMapWalkableHeight('bago_east', vPos.x, vPos.z);
            if (veh.typeId !== 'helicopter' && vPos.y < vGround + 0.15) {
              vPos.y = vGround + 0.18;
            }
          }
        }
      }
    } catch (err) {
      console.error(`[VANGUARD GIS] Failed to initialize GIS streamer for ${mapId}:`, err);
    }
  }

  public getGisProfilingDiagnostics(): {
    readonly mapId: string;
    readonly mapVersion: string;
    readonly fps: number;
    readonly frameTimeMs: number;
    readonly drawCalls: number;
    readonly renderedTriangles: number;
    readonly gpuGeometries: number;
    readonly gpuTextures: number;
    readonly jsHeapUsedMb: number | null;
    readonly streaming: ReturnType<MapRenderer['getGisStreamingStats']>;
    readonly physicsChunks: ReturnType<PhysicsWorld['getMountedChunkColliderStats']>;
  } {
    const info = this.renderer?.info;
    const perfMem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
    const jsHeapUsedMb =
      perfMem && typeof perfMem.usedJSHeapSize === 'number'
        ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
        : null;
    return {
      mapId: this.isOpenWorldActive ? 'bago_open_world' : this.activeArenaMapId,
      mapVersion: this.activeArenaMapVersion,
      fps: this.currentFps,
      frameTimeMs: this.currentFps > 0 ? Math.round((1000 / this.currentFps) * 100) / 100 : 0,
      drawCalls: info?.render.calls ?? 0,
      renderedTriangles: info?.render.triangles ?? 0,
      gpuGeometries: info?.memory.geometries ?? 0,
      gpuTextures: info?.memory.textures ?? 0,
      jsHeapUsedMb,
      streaming: this.mapRenderer?.getGisStreamingStats() ?? null,
      physicsChunks: this.physics.getMountedChunkColliderStats(),
    };
  }

  private sampleActiveTerrainHeight(x: number, z: number): number {
    return this.isOpenWorldActive
      ? sampleOpenWorldTerrainHeight(x, z)
      : sampleMapTerrainHeight(this.activeArenaMapId, x, z);
  }

  private sampleActiveWalkableHeight(x: number, z: number): number {
    return this.isOpenWorldActive
      ? sampleOpenWorldWalkableHeight(x, z)
      : sampleMapWalkableHeight(this.activeArenaMapId, x, z);
  }

  private sampleActiveVehicleGroundHeight(x: number, z: number): number {
    return this.isOpenWorldActive
      ? sampleOpenWorldTriangleWalkableHeight(x, z)
      : sampleMapTriangleWalkableHeight(this.activeArenaMapId, x, z);
  }

  private getAllCoverVehicles(): CoverVehicleTarget[] {
    const out: CoverVehicleTarget[] = [];
    if (this.vehicleManager) {
      out.push(...this.vehicleManager.getCoverTargets());
    }
    if (this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager) {
      out.push(...this.missionManager.convoy.getCoverTargets());
    } else if (this.activeMode === 'OPEN_WORLD' && this.missionLocationManager) {
      out.push(...this.missionLocationManager.convoy.getCoverTargets());
    }
    return out;
  }

  private classifyActiveSurface(x: number, z: number): VehicleSurfaceKind {
    if (this.isOpenWorldActive) {
      return classifyOpenWorldSurface(x, z);
    }
    const gy = sampleMapTerrainHeight(this.activeArenaMapId, x, z);
    return gy < -0.58 ? 'SHALLOW_WATER' : 'OFFROAD';
  }

  /**
   * Syncs solid Rapier kinematic colliders for every active car, truck, tank, helicopter,
   * and convoy vehicle (except the one the player is currently riding inside) so on-foot
   * players cannot walk or clip through any vehicle.
   */
  private syncDynamicVehiclePhysicsColliders(): void {
    const mountedId = this.vehicleManager?.activePlayerVehicleId ?? null;
    const allVehicles = this.getAllCoverVehicles();
    const specs: Array<{
      id: string;
      x: number;
      y: number;
      z: number;
      yaw: number;
      halfExtents: readonly [number, number, number];
    }> = [];
    for (const v of allVehicles) {
      if (v.destroyed || v.id === mountedId) continue;
      const desc = getVehicleDescriptor(v.typeId);
      specs.push({
        id: v.id,
        x: v.pos.x,
        y: v.pos.y,
        z: v.pos.z,
        yaw: v.yaw,
        halfExtents: desc.physicsConfig.hullHalfExtents,
      });
    }
    this.physics.syncDynamicVehicleColliders(specs);
  }

  /**
   * Ensures a moving vehicle (remote MP car/tank or AI escort truck) pushes a standing on-foot
   * player smoothly outside its rotated OBB instead of clipping through them.
   */
  private resolveOnFootPlayerVehiclePushOut(): void {
    if (this.vehicleManager?.getPlayerVehicle()) return;
    const px = this.player.feetPos.x;
    const py = this.player.feetPos.y;
    const pz = this.player.feetPos.z;
    const pHeight = this.player.stance === 'CROUCH' ? 1.2 : 1.76;
    const playerRadius = 0.4;
    let nx = px;
    let nz = pz;
    let pushed = false;

    for (const v of this.getAllCoverVehicles()) {
      if (v.destroyed) continue;
      const [hx, hy, hz] = getVehicleDescriptor(v.typeId).physicsConfig.hullHalfExtents;
      if (py >= v.pos.y + hy * 2 - 0.14 || py + pHeight <= v.pos.y + 0.05) continue;

      const cos = Math.cos(v.yaw);
      const sin = Math.sin(v.yaw);
      const dx = nx - v.pos.x;
      const dz = nz - v.pos.z;
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      const ex = hx + playerRadius;
      const ez = hz + playerRadius;
      if (Math.abs(localX) >= ex || Math.abs(localZ) >= ez) continue;

      const penX = ex - Math.abs(localX);
      const penZ = ez - Math.abs(localZ);
      let pushLocalX = 0;
      let pushLocalZ = 0;
      if (penX < penZ) {
        pushLocalX = localX >= 0 ? penX + 0.06 : -(penX + 0.06);
      } else {
        pushLocalZ = localZ >= 0 ? penZ + 0.06 : -(penZ + 0.06);
      }
      nx += pushLocalX * cos + pushLocalZ * sin;
      nz += -pushLocalX * sin + pushLocalZ * cos;
      pushed = true;
    }

    if (pushed) {
      const bounds = Math.max(162, this.mapDef.boundsHalfExtent - 16);
      nx = THREE.MathUtils.clamp(nx, -bounds, bounds);
      nz = THREE.MathUtils.clamp(nz, -bounds, bounds);
      const groundY = Math.max(py, this.sampleActiveWalkableHeight(nx, nz));
      this.player.feetPos.set(nx, groundY, nz);
      this.player.eyePos.set(nx, groundY + (this.player.stance === 'CROUCH' ? 1.05 : 1.66), nz);
      this.physics.setPlayerPosition(nx, groundY, nz);
    }
  }

  /**
   * Solo / Campaign / Open World vehicle ramming & roadkill collision:
   * - Prevents driven cars, trucks, and tanks from passing through enemy soldiers.
   * - Deals mass- and speed-scaled impact damage / instant roadkill at driving speed (>= 4.0 m/s).
   */
  private resolveSoloVehicleRamming(): void {
    if (this.isPrivateColyseusMp || !this.vehicleManager) return;
    const veh = this.vehicleManager.getPlayerVehicle();
    if (!veh || veh.destroyed) return;

    const speed = Math.abs(veh.physics.forwardSpeedMps);
    const [hx, hy, hz] = veh.physics.config.hullHalfExtents;
    const cos = Math.cos(veh.physics.yaw);
    const sin = Math.sin(veh.physics.yaw);
    const nowMs = performance.now();
    const isTank = veh.typeId === 'tank';
    const isTruck = veh.typeId === 'military_truck';
    const ramWeaponLabel = isTank ? '105MM TANK CRUSH' : isTruck ? '6×6 TRUCK IMPACT' : 'VEHICLE IMPACT';
    const computeRamDamage = (): number => {
      const raw = isTank
        ? Math.round(58 + speed * 9.5)
        : isTruck
          ? Math.round(38 + speed * 7.5)
          : Math.round(32 + speed * 6.5);
      return Math.max(25, Math.min(200, raw));
    };

    const checkAndPushTarget = (
      tx: number,
      ty: number,
      tz: number
    ): { hit: boolean; newX: number; newZ: number } => {
      if (ty >= veh.physics.pos.y + hy * 2 || ty + 1.75 <= veh.physics.pos.y + 0.05) {
        return { hit: false, newX: tx, newZ: tz };
      }
      const dx = tx - veh.physics.pos.x;
      const dz = tz - veh.physics.pos.z;
      const localX = dx * cos - dz * sin;
      const localZ = dz * cos + dx * sin;
      const ex = hx + 0.48;
      const ez = hz + 0.48;
      if (Math.abs(localX) >= ex || Math.abs(localZ) >= ez) {
        return { hit: false, newX: tx, newZ: tz };
      }
      const penX = ex - Math.abs(localX);
      const penZ = ez - Math.abs(localZ);
      let pushLocalX = 0;
      let pushLocalZ = 0;
      if (penX < penZ) {
        pushLocalX = localX >= 0 ? penX + 0.2 : -(penX + 0.2);
      } else {
        pushLocalZ = localZ >= 0 ? penZ + 0.2 : -(penZ + 0.2);
      }
      return {
        hit: true,
        newX: tx + pushLocalX * cos + pushLocalZ * sin,
        newZ: tz - pushLocalX * sin + pushLocalZ * cos,
      };
    };

    // 1. Solo Skirmish Bots
    for (const bot of this.aiSystem.bots) {
      if (bot.state === 'DEAD') continue;
      const contact = checkAndPushTarget(bot.pos.x, bot.pos.y, bot.pos.z);
      if (!contact.hit) continue;
      bot.pos.x = contact.newX;
      bot.pos.z = contact.newZ;
      bot.pos.y = this.sampleActiveWalkableHeight(bot.pos.x, bot.pos.z);

      if (bot.isAllyToPlayer || speed < 4.0) continue;
      const cooldownUntil = this.soloRamCooldownMs.get(bot.id) ?? 0;
      if (nowMs < cooldownUntil) continue;
      this.soloRamCooldownMs.set(bot.id, nowMs + 450);

      const dmg = computeRamDamage();
      const res = this.aiSystem.applyDamageToBot(
        bot,
        dmg,
        'TORSO',
        veh.physics.pos,
        this.mapDef,
        this.physics
      );
      this.audio.play3D('impact_metal', bot.pos, 0.78);
      this.audio.play3D('impact_flesh', bot.pos, 0.85);
      this.lastHitmarker = { timestamp: nowMs, headshot: false, fatal: res.fatal };
      this.audio.play2D('hitmarker', 0.85, 0.02);
      if (res.fatal) {
        this.localKills += 1;
        this.localScore += 100;
        this.incrementFactionScore(this.playerFaction, 1);
        this.pushKillFeed(
          this.localCallsign,
          this.playerFaction,
          bot.callsign,
          bot.faction,
          ramWeaponLabel,
          false
        );
        this.scoreNotification = {
          text: `+100 ${isTank ? 'ARMOR CRUSH' : 'VEHICLE ROADKILL'}`,
          bonus: `${bot.callsign} ELIMINATED`,
          timestamp: nowMs,
        };
      }
    }

    // 2. Campaign Mission & Open World Enemy Units
    const activeMissionRuntime =
      this.activeMode === 'CAMPAIGN_MISSION'
        ? this.missionManager
        : this.activeMode === 'OPEN_WORLD' && this.missionLocationManager?.activeMission
          ? this.missionLocationManager
          : null;
    if (activeMissionRuntime) {
      for (const unit of activeMissionRuntime.enemyAI.units) {
        if (unit.fsm.state === 'DEFEATED') continue;
        const contact = checkAndPushTarget(unit.pos.x, unit.pos.y, unit.pos.z);
        if (!contact.hit) continue;
        unit.pos.x = contact.newX;
        unit.pos.z = contact.newZ;
        unit.pos.y = this.sampleActiveWalkableHeight(unit.pos.x, unit.pos.z);

        if (speed < 4.0) continue;
        const cooldownUntil = this.soloRamCooldownMs.get(unit.id) ?? 0;
        if (nowMs < cooldownUntil) continue;
        this.soloRamCooldownMs.set(unit.id, nowMs + 450);

        const dmg = computeRamDamage();
        const res = activeMissionRuntime.enemyAI.applyDamage(
          unit,
          dmg,
          'TORSO',
          veh.physics.pos,
          this.mapDef,
          this.physics
        );
        this.audio.play3D('impact_metal', unit.pos, 0.78);
        this.audio.play3D('impact_flesh', unit.pos, 0.85);
        this.lastHitmarker = { timestamp: nowMs, headshot: false, fatal: res.fatal };
        this.audio.play2D('hitmarker', 0.85, 0.02);
        if (res.fatal) {
          this.localKills += 1;
          activeMissionRuntime.killsCount += 1;
          this.localScore += 100;
          this.pushKillFeed(
            this.localCallsign,
            this.playerFaction,
            unit.callsign,
            unit.faction,
            ramWeaponLabel,
            false
          );
          this.scoreNotification = {
            text: `+100 ${isTank ? 'ARMOR CRUSH' : 'VEHICLE ROADKILL'}`,
            bonus: `${unit.callsign} NEUTRALIZED`,
            timestamp: nowMs,
          };
        }
      }
    }
  }

  public startCampaignMission(
    missionId: MissionId,
    difficulty: MissionDifficulty = 'VETERAN'
  ): void {
    if (!this.initialized || !this.missionManager) {
      this.pendingCampaignLaunch = { missionId, difficulty };
      return;
    }
    if (!this.missionManager.progressTracker.isMissionUnlocked(missionId)) {
      return;
    }

    this.ensureTerrainMode(false);
    this.netClient?.disconnect();
    this.aiSystem?.clearBots();
    this.isMultiplayer = false;
    this.isPrivateColyseusMp = false;
    void this.colyseusMp?.disconnect(true);
    this.activeMode = 'CAMPAIGN_MISSION';
    this.resetCommonMatchState();

    this.viewModel.setFaction(this.playerFaction);
    const def = this.missionManager.startMission(
      missionId,
      difficulty,
      this.playerFaction
    );
    if (
      def.recommendedWeapon &&
      this.primaryLoadout !== 'awm_sniper' &&
      this.primaryLoadout !== 'svd_marksman'
    ) {
      this.weapons.configureLoadout(def.recommendedWeapon, this.secondaryLoadout, this.heavyLoadout);
      this.viewModel.equipWeapon(this.weapons.activeConfig);
    }
    const spawnPos = sampleSpawnWorldPos(def.playerSpawn.x, def.playerSpawn.z);
    this.player.resetAt(spawnPos, this.physics);
    this.fpCamera.yaw = def.playerSpawn.yaw;
    this.fpCamera.pitch = 0;
    this.matchTimerSec = def.timeLimitSec;

    this.configureObjectiveVisuals('CAMPAIGN_MISSION');
    this.spawnAutonomousCombatDrones(true);
    this.screenState = 'IN_GAME';
    this.viewModel.rig.visible = true;
    void this.audio.unlockAndInit();
    this.audio.missionAudio.onMissionGameplayStart(this.playerFaction);
    this.requestPointerLock();
    missionUiController.publish();
    this.emitSnapshot();
  }

  public restartCampaignMission(): void {
    if (!this.missionManager) return;
    this.startCampaignMission(
      this.missionManager.activeMission.id,
      this.missionManager.difficulty
    );
  }

  public startOpenWorldMission(
    missionId?: OpenWorldMissionId,
    difficulty: MissionDifficulty = 'VETERAN'
  ): void {
    if (!this.initialized || !this.missionLocationManager || !this.openWorldSquad) {
      this.pendingSoloLaunch = { mode: 'OPEN_WORLD' };
      return;
    }
    this.ensureTerrainMode(true);
    this.missionManager?.clearRuntimeEntities();
    this.netClient?.disconnect();
    this.isMultiplayer = false;
    this.isPrivateColyseusMp = false;
    void this.colyseusMp?.disconnect(true);
    this.activeMode = 'OPEN_WORLD';
    this.resetCommonMatchState();

    this.viewModel.setFaction(this.playerFaction);
    const owSnap = worldUiController.getSnapshot();
    this.worldTimeOfDay = owSnap.timeOfDay;
    const chosenId = missionId ?? owSnap.map.selectedMission.id;
    const journey = this.missionLocationManager.startMissionJourney(
      chosenId,
      this.playerFaction,
      difficulty,
      worldUiController.worldManager,
      this.vehicleManager,
      this.openWorldSquad,
      this.passengerSystem
    );
    if (
      journey.spec.recommendedWeapon &&
      this.primaryLoadout !== 'awm_sniper' &&
      this.primaryLoadout !== 'svd_marksman'
    ) {
      this.weapons.configureLoadout(
        journey.spec.recommendedWeapon,
        this.secondaryLoadout,
        this.heavyLoadout
      );
      this.viewModel.equipWeapon(this.weapons.activeConfig);
    }

    this.player.resetAt(journey.playerPos, this.physics);
    this.fpCamera.yaw = journey.playerYaw;
    this.fpCamera.pitch = 0;
    this.scoreLimit = 999;
    this.matchTimerSec = 3600;
    this.aiSystem.clearBots();

    this.configureObjectiveVisuals('OPEN_WORLD');
    this.screenState = 'IN_GAME';
    this.viewModel.rig.visible = true;
    void this.audio.unlockAndInit();
    this.audio.missionAudio.onMissionGameplayStart(this.playerFaction);
    this.requestPointerLock();
    worldUiController.worldManager.updateLiveTransforms({
      playerX: journey.playerPos[0],
      playerZ: journey.playerPos[2],
      playerYaw: journey.playerYaw,
      vehicleX: journey.vehicle.physics.pos.x,
      vehicleZ: journey.vehicle.physics.pos.z,
      vehicleYaw: journey.vehicle.physics.yaw,
    });
    this.emitSnapshot();
  }

  public restartOpenWorldMission(): void {
    const activeId =
      this.missionLocationManager?.activeMission?.id ??
      worldUiController.getSnapshot().map.selectedMission.id;
    const diff = this.missionLocationManager?.difficulty ?? 'VETERAN';
    this.startOpenWorldMission(activeId, diff);
  }

  public setSelectedBagoActivity(activity: BagoActivityMode): void {
    this.selectedBagoActivity = activity;
    if (this.activeMode === 'BAGO_OPEN_WORLD') {
      this.bagoOps.setActivityMode(activity);
    }
    this.emitSnapshot();
  }

  public getSelectedBagoActivity(): BagoActivityMode {
    return this.selectedBagoActivity;
  }

  public setBagoCustomWaypoint(
    x: number,
    z: number,
    labelEn?: string,
    labelMm?: string
  ): void {
    this.bagoOps.setCustomWaypoint(x, z, labelEn, labelMm);
    this.audio.play2D('weapon_switch', 0.45, 0.03);
    this.emitSnapshot();
  }

  public clearBagoCustomWaypoint(): void {
    this.bagoOps.clearCustomWaypoint();
    this.emitSnapshot();
  }

  public issueBagoSquadCommand(command: 'FOLLOW' | 'HOLD' | 'REGROUP'): void {
    if (this.activeMode === 'CAMPAIGN_MISSION') {
      this.missionManager?.issueSquadCommand(command, this.player.feetPos);
    } else if (this.activeMode === 'OPEN_WORLD' || this.activeMode === 'BAGO_OPEN_WORLD') {
      this.openWorldSquad?.issueCommand(command, this.player.feetPos);
    }
    this.emitSnapshot();
  }

  private getActivePassengerRoster(): {
    readonly members: ReadonlyArray<PassengerAgent>;
    readonly nav: SquadNavigation;
  } {
    if (this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager) {
      return {
        members: this.missionManager.squad.members,
        nav: this.missionManager.squad.navigation,
      };
    }
    if (
      (this.activeMode === 'OPEN_WORLD' || this.activeMode === 'BAGO_OPEN_WORLD') &&
      this.openWorldSquad
    ) {
      return {
        members: this.openWorldSquad.members,
        nav: this.openWorldSquad.navigation,
      };
    }
    return {
      members: this.aiSystem ? this.aiSystem.getAlliedPassengerAgents() : [],
      nav: this.openWorldSquad?.navigation ?? this.fallbackSquadNav,
    };
  }

  /**
   * Loads or unloads allied teammates into the player's current (or nearest) Truck / Car
   * and companion convoy vehicles. Works across Bago Open-World, Patrol, Recon, and War modes.
   */
  public toggleSquadVehicleBoarding(): void {
    if (!this.vehicleManager) return;
    const roster = this.getActivePassengerRoster();
    if (roster.members.length === 0) return;

    const mountedVeh = this.vehicleManager.getPlayerVehicle();
    const nearbyVeh =
      mountedVeh ?? this.vehicleManager.findNearestInteractable(this.player.feetPos, 8.5)?.vehicle ?? null;
    const convoyVehs = this.vehicleManager.getConvoyVehicles();
    const targetVehs = nearbyVeh
      ? [nearbyVeh, ...convoyVehs.filter((v) => v.id !== nearbyVeh.id && !v.destroyed)]
      : convoyVehs;

    if (targetVehs.length === 0) return;

    if (this.passengerSystem.hasAnyConvoyPassengers(targetVehs)) {
      this.vehicleManager.setConvoyFollowEnabled(false);
      this.passengerSystem.orderDisembarkConvoy(
        targetVehs,
        roster.members,
        (x, z) => this.sampleActiveWalkableHeight(x, z)
      );
      this.scoreNotification = {
        text: 'SQUAD DISEMBARKING VEHICLES',
        bonus: 'တပ်ဖွဲ့ဝင်များ ကားပေါ်မှ ဆင်းနေသည်',
        timestamp: performance.now(),
      };
    } else {
      this.vehicleManager.setConvoyFollowEnabled(true);
      let loaded = 0;
      if (nearbyVeh) {
        loaded += this.passengerSystem.orderBoardVehicle(nearbyVeh, roster.members, false);
        const escorts = targetVehs.filter(
          (v) => v.id !== nearbyVeh.id && v.convoyRole === 'AI_ESCORT'
        );
        if (escorts.length > 0) {
          loaded += this.passengerSystem.orderBoardConvoy(escorts, roster.members);
        }
      } else {
        loaded += this.passengerSystem.orderBoardConvoy(targetVehs, roster.members);
      }
      if (loaded > 0) {
        this.scoreNotification = {
          text: `${loaded} TEAMMATES BOARDING TRUCK / CAR`,
          bonus: `တပ်ဖွဲ့ဝင် (${loaded}) ဦး ကားပေါ်တက်နေသည်`,
          timestamp: performance.now(),
        };
      }
    }
    this.emitSnapshot();
  }

  private spawnBagoEastMotorPool(playerFaction: FactionId): void {
    if (!this.vehicleManager) return;
    const yB = (x: number, z: number): number => sampleMapWalkableHeight('bago_east', x, z) + 0.15;
    const isMm = playerFaction === 'TATMADAW';
    const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
    const eo = BAGO_EAST_BASES.EAO_OUTPOST;

    // Myanmar Army Compound Motor Pool (strictly inside the off-road walled compound): 2x 6x6 Trucks + 2x Ford Raptors
    this.vehicleManager.spawnVehicle({
      id: 'bago_mm_truck_1',
      typeId: 'military_truck',
      faction: 'TATMADAW',
      hasCanopy: true,
      convoyRole: isMm ? 'PLAYER_LEAD' : 'AI_ESCORT',
      convoyOrderIndex: isMm ? 0 : 10,
      pos: [tc.centerX + 18, yB(tc.centerX + 18, tc.centerZ + 4), tc.centerZ + 4],
      yaw: Math.PI,
    });
    this.vehicleManager.spawnVehicle({
      id: 'bago_mm_truck_2',
      typeId: 'military_truck',
      faction: 'TATMADAW',
      hasCanopy: true,
      convoyRole: isMm ? 'AI_ESCORT' : 'AI_ESCORT',
      convoyOrderIndex: isMm ? 1 : 11,
      pos: [tc.centerX + 32, yB(tc.centerX + 32, tc.centerZ + 4), tc.centerZ + 4],
      yaw: Math.PI,
    });
    this.vehicleManager.spawnVehicle({
      id: 'bago_mm_raptor_1',
      typeId: 'ford_raptor',
      faction: 'TATMADAW',
      convoyRole: isMm ? 'AI_ESCORT' : 'AI_ESCORT',
      convoyOrderIndex: isMm ? 2 : 12,
      pos: [tc.centerX + 12, yB(tc.centerX + 12, tc.centerZ + 24), tc.centerZ + 24],
      yaw: Math.PI,
    });
    this.vehicleManager.spawnVehicle({
      id: 'bago_mm_raptor_2',
      typeId: 'ford_raptor',
      faction: 'TATMADAW',
      convoyRole: isMm ? 'AI_ESCORT' : 'AI_ESCORT',
      convoyOrderIndex: isMm ? 3 : 13,
      pos: [tc.centerX + 26, yB(tc.centerX + 26, tc.centerZ + 24), tc.centerZ + 24],
      yaw: Math.PI,
    });

    // EAO Forward Outpost Motor Pool (strictly inside/beside the off-road EAO parcel): 1x Truck + 2x Ford Raptors
    this.vehicleManager.spawnVehicle({
      id: 'bago_eao_raptor_1',
      typeId: 'ford_raptor',
      faction: 'EAO',
      convoyRole: !isMm ? 'PLAYER_LEAD' : 'AI_ESCORT',
      convoyOrderIndex: !isMm ? 0 : 14,
      pos: [eo.centerX - 12, yB(eo.centerX - 12, eo.centerZ - 14), eo.centerZ - 14],
      yaw: 0.45,
    });
    this.vehicleManager.spawnVehicle({
      id: 'bago_eao_truck_1',
      typeId: 'military_truck',
      faction: 'EAO',
      hasCanopy: false,
      convoyRole: !isMm ? 'AI_ESCORT' : 'AI_ESCORT',
      convoyOrderIndex: !isMm ? 1 : 15,
      pos: [eo.centerX + 14, yB(eo.centerX + 14, eo.centerZ - 12), eo.centerZ - 12],
      yaw: 0.45,
    });
    this.vehicleManager.spawnVehicle({
      id: 'bago_eao_raptor_2',
      typeId: 'ford_raptor',
      faction: 'EAO',
      convoyRole: !isMm ? 'AI_ESCORT' : 'AI_ESCORT',
      convoyOrderIndex: !isMm ? 2 : 16,
      pos: [eo.centerX - 14, yB(eo.centerX - 14, eo.centerZ + 12), eo.centerZ + 12],
      yaw: 0.45,
    });
  }

  public startBagoOpenWorld(activity: BagoActivityMode = this.selectedBagoActivity): void {
    this.selectedBagoActivity = activity;
    if (!this.initialized) {
      this.pendingSoloLaunch = { mode: 'BAGO_OPEN_WORLD', arenaMapId: 'bago_east' };
      return;
    }
    this.ensureTerrainMode(false, 'bago_east');
    this.missionManager?.clearRuntimeEntities();
    this.netClient?.disconnect();
    this.isMultiplayer = false;
    this.isPrivateColyseusMp = false;
    void this.colyseusMp?.disconnect(true);
    this.activeMode = 'BAGO_OPEN_WORLD';
    this.resetCommonMatchState();

    this.viewModel.setFaction(this.playerFaction);
    const factionSpawns = this.mapDef.spawns.filter((s) => s.team === this.playerFaction);
    const sp = factionSpawns[0] ?? this.mapDef.spawns[0];
    this.player.resetAt(sp.pos, this.physics);
    this.fpCamera.yaw = sp.yaw;
    this.fpCamera.pitch = 0;
    this.scoreLimit = 999;
    this.matchTimerSec = 9999;

    // Spawn 11 controllable allied teammates beside the player (12-soldier squad total!)
    // They follow on foot ([G/H/J]) AND board/ride in Trucks (8 seats) & Cars (6 seats) via [E] / [T]!
    this.openWorldSquad?.spawnSquad(
      11,
      this.playerFaction,
      { x: sp.pos[0], z: sp.pos[2], yaw: sp.yaw },
      (x, z) => sampleMapWalkableHeight('bago_east', x, z)
    );

    // Spawn localized rival garrison guards in passive roam mode (only engage if base is intruded or shots fired!)
    this.aiSystem.configureRespawn(true, 12.0);
    this.aiSystem.setPassiveRoamMode(true);
    this.aiSystem.spawnTeamSquads(this.playerFaction, 0, 6, this.mapDef);

    // Stage full Eastern Bago Truck & Car motor pool for squad transport & patrol
    this.spawnBagoEastMotorPool(this.playerFaction);

    // Start Bago Open-World / Patrol / Recon Operations Manager
    this.bagoOps.start(activity, this.playerFaction, sp.pos[0], sp.pos[2]);

    this.configureObjectiveVisuals('BAGO_OPEN_WORLD');
    this.screenState = 'IN_GAME';
    this.viewModel.rig.visible = true;
    void this.audio.unlockAndInit();
    this.audio.missionAudio.onMissionGameplayStart(this.playerFaction);
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public startSoloMatch(mode: GameModeId, arenaMapId?: MultiplayerMapId): void {
    if (mode === 'CAMPAIGN_MISSION') {
      this.startCampaignMission(
        missionUiController.getSnapshot().selectedMissionId,
        missionUiController.getSnapshot().selectedDifficulty
      );
      return;
    }
    if (mode === 'OPEN_WORLD') {
      const wm = worldUiController.worldManager;
      const targetId = wm.plannerMode === 'CUSTOM' ? 'ow_custom_battle' : wm.selectedMissionId;
      this.startOpenWorldMission(targetId, wm.getMissionById(targetId).recommendedDifficulty);
      return;
    }
    if (mode === 'BAGO_OPEN_WORLD') {
      this.startBagoOpenWorld(this.selectedBagoActivity);
      return;
    }
    const targetArena: MultiplayerMapId =
      mode === 'PRACTICE_RANGE' ? 'sector_zero' : (arenaMapId ?? this.selectedSoloArenaMapId);
    if (!this.initialized) {
      this.pendingSoloLaunch = { mode, arenaMapId: targetArena };
      return;
    }
    this.ensureTerrainMode(false, targetArena);
    this.missionManager?.clearRuntimeEntities();
    this.netClient?.disconnect();
    this.isMultiplayer = false;
    this.isPrivateColyseusMp = false;
    void this.colyseusMp?.disconnect(true);
    this.activeMode = mode;
    this.resetCommonMatchState();

    this.viewModel.setFaction(this.playerFaction);

    if (mode === 'PRACTICE_RANGE') {
      const [rgX, rgZ] = LANDMARKS.RANGE_CENTER;
      const rgY = sampleTerrainHeight(rgX, rgZ + 15) + 0.35;
      this.player.resetAt([rgX, rgY, rgZ + 15], this.physics);
      this.fpCamera.yaw = 0;
      this.fpCamera.pitch = 0;
      this.scoreLimit = 100;
      this.matchTimerSec = 900;
      this.aiSystem.configureRespawn(false, 5.0);
      this.aiSystem.spawnTeamSquads(this.playerFaction, 0, 6, this.mapDef);
      // Stage Myanmar Army 6x6 Transport Truck AND Ford F-150 Raptor at Range Staging Area
      const truckX = rgX + 10;
      const truckZ = rgZ + 17;
      this.vehicleManager?.spawnVehicle({
        id: 'range_military_truck',
        typeId: 'military_truck',
        faction: 'TATMADAW',
        hasCanopy: true,
        pos: [truckX, sampleSectorZeroTriangleWalkableHeight(truckX, truckZ), truckZ],
        yaw: 0.28,
      });
      const vx = rgX + 17;
      const vz = rgZ + 21;
      this.vehicleManager?.spawnVehicle({
        id: 'range_ford_raptor',
        typeId: 'ford_raptor',
        faction: 'EAO',
        pos: [vx, sampleSectorZeroTriangleWalkableHeight(vx, vz), vz],
        yaw: 0.42,
      });
    } else if (mode === 'TDM') {
      // 50 vs 50 Team Deathmatch: Player + 49 Allies vs 50 Enemies • 5s Respawn • First Team to 100 Kills Wins!
      const factionSpawns = this.mapDef.spawns.filter((s) => s.team === this.playerFaction);
      const sp = factionSpawns[0] ?? this.mapDef.spawns[0];
      this.player.resetAt(sp.pos, this.physics);
      this.fpCamera.yaw = sp.yaw;
      this.fpCamera.pitch = 0;
      this.scoreLimit = 100;
      this.matchTimerSec = 900;
      this.aiSystem.configureRespawn(true, 5.0);
      // Deploy in staggered 10-soldier reinforcement waves every 10s up to full 50v50 (never spawns all 50 at once!)
      this.aiSystem.spawnTeamSquads(this.playerFaction, 49, 50, this.mapDef, {
        initialAllies: 9,
        initialEnemies: 10,
        waveSize: 10,
        waveIntervalSec: 10.0,
      });
      this.spawnAutonomousCombatDrones(false);
    } else {
      // Spawn player with their chosen Faction Platoon (Tatmadaw vs EAO)
      const factionSpawns = this.mapDef.spawns.filter((s) => s.team === this.playerFaction);
      const sp = factionSpawns[0] ?? this.mapDef.spawns[0];
      this.player.resetAt(sp.pos, this.physics);
      this.fpCamera.yaw = sp.yaw;
      this.fpCamera.pitch = 0;
      this.scoreLimit = mode === 'DOMINATION' ? 150 : 20;
      this.matchTimerSec = 600;
      // Large-Scale 20v20 Permadeath Platoon Warfare: Player + 19 Allied Soldiers vs 20 Rival Soldiers!
      this.aiSystem.configureRespawn(false, 5.0);
      this.aiSystem.spawnTeamSquads(this.playerFaction, 19, 20, this.mapDef);
      this.spawnAutonomousCombatDrones(false);
    }

    // Stage drivable military Trucks (8 seats) & Ford Raptor Cars (6 seats) inside Eastern Bago bases
    if (this.activeArenaMapId === 'bago_east' && mode !== 'PRACTICE_RANGE' && this.vehicleManager) {
      this.spawnBagoEastMotorPool(this.playerFaction);
    }

    this.configureObjectiveVisuals(mode);
    this.screenState = 'IN_GAME';
    this.viewModel.rig.visible = true;
    void this.audio.unlockAndInit();
    this.audio.missionAudio.onMissionGameplayStart(this.playerFaction);
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public async connectPrivateMultiplayerSession(params: {
    reservation: Parameters<ColyseusMultiplayerManager['connectWithSeatReservation']>[0]['reservation'];
    dbRoomId: string;
    colyseusRoomId: string;
    roomCode: string | null;
    playerId: string;
  }): Promise<void> {
    if (!this.colyseusMp && this.initPromise) {
      await this.initPromise.catch(() => undefined);
    }
    if (!this.colyseusMp) {
      throw new Error(this.initError ?? 'Multiplayer 3D session manager is still initializing — wait 1s and retry');
    }
    await this.colyseusMp.connectWithSeatReservation(params);
    this.colyseusMp.sendSelectLoadout(
      this.primaryLoadout,
      this.secondaryLoadout,
      this.heavyLoadout
    );
  }

  public async leavePrivateMultiplayerSession(): Promise<void> {
    this.isPrivateColyseusMp = false;
    this.isMultiplayer = false;
    await this.colyseusMp?.disconnect(true);
    this.returnToMainMenu();
  }

  public getPrivateLobbyState(): PrivateLobbySnapshot | null {
    return this.privateLobbyState;
  }

  public startMultiplayerMatch(matchId: string, wsTicket: string, mode: GameModeId): void {
    this.ensureTerrainMode(false);
    this.missionManager?.clearRuntimeEntities();
    this.aiSystem.clearBots();
    this.isMultiplayer = true;
    this.activeMode = mode;
    this.resetCommonMatchState();

    this.viewModel.setFaction(this.playerFaction);
    const factionSpawns = this.mapDef.spawns.filter((s) => s.team === this.playerFaction);
    const sp = factionSpawns[0] ?? this.mapDef.spawns[0];
    this.player.resetAt(sp.pos, this.physics);
    this.fpCamera.yaw = sp.yaw;
    this.fpCamera.pitch = 0;

    this.configureObjectiveVisuals(mode);
    this.netClient.connect(matchId, wsTicket);
    this.screenState = 'IN_GAME';
    this.viewModel.rig.visible = true;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  private resetCommonMatchState(): void {
    this.isFullMapOpen = false;
    this.interactJustPressed = false;
    this.tankOpticZoomHeld = false;
    this.medkits = HEAL_CONSTANTS.STARTING_MEDKITS;
    this.isHealing = false;
    this.healProgress = 0;
    this.vehicleCoverHud = null;
    this.vehicleCoverHudTimer = 0;
    this.passiveCoverProbeTimer = 0;
    this.passengerSystem.clear();
    this.bagoOps.reset();
    this.artillery.reset((g) => this.mapRenderer?.removeSceneGroup(g));
    this.targetLock.reset();
    this.artilleryMortar?.reset();
    this.cachedArtilleryAimDist = null;
    this.aiSystem?.setPassiveRoamMode(false);
    this.missionLocationManager?.clearRuntime();
    this.openWorldSquad?.clearSquad();
    this.vehicleManager?.clearAll();
    this.health = this.maxHealth;
    this.combatStress = 0;
    this.respawnCountdown = 0;
    this.localKills = 0;
    this.localDeaths = 0;
    this.localHeadshots = 0;
    this.localObjectives = 0;
    this.localScore = 0;
    this.tatmadawScore = 0;
    this.eaoScore = 0;
    this.mpRoundNumber = 1;
    this.mpRoundPhase = 'ACTIVE';
    this.mpRoundPhaseTimerSec = 0;
    this.mpSidesSwitched = false;
    this.mpRoundWinnerTeam = '';
    this.mpCaptureOwner = '';
    this.mpCaptureLeadingTeam = '';
    this.mpCaptureProgress = 0;
    this.mpCaptureContested = false;
    this.spectatorTargetCallsign = null;
    this.rangeShotsFired = 0;
    this.rangeShotsHit = 0;
    this.rangeTargetsHit = 0;
    this.winnerText = null;
    this.killFeed = [];
    this.damageIndicators = [];

    this.weapons.configureLoadout(this.primaryLoadout, this.secondaryLoadout, this.heavyLoadout);
    this.viewModel.equipWeapon(this.weapons.activeConfig);
    this.exitDroneFpMode();
    for (const r of this.activeRockets) {
      this.mapRenderer.removeRocketProjectileGroup(r.group);
    }
    this.activeRockets.length = 0;

    for (const sd of this.activeSkyDrones) {
      this.mapRenderer.removeSceneGroup(sd.group);
    }
    this.activeSkyDrones.length = 0;

    for (const b of this.activeFallingBombs) {
      this.mapRenderer.removeSceneGroup(b.group);
    }
    this.activeFallingBombs.length = 0;

    this.propHp.clear();
    for (const p of this.mapDef.props) {
      if (p.destructible) {
        this.propHp.set(p.id, p.destructible.hp);
      }
    }
    this.physics.resetDestructibleProps(this.mapDef);
    this.mapRenderer.resetProps();
  }

  private configureObjectiveVisuals(mode: GameModeId): void {
    this.soloZones.length = 0;
    for (const z of this.mapDef.dominationZones) {
      const ring = this.mapRenderer.zoneRings.get(z.id);
      if (ring) ring.visible = mode === 'DOMINATION';
      if (mode === 'DOMINATION') {
        this.soloZones.push({
          id: z.id,
          label: z.label,
          x: z.pos[0],
          y: z.pos[1],
          z: z.pos[2],
          radius: z.radius,
          owner: 'NEUTRAL',
          progress: 0,
        });
      }
    }
    for (const team of ['TATMADAW', 'EAO'] as const) {
      const baseRing = this.mapRenderer.zoneRings.get(`RESPAWN_${team}`);
      if (baseRing) baseRing.visible = mode === 'TDM';
      const fg = this.mapRenderer.flagMeshes.get(team);
      if (fg) fg.visible = mode === 'CTF' || mode === 'TDM';
      if (mode === 'TDM') {
        const bp = this.mapDef.flagBases[team];
        this.soloZones.push({
          id: `RESPAWN_${team}`,
          label: team === 'TATMADAW' ? 'MM RESPAWN POINT' : 'EAO RESPAWN POINT',
          x: bp[0],
          y: bp[1],
          z: bp[2],
          radius: 7.5,
          owner: team,
          progress: 1,
        });
      }
    }
  }

  public pauseMatch(): void {
    if (this.screenState === 'IN_GAME') {
      this.isFullMapOpen = false;
      this.screenState = 'PAUSED';
      this.clearTransientInputs();
      this.releasePointerLock();
      this.emitSnapshot();
    }
  }

  public resumeMatch(): void {
    if (this.screenState === 'PAUSED') {
      this.screenState = 'IN_GAME';
      this.requestPointerLock();
      this.emitSnapshot();
    }
  }

  public returnToMainMenu(): void {
    const wasMissionFailed = this.screenState === 'MISSION_FAILED';
    this.isFullMapOpen = false;
    this.interactJustPressed = false;
    this.tankOpticZoomHeld = false;
    this.medkits = HEAL_CONSTANTS.STARTING_MEDKITS;
    this.isHealing = false;
    this.healProgress = 0;
    this.vehicleCoverHud = null;
    this.vehicleCoverHudTimer = 0;
    this.passiveCoverProbeTimer = 0;
    this.passengerSystem.clear();
    this.bagoOps.reset();
    this.artillery.reset((g) => this.mapRenderer?.removeSceneGroup(g));
    this.targetLock.reset();
    this.artilleryMortar?.reset();
    this.cachedArtilleryAimDist = null;
    this.aiSystem?.setPassiveRoamMode(false);
    this.missionLocationManager?.clearRuntime();
    this.openWorldSquad?.clearSquad();
    this.vehicleManager?.clearAll();
    this.exitDroneFpMode();
    this.missionManager?.clearRuntimeEntities();
    this.netClient?.disconnect();
    if (this.isPrivateColyseusMp) {
      this.isPrivateColyseusMp = false;
      this.isMultiplayer = false;
      void this.colyseusMp?.disconnect(true);
    }
    this.aiSystem?.clearBots();
    for (const sd of this.activeSkyDrones) {
      this.mapRenderer?.removeSceneGroup(sd.group);
    }
    this.activeSkyDrones.length = 0;
    for (const b of this.activeFallingBombs) {
      this.mapRenderer?.removeSceneGroup(b.group);
    }
    this.activeFallingBombs.length = 0;
    this.clearTransientInputs();
    this.releasePointerLock();
    this.screenState = 'MAIN_MENU';
    if (this.viewModel) this.viewModel.rig.visible = false;
    if (wasMissionFailed) {
      this.audio.voiceEvents.onReturnToMissionSelection();
    }
    this.audio.missionAudio.onEnterMainMenu();
    this.emitSnapshot();
  }

  private clearTransientInputs(): void {
    const i = this.player.input;
    i.forward = false;
    i.backward = false;
    i.left = false;
    i.right = false;
    i.analogMoveX = 0;
    i.analogMoveZ = 0;
    i.sprint = false;
    i.crouch = false;
    i.prone = false;
    i.fireHeld = false;
    i.fireJustPressed = false;
    i.adsHeld = false;
    i.scoreboardHeld = false;
    this.interactHeld = false;
  }

  public tickFrame(rawDt: number): void {
    if (!this.initialized || !this.camera || !this.scene) return;
    const dt = Math.min(rawDt, 0.05);
    this.elapsedSec += dt;
    this.audio.step(dt);
    this.combatStress = THREE.MathUtils.damp(
      this.combatStress,
      this.health > 0 && this.health < 35 ? 0.55 : 0,
      4.5,
      dt
    );

    this.fpsFrames += 1;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    if (this.screenState === 'MAIN_MENU') {
      this.viewModel.rig.visible = false;
      this.menuOrbitAngle += dt * 0.11;
      const focusX = sampleRiverCenterX(18);
      const focusZ = 18;
      const rad = 46;
      this.camera.position.set(
        focusX + Math.cos(this.menuOrbitAngle) * rad,
        15.5 + Math.sin(this.menuOrbitAngle * 0.7) * 2.4,
        focusZ + Math.sin(this.menuOrbitAngle) * rad
      );
      this.camera.lookAt(focusX, 3.2, focusZ);
      this.mapRenderer.update(dt, this.elapsedSec, this.camera);
    this.cityLife.update(dt, this.player.feetPos);
      return;
    }

    this.viewModel.rig.visible =
      this.health > 0 &&
      !this.isDroneFpActive &&
      !this.artillery.equipped &&
      !this.vehicleManager?.getPlayerVehicle();
    const activePlay = this.screenState === 'IN_GAME';

    if (this.health <= 0) {
      if (this.isDroneFpActive) {
        this.exitDroneFpMode();
      }
      if (
        this.activeMode === 'CAMPAIGN_MISSION' ||
        (this.activeMode === 'OPEN_WORLD' && this.missionLocationManager?.activeMission)
      ) {
        if (this.screenState === 'IN_GAME') {
          this.missionManager?.onPlayerDefeated();
          this.audio.missionAudio.triggerMissionDefeatSequence(this.playerFaction);
          this.screenState = 'MISSION_FAILED';
          this.releasePointerLock();
          missionUiController.publish();
          this.emitSnapshot();
        }
      } else if (
        !this.isMultiplayer &&
        this.activeMode !== 'PRACTICE_RANGE' &&
        this.activeMode !== 'TDM' &&
        this.activeMode !== 'OPEN_WORLD' &&
        this.activeMode !== 'BAGO_OPEN_WORLD'
      ) {
        // Strict Permadeath in Solo Skirmish / Domination: fallen soldiers do NOT revive!
        if (this.screenState === 'IN_GAME') {
          this.winnerText = 'KILLED IN ACTION // DEFEAT — FALLEN SOLDIERS DO NOT REVIVE';
          this.audio.missionAudio.triggerMissionDefeatSequence(this.playerFaction);
          this.screenState = 'GAME_OVER';
          this.releasePointerLock();
          this.emitSnapshot();
        }
      } else if (this.isPrivateColyseusMp) {
        this.respawnCountdown = Math.max(0, this.respawnCountdown - dt);
      } else {
        this.respawnCountdown = Math.max(0, this.respawnCountdown - dt);
        if (this.respawnCountdown <= 0) {
          const factionSpawns = this.mapDef.spawns.filter((s) => s.team === this.playerFaction);
          const sp = factionSpawns[Math.floor(Math.random() * factionSpawns.length)] ?? this.mapDef.spawns[0];
          this.player.resetAt(sp.pos, this.physics);
          this.fpCamera.yaw = sp.yaw;
          this.health = this.maxHealth;
          this.weapons.refillAllAmmo();
          if (this.isMultiplayer) this.netClient.sendRespawnRequest();
          this.emitSnapshot();
        }
      }
    } else {
      this.timeSinceLastHit += dt;
      if (!this.isMultiplayer && this.timeSinceLastHit > 5.0 && this.health < this.maxHealth) {
        this.health = Math.min(this.maxHealth, Math.round(this.health + 18 * dt));
      }
    }

    // Consume edge-triggered [E] vehicle mount / dismount interaction & auto-coordinate squad boarding
    const passengerRoster = this.getActivePassengerRoster();
    const interactTriggered = this.interactJustPressed;
    this.interactJustPressed = false;
    if (this.isPrivateColyseusMp && activePlay && this.health > 0 && !this.isDroneFpActive) {
      if (interactTriggered && this.colyseusMp?.connected) {
        const mountedNow = this.vehicleManager?.getPlayerVehicle() ?? null;
        if (mountedNow) {
          this.colyseusMp.sendVehicleInteract(mountedNow.id);
        } else if (
          this.colyseusMp.getZombieHudState(this.player.feetPos.x, this.player.feetPos.z)
            ?.nearbyRescuePrompt
        ) {
          this.colyseusMp.sendZombieRescue();
        } else if (this.vehicleManager) {
          const near = this.vehicleManager.findNearestInteractable(this.player.feetPos, 5.4);
          this.colyseusMp.sendVehicleInteract(near?.vehicle.id);
        } else {
          this.colyseusMp.sendVehicleInteract();
        }
      }
    } else if (activePlay && this.health > 0 && !this.isDroneFpActive && this.vehicleManager) {
      const mountedNow = this.vehicleManager.getPlayerVehicle();
      if (mountedNow && interactTriggered) {
        const exit = this.vehicleManager.dismountPlayer((x, z) =>
          this.sampleActiveWalkableHeight(x, z)
        );
        if (exit) {
          this.player.resetAt([exit.exitPos.x, exit.exitPos.y, exit.exitPos.z], this.physics);
          this.fpCamera.setOrientation(exit.exitYaw, 0);
          this.viewModel.rig.visible = true;
          this.vehicleManager.setConvoyFollowEnabled(false);
          if (passengerRoster.members.length > 0) {
            const targetVehs = [
              mountedNow,
              ...this.vehicleManager.getConvoyVehicles().filter((v) => v.id !== mountedNow.id),
            ];
            this.passengerSystem.orderDisembarkConvoy(
              targetVehs,
              passengerRoster.members,
              (x, z) => this.sampleActiveWalkableHeight(x, z)
            );
          }
          this.emitSnapshot();
        }
      } else if (!mountedNow && interactTriggered) {
        const near = this.vehicleManager.findNearestInteractable(this.player.feetPos, 4.8);
        if (near) {
          this.vehicleManager.mountPlayer(near.vehicle.id);
          if (this.artillery.equipped) {
            this.artillery.equipped = false;
            this.artilleryMortar?.stow();
          }
          this.viewModel.rig.visible = false;
          this.player.input.fireHeld = false;
          this.player.input.adsHeld = false;
          this.vehicleManager.setConvoyFollowEnabled(true);
          if (passengerRoster.members.length > 0) {
            // Fill the player's own Truck (up to 7 teammates) or Car (up to 5 teammates) first!
            this.passengerSystem.orderBoardVehicle(near.vehicle, passengerRoster.members, false);
            // Overflow remaining squadmates into same-faction escort convoy vehicles if present
            const escorts = this.vehicleManager
              .getConvoyVehicles()
              .filter(
                (v) =>
                  v.id !== near.vehicle.id &&
                  !v.destroyed &&
                  v.convoyRole === 'AI_ESCORT' &&
                  (v.faction === 'SHARED' || v.faction === this.playerFaction)
              );
            if (escorts.length > 0 && (this.activeMode === 'OPEN_WORLD' || this.activeMode === 'BAGO_OPEN_WORLD' || this.activeMode === 'CAMPAIGN_MISSION')) {
              this.passengerSystem.orderBoardConvoy(escorts, passengerRoster.members);
            }
          }
          this.emitSnapshot();
        }
      }
    }

    const activeVehicle = this.vehicleManager?.getPlayerVehicle() ?? null;
    const isDrivingVehicle = Boolean(activePlay && this.health > 0 && activeVehicle);

    // Keep dynamic vehicle Rapier colliders synced before stepping on-foot player physics
    this.syncDynamicVehiclePhysicsColliders();

    const isRoundFreeze =
      this.isPrivateColyseusMp &&
      this.mpRuleset === 'ELIMINATION_BO5' &&
      (this.mpRoundPhase === 'PRE_ROUND' || this.mpRoundPhase === 'ROUND_END');

    const FIXED_STEP = 1 / 60;
    this.physicsAccumulator = Math.min(0.12, this.physicsAccumulator + dt);
    while (this.physicsAccumulator >= FIXED_STEP) {
      this.physicsAccumulator -= FIXED_STEP;
      if (activePlay && this.health > 0 && !this.isDroneFpActive && !isDrivingVehicle) {
        this.mpSteppedPhysicsDt += FIXED_STEP;
        if (!isRoundFreeze) {
          if (this.player.input.jumpQueued) this.mpCapturedJump = true;
          this.player.stepPhysics(
            FIXED_STEP,
            this.fpCamera.yaw,
            this.weapons.activeConfig.moveSpeedMultiplier,
            this.viewModel.adsBlend > 0.5,
            this.physics,
            (surf, sprinting) => {
              this.audio.playPlayerFootstep(surf, sprinting);
              if (sprinting && !this.isMultiplayer) {
                this.aiSystem.notifySoundStimulus(this.player.feetPos, 15.0, this.playerFaction);
              }
            },
            (impactSpeed) => {
              this.fpCamera.triggerLandingImpulse(impactSpeed);
            }
          );
        }
      }
      this.physics.step();
    }

    if (this.vehicleManager) {
      const driverInput: VehicleControlInput = isDrivingVehicle
        ? {
            throttle: THREE.MathUtils.clamp(
              (this.player.input.forward ? 1 : 0) -
                (this.player.input.backward ? 1 : 0) -
                this.player.input.analogMoveZ,
              -1,
              1
            ),
            steer: THREE.MathUtils.clamp(
              (this.player.input.left ? 1 : 0) -
                (this.player.input.right ? 1 : 0) -
                this.player.input.analogMoveX,
              -1,
              1
            ),
            handbrake: this.handbrakeHeld,
          }
        : { throttle: 0, steer: 0, handbrake: true };

      if (
        this.isPrivateColyseusMp &&
        isDrivingVehicle &&
        this.vehicleManager.activePlayerSeatIndex === 0 &&
        this.colyseusMp?.connected
      ) {
        if (this.heliFireHeld && activeVehicle?.typeId === 'helicopter') {
          this.tryFireNetworkTankCannon();
        }
        this.mpVehicleSendAccumulator += dt;
        if (this.mpVehicleSendAccumulator >= 1 / 30 - 0.001) {
          const sendDt = Math.min(0.08, this.mpVehicleSendAccumulator);
          this.mpVehicleSendAccumulator = 0;
          const aim = this.vehicleManager.getNetworkTurretAim();
          const strafeVal = THREE.MathUtils.clamp(
            (this.player.input.right ? 1 : 0) -
              (this.player.input.left ? 1 : 0) +
              this.player.input.analogMoveX,
            -1,
            1
          );
          this.colyseusMp.sendVehicleDriveInput({
            dt: sendDt,
            throttle: driverInput.throttle,
            steer: driverInput.steer,
            strafe: strafeVal,
            ascend: this.handbrakeHeld || this.touchHeliAscend,
            descend: this.player.input.crouch || this.touchHeliDescend,
            boost: this.player.input.sprint,
            handbrake: driverInput.handbrake,
            turretYaw: aim.yaw,
            cannonPitch: aim.pitch,
          });
        }
      } else {
        this.mpVehicleSendAccumulator = 0;
      }

      this.vehicleManager.step(
        dt,
        driverInput,
        (x, z) => this.sampleActiveVehicleGroundHeight(x, z),
        (x, z) => this.classifyActiveSurface(x, z),
        this.mapDef,
        Math.max(162, this.mapDef.boundsHalfExtent - 16),
        (destroyedVehicle) => {
          this.mapRenderer.spawnBlastCraterAndExplosion(
            destroyedVehicle.physics.pos,
            new THREE.Vector3(0, 1, 0),
            1.4
          );
          this.audio.play3D('explosion', destroyedVehicle.physics.pos, 1.4, 9.0, 130.0, 0.04);
          if (passengerRoster.members.length > 0) {
            this.passengerSystem.ejectAllOnDestroyed(
              destroyedVehicle,
              passengerRoster.members,
              (x, z) => this.sampleActiveWalkableHeight(x, z)
            );
          }
          if (destroyedVehicle.id === this.vehicleManager.activePlayerVehicleId) {
            const exit = this.vehicleManager.dismountPlayer((x, z) =>
              this.sampleActiveWalkableHeight(x, z)
            );
            if (exit) {
              this.player.resetAt([exit.exitPos.x, exit.exitPos.y, exit.exitPos.z], this.physics);
              this.viewModel.rig.visible = true;
            }
          }
        },
        this.camera?.position ?? this.player.feetPos
      );

      // Step AI Squad Vehicle Boarding, Seated Synchronization & Safe Disembarking
      if (activePlay && passengerRoster.members.length > 0) {
        this.passengerSystem.step(
          dt,
          passengerRoster.members,
          this.vehicleManager,
          (x, z) => this.sampleActiveWalkableHeight(x, z),
          this.mapDef,
          passengerRoster.nav
        );
      }

      if (
        activePlay &&
        (this.activeMode === 'OPEN_WORLD' || this.activeMode === 'BAGO_OPEN_WORLD') &&
        this.openWorldSquad &&
        !this.missionLocationManager?.activeMission
      ) {
        this.openWorldSquad.update(
          dt,
          this.player.feetPos,
          this.fpCamera.yaw,
          this.player.stance === 'CROUCH',
          [],
          this.physics,
          this.audio,
          this.mapRenderer,
          () => {},
          undefined,
          this.activeMode === 'BAGO_OPEN_WORLD'
            ? {
                sampleWalkableHeight: (x: number, z: number) =>
                  sampleMapWalkableHeight('bago_east', x, z),
                mapDef: this.mapDef,
              }
            : {
                sampleWalkableHeight: sampleOpenWorldWalkableHeight,
                sampleRiverCenterX: sampleOpenWorldRiverCenterX,
                bridges: OPEN_WORLD_BRIDGES,
                mapDef: this.mapDef,
              }
        );
      }

      const postMounted = this.vehicleManager.getPlayerVehicle();
      if (activePlay && postMounted) {
        this.player.feetPos.copy(postMounted.physics.pos);
        this.player.eyePos.set(
          postMounted.physics.pos.x,
          postMounted.physics.pos.y + 1.55,
          postMounted.physics.pos.z
        );
        this.physics.setPlayerPosition(
          postMounted.physics.pos.x,
          postMounted.physics.pos.y + 0.25,
          postMounted.physics.pos.z
        );
        this.fpCamera.yaw = postMounted.physics.yaw;
      }

      if (activePlay && this.health > 0) {
        if (postMounted) {
          this.resolveSoloVehicleRamming();
        } else {
          this.resolveOnFootPlayerVehiclePushOut();
        }
      }
    }

    if (this.vehicleCoverHudTimer > 0) {
      this.vehicleCoverHudTimer = Math.max(0, this.vehicleCoverHudTimer - dt);
      if (this.vehicleCoverHudTimer === 0) {
        this.vehicleCoverHud = null;
      }
    }

    // Throttled passive vehicle-cover HUD check (~4 Hz) when taking tactical cover behind a vehicle
    this.passiveCoverProbeTimer += dt;
    if (this.passiveCoverProbeTimer >= 0.24) {
      this.passiveCoverProbeTimer = 0;
      const mountedNow = this.vehicleManager?.getPlayerVehicle() ?? null;
      if (activePlay && !mountedNow && this.health > 0) {
        const allVehicles = this.getAllCoverVehicles();
        if (allVehicles.length > 0) {
          let nearestThreat: THREE.Vector3 | null = null;
          let bestDistSq = 95 * 95;
          const enemyUnits =
            this.activeMode === 'CAMPAIGN_MISSION'
              ? this.missionManager?.enemyAI.units
              : this.activeMode === 'OPEN_WORLD'
                ? this.missionLocationManager?.enemyAI.units
                : undefined;
          if (enemyUnits) {
            for (const u of enemyUnits) {
              if (u.fsm.state === 'DEFEATED') continue;
              const dSq = u.pos.distanceToSquared(this.player.feetPos);
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                nearestThreat = u.pos;
              }
            }
          } else {
            for (const bot of this.aiSystem.bots) {
              if (bot.state === 'DEAD' || bot.isAllyToPlayer) continue;
              const dSq = bot.pos.distanceToSquared(this.player.feetPos);
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                nearestThreat = bot.pos;
              }
            }
          }

          if (nearestThreat) {
            const threatEye = nearestThreat.clone().add(new THREE.Vector3(0, 1.55, 0));
            const cov = evaluateVehicleCoverForTarget(
              threatEye,
              this.player.feetPos,
              this.player.stance === 'CROUCH',
              allVehicles
            );
            if (cov.status !== 'NONE') {
              const vehMatch = this.vehicleManager?.vehicles.find((v) => v.id === cov.vehicleId);
              this.vehicleCoverHud = {
                status: cov.status,
                material: cov.material,
                mitigationPct: Math.round((1 - cov.damageMultiplier) * 100),
                vehicleName: vehMatch?.displayName ?? 'MILITARY VEHICLE',
              };
              this.vehicleCoverHudTimer = 0.45;
            }
          }
        }
      }
    }

    if (this.isOpenWorldActive) {
      const mountedVeh = this.vehicleManager?.getPlayerVehicle() ?? this.vehicleManager?.vehicles[0];
      worldUiController.worldManager.updateLiveTransforms({
        playerX: this.player.feetPos.x,
        playerZ: this.player.feetPos.z,
        playerYaw: this.fpCamera.yaw,
        vehicleX: mountedVeh?.physics.pos.x,
        vehicleZ: mountedVeh?.physics.pos.z,
        vehicleYaw: mountedVeh?.physics.yaw,
      });
      this.mapRenderer.applyEnvironment(
        dt,
        this.player.feetPos.x,
        this.player.feetPos.z,
        this.worldTimeOfDay,
        this.environmentManager
      );
    }

    const cfg = this.weapons.activeConfig;
    if (this.isDroneFpActive && activePlay && this.health > 0) {
      this.stepPlayerDroneFpMode(dt);
    } else if (isDrivingVehicle) {
      const lookSens = 0.0022 * this.settings.mouseSensitivity;
      this.vehicleManager.updateCamera(
        dt,
        this.camera,
        this.vehicleMouseDeltaX,
        this.vehicleMouseDeltaY,
        lookSens,
        this.settings.fov,
        (x, z) => this.sampleActiveTerrainHeight(x, z),
        this.tankOpticZoomHeld
      );
      this.vehicleMouseDeltaX = 0;
      this.vehicleMouseDeltaY = 0;
    } else {
      this.vehicleMouseDeltaX = 0;
      this.vehicleMouseDeltaY = 0;
      if (this.isPrivateColyseusMp && activePlay && this.health <= 0) {
        const spec = this.colyseusMp.getSpectatorTarget(this.spectatorTargetPos);
        if (spec) {
          this.spectatorTargetCallsign = spec.callsign;
          const camYaw = this.fpCamera.yaw;
          const distBack = 3.8;
          const desiredX = this.spectatorTargetPos.x + Math.sin(camYaw) * distBack;
          const desiredZ = this.spectatorTargetPos.z + Math.cos(camYaw) * distBack;
          const groundFloor = this.sampleActiveTerrainHeight(desiredX, desiredZ) + 1.1;
          const desiredY = Math.max(
            groundFloor,
            this.spectatorTargetPos.y + 2.1 - Math.sin(this.fpCamera.pitch) * 1.4
          );
          this.spectatorDesiredCamPos.set(desiredX, desiredY, desiredZ);
          this.camera.position.lerp(this.spectatorDesiredCamPos, Math.min(1, dt * 8));
          this.camera.lookAt(
            this.spectatorTargetPos.x,
            this.spectatorTargetPos.y + 1.45,
            this.spectatorTargetPos.z
          );
        } else {
          this.spectatorTargetCallsign = null;
          this.fpCamera.update(
            dt,
            this.camera,
            this.player.eyePos,
            0,
            true,
            false,
            false,
            this.settings.fov,
            cfg.adsFovDeg
          );
        }
      } else {
        this.spectatorTargetCallsign = null;
        this.fpCamera.update(
          dt,
          this.camera,
          this.player.eyePos,
          this.player.horizontalSpeed,
          this.player.grounded,
          this.player.stance === 'SPRINT',
          this.viewModel.adsBlend > 0.45,
          this.settings.fov,
          cfg.adsFovDeg
        );
      }

      if (activePlay && this.health > 0 && !isRoundFreeze && !this.artillery.equipped) {
        const isSprintingNow = this.player.stance === 'SPRINT';
        this.weapons.update(
          dt,
          (soundId) => {
            if (soundId === 'reload_mag_out') {
              this.audio.play2D('gun_reload', 0.86, 0.02);
            } else if (
              soundId === 'reload_mag_in' &&
              (cfg.id === 'm1014_shotgun' || cfg.id === 'spas12_shotgun')
            ) {
              this.audio.play2D('reload_mag_in', 0.52, 0.03);
            }
          },
          this.viewModel.adsBlend > 0.45,
          isSprintingNow
        );
        const fireResult = this.weapons.tryFire(
          this.player.input.fireHeld,
          this.player.input.fireJustPressed,
          this.camera,
          this.viewModel.adsBlend,
          this.player.horizontalSpeed,
          this.player.stance === 'CROUCH' || this.player.stance === 'PRONE',
          isSprintingNow
        );
        this.player.input.fireJustPressed = false;

        if (fireResult.dryFire) {
          this.audio.play2D('dry_fire', 0.65, 0.02);
        } else if (fireResult.fired) {
          this.executeWeaponFire(fireResult.rays);
        }
      } else {
        if (activePlay && this.health > 0 && this.artillery.equipped && this.camera) {
          const aimPt = this.raycastArtilleryAimTarget();
          this.cachedArtilleryAimDist = aimPt
            ? Math.round(aimPt.distanceTo(this.camera.position))
            : null;
        } else {
          this.cachedArtilleryAimDist = null;
        }
        this.player.input.fireJustPressed = false;
      }

      this.viewModel.update(
        dt,
        cfg,
        activePlay && this.player.input.adsHeld && this.health > 0,
        this.weapons.activeState.isReloading,
        this.weapons.reloadProgress,
        this.player.stance === 'SPRINT',
        this.fpCamera.lastMouseDeltaX,
        this.fpCamera.lastMouseDeltaY,
        this.fpCamera.bobOffset,
        this.weapons.activeState.ammoInMag,
        this.weapons.stateManager
      );
    }

    this.updateTargetLock(dt, activePlay, WEAPON_REGISTRY[this.weapons.activeState.weaponId]);

    this.stepActiveRockets(dt);
    this.stepActiveFallingBombs(dt);
    if (activePlay && this.isArtilleryAvailable()) {
      const pinNow = this.artillery.getPin();
      this.artilleryMortar?.update({
        dt,
        playerFeetPos: this.player.feetPos,
        playerYaw: this.fpCamera.yaw,
        targetXZ: pinNow ? [pinNow.x, pinNow.z] : null,
        sampleGroundY: (x, z) => this.sampleActiveWalkableHeight(x, z),
        callbacks: {
          onBaseplateSlam: (pos) => {
            this.audio.play3D('impact_metal', pos, 0.78, 3.0, 42.0, 0.05, 0.76);
          },
          onBarrelLock: (pos) => {
            this.audio.play3D('reload_bolt', pos, 0.72, 3.0, 35.0, 0.04, 0.85);
          },
          onPrepareComplete: () => {
            this.audio.play2D('reload_mag_in', 0.7, 0.03, 0.92);
            this.scoreNotification = {
              text: '120MM MORTAR DEPLOYED — READY TO FIRE',
              bonus: '[LMB] DIRECT FIRE • [RMB / M] PIN ON MAP',
              timestamp: performance.now(),
            };
          },
          onMuzzleSmoke: (pos) => {
            this.mapRenderer.spawnRocketSmokePuff(pos, 0.65);
          },
        },
      });
      this.artillery.step({
        dt,
        sampleGroundY: (x, z) => this.sampleActiveTerrainHeight(x, z),
        createShellMesh: (pos) => {
          const grp = this.mapRenderer.createDroneBombVisual();
          grp.scale.setScalar(2.2);
          grp.position.copy(pos);
          return grp;
        },
        onShellLaunched: () => {
          // Animated 3D shell drop + barrel recoil + upward muzzle fireball + skyward launch!
          this.artilleryMortar?.triggerRoundFire((smokePos) =>
            this.mapRenderer.spawnRocketSmokePuff(smokePos, 0.62)
          );
          // Deep 120mm mortar / howitzer cannon fire thump
          this.audio.play2D('rpg_launch', 0.84, 0.03, 0.66);
          this.fpCamera.triggerLandingImpulse(4.2);
        },
        onShellWhistle: (pos) => {
          this.audio.play3D('bomb_whistle', pos, 1.05, 16, 220, 0.03, 0.84);
        },
        onShellSmoke: (pos) => {
          this.mapRenderer.spawnRocketSmokePuff(pos, 0.56);
        },
        onShellImpact: (ev) => {
          // In Colyseus Private MP rooms (1v1 / 5v5 / Co-op), server broadcasts authoritative impacts & damage!
          if (this.isPrivateColyseusMp) return;
          this.detonateExplosiveOrdnance(
            'rpg7_launcher',
            ev.impactPoint,
            new THREE.Vector3(0, 1, 0),
            null,
            ev.attackerFaction,
            ev.attackerCallsign,
            true,
            {
              radius: ev.blastRadiusMeters,
              maxDmg: ev.maxDamage,
              weaponLabel: '120MM ARTILLERY',
              visualScale: 1.75,
            }
          );
        },
        onRemoveMesh: (grp) => this.mapRenderer.removeSceneGroup(grp),
      });
    }
    if (!this.isMultiplayer && activePlay && this.activeMode !== 'PRACTICE_RANGE') {
      this.stepAutonomousSkyDrones(dt);
    }

    this.indoorProbeTimer += dt;
    if (this.indoorProbeTimer >= 0.25) {
      this.indoorProbeTimer = 0;
      this.cachedIsIndoors = this.physics.isPositionIndoors(this.player.feetPos);
    }
    this.audio.updateListener(this.camera, this.cachedIsIndoors);

    if (this.isPrivateColyseusMp) {
      this.colyseusMp.updateRemoteRendering(dt, this.camera.position);
      this.colyseusMp.reconcileLocalPlayer(this.player.feetPos, [
        this.weapons.slots[0].weaponId,
        this.weapons.slots[1].weaponId,
        this.weapons.slots[2].weaponId,
      ]);
      if (this.mpSteppedPhysicsDt >= 1 / 30 - 0.001) {
        this.flushPrivateMpMoveInput(false);
      }
    } else if (this.isMultiplayer) {
      this.netClient.updateRemoteInterpolation(dt);
      this.netSendAccumulator += dt;
      if (this.netSendAccumulator >= 1 / 25) {
        this.netSendAccumulator = 0;
        this.netClient.sendInputFrame(
          dt,
          this.player.feetPos,
          this.player.velocity,
          this.fpCamera.yaw,
          this.fpCamera.pitch,
          this.player.stance,
          cfg.id
        );
      }
    } else if (activePlay) {
      this.updateSoloMatchLogic(dt);
    }

    this.mapRenderer.update(dt, this.elapsedSec, this.camera);
    this.cityLife.update(dt, this.player.feetPos);

    this.hudPublishAccumulator += dt;
    const hudIntervalSec = 1 / QUALITY_PROFILES[this.settings.graphicsPreset].hudHz;
    if (this.hudPublishAccumulator >= hudIntervalSec) {
      this.hudPublishAccumulator = 0;
      this.emitSnapshot();
    }
  }

  private flushPrivateMpMoveInput(forceEvenIfZeroDt: boolean): void {
    if (
      !this.isPrivateColyseusMp ||
      !this.colyseusMp?.connected ||
      this.screenState !== 'IN_GAME' ||
      this.health <= 0
    ) {
      return;
    }
    const rawDt = this.mpSteppedPhysicsDt;
    if (rawDt < 0.004 && !forceEvenIfZeroDt) return;
    const sendDt = Math.min(0.08, Math.max(0.005, rawDt >= 0.004 ? rawDt : 1 / 60));
    const jump = this.mpCapturedJump;
    this.mpSteppedPhysicsDt = 0;
    this.mpCapturedJump = false;

    this.colyseusMp.sendMoveInputFrame(
      {
        dt: sendDt,
        forward: this.player.input.forward,
        backward: this.player.input.backward,
        left: this.player.input.left,
        right: this.player.input.right,
        analogX: this.player.input.analogMoveX,
        analogZ: this.player.input.analogMoveZ,
        sprint: this.player.input.sprint,
        crouch: this.player.input.crouch,
        prone: this.player.input.prone,
        jump,
        ads: this.viewModel.adsBlend > 0.5,
        yaw: this.fpCamera.yaw,
        pitch: this.fpCamera.pitch,
        weaponSlot: this.weapons.activeSlotIndex,
      },
      this.player.feetPos
    );
  }

  private incrementFactionScore(faction: FactionId, points = 1): void {
    if (faction === 'TATMADAW') this.tatmadawScore += points;
    else this.eaoScore += points;
  }

  private executeWeaponFire(
    rays: ReadonlyArray<{ direction: THREE.Vector3; weapon: (typeof WEAPON_REGISTRY)[WeaponId] }>
  ): void {
    if (!this.camera) return;
    const cfg = this.weapons.activeConfig;
    const profile = QUALITY_PROFILES[this.settings.graphicsPreset];

    this.audio.play2D(cfg.audioFire as Parameters<SpatialAudioEngine['play2D']>[0], 0.92, 0.03);
    this.viewModel.triggerFireImpulse(cfg, profile.dynamicMuzzleLight);
    this.fpCamera.applyWeaponRecoil(
      cfg.recoilPitchDeg,
      (Math.random() * 2 - 1) * cfg.recoilYawDeg
    );

    const { muzzleWorld, ejectWorld } = this.viewModel.getWorldMuzzleAndEject(this.camera);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    if (!cfg.isRocketLauncher) {
      this.mapRenderer.spawnShellCasing(ejectWorld, camRight, camUp);
    }

    if (this.activeMode === 'PRACTICE_RANGE') {
      this.rangeShotsFired += 1;
    } else if (this.activeMode === 'BAGO_OPEN_WORLD') {
      this.aiSystem?.notifyPlayerWeaponFiredInRoam();
    } else if (this.activeMode === 'CAMPAIGN_MISSION') {
      this.missionManager?.notifyPlayerWeaponFired(
        this.player.feetPos,
        cfg.isRocketLauncher ? 85.0 : 54.0
      );
    } else if (this.activeMode === 'OPEN_WORLD' && this.missionLocationManager?.activeMission) {
      this.missionLocationManager.notifySoundStimulus(
        this.player.feetPos,
        cfg.isRocketLauncher ? 85.0 : 52.0,
        this.playerFaction
      );
    } else if (!this.isMultiplayer) {
      this.aiSystem.notifySoundStimulus(
        this.player.feetPos,
        cfg.isRocketLauncher ? 85.0 : 52.0,
        this.playerFaction
      );
      if (rays.length > 0) {
        const aimFocus = this.camera.position.clone().addScaledVector(rays[0].direction, 26.0);
        aimFocus.y = this.sampleActiveTerrainHeight(aimFocus.x, aimFocus.z);
        this.aiSystem.notifyAlliedCombatCallout(aimFocus, 105.0, this.playerFaction);
      }
    }
    this.cityLife.notifyGunfire(this.player.feetPos);

    const eyeOrigin = this.camera.position.clone();

    // Playable Tactical Quadcopter Bomber Drone Launch!
    if (cfg.id === 'drone_bomber' && rays.length > 0) {
      if (this.isPrivateColyseusMp) {
        this.flushPrivateMpMoveInput(false);
        this.colyseusMp.sendFireCommand(
          this.fpCamera.yaw,
          this.fpCamera.pitch,
          this.viewModel.adsBlend > 0.5,
          cfg.id
        );
        const worldHit = this.physics.castWorldRay(eyeOrigin, rays[0].direction, cfg.maxRangeMeters);
        const maxDist = worldHit ? worldHit.distance : cfg.maxRangeMeters;
        const remHit = this.colyseusMp.raycastRemotePlayers(eyeOrigin, rays[0].direction, maxDist);
        const strikePt = remHit
          ? remHit.point
          : worldHit
            ? worldHit.point
            : eyeOrigin.clone().addScaledVector(rays[0].direction, 55);
        const strikeNormal = worldHit && !remHit ? worldHit.normal : new THREE.Vector3(0, 1, 0);
        this.detonateExplosiveOrdnance(
          cfg.id,
          strikePt,
          strikeNormal,
          null,
          this.playerFaction,
          this.localCallsign,
          true
        );
        this.emitSnapshot();
      } else if (this.isMultiplayer) {
        this.netClient.sendFireEvent(
          eyeOrigin,
          rays[0].direction,
          cfg.id,
          this.viewModel.adsBlend > 0.5
        );
      } else {
        this.enterDroneFpMode(2);
      }
      return;
    }

    // Physical 3D RPG-7 Rocket, M79 40mm HE Grenade, OR FIM-92 Stinger Homing SAM Launch!
    if (cfg.isRocketLauncher && rays.length > 0) {
      const isGrenade = cfg.projectileType === 'GRENADE';
      const isHomingSam = cfg.projectileType === 'HOMING_MISSILE';
      const lockedTarget = isHomingSam ? this.targetLock.getLockedTarget() : null;
      const dir = rays[0].direction.clone();
      if (isGrenade) {
        dir.y += 0.045;
        dir.normalize();
      }
      const startPos = muzzleWorld.clone().addScaledVector(dir, 0.45);
      this.spawnOrdnanceProjectile(
        cfg.id,
        isGrenade,
        startPos,
        dir,
        this.playerFaction,
        this.localCallsign,
        true,
        undefined,
        lockedTarget?.id,
        lockedTarget?.kind
      );
      if (isHomingSam) {
        this.targetLock.reset();
      }
      if (this.isPrivateColyseusMp) {
        this.flushPrivateMpMoveInput(false);
        this.colyseusMp.sendFireCommand(
          this.fpCamera.yaw,
          this.fpCamera.pitch,
          this.viewModel.adsBlend > 0.5,
          cfg.id
        );
        this.emitSnapshot();
      } else if (this.isMultiplayer) {
        this.netClient.sendFireEvent(eyeOrigin, dir, cfg.id, this.viewModel.adsBlend > 0.5);
      }
      return;
    }

    if (this.isPrivateColyseusMp) {
      // Flush latest movement/slot state immediately so server raycasts from exact shooter position
      this.flushPrivateMpMoveInput(false);
      this.colyseusMp.sendFireCommand(
        this.fpCamera.yaw,
        this.fpCamera.pitch,
        this.viewModel.adsBlend > 0.5,
        cfg.id
      );
      for (const ray of rays) {
        const worldHit = this.physics.castWorldRay(eyeOrigin, ray.direction, cfg.maxRangeMeters);
        const maxEntityDist = worldHit ? worldHit.distance : cfg.maxRangeMeters;
        const remHit = this.colyseusMp.raycastRemotePlayers(eyeOrigin, ray.direction, maxEntityDist);
        const endPt = remHit
          ? remHit.point
          : worldHit
            ? worldHit.point
            : eyeOrigin.clone().addScaledVector(ray.direction, 55);
        this.mapRenderer.spawnTracer(muzzleWorld, endPt);
        if (!remHit && worldHit) {
          this.mapRenderer.spawnBulletDecal(worldHit.point, worldHit.normal, worldHit.surfaceType);
          this.audio.playSurfaceImpact(worldHit.surfaceType, worldHit.point, 0.56);
        }
      }
      this.emitSnapshot();
      return;
    }

    let registeredHitThisShot = false;
    let bestHitRegion: HitboxRegion | null = null;
    let anyFatal = false;

    for (const ray of rays) {
      const worldHit = this.physics.castWorldRay(eyeOrigin, ray.direction, cfg.maxRangeMeters);
      const maxEntityDist = worldHit ? worldHit.distance : cfg.maxRangeMeters;

      if (this.isMultiplayer) {
        this.netClient.sendFireEvent(
          eyeOrigin,
          ray.direction,
          cfg.id,
          this.viewModel.adsBlend > 0.5
        );
        const remHit = this.netClient.raycastRemotePlayers(
          eyeOrigin,
          ray.direction,
          maxEntityDist,
          this.activeMode
        );
        const endPt = remHit
          ? remHit.point
          : worldHit
            ? worldHit.point
            : eyeOrigin.clone().addScaledVector(ray.direction, 55);
        this.mapRenderer.spawnTracer(muzzleWorld, endPt);
        if (!remHit && worldHit) {
          this.mapRenderer.spawnBulletDecal(worldHit.point, worldHit.normal, worldHit.surfaceType);
          this.audio.playSurfaceImpact(worldHit.surfaceType, worldHit.point, 0.56);
        }
        continue;
      }

      const activeMissionRuntime =
        this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager
          ? this.missionManager
          : this.activeMode === 'OPEN_WORLD' && this.missionLocationManager?.activeMission
            ? this.missionLocationManager
            : null;

      if (activeMissionRuntime) {
        const dvHit = this.vehicleManager?.raycastVehiclesObb(
          eyeOrigin,
          ray.direction,
          maxEntityDist,
          this.vehicleManager.activePlayerVehicleId
        );
        const mHit = activeMissionRuntime.enemyAI.raycastEnemies(
          eyeOrigin,
          ray.direction,
          maxEntityDist
        );
        const vHit = activeMissionRuntime.convoy.raycastVehicles(
          eyeOrigin,
          ray.direction,
          maxEntityDist
        );

        let missionDamageScale = 1.0;
        if (
          dvHit &&
          (!vHit || dvHit.distance < vHit.distance) &&
          (!mHit || dvHit.distance < mHit.distance)
        ) {
          registeredHitThisShot = true;
          this.mapRenderer.spawnTracer(muzzleWorld, dvHit.point);
          this.mapRenderer.spawnBulletDecal(dvHit.point, dvHit.normal, 'metal');
          this.audio.play3D('impact_metal', dvHit.point, 0.72);
          const dRes = this.vehicleManager.applyDamage(dvHit.vehicleId, cfg.damage, {
            material: dvHit.material,
            point: dvHit.point,
            normal: dvHit.normal,
            tireIndex: dvHit.zone.tireIndex,
          });
          if (dRes.destroyedNow) {
            anyFatal = true;
            this.mapRenderer.spawnBlastCraterAndExplosion(
              dRes.worldPos,
              new THREE.Vector3(0, 1, 0),
              1.35
            );
            this.audio.play3D('explosion', dRes.worldPos, 1.4, 9.0, 130.0, 0.04);
          }
          // Solid steel armor, cargo bed walls & heavy tires stop bullets completely;
          // glass/canvas allow reduced attenuated penetration.
          if (dvHit.material !== 'GLASS' && dvHit.material !== 'CANVAS') {
            continue;
          }
          missionDamageScale = dvHit.damageMultiplier;
        }

        if (vHit && (!mHit || vHit.distance < mHit.distance)) {
          registeredHitThisShot = true;
          this.mapRenderer.spawnTracer(muzzleWorld, vHit.point);
          this.mapRenderer.spawnBulletDecal(
            vHit.point,
            vHit.normal ?? ray.direction.clone().negate(),
            'metal'
          );
          this.audio.play3D('impact_metal', vHit.point, 0.72);
          const vRes = activeMissionRuntime.convoy.applyDamage(
            vHit.vehicle,
            Math.round(cfg.damage * missionDamageScale)
          );
          if (vRes.justDestroyed) {
            anyFatal = true;
            if (this.missionLocationManager && activeMissionRuntime === this.missionLocationManager) {
              this.missionLocationManager.vehiclesDestroyedCount += 1;
            }
            this.detonateConvoyVehicleWreck(vRes.worldPos, vHit.vehicle.spec.callsign);
          }
        } else if (mHit) {
          registeredHitThisShot = true;
          bestHitRegion = bestHitRegion === 'HEAD' ? 'HEAD' : mHit.region;
          const dist = mHit.distance;
          const falloff =
            dist <= cfg.effectiveRangeMeters
              ? 1.0
              : Math.max(
                  0.45,
                  1.0 -
                    ((dist - cfg.effectiveRangeMeters) /
                      Math.max(1, cfg.maxRangeMeters - cfg.effectiveRangeMeters)) *
                      0.55
                );
          const mult =
            mHit.region === 'HEAD'
              ? cfg.headshotMultiplier
              : mHit.region === 'LIMB'
                ? cfg.limbMultiplier
                : 1.0;
          const finalDmg = Math.max(
            1,
            Math.round(cfg.damage * falloff * mult * missionDamageScale)
          );
          const res = activeMissionRuntime.enemyAI.applyDamage(
            mHit.unit,
            finalDmg,
            mHit.region,
            this.player.feetPos,
            this.mapDef,
            this.physics
          );
          this.mapRenderer.spawnTracer(muzzleWorld, mHit.point);
          this.audio.play3D('impact_flesh', mHit.point, 0.75);
          if (res.fatal) {
            anyFatal = true;
            const isHs = mHit.region === 'HEAD';
            this.localKills += 1;
            activeMissionRuntime.killsCount += 1;
            if (isHs) {
              this.localHeadshots += 1;
              activeMissionRuntime.headshotsCount += 1;
            }
            this.localScore += isHs ? 125 : 100;
            this.pushKillFeed(
              this.localCallsign,
              this.playerFaction,
              mHit.unit.callsign,
              mHit.unit.faction,
              cfg.name,
              isHs
            );
            this.scoreNotification = {
              text: `+100 ${mHit.unit.callsign} NEUTRALIZED`,
              bonus: isHs ? '+25 HEADSHOT PRECISION' : null,
              timestamp: performance.now(),
            };
          }
        } else {
          const endPt = worldHit
            ? worldHit.point
            : eyeOrigin.clone().addScaledVector(ray.direction, 65);
          this.mapRenderer.spawnTracer(muzzleWorld, endPt);
          if (worldHit) {
            this.mapRenderer.spawnBulletDecal(
              worldHit.point,
              worldHit.normal,
              worldHit.surfaceType
            );
            this.audio.playSurfaceImpact(worldHit.surfaceType, worldHit.point, 0.56);
            if (worldHit.propId) {
              this.damageDestructibleProp(worldHit.propId, cfg.damage);
            }
          }
        }
        continue;
      }

      // Solo Team Warfare: Only intersect opposing faction bots (friendly-fire protected!)
      let closestBotHit: {
        bot: EnemyBot;
        distance: number;
        point: THREE.Vector3;
        region: HitboxRegion;
      } | null = null;

      for (const bot of this.aiSystem.bots) {
        if (bot.state === 'DEAD' || bot.isAllyToPlayer) continue;
        const h = bot.rig.intersectRay(
          eyeOrigin,
          ray.direction,
          closestBotHit ? closestBotHit.distance : maxEntityDist,
          bot.crouched
        );
        if (h && (!closestBotHit || h.distance < closestBotHit.distance)) {
          closestBotHit = { bot, ...h };
        }
      }

      let soloDamageScale = 1.0;
      if (this.vehicleManager) {
        const dvHit = this.vehicleManager.raycastVehiclesObb(
          eyeOrigin,
          ray.direction,
          maxEntityDist,
          this.vehicleManager.activePlayerVehicleId
        );
        if (dvHit && (!closestBotHit || dvHit.distance < closestBotHit.distance)) {
          registeredHitThisShot = true;
          this.mapRenderer.spawnTracer(muzzleWorld, dvHit.point);
          this.mapRenderer.spawnBulletDecal(dvHit.point, dvHit.normal, 'metal');
          this.audio.play3D('impact_metal', dvHit.point, 0.72);
          const vRes = this.vehicleManager.applyDamage(dvHit.vehicleId, cfg.damage, {
            material: dvHit.material,
            point: dvHit.point,
            normal: dvHit.normal,
            tireIndex: dvHit.zone.tireIndex,
          });
          if (vRes.destroyedNow) {
            anyFatal = true;
            this.mapRenderer.spawnBlastCraterAndExplosion(
              vRes.worldPos,
              new THREE.Vector3(0, 1, 0),
              1.35
            );
            this.audio.play3D('explosion', vRes.worldPos, 1.4, 9.0, 130.0, 0.04);
          }
          // Solid armor, cargo bed, and tires physically stop bullets from hitting bots behind cover
          if (dvHit.material !== 'GLASS' && dvHit.material !== 'CANVAS') {
            continue;
          }
          soloDamageScale = dvHit.damageMultiplier;
        }
      }

      let hitSkyDrone = false;
      if (!closestBotHit) {
        for (const sd of this.activeSkyDrones) {
          if (sd.hp <= 0 || !sd.group.visible || sd.faction === this.playerFaction) continue;
          const toD = sd.pos.clone().sub(eyeOrigin);
          const proj = toD.dot(ray.direction);
          if (proj > 0 && proj < maxEntityDist) {
            const closestPt = eyeOrigin.clone().addScaledVector(ray.direction, proj);
            if (closestPt.distanceTo(sd.pos) < 0.78) {
              hitSkyDrone = true;
              registeredHitThisShot = true;
              bestHitRegion = 'TORSO';
              sd.hp -= cfg.damage;
              this.mapRenderer.spawnTracer(muzzleWorld, closestPt);
              this.audio.play3D('impact_metal', closestPt, 0.85);
              if (sd.hp <= 0) {
                anyFatal = true;
                sd.group.visible = false;
                sd.respawnTimer = 22.0;
                this.mapRenderer.spawnBlastCraterAndExplosion(
                  sd.pos,
                  new THREE.Vector3(0, 1, 0),
                  0.95
                );
                this.audio.play3D('explosion', sd.pos, 1.25, 8.0, 120.0, 0.03);
                this.localScore += 125;
                this.scoreNotification = {
                  text: `+125 ENEMY BOMBER DRONE SHOT DOWN`,
                  bonus: 'AIRSPACE CLEARED',
                  timestamp: performance.now(),
                };
              }
              break;
            }
          }
        }
      }

      let hitRangeTarget = false;
      if (!closestBotHit && !hitSkyDrone) {
        for (const rt of this.mapRenderer.rangeTargets) {
          const tCenter = rt.group.position.clone().add(new THREE.Vector3(0, 1.25, 0));
          const toT = tCenter.clone().sub(eyeOrigin);
          const proj = toT.dot(ray.direction);
          if (proj > 0 && proj < maxEntityDist) {
            const closestPt = eyeOrigin.clone().addScaledVector(ray.direction, proj);
            const dx = Math.abs(closestPt.x - tCenter.x);
            const dy = closestPt.y - rt.group.position.y;
            if (dx < 0.31 && dy >= 0.72 && dy <= 1.88) {
              hitRangeTarget = true;
              const isHeadPlate = dy >= 1.56;
              rt.hitTilt = -0.85;
              registeredHitThisShot = true;
              this.rangeTargetsHit += 1;
              bestHitRegion = isHeadPlate ? 'HEAD' : 'TORSO';
              this.localScore += isHeadPlate ? 50 : 25;
              this.scoreNotification = {
                text: isHeadPlate ? '+50 BULLSEYE HEADPLATE' : '+25 RANGE TARGET HIT',
                bonus: `${Math.round(proj)}m DISTANCE`,
                timestamp: performance.now(),
              };
              this.mapRenderer.spawnTracer(muzzleWorld, closestPt);
              this.audio.play3D('impact_metal', closestPt, 0.85);
              break;
            }
          }
        }
      }

      if (closestBotHit) {
        registeredHitThisShot = true;
        bestHitRegion = bestHitRegion === 'HEAD' ? 'HEAD' : closestBotHit.region;

        const dist = closestBotHit.distance;
        const falloff =
          dist <= cfg.effectiveRangeMeters
            ? 1.0
            : Math.max(
                0.45,
                1.0 -
                  ((dist - cfg.effectiveRangeMeters) /
                    Math.max(1, cfg.maxRangeMeters - cfg.effectiveRangeMeters)) *
                    0.55
              );
        const mult =
          closestBotHit.region === 'HEAD'
            ? cfg.headshotMultiplier
            : closestBotHit.region === 'LIMB'
              ? cfg.limbMultiplier
              : 1.0;
        const finalDmg = Math.max(1, Math.round(cfg.damage * falloff * mult * soloDamageScale));

        const res = this.aiSystem.applyDamageToBot(
          closestBotHit.bot,
          finalDmg,
          closestBotHit.region,
          this.player.feetPos,
          this.mapDef,
          this.physics
        );
        this.mapRenderer.spawnTracer(muzzleWorld, closestBotHit.point);
        this.audio.play3D('impact_flesh', closestBotHit.point, 0.75);

        if (res.fatal) {
          anyFatal = true;
          const isHs = closestBotHit.region === 'HEAD';
          this.localKills += 1;
          if (isHs) this.localHeadshots += 1;
          this.localScore += isHs ? 125 : 100;
          this.incrementFactionScore(this.playerFaction, 1);
          this.pushKillFeed(
            this.localCallsign,
            this.playerFaction,
            closestBotHit.bot.callsign,
            closestBotHit.bot.faction,
            cfg.name,
            isHs
          );
          this.scoreNotification = {
            text: `+100 ${closestBotHit.bot.faction} SOLDIER DOWN`,
            bonus: isHs ? '+25 HEADSHOT BONUS' : null,
            timestamp: performance.now(),
          };
        }
      } else if (!hitRangeTarget && !hitSkyDrone) {
        const endPt = worldHit
          ? worldHit.point
          : eyeOrigin.clone().addScaledVector(ray.direction, 65);
        this.mapRenderer.spawnTracer(muzzleWorld, endPt);
        if (worldHit) {
          this.mapRenderer.spawnBulletDecal(worldHit.point, worldHit.normal, worldHit.surfaceType);
          this.audio.playSurfaceImpact(worldHit.surfaceType, worldHit.point, 0.56);
          if (worldHit.propId) {
            this.damageDestructibleProp(worldHit.propId, cfg.damage);
          }
        }
      }
    }

    if (registeredHitThisShot && bestHitRegion) {
      if (this.activeMode === 'PRACTICE_RANGE') this.rangeShotsHit += 1;
      const hs = bestHitRegion === 'HEAD';
      this.lastHitmarker = { timestamp: performance.now(), headshot: hs, fatal: anyFatal };
      this.audio.play2D(hs ? 'headshot' : 'hitmarker', 0.85, 0.02);
    }
  }

  public spawnOrdnanceProjectile(
    weaponId: WeaponId,
    isGrenade: boolean,
    startPos: THREE.Vector3,
    dir: THREE.Vector3,
    attackerFaction: FactionId,
    attackerCallsign: string,
    isPlayerAttacker: boolean,
    forcedTargetPos?: THREE.Vector3,
    homingTargetId?: string,
    homingTargetKind?: LockableTargetKind
  ): void {
    const group = this.mapRenderer.createRocketProjectileGroup(isGrenade);
    group.position.copy(startPos);
    group.lookAt(startPos.clone().add(dir));
    const speed = forcedTargetPos
      ? isGrenade
        ? 72.0
        : 95.0
      : isGrenade
        ? 46.0
        : homingTargetId
          ? 74.0
          : 68.0;
    this.activeRockets.push({
      weaponId,
      isGrenade,
      group,
      pos: startPos.clone(),
      vel: dir.clone().multiplyScalar(speed),
      age: 0,
      smokeTimer: 0,
      attackerFaction,
      attackerCallsign,
      isPlayerAttacker,
      forcedTargetPos,
      remainingDist: forcedTargetPos ? startPos.distanceTo(forcedTargetPos) : undefined,
      homingTargetId,
      homingTargetKind,
    });
  }

  private updateTargetLock(
    dt: number,
    activePlay: boolean,
    cfg: (typeof WEAPON_REGISTRY)[WeaponId]
  ): void {
    const canSeek =
      activePlay &&
      this.health > 0 &&
      !this.artillery.equipped &&
      !this.isDroneFpActive &&
      !this.vehicleManager?.getPlayerVehicle() &&
      cfg.projectileType === 'HOMING_MISSILE' &&
      !this.weapons.activeState.isReloading &&
      this.weapons.activeState.ammoInMag > 0 &&
      this.camera !== null;

    if (!canSeek || !this.camera) {
      this.targetLock.reset();
      return;
    }

    const targets: LockableTarget[] = [];
    const ownVehId = this.vehicleManager?.activePlayerVehicleId ?? null;

    if (this.vehicleManager) {
      for (const v of this.vehicleManager.vehicles) {
        if (v.destroyed || v.id === ownVehId) continue;
        const speed = v.physics.forwardSpeedMps;
        const vel = new THREE.Vector3(
          -Math.sin(v.physics.yaw) * speed,
          0,
          -Math.cos(v.physics.yaw) * speed
        );
        const isHeli = v.typeId === 'helicopter';
        targets.push({
          id: v.id,
          kind: isHeli ? 'HELICOPTER' : 'VEHICLE',
          name: v.displayName,
          position: v.physics.pos.clone().add(new THREE.Vector3(0, isHeli ? 1.45 : 1.25, 0)),
          velocity: vel,
        });
      }
    }

    for (const sd of this.activeSkyDrones) {
      if (sd.hp <= 0 || !sd.group.visible || sd.faction === this.playerFaction) continue;
      targets.push({
        id: sd.id,
        kind: 'SKY_DRONE',
        name: sd.callsign,
        position: sd.pos.clone(),
        velocity: sd.vel.clone(),
      });
    }

    const eyeOrigin = this.camera.position.clone();
    const aimDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    this.targetLock.update({
      dt,
      active: true,
      eyeOrigin,
      aimDir,
      camera: this.camera,
      targets,
      maxRangeMeters: cfg.lockOnRangeMeters ?? 480,
      lockDurationSec: cfg.lockOnDurationSec ?? 1.35,
      coneDeg: cfg.lockOnConeDeg ?? 11.0,
      hasLineOfSight: (origin, dir, dist) => {
        const hit = this.physics.castWorldRay(origin, dir, Math.max(0.5, dist - 2.5));
        return hit === null;
      },
      onSeekerBeep: (locked) => {
        this.audio.playSeekerBeep(locked);
      },
    });
  }

  private resolveHomingTargetKinematics(
    targetId: string,
    kind: LockableTargetKind | undefined
  ): { readonly pos: THREE.Vector3; readonly vel: THREE.Vector3; readonly fuseMeters: number } | null {
    if (kind === 'SKY_DRONE') {
      const sd = this.activeSkyDrones.find((d) => d.id === targetId && d.hp > 0 && d.group.visible);
      if (!sd) return null;
      return { pos: sd.pos.clone(), vel: sd.vel.clone(), fuseMeters: 3.6 };
    }
    if (this.vehicleManager) {
      const v = this.vehicleManager.vehicles.find((item) => item.id === targetId && !item.destroyed);
      if (!v) return null;
      const speed = v.physics.forwardSpeedMps;
      const isHeli = v.typeId === 'helicopter';
      return {
        pos: v.physics.pos.clone().add(new THREE.Vector3(0, isHeli ? 1.45 : 1.25, 0)),
        vel: new THREE.Vector3(-Math.sin(v.physics.yaw) * speed, 0, -Math.cos(v.physics.yaw) * speed),
        fuseMeters: isHeli ? 4.8 : 3.6,
      };
    }
    return null;
  }

  private enterDroneFpMode(bombCount = 2): void {
    if (this.isDroneFpActive || this.health <= 0 || !this.mapRenderer) return;
    this.isDroneFpActive = true;
    this.droneFpBombsRemaining = bombCount;
    this.droneFpBatterySec = 24.0;
    this.droneFpBuzzTimer = 0;

    const baseGround = this.sampleActiveTerrainHeight(this.player.feetPos.x, this.player.feetPos.z);
    this.droneFpPos.set(
      this.player.feetPos.x,
      baseGround + 22.5,
      this.player.feetPos.z
    );
    this.fpCamera.pitch = -0.95;

    if (!this.playerDroneVisual) {
      this.playerDroneVisual = this.mapRenderer.createCombatDroneVisual();
    }
    this.playerDroneVisual.group.visible = true;
    this.playerDroneVisual.group.position.copy(this.droneFpPos).add(new THREE.Vector3(0, 0.38, 0));
    if (this.playerDroneVisual.attachedBomb) {
      this.playerDroneVisual.attachedBomb.visible = this.droneFpBombsRemaining > 0;
    }

    this.audio.play2D('drone_buzz', 0.55, 0.02);
    this.emitSnapshot();
  }

  private exitDroneFpMode(): void {
    if (!this.isDroneFpActive) return;
    this.isDroneFpActive = false;
    this.droneFpBombsRemaining = 0;
    if (this.playerDroneVisual) {
      this.playerDroneVisual.group.visible = false;
    }
    this.fpCamera.pitch = THREE.MathUtils.clamp(this.fpCamera.pitch, -0.45, 0.45);
    this.emitSnapshot();
  }

  private stepPlayerDroneFpMode(dt: number): void {
    if (!this.camera) return;
    this.droneFpBatterySec -= dt;
    if (this.droneFpBatterySec <= 0) {
      this.exitDroneFpMode();
      return;
    }

    const speed = this.player.input.sprint ? 26.5 : 19.5;
    const fwdX = -Math.sin(this.fpCamera.yaw);
    const fwdZ = -Math.cos(this.fpCamera.yaw);
    const rightX = Math.cos(this.fpCamera.yaw);
    const rightZ = -Math.sin(this.fpCamera.yaw);

    const rawForward =
      (this.player.input.forward ? 1 : 0) -
      (this.player.input.backward ? 1 : 0) -
      this.player.input.analogMoveZ;
    const rawRight =
      (this.player.input.right ? 1 : 0) -
      (this.player.input.left ? 1 : 0) +
      this.player.input.analogMoveX;
    const mx = fwdX * rawForward + rightX * rawRight;
    const mz = fwdZ * rawForward + rightZ * rawRight;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 0.001) {
      this.droneFpPos.x += (mx / mLen) * speed * dt;
      this.droneFpPos.z += (mz / mLen) * speed * dt;
    }

    if (this.player.input.jumpQueued) {
      this.droneFpPos.y += 4.5;
      this.player.input.jumpQueued = false;
    }
    if (this.player.input.crouch) {
      this.droneFpPos.y -= 9.0 * dt;
    }

    const boundX = (this.mapDef.boundsHalfX ?? this.mapDef.boundsHalfExtent) - 10;
    const boundZ = (this.mapDef.boundsHalfZ ?? this.mapDef.boundsHalfExtent) - 10;
    this.droneFpPos.x = THREE.MathUtils.clamp(this.droneFpPos.x, -boundX, boundX);
    this.droneFpPos.z = THREE.MathUtils.clamp(this.droneFpPos.z, -boundZ, boundZ);
    const minAlt = this.sampleActiveTerrainHeight(this.droneFpPos.x, this.droneFpPos.z) + 12.5;
    const maxAlt = this.sampleActiveTerrainHeight(this.droneFpPos.x, this.droneFpPos.z) + 38.0;
    this.droneFpPos.y = THREE.MathUtils.clamp(this.droneFpPos.y, minAlt, maxAlt);

    this.camera.position.copy(this.droneFpPos);
    const euler = new THREE.Euler(this.fpCamera.pitch, this.fpCamera.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
    if (Math.abs(this.camera.fov - 74) > 0.5) {
      this.camera.fov = 74;
      this.camera.updateProjectionMatrix();
    }

    if (this.playerDroneVisual) {
      this.playerDroneVisual.group.position.set(
        this.droneFpPos.x,
        this.droneFpPos.y + 0.42,
        this.droneFpPos.z
      );
      this.playerDroneVisual.group.rotation.y = this.fpCamera.yaw;
      for (const rot of this.playerDroneVisual.rotors) {
        rot.rotation.y += 45.0 * dt;
      }
      if (this.playerDroneVisual.attachedBomb) {
        this.playerDroneVisual.attachedBomb.visible = this.droneFpBombsRemaining > 0;
      }
    }

    this.droneFpBuzzTimer -= dt;
    if (this.droneFpBuzzTimer <= 0) {
      this.droneFpBuzzTimer = 1.95;
      this.audio.play2D('drone_buzz', 0.34, 0.03);
    }

    if (this.player.input.fireJustPressed) {
      this.player.input.fireJustPressed = false;
      if (this.droneFpBombsRemaining > 0) {
        this.droneFpBombsRemaining -= 1;
        const dropOrigin = this.droneFpPos.clone().add(new THREE.Vector3(0, -0.45, 0));
        const forwardCarry = new THREE.Vector3(fwdX * 3.5, -5.0, fwdZ * 3.5);
        this.dropAerialBomb(
          dropOrigin,
          forwardCarry,
          this.playerFaction,
          this.localCallsign,
          true
        );
        this.audio.play2D('bomb_whistle', 0.72, 0.02);
        this.emitSnapshot();
      } else {
        this.audio.play2D('dry_fire', 0.65, 0.02);
      }
    }
  }

  private spawnAutonomousCombatDrones(campaignEnemyOnly: boolean): void {
    for (const sd of this.activeSkyDrones) {
      this.mapRenderer.removeSceneGroup(sd.group);
    }
    this.activeSkyDrones.length = 0;

    const enemyFaction: FactionId = this.playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';
    const factionsToSpawn: readonly FactionId[] = campaignEnemyOnly
      ? [enemyFaction]
      : ['EAO', 'TATMADAW'];

    for (const fac of factionsToSpawn) {
      const basePos = this.mapDef.flagBases[fac];
      for (let i = 0; i < 2; i++) {
        const vis = this.mapRenderer.createCombatDroneVisual();
        const startX = basePos[0] + (i === 0 ? -8 : 8);
        const startZ = basePos[2] + (i === 0 ? -12 : 12);
        const startY = this.sampleActiveTerrainHeight(startX, startZ) + 21.5 + i * 2.5;
        const pos = new THREE.Vector3(startX, startY, startZ);
        vis.group.position.copy(pos);
        vis.group.visible = !campaignEnemyOnly;
        this.activeSkyDrones.push({
          id: `${fac.toLowerCase()}_uav_${i + 1}`,
          faction: fac,
          callsign: fac === 'TATMADAW' ? `MM-UAV-0${i + 1}` : `EAO-UAV-0${i + 1}`,
          group: vis.group,
          rotors: vis.rotors,
          attachedBomb: vis.attachedBomb,
          pos,
          vel: new THREE.Vector3(fac === 'TATMADAW' ? -5 : 5, 0, 0),
          hp: 55,
          hasBomb: true,
          rearmTimer: 0,
          bombCooldown: 8.5 + i * 4.5,
          buzzTimer: 0.8 + i * 1.1,
          respawnTimer: 0,
        });
      }
    }
  }

  private dropAerialBomb(
    startPos: THREE.Vector3,
    initialVel: THREE.Vector3,
    attackerFaction: FactionId,
    attackerCallsign: string,
    isPlayerAttacker: boolean
  ): void {
    const group = this.mapRenderer.createDroneBombVisual();
    group.position.copy(startPos);
    this.activeFallingBombs.push({
      group,
      pos: startPos.clone(),
      vel: initialVel.clone(),
      age: 0,
      attackerFaction,
      attackerCallsign,
      isPlayerAttacker,
    });
  }

  private stepAutonomousSkyDrones(dt: number): void {
    const isCampaign = this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager !== null;
    const campaignCombatActive =
      isCampaign && this.missionManager!.enemyAI.getOverallAlertState() === 'COMBAT';

    for (const sd of this.activeSkyDrones) {
      if (isCampaign && !campaignCombatActive) {
        sd.group.visible = false;
        continue;
      }
      if (sd.hp <= 0) {
        if (this.activeMode === 'TDM') {
          sd.respawnTimer -= dt;
          if (sd.respawnTimer <= 0) {
            const bp = this.mapDef.flagBases[sd.faction];
            sd.pos.set(bp[0], this.sampleActiveTerrainHeight(bp[0], bp[2]) + 22.0, bp[2]);
            sd.hp = 55;
            sd.hasBomb = true;
            sd.bombCooldown = 6.0;
            if (sd.attachedBomb) sd.attachedBomb.visible = true;
            sd.group.visible = true;
          } else {
            sd.group.visible = false;
            continue;
          }
        } else {
          sd.group.visible = false;
          continue;
        }
      }
      sd.group.visible = true;

      for (const rot of sd.rotors) {
        rot.rotation.y += 42.0 * dt;
      }

      if (!sd.hasBomb) {
        sd.rearmTimer -= dt;
        if (sd.rearmTimer <= 0) {
          sd.hasBomb = true;
          if (sd.attachedBomb) sd.attachedBomb.visible = true;
        }
      }
      sd.bombCooldown = Math.max(0, sd.bombCooldown - dt);

      // Acquire nearest opposing faction target (works symmetrically for BOTH EAO and Myanmar Army UAVs!)
      let targetPos: THREE.Vector3 | null = null;
      let bestDist = Infinity;

      if (sd.faction !== this.playerFaction && this.health > 0) {
        const d = Math.hypot(
          this.player.feetPos.x - sd.pos.x,
          this.player.feetPos.z - sd.pos.z
        );
        bestDist = d;
        targetPos = this.player.feetPos;
      }

      if (isCampaign && this.missionManager) {
        for (const ally of this.missionManager.squad.members) {
          if (!ally.alive || ally.faction === sd.faction) continue;
          const d = Math.hypot(ally.pos.x - sd.pos.x, ally.pos.z - sd.pos.z);
          if (d < bestDist) {
            bestDist = d;
            targetPos = ally.pos;
          }
        }
      } else {
        for (const bot of this.aiSystem.bots) {
          if (bot.state === 'DEAD' || bot.faction === sd.faction) continue;
          const d = Math.hypot(bot.pos.x - sd.pos.x, bot.pos.z - sd.pos.z);
          if (d < bestDist) {
            bestDist = d;
            targetPos = bot.pos;
          }
        }
      }

      const goalX = targetPos ? targetPos.x : Math.sin(this.elapsedSec * 0.35) * 45;
      const goalZ = targetPos ? targetPos.z : Math.cos(this.elapsedSec * 0.35) * 45;
      const dx = goalX - sd.pos.x;
      const dz = goalZ - sd.pos.z;
      const horizDist = Math.hypot(dx, dz);

      if (horizDist > 1.2) {
        const desiredVx = (dx / horizDist) * 12.2;
        const desiredVz = (dz / horizDist) * 12.2;
        sd.vel.x = THREE.MathUtils.damp(sd.vel.x, desiredVx, 3.2, dt);
        sd.vel.z = THREE.MathUtils.damp(sd.vel.z, desiredVz, 3.2, dt);
      }

      sd.pos.x += sd.vel.x * dt;
      sd.pos.z += sd.vel.z * dt;
      const desiredAlt = this.sampleActiveTerrainHeight(sd.pos.x, sd.pos.z) + 20.5;
      sd.pos.y = THREE.MathUtils.damp(sd.pos.y, desiredAlt, 3.5, dt);

      sd.group.position.copy(sd.pos);
      if (sd.vel.lengthSq() > 0.25) {
        sd.group.rotation.y = Math.atan2(-sd.vel.x, -sd.vel.z);
        sd.group.rotation.x = -0.12;
      }

      sd.buzzTimer -= dt;
      if (sd.buzzTimer <= 0) {
        sd.buzzTimer = 2.4;
        this.audio.play3D('drone_buzz', sd.pos, 0.52, 6.0, 68.0, 0.04);
      }

      // Drop 60mm HE Mortar Bomb when hovering over opposing target!
      if (targetPos && horizDist < 5.4 && sd.hasBomb && sd.bombCooldown <= 0) {
        sd.hasBomb = false;
        sd.rearmTimer = 11.5;
        sd.bombCooldown = 12.0;
        if (sd.attachedBomb) sd.attachedBomb.visible = false;

        const dropStart = sd.pos.clone().add(new THREE.Vector3(0, -0.32, 0));
        this.dropAerialBomb(
          dropStart,
          new THREE.Vector3(sd.vel.x * 0.35, -3.5, sd.vel.z * 0.35),
          sd.faction,
          sd.callsign,
          false
        );
        this.audio.play3D('bomb_whistle', dropStart, 0.95, 8.0, 95.0, 0.02);
      }
    }
  }

  private stepActiveFallingBombs(dt: number): void {
    for (let i = this.activeFallingBombs.length - 1; i >= 0; i--) {
      const b = this.activeFallingBombs[i];
      b.age += dt;
      if (b.age > 6.0) {
        this.mapRenderer.removeSceneGroup(b.group);
        this.activeFallingBombs.splice(i, 1);
        continue;
      }

      b.vel.y -= 19.6 * dt;
      const stepVec = b.vel.clone().multiplyScalar(dt);
      const stepDist = stepVec.length();
      const stepDir = stepVec.clone().divideScalar(Math.max(stepDist, 1e-5));

      const worldHit = this.physics.castWorldRay(b.pos, stepDir, stepDist + 0.25);
      const groundY = this.sampleActiveTerrainHeight(b.pos.x, b.pos.z);

      if (worldHit || b.pos.y + stepVec.y <= groundY + 0.08) {
        const impactPoint = worldHit
          ? worldHit.point
          : new THREE.Vector3(b.pos.x, groundY + 0.05, b.pos.z);
        const impactNormal = worldHit ? worldHit.normal : new THREE.Vector3(0, 1, 0);
        this.detonateExplosiveOrdnance(
          'drone_bomber',
          impactPoint,
          impactNormal,
          worldHit?.propId ?? null,
          b.attackerFaction,
          b.attackerCallsign,
          b.isPlayerAttacker
        );
        this.mapRenderer.removeSceneGroup(b.group);
        this.activeFallingBombs.splice(i, 1);
        continue;
      }

      b.pos.add(stepVec);
      b.group.position.copy(b.pos);
    }
  }

  private stepActiveRockets(dt: number): void {
    for (let i = this.activeRockets.length - 1; i >= 0; i--) {
      const r = this.activeRockets[i];
      r.age += dt;
      const maxAge = r.homingTargetId ? 8.0 : 4.5;
      if (r.age > maxAge) {
        this.mapRenderer.removeRocketProjectileGroup(r.group);
        this.activeRockets.splice(i, 1);
        continue;
      }

      // Authoritative remote MP rocket/grenade flies straight to server blast coordinates & ALWAYS detonates visibly
      if (r.forcedTargetPos && r.remainingDist !== undefined) {
        const stepVec = r.vel.clone().multiplyScalar(dt);
        const stepDist = stepVec.length();
        const stepDir = stepVec.clone().divideScalar(Math.max(stepDist, 1e-5));
        r.remainingDist -= stepDist;

        if (r.remainingDist <= 0.45) {
          this.detonateExplosiveOrdnance(
            r.weaponId,
            r.forcedTargetPos,
            new THREE.Vector3(0, 1, 0),
            null,
            r.attackerFaction,
            r.attackerCallsign,
            false
          );
          this.mapRenderer.removeRocketProjectileGroup(r.group);
          this.activeRockets.splice(i, 1);
          continue;
        }

        r.pos.add(stepVec);
        r.group.position.copy(r.pos);
        r.group.lookAt(r.forcedTargetPos);
        r.smokeTimer += dt;
        const puffInterval = r.isGrenade ? 0.045 : 0.018;
        if (r.smokeTimer >= puffInterval) {
          r.smokeTimer = 0;
          this.mapRenderer.spawnRocketSmokePuff(r.pos.clone(), r.isGrenade ? 0.24 : 0.45);
        }
        void stepDir;
        continue;
      }

      let proximityImpactPoint: THREE.Vector3 | null = null;
      if (r.isGrenade) {
        r.vel.y -= 13.5 * dt;
      } else if (r.homingTargetId) {
        const targetKin = this.resolveHomingTargetKinematics(r.homingTargetId, r.homingTargetKind);
        if (targetKin) {
          if (r.age >= 0.16) {
            stepHomingMissileVelocity(r.pos, r.vel, targetKin.pos, targetKin.vel, dt, 145.0, 4.2);
          } else {
            r.vel.multiplyScalar(1 + dt * 1.4);
          }
          // Authentic Stinger IR proximity fuse detonates when crossing within 4.8m of flying helicopter
          const nextPos = r.pos.clone().addScaledVector(r.vel, dt);
          if (
            r.pos.distanceTo(targetKin.pos) <= targetKin.fuseMeters ||
            nextPos.distanceTo(targetKin.pos) <= targetKin.fuseMeters
          ) {
            proximityImpactPoint = targetKin.pos.clone();
          }
        } else {
          // Target destroyed mid-flight -> gracefully continue ballistic flight
          r.homingTargetId = undefined;
          r.vel.y -= 3.2 * dt;
        }
      } else {
        const speed = r.vel.length();
        if (speed < 112) {
          r.vel.multiplyScalar(1 + dt * 1.15);
        }
        r.vel.y -= 3.2 * dt;
      }

      const stepVec = r.vel.clone().multiplyScalar(dt);
      const stepDist = stepVec.length();
      const stepDir = stepVec.clone().divideScalar(Math.max(stepDist, 1e-5));

      const worldHit = proximityImpactPoint
        ? null
        : this.physics.castWorldRay(r.pos, stepDir, stepDist + 0.25);
      let impactPoint: THREE.Vector3 | null =
        proximityImpactPoint ?? (worldHit ? worldHit.point : null);
      let impactNormal: THREE.Vector3 = worldHit ? worldHit.normal : new THREE.Vector3(0, 1, 0);

      if (this.isPrivateColyseusMp && !impactPoint) {
        const remHit = this.colyseusMp.raycastRemotePlayers(r.pos, stepDir, stepDist + 0.4);
        if (remHit) {
          impactPoint = remHit.point;
          impactNormal = stepDir.clone().negate();
        }
      } else if (!this.isMultiplayer && !impactPoint) {
        if (this.vehicleManager) {
          const dvRocketHit = this.vehicleManager.raycastVehiclesObb(
            r.pos,
            stepDir,
            stepDist + 0.5,
            r.isPlayerAttacker ? this.vehicleManager.activePlayerVehicleId : null
          );
          if (dvRocketHit) {
            impactPoint = dvRocketHit.point;
            impactNormal = dvRocketHit.normal;
          }
        }
        if (!impactPoint && this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager) {
          const vHit = this.missionManager.convoy.raycastVehicles(
            r.pos,
            stepDir,
            stepDist + 0.55
          );
          if (vHit) {
            impactPoint = vHit.point;
            impactNormal = stepDir.clone().negate();
          }
          if (!impactPoint) {
            for (const u of this.missionManager.enemyAI.units) {
              if (u.fsm.state === 'DEFEATED' || u.faction === r.attackerFaction) continue;
              const uHit = u.rig.intersectRay(r.pos, stepDir, stepDist + 0.35, u.crouched);
              if (uHit) {
                impactPoint = uHit.point;
                impactNormal = stepDir.clone().negate();
                break;
              }
            }
          }
        } else {
          for (const bot of this.aiSystem.bots) {
            if (bot.state === 'DEAD' || bot.faction === r.attackerFaction) continue;
            const bHit = bot.rig.intersectRay(r.pos, stepDir, stepDist + 0.35, bot.crouched);
            if (bHit) {
              impactPoint = bHit.point;
              impactNormal = stepDir.clone().negate();
              break;
            }
          }
        }

        // Check direct hit against local player if fired by an enemy AI Heavy RPG soldier!
        if (
          !impactPoint &&
          !r.isPlayerAttacker &&
          r.attackerFaction !== this.playerFaction &&
          this.health > 0
        ) {
          const pCenter = this.player.feetPos.clone().add(new THREE.Vector3(0, 1.0, 0));
          if (r.pos.distanceTo(pCenter) < 0.85) {
            impactPoint = pCenter;
            impactNormal = stepDir.clone().negate();
          }
        }
      }

      if (impactPoint) {
        this.detonateExplosiveOrdnance(
          r.weaponId,
          impactPoint,
          impactNormal,
          worldHit?.propId ?? null,
          r.attackerFaction,
          r.attackerCallsign,
          r.isPlayerAttacker
        );
        this.mapRenderer.removeRocketProjectileGroup(r.group);
        this.activeRockets.splice(i, 1);
        continue;
      }

      r.pos.add(stepVec);
      r.group.position.copy(r.pos);
      r.group.lookAt(r.pos.clone().add(stepDir));

      r.smokeTimer += dt;
      const puffInterval = r.isGrenade ? 0.055 : 0.022;
      if (r.smokeTimer >= puffInterval) {
        r.smokeTimer = 0;
        this.mapRenderer.spawnRocketSmokePuff(r.pos.clone(), r.isGrenade ? 0.22 : 0.42);
      }
    }

    // Drive single pre-allocated rocket point light without changing scene NUM_POINT_LIGHTS
    const glowingRocket = this.activeRockets.find((r) => !r.isGrenade);
    this.mapRenderer?.setActiveRocketLight(glowingRocket ? glowingRocket.pos : null);
  }

  private detonateExplosiveOrdnance(
    weaponId: WeaponId,
    impactPoint: THREE.Vector3,
    impactNormal: THREE.Vector3,
    directPropId: string | null,
    attackerFaction: FactionId = this.playerFaction,
    attackerCallsign: string = this.localCallsign,
    isPlayerAttacker = true,
    overrideSpec?: {
      readonly radius: number;
      readonly maxDmg: number;
      readonly weaponLabel: string;
      readonly visualScale: number;
    }
  ): void {
    const ordCfg = WEAPON_REGISTRY[weaponId];
    const radius = overrideSpec?.radius ?? ordCfg.splashRadiusMeters ?? 8.5;
    const maxDmg = overrideSpec?.maxDmg ?? ordCfg.damage;
    const weaponLabel = overrideSpec?.weaponLabel ?? ordCfg.name;
    const visualScale = overrideSpec?.visualScale ?? 1.15;

    this.mapRenderer.spawnBlastCraterAndExplosion(impactPoint, impactNormal, visualScale);
    this.audio.play3D('explosion', impactPoint, 1.45, 9.5, 165.0, 0.03);
    const distToPlayer = this.player.feetPos.distanceTo(impactPoint);
    const shakeRadius = Math.max(28, radius * 2.4);
    if (distToPlayer < shakeRadius) {
      const shakeScale = 1 - distToPlayer / shakeRadius;
      this.combatStress = Math.min(1, this.combatStress + 0.8 * shakeScale);
      this.fpCamera.triggerLandingImpulse(12.5 * shakeScale * (visualScale / 1.15));
    }

    // Universal Explosion: Blow up destructible props in solo/campaign (keep static colliders synced in authoritative MP)
    if (!this.isPrivateColyseusMp) {
      if (directPropId) {
        this.damageDestructibleProp(
          directPropId,
          maxDmg * 1.35,
          attackerFaction,
          attackerCallsign,
          isPlayerAttacker
        );
      }
      for (const p of this.mapDef.props) {
        if (!p.destructible) continue;
        const pPos = new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]);
        if (pPos.distanceTo(impactPoint) <= radius * 0.95) {
          this.damageDestructibleProp(
            p.id,
            maxDmg * 1.25,
            attackerFaction,
            attackerCallsign,
            isPlayerAttacker
          );
        }
      }
    }

    if (!this.isMultiplayer) {
      let hitAnyEnemy = false;
      let anyFatal = false;

      if (this.vehicleManager) {
        for (const v of [...this.vehicleManager.vehicles]) {
          if (v.destroyed) continue;
          const dv = v.physics.pos.distanceTo(impactPoint);
          const hitRadius = radius + 2.6;
          if (dv <= hitRadius) {
            if (isPlayerAttacker && v.id !== this.vehicleManager.activePlayerVehicleId) {
              hitAnyEnemy = true;
            }
            const vDmg = Math.max(60, Math.round(maxDmg * 1.35 * (1 - (dv / hitRadius) * 0.65)));
            const vRes = this.vehicleManager.applyDamage(v.id, vDmg, {
              material: 'SOLID_ARMOR',
              point: impactPoint,
              normal: impactNormal,
            });
            if (vRes.destroyedNow) {
              anyFatal = true;
              this.mapRenderer.spawnBlastCraterAndExplosion(
                vRes.worldPos,
                new THREE.Vector3(0, 1, 0),
                1.35
              );
              this.audio.play3D('explosion', vRes.worldPos, 1.4, 9.0, 130.0, 0.04);
              if (isPlayerAttacker && v.typeId === 'helicopter') {
                this.localScore += 350;
                this.scoreNotification = {
                  text: '+350 HELICOPTER SHOT DOWN',
                  bonus: 'AIR THREAT ELIMINATED',
                  timestamp: performance.now(),
                };
              }
            }
          }
        }
      }

      // Blast damage against enemy UAV Sky Drones (e.g., Stinger SAM airburst)
      for (const sd of this.activeSkyDrones) {
        if (sd.hp <= 0 || !sd.group.visible || sd.faction === attackerFaction) continue;
        const dDrone = sd.pos.distanceTo(impactPoint);
        if (dDrone <= radius + 2.0) {
          if (isPlayerAttacker) hitAnyEnemy = true;
          sd.hp = 0;
          sd.group.visible = false;
          sd.respawnTimer = 22.0;
          anyFatal = true;
          this.mapRenderer.spawnBlastCraterAndExplosion(sd.pos, new THREE.Vector3(0, 1, 0), 0.95);
          this.audio.play3D('explosion', sd.pos, 1.25, 8.0, 120.0, 0.03);
          if (isPlayerAttacker) {
            this.localScore += 125;
            this.scoreNotification = {
              text: '+125 ENEMY BOMBER DRONE SHOT DOWN',
              bonus: 'AIRSPACE CLEARED',
              timestamp: performance.now(),
            };
          }
        }
      }

      const activeBlastRuntime =
        this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager
          ? this.missionManager
          : this.activeMode === 'OPEN_WORLD' && this.missionLocationManager?.activeMission
            ? this.missionLocationManager
            : null;

      if (activeBlastRuntime) {
        activeBlastRuntime.notifyExplosion(impactPoint, radius, attackerFaction);
        for (const v of [...activeBlastRuntime.convoy.vehicles]) {
          if (v.destroyed) continue;
          const dv = v.pos.distanceTo(impactPoint);
          const hitRadius = radius + 2.4;
          if (dv <= hitRadius) {
            if (isPlayerAttacker) hitAnyEnemy = true;
            const vDmg = Math.max(55, Math.round(maxDmg * 1.35 * (1 - (dv / hitRadius) * 0.68)));
            const vRes = activeBlastRuntime.convoy.applyDamage(v, vDmg);
            if (vRes.justDestroyed) {
              anyFatal = true;
              if (this.missionLocationManager && activeBlastRuntime === this.missionLocationManager) {
                this.missionLocationManager.vehiclesDestroyedCount += 1;
              }
              this.detonateConvoyVehicleWreck(vRes.worldPos, v.spec.callsign);
            }
          }
        }
        for (const u of activeBlastRuntime.enemyAI.units) {
          if (u.fsm.state === 'DEFEATED' || u.faction === attackerFaction) continue;
          const d = u.pos.distanceTo(impactPoint);
          if (d <= radius) {
            if (isPlayerAttacker) hitAnyEnemy = true;
            const dmg = Math.max(28, Math.round(maxDmg * (1 - (d / radius) * 0.78)));
            const res = activeBlastRuntime.enemyAI.applyDamage(
              u,
              dmg,
              'TORSO',
              impactPoint,
              this.mapDef,
              this.physics,
              impactPoint
            );
            if (res.fatal) {
              this.pushKillFeed(
                attackerCallsign,
                attackerFaction,
                u.callsign,
                u.faction,
                weaponLabel,
                false
              );
              if (isPlayerAttacker) {
                anyFatal = true;
                this.localKills += 1;
                activeBlastRuntime.killsCount += 1;
                this.localScore += 125;
              }
            }
          }
        }
      }

      for (const bot of this.aiSystem.bots) {
        if (bot.state === 'DEAD' || bot.faction === attackerFaction) continue;
        const d = bot.pos.distanceTo(impactPoint);
        if (d <= radius) {
          if (isPlayerAttacker) hitAnyEnemy = true;
          const dmg = Math.max(28, Math.round(maxDmg * (1 - (d / radius) * 0.78)));
          const res = this.aiSystem.applyDamageToBot(
            bot,
            dmg,
            'TORSO',
            impactPoint,
            this.mapDef,
            this.physics,
            impactPoint // Launches killed human soldiers violently through the air!
          );
          if (res.fatal) {
            this.incrementFactionScore(attackerFaction, 1);
            this.pushKillFeed(
              attackerCallsign,
              attackerFaction,
              bot.callsign,
              bot.faction,
              weaponLabel,
              false
            );
            if (isPlayerAttacker) {
              anyFatal = true;
              this.localKills += 1;
              this.localScore += 125;
              this.scoreNotification = {
                text: `+125 ${weaponLabel} BLAST`,
                bonus: `${bot.faction} SOLDIER ELIMINATED`,
                timestamp: performance.now(),
              };
            }
          }
        }
      }

      if (isPlayerAttacker) {
        for (const rt of this.mapRenderer.rangeTargets) {
          if (rt.group.position.distanceTo(impactPoint) <= radius) {
            rt.hitTilt = -1.05;
            hitAnyEnemy = true;
            this.rangeTargetsHit += 1;
          }
        }

        if (hitAnyEnemy) {
          if (this.activeMode === 'PRACTICE_RANGE') this.rangeShotsHit += 1;
          this.lastHitmarker = { timestamp: performance.now(), headshot: false, fatal: anyFatal };
          this.audio.play2D('hitmarker', 0.9, 0.02);
        }
      }

      // Apply blast damage to local player from enemy AI Heavy RPGs, enemy Drones, OR close self-blast!
      if (this.health > 0) {
        if (!isPlayerAttacker && attackerFaction !== this.playerFaction && distToPlayer <= radius) {
          const enemyBlastDmg = Math.max(
            18,
            Math.round(maxDmg * 0.62 * (1 - (distToPlayer / radius) * 0.75))
          );
          this.applyLocalDamage(enemyBlastDmg, impactPoint, attackerCallsign, attackerFaction);
        } else if (isPlayerAttacker && distToPlayer < radius * 0.62 && !this.isDroneFpActive) {
          const selfDmg = Math.round(88 * (1 - distToPlayer / (radius * 0.62)));
          if (selfDmg > 5) {
            const rivalFaction: FactionId = this.playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';
            this.applyLocalDamage(selfDmg, impactPoint, 'BLAST SHOCKWAVE', rivalFaction);
          }
        }
      }
    }
  }

  private detonateConvoyVehicleWreck(worldPos: THREE.Vector3, callsign: string): void {
    this.audio.play3D('explosion', worldPos, 1.45, 9.0, 135.0, 0.04);
    this.combatStress = Math.min(1, this.combatStress + 0.68);
    this.mapRenderer.spawnBlastCraterAndExplosion(worldPos, new THREE.Vector3(0, 1, 0), 1.35);
    this.localScore += 180;
    this.scoreNotification = {
      text: `+180 ${callsign} DESTROYED`,
      bonus: 'CONVOY AMBUSH HIT',
      timestamp: performance.now(),
    };
  }

  private damageDestructibleProp(
    propId: string,
    damage: number,
    attackerFaction: FactionId = this.playerFaction,
    attackerCallsign: string = this.localCallsign,
    isPlayerAttacker = true
  ): void {
    const curHp = this.propHp.get(propId);
    if (curHp === undefined || curHp <= 0) return;
    const nextHp = curHp - damage;
    this.propHp.set(propId, nextHp);
    if (nextHp > 0) return;

    this.propHp.set(propId, 0);
    const def = this.mapDef.props.find((p) => p.id === propId);
    if (!def || !def.destructible) return;

    const worldPos = new THREE.Vector3(def.pos[0], def.pos[1], def.pos[2]);
    const isVehicle =
      def.modelPath.includes('apc_vehicle') || def.modelPath.includes('military_truck');

    // Keep solid charred hull collider for exploded APCs/Trucks; remove collider for shattered crates/barrels/tents
    if (!isVehicle) {
      this.physics.removePropCollider(propId);
    }
    this.mapRenderer.destroyPropVisual(
      propId,
      worldPos,
      def.destructible.explosive,
      def.modelPath
    );
    if (this.activeMode === 'CAMPAIGN_MISSION') {
      this.missionManager?.notifyPropDestroyed(propId, def.modelPath, worldPos);
    }

    if (def.destructible.explosive) {
      this.audio.play3D('explosion', worldPos, 1.45, 9.0, 135.0, 0.04);
      this.combatStress = Math.min(1, this.combatStress + 0.68);
      const radius = def.destructible.explosionRadius ?? 8.5;
      const maxDmg = def.destructible.explosionDamage ?? 140;
      const blastLabel = isVehicle ? 'VEHICLE EXPLOSION' : 'FUEL EXPLOSION';

      if (isPlayerAttacker && isVehicle) {
        this.localScore += 150;
        this.scoreNotification = {
          text: '+150 MILITARY VEHICLE DESTROYED',
          bonus: 'CATASTROPHIC HULL DETONATION',
          timestamp: performance.now(),
        };
      }

      // Chain-detonate nearby explosive barrels/vehicles in shockwave radius
      for (const other of this.mapDef.props) {
        if (other.id === propId || !other.destructible) continue;
        const oPos = new THREE.Vector3(other.pos[0], other.pos[1], other.pos[2]);
        if (oPos.distanceTo(worldPos) < radius * 0.72) {
          this.damageDestructibleProp(
            other.id,
            maxDmg,
            attackerFaction,
            attackerCallsign,
            isPlayerAttacker
          );
        }
      }

      if (this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager) {
        for (const u of this.missionManager.enemyAI.units) {
          if (u.fsm.state === 'DEFEATED') continue;
          const d = u.pos.distanceTo(worldPos);
          if (d < radius) {
            const dmg = Math.max(25, Math.round(maxDmg * (1 - d / radius)));
            const res = this.missionManager.enemyAI.applyDamage(
              u,
              dmg,
              'TORSO',
              worldPos,
              this.mapDef,
              this.physics,
              worldPos
            );
            if (res.fatal) {
              if (isPlayerAttacker) {
                this.localKills += 1;
                this.missionManager.killsCount += 1;
                this.localScore += 120;
              }
              this.pushKillFeed(
                attackerCallsign,
                attackerFaction,
                u.callsign,
                u.faction,
                blastLabel,
                false
              );
            }
          }
        }
      }

      for (const bot of this.aiSystem.bots) {
        if (bot.state === 'DEAD') continue;
        if (isPlayerAttacker && bot.isAllyToPlayer) continue;
        const d = bot.pos.distanceTo(worldPos);
        if (d < radius) {
          const dmg = Math.max(25, Math.round(maxDmg * (1 - d / radius)));
          const res = this.aiSystem.applyDamageToBot(
            bot,
            dmg,
            'TORSO',
            worldPos,
            this.mapDef,
            this.physics,
            worldPos
          );
          if (res.fatal) {
            if (bot.faction !== attackerFaction) {
              this.incrementFactionScore(attackerFaction, 1);
            }
            if (isPlayerAttacker && !bot.isAllyToPlayer) {
              this.localKills += 1;
              this.localScore += 120;
            }
            this.pushKillFeed(
              attackerCallsign,
              attackerFaction,
              bot.callsign,
              bot.faction,
              blastLabel,
              false
            );
          }
        }
      }

      const playerDist = this.player.feetPos.distanceTo(worldPos);
      if (playerDist < radius && this.health > 0 && !this.isDroneFpActive) {
        const selfDmg = Math.round(maxDmg * 0.52 * (1 - playerDist / radius));
        if (selfDmg > 5) {
          const rivalFaction: FactionId = this.playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';
          this.applyLocalDamage(selfDmg, worldPos, blastLabel, rivalFaction);
        }
      }
    } else {
      this.audio.play3D('impact_concrete', worldPos, 0.9);
    }
  }

  private updateSoloMatchLogic(dt: number): void {
    if (
      this.activeMode === 'OPEN_WORLD' &&
      this.missionLocationManager?.activeMission &&
      this.openWorldSquad
    ) {
      const owRes = this.missionLocationManager.step(
        dt,
        this.player.feetPos,
        this.fpCamera.yaw,
        this.player.stance === 'CROUCH',
        this.health > 0,
        this.interactHeld,
        this.playerFaction,
        this.vehicleManager,
        this.openWorldSquad,
        this.passengerSystem,
        worldUiController.worldManager,
        this.mapDef,
        this.physics,
        this.audio,
        this.mapRenderer,
        (dmg, botOrigin, botCallsign, botFaction) => {
          this.applyLocalDamage(dmg, botOrigin, botCallsign, botFaction);
        },
        (enemy, killerCallsign) => {
          this.pushKillFeed(
            killerCallsign,
            this.playerFaction,
            enemy.callsign,
            enemy.faction,
            'SQUAD ASSAULT RIFLE',
            false
          );
        },
        (rocketOrigin, rocketDir, botFaction, botCallsign, weaponId = 'rpg7_launcher') => {
          this.spawnOrdnanceProjectile(
            weaponId,
            weaponId === 'm79_launcher',
            rocketOrigin,
            rocketDir,
            botFaction,
            botCallsign,
            false
          );
        }
      );

      this.audio.missionAudio.stepGameplayCombatMusic(
        dt,
        this.missionLocationManager.enemyAI.getOverallAlertState()
      );

      if (owRes.missionCompletedNow) {
        this.screenState = 'MISSION_COMPLETE';
        this.releasePointerLock();
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager) {
      const mRes = this.missionManager.update(
        dt,
        this.player.feetPos,
        this.player.eyePos,
        this.fpCamera.yaw,
        this.player.stance === 'CROUCH',
        this.health > 0,
        this.interactHeld,
        this.mapDef,
        this.physics,
        this.audio,
        this.mapRenderer,
        (dmg, botOrigin, botCallsign, botFaction) => {
          this.applyLocalDamage(dmg, botOrigin, botCallsign, botFaction);
        },
        (enemy, killerCallsign) => {
          this.pushKillFeed(
            killerCallsign,
            this.playerFaction,
            enemy.callsign,
            enemy.faction,
            'SQUAD ASSAULT RIFLE',
            false
          );
        },
        (rocketOrigin, rocketDir, botFaction, botCallsign, weaponId = 'rpg7_launcher') => {
          this.spawnOrdnanceProjectile(
            weaponId,
            weaponId === 'm79_launcher',
            rocketOrigin,
            rocketDir,
            botFaction,
            botCallsign,
            false
          );
        }
      );

      this.matchTimerSec = Math.max(
        0,
        this.missionManager.activeMission.timeLimitSec - this.missionManager.elapsedSec
      );

      if (mRes.justCompleted) {
        this.audio.missionAudio.triggerMissionVictorySequence({
          missionId: this.missionManager.activeMission.id,
          missionType: this.missionManager.activeMission.type,
          playerFaction: this.playerFaction,
        });
        this.screenState = 'MISSION_COMPLETE';
        this.releasePointerLock();
        this.emitSnapshot();
      } else if (mRes.justFailed) {
        this.audio.missionAudio.triggerMissionDefeatSequence(this.playerFaction);
        this.screenState = 'MISSION_FAILED';
        this.releasePointerLock();
        this.emitSnapshot();
      } else {
        this.audio.missionAudio.stepGameplayCombatMusic(
          dt,
          this.missionManager.enemyAI.getOverallAlertState()
        );
      }
      return;
    }

    if (this.activeMode !== 'BAGO_OPEN_WORLD') {
      this.matchTimerSec = Math.max(0, this.matchTimerSec - dt);
    }

    if (this.activeMode === 'BAGO_OPEN_WORLD') {
      const obsX = this.isDroneFpActive ? this.droneFpPos.x : this.player.feetPos.x;
      const obsZ = this.isDroneFpActive ? this.droneFpPos.z : this.player.feetPos.z;
      const seatedCount = this.passengerSystem.getTotalActivePassengerCount();
      const totalSquad = this.openWorldSquad?.members.filter((m) => m.alive).length ?? 0;
      const opsRes = this.bagoOps.update({
        dt,
        playerX: this.player.feetPos.x,
        playerZ: this.player.feetPos.z,
        observerX: obsX,
        observerZ: obsZ,
        isAdsOrOptic: (this.viewModel?.adsBlend ?? 0) > 0.5 || this.tankOpticZoomHeld,
        isDroneActive: this.isDroneFpActive,
        hostilesAlerted: this.aiSystem.isHostileAlerted(),
        squadCommand: this.openWorldSquad?.activeCommand ?? 'FOLLOW',
        squadSeatedCount: seatedCount,
        squadTotalCount: totalSquad,
      });
      if (opsRes.newlyCompletedLabel) {
        this.audio.play2D('reload_mag_in', 0.85, 0.04);
        this.scoreNotification = {
          text: opsRes.newlyCompletedLabel.en,
          bonus: opsRes.newlyCompletedLabel.mm,
          timestamp: performance.now(),
        };
      }
    }

    this.aiSystem.update(
      dt,
      this.player.eyePos,
      this.health > 0,
      this.mapDef,
      this.physics,
      this.audio,
      this.mapRenderer,
      (dmg, botOrigin, botCallsign, botFaction) => {
        this.applyLocalDamage(dmg, botOrigin, botCallsign, botFaction);
      },
      (killerBot, victimBot, headshot) => {
        this.incrementFactionScore(killerBot.faction, 1);
        this.pushKillFeed(
          killerBot.callsign,
          killerBot.faction,
          victimBot.callsign,
          victimBot.faction,
          'MA ASSAULT RIFLE',
          headshot
        );
      },
      (rocketOrigin, rocketDir, botFaction, botCallsign, weaponId = 'rpg7_launcher') => {
        // AI Heavy (RPG-7) & Squad Leader/Air-Force (M79 40mm Grenade) fire real 3D explosive ordnance!
        this.spawnOrdnanceProjectile(
          weaponId,
          weaponId === 'm79_launcher',
          rocketOrigin,
          rocketDir,
          botFaction,
          botCallsign,
          false
        );
      }
    );

    if (this.activeMode === 'DOMINATION') {
      for (const z of this.soloZones) {
        const tatmadawIn =
          (this.health > 0 &&
            this.playerFaction === 'TATMADAW' &&
            Math.hypot(this.player.feetPos.x - z.x, this.player.feetPos.z - z.z) <= z.radius) ||
          this.aiSystem.bots.some(
            (b) =>
              b.state !== 'DEAD' &&
              b.faction === 'TATMADAW' &&
              Math.hypot(b.pos.x - z.x, b.pos.z - z.z) <= z.radius
          );
        const eaoIn =
          (this.health > 0 &&
            this.playerFaction === 'EAO' &&
            Math.hypot(this.player.feetPos.x - z.x, this.player.feetPos.z - z.z) <= z.radius) ||
          this.aiSystem.bots.some(
            (b) =>
              b.state !== 'DEAD' &&
              b.faction === 'EAO' &&
              Math.hypot(b.pos.x - z.x, b.pos.z - z.z) <= z.radius
          );

        if (tatmadawIn && !eaoIn && z.owner !== 'TATMADAW') {
          z.progress = Math.min(1, z.progress + dt * 0.28);
          if (z.progress >= 1) {
            z.owner = 'TATMADAW';
            z.progress = 0;
            if (this.playerFaction === 'TATMADAW') {
              this.localObjectives += 1;
              this.localScore += 150;
              this.scoreNotification = {
                text: `+150 CAPTURED ${z.label}`,
                bonus: 'OUTPOST SECURED',
                timestamp: performance.now(),
              };
            }
          }
        } else if (eaoIn && !tatmadawIn && z.owner !== 'EAO') {
          z.progress = Math.min(1, z.progress + dt * 0.28);
          if (z.progress >= 1) {
            z.owner = 'EAO';
            z.progress = 0;
            if (this.playerFaction === 'EAO') {
              this.localObjectives += 1;
              this.localScore += 150;
              this.scoreNotification = {
                text: `+150 CAPTURED ${z.label}`,
                bonus: 'OUTPOST SECURED',
                timestamp: performance.now(),
              };
            }
          }
        } else {
          z.progress = Math.max(0, z.progress - dt * 0.15);
        }

        const ring = this.mapRenderer.zoneRings.get(z.id);
        if (ring && ring.material instanceof THREE.MeshBasicMaterial) {
          ring.material.color.setHex(
            z.owner === 'TATMADAW' ? 0x4d7c46 : z.owner === 'EAO' ? 0xc24136 : 0xd99b26
          );
        }
      }
    }

    const skirmishInCombat = this.aiSystem.bots.some((b) => b.state === 'ATTACK');
    this.audio.missionAudio.stepGameplayCombatMusic(
      dt,
      skirmishInCombat ? 'COMBAT' : 'NEUTRAL'
    );
    if (skirmishInCombat) {
      this.audio.voiceEvents.onSkirmishEnemySpotted(this.player.feetPos);
    }

    const platoonCounts = this.aiSystem.getSquadAliveCounts();
    if (
      this.activeMode !== 'PRACTICE_RANGE' &&
      this.activeMode !== 'OPEN_WORLD' &&
      this.activeMode !== 'BAGO_OPEN_WORLD' &&
      this.activeMode !== 'TDM' &&
      platoonCounts.enemiesTotal > 0 &&
      platoonCounts.enemiesAlive === 0
    ) {
      this.winnerText = `VICTORY // ALL ${
        this.playerFaction === 'TATMADAW' ? 'EAO RESISTANCE' : 'MYANMAR ARMY'
      } SOLDIERS ELIMINATED`;
      this.audio.missionAudio.triggerMissionVictorySequence({
        missionId: 'op_01_river_outpost',
        missionType: 'OUTPOST_CAPTURE',
        playerFaction: this.playerFaction,
      });
      this.screenState = 'GAME_OVER';
      this.releasePointerLock();
      this.emitSnapshot();
      return;
    }

    if (
      this.activeMode !== 'PRACTICE_RANGE' &&
      this.activeMode !== 'OPEN_WORLD' &&
      this.activeMode !== 'BAGO_OPEN_WORLD' &&
      (this.tatmadawScore >= this.scoreLimit ||
        this.eaoScore >= this.scoreLimit ||
        this.matchTimerSec <= 0)
    ) {
      const winnerFaction: FactionId =
        this.tatmadawScore >= this.eaoScore ? 'TATMADAW' : 'EAO';
      const playerWon = winnerFaction === this.playerFaction;
      if (playerWon) {
        this.audio.missionAudio.triggerMissionVictorySequence({
          missionId: 'op_01_river_outpost',
          missionType: 'OUTPOST_CAPTURE',
          playerFaction: this.playerFaction,
        });
      } else {
        this.audio.missionAudio.triggerMissionDefeatSequence(this.playerFaction);
      }
      const winScore = Math.max(this.tatmadawScore, this.eaoScore);
      const loseScore = Math.min(this.tatmadawScore, this.eaoScore);
      this.winnerText = `${playerWon ? 'VICTORY' : 'DEFEAT'} // ${
        winnerFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO FORCES'
      } ${this.activeMode === 'TDM' ? `WINS 50v50 TDM (${winScore} – ${loseScore})` : 'PREVAILS'}`;
      this.screenState = 'GAME_OVER';
      this.releasePointerLock();
      this.emitSnapshot();
    }
  }

  private applyLocalDamage(
    dmg: number,
    origin: THREE.Vector3,
    attackerCallsign: string,
    attackerFaction: FactionId
  ): void {
    if (this.health <= 0) return;

    let finalDmg = dmg;
    const mountedVeh = this.vehicleManager?.getPlayerVehicle() ?? null;
    if (!mountedVeh && dmg > 0) {
      const coverTargets = this.getAllCoverVehicles();
      if (coverTargets.length > 0) {
        const cov = evaluateVehicleCoverForTarget(
          origin,
          this.player.feetPos,
          this.player.stance === 'CROUCH',
          coverTargets
        );
        if (cov.status !== 'NONE' && cov.vehicleId) {
          finalDmg = Math.max(1, Math.round(dmg * cov.damageMultiplier));
          const vehMatch = this.vehicleManager?.vehicles.find((v) => v.id === cov.vehicleId);
          this.vehicleCoverHud = {
            status: cov.status,
            material: cov.material,
            mitigationPct: Math.round((1 - cov.damageMultiplier) * 100),
            vehicleName: vehMatch?.displayName ?? 'MILITARY VEHICLE',
          };
          this.vehicleCoverHudTimer = 2.0;

          if (vehMatch && cov.blockingHit) {
            this.audio.play3D('impact_metal', cov.blockingHit.point, 0.72);
            this.vehicleManager.applyDamage(vehMatch.id, Math.max(4, Math.round(dmg * 0.9)), {
              material: cov.blockingHit.material,
              point: cov.blockingHit.point,
              normal: cov.blockingHit.normal,
              tireIndex: cov.blockingHit.zone.tireIndex,
            });
          } else if (cov.blockingHit && this.missionLocationManager) {
            const cVeh = this.missionLocationManager.convoy.vehicles.find(
              (v) => v.spec.id === cov.vehicleId
            );
            if (cVeh) {
              this.audio.play3D('impact_metal', cov.blockingHit.point, 0.72);
              this.missionLocationManager.convoy.applyDamage(cVeh, Math.max(4, Math.round(dmg * 0.85)));
            }
          }
        }
      }
    }

    this.health = Math.max(0, this.health - finalDmg);
    this.timeSinceLastHit = 0;
    this.combatStress = Math.min(1, this.combatStress + 0.42 * (finalDmg / Math.max(1, dmg)));
    this.fpCamera.triggerDamageFlinch(Math.random() > 0.5 ? 1 : -1);
    this.recordDamageIndicator(origin, finalDmg);

    if (!this.isMultiplayer && this.activeMode !== 'CAMPAIGN_MISSION') {
      // Rally nearby friendly soldiers immediately toward any enemy firing on the player!
      this.aiSystem.notifyAlliedCombatCallout(origin, 120.0, this.playerFaction);
    }

    if (this.health <= 0) {
      this.localDeaths += 1;
      this.incrementFactionScore(attackerFaction, 1);
      this.respawnCountdown = this.activeMode === 'TDM' ? 5.0 : 3.2;
      this.pushKillFeed(
        attackerCallsign,
        attackerFaction,
        this.localCallsign,
        this.playerFaction,
        'MA ASSAULT RIFLE',
        false
      );
    }
    this.emitSnapshot();
  }

  private recordDamageIndicator(origin: THREE.Vector3, amount: number): void {
    const now = performance.now();
    this.damageIndicators = [
      ...this.damageIndicators.filter((d) => now - d.timestamp < 1400),
      {
        id: `dmg_${now}_${Math.random()}`,
        sourceX: origin.x,
        sourceZ: origin.z,
        amount,
        timestamp: now,
      },
    ];
  }

  private pushKillFeed(
    killer: string,
    killerTeam: TeamId,
    victim: string,
    victimTeam: TeamId,
    weaponName: string,
    headshot: boolean
  ): void {
    const now = performance.now();
    this.killFeed = [
      {
        id: `kf_${now}_${Math.random()}`,
        killer,
        killerTeam,
        victim,
        victimTeam,
        weaponName,
        headshot,
        isPlayerKiller: killer === this.localCallsign,
        timestamp: now,
      },
      ...this.killFeed.filter((k) => now - k.timestamp < 9000),
    ].slice(0, 5);
    this.emitSnapshot();
  }

  private buildMultiplayerNavigationState(): TacticalNavigationState | null {
    if (this.screenState === 'MAIN_MENU' || !this.colyseusMp) return null;
    const px = this.player.feetPos.x;
    const pz = this.player.feetPos.z;
    const nearest = this.colyseusMp.getNearestHostile(px, pz);

    const [vilX, vilZ] = LANDMARKS.VILLAGE_CENTER;
    const [campX, campZ] = LANDMARKS.MILITARY_CAMP_CENTER;
    const [ruinX, ruinZ] = LANDMARKS.RUINS_CENTER;
    const southBridgeX = sampleRiverCenterX(LANDMARKS.SOUTH_BRIDGE_Z);
    const northBridgeX = sampleRiverCenterX(LANDMARKS.NORTH_BRIDGE_Z);

    const [scX, scZ] = SIMULATION_CONSTANTS.SECTOR_CONTROL_CENTER;
    const isSectorControl = this.mpRuleset === 'SECTOR_CONTROL';

    const fallbackTarget = isSectorControl
      ? { x: scX, z: scZ, labelEn: 'CENTRAL CAPTURE SECTOR', labelMm: 'အလယ် သိမ်းပိုက်ဇုန်' }
      : this.activeArenaMapId === 'bago_east'
        ? this.playerFaction === 'TATMADAW'
          ? {
              x: BAGO_EAST_BASES.EAO_OUTPOST.centerX,
              z: BAGO_EAST_BASES.EAO_OUTPOST.centerZ,
              labelEn: 'EAO FORWARD OUTPOST',
              labelMm: 'EAO တပ်စခန်းငယ်',
            }
          : {
              x: BAGO_EAST_BASES.TATMADAW_COMPOUND.centerX,
              z: BAGO_EAST_BASES.TATMADAW_COMPOUND.centerZ,
              labelEn: 'MYANMAR ARMY COMPOUND',
              labelMm: 'မြန်မာစစ်တပ် တပ်ဝင်းကြီး',
            }
        : this.activeArenaMapId === 'border_battlefield'
        ? this.playerFaction === 'TATMADAW'
          ? { x: 245, z: 12, labelEn: 'EAO FRONTIER OUTPOST', labelMm: 'EAO နယ်စပ်စခန်း' }
          : { x: -245, z: 24, labelEn: 'TATMADAW BORDER FOB', labelMm: 'တပ်မတော် နယ်စပ်စခန်း' }
        : this.activeArenaMapId === 'city_district'
          ? this.playerFaction === 'TATMADAW'
            ? { x: 0, z: 108, labelEn: 'UNION BAZAAR QUARTER', labelMm: 'တောင်ပိုင်း ဈေးကြီးဇုန်' }
            : { x: 0, z: -108, labelEn: 'MUNICIPAL TOWER HQ', labelMm: 'မြောက်ပိုင်း မြူနီစပယ်ရုံး' }
          : this.activeArenaMapId === 'highland_village'
            ? this.playerFaction === 'TATMADAW'
              ? { x: 96, z: 86, labelEn: 'SOUTH WATERFRONT VILLAGE', labelMm: 'တောင်ပိုင်း မြစ်ကမ်းရွာ' }
              : { x: -94, z: -84, labelEn: 'NORTH STILT HAMLET', labelMm: 'မြောက်ပိုင်း ကျေးရွာ' }
            : this.playerFaction === 'TATMADAW'
              ? { x: vilX, z: vilZ, labelEn: 'EAO TEAK VILLAGE', labelMm: 'EAO ကျွန်းသစ်ရွာ' }
              : { x: campX, z: campZ, labelEn: 'FORWARD MILITARY CAMP', labelMm: 'ရှေ့တန်းစစ်စခန်း' };

    const targetX = isSectorControl ? scX : nearest ? nearest.x : fallbackTarget.x;
    const targetZ = isSectorControl ? scZ : nearest ? nearest.z : fallbackTarget.z;
    const dist = Math.round(Math.hypot(targetX - px, targetZ - pz));
    const bearingDeg = computeBearingDeg(px, pz, targetX, targetZ);

    const stepWaypoints: TacticalMapWaypoint[] = isSectorControl
      ? [
          {
            id: 'mp_wp_sector_control',
            stepNumber: 1,
            x: scX,
            z: scZ,
            radiusMeters: SIMULATION_CONSTANTS.SECTOR_CONTROL_RADIUS_METERS,
            labelEn: 'SECTOR CONTROL OBJECTIVE',
            labelMm: 'ဗဟို ထိန်းချုပ်ရေးဇုန်',
            status: 'ACTIVE',
            kind: 'OBJECTIVE',
          },
        ]
      : this.activeArenaMapId === 'bago_east'
        ? [
            {
              id: 'mp_wp_bago_mid',
              stepNumber: 1,
              x: -165,
              z: -120,
              radiusMeters: 22,
              labelEn: 'CENTRAL EASTERN BAGO JUNCTION',
              labelMm: 'ပဲခူးမြို့လယ် လမ်းဆုံ',
              status: !nearest ? 'ACTIVE' : 'COMPLETED',
              kind: 'OBJECTIVE',
            },
            {
              id: 'mp_wp_bago_eao',
              stepNumber: 2,
              x: -80,
              z: 20,
              radiusMeters: 20,
              labelEn: 'EAO FORWARD OUTPOST',
              labelMm: 'EAO တပ်စခန်းငယ်',
              status: 'UPCOMING',
              kind: 'OBJECTIVE',
            },
          ]
        : this.activeArenaMapId === 'border_battlefield'
        ? [
            {
              id: 'mp_wp_bb_trench',
              stepNumber: 1,
              x: 0,
              z: 8,
              radiusMeters: 18,
              labelEn: 'CONTESTED TRENCH NEXUS',
              labelMm: 'အလယ် ကတုတ်ကျင်းဆုံ',
              status: !nearest ? 'ACTIVE' : 'COMPLETED',
              kind: 'OBJECTIVE',
            },
            {
              id: 'mp_wp_bb_checkpoint',
              stepNumber: 2,
              x: -28,
              z: -82,
              radiusMeters: 16,
              labelEn: 'BORDER CHECKPOINT',
              labelMm: 'နယ်စပ် စစ်ဆေးရေးဂိတ်',
              status: 'UPCOMING',
              kind: 'OBJECTIVE',
            },
            {
              id: 'mp_wp_bb_weigh',
              stepNumber: 3,
              x: 145,
              z: -52,
              radiusMeters: 16,
              labelEn: 'HIGHWAY WEIGH STATION',
              labelMm: 'အဝေးပြေး ကုန်တင်ဂိတ်',
              status: 'UPCOMING',
              kind: 'OBJECTIVE',
            },
          ]
        : this.activeArenaMapId === 'city_district'
        ? [
            {
              id: 'mp_wp_city_bridge',
              stepNumber: 1,
              x: 0,
              z: 0,
              radiusMeters: 14,
              labelEn: 'CENTRAL CANAL CROSSING',
              labelMm: 'မြို့လယ် တူးမြောင်းတံတား',
              status: !nearest ? 'ACTIVE' : 'COMPLETED',
              kind: 'OBJECTIVE',
            },
            {
              id: 'mp_wp_city_north',
              stepNumber: 2,
              x: 0,
              z: -116,
              radiusMeters: 18,
              labelEn: 'MUNICIPAL TOWER HQ',
              labelMm: 'မြူနီစပယ်ရုံးချုပ်',
              status: 'UPCOMING',
              kind: 'OBJECTIVE',
            },
            {
              id: 'mp_wp_city_south',
              stepNumber: 3,
              x: 0,
              z: 116,
              radiusMeters: 18,
              labelEn: 'UNION BAZAAR PAVILION',
              labelMm: 'ယူနီယံ ဈေးကြီး',
              status: 'UPCOMING',
              kind: 'OBJECTIVE',
            },
          ]
        : this.activeArenaMapId === 'highland_village'
          ? [
              {
                id: 'mp_wp_hv_bazaar',
                stepNumber: 1,
                x: 22,
                z: -18,
                radiusMeters: 16,
                labelEn: 'CENTRAL BRICK BAZAAR',
                labelMm: 'အလယ် အုတ်ဈေးတန်း',
                status: !nearest ? 'ACTIVE' : 'COMPLETED',
                kind: 'OBJECTIVE',
              },
              {
                id: 'mp_wp_hv_north',
                stepNumber: 2,
                x: -108,
                z: -88,
                radiusMeters: 18,
                labelEn: 'NORTH STILT HAMLET',
                labelMm: 'မြောက်ပိုင်း ကျေးရွာ',
                status: 'UPCOMING',
                kind: 'OBJECTIVE',
              },
              {
                id: 'mp_wp_hv_south',
                stepNumber: 3,
                x: 102,
                z: 92,
                radiusMeters: 18,
                labelEn: 'SOUTH WATERFRONT VILLAGE',
                labelMm: 'တောင်ပိုင်း မြစ်ကမ်းရွာ',
                status: 'UPCOMING',
                kind: 'OBJECTIVE',
              },
            ]
          : [
              {
                id: 'mp_wp_south_bridge',
                stepNumber: 1,
                x: southBridgeX,
                z: LANDMARKS.SOUTH_BRIDGE_Z,
                radiusMeters: 12,
                labelEn: 'SOUTH RIVER BRIDGE CROSSING',
                labelMm: 'တောင်ဘက် မြစ်ကူးတံတား',
                status: !nearest ? 'UPCOMING' : 'COMPLETED',
                kind: 'OBJECTIVE',
              },
              {
                id: 'mp_wp_village',
                stepNumber: 2,
                x: vilX,
                z: vilZ,
                radiusMeters: 16,
                labelEn: 'WEST VALLEY // RURAL TEAK VILLAGE',
                labelMm: 'အနောက်ဘက် // ကျွန်းသစ်ရွာ',
                status: !nearest && this.playerFaction === 'TATMADAW' ? 'ACTIVE' : 'UPCOMING',
                kind: 'OBJECTIVE',
              },
              {
                id: 'mp_wp_camp',
                stepNumber: 3,
                x: campX,
                z: campZ,
                radiusMeters: 16,
                labelEn: 'EAST CLEARING // FORWARD MILITARY CAMP',
                labelMm: 'အရှေ့ဘက် // ရှေ့တန်းစစ်စခန်း',
                status: !nearest && this.playerFaction === 'EAO' ? 'ACTIVE' : 'UPCOMING',
                kind: 'OBJECTIVE',
              },
              {
                id: 'mp_wp_ruins',
                stepNumber: 4,
                x: ruinX,
                z: ruinZ,
                radiusMeters: 14,
                labelEn: 'ANCIENT JUNGLE RUINS',
                labelMm: 'ရှေးဟောင်းဘုရားပျက်',
                status: 'UPCOMING',
                kind: 'OBJECTIVE',
              },
              {
                id: 'mp_wp_north_bridge',
                stepNumber: 5,
                x: northBridgeX,
                z: LANDMARKS.NORTH_BRIDGE_Z,
                radiusMeters: 12,
                labelEn: 'NORTH RIVER BRIDGE FLANK',
                labelMm: 'မြောက်ဘက် မြစ်ကူးတံတား',
                status: 'UPCOMING',
                kind: 'OBJECTIVE',
              },
            ];

    if (nearest) {
      stepWaypoints.unshift({
        id: 'mp_wp_active_contact',
        stepNumber: 1,
        x: nearest.x,
        z: nearest.z,
        radiusMeters: 10,
        labelEn: `HOSTILE CONTACT: ${nearest.callsign}`,
        labelMm: `ရန်သူ့တည်နေရာ - ${nearest.callsign}`,
        status: 'ACTIVE',
        kind: 'COMBAT',
      });
    }
    const numberedWaypoints: TacticalMapWaypoint[] = stepWaypoints.map((wp, idx) => ({
      ...wp,
      stepNumber: idx + 1,
    }));

    return {
      activeStepNumber: 1,
      totalSteps: numberedWaypoints.length,
      headlineEn: nearest
        ? `ENGAGE HOSTILE: ${nearest.callsign} (${nearest.count} ACTIVE)`
        : `ADVANCE TO ${fallbackTarget.labelEn}`,
      headlineMm: nearest
        ? `ရန်သူ ${nearest.callsign} အား ချေမှုန်းပါ (ရန်သူ ${nearest.count} ဦး)`
        : `${fallbackTarget.labelMm} သို့ ချီတက်ပါ`,
      subtextEn: 'BAGO YOMA MISSION BATTLEFIELD // FOLLOW ROUTE ACROSS BRIDGES',
      subtextMm: 'ပဲခူးရိုးမ စစ်မြေပြင် // မြားလမ်းကြောင်းအတိုင်း ချီတက်ပါ',
      targetX,
      targetZ,
      distanceMeters: dist,
      bearingDeg,
      activePathPoints: buildRiverAwarePath(px, pz, targetX, targetZ),
      stepWaypoints: numberedWaypoints,
    };
  }

  private buildSoloNavigationState(
    objectives: readonly ObjectiveMarker[]
  ): TacticalNavigationState | null {
    if (this.screenState === 'MAIN_MENU') return null;
    const px = this.player.feetPos.x;
    const pz = this.player.feetPos.z;

    if (this.activeMode === 'PRACTICE_RANGE') {
      const [rx, rz] = LANDMARKS.RANGE_CENTER;
      return {
        activeStepNumber: 1,
        totalSteps: 1,
        headlineEn: 'STEP 1/1: LIVE-FIRE WEAPON & DRONE TEST RANGE',
        headlineMm: 'အဆင့် ၁/၁ - လက်နက်နှင့် ဒရုန်း စမ်းသပ်ပစ်ခတ်ကွင်း',
        subtextEn: 'TEST ALL 14 WEAPONS [0] AND BOMBER DRONE [X]',
        subtextMm: '[0] နှိပ်၍ လက်နက် ၁၄ မျိုးလုံးနှင့် [X] ဒရုန်း စမ်းသပ်ပါ',
        targetX: rx,
        targetZ: rz,
        distanceMeters: Math.round(Math.hypot(rx - px, rz - pz)),
        bearingDeg: computeBearingDeg(px, pz, rx, rz),
        activePathPoints: buildRiverAwarePath(px, pz, rx, rz),
        stepWaypoints: [
          {
            id: 'wp_range',
            stepNumber: 1,
            x: rx,
            z: rz,
            radiusMeters: 18,
            labelEn: 'LIVE-FIRE RANGE',
            labelMm: 'ပစ်ခတ်လေ့ကျင့်ကွင်း',
            status: 'ACTIVE',
            kind: 'OBJECTIVE',
          },
        ],
      };
    }

    if (objectives.length > 0) {
      const unowned = objectives.filter((o) => o.owner !== this.playerFaction);
      const sorted = [...(unowned.length > 0 ? unowned : objectives)].sort(
        (a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz)
      );
      const target = sorted[0];
      const stepWaypoints: TacticalMapWaypoint[] = objectives.map((o, idx) => ({
        id: o.id,
        stepNumber: idx + 1,
        x: o.x,
        z: o.z,
        radiusMeters: 12,
        labelEn: o.label,
        labelMm: o.label,
        status:
          o.owner === this.playerFaction
            ? 'COMPLETED'
            : o.id === target.id
              ? 'ACTIVE'
              : 'UPCOMING',
        kind: 'OBJECTIVE',
      }));

      return {
        activeStepNumber: Math.min(
          objectives.length,
          objectives.filter((o) => o.owner === this.playerFaction).length + 1
        ),
        totalSteps: objectives.length,
        headlineEn: `CAPTURE SECTOR ${target.label}`,
        headlineMm: `${target.label} စစ်နယ်မြေ သိမ်းပိုက်ရန်`,
        subtextEn: 'FOLLOW GOLDEN ARROW TO CONTESTED SECTOR',
        subtextMm: 'မြေပုံပေါ်ရှိ ရွှေရောင်မြားအတိုင်း ချီတက်သိမ်းပိုက်ပါ',
        targetX: target.x,
        targetZ: target.z,
        distanceMeters: Math.round(Math.hypot(target.x - px, target.z - pz)),
        bearingDeg: computeBearingDeg(px, pz, target.x, target.z),
        activePathPoints: buildRiverAwarePath(px, pz, target.x, target.z),
        stepWaypoints,
      };
    }

    // Platoon Skirmish / TDM: guide toward nearest alive hostile soldier
    const hostiles = (this.aiSystem?.bots ?? []).filter(
      (b) => !b.isAllyToPlayer && b.state !== 'DEAD' && b.hp > 0
    );
    if (hostiles.length > 0) {
      hostiles.sort(
        (a, b) =>
          Math.hypot(a.pos.x - px, a.pos.z - pz) -
          Math.hypot(b.pos.x - px, b.pos.z - pz)
      );
      const nearest = hostiles[0];
      return {
        activeStepNumber: 1,
        totalSteps: 1,
        headlineEn: `CLEAR HOSTILE PLATOON (${hostiles.length} REMAINING)`,
        headlineMm: `နယ်မြေရှင်းလင်းရေး — ရန်သူ (${hostiles.length}) ဦး ကျန်ရှိသည်`,
        subtextEn: 'ADVANCE ALONG DIRECTIONAL ARROW TO ENGAGE',
        subtextMm: 'မြားလမ်းကြောင်းအတိုင်း ချီတက်ချေမှုန်းပါ',
        targetX: nearest.pos.x,
        targetZ: nearest.pos.z,
        distanceMeters: Math.round(Math.hypot(nearest.pos.x - px, nearest.pos.z - pz)),
        bearingDeg: computeBearingDeg(px, pz, nearest.pos.x, nearest.pos.z),
        activePathPoints: buildRiverAwarePath(px, pz, nearest.pos.x, nearest.pos.z),
        stepWaypoints: [
          {
            id: 'wp_skirmish_contact',
            stepNumber: 1,
            x: nearest.pos.x,
            z: nearest.pos.z,
            radiusMeters: 10,
            labelEn: 'HOSTILE CONTACT',
            labelMm: 'ရန်သူ့တည်နေရာ',
            status: 'ACTIVE',
            kind: 'COMBAT',
          },
        ],
      };
    }

    return null;
  }

  private composeSnapshot(): HudTelemetrySnapshot {
    const cfg = this.weapons.activeConfig;
    const st = this.weapons.activeState;
    const now = performance.now();

    const spreadRad = this.weapons.computeCurrentSpreadRad(
      this.viewModel?.adsBlend ?? 0,
      this.player.horizontalSpeed,
      this.player.stance === 'CROUCH'
    );
    const crosshairSpreadPx = Math.round(6 + spreadRad * 540);

    const isCampaign =
      this.activeMode === 'CAMPAIGN_MISSION' && this.missionManager !== null;
    const isOpenWorldMission =
      this.activeMode === 'OPEN_WORLD' &&
      this.missionLocationManager !== null &&
      this.missionLocationManager.activeMission !== null;

    const objectives: ObjectiveMarker[] = this.isPrivateColyseusMp
      ? []
      : this.isMultiplayer
        ? this.netClient?.objectives ?? []
        : isCampaign
          ? this.missionManager!.getObjectiveMarkers()
          : isOpenWorldMission
            ? this.missionLocationManager!.getObjectiveMarkers(this.playerFaction)
            : this.soloZones.map((z) => ({
                id: z.id,
                label: z.label,
                x: z.x,
                y: z.y,
                z: z.z,
                owner: z.owner,
                captureProgress: z.progress,
              }));

    const isBagoOpenWorld = this.activeMode === 'BAGO_OPEN_WORLD';
    const isOpenWorldSquad =
      (this.activeMode === 'OPEN_WORLD' || isBagoOpenWorld) && this.openWorldSquad !== null;

    const baseMinimapEntities = this.isPrivateColyseusMp
      ? this.colyseusMp?.getMinimapEntities() ?? []
      : this.isMultiplayer
        ? this.netClient?.getRemoteMinimapEntities(this.activeMode) ?? []
        : isCampaign
          ? this.missionManager!.getMinimapEntities()
          : isOpenWorldMission
            ? this.missionLocationManager!.getMinimapEntities(this.openWorldSquad)
            : isBagoOpenWorld
              ? [
                  ...(this.openWorldSquad?.getMinimapEntities() ?? []),
                  ...(this.aiSystem?.getMinimapEntities() ?? []),
                  ...(this.vehicleManager?.vehicles
                    .filter((v) => !v.destroyed)
                    .map((v) => ({
                      id: v.id,
                      x: v.physics.pos.x,
                      z: v.physics.pos.z,
                      yaw: v.physics.yaw,
                      type: 'VEHICLE' as const,
                      label: v.displayName,
                    })) ?? []),
                  ...this.bagoOps.getMinimapEntities(),
                ]
              : isOpenWorldSquad
                ? this.openWorldSquad!.getMinimapEntities()
                : this.aiSystem?.getMinimapEntities() ?? [];
    const minimapEntities = this.isArtilleryAvailable()
      ? [...baseMinimapEntities, ...this.artillery.getMinimapEntities()]
      : baseMinimapEntities;

    const squadCounts = isCampaign
      ? (() => {
          const surv = this.missionManager!.squad.getSurvivalRatio();
          const enm = this.missionManager!.enemyAI.getCounts();
          return {
            alliesAlive: surv.alive,
            alliesTotal: surv.total,
            enemiesAlive: enm.alive,
            enemiesTotal: enm.total,
          };
        })()
      : isOpenWorldMission
        ? (() => {
            const surv = this.openWorldSquad?.getSurvivalRatio() ?? { alive: 0, total: 0 };
            const enm = this.missionLocationManager!.enemyAI.getCounts();
            return {
              alliesAlive: surv.alive,
              alliesTotal: surv.total,
              enemiesAlive: enm.alive,
              enemiesTotal: enm.total,
            };
          })()
        : isBagoOpenWorld
          ? (() => {
              const surv = this.openWorldSquad?.getSurvivalRatio() ?? { alive: 0, total: 0 };
              const aiC = this.aiSystem?.getSquadAliveCounts() ?? {
                alliesAlive: 0,
                alliesTotal: 0,
                enemiesAlive: 0,
                enemiesTotal: 0,
              };
              return {
                alliesAlive: surv.alive,
                alliesTotal: surv.total,
                enemiesAlive: aiC.enemiesAlive,
                enemiesTotal: aiC.enemiesTotal,
              };
            })()
          : isOpenWorldSquad
            ? (() => {
                const surv = this.openWorldSquad!.getSurvivalRatio();
                return {
                  alliesAlive: surv.alive,
                  alliesTotal: surv.total,
                  enemiesAlive: 0,
                  enemiesTotal: 0,
                };
              })()
            : this.aiSystem
              ? this.aiSystem.getSquadAliveCounts()
              : { alliesAlive: 0, alliesTotal: 0, enemiesAlive: 0, enemiesTotal: 0 };

    const scoreboard: ScoreboardRow[] =
      this.isPrivateColyseusMp && this.colyseusMp
        ? this.colyseusMp.getScoreboard()
        : this.isMultiplayer && this.netClient
          ? this.netClient.getScoreboard(this.localCallsign, {
              kills: this.localKills,
              deaths: this.localDeaths,
              headshots: this.localHeadshots,
              objectives: this.localObjectives,
              score: this.localScore,
            })
          : [
              {
                id: 'local',
                callsign: this.localCallsign,
                team: this.playerFaction,
                kills: this.localKills,
                deaths: this.localDeaths,
                headshots: this.localHeadshots,
                objectives: this.localObjectives,
                score: this.localScore,
                pingMs: 0,
                isLocal: true,
              },
              ...(this.aiSystem?.bots.map((b) => ({
                id: b.id,
                callsign: b.callsign,
                team: b.faction,
                kills: b.kills,
                deaths: b.deaths,
                headshots: 0,
                objectives: 0,
                score: b.kills * 100,
                pingMs: 0,
                isLocal: false,
              })) ?? []),
            ].sort((a, b) => b.score - a.score);

    const accuracy =
      this.rangeShotsFired > 0
        ? Math.min(100, Math.round((this.rangeShotsHit / this.rangeShotsFired) * 100))
        : 100;

    const navigation: TacticalNavigationState | null =
      this.screenState === 'MAIN_MENU'
        ? null
        : isCampaign
          ? this.missionManager!.getNavigationState(
              this.player.feetPos.x,
              this.player.feetPos.z
            )
          : isBagoOpenWorld
            ? this.bagoOps.buildNavigationState(this.player.feetPos.x, this.player.feetPos.z)
            : isOpenWorldMission
              ? this.missionLocationManager!.getNavigationState(
                  this.player.feetPos.x,
                  this.player.feetPos.z,
                  Boolean(this.vehicleManager?.getPlayerVehicle()),
                  worldUiController.worldManager.journeyStage
                )
              : this.isPrivateColyseusMp
                ? this.buildMultiplayerNavigationState()
                : this.buildSoloNavigationState(objectives);

    return {
      isEngineReady: this.initialized,
      engineInitError: this.initError,
      language: this.settings.language,
      screen: this.screenState,
      pointerLocked: this.pointerLocked,
      isTouchActive: this.isTouchActive,
      isPortrait: this.isPortraitView,
      isMapOpen: this.isFullMapOpen,
      navigation,
      mode: this.activeMode,
      mapId: this.isOpenWorldActive ? 'bago_open_world' : this.activeArenaMapId,
      mapName: this.mapDef.name,
      playerFaction: this.playerFaction,
      health: this.health,
      maxHealth: this.maxHealth,
      medkits: this.medkits,
      maxMedkits: this.maxMedkits,
      isHealing: this.isHealing,
      healProgress: this.healProgress,
      stamina: Math.round(this.player.stamina),
      isReloading: st.isReloading,
      reloadProgress: this.weapons.reloadProgress,
      isAds: (this.viewModel?.adsBlend ?? 0) > 0.55,
      isDroneFpActive: this.isDroneFpActive,
      droneAltitude: this.isDroneFpActive
        ? Math.max(
            1,
            Math.round(
              this.droneFpPos.y - sampleTerrainHeight(this.droneFpPos.x, this.droneFpPos.z)
            )
          )
        : 0,
      droneBombsRemaining: this.droneFpBombsRemaining,
      stance: this.player.stance,
      activeWeaponId: cfg.id,
      activeWeaponName: cfg.name,
      activeCategory: cfg.category,
      fireMode: this.weapons.activeFireMode,
      ammoInMag: st.ammoInMag,
      ammoReserve: st.ammoReserve,
      primaryWeaponId: this.weapons.slots[0].weaponId,
      secondaryWeaponId: this.weapons.slots[1].weaponId,
      heavyWeaponId: this.weapons.slots[2].weaponId,
      crosshairSpreadPx,
      lastHitmarker:
        this.lastHitmarker && now - this.lastHitmarker.timestamp < 240 ? this.lastHitmarker : null,
      scoreNotification:
        this.scoreNotification && now - this.scoreNotification.timestamp < 2400
          ? this.scoreNotification
          : null,
      killFeed: this.killFeed.filter((k) => now - k.timestamp < 8000),
      objectives,
      minimapEntities,
      playerX: this.player.feetPos.x,
      playerZ: this.player.feetPos.z,
      playerYaw: this.fpCamera.yaw,
      regionName: this.isOpenWorldActive
        ? this.regionManager.getRegion(this.environmentManager.currentRegionId).name
        : (() => {
            const baseRegion = sampleMapRegionName(
              this.activeArenaMapId,
              this.player.feetPos.x,
              this.player.feetPos.z
            );
            if (this.activeArenaMapId === 'bago_east') {
              const road = sampleNearestBagoRoadName(
                this.player.feetPos.x,
                this.player.feetPos.z,
                34
              );
              if (road) {
                return `${road.nameMm} (${road.nameEn}) • ${baseRegion}`;
              }
            }
            return baseRegion;
          })(),
      compassDeg: Math.round((((-THREE.MathUtils.radToDeg(this.fpCamera.yaw)) % 360) + 360) % 360),
      squadRoles: isCampaign
        ? this.missionManager!.getSquadRoles()
        : isOpenWorldSquad
          ? this.openWorldSquad!.getSquadStatuses()
          : this.aiSystem
            ? this.aiSystem.getFriendlySquadRoles()
            : [],
      tatmadawScore: this.isPrivateColyseusMp
        ? this.tatmadawScore
        : this.isMultiplayer
          ? (this.netClient?.tatmadawScore ?? 0)
          : this.tatmadawScore,
      eaoScore: this.isPrivateColyseusMp
        ? this.eaoScore
        : this.isMultiplayer
          ? (this.netClient?.eaoScore ?? 0)
          : this.eaoScore,
      alliesAlive: squadCounts.alliesAlive + (this.health > 0 ? 1 : 0),
      alliesTotal: squadCounts.alliesTotal + 1,
      enemiesAlive: squadCounts.enemiesAlive,
      enemiesTotal: squadCounts.enemiesTotal,
      scoreLimit: this.isPrivateColyseusMp
        ? this.scoreLimit
        : this.isMultiplayer
          ? (this.netClient?.scoreLimit ?? 50)
          : this.scoreLimit,
      matchTimerSec: Math.ceil(
        this.isPrivateColyseusMp
          ? this.matchTimerSec
          : this.isMultiplayer
            ? (this.netClient?.timerSec ?? 480)
            : this.matchTimerSec
      ),
      fps: this.currentFps,
      pingMs: this.isPrivateColyseusMp
        ? (this.colyseusMp?.pingMs ?? 0)
        : this.isMultiplayer
          ? (this.netClient?.pingMs ?? 12)
          : 0,
      isMultiplayerConnected: this.isPrivateColyseusMp
        ? (this.colyseusMp?.connected ?? false)
        : this.isMultiplayer && (this.netClient?.connected ?? false),
      mpRuleset: this.isPrivateColyseusMp ? this.mpRuleset : undefined,
      mpRoundNumber: this.isPrivateColyseusMp ? this.mpRoundNumber : undefined,
      mpRoundPhase: this.isPrivateColyseusMp ? this.mpRoundPhase : undefined,
      mpRoundPhaseTimerSec: this.isPrivateColyseusMp ? this.mpRoundPhaseTimerSec : undefined,
      mpSidesSwitched: this.isPrivateColyseusMp ? this.mpSidesSwitched : undefined,
      mpRoundWinnerTeam: this.isPrivateColyseusMp ? this.mpRoundWinnerTeam : undefined,
      mpCaptureOwner: this.isPrivateColyseusMp ? this.mpCaptureOwner : undefined,
      mpCaptureLeadingTeam: this.isPrivateColyseusMp ? this.mpCaptureLeadingTeam : undefined,
      mpCaptureProgress: this.isPrivateColyseusMp ? this.mpCaptureProgress : undefined,
      mpCaptureContested: this.isPrivateColyseusMp ? this.mpCaptureContested : undefined,
      spectatorTargetCallsign: this.spectatorTargetCallsign,
      respawnCountdownSec: Number(this.respawnCountdown.toFixed(1)),
      winnerText: this.winnerText,
      scoreboard,
      damageIndicators: this.damageIndicators.filter((d) => now - d.timestamp < 1300),
      rangeAccuracyPct: accuracy,
      rangeTargetsHit: this.rangeTargetsHit,
      activeVehicle: this.vehicleManager?.getHudState(this.tankOpticZoomHeld) ?? null,
      vehicleCover: this.vehicleCoverHud,
      nearbyVehiclePrompt: (() => {
        if (!this.vehicleManager || this.vehicleManager.getPlayerVehicle()) return null;
        const near = this.vehicleManager.findNearestInteractable(this.player.feetPos, 5.2);
        if (!near) return null;
        const veh = near.vehicle;
        const occ = veh.seats.filter((s) => s.occupantId !== null).length;
        if (!veh.seats[0]?.occupantId) {
          return `[E] DRIVE ${veh.displayName} (${veh.seats.length} SEATS) • [T] LOAD SQUAD`;
        }
        if (occ < veh.seats.length) {
          return `[E] RIDE ${veh.displayName} (${occ}/${veh.seats.length}) • [T] LOAD SQUAD`;
        }
        return `${veh.displayName} FULL`;
      })(),
      openWorldMission: isOpenWorldMission
        ? this.missionLocationManager!.getHudState(
            this.player.feetPos,
            worldUiController.worldManager
          )
        : null,
      zombieHud:
        this.isPrivateColyseusMp && this.colyseusMp
          ? this.colyseusMp.getZombieHudState(this.player.feetPos.x, this.player.feetPos.z)
          : null,
      bagoOps: isBagoOpenWorld ? this.bagoOps.getHudState() : null,
      artillery: this.artillery.getHudState({
        available: this.isArtilleryAvailable(),
        isPrepared: this.artilleryMortar?.isPrepared ?? true,
        prepareProgressPct: this.artilleryMortar?.prepareProgressPct ?? 100,
        playerX: this.player.feetPos.x,
        playerZ: this.player.feetPos.z,
        aimDistanceMeters: this.cachedArtilleryAimDist,
      }),
      targetLock: this.targetLock.getHudState().active ? this.targetLock.getHudState() : null,
    };
  }
}

export const gameEngineSingleton = new GameEngine();
