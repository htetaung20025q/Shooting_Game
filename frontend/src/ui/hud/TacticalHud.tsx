import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Compass,
  Crosshair as CrosshairIcon,
  HeartPulse,
  MapPin,
  Maximize,
  Pause,
  RotateCw,
  Shield,
  Skull,
  Star,
  Target,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useHudTelemetry } from '../../store/useGameStore';
import { isGisCityMap } from '../../../../shared/gisMapRegistry';
import { sampleNearestBagoRoadName } from '../../../../shared/bagoRealRoadsAndLakes';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { useMissionUi } from '../../engine/mission/MissionUIController';
import { WEAPON_REGISTRY } from '../../engine/weapons/WeaponRegistry';
import { weaponStudioService } from '../../engine/renderer/WeaponStudioRenderer';
import {
  formatAlertStateLabel,
  formatDifficultyLabel,
  formatSquadCommandLabel,
  tCompact,
  tText,
} from '../../i18n/localization';
import { Badge, Card, DataTable, ProgressBar } from '../primitives/Atoms';
import { FullScreenTacticalMap } from './FullScreenTacticalMap';
import { MinimapCanvas } from './MinimapCanvas';
import { MobileTouchControls } from './MobileTouchControls';
import { RadioSubtitleBanner } from './RadioSubtitleBanner';
import { ScopeOpticOverlay } from './ScopeOpticOverlay';
import type {
  AIAlertState,
  LanguageMode,
  ScoreboardRow,
  SoldierRole,
} from '../../contracts/game.contracts';

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function cardinalFromDeg(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  return dirs[Math.round(deg / 45) % 8];
}

function shortRoleLabel(role: SoldierRole): string {
  switch (role) {
    case 'SQUAD_LEADER':
      return 'LDR';
    case 'AIR_FORCE':
      return 'AIR';
    case 'HEAVY':
      return 'HVY';
    case 'SUPPORT':
      return 'SUP';
    default:
      return 'RFL';
  }
}

function alertDotClass(state: AIAlertState): string {
  switch (state) {
    case 'COMBAT':
      return 'bg-alert-combat animate-pulse';
    case 'ALERT':
      return 'bg-alert-suspicious';
    case 'SEARCHING':
      return 'bg-alert-searching';
    default:
      return 'bg-alert-neutral';
  }
}

function alertBadgeStyle(
  state: AIAlertState,
  lang: LanguageMode
): {
  readonly label: string;
  readonly classes: string;
} {
  const label = formatAlertStateLabel(state, lang);
  switch (state) {
    case 'COMBAT':
      return {
        label,
        classes: 'bg-alert-combat-muted border-alert-combat text-alert-combat animate-pulse',
      };
    case 'ALERT':
      return {
        label,
        classes: 'bg-alert-suspicious-muted border-alert-suspicious text-alert-suspicious',
      };
    case 'SEARCHING':
      return {
        label,
        classes: 'bg-alert-searching-muted border-alert-searching text-alert-searching',
      };
    default:
      return {
        label,
        classes: 'bg-alert-neutral-muted border-alert-neutral text-alert-neutral',
      };
  }
}

