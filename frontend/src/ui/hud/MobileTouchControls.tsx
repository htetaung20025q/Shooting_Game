import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  Hand,
  Plane,
  RotateCw,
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
  const firePointerIdRef = useRef<number | null>(null);
  const firePrevRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    const clearAllTouch = (): void => {
      stickPointerIdRef.current = null;
      lookPointerIdRef.current = null;
      firePointerIdRef.current = null;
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
      {/* Right-Screen Touch Aim Zone (drag anywhere to look 360°) */}
      <div
        className="absolute inset-y-0 left-[34%] right-0 pointer-events-auto touch-action-surface"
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

      {/* Top-Left-Under Radar: Quick Squad Orders on Mobile Campaign */}
      {mHud && (
        <div
          className="fixed left-3 top-[172px] pointer-events-auto flex items-center gap-1"
          style={{ paddingLeft: 'var(--safe-left)' }}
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
              className={`px-2 py-1 rounded-xs border font-mono text-2xs font-myanmar ${
                mHud.squadCommand === o.cmd
                  ? 'bg-accent text-accent-contrast border-accent font-bold'
                  : 'bg-surface-strong text-text-secondary border-surface-border'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      {/* Bottom-Left: Virtual Analog Movement Joystick + Compact Vitals */}
      <div
        className="fixed left-4 bottom-4 pointer-events-none flex flex-col items-start gap-2"
        style={{
          paddingLeft: 'var(--safe-left)',
          paddingBottom: 'var(--safe-bottom)',
        }}
      >
        <div className="tactical-glass px-2.5 py-1 rounded-xs font-mono text-2xs flex items-center gap-2">
          <span className={hud.health <= 35 ? 'text-hostile font-bold' : 'text-ally font-bold'}>
            HP {hud.health}
          </span>
          <span className="text-text-muted">|</span>
          <span className="text-text-secondary">STM {hud.stamina}%</span>
          {sprintingStick && <Badge variant="accent">RUN</Badge>}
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
          className={`pointer-events-auto relative w-28 h-28 sm:w-32 sm:h-32 rounded-full touch-joystick-base flex items-center justify-center ${
            joystickActive ? 'border-accent' : ''
          }`}
        >
          <div
            className="w-12 h-12 rounded-full touch-joystick-knob pointer-events-none transition-transform duration-75"
            style={{
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
            }}
          />
          <span className="absolute bottom-1.5 font-mono text-2xs text-text-muted pointer-events-none">
            MOVE
          </span>
        </div>
      </div>

      {/* Center-Bottom: Contextual Rescue [E] & Compact Weapon Slot Switcher */}
      <div
        className="fixed bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none"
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
            className="pointer-events-auto touch-action-surface px-4 py-2 rounded-sm bg-ally-muted border-2 border-ally text-text-primary font-mono text-xs font-bold flex flex-col items-center gap-1 min-w-44 shadow-panel"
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

        {/* Weapon Slots [1][2][3] & Live Ammo Readout */}
        <div className="pointer-events-auto tactical-glass px-2.5 py-1.5 rounded-sm flex items-center gap-2">
          <div className="font-mono text-xs pr-1 border-r border-surface-border">
            <span className={hud.ammoInMag <= 5 ? 'text-hostile font-bold' : 'text-text-primary font-bold'}>
              {String(hud.ammoInMag).padStart(2, '0')}
            </span>
            <span className="text-text-muted">/{hud.ammoReserve}</span>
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
              className={`px-2 py-1 rounded-xs border font-mono text-2xs transition-colors ${
                hud.activeWeaponId === s.id
                  ? 'bg-accent text-accent-contrast border-accent font-bold'
                  : 'bg-surface-muted text-text-secondary border-surface-border'
              }`}
            >
              [{s.tag}] {WEAPON_REGISTRY[s.id].name.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom-Right: Hold-and-Track FIRE Button, ADS Scope, Reload, Jump, Crouch & UAV */}
      <div
        className="fixed right-4 bottom-4 pointer-events-none flex items-end gap-2.5"
        style={{
          paddingRight: 'var(--safe-right)',
          paddingBottom: 'var(--safe-bottom)',
        }}
      >
        <div className="flex flex-col items-end gap-2">
          {canLaunchDrone && (
            <button
              type="button"
              onClick={() => gameEngineSingleton.toggleDroneMode()}
              className={`pointer-events-auto h-10 px-3 rounded-sm border font-mono text-2xs font-bold inline-flex items-center gap-1 ${
                hud.isDroneFpActive
                  ? 'bg-accent text-accent-contrast border-accent'
                  : 'tactical-glass text-accent border-accent/60'
              }`}
            >
              <Plane className="w-3.5 h-3.5" />
              {hud.isDroneFpActive ? 'EXIT UAV' : 'UAV'}
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCrouched((c) => !c);
                gameEngineSingleton.toggleTouchCrouch();
              }}
              aria-label="Crouch"
              className={`pointer-events-auto w-11 h-11 rounded-full border flex items-center justify-center font-mono text-2xs font-bold ${
                crouched || hud.stance === 'CROUCH'
                  ? 'bg-accent text-accent-contrast border-accent'
                  : 'tactical-glass text-text-primary border-surface-border'
              }`}
            >
              <ArrowDown className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => gameEngineSingleton.triggerTouchJump()}
              aria-label="Jump"
              className="pointer-events-auto w-11 h-11 rounded-full tactical-glass border border-surface-border text-text-primary flex items-center justify-center active:border-accent"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => gameEngineSingleton.triggerTouchReload()}
              aria-label="Reload"
              className={`pointer-events-auto w-12 h-12 rounded-full border flex flex-col items-center justify-center font-mono text-2xs font-bold ${
                hud.isReloading
                  ? 'bg-accent text-accent-contrast border-accent'
                  : hud.ammoInMag <= 5
                    ? 'tactical-glass text-hostile border-hostile animate-pulse'
                    : 'tactical-glass text-text-primary border-surface-border'
              }`}
            >
              <RotateCw className={`w-4 h-4 ${hud.isReloading ? 'animate-spin' : ''}`} />
              <span>{hud.isReloading ? `${Math.round(hud.reloadProgress * 100)}%` : 'RLD'}</span>
            </button>

            <button
              type="button"
              onClick={() => gameEngineSingleton.toggleTouchAds()}
              aria-label="Aim Down Sights"
              className={`pointer-events-auto w-12 h-12 rounded-full border flex flex-col items-center justify-center font-mono text-2xs font-bold ${
                isAds || hud.isAds
                  ? 'bg-accent text-accent-contrast border-accent'
                  : 'tactical-glass text-ally border-ally/60'
              }`}
            >
              <Crosshair className="w-4 h-4" />
              <span>ADS</span>
            </button>
          </div>
        </div>

        {/* Dedicated Large Hold + Aim-Track FIRE Trigger */}
        <button
          type="button"
          aria-label="Fire Weapon"
          onPointerDown={(e) => {
            if (firePointerIdRef.current !== null) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            firePointerIdRef.current = e.pointerId;
            firePrevRef.current = { x: e.clientX, y: e.clientY };
            setFiringHeld(true);
            gameEngineSingleton.setTouchFire(true);
          }}
          onPointerMove={(e) => {
            if (firePointerIdRef.current !== e.pointerId) return;
            const dx = e.clientX - firePrevRef.current.x;
            const dy = e.clientY - firePrevRef.current.y;
            firePrevRef.current = { x: e.clientX, y: e.clientY };
            gameEngineSingleton.applyTouchLook(dx, dy);
          }}
          onPointerUp={(e) => {
            if (firePointerIdRef.current === e.pointerId) {
              firePointerIdRef.current = null;
              setFiringHeld(false);
              gameEngineSingleton.setTouchFire(false);
            }
          }}
          onPointerCancel={(e) => {
            if (firePointerIdRef.current === e.pointerId) {
              firePointerIdRef.current = null;
              setFiringHeld(false);
              gameEngineSingleton.setTouchFire(false);
            }
          }}
          className={`pointer-events-auto w-20 h-20 rounded-full touch-fire-pad flex flex-col items-center justify-center font-display text-xs uppercase tracking-wider text-text-primary transition-transform ${
            firingHeld ? 'scale-95 shadow-glow' : ''
          }`}
        >
          <Target className="w-7 h-7 text-hostile" />
          <span className="font-mono text-2xs font-bold">
            {hud.isDroneFpActive ? 'BOMB' : 'FIRE'}
          </span>
        </button>
      </div>
    </div>
  );
};
