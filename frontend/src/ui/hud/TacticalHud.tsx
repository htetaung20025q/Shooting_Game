import React from 'react';
import { Compass, Crosshair as CrosshairIcon, MapPin, Shield, Skull, Users, Wifi } from 'lucide-react';
import { useHudTelemetry } from '../../store/useGameStore';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { WEAPON_REGISTRY } from '../../engine/weapons/WeaponRegistry';
import { weaponStudioService } from '../../engine/renderer/WeaponStudioRenderer';
import { Badge, Card, DataTable, ProgressBar } from '../primitives/Atoms';
import { MinimapCanvas } from './MinimapCanvas';
import type { ScoreboardRow, SoldierRole } from '../../contracts/game.contracts';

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
    case 'HEAVY':
      return 'HVY';
    case 'SUPPORT':
      return 'SUP';
    default:
      return 'RFL';
  }
}

export const TacticalHud: React.FC = () => {
  const hud = useHudTelemetry();
  if (hud.screen === 'MAIN_MENU') return null;

  const isLowHp = hud.health > 0 && hud.health <= 35;
  const showSniperScope =
    hud.isAds && (hud.activeWeaponId === 'awm_sniper' || hud.activeWeaponId === 'svd_marksman');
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
      {(isLowHp || hud.damageIndicators.length > 0) && (
        <div
          className={`fixed inset-0 transition-opacity duration-200 border-8 border-hostile/40 ${
            isLowHp ? 'bg-hostile-muted animate-pulse' : 'bg-hostile-muted/40'
          }`}
        />
      )}

      {showSniperScope && (
        <div className="fixed inset-0 flex items-center justify-center bg-bg-primary/70">
          <div className="relative w-[60vh] h-[60vh] rounded-full border-4 border-text-primary/80 shadow-panel overflow-hidden">
            <div className="absolute inset-x-0 top-1/2 h-px bg-text-primary/80" />
            <div className="absolute inset-y-0 left-1/2 w-px bg-text-primary/80" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-lg bg-hostile" />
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
          />
          <div className="tactical-glass px-3 py-1 rounded-xs font-mono text-2xs text-text-secondary flex items-center justify-between">
            <span>
              <strong className={hud.playerFaction === 'TATMADAW' ? 'text-tatmadaw' : 'text-eao'}>
                {hud.playerFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO FORCES'}
              </strong>
            </span>
            <span className="text-accent">{hud.stance}</span>
          </div>

          {hud.squadRoles.length > 0 && (
            <div className="tactical-glass px-2.5 py-1.5 rounded-xs space-y-1">
              <div className="font-mono text-2xs text-text-muted">ALLIED SQUAD ROLES</div>
              <div className="flex flex-wrap gap-1">
                {hud.squadRoles.map((m) => (
                  <Badge key={m.id} variant={m.alive ? 'ally' : 'neutral'}>
                    {shortRoleLabel(m.role)} {m.alive ? `${m.hpPct}%` : 'KIA'}
                  </Badge>
                ))}
              </div>
            </div>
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
          </div>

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
              <div className="mt-1.5 pt-1.5 border-t border-surface-border flex items-center justify-between font-mono text-2xs text-text-secondary">
                <span className="inline-flex items-center gap-1 text-ally">
                  <Users className="w-3 h-3" /> ALLIED ALIVE: {hud.alliesAlive}
                </span>
                <span className="text-hostile">HOSTILE ALIVE: {hud.enemiesAlive}</span>
              </div>
            )}

            {hud.mode === 'PRACTICE_RANGE' && (
              <div className="mt-1.5 pt-1.5 border-t border-surface-border flex justify-around font-mono text-2xs text-text-secondary gap-3">
                <span>HITS: {hud.rangeTargetsHit}</span>
                <span>ACC: {hud.rangeAccuracyPct}%</span>
                <span className="text-accent">[0] CYCLE ALL 13 WEAPONS</span>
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
      {hud.screen === 'IN_GAME' && hud.health > 0 && (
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
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-text-secondary">
              <Shield className="w-4 h-4 text-ally" /> SOLDIER VITALS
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
          <div className="mt-2.5 flex items-center justify-between text-2xs font-mono text-text-muted mb-1">
            <span>SPRINT STAMINA</span>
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
