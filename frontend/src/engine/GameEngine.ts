import * as THREE from 'three';
import {
  type DamageIndicator,
  type FactionId,
  type GameModeId,
  type GameSettings,
  type HitboxRegion,
  type HudTelemetrySnapshot,
  type KillFeedEntry,
  type ObjectiveMarker,
  type ScoreboardRow,
  type TeamId,
  type WeaponId,
} from '../contracts/game.contracts';
import { QUALITY_PROFILES } from './core/QualityManager';
import { AssetRegistry } from './renderer/AssetRegistry';
import { MapRenderer } from './renderer/MapRenderer';
import { PostProcessingPipeline } from './renderer/PostProcessingPipeline';
import { weaponStudioService } from './renderer/WeaponStudioRenderer';
import { buildSectorZeroMapDefinition } from './map/SectorZeroMap';
import {
  LANDMARKS,
  sampleRegionName,
  sampleRiverCenterX,
  sampleTerrainHeight,
} from './map/TerrainHeightfield';
import type { TacticalMapDefinition } from './map/MapTypes';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { FPSController } from './player/FPSController';
import { FirstPersonCamera } from './camera/FirstPersonCamera';
import { WeaponSystem } from './weapons/WeaponSystem';
import { WeaponViewModel } from './weapons/WeaponViewModel';
import { ALL_WEAPON_IDS, WEAPON_REGISTRY } from './weapons/WeaponRegistry';
import { SpatialAudioEngine } from './audio/SpatialAudioEngine';
import { EnemyAISystem, type EnemyBot } from './ai/EnemyAISystem';
import { MultiplayerClient } from './net/MultiplayerClient';

const DEFAULT_SETTINGS: GameSettings = {
  graphicsPreset: 'HIGH',
  fov: 86,
  mouseSensitivity: 1.0,
  adsSensitivityMultiplier: 0.58,
  masterVolume: 0.85,
  sfxVolume: 0.9,
  ambienceVolume: 0.55,
  invertY: false,
  showFps: true,
};

export class GameEngine {
  public readonly assets = new AssetRegistry();
  public readonly physics = new PhysicsWorld();
  public readonly player = new FPSController();
  public readonly fpCamera = new FirstPersonCamera();
  public readonly weapons = new WeaponSystem('ma1_carbine', 'usp45_pistol', 'rpg7_launcher');
  public readonly audio: SpatialAudioEngine;
  public readonly postFx = new PostProcessingPipeline();