export const TacticalHud: React.FC = () => {
  const hud = useHudTelemetry();
  const missionUi = useMissionUi();

  // Mission & Allied panels stay CLIPPED (collapsed) by default for maximum clear vision!
  // Players can peek/toggle anytime via [O] (Mission) or [U] (Allied) or by clicking the edge clips.
  const [missionOpen, setMissionOpen] = useState(false);
  const [alliedOpen, setAlliedOpen] = useState(false);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (gameEngineSingleton.getSnapshot().screen !== 'IN_GAME') return;
      if (e.code === 'KeyO') {
        setMissionOpen((prev) => !prev);
      } else if (e.code === 'KeyU') {
        setAlliedOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (
    hud.screen === 'MAIN_MENU' ||
    hud.screen === 'MISSION_COMPLETE' ||
    hud.screen === 'MISSION_FAILED'
  ) {
    return null;
  }

  const mHud = hud.mode === 'CAMPAIGN_MISSION' ? missionUi.activeHud : null;
  const lang = hud.language;

  const isLowHp = hud.health > 0 && hud.health <= 35;
  const currentBagoRoad =
    hud.mapId === 'bago_east' ? sampleNearestBagoRoadName(hud.playerX, hud.playerZ, 34) : null;
  const scoreboardOpen = gameEngineSingleton.player.input.scoreboardHeld;
  const activeWeaponCfg = WEAPON_REGISTRY[hud.activeWeaponId];
  const activeWeaponPhoto = weaponStudioService.getWeaponPhotograph(
    hud.activeWeaponId,
    gameEngineSingleton.assets
  );

  const completedObjs = mHud ? mHud.objectives.filter((o) => o.status === 'COMPLETED').length : 0;
  const totalObjs = mHud ? mHud.objectives.length : 0;
  const alliesAliveCount = hud.squadRoles.filter((x) => x.alive).length;

  // Only surface active capture zone progress in top-center while actively capturing/contesting
  const activeCaptureZone =
    mHud?.captureZones.find((cz) => !cz.completed && (cz.isContested || cz.progressPct > 0)) ??
    null;

  const scoreboardCols = [
    { key: 'callsign', header: 'SOLDIER', render: (r: ScoreboardRow) => r.callsign },
    {
      key: 'team',
      header: 'FACTION',
      render: (r: ScoreboardRow) => (r.team === 'TATMADAW' ? 'MYANMAR ARMY' : r.team),
    },
    { key: 'kills', header: 'K', align: 'right' as const, render: (r: ScoreboardRow) => r.kills },
    { key: 'deaths', header: 'D', align: 'right' as const, render: (r: ScoreboardRow) => r.deaths },
    {
      key: 'hs',
      header: 'HS',
      align: 'right' as const,
      render: (r: ScoreboardRow) => r.headshots,
    },
    {
      key: 'score',
      header: 'SCORE',
      align: 'right' as const,
      render: (r: ScoreboardRow) => r.score,
    },
    ...(hud.isMultiplayerConnected
      ? [
          {
            key: 'ping',
            header: 'PING',
            align: 'right' as const,
            render: (r: ScoreboardRow) => `${r.pingMs}ms`,
          },
        ]
      : []),
  ];

  const coordX = Math.round(hud.playerX);
  const coordZ = Math.round(hud.playerZ);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      <FullScreenTacticalMap />
      <MobileTouchControls hud={hud} mHud={mHud} />
      <RadioSubtitleBanner />

      {(isLowHp || hud.damageIndicators.length > 0) && (
        <div
          className={`fixed inset-0 transition-opacity duration-200 border-8 border-hostile/40 ${
            isLowHp ? 'bg-hostile/25 animate-pulse' : 'bg-hostile/15'
          }`}
        />
      )}

      {hud.isAds && !hud.isDroneFpActive && hud.health > 0 && (
        <ScopeOpticOverlay
          weaponId={hud.activeWeaponId}
          compassDeg={hud.compassDeg}
          stance={hud.stance}
          targetLock={hud.targetLock}
        />
      )}

      {/* FIM-92 Stinger MANPADS Dynamic Screen-Space Target Lock Diamond & Seeker Status */}
      {hud.targetLock?.active && !hud.isDroneFpActive && hud.health > 0 && (
        <>
          {hud.targetLock.onScreen &&
            (hud.targetLock.status === 'ACQUIRING' || hud.targetLock.status === 'LOCKED') && (
              <div
                className="fixed pointer-events-none -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1"
                style={{
                  left: `${hud.targetLock.screenX * 100}%`,
                  top: `${hud.targetLock.screenY * 100}%`,
                }}
              >
                <div
                  className={`relative w-14 h-14 flex items-center justify-center transition-transform duration-75 ${
                    hud.targetLock.status === 'LOCKED'
                      ? 'rotate-45 scale-95'
                      : 'rotate-0 scale-110'
                  }`}
                >
                  <div
                    className={`absolute inset-0 border-2 rounded-xs ${
                      hud.targetLock.status === 'LOCKED'
                        ? 'border-hostile bg-hostile-muted animate-pulse'
                        : 'border-warning bg-alert-suspicious-muted'
                    }`}
                  />
                  <div
                    className={`w-2 h-2 rounded-full ${
                      hud.targetLock.status === 'LOCKED' ? 'bg-hostile' : 'bg-warning'
                    }`}
                  />
                </div>
                <div
                  className={`px-2 py-0.5 rounded-xs bg-bg-primary/85 backdrop-blur-sm border font-mono text-[10px] leading-tight whitespace-nowrap flex items-center gap-1.5 shadow-panel ${
                    hud.targetLock.status === 'LOCKED'
                      ? 'border-hostile text-hostile font-bold'
                      : 'border-warning text-warning font-semibold'
                  }`}
                >
                  <span>
                    {hud.targetLock.status === 'LOCKED'
                      ? 'LOCKED'
                      : `LOCK ${hud.targetLock.progressPct}%`}
                  </span>
                  <span className="text-text-primary">{hud.targetLock.targetName}</span>
                  <span className="text-text-muted">{hud.targetLock.distanceMeters}m</span>
                </div>
              </div>
            )}

          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 pointer-events-none">
            <div
              className={`px-3 py-1 rounded-xs bg-bg-primary/80 backdrop-blur-md border font-mono text-[11px] font-myanmar flex items-center gap-2 shadow-panel ${
                hud.targetLock.status === 'LOCKED'
                  ? 'border-hostile text-hostile font-bold animate-pulse'
                  : hud.targetLock.status === 'ACQUIRING'
                    ? 'border-warning text-warning font-semibold'
                    : 'border-surface-border text-text-secondary'
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span>
                {hud.targetLock.status === 'LOCKED'
                  ? tCompact(
                      `TARGET LOCKED (${hud.targetLock.distanceMeters}m) — [LMB] FIRE SAM`,
                      `ပစ်မှတ်ချိတ်ပြီး (${hud.targetLock.distanceMeters}m) — [LMB] ဒုံးကျည်ပစ်`,
                      lang
                    )
                  : hud.targetLock.status === 'ACQUIRING'
                    ? tCompact(
                        `ACQUIRING IR LOCK ${hud.targetLock.progressPct}% — HOLD ON TARGET`,
                        `ပစ်မှတ်ချိတ်ဆက်နေသည် ${hud.targetLock.progressPct}% — ထိန်းထားပါ`,
                        lang
                      )
                    : tCompact(
                        'FIM-92 STINGER SEEKER — AIM AT HELICOPTER TO LOCK [RMB]',
                        'လေယာဉ်ပစ်ဒုံးကျည် — ရဟတ်ယာဉ်ကိုချိန်၍ ပစ်မှတ်ချိတ်ပါ [RMB]',
                        lang
                      )}
              </span>
            </div>
          </div>
        </>
      )}

      {/* FPV / Overhead Quadcopter Bomber Drone Optical Bomb-Sight Overlay */}
      {hud.isDroneFpActive && (
        <div className="fixed inset-0 flex flex-col items-center justify-between py-20 px-16 border-4 border-accent/45 bg-bg-primary/20">
          <div className="bg-bg-primary/70 backdrop-blur-md px-5 py-2 rounded-xs font-mono text-xs flex items-center gap-6 border border-accent">
            <span className="text-accent font-bold">EAO UAV BOMBER // FPV OPTICAL SIGHT</span>
            <span className="text-text-primary">ALT: {hud.droneAltitude}m AGL</span>
            <span className={hud.droneBombsRemaining > 0 ? 'text-ally font-bold' : 'text-hostile'}>
              60MM HE BOMBS: {hud.droneBombsRemaining}
            </span>
          </div>

          <div className="relative w-52 h-52 rounded-full border-2 border-accent/80 flex items-center justify-center">
            <div className="absolute inset-x-4 top-1/2 h-px bg-accent/70" />
            <div className="absolute inset-y-4 left-1/2 w-px bg-accent/70" />
            <div className="w-12 h-12 rounded-full border border-hostile/90 flex items-center justify-center">
              <div className="w-2 h-2 rounded-full bg-hostile" />
            </div>
          </div>

          <div className="bg-bg-primary/70 backdrop-blur-md px-4 py-1.5 rounded-xs font-mono text-xs text-text-primary text-center">
            {hud.isTouchActive
              ? 'LEFT STICK FLY • DRAG RIGHT AIM • BOMB BUTTON DROP'
              : '[WASD] FLY • [MOUSE] AIM • [LMB] DROP BOMB • [SPACE/C] ALT • [X] EXIT'}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TOP BAR: Compact Mini-Map + Clipped Drawers | Slim Coordination | FPS */}
      {/* ==================================================================== */}
      <div
        className="absolute top-2.5 inset-x-2.5 sm:top-3 sm:inset-x-3 flex items-start justify-between gap-2 sm:gap-3"
        style={{
          paddingTop: 'var(--safe-top)',
          paddingLeft: 'var(--safe-left)',
          paddingRight: 'var(--safe-right)',
        }}
      >
        {/* TOP-LEFT: Compact Mini-Map + Collapsible Mission & Allied Edge Clips */}
        <div className="flex flex-col items-start gap-1.5">
          <MinimapCanvas
            mode={hud.mode}
            mapId={hud.mapId}
            playerX={hud.playerX}
            playerZ={hud.playerZ}
            playerYaw={hud.playerYaw}
            entities={hud.minimapEntities}
            objectives={hud.objectives}
            navigation={hud.navigation}
            language={lang}
            compact={hud.isTouchActive}
            onOpenFullMap={() => gameEngineSingleton.setTacticalMapOpen(true)}
          />

          {/* CLIPPED EASTERN BAGO OPEN-WORLD / PATROL / RECON TAB ([O] to expand/collapse) */}
          {!mHud && hud.bagoOps?.active && (
            <div className="flex flex-col items-start">
              <button
                type="button"
                onClick={() => setMissionOpen((v) => !v)}
                className="pointer-events-auto bg-bg-primary/70 hover:bg-bg-primary/90 backdrop-blur-md border border-accent/60 hover:border-accent rounded-xs px-2 py-1 flex items-center gap-1.5 font-mono text-[11px] leading-none text-text-primary transition-colors cursor-pointer"
              >
                {missionOpen ? (
                  <ChevronDown className="w-3 h-3 text-accent shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 text-accent shrink-0" />
                )}
                <Target className="w-3 h-3 text-accent shrink-0" />
                <span className="font-semibold tracking-wide font-myanmar">
                  {hud.bagoOps.activityMode === 'CITY_PATROL'
                    ? tCompact('PATROL', 'မြို့ပတ်', lang)
                    : hud.bagoOps.activityMode === 'RECON'
                      ? tCompact('RECON', 'ကင်းထောက်', lang)
                      : tCompact('FREE ROAM', 'စိတ်ကြိုက်', lang)}
                </span>
                {hud.bagoOps.totalCount > 0 ? (
                  <span className="text-accent font-bold">
                    {hud.bagoOps.completedCount}/{hud.bagoOps.totalCount}
                  </span>
                ) : (
                  <span className="text-ally font-bold">
                    {hud.bagoOps.visitedLandmarksCount}/{hud.bagoOps.totalLandmarksCount}
                  </span>
                )}
                <span className="text-text-muted text-[9px] ml-0.5">[O]</span>
              </button>

              {missionOpen && (
                <div className="pointer-events-auto mt-1 bg-bg-primary/82 backdrop-blur-md border border-surface-border rounded-xs p-2.5 w-72 space-y-2 shadow-panel">
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'FREE_ROAM' as const, en: 'FREE', mm: 'စိတ်ကြိုက်' },
                        { id: 'CITY_PATROL' as const, en: 'PATROL', mm: 'မြို့ပတ်' },
                        { id: 'RECON' as const, en: 'RECON', mm: 'ကင်းထောက်' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => gameEngineSingleton.setSelectedBagoActivity(tab.id)}
                        className={`px-1.5 py-1 rounded-xs border font-mono text-[10px] font-myanmar transition-colors cursor-pointer ${
                          hud.bagoOps?.activityMode === tab.id
                            ? 'bg-accent-muted border-accent text-accent font-bold'
                            : 'bg-surface-muted border-surface-border text-text-secondary hover:border-text-muted'
                        }`}
                      >
                        {tCompact(tab.en, tab.mm, lang)}
                      </button>
                    ))}
                  </div>

                  {hud.bagoOps.checkpoints.length > 0 ? (
                    <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                      {hud.bagoOps.checkpoints.map((cp) => (
                        <div
                          key={cp.id}
                          className="flex items-center justify-between gap-1.5 font-mono text-[10px] font-myanmar"
                        >
                          <span className="inline-flex items-center gap-1 min-w-0">
                            {cp.completed ? (
                              <CheckCircle2 className="w-3 h-3 text-success shrink-0" />
                            ) : (
                              <Circle
                                className={`w-3 h-3 shrink-0 ${
                                  cp.active ? 'text-accent' : 'text-text-muted'
                                }`}
                              />
                            )}
                            <span
                              className={`truncate ${
                                cp.completed
                                  ? 'text-text-muted line-through'
                                  : cp.active
                                    ? 'text-text-primary font-semibold'
                                    : 'text-text-secondary'
                              }`}
                            >
                              {tCompact(cp.labelEn, cp.labelMm, lang)}
                            </span>
                          </span>
                          <span className="text-accent shrink-0">
                            {cp.completed
                              ? 'OK'
                              : cp.kind === 'RECON' && cp.progressPct > 0
                                ? `${cp.progressPct}%`
                                : `${cp.distanceMeters}m`}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="font-mono text-[10px] text-text-secondary font-myanmar leading-relaxed">
                      {tText(
                        'Open-World Free Roam active. Press [M] to click anywhere on the Bago map and pin a GPS destination.',
                        'ပဲခူးမြို့အတွင်း စိတ်ကြိုက်သွားလာနိုင်သည်။ [M] မြေပုံဖွင့်ပြီး သွားလိုရာနေရာကို နှိပ်၍ GPS မှတ်နိုင်သည်။',
                        lang
                      )}
                    </div>
                  )}

                  <div className="pt-1.5 border-t border-surface-border flex items-center justify-between font-mono text-[10px] text-ally">
                    <span>
                      SQUAD IN VEH: {hud.bagoOps.squadSeatedCount}/{hud.bagoOps.squadTotalCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => gameEngineSingleton.toggleSquadVehicleBoarding()}
                      className="px-1.5 py-0.5 rounded-xs bg-ally-muted border border-ally/60 text-ally hover:border-ally cursor-pointer"
                    >
                      [T] BOARD / EXIT
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CLIPPED MISSION TAB ([O] to expand/collapse) */}
          {mHud && (
            <div className="flex flex-col items-start">
              <button
                type="button"
                onClick={() => setMissionOpen((v) => !v)}
                className="pointer-events-auto bg-bg-primary/65 hover:bg-bg-primary/85 backdrop-blur-md border border-surface-border hover:border-accent/70 rounded-xs px-2 py-1 flex items-center gap-1.5 font-mono text-[11px] leading-none text-text-primary transition-colors cursor-pointer"
              >
                {missionOpen ? (
                  <ChevronDown className="w-3 h-3 text-accent shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 text-accent shrink-0" />
                )}
                <Target className="w-3 h-3 text-accent shrink-0" />
                <span className="font-semibold tracking-wide font-myanmar">
                  {tCompact('MISSION', 'မစ်ရှင်', lang)}
                </span>
                <span className="text-accent font-bold">
                  {completedObjs}/{totalObjs}
                </span>
                <span className={`w-1.5 h-1.5 rounded-full ${alertDotClass(mHud.alertState)}`} />
                <span className="text-[10px] text-text-muted ml-0.5">[O]</span>
              </button>

              {missionOpen && (
                <div className="mt-1 w-64 bg-bg-primary/80 backdrop-blur-md border border-surface-border rounded-xs p-2.5 space-y-2 shadow-panel">
                  <div className="flex items-center justify-between gap-2 border-b border-surface-border pb-1 font-myanmar">
                    <span className="font-mono text-2xs text-accent font-semibold truncate">
                      {mHud.codeName}
                    </span>
                    <Badge variant="neutral">{formatDifficultyLabel(mHud.difficulty, lang)}</Badge>
                  </div>

                  <div
                    className={`px-2 py-0.5 rounded-xs border font-mono text-[10px] font-semibold font-myanmar ${
                      alertBadgeStyle(mHud.alertState, lang).classes
                    }`}
                  >
                    {alertBadgeStyle(mHud.alertState, lang).label}
                  </div>

                  <div className="flex items-center justify-between font-mono text-[10px] text-text-secondary">
                    <span className="text-ally">
                      ALLIES {hud.alliesAlive}/{hud.alliesTotal}
                    </span>
                    <span className="text-hostile">
                      HOSTILES {hud.enemiesAlive}/{hud.enemiesTotal}
                    </span>
                  </div>

                  <div className="space-y-1">
                    {mHud.objectives.map((obj) => (
                      <div
                        key={obj.id}
                        className={`flex items-start justify-between gap-2 text-[11px] leading-snug font-myanmar ${
                          obj.status === 'COMPLETED'
                            ? 'text-success'
                            : obj.status === 'FAILED'
                              ? 'text-hostile line-through'
                              : obj.status === 'LOCKED'
                                ? 'text-text-muted'
                                : 'text-text-primary'
                        }`}
                      >
                        <span className="inline-flex items-start gap-1.5">
                          {obj.status === 'COMPLETED' ? (
                            <CheckCircle2 className="w-3 h-3 text-success shrink-0 mt-0.5" />
                          ) : obj.status === 'FAILED' ? (
                            <XCircle className="w-3 h-3 text-hostile shrink-0 mt-0.5" />
                          ) : obj.optional ? (
                            <Star className="w-3 h-3 text-accent shrink-0 mt-0.5" />
                          ) : (
                            <Circle className="w-3 h-3 text-ally shrink-0 mt-0.5" />
                          )}
                          <span>{tText(obj.title, obj.titleMm, lang)}</span>
                        </span>
                        {obj.progressText && (
                          <span className="font-mono text-[10px] text-accent shrink-0">
                            {obj.progressText}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {mHud.captureZones.map((cz) => (
                    <div key={cz.id} className="pt-1 border-t border-surface-border space-y-1">
                      <div className="flex items-center justify-between font-mono text-[10px] font-myanmar">
                        <span className="text-text-primary truncate">
                          {tCompact(cz.name, cz.nameMm, lang)}
                        </span>
                        <span
                          className={
                            cz.completed
                              ? 'text-success font-bold'
                              : cz.isContested
                                ? 'text-warning font-bold'
                                : !cz.isEligible
                                  ? 'text-hostile'
                                  : 'text-ally'
                          }
                        >
                          {cz.completed
                            ? 'SECURED'
                            : cz.isContested
                              ? 'CONTESTED'
                              : !cz.isEligible
                                ? 'CLEAR'
                                : `${cz.progressPct}%`}
                        </span>
                      </div>
                      <ProgressBar
                        value={cz.progressPct}
                        max={100}
                        variant={cz.completed ? 'success' : cz.isContested ? 'hostile' : 'ally'}
                        size="sm"
                      />
                    </div>
                  ))}

                  {mHud.vipPrompt && (
                    <div className="pt-1 border-t border-surface-border space-y-1">
                      <div className="flex justify-between font-mono text-[10px]">
                        <span className="text-ally">VIP // {mHud.vipPrompt.callsign}</span>
                        <span className="text-text-primary">{mHud.vipPrompt.hpPct}%</span>
                      </div>
                      <ProgressBar
                        value={mHud.vipPrompt.hpPct}
                        max={100}
                        variant={mHud.vipPrompt.hpPct > 40 ? 'success' : 'hostile'}
                        size="sm"
                      />
                    </div>
                  )}

                  {mHud.defensePrompt && (
                    <div className="pt-1 border-t border-surface-border space-y-1">
                      <div className="flex justify-between font-mono text-[10px] font-myanmar">
                        <span className="text-accent truncate">
                          {tCompact(mHud.defensePrompt.label, mHud.defensePrompt.labelMm, lang)}
                        </span>
                        <span className="text-text-primary">{mHud.defensePrompt.hpPct}%</span>
                      </div>
                      <ProgressBar
                        value={mHud.defensePrompt.hpPct}
                        max={100}
                        variant={mHud.defensePrompt.hpPct > 40 ? 'ally' : 'hostile'}
                        size="sm"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* CLIPPED ALLIED PLATOON TAB ([U] to expand/collapse) */}
          {hud.squadRoles.length > 0 && (
            <div className="flex flex-col items-start">
              <button
                type="button"
                onClick={() => setAlliedOpen((v) => !v)}
                className="pointer-events-auto bg-bg-primary/65 hover:bg-bg-primary/85 backdrop-blur-md border border-surface-border hover:border-ally/70 rounded-xs px-2 py-1 flex items-center gap-1.5 font-mono text-[11px] leading-none text-text-primary transition-colors cursor-pointer"
              >
                {alliedOpen ? (
                  <ChevronDown className="w-3 h-3 text-ally shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 text-ally shrink-0" />
                )}
                <Users className="w-3 h-3 text-ally shrink-0" />
                <span className="font-semibold tracking-wide font-myanmar">
                  {tCompact('ALLIED', 'မဟာမိတ်', lang)}
                </span>
                <span className="text-ally font-bold">
                  {alliesAliveCount}/{hud.squadRoles.length}
                </span>
                {mHud && (
                  <span className="text-[10px] text-accent">
                    • {formatSquadCommandLabel(mHud.squadCommand, 'EN')}
                  </span>
                )}
                <span className="text-[10px] text-text-muted ml-0.5">[U]</span>
              </button>

              {alliedOpen && (
                <div className="mt-1 w-64 bg-bg-primary/80 backdrop-blur-md border border-surface-border rounded-xs p-2 space-y-1.5 shadow-panel">
                  <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                    {hud.squadRoles.map((m) => {
                      const paxTag =
                        m.passengerState === 'SEATED'
                          ? 'IN VEH'
                          : m.passengerState === 'BOARDING'
                            ? 'BOARD'
                            : m.passengerState === 'DISEMBARKING'
                              ? 'EXIT'
                              : `${m.hpPct}%`;
                      return (
                        <Badge
                          key={m.id}
                          variant={
                            !m.alive
                              ? 'hostile'
                              : m.passengerState === 'BOARDING'
                                ? 'accent'
                                : 'ally'
                          }
                        >
                          {shortRoleLabel(m.role)} {m.alive ? paxTag : 'KIA'}
                        </Badge>
                      );
                    })}
                  </div>
                  {(mHud ||
                    hud.mode === 'OPEN_WORLD' ||
                    hud.mode === 'BAGO_OPEN_WORLD' ||
                    hud.mapId === 'bago_east') && (
                    <div className="pt-1 border-t border-surface-border font-mono text-[10px] text-text-secondary font-myanmar">
                      {tCompact(
                        '[G] FOLLOW • [H] HOLD • [J] REGROUP • [T] BOARD/EXIT TRUCK/CAR',
                        '[G] လိုက်ပါ • [H] နေရာယူ • [J] ပြန်စုဖွဲ့ • [T] ကား/ထရပ် တက်/ဆင်း',
                        lang
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* TOP-CENTER: Single Ultra-Slim Coordination Strip (Compass + Grid Coords + Waypoint + Clock) */}
        <div className="flex flex-col items-center gap-1.5 min-w-0">
          {hud.mapId === 'bago_east' && (
            <div className="bg-bg-primary/65 backdrop-blur-md border border-surface-border px-2.5 py-0.5 rounded-xs flex items-center gap-1.5 text-[11px] leading-tight shadow-panel max-w-full overflow-hidden">
              <MapPin className="w-3 h-3 text-accent shrink-0" />
              {currentBagoRoad ? (
                <span className="font-myanmar font-semibold text-text-primary truncate">
                  {lang === 'MM'
                    ? currentBagoRoad.nameMm
                    : lang === 'EN'
                      ? currentBagoRoad.nameEn
                      : `${currentBagoRoad.nameMm} • ${currentBagoRoad.nameEn}`}
                </span>
              ) : (
                <span className="font-mono text-[10px] text-text-secondary truncate">
                  {hud.regionName}
                </span>
              )}
            </div>
          )}
          <div className="bg-bg-primary/60 backdrop-blur-md border border-surface-border px-2 sm:px-3.5 py-1 rounded-xs font-mono text-[10px] sm:text-[11px] text-text-secondary flex items-center gap-1.5 sm:gap-3 shadow-panel max-w-full overflow-hidden">
            <span className="inline-flex items-center gap-1 text-accent font-bold shrink-0">
              <Compass className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              {String(hud.compassDeg).padStart(3, '0')}° {cardinalFromDeg(hud.compassDeg)}
            </span>

            <span className="text-surface-border hidden sm:inline">|</span>

            <span className="text-text-primary tracking-tight hidden sm:inline">
              X:{coordX >= 0 ? `+${coordX}` : coordX} Z:{coordZ >= 0 ? `+${coordZ}` : coordZ}
            </span>

            {hud.navigation && (
              <>
                <span className="text-surface-border">|</span>
                <span className="inline-flex items-center gap-1 text-accent font-semibold">
                  <span
                    className="inline-block transition-transform duration-100"
                    style={{
                      transform: `rotate(${hud.navigation.bearingDeg - hud.compassDeg - 90}deg)`,
                    }}
                  >
                    ➤
                  </span>
                  <span>
                    {hud.navigation.distanceMeters}m {cardinalFromDeg(hud.navigation.bearingDeg)}
                  </span>
                </span>
              </>
            )}

            <span className="text-surface-border">|</span>

            {hud.zombieHud?.active ? (
              <span className="inline-flex flex-wrap items-center gap-2 font-bold">
                <span className="text-hostile text-[10px]">
                  CITY {hud.zombieHud.cityStage}/4{' '}
                  {hud.zombieHud.missionStyle === 'HOLDOUT_DEFENSE' ? 'HOLDOUT' : 'CONVOY'} • W{hud.zombieHud.wave}
                </span>
                {hud.zombieHud.missionStyle === 'HOLDOUT_DEFENSE' && (
                  <span className="text-accent">
                    BASE {Math.round((hud.zombieHud.holdoutHp / Math.max(1, hud.zombieHud.holdoutMaxHp)) * 100)}%
                  </span>
                )}
                {hud.zombieHud.allySquadCount > 0 && (
                  <span className="text-tatmadaw">
                    TROOPS {hud.zombieHud.alliesAlive}
                    {hud.zombieHud.alliesSeated > 0 ? ` (${hud.zombieHud.alliesSeated} IN TRUCKS)` : ''}
                  </span>
                )}
                <span className="text-ally">
                  RECON {hud.zombieHud.reconCompleted}/{hud.zombieHud.reconTotal}
                </span>
                <span className="text-success">
                  CIV {hud.zombieHud.civiliansSaved}/{hud.zombieHud.civiliansTotal}
                </span>
                <span className="text-hostile">
                  ZOM {hud.zombieHud.zombiesAlive} ({hud.zombieHud.zombiesKilled}/{hud.zombieHud.zombiesTotal})
                </span>
                <span className="text-text-primary">{formatClock(hud.matchTimerSec)}</span>
              </span>
            ) : mHud ? (
              <span className="inline-flex items-center gap-1.5 text-text-primary font-bold">
                <span className={`w-2 h-2 rounded-full ${alertDotClass(mHud.alertState)}`} />
                <span>{formatClock(mHud.remainingTimeSec)}</span>
              </span>
            ) : hud.bagoOps?.active ? (
              <span className="inline-flex items-center gap-2 font-bold text-text-primary font-myanmar">
                <span className="text-accent">
                  {hud.bagoOps.activityMode === 'CITY_PATROL'
                    ? tCompact('BAGO PATROL', 'မြို့ပတ်', lang)
                    : hud.bagoOps.activityMode === 'RECON'
                      ? tCompact('BAGO RECON', 'ကင်းထောက်', lang)
                      : tCompact('BAGO FREE ROAM', 'ပဲခူး စိတ်ကြိုက်', lang)}
                </span>
                {hud.bagoOps.totalCount > 0 ? (
                  <span className="text-success">
                    {hud.bagoOps.completedCount}/{hud.bagoOps.totalCount}
                  </span>
                ) : (
                  <span className="text-ally">
                    LM {hud.bagoOps.visitedLandmarksCount}/{hud.bagoOps.totalLandmarksCount}
                  </span>
                )}
                {hud.bagoOps.squadSeatedCount > 0 && (
                  <span className="text-ally">
                    IN VEH {hud.bagoOps.squadSeatedCount}
                  </span>
                )}
              </span>
            ) : hud.openWorldMission ? (
              <span className="inline-flex items-center gap-2 font-bold text-text-primary">
                <span className="text-accent text-[10px]">{hud.openWorldMission.codeName}</span>
                <span>ENM {hud.openWorldMission.enemiesAlive}</span>
                {hud.openWorldMission.convoyTotal > 0 && (
                  <span className="text-hostile">CONV {hud.openWorldMission.convoyAlive}</span>
                )}
                {hud.openWorldMission.needsCapture && (
                  <span className="text-ally">CAP {hud.openWorldMission.captureProgressPct}%</span>
                )}
                {hud.openWorldMission.canRescueNow && (
                  <span className="text-success animate-pulse">
                    [E] RESCUE {hud.openWorldMission.rescueProgressPct}%
                  </span>
                )}
              </span>
            ) : hud.mode === 'PRACTICE_RANGE' ? (
              <span className="text-text-primary">
                HITS {hud.rangeTargetsHit} • {hud.rangeAccuracyPct}%
              </span>
            ) : hud.isMultiplayerConnected ? (
              <span className="inline-flex items-center gap-2 font-bold">
                <span className="text-accent text-[10px]">
                  {hud.mode === 'TDM'
                    ? '5v5 TEAM'
                    : hud.mpRuleset === 'ELIMINATION_BO5'
                      ? `R${hud.mpRoundNumber ?? 1}/5 BO5`
                      : hud.mpRuleset === 'SECTOR_CONTROL'
                        ? 'SECTOR CTRL'
                        : '1v1 DUEL'}
                </span>
                {hud.mpSidesSwitched && (
                  <span className="px-1 py-px rounded-xs bg-accent/20 border border-accent/60 text-accent text-[9px]">
                    SWAPPED
                  </span>
                )}
                <span className="text-tatmadaw">
                  MM {hud.tatmadawScore}/{hud.scoreLimit}
                </span>
                <span className="text-text-primary">{formatClock(hud.matchTimerSec)}</span>
                <span className="text-eao">
                  {hud.eaoScore}/{hud.scoreLimit} EAO
                </span>
              </span>
            ) : hud.mode === 'TDM' ? (
              <span className="inline-flex items-center gap-2 font-bold">
                <span className="text-accent text-[10px]">50v50 TDM</span>
                <span className="text-tatmadaw">
                  MM {hud.tatmadawScore}/{hud.scoreLimit}
                </span>
                <span className="text-text-primary">{formatClock(hud.matchTimerSec)}</span>
                <span className="text-eao">
                  {hud.eaoScore}/{hud.scoreLimit} EAO
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 font-bold">
                <span className="text-tatmadaw">MM {hud.tatmadawScore}</span>
                <span className="text-text-primary">{formatClock(hud.matchTimerSec)}</span>
                <span className="text-eao">{hud.eaoScore} EAO</span>
              </span>
            )}
          </div>

          {/* Zombie Outbreak Military Truck Convoy & Battalion Order Hint */}
          {hud.zombieHud?.active && hud.zombieHud.alliesAlive > 0 && (
            <div className="bg-bg-primary/75 backdrop-blur-md border border-tatmadaw/60 px-3 py-1 rounded-xs font-mono text-[10px] text-text-primary flex items-center gap-2.5">
              <span className="text-tatmadaw font-bold">
                {hud.zombieHud.allySquadOrder === 'LOAD_TRUCKS'
                  ? `CONVOY MODE (${hud.zombieHud.alliesSeated}/${hud.zombieHud.alliesAlive} IN TRUCKS)`
                  : hud.zombieHud.allySquadOrder === 'DEFEND_HOLDOUT'
                    ? 'DEFENDING SANCTUARY'
                    : 'ASSAULT FOLLOW'}
              </span>
              <span className="text-surface-border">|</span>
              <span className="text-accent">
                {hud.zombieHud.allySquadOrder === 'LOAD_TRUCKS'
                  ? '[G] DEPLOY SOLDIERS'
                  : '[G] LOAD MILITARY TRUCKS'}
              </span>
              <span className="text-text-muted">• [J] DEFEND BASE</span>
            </div>
          )}

          {/* Zombie Outbreak Active District Recon Scan Progress */}
          {hud.zombieHud?.active && hud.zombieHud.activeReconName && (
            <div className="bg-bg-primary/80 backdrop-blur-md border border-accent/70 px-3 py-1.5 rounded-xs w-64 space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="text-accent font-semibold truncate">
                  SCOUTING: {hud.zombieHud.activeReconName}
                </span>
                <span className="text-text-primary font-bold">
                  {hud.zombieHud.activeReconProgressPct}%
                </span>
              </div>
              <ProgressBar
                value={hud.zombieHud.activeReconProgressPct}
                max={100}
                variant="ally"
                size="sm"
              />
            </div>
          )}

          {/* 1v1 Sector Control Authoritative Capture Progress */}
          {hud.isMultiplayerConnected && hud.mpRuleset === 'SECTOR_CONTROL' && (
            <div className="bg-bg-primary/75 backdrop-blur-md border border-accent/60 px-3 py-1 rounded-xs w-64 space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="text-text-primary font-semibold truncate">
                  CENTRAL SECTOR{' '}
                  {hud.mpCaptureOwner
                    ? `• ${hud.mpCaptureOwner === 'TATMADAW' ? 'MM HELD' : 'EAO HELD'}`
                    : ''}
                </span>
                <span
                  className={
                    hud.mpCaptureContested
                      ? 'text-warning font-bold inline-flex items-center gap-1'
                      : hud.mpCaptureOwner === hud.playerFaction
                        ? 'text-ally font-bold'
                        : hud.mpCaptureOwner
                          ? 'text-hostile font-bold'
                          : 'text-accent font-bold'
                  }
                >
                  {hud.mpCaptureContested ? (
                    <>
                      <AlertTriangle className="w-3 h-3" /> CONTESTED
                    </>
                  ) : (
                    `${Math.round(hud.mpCaptureProgress ?? 0)}%`
                  )}
                </span>
              </div>
              <ProgressBar
                value={hud.mpCaptureProgress ?? 0}
                max={100}
                variant={
                  hud.mpCaptureContested
                    ? 'hostile'
                    : (hud.mpCaptureOwner || hud.mpCaptureLeadingTeam) === hud.playerFaction
                      ? 'ally'
                      : 'hostile'
                }
                size="sm"
              />
            </div>
          )}

          {/* Slim Contextual Bar ONLY when actively capturing / contesting a zone */}
          {activeCaptureZone && (
            <div className="bg-bg-primary/70 backdrop-blur-md border border-accent/60 px-3 py-1 rounded-xs w-60 space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="text-text-primary font-semibold truncate">
                  {activeCaptureZone.name}
                </span>
                <span
                  className={
                    activeCaptureZone.isContested
                      ? 'text-warning font-bold inline-flex items-center gap-1'
                      : 'text-ally font-bold'
                  }
                >
                  {activeCaptureZone.isContested ? (
                    <>
                      <AlertTriangle className="w-3 h-3" /> CONTESTED
                    </>
                  ) : (
                    `${activeCaptureZone.progressPct}%`
                  )}
                </span>
              </div>
              <ProgressBar
                value={activeCaptureZone.progressPct}
                max={100}
                variant={activeCaptureZone.isContested ? 'hostile' : 'ally'}
                size="sm"
              />
            </div>
          )}

          {/* Slim Transient Notification Banner (Campaign OR Eastern Bago Open-World) */}
          {hud.bagoOps?.completionBanner && (
            <div className="bg-bg-primary/80 backdrop-blur-md px-3.5 py-1 rounded-xs border border-accent/70 text-center font-myanmar">
              <span className="font-display text-xs uppercase tracking-wider text-accent">
                {tText(
                  hud.bagoOps.completionBanner.titleEn,
                  hud.bagoOps.completionBanner.titleMm,
                  lang
                )}
              </span>
            </div>
          )}

          {/* Active Bago Recon Intel Scan Bar */}
          {hud.bagoOps?.active && hud.bagoOps.activeScanPct > 0 && (
            <div className="bg-bg-primary/80 backdrop-blur-md border border-ally/75 px-3.5 py-1.5 rounded-xs w-68 space-y-1 shadow-panel">
              <div className="flex items-center justify-between font-mono text-[10px] font-myanmar">
                <span className="text-ally font-bold truncate">
                  ◉{' '}
                  {tCompact(
                    hud.bagoOps.activeScanLabelEn ?? 'SCANNING INTEL',
                    hud.bagoOps.activeScanLabelMm ?? 'ကင်းထောက်စစ်ဆေးနေသည်',
                    lang
                  )}
                </span>
                <span className="text-accent font-bold ml-2">{hud.bagoOps.activeScanPct}%</span>
              </div>
              <ProgressBar value={hud.bagoOps.activeScanPct} max={100} variant="ally" size="sm" />
            </div>
          )}

          {/* Incoming 120mm Artillery Salvo Telemetry Banner */}
          {hud.artillery && hud.artillery.incomingShellsCount > 0 && (
            <div className="bg-hostile-muted backdrop-blur-md border border-hostile px-3.5 py-1 rounded-xs font-mono text-[11px] font-bold text-hostile shadow-panel animate-pulse">
              ◉ 120MM ARTILLERY INBOUND • {hud.artillery.incomingShellsCount} SHELL
              {hud.artillery.incomingShellsCount === 1 ? '' : 'S'}
              {hud.artillery.nextImpactSec !== null ? ` • ETA ${hud.artillery.nextImpactSec}s` : ''}
            </div>
          )}

          {/* Slim Transient Notification Banner */}
          {mHud?.notification && (
            <div className="bg-bg-primary/70 backdrop-blur-md px-3.5 py-1 rounded-xs border border-accent/60 text-center">
              <span className="font-display text-xs uppercase tracking-wider text-accent">
                {mHud.notification.title}
              </span>
              {mHud.notification.subtitle && (
                <span className="font-mono text-[10px] text-text-secondary ml-2">
                  — {mHud.notification.subtitle}
                </span>
              )}
            </div>
          )}
        </div>

        {/* TOP-RIGHT: Fullscreen & Pause (Touch), Minimal FPS / Ping & Compact Kill Feed */}
        <div className="flex flex-col items-end gap-1 min-w-24 sm:min-w-44">
          <div className="flex items-center gap-1.5">
            {hud.isTouchActive && (
              <>
                <button
                  type="button"
                  aria-label="Enter Fullscreen Landscape"
                  onClick={() => void gameEngineSingleton.requestLandscapeFullscreen()}
                  className="pointer-events-auto bg-bg-primary/70 hover:bg-bg-primary/90 backdrop-blur-md border border-surface-border hover:border-accent px-2 py-1 rounded-xs font-mono text-[10px] text-accent inline-flex items-center gap-1"
                >
                  <Maximize className="w-3 h-3" />
                  <span className="hidden sm:inline">FULL</span>
                </button>
                <button
                  type="button"
                  aria-label="Pause Game"
                  onClick={() => gameEngineSingleton.pauseMatch()}
                  className="pointer-events-auto bg-bg-primary/70 hover:bg-bg-primary/90 backdrop-blur-md border border-surface-border hover:border-accent px-2.5 py-1 rounded-xs font-mono text-[11px] text-text-primary inline-flex items-center gap-1"
                >
                  <Pause className="w-3 h-3 text-accent" />
                  <span>PAUSE</span>
                </button>
              </>
            )}
            {gameEngineSingleton.settings.showFps && (
              <div className="bg-bg-primary/55 backdrop-blur-md border border-surface-border px-2 py-0.5 rounded-xs font-mono text-[10px] text-text-secondary flex items-center gap-2">
                <span>{hud.fps} FPS</span>
                {hud.isMultiplayerConnected && (
                  <span className="inline-flex items-center gap-1 text-success">
                    <Wifi className="w-3 h-3" /> {hud.pingMs}ms
                  </span>
                )}
              </div>
            )}
          </div>

          {hud.mapId && isGisCityMap(hud.mapId) && (
            <div className="bg-bg-primary/55 backdrop-blur-sm border border-surface-border px-2 py-0.5 rounded-xs font-mono text-[9px] text-text-muted">
              © OpenStreetMap (ODbL) • Copernicus DEM • MIMU
            </div>
          )}

          {hud.killFeed.slice(0, hud.isTouchActive ? 2 : 4).map((kf) => (
            <div
              key={kf.id}
              className="bg-bg-primary/55 backdrop-blur-sm px-2.5 py-0.5 rounded-xs font-mono text-[11px] flex items-center gap-1.5"
            >
              <span
                className={
                  kf.isPlayerKiller
                    ? 'text-accent font-semibold'
                    : kf.killerTeam === hud.playerFaction
                      ? 'text-ally'
                      : 'text-hostile'
                }
              >
                {kf.killer}
              </span>
              <span className="text-text-muted text-[10px]">[{kf.weaponName}]</span>
              {kf.headshot && <CrosshairIcon className="w-3 h-3 text-hostile" />}
              <span
                className={kf.victimTeam === hud.playerFaction ? 'text-ally' : 'text-hostile'}
              >
                {kf.victim}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Position 4: 120mm Mortar Prepare Progress & Compact Rangefinder (3D Mortar stands right in front of player!) */}
      {hud.screen === 'IN_GAME' &&
        hud.health > 0 &&
        !hud.isDroneFpActive &&
        !hud.activeVehicle &&
        hud.artillery?.equipped && (
          <div className="fixed top-[20%] inset-x-0 flex flex-col items-center pointer-events-none gap-1.5">
            {!hud.artillery.isPrepared ? (
              <div className="bg-bg-primary/85 backdrop-blur-md border border-accent px-4 py-2 rounded-xs w-72 space-y-1.5 text-center shadow-panel">
                <div className="font-mono text-xs text-accent font-bold font-myanmar">
                  {hud.artillery.prepareProgressPct < 35
                    ? tCompact('DEPLOYING 120MM BASEPLATE...', '၁၂၀ မမ အောက်ခံပြား ချနေသည်...', lang)
                    : hud.artillery.prepareProgressPct < 72
                      ? tCompact('RAISING 120MM BARREL & BIPOD...', '၁၂၀ မမ ပြောင်းတပ်ဆင်နေသည်...', lang)
                      : tCompact('ALIGNING MORTAR SIGHT...', 'ချိန်ခွက် ချိန်ညှိနေသည်...', lang)}{' '}
                  {hud.artillery.prepareProgressPct}%
                </div>
                <ProgressBar
                  value={hud.artillery.prepareProgressPct}
                  max={100}
                  variant="accent"
                  size="sm"
                />
              </div>
            ) : (
              <div className="bg-bg-primary/75 backdrop-blur-md border border-hostile/70 px-3.5 py-1.5 rounded-xs font-mono text-[11px] flex items-center gap-2.5 shadow-panel font-myanmar">
                <span className="text-hostile font-bold">
                  {tCompact('120MM MORTAR ARMED', '၁၂၀ မမ အသင့်ဖြစ်ပြီ', lang)}
                </span>
                <span className="text-surface-border">|</span>
                <span className="text-text-primary">
                  {hud.artillery.aimDistanceMeters !== null
                    ? `RANGE ${hud.artillery.aimDistanceMeters}M`
                    : hud.artillery.pinnedTarget
                      ? `PIN ${hud.artillery.pinnedDistanceMeters ?? 0}M`
                      : 'AIM OR [M] MAP PIN'}
                </span>
                <span className="text-surface-border">|</span>
                <span className="text-accent">
                  {hud.artillery.salvosRemaining <= 0
                    ? 'EMPTY'
                    : hud.artillery.cooldownSec > 0
                      ? `RELOAD ${hud.artillery.cooldownSec}s`
                      : '[LMB] FIRE • [RMB/M] MAP'}
                </span>
              </div>
            )}
          </div>
        )}

      {/* Dynamic Center Crosshair + Hitmarker */}
      {hud.screen === 'IN_GAME' &&
        hud.health > 0 &&
        !hud.isDroneFpActive &&
        !hud.artillery?.equipped && (
        <div className="fixed inset-0 flex items-center justify-center">
          {!hud.isAds && (
            <div className="relative flex items-center justify-center">
              <div className="w-1 h-1 rounded-lg bg-accent" />
              <div
                className="absolute w-2.5 h-0.5 bg-text-primary/85"
                style={{ transform: `translateX(-${hud.crosshairSpreadPx}px)` }}
              />
              <div
                className="absolute w-2.5 h-0.5 bg-text-primary/85"
                style={{ transform: `translateX(${hud.crosshairSpreadPx}px)` }}
              />
              <div
                className="absolute h-2.5 w-0.5 bg-text-primary/85"
                style={{ transform: `translateY(-${hud.crosshairSpreadPx}px)` }}
              />
              <div
                className="absolute h-2.5 w-0.5 bg-text-primary/85"
                style={{ transform: `translateY(${hud.crosshairSpreadPx}px)` }}
              />
            </div>
          )}

          {hud.lastHitmarker && (
            <div
              className={`absolute w-6 h-6 ${
                hud.lastHitmarker.headshot || hud.lastHitmarker.fatal
                  ? 'text-hostile'
                  : 'text-text-primary'
              }`}
            >
              <span className="absolute inset-0 border-t-2 border-l-2 border-current rotate-45 scale-75" />
              <span className="absolute inset-0 border-b-2 border-r-2 border-current rotate-45 scale-75" />
            </div>
          )}
        </div>
      )}

      {/* Tank 105mm OR Helicopter 20mm Gunner Optic Crosshair & Clean Scope Vignette */}
      {hud.screen === 'IN_GAME' &&
        hud.health > 0 &&
        (hud.activeVehicle?.isTank || hud.activeVehicle?.isHelicopter) &&
        hud.activeVehicle?.isDriver && (
          <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
            {(hud.activeVehicle.isTank || hud.activeVehicle.isHelicopter) &&
            hud.activeVehicle.isOpticZoom ? (
              <>
                <div
                  className="fixed inset-0"
                  style={{
                    background:
                      'radial-gradient(circle at center, transparent 40%, rgba(8, 14, 10, 0.36) 60%, rgba(4, 8, 6, 0.84) 82%)',
                  }}
                />
                <div className="relative w-72 h-72 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full border border-emerald-400/50" />
                  <div className="absolute inset-x-4 h-px bg-emerald-400/45" />
                  <div className="absolute inset-y-4 w-px bg-emerald-400/45" />
                  {/* Ballistic elevation stadia ticks */}
                  <div className="absolute top-[56%] w-8 h-px bg-emerald-400/75" />
                  <div className="absolute top-[63%] w-5 h-px bg-emerald-400/65" />
                  <div className="absolute top-[70%] w-3 h-px bg-emerald-400/55" />
                  <div className="w-2 h-2 rounded-full border border-hostile bg-hostile/75 shadow-[0_0_8px_rgba(239,68,68,0.85)]" />
                  <div className="absolute -top-7 font-mono text-[10px] tracking-widest text-emerald-300 bg-bg-primary/80 border border-emerald-400/40 px-2 py-0.5 rounded-xs whitespace-nowrap">
                    {hud.activeVehicle.isHelicopter
                      ? `20MM TADS GUNNER OPTIC • ALT ${hud.activeVehicle.altitudeMeters ?? 0}M`
                      : '105MM GUNNER OPTIC • 2.5×'}
                  </div>
                  <div
                    className={`absolute -bottom-8 font-mono text-[10px] font-bold px-2 py-0.5 rounded-xs border whitespace-nowrap ${
                      (hud.activeVehicle.cannonReadyPct ?? 100) >= 100
                        ? 'bg-success/25 border-success text-success'
                        : 'bg-bg-primary/80 border-accent/50 text-accent'
                    }`}
                  >
                    {hud.activeVehicle.isHelicopter
                      ? '20MM AUTOCANNON ARMED [LMB]'
                      : (hud.activeVehicle.cannonReadyPct ?? 100) >= 100
                        ? '105MM HE READY'
                        : `LOADING ${hud.activeVehicle.cannonCooldownSec ?? 0}s`}
                  </div>
                </div>
              </>
            ) : (
              <div className="relative w-16 h-16 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border border-accent/65" />
                <div className="w-1.5 h-1.5 rounded-full bg-hostile" />
                <div className="absolute inset-x-0 h-px bg-accent/55" />
                <div className="absolute inset-y-0 w-px bg-accent/55" />
                <div
                  className={`absolute -bottom-6 font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-xs border whitespace-nowrap ${
                    (hud.activeVehicle.cannonReadyPct ?? 100) >= 100
                      ? 'bg-success/25 border-success text-success'
                      : 'bg-bg-primary/75 border-accent/45 text-accent'
                  }`}
                >
                  {hud.activeVehicle.isHelicopter
                    ? `ALT ${hud.activeVehicle.altitudeMeters ?? 0}M • 20MM ARMED`
                    : (hud.activeVehicle.cannonReadyPct ?? 100) >= 100
                      ? '105MM HE READY'
                      : `LOAD ${hud.activeVehicle.cannonCooldownSec ?? 0}s`}
                </div>
              </div>
            )}
          </div>
        )}

      {/* Center Self-Heal Channel Progress Bar */}
      {hud.screen === 'IN_GAME' && hud.health > 0 && hud.isHealing && (
        <div className="fixed top-[54%] inset-x-0 flex flex-col items-center pointer-events-none">
          <div className="bg-bg-primary/80 backdrop-blur-md px-4 py-2 rounded-xs border border-success w-60 space-y-1.5 text-center shadow-panel">
            <div className="font-mono text-xs text-success font-bold flex items-center justify-center gap-1.5">
              <HeartPulse className="w-3.5 h-3.5 animate-pulse" />
              <span>APPLYING FIELD MEDKIT...</span>
            </div>
            <ProgressBar value={hud.healProgress * 100} max={100} variant="success" size="sm" />
          </div>
        </div>
      )}

      {/* Center [E] Zombie Civilian Rescue Prompt */}
      {hud.screen === 'IN_GAME' && hud.zombieHud?.nearbyRescuePrompt && (
        <div className="fixed top-[58%] inset-x-0 flex flex-col items-center pointer-events-none">
          <div className="bg-bg-primary/85 backdrop-blur-md px-4 py-1.5 rounded-xs border border-success font-mono text-xs text-success font-bold shadow-panel">
            {hud.zombieHud.nearbyRescuePrompt}
          </div>
        </div>
      )}

      {/* Center [E] Rescue Hold Prompt (desktop; MobileTouchControls provides touch button on mobile) */}
      {mHud?.vipPrompt?.canInteract && !hud.isTouchActive && (
        <div className="fixed top-[56%] inset-x-0 flex flex-col items-center">
          <div className="bg-bg-primary/80 backdrop-blur-md px-4 py-2 rounded-sm border border-ally w-64 space-y-1.5 text-center">
            <div className="font-mono text-xs text-ally font-bold">
              HOLD [E] TO RESCUE {mHud.vipPrompt.callsign}
            </div>
            <ProgressBar value={mHud.vipPrompt.holdProgressPct} max={100} variant="ally" size="sm" />
          </div>
        </div>
      )}

      {hud.scoreNotification && (
        <div className="fixed top-[62%] inset-x-0 flex flex-col items-center">
          <div className="font-display text-base tracking-wider text-accent drop-shadow">
            {hud.scoreNotification.text}
          </div>
          {hud.scoreNotification.bonus && (
            <div className="font-mono text-[11px] text-text-primary">
              {hud.scoreNotification.bonus}
            </div>
          )}
        </div>
      )}

      {/* 1v1 Best-of-5 PRE_ROUND / ROUND_END Banner */}
      {hud.screen === 'IN_GAME' &&
        hud.isMultiplayerConnected &&
        hud.mpRuleset === 'ELIMINATION_BO5' &&
        (hud.mpRoundPhase === 'PRE_ROUND' || hud.mpRoundPhase === 'ROUND_END') && (
          <div className="fixed top-[20%] inset-x-0 flex flex-col items-center pointer-events-none">
            <div className="bg-bg-primary/85 backdrop-blur-md border border-accent px-6 py-3 rounded-sm text-center shadow-panel space-y-1">
              <div className="font-mono text-xs text-accent tracking-widest uppercase">
                {hud.mpRoundPhase === 'PRE_ROUND'
                  ? `ROUND ${hud.mpRoundNumber ?? 1} OF 5 // PREPARING`
                  : `ROUND ${hud.mpRoundNumber ?? 1} COMPLETE`}
              </div>
              <div className="font-display text-2xl font-bold text-text-primary uppercase">
                {hud.mpRoundPhase === 'PRE_ROUND'
                  ? `WEAPONS HOT IN ${Math.max(1, Math.ceil(hud.mpRoundPhaseTimerSec ?? 0))}s`
                  : hud.mpRoundWinnerTeam === 'DRAW'
                    ? 'SIMULTANEOUS ELIMINATION — ROUND DRAW'
                    : `${hud.mpRoundWinnerTeam === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO FORCES'} WINS THE ROUND`}
              </div>
              {hud.mpRoundPhase === 'PRE_ROUND' && hud.mpSidesSwitched && hud.mpRoundNumber === 4 && (
                <div className="font-mono text-[11px] text-ally font-bold">
                  SIDES SWITCHED — SPAWNING FROM OPPOSITE BASE
                </div>
              )}
            </div>
          </div>
        )}

      {hud.health <= 0 && (
        hud.isMultiplayerConnected && hud.mpRuleset === 'ELIMINATION_BO5' ? (
          <div className="fixed inset-x-0 bottom-16 flex flex-col items-center pointer-events-none px-4">
            <div className="bg-bg-primary/85 backdrop-blur-md border border-hostile/75 px-5 py-2.5 rounded-sm text-center shadow-panel space-y-1">
              <div className="inline-flex items-center gap-2 font-display text-lg text-hostile uppercase">
                <Skull className="w-5 h-5" />
                <span>ELIMINATED THIS ROUND — NO RESPAWN</span>
              </div>
              <div className="font-mono text-xs text-text-secondary">
                {hud.spectatorTargetCallsign
                  ? `SPECTATOR CAM // FOLLOWING ${hud.spectatorTargetCallsign} • MOVE MOUSE TO ORBIT`
                  : 'WAITING FOR ROUND COMPLETION...'}
              </div>
            </div>
          </div>
        ) : (
          <div className="fixed inset-0 flex items-center justify-center bg-bg-primary/55">
            <Card variant="strong" size="lg" className="text-center">
              <Skull className="w-10 h-10 text-hostile mx-auto mb-2" />
              <div className="font-display text-2xl text-hostile uppercase">WOUNDED IN ACTION</div>
              <div className="font-mono text-sm text-text-secondary mt-1">
                REDEPLOYING AT {hud.playerFaction} FORWARD BASE IN {hud.respawnCountdownSec}s...
              </div>
            </Card>
          </div>
        )
      )}

      {scoreboardOpen && (
        <div className="fixed inset-0 flex items-center justify-center bg-bg-primary/65 p-6">
          <Card
            variant="strong"
            size="lg"
            className="w-full max-w-3xl max-h-[82vh] flex flex-col gap-3 overflow-hidden"
          >
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-surface-border pb-2">
              <div className="font-display text-lg uppercase tracking-wider text-accent">
                SQUAD ROSTER // {hud.mapName}
              </div>
              <div className="font-mono text-xs flex items-center gap-3 font-bold">
                <span className="text-tatmadaw">MM {hud.tatmadawScore}</span>
                <span className="text-text-muted">/ {hud.scoreLimit} /</span>
                <span className="text-eao">{hud.eaoScore} EAO</span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <DataTable
                columns={scoreboardCols}
                rows={hud.scoreboard}
                rowKey={(r) => r.id}
                highlightRow={(r) => r.isLocal}
                maxHeightClass="max-h-[60vh]"
              />
            </div>
          </Card>
        </div>
      )}

      {/* ==================================================================== */}
      {/* BOTTOM BAR: Desktop Vitals | Aim Lock Hint | Sleek Gun HUD            */}
      {/* (Hidden when MobileTouchControls renders the mobile touch HUD)        */}
      {/* ==================================================================== */}
      {!hud.isTouchActive && (
        <div className="absolute bottom-3 inset-x-3 flex items-end justify-between gap-3">
        {/* Compact Low-Profile Vitals Strip */}
        <div className="bg-bg-primary/60 backdrop-blur-md border border-surface-border rounded-xs px-3 py-2 w-48 space-y-1.5 shadow-panel">
          <div className="flex items-baseline justify-between">
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-text-secondary">
              <Shield className="w-3.5 h-3.5 text-ally" />
              <span className={hud.playerFaction === 'TATMADAW' ? 'text-tatmadaw' : 'text-eao'}>
                {hud.stance}
              </span>
            </span>
            <span
              className={`font-display text-xl font-bold leading-none ${
                isLowHp ? 'text-hostile' : 'text-text-primary'
              }`}
            >
              {hud.health}
              <span className="text-[10px] text-text-muted ml-0.5">/{hud.maxHealth}</span>
            </span>
          </div>
          <ProgressBar
            value={hud.health}
            max={hud.maxHealth}
            variant={isLowHp ? 'hostile' : 'success'}
            size="sm"
          />
          <div className="h-1 w-full bg-surface-muted rounded-xs overflow-hidden">
            <div
              className="h-full bg-ally/90 transition-all duration-75"
              style={{ width: `${Math.max(0, Math.min(100, hud.stamina))}%` }}
            />
          </div>
          {hud.mpRuleset === 'ELIMINATION_BO5' ? (
            <div className="flex items-center justify-between pt-0.5 border-t border-surface-border/70 font-mono text-[10px]">
              <span className="text-text-muted">TACTICAL NO-REGEN</span>
              <span className="text-accent font-bold">R{hud.mpRoundNumber ?? 1}/5</span>
            </div>
          ) : (
            <div className="flex items-center justify-between pt-0.5 border-t border-surface-border/70 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1 text-success font-bold">
                <HeartPulse className="w-3 h-3" />
                MEDKIT ×{hud.medkits}
              </span>
              <span
                className={
                  hud.health < hud.maxHealth && hud.medkits > 0
                    ? 'text-accent font-bold animate-pulse'
                    : 'text-text-muted'
                }
              >
                [H] HEAL
              </span>
            </div>
          )}
        </div>

        {hud.vehicleCover && hud.vehicleCover.status !== 'NONE' && !hud.activeVehicle && hud.screen === 'IN_GAME' && (
          <div
            className={`backdrop-blur-md border px-3 py-1.5 rounded-xs font-mono text-xs font-bold shadow-panel flex items-center gap-2 ${
              hud.vehicleCover.status === 'SOLID'
                ? 'bg-success/20 border-success text-success'
                : hud.vehicleCover.status === 'PARTIAL'
                  ? 'bg-accent-muted border-accent text-accent'
                  : 'bg-ally-muted border-ally text-ally'
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span>
              {hud.vehicleCover.status === 'SOLID'
                ? `SOLID VEHICLE COVER (-${hud.vehicleCover.mitigationPct}% DMG)`
                : hud.vehicleCover.status === 'PARTIAL'
                  ? `PARTIAL VEHICLE COVER (-${hud.vehicleCover.mitigationPct}% DMG)`
                  : `WINDSHIELD GLASS COVER (-${hud.vehicleCover.mitigationPct}% DMG)`}
            </span>
          </div>
        )}

        {hud.nearbyVehiclePrompt && !hud.activeVehicle && hud.screen === 'IN_GAME' && (
          <div className="bg-accent-muted backdrop-blur-md border border-accent px-3 py-1.5 rounded-xs font-mono text-xs font-bold text-accent shadow-panel">
            {hud.nearbyVehiclePrompt}
          </div>
        )}

        {!hud.pointerLocked && hud.screen === 'IN_GAME' && (
          <div className="bg-bg-primary/65 backdrop-blur-md border border-accent/45 px-3 py-1 rounded-xs font-mono text-[11px] text-accent">
            CLICK TO AIM • [O] MISSION • [U] ALLIED • [M] MAP
          </div>
        )}

        {hud.activeVehicle ? (
          <div className="bg-bg-primary/75 backdrop-blur-md border border-accent/55 rounded-xs px-3 py-2.5 w-72 shadow-panel space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-display text-sm uppercase tracking-wider text-text-primary truncate leading-tight">
                  {hud.activeVehicle.displayName}
                </div>
                <div className="text-[10px] font-mono text-text-muted leading-none mt-0.5 flex items-center gap-1.5">
                  <span className="text-ally font-bold">{hud.activeVehicle.faction ?? 'UNIT'}</span>
                  <span>• {hud.activeVehicle.surface} • {hud.activeVehicle.occupiedSeats}/{hud.activeVehicle.totalSeats} SEATS</span>
                </div>
                {(hud.activeVehicle.convoyCount ?? 1) > 1 && (
                  <div className="text-[10px] font-mono text-success font-bold leading-none mt-1">
                    CONVOY: {hud.activeVehicle.convoyCount} VEHICLES •{' '}
                    {hud.activeVehicle.convoySeatedAllies ?? hud.activeVehicle.occupiedSeats}/
                    {hud.activeVehicle.convoyTotalAllies ?? hud.activeVehicle.totalSeats} ALLIES
                  </div>
                )}
              </div>
              <Badge variant="accent" size="sm">
                {hud.activeVehicle.gear}
              </Badge>
            </div>

            <div className="flex items-baseline justify-between border-t border-surface-border pt-1.5">
              <div className="font-mono leading-none">
                <span className="text-3xl font-bold text-text-primary">
                  {hud.activeVehicle.speedKmh}
                </span>
                <span className="text-xs text-text-muted ml-1">KM/H</span>
              </div>
              <div className="text-right font-mono text-[10px] text-text-muted">
                <div>RPM {hud.activeVehicle.rpmPct}% • ARMOR {hud.activeVehicle.hp}/{hud.activeVehicle.maxHp}</div>
                <div>
                  {hud.activeVehicle.isHelicopter
                    ? `ALTITUDE ${hud.activeVehicle.altitudeMeters ?? 0}M • ROTOR ONLINE`
                    : `TIRES ${hud.activeVehicle.intactTires ?? 4}/${hud.activeVehicle.totalTires ?? 4} • ${hud.activeVehicle.glassIntact === false ? 'GLASS SHATTERED' : 'GLASS OK'}`}
                </div>
              </div>
            </div>

            <ProgressBar
              value={hud.activeVehicle.hp}
              max={hud.activeVehicle.maxHp}
              variant={hud.activeVehicle.hp < hud.activeVehicle.maxHp * 0.35 ? 'hostile' : 'success'}
              size="sm"
            />

            {(hud.activeVehicle.isTank || hud.activeVehicle.isHelicopter) && hud.activeVehicle.isDriver && (
              <div className="pt-1 space-y-1">
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-accent font-bold">
                    {hud.activeVehicle.isHelicopter ? '20MM AUTOCANNON PODS' : '105MM M68 CANNON'}
                  </span>
                  <span className="text-text-secondary">
                    {(hud.activeVehicle.cannonReadyPct ?? 100) >= 100 ? '[LMB] READY' : 'RELOADING'}
                  </span>
                </div>
                <ProgressBar
                  value={hud.activeVehicle.cannonReadyPct ?? 100}
                  max={100}
                  variant="accent"
                  size="sm"
                />
              </div>
            )}

            {hud.activeVehicle.occupantCallsigns && hud.activeVehicle.occupantCallsigns.length > 0 && (
              <div className="border-t border-surface-border/70 pt-1 text-[10px] font-mono text-ally truncate">
                CREW ({hud.activeVehicle.seatRole ?? 'SEATED'}):{' '}
                {hud.activeVehicle.occupantCallsigns.join(' • ')}
              </div>
            )}

            <div className="flex items-center justify-between text-[10px] font-mono text-text-secondary pt-0.5">
              <span>
                {hud.activeVehicle.isHelicopter
                  ? '[SPACE] UP • [C] DOWN • [RMB] ZOOM'
                  : `[V] ${hud.activeVehicle.cameraMode} • [T] SQUAD${hud.activeVehicle.isTank && hud.activeVehicle.isDriver ? ' • [RMB] ZOOM' : ''}`}
              </span>
              <span>[E] EXIT</span>
            </div>
          </div>
        ) : hud.artillery?.equipped ? (
        /* Position 4: 120mm Artillery Fire-Support HUD Card */
        <div className="bg-bg-primary/75 backdrop-blur-md border border-hostile/75 rounded-xs px-3 py-2 w-68 shadow-panel space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-display text-sm uppercase tracking-wider text-hostile truncate leading-tight font-myanmar">
                {tCompact('120MM ARTILLERY', '၁၂၀ မမ လက်နက်ကြီး', lang)}
              </div>
              <div className="text-[10px] font-mono text-text-muted leading-none mt-0.5">
                {hud.artillery.shellsPerSalvo}× 120MM HE • {hud.artillery.blastRadiusMeters}M BLAST
              </div>
            </div>
            <Badge variant={hud.artillery.cooldownSec > 0 ? 'neutral' : 'hostile'} size="sm">
              {hud.artillery.cooldownSec > 0 ? `${hud.artillery.cooldownSec}s` : '120MM'}
            </Badge>
          </div>

          <div className="text-[10px] font-mono text-text-secondary bg-surface-muted/80 border border-surface-border rounded-xs px-2 py-1 flex items-center justify-between">
            <span>
              {hud.artillery.pinnedTarget
                ? `MAP PIN: X:${hud.artillery.pinnedTarget.x} Z:${hud.artillery.pinnedTarget.z}`
                : 'AIM GROUND & [LMB] OR [RMB] MAP'}
            </span>
            {hud.artillery.pinnedDistanceMeters !== null && (
              <span className="text-accent font-bold">{hud.artillery.pinnedDistanceMeters}M</span>
            )}
          </div>

          <div className="flex items-baseline justify-between border-t border-surface-border pt-1.5">
            <div className="font-mono leading-none">
              <span
                className={`text-2xl font-bold ${
                  hud.artillery.salvosRemaining <= 1 ? 'text-hostile' : 'text-text-primary'
                }`}
              >
                {String(hud.artillery.salvosRemaining).padStart(2, '0')}
              </span>
              <span className="text-xs text-text-muted ml-1.5">
                / {hud.artillery.maxSalvos} SALVOS
              </span>
            </div>

            <div className="flex items-center gap-1 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => gameEngineSingleton.switchToWeaponSlot(0)}
                className="pointer-events-auto px-1.5 py-0.5 rounded-xs border bg-bg-elevated/75 border-surface-border text-text-muted hover:border-accent cursor-pointer"
              >
                1
              </button>
              <button
                type="button"
                onClick={() => gameEngineSingleton.switchToWeaponSlot(1)}
                className="pointer-events-auto px-1.5 py-0.5 rounded-xs border bg-bg-elevated/75 border-surface-border text-text-muted hover:border-accent cursor-pointer"
              >
                2
              </button>
              <button
                type="button"
                onClick={() => gameEngineSingleton.switchToWeaponSlot(2)}
                className="pointer-events-auto px-1.5 py-0.5 rounded-xs border bg-bg-elevated/75 border-surface-border text-text-muted hover:border-accent cursor-pointer"
              >
                3
              </button>
              <button
                type="button"
                onClick={() => gameEngineSingleton.selectArtillerySlot()}
                className="pointer-events-auto px-1.5 py-0.5 rounded-xs border bg-hostile-muted border-hostile text-hostile font-bold cursor-pointer"
              >
                4•120MM
              </button>
            </div>
          </div>

          {hud.artillery.cooldownSec > 0 && (
            <div>
              <div className="flex justify-between font-mono text-[10px] text-accent mb-0.5">
                <span>BATTERY RELOADING</span>
                <span>{hud.artillery.cooldownSec}s</span>
              </div>
              <ProgressBar
                value={
                  ((hud.artillery.maxCooldownSec - hud.artillery.cooldownSec) /
                    Math.max(0.1, hud.artillery.maxCooldownSec)) *
                  100
                }
                max={100}
                variant="hostile"
                size="sm"
              />
            </div>
          )}
        </div>
        ) : (
        /* Sleek Compact Gun & Ammo Cluster */
        <div className="bg-bg-primary/65 backdrop-blur-md border border-surface-border rounded-xs px-3 py-2 w-64 shadow-panel">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="min-w-0">
              <div className="font-display text-sm uppercase tracking-wider text-text-primary truncate leading-tight">
                {hud.activeWeaponName}
              </div>
              <div className="text-[10px] font-mono text-text-muted leading-none mt-0.5">
                {activeWeaponCfg.caliber}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {hud.playerFaction === 'EAO' && !hud.isDroneFpActive && (
                <span className="px-1.5 py-0.5 rounded-xs bg-accent-muted border border-accent/40 font-mono text-[10px] text-accent">
                  [X] UAV
                </span>
              )}
              <Badge variant="accent" size="sm">
                {hud.fireMode}
              </Badge>
            </div>
          </div>

          {activeWeaponPhoto && (
            <div className="w-full h-10 mb-1.5 rounded-xs overflow-hidden bg-bg-elevated/60 border border-surface-border flex items-center justify-center">
              <img
                src={activeWeaponPhoto}
                alt={hud.activeWeaponName}
                className="w-full h-full object-contain"
              />
            </div>
          )}

          <div className="flex items-baseline justify-between border-t border-surface-border pt-1.5">
            <div className="font-mono leading-none">
              <span
                className={`text-2xl font-bold ${
                  hud.ammoInMag <= 5 ? 'text-hostile' : 'text-text-primary'
                }`}
              >
                {String(hud.ammoInMag).padStart(2, '0')}
              </span>
              <span className="text-xs text-text-muted ml-1.5">/ {hud.ammoReserve}</span>
            </div>

            <div className="flex items-center gap-1 font-mono text-[10px]">
              <span
                className={`px-1.5 py-0.5 rounded-xs border ${
                  hud.activeWeaponId === hud.primaryWeaponId
                    ? 'bg-accent-muted border-accent text-accent font-bold'
                    : 'bg-bg-elevated/75 border-surface-border text-text-muted'
                }`}
              >
                1
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-xs border ${
                  hud.activeWeaponId === hud.secondaryWeaponId
                    ? 'bg-accent-muted border-accent text-accent font-bold'
                    : 'bg-bg-elevated/75 border-surface-border text-text-muted'
                }`}
              >
                2
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-xs border ${
                  hud.activeWeaponId === hud.heavyWeaponId
                    ? 'bg-accent-muted border-accent text-accent font-bold'
                    : 'bg-bg-elevated/75 border-surface-border text-text-muted'
                }`}
              >
                3
              </span>
              {hud.artillery?.available && (
                <button
                  type="button"
                  onClick={() => gameEngineSingleton.selectArtillerySlot()}
                  className={`pointer-events-auto px-1.5 py-0.5 rounded-xs border cursor-pointer ${
                    hud.artillery.equipped
                      ? 'bg-hostile-muted border-hostile text-hostile font-bold'
                      : 'bg-hostile-muted/40 border-hostile/60 text-hostile hover:border-hostile'
                  }`}
                >
                  4•120MM
                </button>
              )}
            </div>
          </div>

          {hud.isReloading && (
            <div className="mt-1.5">
              <div className="flex justify-between font-mono text-[10px] text-accent mb-0.5">
                <span>RELOADING</span>
                <span>{Math.round(hud.reloadProgress * 100)}%</span>
              </div>
              <ProgressBar value={hud.reloadProgress * 100} max={100} variant="accent" size="sm" />
            </div>
          )}
        </div>
        )}
        </div>
      )}

      {/* Portrait Phone Prompt: Encourage Rotate to Horizontal Landscape Mobile Game Mode */}
      {hud.isTouchActive && hud.isPortrait && hud.screen === 'IN_GAME' && !portraitDismissed && (
        <div className="fixed inset-0 z-35 pointer-events-auto bg-bg-primary/90 backdrop-blur-lg flex items-center justify-center p-6">
          <Card variant="strong" size="lg" className="max-w-sm w-full text-center space-y-3 border-accent">
            <RotateCw className="w-10 h-10 text-accent mx-auto animate-spin" />
            <h3 className="font-display text-xl uppercase tracking-wider text-text-primary font-myanmar">
              {tText(
                'ROTATE PHONE TO LANDSCAPE MODE',
                'ဖုန်းကို အလျားလိုက် လှည့်၍ ကစားပါ',
                lang
              )}
            </h3>
            <p className="text-xs text-text-secondary font-myanmar leading-relaxed">
              {tText(
                'Turn your phone sideways for pro mobile shooter controls (Move Stick + Shoot + Scope + Fullscreen View).',
                'ဖုန်းကို အလျားလိုက် လှည့်လိုက်ပါက Move, Shoot, Scope ခလုတ်များဖြင့် မိုဘိုင်းဂိမ်းအစစ်အတိုင်း ပိုမိုကောင်းမွန်စွာ ကစားနိုင်ပါမည်။',
                lang
              )}
            </p>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => void gameEngineSingleton.requestLandscapeFullscreen()}
                className="w-full py-2.5 px-4 rounded-sm bg-accent text-accent-contrast font-mono text-xs font-bold inline-flex items-center justify-center gap-2 font-myanmar"
              >
                <Maximize className="w-4 h-4" />
                {tText(
                  'FULLSCREEN LANDSCAPE MODE',
                  'အလျားလိုက် မျက်နှာပြင်အပြည့် ဖွင့်မည်',
                  lang
                )}
              </button>
              <button
                type="button"
                onClick={() => setPortraitDismissed(true)}
                className="w-full py-1.5 text-xs font-mono text-text-muted hover:text-text-primary font-myanmar"
              >
                {tText('Continue in Portrait Anyway', 'ဒေါင်လိုက်အတိုင်း ဆက်ကစားမည်', lang)}
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
