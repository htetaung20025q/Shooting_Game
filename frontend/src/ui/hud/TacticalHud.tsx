import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Compass,
  Crosshair as CrosshairIcon,
  MapPin,
  Shield,
  Skull,
  Star,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useHudTelemetry } from '../../store/useGameStore';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { useMissionUi } from '../../engine/mission/MissionUIController';
import { WEAPON_REGISTRY } from '../../engine/weapons/WeaponRegistry';
import { weaponStudioService } from '../../engine/renderer/WeaponStudioRenderer';
import {
  formatAlertStateLabel,
  formatDifficultyLabel,
  formatFactionLabel,
  formatMissionTypeLabel,
  formatSquadCommandLabel,
  tCompact,
  tText,
} from '../../i18n/localization';
import { Badge, Card, DataTable, ProgressBar } from '../primitives/Atoms';
import { FullScreenTacticalMap } from './FullScreenTacticalMap';
import { MinimapCanvas } from './MinimapCanvas';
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
  const scoreboardOpen = gameEngineSingleton.player.input.scoreboardHeld;
  const activeWeaponCfg = WEAPON_REGISTRY[hud.activeWeaponId];
  const activeWeaponPhoto = weaponStudioService.getWeaponPhotograph(
    hud.activeWeaponId,
    gameEngineSingleton.assets
  );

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
  ];

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      <FullScreenTacticalMap />
      <RadioSubtitleBanner />
      {(isLowHp || hud.damageIndicators.length > 0) && (
        <div
          className={`fixed inset-0 transition-opacity duration-200 border-8 border-hostile/40 ${
            isLowHp ? 'bg-hostile-muted animate-pulse' : 'bg-hostile-muted/40'
          }`}
        />
      )}

      {hud.isAds && !hud.isDroneFpActive && hud.health > 0 && (
        <ScopeOpticOverlay
          weaponId={hud.activeWeaponId}
          compassDeg={hud.compassDeg}
          stance={hud.stance}
        />
      )}

      {/* FPV / Overhead Quadcopter Bomber Drone Optical Bomb-Sight Overlay */}
      {hud.isDroneFpActive && (
        <div className="fixed inset-0 flex flex-col items-center justify-between py-24 px-16 border-4 border-accent/45 bg-bg-primary/20">
          <div className="tactical-glass px-5 py-2 rounded-xs font-mono text-xs flex items-center gap-6 border border-accent">
            <span className="text-accent font-bold">
              EAO TACTICAL QUAD BOMBER // LIVE FPV OPTICAL SIGHT
            </span>
            <span className="text-text-primary">ALT: {hud.droneAltitude}m AGL</span>
            <span className={hud.droneBombsRemaining > 0 ? 'text-ally font-bold' : 'text-hostile'}>
              60MM HE BOMBS: {hud.droneBombsRemaining}
            </span>
          </div>

          <div className="relative w-56 h-56 rounded-full border-2 border-accent/80 flex items-center justify-center">
            <div className="absolute inset-x-4 top-1/2 h-px bg-accent/70" />
            <div className="absolute inset-y-4 left-1/2 w-px bg-accent/70" />
            <div className="w-12 h-12 rounded-full border border-hostile/90 flex items-center justify-center">
              <div className="w-2 h-2 rounded-full bg-hostile" />
            </div>
          </div>

          <div className="tactical-glass px-5 py-2 rounded-xs font-mono text-xs text-text-primary">
            [WASD] FLY DRONE • [MOUSE] AIM BOMB SIGHT • [LMB] DROP 60MM HE BOMB • [SPACE / C] ALTITUDE • [X] EXIT FPV
          </div>
        </div>
      )}

      {/* Top Row: Topographic Radar & Squad Roles | Compass + Faction Score | Kill Feed */}
      <div className="absolute top-hud-edge inset-x-hud-edge flex items-start justify-between gap-gap-std">
        <div className="flex flex-col gap-gap-tight">
          <MinimapCanvas
            playerX={hud.playerX}
            playerZ={hud.playerZ}
            playerYaw={hud.playerYaw}
            entities={hud.minimapEntities}
            objectives={hud.objectives}
            navigation={hud.navigation}
            language={lang}
            onOpenFullMap={() => gameEngineSingleton.setTacticalMapOpen(true)}
          />
          <div className="tactical-glass px-3 py-1 rounded-xs font-mono text-2xs text-text-secondary flex items-center justify-between font-myanmar">
            <span>
              <strong className={hud.playerFaction === 'TATMADAW' ? 'text-tatmadaw' : 'text-eao'}>
                {formatFactionLabel(hud.playerFaction, lang)}
              </strong>
            </span>
            <span className="text-accent">{hud.stance}</span>
          </div>

          {hud.playerFaction === 'EAO' && !hud.isDroneFpActive && (
            <div className="tactical-glass px-2.5 py-1 rounded-xs font-mono text-2xs text-accent border border-accent/40 font-myanmar">
              {tText(
                '[X] LAUNCH EAO BOMBER DRONE (2x HE BOMBS)',
                '[X] EAO ဗုံးကြဲဒရုန်း လွှတ်တင်ရန်',
                lang
              )}
            </div>
          )}

          {hud.squadRoles.length > 0 && (
            <div className="tactical-glass px-2.5 py-1.5 rounded-xs space-y-1 w-72">
              <div className="flex items-center justify-between font-mono text-2xs text-text-muted font-myanmar">
                <span>
                  {tCompact('ALLIED PLATOON', 'မဟာမိတ်တပ်စိတ်', lang)} (
                  {hud.squadRoles.filter((x) => x.alive).length}/{hud.squadRoles.length})
                </span>
                {mHud && (
                  <span className="text-accent">
                    {formatSquadCommandLabel(mHud.squadCommand, lang)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-0.5">
                {hud.squadRoles.map((m) => (
                  <Badge key={m.id} variant={m.alive ? 'ally' : 'hostile'}>
                    {shortRoleLabel(m.role)} {m.alive ? `${m.hpPct}%` : 'KIA'}
                  </Badge>
                ))}
              </div>
              {mHud && (
                <div className="pt-1 border-t border-surface-border font-mono text-2xs text-text-secondary font-myanmar">
                  {tText(
                    '[G] FOLLOW • [H] HOLD • [J] REGROUP',
                    '[G] လိုက်ပါ • [H] နေရာယူ • [J] ပြန်စုဖွဲ့',
                    lang
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live Tactical Mission Objectives Checklist */}
          {mHud && (
            <Card variant="glass" size="sm" className="w-72 space-y-1.5">
              <div className="flex items-center justify-between border-b border-surface-border pb-1 font-myanmar">
                <span className="font-mono text-2xs text-accent font-semibold">
                  {mHud.codeName}
                </span>
                <Badge variant="neutral">{formatDifficultyLabel(mHud.difficulty, lang)}</Badge>
              </div>
              <div className="space-y-1">
                {mHud.objectives.map((obj) => (
                  <div
                    key={obj.id}
                    className={`flex items-start justify-between gap-2 text-xs font-myanmar ${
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
                        <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                      ) : obj.status === 'FAILED' ? (
                        <XCircle className="w-3.5 h-3.5 text-hostile shrink-0 mt-0.5" />
                      ) : obj.optional ? (
                        <Star className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-ally shrink-0 mt-0.5" />
                      )}
                      <span>{tText(obj.title, obj.titleMm, lang)}</span>
                    </span>
                    {obj.progressText && (
                      <span className="font-mono text-2xs text-accent shrink-0">
                        {obj.progressText}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Center Compass Bearing Strip + Faction Warfare Scoreboard */}
        <div className="flex flex-col items-center gap-gap-tight">
          <div className="tactical-glass px-4 py-1 rounded-xs font-mono text-2xs text-text-secondary flex items-center gap-4">
            <span className="inline-flex items-center gap-1 text-accent font-semibold">
              <Compass className="w-3.5 h-3.5" />
              {String(hud.compassDeg).padStart(3, '0')}° {cardinalFromDeg(hud.compassDeg)}
            </span>
            <span className="text-surface-border">|</span>
            <span className="inline-flex items-center gap-1 text-text-primary">
              <MapPin className="w-3.5 h-3.5 text-ally" />
              {hud.regionName}
            </span>
            {hud.navigation && (
              <>
                <span className="text-surface-border">|</span>
                <span className="inline-flex items-center gap-1.5 text-accent font-bold">
                  <span
                    className="inline-block transition-transform duration-100"
                    style={{
                      transform: `rotate(${hud.navigation.bearingDeg - hud.compassDeg - 90}deg)`,
                    }}
                  >
                    ➤
                  </span>
                  <span>
                    STEP {hud.navigation.activeStepNumber}/{hud.navigation.totalSteps} •{' '}
                    {hud.navigation.distanceMeters}m {cardinalFromDeg(hud.navigation.bearingDeg)}
                  </span>
                </span>
              </>
            )}
          </div>

          {mHud ? (
            <div className="flex flex-col items-center gap-gap-tight min-w-80">
              {/* Enemy AI Behavior State Machine Telemetry */}
              <div
                className={`px-4 py-1 rounded-xs border font-mono text-xs font-semibold font-myanmar ${
                  alertBadgeStyle(mHud.alertState, lang).classes
                }`}
              >
                {alertBadgeStyle(mHud.alertState, lang).label}
              </div>

              <Card variant="glass" size="sm" className="w-full text-center space-y-1.5">
                <div className="flex items-center justify-between gap-4">
                  <div className="text-left">
                    <div className="font-mono text-2xs text-accent font-myanmar">
                      {formatMissionTypeLabel(mHud.type, lang)}
                    </div>
                    <div className="font-display text-sm sm:text-base uppercase text-text-primary font-myanmar">
                      {tText(mHud.title, mHud.titleMm, lang)}
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div className="text-2xs text-text-muted font-myanmar">
                      {tCompact('TIME', 'အချိန်', lang)}
                    </div>
                    <div className="text-lg text-text-primary font-bold">
                      {formatClock(mHud.remainingTimeSec)}
                    </div>
                  </div>
                </div>

                <div className="pt-1 border-t border-surface-border flex items-center justify-between font-mono text-2xs text-text-secondary font-myanmar">
                  <span className="text-ally">
                    {tCompact('ALLIES', 'မဟာမိတ်', lang)}: {hud.alliesAlive}/{hud.alliesTotal}
                  </span>
                  <span className="text-hostile">
                    {tCompact('HOSTILES', 'ရန်သူ', lang)}: {hud.enemiesAlive}/{hud.enemiesTotal} (
                    {Math.max(0, hud.enemiesTotal - hud.enemiesAlive)} KIA)
                  </span>
                </div>

                {/* Functional Capture Zone Progress & Contested Status */}
                {mHud.captureZones.map((cz) => (
                  <div
                    key={cz.id}
                    className={`p-2 rounded-xs border text-left space-y-1 ${
                      cz.isContested
                        ? 'bg-alert-suspicious-muted border-alert-suspicious'
                        : 'bg-surface-muted border-surface-border'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-2xs font-myanmar">
                      <span className="text-text-primary font-semibold">
                        {tText(cz.name, cz.nameMm, lang)}
                      </span>
                      {cz.completed ? (
                        <span className="text-success font-bold shrink-0">
                          {tCompact('SECURED', 'သိမ်းပိုက်ပြီး', lang)}
                        </span>
                      ) : cz.isContested ? (
                        <span className="text-warning font-bold inline-flex items-center gap-1 shrink-0">
                          <AlertTriangle className="w-3 h-3" />{' '}
                          {tCompact('CONTESTED', 'တိုက်ပွဲဖြစ်နေသည်', lang)}
                        </span>
                      ) : !cz.isEligible ? (
                        <span className="text-hostile shrink-0">
                          {tCompact('CLEAR GARRISON', 'ရန်သူအရင်ရှင်းပါ', lang)}
                        </span>
                      ) : (
                        <span className="text-ally shrink-0">
                          {cz.progressPct}% (ALLY {cz.allyCount} / ENM {cz.enemyCount})
                        </span>
                      )}
                    </div>
                    <ProgressBar
                      value={cz.progressPct}
                      max={100}
                      variant={
                        cz.completed ? 'success' : cz.isContested ? 'hostile' : 'ally'
                      }
                      size="sm"
                    />
                  </div>
                ))}

                {/* VIP Escort / Rescue Health Bar */}
                {mHud.vipPrompt && (
                  <div className="p-2 rounded-xs bg-surface-muted border border-surface-border text-left space-y-1">
                    <div className="flex justify-between font-mono text-2xs font-myanmar">
                      <span className="text-ally font-semibold">
                        VIP // {mHud.vipPrompt.callsign}{' '}
                        {mHud.vipPrompt.isRescued
                          ? `(${tCompact('ESCORTING', 'လိုက်ပါပို့ဆောင်နေသည်', lang)})`
                          : `(${tCompact('CAPTIVE', 'ဖမ်းဆီးခံ', lang)})`}
                      </span>
                      <span className="text-text-primary">{mHud.vipPrompt.hpPct}% HP</span>
                    </div>
                    <ProgressBar
                      value={mHud.vipPrompt.hpPct}
                      max={100}
                      variant={mHud.vipPrompt.hpPct > 40 ? 'success' : 'hostile'}
                      size="sm"
                    />
                  </div>
                )}

                {/* Base Defense Target Integrity Bar */}
                {mHud.defensePrompt && (
                  <div className="p-2 rounded-xs bg-surface-muted border border-surface-border text-left space-y-1">
                    <div className="flex justify-between font-mono text-2xs font-myanmar">
                      <span className="text-accent font-semibold">
                        {tText(mHud.defensePrompt.label, mHud.defensePrompt.labelMm, lang)}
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
              </Card>

              {mHud.notification && (
                <div className="tactical-glass-strong px-4 py-1.5 rounded-xs border border-accent text-center">
                  <div className="font-display text-sm uppercase tracking-wider text-accent">
                    {mHud.notification.title}
                  </div>
                  {mHud.notification.subtitle && (
                    <div className="font-mono text-2xs text-text-secondary">
                      {mHud.notification.subtitle}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <Card variant="glass" size="sm" className="min-w-80 text-center">
              <div className="flex items-center justify-between gap-4 font-display">
                <div className="text-left">
                  <div className="text-2xs font-mono text-tatmadaw">
                    MYANMAR ARMY {hud.playerFaction === 'TATMADAW' ? '(YOU)' : ''}
                  </div>
                  <div className="text-2xl font-bold text-tatmadaw">{hud.tatmadawScore}</div>
                </div>
                <div className="px-3 border-x border-surface-border">
                  <div className="text-2xs font-mono text-text-muted uppercase">
                    {hud.mode.replace('_', ' ')}
                  </div>
                  <div className="text-xl font-mono text-text-primary">
                    {formatClock(hud.matchTimerSec)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xs font-mono text-eao">
                    {hud.playerFaction === 'EAO' ? '(YOU) ' : ''}EAO FORCES
                  </div>
                  <div className="text-2xl font-bold text-eao">{hud.eaoScore}</div>
                </div>
              </div>

              {hud.mode !== 'PRACTICE_RANGE' && (
                <div className="mt-1.5 pt-1.5 border-t border-surface-border flex items-center justify-between font-mono text-2xs text-text-secondary gap-3">
                  <span className="inline-flex items-center gap-1 text-ally">
                    <Users className="w-3 h-3" /> ALLIES: {hud.alliesAlive}/{hud.alliesTotal} ALIVE
                  </span>
                  <span className="text-hostile">
                    HOSTILES: {hud.enemiesAlive}/{hud.enemiesTotal} ALIVE
                  </span>
                </div>
              )}

              {hud.mode === 'PRACTICE_RANGE' && (
                <div className="mt-1.5 pt-1.5 border-t border-surface-border flex justify-around font-mono text-2xs text-text-secondary gap-3">
                  <span>HITS: {hud.rangeTargetsHit}</span>
                  <span>ACC: {hud.rangeAccuracyPct}%</span>
                  <span className="text-accent">[0] CYCLE ALL 14 WEAPONS • [X] BOMBER DRONE</span>
                </div>
              )}

              {hud.objectives.length > 0 && (
                <div className="mt-2 pt-1.5 border-t border-surface-border flex items-center justify-center gap-2">
                  {hud.objectives.map((obj) => (
                    <Badge
                      key={obj.id}
                      variant={
                        obj.owner === hud.playerFaction
                          ? 'ally'
                          : obj.owner === 'NEUTRAL'
                            ? 'accent'
                            : 'hostile'
                      }
                    >
                      {obj.label}{' '}
                      {obj.captureProgress > 0.05 ? `${Math.round(obj.captureProgress * 100)}%` : ''}
                    </Badge>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>

        {/* Right Kill Feed & Performance Readout */}
        <div className="flex flex-col items-end gap-gap-tight min-w-64">
          {gameEngineSingleton.settings.showFps && (
            <div className="tactical-glass px-3 py-1 rounded-xs font-mono text-2xs text-text-secondary flex items-center gap-3">
              <span>FPS: {hud.fps}</span>
              {hud.isMultiplayerConnected && (
                <span className="inline-flex items-center gap-1 text-success">
                  <Wifi className="w-3 h-3" /> {hud.pingMs}ms
                </span>
              )}
            </div>
          )}

          {hud.killFeed.map((kf) => (
            <div
              key={kf.id}
              className="tactical-glass px-3 py-1 rounded-xs font-mono text-xs flex items-center gap-2"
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
              <span className="text-text-muted">[{kf.weaponName}]</span>
              {kf.headshot && <CrosshairIcon className="w-3.5 h-3.5 text-hostile" />}
              <span
                className={kf.victimTeam === hud.playerFaction ? 'text-ally' : 'text-hostile'}
              >
                {kf.victim}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Dynamic Center Crosshair + Hitmarker */}
      {hud.screen === 'IN_GAME' && hud.health > 0 && !hud.isDroneFpActive && (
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

      {/* Center [E] Rescue Hold Prompt */}
      {mHud?.vipPrompt?.canInteract && (
        <div className="fixed top-[56%] inset-x-0 flex flex-col items-center">
          <div className="tactical-glass-strong px-5 py-2.5 rounded-sm border border-ally w-72 space-y-1.5 text-center">
            <div className="font-mono text-xs text-ally font-bold">
              HOLD [E] TO RESCUE {mHud.vipPrompt.callsign}
            </div>
            <ProgressBar value={mHud.vipPrompt.holdProgressPct} max={100} variant="ally" size="sm" />
          </div>
        </div>
      )}

      {hud.scoreNotification && (
        <div className="fixed top-[62%] inset-x-0 flex flex-col items-center">
          <div className="font-display text-lg tracking-wider text-accent drop-shadow">
            {hud.scoreNotification.text}
          </div>
          {hud.scoreNotification.bonus && (
            <div className="font-mono text-xs text-text-primary">
              {hud.scoreNotification.bonus}
            </div>
          )}
        </div>
      )}

      {hud.health <= 0 && (
        <div className="fixed inset-0 flex items-center justify-center bg-bg-primary/55">
          <Card variant="strong" size="lg" className="text-center">
            <Skull className="w-10 h-10 text-hostile mx-auto mb-2" />
            <div className="font-display text-2xl text-hostile uppercase">WOUNDED IN ACTION</div>
            <div className="font-mono text-sm text-text-secondary mt-1">
              REDEPLOYING AT {hud.playerFaction} FORWARD BASE IN {hud.respawnCountdownSec}s...
            </div>
          </Card>
        </div>
      )}

      {scoreboardOpen && (
        <div className="fixed inset-0 flex items-center justify-center bg-bg-primary/60 p-8">
          <Card variant="strong" size="lg" className="w-full max-w-2xl">
            <div className="font-display text-lg uppercase tracking-wider mb-3 text-accent">
              FOREST WARFARE SQUAD ROSTER // {hud.mapName}
            </div>
            <DataTable
              columns={scoreboardCols}
              rows={hud.scoreboard}
              rowKey={(r) => r.id}
              highlightRow={(r) => r.isLocal}
            />
          </Card>
        </div>
      )}

      {/* Bottom Row: Health & Stamina | Photographic Weapon & Ammo Telemetry */}
      <div className="absolute bottom-hud-edge inset-x-hud-edge flex items-end justify-between">
        <Card variant="glass" size="md" className="w-72">
          <div className="flex items-center justify-between mb-1.5">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-text-secondary font-myanmar">
              <Shield className="w-4 h-4 text-ally" />{' '}
              {tCompact('SOLDIER VITALS', 'စစ်သည် ကျန်းမာရေး', lang)}
            </span>
            <span
              className={`font-display text-2xl font-bold ${
                isLowHp ? 'text-hostile' : 'text-text-primary'
              }`}
            >
              {hud.health} <span className="text-xs text-text-muted">/ {hud.maxHealth}</span>
            </span>
          </div>
          <ProgressBar
            value={hud.health}
            max={hud.maxHealth}
            variant={isLowHp ? 'hostile' : 'success'}
          />
          <div className="mt-2.5 flex items-center justify-between text-2xs font-mono text-text-muted mb-1 font-myanmar">
            <span>{tCompact('SPRINT STAMINA', 'သက်လုံ', lang)}</span>
            <span>{hud.stamina}%</span>
          </div>
          <ProgressBar value={hud.stamina} max={100} variant="ally" size="sm" />
        </Card>

        {!hud.pointerLocked && hud.screen === 'IN_GAME' && (
          <div className="tactical-glass px-4 py-2 rounded-xs font-mono text-xs text-accent">
            CLICK VIEWPORT TO LOCK AIM // [WASD] MOVE [RMB] ADS [R] RELOAD [1-3 / 0] SWITCH GUN
          </div>
        )}

        <Card variant="glass" size="md" className="w-80">
          {activeWeaponPhoto && (
            <div className="w-full h-14 mb-1.5 rounded-xs overflow-hidden bg-bg-elevated border border-surface-border flex items-center justify-center">
              <img
                src={activeWeaponPhoto}
                alt={hud.activeWeaponName}
                className="w-full h-full object-contain"
              />
            </div>
          )}

          <div className="flex items-center justify-between mb-1">
            <div>
              <div className="text-2xs font-mono text-text-muted">
                {hud.activeCategory} • {activeWeaponCfg.caliber}
              </div>
              <div className="font-display text-lg uppercase tracking-wider text-text-primary">
                {hud.activeWeaponName}
              </div>
            </div>
            <Badge variant="accent" size="md">
              {hud.fireMode}
            </Badge>
          </div>

          <div className="flex items-baseline justify-between border-t border-surface-border pt-2 mt-1">
            <div className="font-mono">
              <span
                className={`text-3xl font-bold ${
                  hud.ammoInMag <= 5 ? 'text-hostile' : 'text-text-primary'
                }`}
              >
                {String(hud.ammoInMag).padStart(2, '0')}
              </span>
              <span className="text-base text-text-muted ml-2">/ {hud.ammoReserve}</span>
            </div>
            <div className="flex flex-wrap justify-end gap-1 font-mono text-2xs">
              <Badge variant={hud.activeWeaponId === hud.primaryWeaponId ? 'accent' : 'neutral'}>
                [1] {WEAPON_REGISTRY[hud.primaryWeaponId].name.split(' ')[0]}
              </Badge>
              <Badge variant={hud.activeWeaponId === hud.secondaryWeaponId ? 'accent' : 'neutral'}>
                [2] {WEAPON_REGISTRY[hud.secondaryWeaponId].name.split(' ')[0]}
              </Badge>
              <Badge variant={hud.activeWeaponId === hud.heavyWeaponId ? 'accent' : 'neutral'}>
                [3] {WEAPON_REGISTRY[hud.heavyWeaponId].name.split(' ')[0]}
              </Badge>
            </div>
          </div>

          {hud.isReloading && (
            <div className="mt-2">
              <div className="flex justify-between font-mono text-2xs text-accent mb-1">
                <span>RELOADING ORDNANCE...</span>
                <span>{Math.round(hud.reloadProgress * 100)}%</span>
              </div>
              <ProgressBar value={hud.reloadProgress * 100} max={100} variant="accent" size="sm" />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