  public mapDef: TacticalMapDefinition = buildSectorZeroMapDefinition();
  public mapRenderer!: MapRenderer;
  public viewModel!: WeaponViewModel;
  public aiSystem!: EnemyAISystem;
  public netClient!: MultiplayerClient;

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
  }> = [];

  private screenState: HudTelemetrySnapshot['screen'] = 'MAIN_MENU';
  private activeMode: GameModeId = 'SOLO_SKIRMISH';
  private isMultiplayer = false;
  private pointerLocked = false;

  // Player & Squad Warfare State
  private health = 100;
  private readonly maxHealth = 100;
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
  private hudPublishAccumulator = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private elapsedSec = 0;
  private menuOrbitAngle = 0;
  private initialized = false;

  public constructor() {
    const saved = localStorage.getItem('vanguard_settings_v1');
    if (saved) {
      try {
        this.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
      } catch {
        this.settings = { ...DEFAULT_SETTINGS };
      }
    }
    this.audio = new SpatialAudioEngine(this.settings);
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

    if (!this.initialized) {
      const profile = QUALITY_PROFILES[this.settings.graphicsPreset];
      await Promise.all([
        PhysicsWorld.ensureInitialized(),
        this.assets.preloadAll(profile.anisotropy),
        this.audio.prefetchRawAudio(),
      ]);

      scene.environment = this.assets.buildEnvironmentMap(renderer);
      weaponStudioService.ensureAllWeaponPhotographs(this.assets);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      renderer.shadowMap.enabled = profile.shadowsEnabled;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      this.physics.buildFromMap(this.mapDef);
      this.mapRenderer = new MapRenderer(this.assets, profile);
      this.mapRenderer.buildMap(scene, this.mapDef);

      this.viewModel = new WeaponViewModel(this.assets);
      this.viewModel.setFaction(this.playerFaction);
      camera.add(this.viewModel.rig);
      scene.add(camera);
      this.viewModel.equipWeapon(this.weapons.activeConfig);

      this.aiSystem = new EnemyAISystem(this.assets, this.mapRenderer.root);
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

      this.bindDomControls();
      this.initialized = true;
      this.emitSnapshot();
    }
  }

  public renderSceneFrame(): void {
    if (!this.renderer || !this.scene || !this.camera) return;
    const profile = QUALITY_PROFILES[this.settings.graphicsPreset];
    if (profile.postProcessing) {
      const samples = profile.preset === 'ULTRA' || profile.preset === 'HIGH' ? 4 : 0;
      this.postFx.render(this.renderer, this.scene, this.camera, samples, this.combatStress);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private bindDomControls(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', (e) => {
      if (this.screenState === 'IN_GAME') e.preventDefault();
    });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvasEl;
    if (!this.pointerLocked && this.screenState === 'IN_GAME') {
      this.screenState = 'PAUSED';
    }
    this.emitSnapshot();
  };

  public requestPointerLock(): void {
    void this.audio.unlockAndInit();
    if (this.canvasEl && document.pointerLockElement !== this.canvasEl) {
      try {
        void this.canvasEl.requestPointerLock();
      } catch {
        // Headless browser fallback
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

    switch (e.code) {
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
        break;
      case 'Space':
        this.player.input.jumpQueued = true;
        break;
      case 'KeyR':
        if (this.weapons.startReload()) {
          this.netClient.sendReloadEvent(this.weapons.activeConfig.id);
        }
        break;
      case 'KeyV':
      case 'KeyB':
        this.weapons.cycleFireMode();
        this.audio.play2D('dry_fire', 0.45, 0.02);
        this.emitSnapshot();
        break;
      case 'Digit1':
        if (this.weapons.switchSlot(0)) {
          this.viewModel.equipWeapon(this.weapons.activeConfig);
          this.emitSnapshot();
        }
        break;
      case 'Digit2':
        if (this.weapons.switchSlot(1)) {
          this.viewModel.equipWeapon(this.weapons.activeConfig);
          this.emitSnapshot();
        }
        break;
      case 'Digit3':
        if (this.weapons.switchSlot(2)) {
          this.viewModel.equipWeapon(this.weapons.activeConfig);
          this.emitSnapshot();
        }
        break;
      case 'Digit4':
      case 'Digit5':
      case 'Digit6':
      case 'Digit7':
      case 'Digit8':
      case 'Digit9': {
        if (!this.isMultiplayer) {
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
      case 'Tab':
        e.preventDefault();
        this.player.input.scoreboardHeld = false;
        this.emitSnapshot();
        break;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.screenState !== 'IN_GAME') return;
    void this.audio.unlockAndInit();
    if (!this.pointerLocked && e.target === this.canvasEl) {
      this.requestPointerLock();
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
    } else if (e.button === 2) {
      this.player.input.adsHeld = false;
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.screenState !== 'IN_GAME' || !this.pointerLocked) return;
    this.fpCamera.consumeMouseLook(
      e.movementX,
      e.movementY,
      this.settings,
      this.viewModel?.adsBlend > 0.5
    );
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.screenState !== 'IN_GAME') return;
    const dir = e.deltaY > 0 ? 1 : -1;
    const nextSlot = (((this.weapons.activeSlotIndex + dir) % 3) + 3) % 3 as 0 | 1 | 2;
    if (this.weapons.switchSlot(nextSlot)) {
      this.viewModel.equipWeapon(this.weapons.activeConfig);
      this.emitSnapshot();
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
    this.emitSnapshot();
  }

  public updateSettings(next: GameSettings): void {
    this.settings = next;
    localStorage.setItem('vanguard_settings_v1', JSON.stringify(next));
    this.audio.applySettings(next);
    const profile = QUALITY_PROFILES[next.graphicsPreset];
    if (this.renderer) {
      this.renderer.shadowMap.enabled = profile.shadowsEnabled;
    }
    if (this.mapRenderer) {
      this.mapRenderer.applyQuality(profile);
    }
    this.emitSnapshot();
  }

  public startSoloMatch(mode: GameModeId): void {
    this.netClient?.disconnect();
    this.isMultiplayer = false;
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
      this.aiSystem.spawnTeamSquads(this.playerFaction, 0, 2, this.mapDef);
    } else {
      // Spawn player with their chosen Faction Squad (Tatmadaw South Base vs EAO North Base)
      const factionSpawns = this.mapDef.spawns.filter((s) => s.team === this.playerFaction);
      const sp = factionSpawns[0] ?? this.mapDef.spawns[0];
      this.player.resetAt(sp.pos, this.physics);
      this.fpCamera.yaw = sp.yaw;
      this.fpCamera.pitch = 0;
      this.scoreLimit = mode === 'DOMINATION' ? 150 : 35;
      this.matchTimerSec = 540;
      // Full 6v6 Local War Squad Combat: Player + 5 Allied Human Soldiers vs 6 Rival Human Soldiers!
      this.aiSystem.spawnTeamSquads(this.playerFaction, 5, 6, this.mapDef);
    }

    this.configureObjectiveVisuals(mode);
    this.screenState = 'IN_GAME';
    this.viewModel.rig.visible = true;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public startMultiplayerMatch(matchId: string, wsTicket: string, mode: GameModeId): void {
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
    this.rangeShotsFired = 0;
    this.rangeShotsHit = 0;
    this.rangeTargetsHit = 0;
    this.winnerText = null;
    this.killFeed = [];
    this.damageIndicators = [];

    this.weapons.configureLoadout(this.primaryLoadout, this.secondaryLoadout, this.heavyLoadout);
    this.viewModel.equipWeapon(this.weapons.activeConfig);
    for (const r of this.activeRockets) {
      this.mapRenderer.removeRocketProjectileGroup(r.group);
    }
    this.activeRockets.length = 0;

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
    for (const fg of this.mapRenderer.flagMeshes.values()) {
      fg.visible = mode === 'CTF';
    }
  }

  public pauseMatch(): void {
    if (this.screenState === 'IN_GAME') {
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
    this.netClient?.disconnect();
    this.aiSystem?.clearBots();
    this.clearTransientInputs();
    this.releasePointerLock();
    this.screenState = 'MAIN_MENU';
    if (this.viewModel) this.viewModel.rig.visible = false;
    this.emitSnapshot();
  }

  private clearTransientInputs(): void {
    const i = this.player.input;
    i.forward = false;
    i.backward = false;
    i.left = false;
    i.right = false;
    i.sprint = false;
    i.crouch = false;
    i.fireHeld = false;
    i.fireJustPressed = false;
    i.adsHeld = false;
    i.scoreboardHeld = false;
  }

  public tickFrame(rawDt: number): void {
    if (!this.initialized || !this.camera || !this.scene) return;
    const dt = Math.min(rawDt, 0.05);
    this.elapsedSec += dt;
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
      return;
    }

    this.viewModel.rig.visible = this.health > 0;
    const activePlay = this.screenState === 'IN_GAME';

    if (this.health <= 0) {
      this.respawnCountdown = Math.max(0, this.respawnCountdown - dt);
      if (this.respawnCountdown <= 0) {
        const factionSpawns = this.mapDef.spawns.filter((s) => s.team === this.playerFaction);
        const sp = factionSpawns[Math.floor(Math.random() * factionSpawns.length)] ?? this.mapDef.spawns[0];
        this.player.resetAt(sp.pos, this.physics);
        this.fpCamera.yaw = sp.yaw;
        this.health = this.maxHealth;
        this.weapons.refillAllAmmo();
        if (this.isMultiplayer) this.netClient.sendRespawnRequest();
      }
    } else {
      this.timeSinceLastHit += dt;
      if (!this.isMultiplayer && this.timeSinceLastHit > 5.0 && this.health < this.maxHealth) {
        this.health = Math.min(this.maxHealth, Math.round(this.health + 18 * dt));
      }
    }

    const FIXED_STEP = 1 / 60;
    this.physicsAccumulator = Math.min(0.12, this.physicsAccumulator + dt);
    while (this.physicsAccumulator >= FIXED_STEP) {
      this.physicsAccumulator -= FIXED_STEP;
      if (activePlay && this.health > 0) {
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
      this.physics.step();
    }

    const cfg = this.weapons.activeConfig;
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

    if (activePlay && this.health > 0) {
      this.weapons.update(dt, (soundId) => this.audio.play2D(soundId, 0.72, 0.02));
      const fireResult = this.weapons.tryFire(
        this.player.input.fireHeld,
        this.player.input.fireJustPressed,
        this.camera,
        this.viewModel.adsBlend,
        this.player.horizontalSpeed,
        this.player.stance === 'CROUCH'
      );
      this.player.input.fireJustPressed = false;

      if (fireResult.dryFire) {
        this.audio.play2D('dry_fire', 0.65, 0.02);
      } else if (fireResult.fired) {
        this.executeWeaponFire(fireResult.rays);
      }
    } else {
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
      this.weapons.activeState.ammoInMag
    );

    this.stepActiveRockets(dt);

    this.audio.updateListener(this.camera, this.physics.isPositionIndoors(this.player.feetPos));

    if (this.isMultiplayer) {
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

    this.hudPublishAccumulator += dt;
    if (this.hudPublishAccumulator >= 1 / 30) {
      this.hudPublishAccumulator = 0;
      this.emitSnapshot();
    }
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
    } else if (!this.isMultiplayer) {
      this.aiSystem.notifySoundStimulus(
        this.player.feetPos,
        cfg.isRocketLauncher ? 85.0 : 52.0,
        this.playerFaction
      );
    }

    const eyeOrigin = this.camera.position.clone();

    // Physical 3D RPG-7 Rocket OR M79 40mm HE Grenade Launch!
    if (cfg.isRocketLauncher && rays.length > 0) {
      const isGrenade = cfg.projectileType === 'GRENADE';
      const dir = rays[0].direction.clone();
      if (isGrenade) {
        dir.y += 0.045;
        dir.normalize();
      }
      const group = this.mapRenderer.createRocketProjectileGroup(isGrenade);
      const startPos = muzzleWorld.clone().addScaledVector(dir, 0.45);
      group.position.copy(startPos);
      group.lookAt(startPos.clone().add(dir));
      this.activeRockets.push({
        weaponId: cfg.id,
        isGrenade,
        group,
        pos: startPos,
        vel: dir.clone().multiplyScalar(isGrenade ? 46.0 : 68.0),
        age: 0,
        smokeTimer: 0,
      });
      if (this.isMultiplayer) {
        this.netClient.sendFireEvent(eyeOrigin, dir, cfg.id, this.viewModel.adsBlend > 0.5);
      }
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
          this.audio.play3D(
            worldHit.surfaceType === 'metal' ? 'impact_metal' : 'impact_concrete',
            worldHit.point,
            0.55
          );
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

      let hitRangeTarget = false;
      if (!closestBotHit) {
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
        const finalDmg = Math.max(1, Math.round(cfg.damage * falloff * mult));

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
      } else if (!hitRangeTarget) {
        const endPt = worldHit
          ? worldHit.point
          : eyeOrigin.clone().addScaledVector(ray.direction, 65);
        this.mapRenderer.spawnTracer(muzzleWorld, endPt);
        if (worldHit) {
          this.mapRenderer.spawnBulletDecal(worldHit.point, worldHit.normal, worldHit.surfaceType);
          this.audio.play3D(
            worldHit.surfaceType === 'metal' ? 'impact_metal' : 'impact_concrete',
            worldHit.point,
            0.55
          );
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

  private stepActiveRockets(dt: number): void {
    for (let i = this.activeRockets.length - 1; i >= 0; i--) {
      const r = this.activeRockets[i];
      r.age += dt;
      if (r.age > 4.5) {
        this.mapRenderer.removeRocketProjectileGroup(r.group);
        this.activeRockets.splice(i, 1);
        continue;
      }

      if (r.isGrenade) {
        // Ballistic 40mm grenade parabolic gravity arc
        r.vel.y -= 13.5 * dt;
      } else {
        // Rocket motor boost up to 112 m/s + slight ballistic gravity arc
        const speed = r.vel.length();
        if (speed < 112) {
          r.vel.multiplyScalar(1 + dt * 1.15);
        }
        r.vel.y -= 3.2 * dt;
      }

      const stepVec = r.vel.clone().multiplyScalar(dt);
      const stepDist = stepVec.length();
      const stepDir = stepVec.clone().divideScalar(Math.max(stepDist, 1e-5));

      const worldHit = this.physics.castWorldRay(r.pos, stepDir, stepDist + 0.25);
      let impactPoint: THREE.Vector3 | null = worldHit ? worldHit.point : null;
      let impactNormal: THREE.Vector3 = worldHit ? worldHit.normal : new THREE.Vector3(0, 1, 0);

      if (!this.isMultiplayer && !impactPoint) {
        for (const bot of this.aiSystem.bots) {
          if (bot.state === 'DEAD' || bot.isAllyToPlayer) continue;
          const bHit = bot.rig.intersectRay(r.pos, stepDir, stepDist + 0.35, bot.crouched);
          if (bHit) {
            impactPoint = bHit.point;
            impactNormal = stepDir.clone().negate();
            break;
          }
        }
      }

      if (impactPoint) {
        this.detonateExplosiveOrdnance(
          r.weaponId,
          impactPoint,
          impactNormal,
          worldHit?.propId ?? null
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
  }

  private detonateExplosiveOrdnance(
    weaponId: WeaponId,
    impactPoint: THREE.Vector3,
    impactNormal: THREE.Vector3,
    directPropId: string | null
  ): void {
    const ordCfg = WEAPON_REGISTRY[weaponId];
    const radius = ordCfg.splashRadiusMeters ?? 8.5;
    const maxDmg = ordCfg.damage;

    this.mapRenderer.spawnBlastCraterAndExplosion(impactPoint, impactNormal);
    this.audio.play3D('explosion', impactPoint, 1.45, 9.5, 145.0, 0.03);
    this.combatStress = Math.min(1, this.combatStress + 0.72);
    this.fpCamera.triggerLandingImpulse(11.0);

    if (directPropId) {
      this.damageDestructibleProp(directPropId, maxDmg);
    }
    for (const p of this.mapDef.props) {
      if (!p.destructible) continue;
      const pPos = new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]);
      if (pPos.distanceTo(impactPoint) < radius * 0.75) {
        this.damageDestructibleProp(p.id, maxDmg);
      }
    }

    if (!this.isMultiplayer) {
      let hitAnyEnemy = false;
      let anyFatal = false;
      for (const bot of this.aiSystem.bots) {
        if (bot.state === 'DEAD' || bot.isAllyToPlayer) continue;
        const d = bot.pos.distanceTo(impactPoint);
        if (d <= radius) {
          hitAnyEnemy = true;
          const dmg = Math.max(25, Math.round(maxDmg * (1 - (d / radius) * 0.82)));
          const res = this.aiSystem.applyDamageToBot(
            bot,
            dmg,
            'TORSO',
            impactPoint,
            this.mapDef,
            this.physics
          );
          if (res.fatal) {
            anyFatal = true;
            this.localKills += 1;
            this.localScore += 125;
            this.incrementFactionScore(this.playerFaction, 1);
            this.pushKillFeed(
              this.localCallsign,
              this.playerFaction,
              bot.callsign,
              bot.faction,
              ordCfg.name,
              false
            );
            this.scoreNotification = {
              text: `+125 ${ordCfg.name} BLAST`,
              bonus: `${bot.faction} SOLDIER ELIMINATED`,
              timestamp: performance.now(),
            };
          }
        }
      }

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

      const selfDist = this.player.feetPos.distanceTo(impactPoint);
      if (selfDist < radius * 0.65 && this.health > 0) {
        const selfDmg = Math.round(95 * (1 - selfDist / (radius * 0.65)));
        if (selfDmg > 5) {
          const rivalFaction: FactionId = this.playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';
          this.applyLocalDamage(selfDmg, impactPoint, 'RPG BLAST', rivalFaction);
        }
      }
    }
  }

  private damageDestructibleProp(propId: string, damage: number): void {
    const curHp = this.propHp.get(propId);
    if (curHp === undefined || curHp <= 0) return;
    const nextHp = curHp - damage;
    this.propHp.set(propId, nextHp);
    if (nextHp > 0) return;

    const def = this.mapDef.props.find((p) => p.id === propId);
    if (!def || !def.destructible) return;

    const worldPos = new THREE.Vector3(def.pos[0], def.pos[1], def.pos[2]);
    this.physics.removePropCollider(propId);
    this.mapRenderer.destroyPropVisual(propId, worldPos, def.destructible.explosive);

    if (def.destructible.explosive) {
      this.audio.play3D('explosion', worldPos, 1.35, 8.0, 120.0, 0.04);
      this.combatStress = Math.min(1, this.combatStress + 0.65);
      const radius = def.destructible.explosionRadius ?? 7.5;
      const maxDmg = def.destructible.explosionDamage ?? 125;

      for (const bot of this.aiSystem.bots) {
        if (bot.state === 'DEAD' || bot.isAllyToPlayer) continue;
        const d = bot.pos.distanceTo(worldPos);
        if (d < radius) {
          const dmg = Math.round(maxDmg * (1 - d / radius));
          const res = this.aiSystem.applyDamageToBot(
            bot,
            dmg,
            'TORSO',
            worldPos,
            this.mapDef,
            this.physics
          );
          if (res.fatal) {
            this.localKills += 1;
            this.localScore += 110;
            this.incrementFactionScore(this.playerFaction, 1);
            this.pushKillFeed(
              this.localCallsign,
              this.playerFaction,
              bot.callsign,
              bot.faction,
              'FUEL EXPLOSION',
              false
            );
          }
        }
      }

      const playerDist = this.player.feetPos.distanceTo(worldPos);
      if (playerDist < radius && this.health > 0) {
        const selfDmg = Math.round(maxDmg * 0.55 * (1 - playerDist / radius));
        const rivalFaction: FactionId = this.playerFaction === 'TATMADAW' ? 'EAO' : 'TATMADAW';
        this.applyLocalDamage(selfDmg, worldPos, 'EXPLOSION', rivalFaction);
      }
    } else {
      this.audio.play3D('impact_concrete', worldPos, 0.9);
    }
  }

  private updateSoloMatchLogic(dt: number): void {
    this.matchTimerSec = Math.max(0, this.matchTimerSec - dt);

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

    if (
      this.activeMode !== 'PRACTICE_RANGE' &&
      (this.tatmadawScore >= this.scoreLimit ||
        this.eaoScore >= this.scoreLimit ||
        this.matchTimerSec <= 0)
    ) {
      const winnerFaction: FactionId =
        this.tatmadawScore >= this.eaoScore ? 'TATMADAW' : 'EAO';
      const playerWon = winnerFaction === this.playerFaction;
      this.winnerText = `${playerWon ? 'VICTORY' : 'DEFEAT'} // ${
        winnerFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO RESISTANCE'
      } PREVAILS`;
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
    this.health = Math.max(0, this.health - dmg);
    this.timeSinceLastHit = 0;
    this.combatStress = Math.min(1, this.combatStress + 0.42);
    this.fpCamera.triggerDamageFlinch(Math.random() > 0.5 ? 1 : -1);
    this.recordDamageIndicator(origin, dmg);

    if (this.health <= 0) {
      this.localDeaths += 1;
      this.incrementFactionScore(attackerFaction, 1);
      this.respawnCountdown = 3.2;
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

    const objectives: ObjectiveMarker[] = this.isMultiplayer
      ? this.netClient?.objectives ?? []
      : this.soloZones.map((z) => ({
          id: z.id,
          label: z.label,
          x: z.x,
          y: z.y,
          z: z.z,
          owner: z.owner,
          captureProgress: z.progress,
        }));

    const minimapEntities = this.isMultiplayer
      ? this.netClient?.getRemoteMinimapEntities(this.activeMode) ?? []
      : this.aiSystem?.getMinimapEntities() ?? [];

    const squadCounts = this.aiSystem
      ? this.aiSystem.getSquadAliveCounts()
      : { alliesAlive: 0, enemiesAlive: 0 };

    const scoreboard: ScoreboardRow[] =
      this.isMultiplayer && this.netClient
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

    return {
      screen: this.screenState,
      pointerLocked: this.pointerLocked,
      mode: this.activeMode,
      mapName: this.mapDef.name,
      playerFaction: this.playerFaction,
      health: this.health,
      maxHealth: this.maxHealth,
      stamina: Math.round(this.player.stamina),
      isReloading: st.isReloading,
      reloadProgress: this.weapons.reloadProgress,
      isAds: (this.viewModel?.adsBlend ?? 0) > 0.55,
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
      regionName: sampleRegionName(this.player.feetPos.x, this.player.feetPos.z),
      compassDeg: Math.round((((-THREE.MathUtils.radToDeg(this.fpCamera.yaw)) % 360) + 360) % 360),
      squadRoles: this.aiSystem ? this.aiSystem.getFriendlySquadRoles() : [],
      tatmadawScore: this.isMultiplayer
        ? (this.netClient?.tatmadawScore ?? 0)
        : this.tatmadawScore,
      eaoScore: this.isMultiplayer ? (this.netClient?.eaoScore ?? 0) : this.eaoScore,
      alliesAlive: squadCounts.alliesAlive + (this.health > 0 ? 1 : 0),
      enemiesAlive: squadCounts.enemiesAlive,
      scoreLimit: this.isMultiplayer ? (this.netClient?.scoreLimit ?? 50) : this.scoreLimit,
      matchTimerSec: Math.ceil(
        this.isMultiplayer ? (this.netClient?.timerSec ?? 480) : this.matchTimerSec
      ),
      fps: this.currentFps,
      pingMs: this.isMultiplayer ? (this.netClient?.pingMs ?? 12) : 0,
      isMultiplayerConnected: this.isMultiplayer && (this.netClient?.connected ?? false),
      respawnCountdownSec: Number(this.respawnCountdown.toFixed(1)),
      winnerText: this.winnerText,
      scoreboard,
      damageIndicators: this.damageIndicators.filter((d) => now - d.timestamp < 1300),
      rangeAccuracyPct: accuracy,
      rangeTargetsHit: this.rangeTargetsHit,
    };
  }
}

export const gameEngineSingleton = new GameEngine();
