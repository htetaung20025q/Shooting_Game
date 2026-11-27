import React, { useEffect, useRef } from 'react';
import type { MinimapEntity, ObjectiveMarker } from '../../contracts/game.contracts';
import { LANDMARKS, sampleRiverCenterX } from '../../engine/map/TerrainHeightfield';

interface MinimapCanvasProps {
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly entities: readonly MinimapEntity[];
  readonly objectives: readonly ObjectiveMarker[];
}

export const MinimapCanvas: React.FC<MinimapCanvasProps> = ({
  playerX,
  playerZ,
  playerYaw,
  entities,
  objectives,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Read all colors strictly from CSS design tokens (zero hardcoded hex)
    const styles = getComputedStyle(document.documentElement);
    const colBg = styles.getPropertyValue('--surface-strong').trim();
    const colBorder = styles.getPropertyValue('--surface-border').trim();
    const colAccent = styles.getPropertyValue('--accent').trim();
    const colAlly = styles.getPropertyValue('--ally').trim();
    const colHostile = styles.getPropertyValue('--hostile').trim();
    const colText = styles.getPropertyValue('--text-primary').trim();
    const colTatmadaw = styles.getPropertyValue('--faction-tatmadaw').trim();
    const colEao = styles.getPropertyValue('--faction-eao').trim();
    const colWater = styles.getPropertyValue('--radar-water').trim();
    const colForest = styles.getPropertyValue('--radar-forest').trim();
    const colBridge = styles.getPropertyValue('--radar-bridge').trim();

    const size = canvas.width;
    const half = size * 0.5;
    const metersToPx = 1.05;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = colBg;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.clip();

    ctx.translate(half, half);
    ctx.rotate(playerYaw);

    const toRadar = (wx: number, wz: number): [number, number] => [
      (wx - playerX) * metersToPx,
      (wz - playerZ) * metersToPx,
    ];

    // 1. Subtle Forest Sector Contours (Village West, Camp East, Ruins South)
    ctx.fillStyle = colForest;
    for (const [cx, cz, rad] of [
      [LANDMARKS.VILLAGE_CENTER[0], LANDMARKS.VILLAGE_CENTER[1], 24],
      [LANDMARKS.MILITARY_CAMP_CENTER[0], LANDMARKS.MILITARY_CAMP_CENTER[1], 26],
      [LANDMARKS.RUINS_CENTER[0], LANDMARKS.RUINS_CENTER[1], 16],
    ] as const) {
      const [rx, rz] = toRadar(cx, cz);
      ctx.beginPath();
      ctx.arc(rx, rz, rad * metersToPx, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Winding Irrawaddy Jungle River Ribbon
    ctx.strokeStyle = colWater;
    ctx.lineWidth = 15 * metersToPx;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let z = -130; z <= 170; z += 10) {
      const [rx, rz] = toRadar(sampleRiverCenterX(z), z);
      if (z === -130) ctx.moveTo(rx, rz);
      else ctx.lineTo(rx, rz);
    }
    ctx.stroke();

    // 3. Two Walkable Wooden River Bridges
    ctx.fillStyle = colBridge;
    for (const bz of [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]) {
      const bx = sampleRiverCenterX(bz);
      const [rx, rz] = toRadar(bx - 8, bz - 2.2);
      ctx.fillRect(rx, rz, 16 * metersToPx, 4.4 * metersToPx);
    }

    // 4. Village Stilt Houses & Camp Compound Footprints
    ctx.fillStyle = colBorder;
    const [vilX, vilZ] = toRadar(LANDMARKS.VILLAGE_CENTER[0] - 14, LANDMARKS.VILLAGE_CENTER[1] - 14);
    ctx.strokeStyle = colBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(vilX, vilZ, 28 * metersToPx, 28 * metersToPx);

    const [cmpX, cmpZ] = toRadar(
      LANDMARKS.MILITARY_CAMP_CENTER[0] - 16,
      LANDMARKS.MILITARY_CAMP_CENTER[1] - 16
    );
    ctx.strokeRect(cmpX, cmpZ, 32 * metersToPx, 32 * metersToPx);

    // 5. Objectives (A / B / C)
    for (const obj of objectives) {
      const [ox, oz] = toRadar(obj.x, obj.z);
      ctx.strokeStyle =
        obj.owner === 'TATMADAW' ? colTatmadaw : obj.owner === 'EAO' ? colEao : colAccent;
      ctx.lineWidth = 2;
      ctx.strokeRect(ox - 5, oz - 5, 10, 10);
    }

    // 6. Allied & Hostile 3D Human Soldiers
    for (const ent of entities) {
      const [ex, ez] = toRadar(ent.x, ent.z);
      const dist = Math.hypot(ex, ez);
      if (dist > half - 7) continue;
      ctx.fillStyle = ent.type === 'ALLY' ? colAlly : colHostile;
      ctx.beginPath();
      ctx.arc(ex, ez, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Radar concentric range rings (40m, 75m)
    ctx.strokeStyle = colBorder;
    ctx.lineWidth = 1;
    for (const r of [42, 76]) {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Local Player Center Chevron
    ctx.fillStyle = colText;
    ctx.beginPath();
    ctx.moveTo(half, half - 6);
    ctx.lineTo(half + 4.5, half + 5);
    ctx.lineTo(half, half + 2.5);
    ctx.lineTo(half - 4.5, half + 5);
    ctx.closePath();
    ctx.fill();
  }, [playerX, playerZ, playerYaw, entities, objectives]);

  return (
    <div className="tactical-glass rounded-sm p-1.5 relative">
      <canvas ref={canvasRef} width={172} height={172} className="block rounded-xs" />
      <span className="absolute top-2 right-3 font-mono text-2xs text-accent">TOPO RADAR</span>
    </div>
  );
};
