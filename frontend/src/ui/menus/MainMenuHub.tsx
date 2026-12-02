import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Award,
  Download,
  Eye,
  Flag,
  Globe,
  Radio,
  RotateCw,
  Settings,
  ShieldAlert,
  Sliders,
  Smartphone,
  Swords,
  UserCheck,
  Users,
} from 'lucide-react';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { QUALITY_PROFILES } from '../../engine/core/QualityManager';
import { missionUiController } from '../../engine/mission/MissionUIController';
import { ALL_WEAPON_IDS, WEAPON_REGISTRY } from '../../engine/weapons/WeaponRegistry';
import { weaponStudioService } from '../../engine/renderer/WeaponStudioRenderer';
import { LANGUAGE_MODE_OPTIONS, tText } from '../../i18n/localization';
import { usePwaInstall } from '../../services/usePwaInstall';
import { lobbyStore, useHudTelemetry, useLobbyState } from '../../store/useGameStore';
import { MissionBriefingPanel } from '../missions/MissionBriefingPanel';
import { WorldMapPanel } from '../world/WorldMapPanel';
import { PrivateMultiplayerPanel } from './PrivateMultiplayerPanel';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Modal,
  ProgressBar,
} from '../primitives/Atoms';
import {
  MULTIPLAYER_MAP_SPECS,
  type MultiplayerMapId,
} from '../../../../shared/multiplayerTypes';
import type {
  BagoActivityMode,
  FactionId,
  GameModeId,
  GameSettings,
  GraphicsPreset,
  LanguageMode,
  SoldierRole,
  TouchControlsMode,
  WeaponId,
} from '../../contracts/game.contracts';
import type { LeaderboardEntryDto } from '../../services/apiClient';

type MenuTab =
  | 'CAMPAIGN'
  | 'WORLD_MAP'
  | 'DEPLOY'
  | 'ARMORY'
  | 'MULTIPLAYER'
  | 'LEADERBOARDS'
  | 'OPERATOR';
type ArmoryFilter =
  | 'ALL'
  | 'ASSAULT RIFLE'
  | 'LIGHT MACHINE GUN'
  | 'SNIPER RIFLE'
  | 'CQB'
  | 'SIDEARM'
  | 'HEAVY LAUNCHER';

const FACTIONS: ReadonlyArray<{
  id: FactionId;
  title: string;
  titleMm: string;
  subtitle: string;
  uniform: string;
  roles: string;
}> = [
  {
    id: 'TATMADAW',
    title: 'MYANMAR ARMY',
    titleMm: 'မြန်မာ့တပ်မတော်',
    subtitle: 'Fictionalized Standard Infantry Battalion',
    uniform: 'Burma Woodland & Olive Uniform • Myanmar Flag Patch • PASGT Helmet',
    roles: 'Rifleman • Heavy RPG • Squad Leader • Support MG',
  },
  {
    id: 'EAO',
    title: 'EAO FORCES',
    titleMm: 'EAO တပ်ဖွဲ့',
    subtitle: 'Fictionalized Jungle Armed Organization & UAV Air-Wing',
    uniform: 'Tiger-Stripe Jungle Camo • FPV Air-Force Flight Visor • Coyote MOLLE & War-Face',
    roles: 'Rifleman • Air Force UAV • Heavy RPG • Comms Leader • PKM Support',
  },
];

const SOLO_MODES: ReadonlyArray<{ id: GameModeId; title: string; subtitle: string; badge: string }> = [
  {
    id: 'BAGO_OPEN_WORLD',
    title: 'EASTERN BAGO OPEN-WORLD • FREE ROAM / မြို့ပတ် / ကင်းထောက်',
    subtitle:
      'Explore the real 2160m × 1640m Eastern Bago GIS city freely (စိတ်ကြိုက်သွားလာနိုင်), run City Patrol (မြို့ပတ်) or Tactical Recon (ကင်းထောက်), and drive 6×6 Trucks (8 seats) & Ford Raptor Cars (6 seats) carrying your teammates!',
    badge: '2160M BAGO GIS • TRUCKS & CARS • SQUAD',
  },
  {
    id: 'TDM',
    title: '50v50 TEAM DEATHMATCH (FIRST TO 100 KILLS)',
    subtitle:
      'Staggered 10-soldier reinforcement waves escalating up to 50 vs 50 across Bago Yoma Valley. Fallen soldiers respawn after 5 seconds — first team to 100 kills wins!',
    badge: '50v50 • 10v10 WAVES • 5s RESPAWN • 100 KILLS',
  },
  {
    id: 'SOLO_SKIRMISH',
    title: '20v20 FOREST VALLEY PLATOON WARFARE (PERMADEATH)',
    subtitle:
      'Lead 19 allied 3D soldiers against a 20-soldier rival platoon. Fallen soldiers NEVER revive — eliminate all hostiles to win.',
    badge: '40 SOLDIERS • NO REVIVE',
  },
  {
    id: 'DOMINATION',
    title: '20v20 SECTOR DOMINATION (VILLAGE / BRIDGE / CAMP)',
    subtitle:
      'Full Myanmar Army vs EAO platoons battle for Village [A], Bridge [B] & Camp [C] with permanent casualties.',
    badge: '20v20 PERMADEATH',
  },
  {
    id: 'OPEN_WORLD',
    title: '7-REGION OPEN-WORLD RECON & DRIVE (FORD RAPTOR 4×4)',
    subtitle:
      'Explore all 7 interconnected Southeast Asian regions across 1080m × 1080m terrain driving the Ford F-150 Raptor 4×4 with [E] enter/exit and [V] camera toggle.',
    badge: '1080M • 7 REGIONS • FORD RAPTOR',
  },
  {
    id: 'PRACTICE_RANGE',
    title: 'JUNGLE LIVE-FIRE & 20-WEAPON / DRONE TEST RANGE',
    subtitle:
      'Test all 20 weapons, Bomber Drone [X], RPG-7 & Carl Gustaf vehicle explosions, and press [0] to cycle.',
    badge: 'LIVE FIRE',
  },
];

const WeaponInspectorViewport: React.FC<{ readonly weaponId: WeaponId }> = ({ weaponId }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<{ setWeapon: (id: WeaponId) => void; dispose: () => void } | null>(
    null
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctrl = weaponStudioService.mountInteractiveInspector(
      canvas,
      weaponId,
      gameEngineSingleton.assets
    );
    controllerRef.current = ctrl;
    return () => {
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setWeapon(weaponId);
  }, [weaponId]);

  return (
    <div className="relative w-full h-56 rounded-sm overflow-hidden bg-bg-elevated border border-surface-border cursor-grab active:cursor-grabbing">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="absolute bottom-2 inset-x-3 flex items-center justify-between pointer-events-none font-mono text-2xs text-text-muted">
        <span className="inline-flex items-center gap-1 text-accent">
          <RotateCw className="w-3 h-3" /> DRAG TO ORBIT 360°
        </span>
        <span>SCROLL TO ZOOM</span>
      </div>
    </div>
  );
};

