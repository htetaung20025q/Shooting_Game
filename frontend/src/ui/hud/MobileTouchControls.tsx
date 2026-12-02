import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  Hand,
  HeartPulse,
  Plane,
  RotateCw,
  Shield,
  Target,
} from 'lucide-react';
import type { HudTelemetrySnapshot } from '../../contracts/game.contracts';
import { gameEngineSingleton } from '../../engine/GameEngine';
import type { MissionUiSnapshot } from '../../engine/mission/MissionUIController';
import { WEAPON_REGISTRY } from '../../engine/weapons/WeaponRegistry';
import { tCompact } from '../../i18n/localization';
import { Badge, ProgressBar } from '../primitives/Atoms';

interface MobileTouchControlsProps {
  readonly hud: HudTelemetrySnapshot;
  readonly mHud: MissionUiSnapshot['activeHud'];
}

export const MobileTouchControls: React.FC<MobileTouchControlsProps> = ({ hud, mHud }) => {
  const [knobOffset, setKnobOffset] = useState<{ readonly x: number; readonly y: number }>({
    x: 0,
    y: 0,
  });
  const [joystickActive, setJoystickActive] = useState(false);
  const [sprintingStick, setSprintingStick] = useState(false);
  const [firingHeld, setFiringHeld] = useState(false);
  const [crouched, setCrouched] = useState(false);

  const stickRef = useRef<HTMLDivElement | null>(null);
  const stickPointerIdRef = useRef<number | null>(null);
  const lookPointerIdRef = useRef<number | null>(null);
  const lookPrevRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const rightFirePointerIdRef = useRef<number | null>(null);
  const rightFirePrevRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const activeFireIdsRef = useRef<Set<number>>(new Set());

  const syncFireFromPointers = (): void => {
    const active = activeFireIdsRef.current.size > 0;
    setFiringHeld(active);
    gameEngineSingleton.setTouchFire(active);
  };

  useEffect(() => {
    const clearAllTouch = (): void => {
      stickPointerIdRef.current = null;
      lookPointerIdRef.current = null;
      rightFirePointerIdRef.current = null;
      activeFireIdsRef.current.clear();
      setJoystickActive(false);
      setSprintingStick(false);
      setFiringHeld(false);
      setKnobOffset({ x: 0, y: 0 });
      gameEngineSingleton.setTouchMoveVector(0, 0);
      gameEngineSingleton.setTouchFire(false);
      gameEngineSingleton.setTouchInteract(false);
    };

    window.addEventListener('blur', clearAllTouch);
    document.addEventListener('visibilitychange', clearAllTouch);
    return () => {
      window.removeEventListener('blur', clearAllTouch);
      document.removeEventListener('visibilitychange', clearAllTouch);
      clearAllTouch();
    };
  }, []);

  if (!hud.isTouchActive || hud.screen !== 'IN_GAME' || hud.isMapOpen || hud.health <= 0) {
    return null;
  }

  const lang = hud.language;
  const isAds = gameEngineSingleton.player.input.adsHeld;
  const isLowHp = hud.health <= 35;
  const canLaunchDrone =
    hud.playerFaction === 'EAO' ||
    hud.mode === 'PRACTICE_RANGE' ||
    hud.activeWeaponId === 'drone_bomber';

  const updateJoystickFromClient = (clientX: number, clientY: number): void => {
    const el = stickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.38;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0.001) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    const normX = maxR > 0 ? dx / maxR : 0;
    const normZ = maxR > 0 ? dy / maxR : 0;
    setKnobOffset({ x: dx, y: dy });
    setSprintingStick(normZ <= -0.82 && Math.abs(normX) < 0.65);
    gameEngineSingleton.setTouchMoveVector(normX, normZ);
  };

  const resetJoystick = (): void => {
    stickPointerIdRef.current = null;
    setJoystickActive(false);
    setSprintingStick(false);
    setKnobOffset({ x: 0, y: 0 });
    gameEngineSingleton.setTouchMoveVector(0, 0);
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Right-Screen Full-Height Touch Look Aim Surface */}
      <div
        className="absolute inset-y-0 left-[32%] right-0 pointer-events-auto touch-action-surface"
        onPointerDown={(e) => {
          if (lookPointerIdRef.current !== null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          lookPointerIdRef.current = e.pointerId;
          lookPrevRef.current = { x: e.clientX, y: e.clientY };
          void gameEngineSingleton.audio.unlockAndInit();
        }}
        onPointerMove={(e) => {
          if (lookPointerIdRef.current !== e.pointerId) return;
          const dx = e.clientX - lookPrevRef.current.x;
          const dy = e.clientY - lookPrevRef.current.y;
          lookPrevRef.current = { x: e.clientX, y: e.clientY };
          gameEngineSingleton.applyTouchLook(dx, dy);
        }}
        onPointerUp={(e) => {
          if (lookPointerIdRef.current === e.pointerId) {
            lookPointerIdRef.current = null;
          }
        }}
        onPointerCancel={(e) => {
          if (lookPointerIdRef.current === e.pointerId) {
            lookPointerIdRef.current = null;
          }
        }}
      />

      {/* Top-Left Beside Compact Radar: Squad Command Strip (Zero overlap with left stick in landscape!) */}
      {mHud && (
        <div
          className="fixed left-[116px] top-2.5 sm:top-3 pointer-events-auto flex items-center gap-1"
          style={{
            paddingTop: 'var(--safe-top)',
            paddingLeft: 'var(--safe-left)',
          }}
        >
          {(
            [
              { cmd: 'FOLLOW', label: lang === 'MM' ? 'လိုက်' : 'FLW' },
              { cmd: 'HOLD', label: lang === 'MM' ? 'ရပ်' : 'HLD' },
              { cmd: 'REGROUP', label: lang === 'MM' ? 'စု' : 'GRP' },
            ] as const
          ).map((o) => (
            <button
              key={o.cmd}
              type="button"
              onClick={() =>
                gameEngineSingleton.missionManager?.issueSquadCommand(
                  o.cmd,
                  gameEngineSingleton.player.feetPos
                )
              }
              className={`px-2 py-1 rounded-xs border font-mono text-[10px] font-myanmar ${
                mHud.squadCommand === o.cmd
                  ? 'bg-accent text-accent-contrast border-accent font-bold'
                  : 'bg-surface-strong/85 text-text-secondary border-surface-border'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      {/* Bottom-Left Landscape Ergonomics: Secondary Left FIRE Trigger + Virtual Analog MOVE Stick */}
      <div
        className="fixed left-3 bottom-2.5 sm:left-4 sm:bottom-3 pointer-events-none flex flex-col items-start gap-2"
        style={{
          paddingLeft: 'var(--safe-left)',
          paddingBottom: 'var(--safe-bottom)',
        }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Left Shoot Button"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              activeFireIdsRef.current.add(e.pointerId);
              syncFireFromPointers();
            }}
            onPointerUp={(e) => {
              activeFireIdsRef.current.delete(e.pointerId);
              syncFireFromPointers();
            }}
            onPointerCancel={(e) => {
              activeFireIdsRef.current.delete(e.pointerId);
              syncFireFromPointers();
            }}
            className={`pointer-events-auto w-11 h-11 rounded-full touch-fire-pad flex items-center justify-center font-mono text-[9px] font-bold ${
              firingHeld ? 'scale-95 shadow-glow' : ''
            }`}
          >
            <Target className="w-5 h-5 text-hostile" />
          </button>
          {sprintingStick && <Badge variant="accent">SPRINT LOCK</Badge>}
        </div>

        <div
          ref={stickRef}
          onPointerDown={(e) => {
            if (stickPointerIdRef.current !== null) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            stickPointerIdRef.current = e.pointerId;
            setJoystickActive(true);
            void gameEngineSingleton.audio.unlockAndInit();
            updateJoystickFromClient(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (stickPointerIdRef.current !== e.pointerId) return;
            updateJoystickFromClient(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (stickPointerIdRef.current === e.pointerId) resetJoystick();
          }}
          onPointerCancel={(e) => {
            if (stickPointerIdRef.current === e.pointerId) resetJoystick();
          }}
          className={`pointer-events-auto relative w-[108px] h-[108px] sm:w-[116px] sm:h-[116px] rounded-full touch-joystick-base flex items-center justify-center ${
            joystickActive ? 'border-accent' : ''
          }`}
        >
          <span className="absolute top-1 font-mono text-[9px] text-text-muted pointer-events-none">
            ▲
          </span>
          <span className="absolute bottom-1 font-mono text-[9px] text-text-muted pointer-events-none">
            MOVE
          </span>
          <span className="absolute left-1.5 font-mono text-[9px] text-text-muted pointer-events-none">
            ◀
          </span>
          <span className="absolute right-1.5 font-mono text-[9px] text-text-muted pointer-events-none">
            ▶
          </span>
          <div
            className="w-11 h-11 rounded-full touch-joystick-knob pointer-events-none transition-transform duration-75"
            style={{
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
            }}
          />
        </div>
      </div>

      {/* Center-Bottom Integrated Mobile Shooter Bar: HP + Stamina + Ammo + [1][2][3] */}
      <div
        className="fixed bottom-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 pointer-events-none max-w-[46vw] sm:max-w-md"
        style={{ paddingBottom: 'var(--safe-bottom)' }}
      >
        {mHud?.vipPrompt?.canInteract && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              gameEngineSingleton.setTouchInteract(true);
            }}
            onPointerUp={() => gameEngineSingleton.setTouchInteract(false)}
            onPointerCancel={() => gameEngineSingleton.setTouchInteract(false)}
            className="pointer-events-auto touch-action-surface px-4 py-1.5 rounded-sm bg-ally-muted border-2 border-ally text-text-primary font-mono text-xs font-bold flex flex-col items-center gap-1 min-w-44 shadow-panel"
          >
            <span className="inline-flex items-center gap-1.5 font-myanmar">
              <Hand className="w-4 h-4 text-ally" />
              {tCompact(`HOLD RESCUE ${mHud.vipPrompt.callsign}`, 'ဖိထား၍ ကယ်တင်ပါ', lang)}
            </span>
            <ProgressBar
              value={mHud.vipPrompt.holdProgressPct}
              max={100}
              variant="ally"
              size="sm"
            />
          </button>
        )}

        {/* Slim Integrated HP + Stamina + Medkit Strip */}
        <div className="pointer-events-auto tactical-glass px-2.5 py-1 rounded-xs flex items-center gap-2 font-mono text-[10px] w-full">
          <Shield className={`w-3.5 h-3.5 shrink-0 ${isLowHp ? 'text-hostile' : 'text-ally'}`} />
          <span className={`font-bold shrink-0 ${isLowHp ? 'text-hostile' : 'text-text-primary'}`}>
            {hud.health}
          </span>
          <div className="flex-1 min-w-16">
            <ProgressBar
              value={hud.health}
              max={hud.maxHealth}
              variant={isLowHp ? 'hostile' : 'success'}
              size="sm"
            />
          </div>
          <button
            type="button"
            disabled={hud.medkits <= 0 || hud.health >= hud.maxHealth || hud.isHealing}
            onClick={() => gameEngineSingleton.triggerSelfHeal()}
            className={`px-1.5 py-0.5 rounded-xs border font-mono text-[9px] font-bold inline-flex items-center gap-1 shrink-0 ${
              hud.isHealing
                ? 'bg-success text-accent-contrast border-success'
                : hud.health < hud.maxHealth && hud.medkits > 0
                  ? 'bg-success/20 text-success border-success'
                  : 'bg-surface-muted text-text-muted border-surface-border opacity-60'
            }`}
          >
            <HeartPulse className="w-3 h-3" />
            {hud.isHealing ? `${Math.round(hud.healProgress * 100)}%` : `×${hud.medkits}`}
          </button>
        </div>

        {/* Weapon Quick Slots [1][2][3] & Live Ammo Counter */}
        <div className="pointer-events-auto tactical-glass px-2 py-1 rounded-sm flex items-center gap-1.5 overflow-x-auto max-w-full">
          <div className="font-mono text-xs pr-1.5 border-r border-surface-border shrink-0">
            <span className={hud.ammoInMag <= 5 ? 'text-hostile font-bold' : 'text-text-primary font-bold'}>
              {String(hud.ammoInMag).padStart(2, '0')}
            </span>
            <span className="text-text-muted text-[10px]">/{hud.ammoReserve}</span>
          </div>
          {(
            [
              { slot: 0 as const, id: hud.primaryWeaponId, tag: '1' },
              { slot: 1 as const, id: hud.secondaryWeaponId, tag: '2' },
              { slot: 2 as const, id: hud.heavyWeaponId, tag: '3' },
            ] as const
          ).map((s) => (
            <button
              key={s.tag}
              type="button"
              onClick={() => gameEngineSingleton.switchToWeaponSlot(s.slot)}
              className={`px-1.5 py-1 rounded-xs border font-mono text-[10px] shrink-0 transition-colors ${
                !hud.artillery?.equipped && hud.activeWeaponId === s.id
                  ? 'bg-accent text-accent-contrast border-accent font-bold'
                  : 'bg-surface-muted text-text-secondary border-surface-border'
              }`}
            >
              [{s.tag}] {WEAPON_REGISTRY[s.id].name.split(' ')[0]}
            </button>
          ))}
          {hud.artillery?.available && (
            <button
              type="button"
              onClick={() => gameEngineSingleton.selectArtillerySlot()}
              className={`px-1.5 py-1 rounded-xs border font-mono text-[10px] shrink-0 transition-colors ${
                hud.artillery.equipped
                  ? 'bg-hostile text-text-primary border-hostile font-bold'
                  : 'bg-hostile-muted text-hostile border-hostile/60'
              }`}
            >
              [4] 120MM ({hud.artillery.salvosRemaining})
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Right Mobile Shooter Cluster: Big SHOOT + SCOPE (ADS) + RELOAD + JUMP + CROUCH + UAV */}
      <div
        className="fixed right-3 bottom-2.5 sm:right-4 sm:bottom-3 pointer-events-none flex items-end gap-2"
        style={{
          paddingRight: 'var(--safe-right)',
          paddingBottom: 'var(--safe-bottom)',
        }}
      >
        <div className="flex flex-col items-end gap-1.5">
          {hud.activeVehicle?.isHelicopter && hud.activeVehicle?.isDriver && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onPointerDown={() => gameEngineSingleton.setTouchHeliAltitude(true, false)}
                onPointerUp={() => gameEngineSingleton.setTouchHeliAltitude(false, false)}
                onPointerCancel={() => gameEngineSingleton.setTouchHeliAltitude(false, false)}
                className="pointer-events-auto h-8 px-2.5 rounded-sm border font-mono text-[10px] font-bold bg-ally-muted text-ally border-ally"
              >
                ▲ UP
              </button>
              <button
                type="button"
                onPointerDown={() => gameEngineSingleton.setTouchHeliAltitude(false, true)}
                onPointerUp={() => gameEngineSingleton.setTouchHeliAltitude(false, false)}
                onPointerCancel={() => gameEngineSingleton.setTouchHeliAltitude(false, false)}
                className="pointer-events-auto h-8 px-2.5 rounded-sm border font-mono text-[10px] font-bold tactical-glass text-text-primary border-surface-border"
              >
                ▼ DN
              </button>
            </div>
          )}
          {(hud.nearbyVehiclePrompt || hud.activeVehicle) && (
            <button
              type="button"
              onClick={() => {
                gameEngineSingleton.setTouchInteract(true);
                window.setTimeout(() => gameEngineSingleton.setTouchInteract(false), 60);
              }}
              className="pointer-events-auto h-8 px-2.5 rounded-sm border font-mono text-[10px] font-bold inline-flex items-center gap-1 bg-accent text-accent-contrast border-accent"
            >
              {hud.activeVehicle ? 'EXIT VEHICLE' : 'DRIVE / RIDE'}
            </button>
          )}
          {canLaunchDrone && (
            <button
              type="button"
              onClick={() => gameEngineSingleton.toggleDroneMode()}
              className={`pointer-events-auto h-8 px-2.5 rounded-sm border font-mono text-[10px] font-bold inline-flex items-center gap-1 ${
                hud.isDroneFpActive
                  ? 'bg-accent text-accent-contrast border-accent'
                  : 'tactical-glass text-accent border-accent/60'
              }`}
            >
              <Plane className="w-3.5 h-3.5" />
              {hud.isDroneFpActive ? 'EXIT UAV' : 'UAV'}
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCrouched((c) => !c);
                gameEngineSingleton.toggleTouchCrouch();
              }}
              aria-label="Crouch"
              className={`pointer-events-auto w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex flex-col items-center justify-center font-mono text-[8px] font-bold ${
                crouched || hud.stance === 'CROUCH'
                  ? 'bg-accent text-accent-contrast border-accent'
                  : 'tactical-glass text-text-primary border-surface-border'
              }`}
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <span>DUCK</span>
            </button>

            <button
              type="button"
              onClick={() => gameEngineSingleton.triggerTouchJump()}
              aria-label="Jump"
              className="pointer-events-auto w-10 h-10 sm:w-11 sm:h-11 rounded-full tactical-glass border border-surface-border text-text-primary flex flex-col items-center justify-center font-mono text-[8px] font-bold active:border-accent"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>JUMP</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => gameEngineSingleton.triggerTouchReload()}
              aria-label="Reload"
              className={`pointer-events-auto w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex flex-col items-center justify-center font-mono text-[9px] font-bold ${
                hud.isReloading
                  ? 'bg-accent text-accent-contrast border-accent'
                  : hud.ammoInMag <= 5
                    ? 'tactical-glass text-hostile border-hostile animate-pulse'
                    : 'tactical-glass text-text-primary border-surface-border'
              }`}
            >
              <RotateCw className={`w-3.5 h-3.5 ${hud.isReloading ? 'animate-spin' : ''}`} />
              <span>{hud.isReloading ? `${Math.round(hud.reloadProgress * 100)}%` : 'RLD'}</span>
            </button>

            <button
              type="button"
              onClick={() => gameEngineSingleton.toggleTouchAds()}
              aria-label="Scope Aim Down Sights"
              className={`pointer-events-auto w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex flex-col items-center justify-center font-mono text-[9px] font-bold ${
                isAds || hud.isAds
                  ? 'bg-accent text-accent-contrast border-accent'
                  : 'tactical-glass text-ally border-ally/60'
              }`}
            >
              <Crosshair className="w-4 h-4" />
              <span>SCOPE</span>
            </button>
          </div>
        </div>

        {/* Big Right Thumb SHOOT Trigger (Hold + Track Aim Simultaneously) */}
        <button
          type="button"
          aria-label="Shoot Weapon"
          onPointerDown={(e) => {
            if (rightFirePointerIdRef.current !== null) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            rightFirePointerIdRef.current = e.pointerId;
            rightFirePrevRef.current = { x: e.clientX, y: e.clientY };
            activeFireIdsRef.current.add(e.pointerId);
            syncFireFromPointers();
          }}
          onPointerMove={(e) => {
            if (rightFirePointerIdRef.current !== e.pointerId) return;
            const dx = e.clientX - rightFirePrevRef.current.x;
            const dy = e.clientY - rightFirePrevRef.current.y;
            rightFirePrevRef.current = { x: e.clientX, y: e.clientY };
            gameEngineSingleton.applyTouchLook(dx, dy);
          }}
          onPointerUp={(e) => {
            if (rightFirePointerIdRef.current === e.pointerId) {
              rightFirePointerIdRef.current = null;
            }
            activeFireIdsRef.current.delete(e.pointerId);
            syncFireFromPointers();
          }}
          onPointerCancel={(e) => {
            if (rightFirePointerIdRef.current === e.pointerId) {
              rightFirePointerIdRef.current = null;
            }
            activeFireIdsRef.current.delete(e.pointerId);
            syncFireFromPointers();
          }}
          className={`pointer-events-auto w-[74px] h-[74px] sm:w-20 sm:h-20 rounded-full touch-fire-pad flex flex-col items-center justify-center font-display text-xs uppercase tracking-wider text-text-primary transition-transform ${
            firingHeld ? 'scale-95 shadow-glow' : ''
          }`}
        >
          <Target className="w-7 h-7 text-hostile" />
          <span className="font-mono text-[10px] font-bold">
            {hud.isDroneFpActive
              ? 'BOMB'
              : hud.activeVehicle?.isHelicopter && hud.activeVehicle?.isDriver
                ? '20MM'
                : hud.activeVehicle?.isTank && hud.activeVehicle?.isDriver
                  ? '105MM'
                  : lang === 'MM'
                    ? 'ပစ်'
                    : 'SHOOT'}
          </span>
        </button>
      </div>
    </div>
  );
};