const SoldierInspectorViewport: React.FC<{
  readonly faction: FactionId;
  readonly role: SoldierRole;
  readonly walking: boolean;
  readonly engineReady: boolean;
}> = ({ faction, role, walking, engineReady }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctrlRef = useRef<{
    setSoldier: (f: FactionId, r: SoldierRole) => void;
    setWalking: (w: boolean) => void;
    dispose: () => void;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctrl = weaponStudioService.mountInteractiveSoldierInspector(
      canvas,
      faction,
      role,
      gameEngineSingleton.assets
    );
    ctrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      ctrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    ctrlRef.current?.setSoldier(faction, role);
  }, [faction, role, engineReady]);

  useEffect(() => {
    ctrlRef.current?.setWalking(walking);
  }, [walking]);

  return (
    <div className="relative w-full h-80 rounded-sm overflow-hidden bg-bg-elevated border border-surface-border cursor-grab active:cursor-grabbing">
      <canvas ref={canvasRef} className="w-full h-full block" />
      {!engineReady && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg-elevated/80 font-mono text-xs text-text-muted animate-pulse">
          COMPILING 3D HUMAN RIG...
        </div>
      )}
      <div className="absolute bottom-2 inset-x-3 flex items-center justify-between pointer-events-none font-mono text-2xs text-text-muted">
        <span className="inline-flex items-center gap-1 text-accent">
          <RotateCw className="w-3 h-3" /> DRAG TO ROTATE 3D SOLDIER
        </span>
        <span>SCROLL ZOOM</span>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<{
  readonly open: boolean;
  readonly onClose: () => void;
}> = ({ open, onClose }) => {
  const [draft, setDraft] = useState<GameSettings>(gameEngineSingleton.settings);

  useEffect(() => {
    if (open) setDraft(gameEngineSingleton.settings);
  }, [open]);

  const apply = (patch: Partial<GameSettings>): void => {
    void gameEngineSingleton.audio.unlockAndInit();
    const next = { ...draft, ...patch };
    setDraft(next);
    gameEngineSingleton.updateSettings(next);
  };

  return (
    <Modal
      open={open}
      title={tText(
        'LANGUAGE, GRAPHICS & TACTICAL AUDIO SETTINGS',
        'ဘာသာစကား၊ ရုပ်ထွက်နှင့် အသံချိန်ညှိချက်',
        draft.language
      )}
      onClose={onClose}
      size="lg"
    >
      <div className="space-y-4">
        <div>
          <label className="block font-mono text-xs text-accent font-semibold mb-2 font-myanmar">
            {tText(
              'INTERFACE & TACTICAL SUBTITLE LANGUAGE',
              'ဘာသာစကား ရွေးချယ်မှု (ENGLISH / မြန်မာ)',
              draft.language
            )}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {LANGUAGE_MODE_OPTIONS.map((opt) => (
              <Button
                key={opt.id}
                variant={draft.language === opt.id ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => apply({ language: opt.id })}
              >
                <Globe className="w-3.5 h-3.5" />
                <span className="font-myanmar">{opt.label}</span>
              </Button>
            ))}
          </div>
        </div>

        <div>
          <label className="block font-mono text-xs text-accent font-semibold mb-2 font-myanmar">
            {tText(
              'MOBILE MULTI-TOUCH JOYSTICK & BUTTONS',
              'ဖုန်း မျက်နှာပြင် ထိန်းချုပ်ခလုတ်များ (TOUCH CONTROLS)',
              draft.language
            )}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'AUTO' as TouchControlsMode, label: 'AUTO (PHONE)' },
                { id: 'ON' as TouchControlsMode, label: 'ALWAYS ON' },
                { id: 'OFF' as TouchControlsMode, label: 'DESKTOP ONLY' },
              ] as const
            ).map((opt) => (
              <Button
                key={opt.id}
                variant={draft.touchControls === opt.id ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => apply({ touchControls: opt.id })}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>

        <div>
          <label className="block font-mono text-xs text-text-secondary mb-2">
            GRAPHICS QUALITY PRESET (FOLIAGE DENSITY, SHADOWS, RIVER SHADER, HDR BLOOM)
          </label>
          <div className="grid grid-cols-4 gap-2">
            {(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as const).map((preset: GraphicsPreset) => (
              <Button
                key={preset}
                variant={draft.graphicsPreset === preset ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => apply({ graphicsPreset: preset })}
              >
                {preset}
              </Button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-surface-elevated px-3 py-1.5 font-mono text-[11px] text-text-muted">
            <span>
              SPEC: {QUALITY_PROFILES[draft.graphicsPreset].shadowsEnabled ? `SHADOWS ${QUALITY_PROFILES[draft.graphicsPreset].shadowMapSize}px` : 'SHADOWS OFF'} | AO {QUALITY_PROFILES[draft.graphicsPreset].aoStrength > 0 ? 'ON' : 'LOW'} | VEG {Math.round(QUALITY_PROFILES[draft.graphicsPreset].vegetationDensityMultiplier * 100)}%
            </span>
            <div className="flex items-center gap-3 text-text-secondary">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.ambientOcclusion !== false}
                  onChange={(e) => apply({ ambientOcclusion: e.target.checked })}
                  className="accent-accent"
                />
                AO
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.weatherEffects !== false}
                  onChange={(e) => apply({ weatherEffects: e.target.checked })}
                  className="accent-accent"
                />
                RAIN/MIST
              </label>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-mono text-xs text-text-secondary mb-1">
              FIELD OF VIEW: {draft.fov}°
            </label>
            <input
              type="range"
              min={65}
              max={110}
              value={draft.fov}
              onChange={(e) => apply({ fov: Number(e.target.value) })}
              className="w-full accent-accent"
            />
          </div>
          <div>
            <label className="block font-mono text-xs text-text-secondary mb-1">
              MOUSE SENSITIVITY: {draft.mouseSensitivity.toFixed(2)}
            </label>
            <input
              type="range"
              min={0.1}
              max={3.0}
              step={0.05}
              value={draft.mouseSensitivity}
              onChange={(e) => apply({ mouseSensitivity: Number(e.target.value) })}
              className="w-full accent-accent"
            />
          </div>
          <div>
            <label className="block font-mono text-xs text-text-secondary mb-1">
              ADS SENSITIVITY: {draft.adsSensitivityMultiplier.toFixed(2)}x
            </label>
            <input
              type="range"
              min={0.2}
              max={1.2}
              step={0.05}
              value={draft.adsSensitivityMultiplier}
              onChange={(e) => apply({ adsSensitivityMultiplier: Number(e.target.value) })}
              className="w-full accent-accent"
            />
          </div>
        </div>

        {/* Tactical Audio Mixer (Soldier Spoken Voice Removed — Text Captions Preserved) */}
        <div className="pt-3 border-t border-surface-border space-y-3">
          <div className="font-mono text-xs text-accent font-semibold font-myanmar">
            {tText(
              'TACTICAL AUDIO MIXER (MUSIC, WEAPON SFX & RADIO CLICK)',
              'စစ်မြေပြင် အသံထိန်းချုပ်စနစ် (စစ်သည်အသံ ပိတ်ထားပြီး စာတန်းထိုး စနစ်သုံးထားသည်)',
              draft.language
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-mono text-2xs text-text-secondary mb-1">
                MASTER VOLUME: {Math.round(draft.masterVolume * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draft.masterVolume}
                onChange={(e) => apply({ masterVolume: Number(e.target.value) })}
                className="w-full accent-accent"
              />
            </div>

            <div>
              <label className="block font-mono text-2xs text-text-secondary mb-1">
                CINEMATIC MUSIC VOLUME: {Math.round(draft.musicVolume * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draft.musicVolume}
                onChange={(e) => apply({ musicVolume: Number(e.target.value) })}
                className="w-full accent-accent"
              />
            </div>

            <div>
              <label className="block font-mono text-2xs text-text-secondary mb-1">
                VHF RADIO PTT CLICK VOLUME: {Math.round(draft.radioVolume * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draft.radioVolume}
                onChange={(e) => apply({ radioVolume: Number(e.target.value) })}
                className="w-full accent-accent"
              />
            </div>

            <div>
              <label className="block font-mono text-2xs text-text-secondary mb-1">
                WEAPON & EXPLOSION SFX VOLUME: {Math.round(draft.weaponVolume * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draft.weaponVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  apply({ weaponVolume: v, sfxVolume: v });
                }}
                className="w-full accent-accent"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-mono text-2xs text-text-secondary mb-1">
                RAINFOREST ENVIRONMENT VOLUME: {Math.round(draft.environmentVolume * 100)}%
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={draft.environmentVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  apply({ environmentVolume: v, ambienceVolume: v });
                }}
                className="w-full accent-accent"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-surface-border">
          <label className="inline-flex items-center gap-2 text-xs font-mono text-radio cursor-pointer font-myanmar">
            <input
              type="checkbox"
              checked={draft.subtitlesEnabled}
              onChange={(e) => apply({ subtitlesEnabled: e.target.checked })}
            />
            {tText(
              'TACTICAL SQUAD & RADIO TEXT',
              'တပ်စိတ်နှင့် ဆက်သွယ်ရေး စာတန်းထိုး',
              draft.language
            )}
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-mono text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={draft.invertY}
              onChange={(e) => apply({ invertY: e.target.checked })}
            />
            INVERT VERTICAL LOOK
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-mono text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={draft.showFps}
              onChange={(e) => apply({ showFps: e.target.checked })}
            />
            DISPLAY TELEMETRY FPS
          </label>
        </div>
      </div>
    </Modal>
  );
};

export const MainMenuHub: React.FC = () => {
  const hud = useHudTelemetry();
  const lobby = useLobbyState();
  const pwa = usePwaInstall();
  const [iosTipOpen, setIosTipOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<MenuTab>('CAMPAIGN');

  useEffect(() => {
    if (hud.screen !== 'MAIN_MENU') return;
    if (activeTab === 'CAMPAIGN') {
      gameEngineSingleton.audio.missionAudio.onEnterMissionBriefing();
    } else {
      gameEngineSingleton.audio.missionAudio.onEnterMainMenu();
    }
  }, [activeTab, hud.screen]);
  const [armoryFilter, setArmoryFilter] = useState<ArmoryFilter>('ALL');
  const [inspectedWeaponId, setInspectedWeaponId] = useState<WeaponId>('rpg7_launcher');
  const [selectedFaction, setSelectedFaction] = useState<FactionId>(
    gameEngineSingleton.playerFaction
  );
  const [previewRole, setPreviewRole] = useState<SoldierRole>('RIFLEMAN');
  const [previewWalking, setPreviewWalking] = useState(false);
  const [selectedSoloMode, setSelectedSoloMode] = useState<GameModeId>('BAGO_OPEN_WORLD');
  const [selectedBagoActivity, setSelectedBagoActivity] = useState<BagoActivityMode>(
    gameEngineSingleton.getSelectedBagoActivity()
  );
  const [selectedSoloArena, setSelectedSoloArena] = useState<MultiplayerMapId>('bago_east');
  const [selectedPrimary, setSelectedPrimary] = useState<WeaponId>(
    gameEngineSingleton.primaryLoadout
  );
  const [selectedSecondary, setSelectedSecondary] = useState<WeaponId>(
    gameEngineSingleton.secondaryLoadout
  );
  const [selectedHeavy, setSelectedHeavy] = useState<WeaponId>(
    gameEngineSingleton.heavyLoadout
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER'>('REGISTER');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [callsign, setCallsign] = useState('');

  useEffect(() => {
    if (activeTab === 'CAMPAIGN') {
      void missionUiController.progressTracker.syncFromBackendIfAuthenticated();
    }
    if (activeTab === 'MULTIPLAYER') {
      void lobbyStore.refreshPrivateMpStats();
    }
    if (activeTab === 'LEADERBOARDS') void lobbyStore.refreshLeaderboards();
  }, [activeTab, lobby.authStatus]);

  if (hud.screen !== 'MAIN_MENU') return null;

  const chooseFaction = (faction: FactionId): void => {
    setSelectedFaction(faction);
    if (faction === 'TATMADAW' && previewRole === 'AIR_FORCE') {
      setPreviewRole('RIFLEMAN');
    }
    gameEngineSingleton.setPlayerFaction(faction);
  };

  const selectLoadoutWeapons = (
    primary: WeaponId,
    secondary: WeaponId,
    heavy: WeaponId = selectedHeavy
  ): void => {
    setSelectedPrimary(primary);
    setSelectedSecondary(secondary);
    setSelectedHeavy(heavy);
    gameEngineSingleton.setLoadout(primary, secondary, heavy);
  };

  const equipWeaponToSlot = (wId: WeaponId): void => {
    const w = WEAPON_REGISTRY[wId];
    if (w.category === 'HEAVY LAUNCHER') {
      selectLoadoutWeapons(selectedPrimary, selectedSecondary, wId);
    } else if (w.category === 'SIDEARM') {
      selectLoadoutWeapons(selectedPrimary, wId, selectedHeavy);
    } else {
      selectLoadoutWeapons(wId, selectedSecondary, selectedHeavy);
    }
  };

  const filteredWeaponIds = ALL_WEAPON_IDS.filter((wId) => {
    if (armoryFilter === 'ALL') return true;
    const cat = WEAPON_REGISTRY[wId].category;
    if (armoryFilter === 'CQB') return cat === 'SUBMACHINE GUN' || cat === 'SHOTGUN';
    return cat === armoryFilter;
  });

  const inspectedWeapon = WEAPON_REGISTRY[inspectedWeaponId];
  const inspectedAccuracyScore = Math.round(
    Math.max(18, Math.min(99, (1 - inspectedWeapon.adsSpreadRad * 18) * 100))
  );
  const inspectedRangeScore = Math.round(
    Math.min(100, (inspectedWeapon.effectiveRangeMeters / 165) * 100)
  );
  const inspectedReloadScore = Math.round(
    Math.max(20, Math.min(98, (1 - (inspectedWeapon.reloadDurationSec - 1.2) / 3.0) * 100))
  );

  const lang = hud.language;
  const setLanguageQuick = (nextLang: LanguageMode): void => {
    gameEngineSingleton.updateSettings({
      ...gameEngineSingleton.settings,
      language: nextLang,
    });
  };

  return (
    <div
      className="fixed inset-0 z-30 flex flex-col justify-between p-2 sm:p-4 bg-gradient-to-b from-bg-primary/50 via-transparent to-bg-primary/60 overflow-y-auto"
      style={{ paddingTop: 'max(0.5rem, var(--safe-top))', paddingBottom: 'max(0.5rem, var(--safe-bottom))' }}
    >
      {/* Top Navigation Command Bar */}
      <header className="max-w-[1340px] w-full mx-auto bg-bg-primary/90 backdrop-blur-lg border border-surface-border rounded-sm px-3 sm:px-4 py-2 sm:py-2.5 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 shadow-panel">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-1.5 h-7 sm:h-8 bg-accent rounded-xs shrink-0" />
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <h1 className="font-display text-lg sm:text-xl tracking-widest uppercase text-text-primary leading-none">
                  VANGUARD
                </h1>
                <span className="font-mono text-[11px] sm:text-xs text-accent tracking-wide font-myanmar">
                  {lang === 'MM' ? 'မြန်မာ့သစ်တော စစ်ဆင်ရေး' : 'MYANMAR FOREST WARFARE'}
                </span>
              </div>
              <p className="font-mono text-[10px] text-text-muted mt-0.5 font-myanmar hidden sm:block">
                {lang === 'MM'
                  ? 'ပဲခူးရိုးမ သစ်တောတောင်ကြား • တပ်စိတ်တိုက်ပွဲ'
                  : 'BAGO YOMA VALLEY • 14 PBR WEAPONS • TACTICAL FPS'}
              </p>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="md:hidden shrink-0"
          >
            <Settings className="w-4 h-4" />
          </Button>
        </div>

        <nav className="flex items-center gap-1.5 overflow-x-auto pb-0.5 md:pb-0 md:flex-wrap">
          {(
            [
              {
                id: 'CAMPAIGN',
                label: lang === 'MM' ? 'စစ်ဆင်ရေး' : 'CAMPAIGN',
                icon: Flag,
              },
              {
                id: 'WORLD_MAP',
                label: lang === 'MM' ? 'ကမ္ဘာ့မြေပုံ' : 'WORLD MAP',
                icon: Globe,
              },
              {
                id: 'DEPLOY',
                label: lang === 'MM' ? 'တိုက်ပွဲ' : 'SKIRMISH',
                icon: Swords,
              },
              {
                id: 'ARMORY',
                label: lang === 'MM' ? 'လက်နက်တိုက်' : 'ARMORY',
                icon: Crosshair,
              },
              {
                id: 'MULTIPLAYER',
                label: lang === 'MM' ? 'အွန်လိုင်း' : 'ONLINE',
                icon: Radio,
              },
              {
                id: 'LEADERBOARDS',
                label: lang === 'MM' ? 'အဆင့်ဇယား' : 'RANKS',
                icon: Award,
              },
              {
                id: 'OPERATOR',
                label: lang === 'MM' ? 'စစ်သည်' : 'PROFILE',
                icon: UserCheck,
              },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              variant={activeTab === id ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => setActiveTab(id)}
            >
              <Icon className="w-3.5 h-3.5" /> <span className="font-myanmar">{label}</span>
            </Button>
          ))}

          <div className="h-5 w-px bg-surface-border mx-1 hidden sm:block" />

          {/* Instant Bilingual Language Selector (EN/မြန်မာ | မြန်မာ | EN) */}
          <div className="inline-flex items-center rounded-xs border border-surface-border bg-bg-elevated/95 p-0.5">
            {LANGUAGE_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguageQuick(opt.id)}
                className={`px-2 py-0.5 text-[10px] font-mono font-myanmar rounded-xs transition-colors cursor-pointer ${
                  lang === opt.id
                    ? 'bg-accent text-bg-primary font-bold'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="hidden md:inline-flex"
          >
            <Settings className="w-4 h-4" />
          </Button>

          {!pwa.isStandalone && (pwa.canInstallPrompt || pwa.isIosSafari) && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (pwa.canInstallPrompt) {
                  void pwa.installApp();
                } else {
                  setIosTipOpen((v) => !v);
                }
              }}
            >
              <Download className="w-3.5 h-3.5 text-accent" />
              <span className="font-myanmar">
                {lang === 'MM' ? 'APP ထည့်သွင်းရန်' : 'INSTALL APP'}
              </span>
            </Button>
          )}
        </nav>
      </header>

      {iosTipOpen && (
        <div className="max-w-[1340px] w-full mx-auto mt-2 bg-bg-primary/90 border border-accent/60 rounded-sm px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono text-text-primary font-myanmar">
          <span className="inline-flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-accent shrink-0" />
            {tText(
              'iPhone/iPad: Tap Safari Share button (↑) and select "Add to Home Screen" for fullscreen landscape play.',
              'iPhone တွင် Share (↑) ကိုနှိပ်ပြီး "Add to Home Screen" ရွေး၍ App အဖြစ် အလျားလိုက် ဆော့နိုင်ပါသည်။',
              lang
            )}
          </span>
          <button
            type="button"
            onClick={() => setIosTipOpen(false)}
            className="text-accent font-bold px-2"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Content Panels */}
      <main className="my-auto py-4 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {activeTab === 'CAMPAIGN' && (
          <MissionBriefingPanel
            selectedFaction={selectedFaction}
            onSelectFaction={chooseFaction}
            engineReady={hud.isEngineReady}
          />
        )}

        {activeTab === 'WORLD_MAP' && (
          <WorldMapPanel
            selectedFaction={selectedFaction}
            onStageJourney={() => {
              gameEngineSingleton.setPlayerFaction(selectedFaction);
              gameEngineSingleton.startSoloMatch('OPEN_WORLD');
            }}
          />
        )}

        {activeTab === 'DEPLOY' && (
          <>
            <Card variant="strong" size="lg" className="lg:col-span-5 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h2 className="font-display text-lg uppercase tracking-wider text-accent">
                    1. SELECT FACTION & HUMAN SQUAD
                  </h2>
                  <Badge variant="accent">11-BONE RIGGED HUMANS</Badge>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {FACTIONS.map((f) => {
                    const active = selectedFaction === f.id;
                    const borderClass =
                      f.id === 'TATMADAW'
                        ? active
                          ? 'bg-tatmadaw-muted border-tatmadaw'
                          : 'bg-surface-muted border-surface-border hover:border-tatmadaw'
                        : active
                          ? 'bg-eao-muted border-eao'
                          : 'bg-surface-muted border-surface-border hover:border-eao';
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => chooseFaction(f.id)}
                        className={`text-left p-3 rounded-sm border transition-all ${borderClass}`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`font-display text-base uppercase font-bold font-myanmar ${
                              f.id === 'TATMADAW' ? 'text-tatmadaw' : 'text-eao'
                            }`}
                          >
                            {tText(f.title, f.titleMm, lang)}
                          </span>
                          {active && <Badge variant="accent">ACTIVE</Badge>}
                        </div>
                        <div className="text-xs text-text-primary mt-0.5">{f.subtitle}</div>
                        <div className="text-2xs font-mono text-text-secondary mt-1">{f.roles}</div>
                        <div className="text-2xs font-mono text-text-muted mt-0.5">{f.uniform}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h2 className="font-display text-lg uppercase tracking-wider text-text-primary mb-2">
                  2. SELECT FOREST BATTLEFIELD OPERATION
                </h2>
                <div className="space-y-2">
                  {SOLO_MODES.map((m) => {
                    const selected = selectedSoloMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedSoloMode(m.id)}
                        className={`w-full text-left p-3 rounded-sm border transition-all ${
                          selected
                            ? 'bg-accent-muted border-accent'
                            : 'bg-surface-muted border-surface-border hover:border-text-muted'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="font-display text-base uppercase text-text-primary">
                            {m.title}
                          </span>
                          <Badge variant={selected ? 'accent' : 'neutral'}>{m.badge}</Badge>
                        </div>
                        <p className="text-xs text-text-secondary">{m.subtitle}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedSoloMode === 'BAGO_OPEN_WORLD' && (
                <div className="p-3 rounded-sm bg-surface-muted border border-accent/50 space-y-2">
                  <div className="text-2xs font-mono text-accent font-semibold font-myanmar">
                    {tText(
                      'SELECT EASTERN BAGO ACTIVITY (SWITCHABLE ANYTIME IN-GAME)',
                      'ပဲခူးမြို့ စစ်ဆင်ရေးအမျိုးအစား ရွေးချယ်ရန် (ဂိမ်းအတွင်း အချိန်မရွေး ပြောင်းနိုင်သည်)',
                      lang
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'FREE_ROAM' as const,
                          en: 'FREE ROAM',
                          mm: 'စိတ်ကြိုက်သွားလာ',
                          desc: 'Open city exploration + custom [M] GPS pins',
                        },
                        {
                          id: 'CITY_PATROL' as const,
                          en: 'CITY PATROL',
                          mm: 'မြို့ပတ် ကင်းလှည့်',
                          desc: '7-landmark Bago avenue truck/car patrol loop',
                        },
                        {
                          id: 'RECON' as const,
                          en: 'TACTICAL RECON',
                          mm: 'ကင်းထောက် စစ်ဆင်ရေး',
                          desc: 'Scan 5 Bago intelligence sectors (foot / car / UAV)',
                        },
                      ] as const
                    ).map((act) => {
                      const active = selectedBagoActivity === act.id;
                      return (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => {
                            setSelectedBagoActivity(act.id);
                            gameEngineSingleton.setSelectedBagoActivity(act.id);
                          }}
                          className={`p-2.5 rounded-sm border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-accent-muted border-accent text-text-primary'
                              : 'bg-bg-elevated border-surface-border text-text-secondary hover:border-text-muted'
                          }`}
                        >
                          <div className="font-mono text-xs font-bold text-accent font-myanmar">
                            {tText(act.en, act.mm, lang)}
                          </div>
                          <div className="text-2xs text-text-secondary mt-0.5">{act.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-2xs font-mono text-ally font-myanmar">
                    {tText(
                      'MOTOR POOL READY: 6×6 Troop Trucks (8 Seats) & Ford Raptor 4×4 Cars (6 Seats) • Press [E] Drive & [T] Load/Unload Squad',
                      'ကား/ထရပ် အသင့်ရှိသည် • [E] မောင်းနှင်ရန် • [T] မဟာမိတ်တပ်ဖွဲ့ဝင်များ တင်/ချရန်',
                      lang
                    )}
                  </div>
                </div>
              )}

              {(selectedSoloMode === 'TDM' ||
                selectedSoloMode === 'SOLO_SKIRMISH' ||
                selectedSoloMode === 'DOMINATION') && (
                <div>
                  <div className="text-2xs font-mono text-text-muted mb-1.5 font-myanmar">
                    {tText('SELECT BATTLEFIELD ARENA (360M – 2160M GIS)', 'စစ်မြေပြင်ဇုန် ရွေးချယ်ရန်', lang)}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(['bago_east', 'border_battlefield', 'city_district', 'highland_village', 'sector_zero'] as const).map((mId) => {
                      const spec = MULTIPLAYER_MAP_SPECS[mId];
                      const active = selectedSoloArena === mId;
                      return (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => {
                            setSelectedSoloArena(mId);
                            gameEngineSingleton.setSelectedSoloArenaMap(mId);
                          }}
                          className={`p-2.5 rounded-sm border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-accent-muted border-accent text-text-primary'
                              : 'bg-surface-muted border-surface-border text-text-secondary hover:border-text-muted'
                          }`}
                        >
                          <div className="font-mono text-2xs font-bold font-myanmar truncate">
                            {tText(spec.name, spec.nameMm, lang)}
                          </div>
                          <div className="font-mono text-2xs text-accent mt-0.5">
                            {spec.sizeMetersX ?? spec.sizeMeters}M × {spec.sizeMetersZ ?? spec.sizeMeters}M
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
                <Button
                  variant="primary"
                  size="lg"
                  className="flex-1"
                  loading={!hud.isEngineReady}
                  onClick={() => {
                    if (selectedSoloMode === 'BAGO_OPEN_WORLD') {
                      gameEngineSingleton.startBagoOpenWorld(selectedBagoActivity);
                    } else {
                      gameEngineSingleton.startSoloMatch(selectedSoloMode, selectedSoloArena);
                    }
                  }}
                >
                  {hud.isEngineReady
                    ? selectedSoloMode === 'BAGO_OPEN_WORLD'
                      ? `DEPLOY TO EASTERN BAGO (${selectedFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO'})`
                      : `DEPLOY INTO OPERATION (${selectedFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO'})`
                    : 'LOADING 3D ASSETS...'}
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setActiveTab('ARMORY')}
                >
                  INSPECT 20 WEAPONS
                </Button>
              </div>
            </Card>

            {/* Center 360° Live 3D Rigged Human Soldier Inspector */}
            <Card variant="strong" size="md" className="lg:col-span-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-2xs font-mono text-accent">
                    3D WAR-FACE HUMAN RIG {selectedFaction === 'EAO' ? '• EAO AIR-WING READY' : ''}
                  </div>
                  <h2
                    className={`font-display text-lg uppercase font-bold ${
                      selectedFaction === 'TATMADAW' ? 'text-tatmadaw' : 'text-eao'
                    }`}
                  >
                    {selectedFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO FORCES'} // {previewRole.replace('_', ' ')}
                  </h2>
                </div>
                <Button
                  variant={previewWalking ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setPreviewWalking(!previewWalking)}
                >
                  {previewWalking ? 'WALK GAIT' : 'AIM POSE'}
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  selectedFaction === 'EAO'
                    ? ([
                        { id: 'RIFLEMAN', label: 'RIFLEMAN' },
                        { id: 'AIR_FORCE', label: 'AIR FORCE' },
                        { id: 'HEAVY', label: 'HEAVY RPG' },
                        { id: 'SQUAD_LEADER', label: 'LEADER' },
                        { id: 'SUPPORT', label: 'SUPPORT' },
                      ] as const)
                    : ([
                        { id: 'RIFLEMAN', label: 'RIFLEMAN' },
                        { id: 'HEAVY', label: 'HEAVY RPG' },
                        { id: 'SQUAD_LEADER', label: 'LEADER' },
                        { id: 'SUPPORT', label: 'SUPPORT' },
                      ] as const)
                ).map((r) => (
                  <Button
                    key={r.id}
                    variant={previewRole === r.id ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setPreviewRole(r.id)}
                  >
                    {r.label}
                  </Button>
                ))}
              </div>

              <SoldierInspectorViewport
                faction={selectedFaction}
                role={selectedFaction === 'TATMADAW' && previewRole === 'AIR_FORCE' ? 'RIFLEMAN' : previewRole}
                walking={previewWalking}
                engineReady={hud.isEngineReady}
              />
            </Card>

            <Card variant="glass" size="md" className="lg:col-span-3 space-y-3.5">
              <div>
                <div className="text-2xs font-mono text-text-muted">ACTIVE COMBAT LOADOUT</div>
                <div
                  className={`font-display text-xl font-bold ${
                    selectedFaction === 'TATMADAW' ? 'text-tatmadaw' : 'text-eao'
                  }`}
                >
                  {selectedFaction === 'TATMADAW'
                    ? 'MYANMAR ARMY SQUAD'
                    : 'EAO JUNGLE & UAV SQUAD'}
                </div>
                <div className="font-mono text-xs text-text-secondary mt-0.5 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>
                    {selectedFaction === 'EAO'
                      ? 'Leader • Air Force UAV • Rifleman • Heavy • Support'
                      : 'Leader • Rifleman • Heavy • Support'}
                  </span>
                </div>
              </div>

              <div className="border-t border-surface-border pt-2.5 space-y-2">
                {(
                  [
                    { slotLabel: '[1] PRIMARY RIFLE / MG', id: selectedPrimary, tone: 'text-accent' },
                    { slotLabel: '[2] TACTICAL SIDEARM', id: selectedSecondary, tone: 'text-ally' },
                    { slotLabel: '[3] HEAVY LAUNCHER', id: selectedHeavy, tone: 'text-hostile' },
                  ] as const
                ).map((slot) => {
                  const cfg = WEAPON_REGISTRY[slot.id];
                  const photo = weaponStudioService.getWeaponPhotograph(
                    slot.id,
                    gameEngineSingleton.assets
                  );
                  return (
                    <div
                      key={slot.slotLabel}
                      className="p-2 bg-surface-muted rounded-xs border border-surface-border flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className={`text-2xs font-mono ${slot.tone}`}>{slot.slotLabel}</div>
                        <div className="font-display text-base truncate">{cfg.name}</div>
                        <div className="font-mono text-2xs text-text-muted">{cfg.caliber}</div>
                      </div>
                      {photo ? (
                        <img
                          src={photo}
                          alt={cfg.name}
                          className="w-28 h-12 object-contain rounded-xs bg-bg-elevated border border-surface-border shrink-0"
                        />
                      ) : (
                        <div className="w-28 h-12 rounded-xs bg-bg-elevated animate-pulse shrink-0" />
                      )}
                    </div>
                  );
                })}

                <div className="p-2 bg-hostile-muted/45 rounded-xs border border-hostile/60 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-2xs font-mono text-hostile font-bold">
                      [4] 120MM ARTILLERY MORTAR
                    </div>
                    <div className="font-display text-base truncate font-myanmar">
                      {tText('120MM HEAVY MORTAR', '၁၂၀ မမ လက်နက်ကြီး', lang)}
                    </div>
                    <div className="font-mono text-2xs text-text-secondary">
                      6 SALVOS (3× 120MM HE) • DIRECT &amp; [M] MAP PIN
                    </div>
                  </div>
                  <Badge variant="hostile" size="sm">
                    120MM
                  </Badge>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => setActiveTab('ARMORY')}
                >
                  <Sliders className="w-3.5 h-3.5" /> OPEN PHOTOGRAPHIC ARMORY & 3D INSPECTOR
                </Button>
              </div>
            </Card>
          </>
        )}

        {activeTab === 'ARMORY' && (
          <div className="lg:col-span-12 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 7 Columns: Category Tabs + Studio Photographic Weapon Cards */}
            <Card variant="strong" size="lg" className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl uppercase">
                    20-WEAPON & UAV PHOTOGRAPHIC ARMORY
                  </h2>
                  <p className="text-xs text-text-secondary">
                    Every firearm, heavy launcher & bomber drone is studio-rendered from its exact 3D PBR model. Click any card to inspect in 360°.
                  </p>
                </div>
                <Badge variant="accent">
                  {lobby.profile ? `${lobby.profile.credits} CR` : 'ALL UNLOCKED IN SOLO'}
                </Badge>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'ALL', label: 'ALL (20)' },
                    { id: 'ASSAULT RIFLE', label: 'ASSAULT RIFLES' },
                    { id: 'LIGHT MACHINE GUN', label: 'MACHINE GUNS' },
                    { id: 'SNIPER RIFLE', label: 'SNIPER / DMR' },
                    { id: 'CQB', label: 'SMG & SHOTGUN' },
                    { id: 'SIDEARM', label: 'PISTOLS' },
                    { id: 'HEAVY LAUNCHER', label: 'LAUNCHERS' },
                  ] as const
                ).map((tab) => (
                  <Button
                    key={tab.id}
                    variant={armoryFilter === tab.id ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setArmoryFilter(tab.id)}
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[58vh] overflow-y-auto pr-1">
                {filteredWeaponIds.map((wId) => {
                  const w = WEAPON_REGISTRY[wId];
                  const photo = weaponStudioService.getWeaponPhotograph(
                    wId,
                    gameEngineSingleton.assets
                  );
                  const isHeavy = w.category === 'HEAVY LAUNCHER';
                  const isSidearm = w.category === 'SIDEARM';
                  const equipped =
                    selectedPrimary === wId ||
                    selectedSecondary === wId ||
                    selectedHeavy === wId;
                  const inspected = inspectedWeaponId === wId;
                  const unlocked =
                    !lobby.profile ||
                    lobby.profile.unlocked_weapons.includes(wId) ||
                    w.unlockCostCredits === 0;

                  return (
                    <div
                      key={wId}
                      onClick={() => setInspectedWeaponId(wId)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setInspectedWeaponId(wId);
                      }}
                      className={`p-3 rounded-sm border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                        inspected
                          ? 'bg-surface-strong border-accent shadow-glow'
                          : equipped
                            ? 'bg-surface-muted border-ally'
                            : 'bg-surface-muted border-surface-border hover:border-text-muted'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <Badge variant={isHeavy ? 'hostile' : equipped ? 'ally' : 'neutral'}>
                            {w.category}
                          </Badge>
                          <span className="font-mono text-2xs text-text-muted">{w.caliber}</span>
                        </div>

                        {/* Dedicated Studio PBR Photograph of this Exact Weapon */}
                        <div className="relative w-full aspect-[21/9] rounded-xs overflow-hidden bg-bg-elevated border border-surface-border mb-2 flex items-center justify-center">
                          {photo ? (
                            <img
                              src={photo}
                              alt={w.name}
                              className="w-full h-full object-contain transition-transform duration-200 hover:scale-105"
                            />
                          ) : (
                            <div className="w-full h-full animate-pulse bg-surface-muted flex items-center justify-center font-mono text-2xs text-text-muted">
                              RENDERING STUDIO PBR...
                            </div>
                          )}
                          {equipped && (
                            <span className="absolute top-1.5 right-1.5">
                              <Badge variant="accent">EQUIPPED</Badge>
                            </span>
                          )}
                        </div>

                        <div className="flex items-baseline justify-between">
                          <h3 className="font-display text-base text-text-primary">{w.name}</h3>
                          <span className="font-mono text-2xs text-accent">
                            {w.fireModes.join('/')}
                          </span>
                        </div>

                        <div className="grid grid-cols-4 gap-1 mt-1.5 pt-1.5 border-t border-surface-border font-mono text-2xs text-text-secondary">
                          <div>DMG {w.pellets > 1 ? `${w.damage}x${w.pellets}` : w.damage}</div>
                          <div>RPM {w.rpm}</div>
                          <div>RNG {w.effectiveRangeMeters}m</div>
                          <div>RLD {w.reloadDurationSec}s</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {unlocked ? (
                          <Button
                            variant={equipped ? 'primary' : 'secondary'}
                            size="sm"
                            className="flex-1"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectedWeaponId(wId);
                              equipWeaponToSlot(wId);
                            }}
                          >
                            {equipped
                              ? 'EQUIPPED'
                              : isHeavy
                                ? 'EQUIP [3] LAUNCHER'
                                : isSidearm
                                  ? 'EQUIP [2] SIDEARM'
                                  : 'EQUIP [1] PRIMARY'}
                          </Button>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            className="flex-1"
                            onClick={(e) => {
                              e.stopPropagation();
                              void lobbyStore.unlockWeapon(wId);
                            }}
                          >
                            UNLOCK ({w.unlockCostCredits} CR)
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Right 5 Columns: Live Interactive 360° 3D Weapon Inspection Studio */}
            <Card variant="strong" size="lg" className="lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-mono text-2xs text-accent inline-flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5" /> 3D WEAPON STUDIO INSPECTOR
                  </div>
                  <h3 className="font-display text-2xl text-text-primary uppercase">
                    {inspectedWeapon.name}
                  </h3>
                </div>
                <Badge variant={inspectedWeapon.isRocketLauncher ? 'hostile' : 'accent'}>
                  {inspectedWeapon.caliber}
                </Badge>
              </div>

              <WeaponInspectorViewport weaponId={inspectedWeaponId} />

              <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xs bg-surface-muted border border-surface-border font-mono text-2xs">
                <div>
                  <div className="text-text-muted">CATEGORY</div>
                  <div className="text-text-primary font-semibold">{inspectedWeapon.category}</div>
                </div>
                <div>
                  <div className="text-text-muted">CAPACITY</div>
                  <div className="text-text-primary font-semibold">
                    {inspectedWeapon.magazineSize} / {inspectedWeapon.maxReserveAmmo} RDS
                  </div>
                </div>
                <div>
                  <div className="text-text-muted">FIRE MODES</div>
                  <div className="text-accent font-semibold">
                    {inspectedWeapon.fireModes.join(' • ')}
                  </div>
                </div>
              </div>

              <div className="space-y-2 font-mono text-2xs">
                <div>
                  <div className="flex justify-between text-text-secondary mb-0.5">
                    <span>
                      {inspectedWeapon.splashRadiusMeters
                        ? `EXPLOSIVE BLAST (${inspectedWeapon.splashRadiusMeters}m RADIUS)`
                        : 'TERMINAL DAMAGE'}
                    </span>
                    <span>
                      {inspectedWeapon.pellets > 1
                        ? `${inspectedWeapon.damage} × ${inspectedWeapon.pellets}`
                        : inspectedWeapon.damage}
                    </span>
                  </div>
                  <ProgressBar
                    value={Math.min(100, inspectedWeapon.damage * inspectedWeapon.pellets * 0.65)}
                    variant={inspectedWeapon.isRocketLauncher ? 'hostile' : 'accent'}
                    size="sm"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-text-secondary mb-0.5">
                    <span>CYCLIC FIRE RATE</span>
                    <span>{inspectedWeapon.rpm} RPM</span>
                  </div>
                  <ProgressBar
                    value={Math.min(100, (inspectedWeapon.rpm / 950) * 100)}
                    variant="ally"
                    size="sm"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-text-secondary mb-0.5">
                    <span>OPTICAL / ADS PRECISION</span>
                    <span>{inspectedAccuracyScore}%</span>
                  </div>
                  <ProgressBar value={inspectedAccuracyScore} variant="success" size="sm" />
                </div>

                <div>
                  <div className="flex justify-between text-text-secondary mb-0.5">
                    <span>EFFECTIVE COMBAT RANGE</span>
                    <span>{inspectedWeapon.effectiveRangeMeters}m</span>
                  </div>
                  <ProgressBar value={inspectedRangeScore} variant="accent" size="sm" />
                </div>

                <div>
                  <div className="flex justify-between text-text-secondary mb-0.5">
                    <span>RELOAD & HANDLING SPEED</span>
                    <span>{inspectedWeapon.reloadDurationSec}s</span>
                  </div>
                  <ProgressBar value={inspectedReloadScore} variant="ally" size="sm" />
                </div>
              </div>

              <Button
                variant="primary"
                size="md"
                className="w-full"
                onClick={() => equipWeaponToSlot(inspectedWeaponId)}
              >
                EQUIP {inspectedWeapon.name} TO LOADOUT
              </Button>
            </Card>
          </div>
        )}

        {activeTab === 'MULTIPLAYER' && (
          <PrivateMultiplayerPanel
            selectedFaction={selectedFaction}
            onSelectFaction={chooseFaction}
            lang={lang}
            engineReady={hud.isEngineReady}
            engineInitError={hud.engineInitError}
          />
        )}

        {activeTab === 'LEADERBOARDS' && (
          <Card variant="strong" size="lg" className="lg:col-span-12 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl uppercase">GLOBAL RANKED LEADERBOARDS</h2>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void lobbyStore.refreshLeaderboards()}
              >
                REFRESH
              </Button>
            </div>
            <DataTable<LeaderboardEntryDto>
              loading={lobby.leaderboardsLoading}
              error={lobby.leaderboardsError}
              emptyMessage="No ranked soldiers recorded yet."
              rows={lobby.leaderboards}
              rowKey={(r) => `${r.rank}_${r.callsign}`}
              columns={[
                { key: 'rank', header: '#', render: (r) => `#${r.rank}` },
                { key: 'callsign', header: 'CALLSIGN', render: (r) => r.callsign },
                { key: 'tier', header: 'TIER', render: (r) => r.rank_tier },
                { key: 'mmr', header: 'MMR', align: 'right', render: (r) => r.mmr },
                { key: 'kills', header: 'KILLS', align: 'right', render: (r) => r.kills },
                { key: 'wins', header: 'WINS', align: 'right', render: (r) => r.wins },
              ]}
            />
          </Card>
        )}

        {activeTab === 'OPERATOR' && (
          <Card variant="strong" size="lg" className="lg:col-span-6 lg:col-start-4 space-y-4">
            <h2 className="font-display text-2xl uppercase">SOLDIER AUTHENTICATION & PROFILE</h2>
            {lobby.profile ? (
              <div className="space-y-3">
                <div className="p-4 bg-surface-muted rounded-sm border border-surface-border space-y-1 font-mono text-xs">
                  <div className="text-base font-display text-accent">
                    CALLSIGN: {lobby.profile.callsign}
                  </div>
                  <div>
                    LEVEL {lobby.profile.level} // XP {lobby.profile.xp} // CREDITS{' '}
                    {lobby.profile.credits} CR
                  </div>
                  <div>
                    RANK: {lobby.profile.rank_tier} ({lobby.profile.mmr} MMR)
                  </div>
                  <div>
                    RECORD: {lobby.profile.kills} K / {lobby.profile.deaths} D /{' '}
                    {lobby.profile.wins} WINS
                  </div>
                </div>
                <Button variant="danger" size="sm" onClick={() => lobbyStore.logout()}>
                  SIGN OUT
                </Button>
              </div>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (authMode === 'REGISTER') {
                    void lobbyStore.registerOperator(username, email, password, callsign);
                  } else {
                    void lobbyStore.loginOperator(username, password);
                  }
                }}
              >
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={authMode === 'REGISTER' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setAuthMode('REGISTER')}
                  >
                    ENLIST NEW SOLDIER
                  </Button>
                  <Button
                    type="button"
                    variant={authMode === 'LOGIN' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setAuthMode('LOGIN')}
                  >
                    SIGN IN
                  </Button>
                </div>

                {lobby.authError && (
                  <div className="p-2.5 bg-hostile-muted border border-hostile text-hostile text-xs rounded-xs flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" /> {lobby.authError}
                  </div>
                )}

                <input
                  required
                  placeholder={authMode === 'LOGIN' ? 'Username or Email' : 'Username (3-24 chars)'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 bg-bg-elevated border border-surface-border rounded-xs text-sm text-text-primary focus:outline-none focus:border-accent"
                />
                {authMode === 'REGISTER' && (
                  <>
                    <input
                      required
                      type="email"
                      placeholder="Email Address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 bg-bg-elevated border border-surface-border rounded-xs text-sm text-text-primary focus:outline-none focus:border-accent"
                    />
                    <input
                      required
                      placeholder="Soldier Callsign (e.g. AUNG-01)"
                      value={callsign}
                      onChange={(e) => setCallsign(e.target.value)}
                      className="w-full px-3 py-2 bg-bg-elevated border border-surface-border rounded-xs text-sm text-text-primary focus:outline-none focus:border-accent"
                    />
                  </>
                )}
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Password (min 8 chars)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-bg-elevated border border-surface-border rounded-xs text-sm text-text-primary focus:outline-none focus:border-accent"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  className="w-full"
                  loading={lobby.authStatus === 'LOADING'}
                >
                  {authMode === 'REGISTER' ? 'ENLIST & SYNC PROFILE' : 'AUTHENTICATE SOLDIER'}
                </Button>
              </form>
            )}
          </Card>
        )}
      </main>

      {/* Bottom Controls Hint Bar */}
      <footer className="max-w-[1340px] w-full mx-auto bg-bg-primary/90 backdrop-blur-md border border-surface-border rounded-sm px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-text-secondary">
        {hud.isTouchActive ? (
          <div className="flex flex-wrap items-center gap-3">
            <span><strong className="text-text-primary">LEFT STICK</strong> Move / Sprint</span>
            <span><strong className="text-text-primary">RIGHT DRAG</strong> Aim</span>
            <span><strong className="text-text-primary">FIRE / ADS</strong> Shoot & Scope</span>
            <span><strong className="text-text-primary">MAP</strong> Full Map</span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span><strong className="text-text-primary">WASD</strong> Move</span>
            <span><strong className="text-text-primary">SHIFT</strong> Sprint</span>
            <span><strong className="text-text-primary">RMB</strong> Aim</span>
            <span><strong className="text-text-primary">R</strong> Reload</span>
            <span><strong className="text-text-primary">1–3</strong> Weapons</span>
            <span><strong className="text-text-primary">X</strong> UAV</span>
            <span><strong className="text-text-primary">M</strong> Map</span>
          </div>
        )}
        <span className="text-accent font-semibold">
          QUALITY: {gameEngineSingleton.settings.graphicsPreset}
        </span>
      </footer>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
