import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Compass,
  Crosshair,
  Map as MapIcon,
  Navigation,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { gameEngineSingleton } from '../../engine/GameEngine';
import {
  LANDMARKS,
  TERRAIN_HALF,
  sampleMainRoadZ,
  sampleRiverCenterX,
} from '../../engine/map/TerrainHeightfield';
import { BAGO_EAST_BASES, getBagoEastServerBundle } from '../../../../shared/mapLayout';
import {
  BAGO_REAL_LAKES,
  BAGO_REAL_NAMED_ROADS,
  BAGO_REAL_WATER_LABELS,
} from '../../../../shared/bagoRealRoadsAndLakes';
import { getBagoEastLandmarkQuickPins } from '../../engine/world/BagoOperationsManager';
import {
  BORDER_HIGHWAY_POINTS,
  BORDER_TRENCH_SEGMENTS,
  CITY_DISTRICT_BRIDGES,
  HIGHLAND_VILLAGE_BRIDGE_ZS,
  sampleHighlandRiverCenterX,
} from '../../../../shared/terrainMath';
import {
  OPEN_WORLD_BRIDGES,
  sampleOpenWorldRiverCenterX,
} from '../../engine/world/OpenWorldHeightfield';
import { WORLD_REGIONS } from '../../engine/world/RegionManager';
import { OPEN_WORLD_HALF, OPEN_WORLD_ROADS } from '../../engine/world/WorldManager';
import { useMissionUi } from '../../engine/mission/MissionUIController';
import { tCompact, tText } from '../../i18n/localization';
import { useHudTelemetry } from '../../store/useGameStore';
import { Badge, Button, Card } from '../primitives/Atoms';

function cardinalFromDeg(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  return dirs[Math.round(deg / 45) % 8];
}

function drawMapArrowHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angleRad: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.78, -size * 0.7);
  ctx.lineTo(-size * 0.32, 0);
  ctx.lineTo(-size * 0.78, size * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export const FullScreenTacticalMap: React.FC = () => {
  const hud = useHudTelemetry();
  const missionUi = useMissionUi();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [zoom, setZoom] = useState<number>(1.25);
  const [mapPinTool, setMapPinTool] = useState<'ARTILLERY' | 'GPS'>('ARTILLERY');
  const [panWorld, setPanWorld] = useState<{ readonly x: number; readonly z: number }>({
    x: 0,
    z: 0,
  });

  useEffect(() => {
    if (!hud.isMapOpen) return;
    if (hud.artillery?.equipped) {
      setMapPinTool('ARTILLERY');
    } else if (hud.bagoOps?.active) {
      setMapPinTool('GPS');
    } else if (hud.artillery?.available) {
      setMapPinTool('ARTILLERY');
    }
  }, [hud.isMapOpen, hud.artillery?.equipped, hud.artillery?.available, hud.bagoOps?.active]);
  const dragStateRef = useRef<{
    dragging: boolean;
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanZ: number;
  }>({
    dragging: false,
    startClientX: 0,
    startClientY: 0,
    origPanX: 0,
    origPanZ: 0,
  });

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    origZoom: number;
  }>({
    active: false,
    startDist: 0,
    origZoom: 1.25,
  });

  const liveRef = useRef({ hud, zoom, panWorld });
  liveRef.current = { hud, zoom, panWorld };

  useEffect(() => {
    if (!hud.isMapOpen) return;
    let rafId = 0;

    const renderFullMap = (timeMs: number): void => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { hud: h, zoom: zm, panWorld: pan } = liveRef.current;
      const lang = h.language;
      const nav = h.navigation;

      const styles = getComputedStyle(document.documentElement);
      const colBg = styles.getPropertyValue('--bg-elevated').trim();
      const colSurface = styles.getPropertyValue('--surface-strong').trim();
      const colBorder = styles.getPropertyValue('--surface-border').trim();
      const colGrid = styles.getPropertyValue('--map-grid').trim();
      const colForest = styles.getPropertyValue('--radar-forest').trim();
      const colWater = styles.getPropertyValue('--radar-water').trim();
      const colBridge = styles.getPropertyValue('--radar-bridge').trim();
      const colRoute = styles.getPropertyValue('--map-route').trim();
      const colRouteGlow = styles.getPropertyValue('--map-route-glow').trim();
      const colRouteNext = styles.getPropertyValue('--map-route-next').trim();
      const colExtract = styles.getPropertyValue('--map-extract').trim();
      const colExtractMuted = styles.getPropertyValue('--map-extract-muted').trim();
      const colAccent = styles.getPropertyValue('--accent').trim();
      const colAlly = styles.getPropertyValue('--ally').trim();
      const colAllyMuted = styles.getPropertyValue('--ally-muted').trim();
      const colHostile = styles.getPropertyValue('--hostile').trim();
      const colSuccess = styles.getPropertyValue('--success').trim();
      const colText = styles.getPropertyValue('--text-primary').trim();
      const colMuted = styles.getPropertyValue('--text-muted').trim();
      const fontMyanmar = styles.getPropertyValue('--font-myanmar').trim() || 'sans-serif';

      const w = canvas.width;
      const ht = canvas.height;
      const isOpenWorld = h.mode === 'OPEN_WORLD';
      const isBagoEast = h.mapId === 'bago_east';
      const is720Border = h.mapId === 'border_battlefield';
      const is640Arena = h.mapId === 'city_district' || h.mapId === 'highland_village';
      const worldHalf = isOpenWorld
        ? OPEN_WORLD_HALF
        : isBagoEast
          ? 1080
          : is720Border
            ? 360
            : is640Arena
              ? 320
              : TERRAIN_HALF;
      const scale = (Math.min(w, ht) / (worldHalf * 2)) * zm;

      const worldToPx = (wx: number, wz: number): [number, number] => [
        w * 0.5 + (wx - pan.x) * scale,
        ht * 0.5 + (wz - pan.z) * scale,
      ];

      ctx.clearRect(0, 0, w, ht);
      ctx.fillStyle = colBg;
      ctx.fillRect(0, 0, w, ht);

      // 1. Tactical Coordinate Grid (6x6 Sectors A-F / 1-6)
      ctx.strokeStyle = colGrid;
      ctx.lineWidth = 1;
      const sectorCols = ['A', 'B', 'C', 'D', 'E', 'F'];
      const gridStep = (worldHalf * 2) / 6;
      for (let i = 0; i <= 6; i++) {
        const worldCoord = -worldHalf + i * gridStep;
        const [gx] = worldToPx(worldCoord, 0);
        const [, gz] = worldToPx(0, worldCoord);

        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, ht);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, gz);
        ctx.lineTo(w, gz);
        ctx.stroke();

        if (i < 6) {
          ctx.fillStyle = colMuted;
          ctx.font = '11px monospace';
          ctx.fillText(sectorCols[i], gx + 6, 16);
          ctx.fillText(String(i + 1), 8, gz + 16);
        }
      }

      if (isOpenWorld) {
        // 2. Open-World Region Zones
        ctx.fillStyle = colForest;
        for (const region of WORLD_REGIONS) {
          const [rx, rz] = worldToPx(region.center[0], region.center[1]);
          ctx.beginPath();
          ctx.arc(rx, rz, region.radiusMeters * scale, 0, Math.PI * 2);
          ctx.fill();
        }

        // 3. Interconnected Open-World Highways & Dirt Trails
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const road of OPEN_WORLD_ROADS) {
          ctx.strokeStyle = road.surface === 'ASPHALT' ? colText : colBorder;
          ctx.lineWidth = Math.max(
            road.surface === 'ASPHALT' ? 3.5 : 2,
            road.widthMeters * scale * 0.72
          );
          ctx.globalAlpha = road.surface === 'ASPHALT' ? 0.45 : 0.7;
          ctx.beginPath();
          road.points.forEach(([px, pz], idx) => {
            const [sx, sz] = worldToPx(px, pz);
            if (idx === 0) ctx.moveTo(sx, sz);
            else ctx.lineTo(sx, sz);
          });
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        // 4. Open-World River
        ctx.strokeStyle = colWater;
        ctx.lineWidth = Math.max(6, 22 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let z = -OPEN_WORLD_HALF; z <= OPEN_WORLD_HALF; z += 18) {
          const [rx, rz] = worldToPx(sampleOpenWorldRiverCenterX(z), z);
          if (z === -OPEN_WORLD_HALF) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.stroke();

        // 5. Open-World Bridges
        for (const br of OPEN_WORLD_BRIDGES) {
          const [bx, bz] = worldToPx(br.x, br.z);
          const bw = Math.max(16, br.halfLength * 2 * scale);
          const bh = Math.max(6, br.halfWidth * 2 * scale);
          ctx.save();
          ctx.translate(bx, bz);
          ctx.rotate(-br.rotY);
          ctx.fillStyle = colBridge;
          ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
          ctx.strokeStyle = colSurface;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);
          ctx.restore();
        }

        // 6. Named Open-World Regions
        ctx.font = '600 11px sans-serif';
        ctx.textAlign = 'center';
        for (const region of WORLD_REGIONS) {
          const [lx, lz] = worldToPx(region.center[0], region.center[1]);
          ctx.fillStyle = colMuted;
          ctx.fillText(tCompact(region.name, region.nameMm, lang), lx, lz - 8);
        }
      } else if (isBagoEast) {
        const bago = getBagoEastServerBundle();
        // 2. Real Eastern Bago Waterways (Bago River, Mazin Creek, Canals)
        ctx.fillStyle = colWater;
        ctx.strokeStyle = colWater;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const wItem of bago.water2d) {
          if (wItem.pts.length < 2) continue;
          ctx.beginPath();
          wItem.pts.forEach(([wx, wz], idx) => {
            const [sx, sz] = worldToPx(wx, wz);
            if (idx === 0) ctx.moveTo(sx, sz);
            else ctx.lineTo(sx, sz);
          });
          if (wItem.type === 'poly') {
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.lineWidth = Math.max(4, (wItem.width ?? 16) * scale);
            ctx.stroke();
          }
        }
        // 2B. Enhanced Real Eastern Bago Lakes & Historic Moat Polygons (crisp fill + shoreline rim)
        for (const lake of BAGO_REAL_LAKES) {
          if (lake.ring.length < 3) continue;
          ctx.beginPath();
          lake.ring.forEach(([wx, wz], idx) => {
            const [sx, sz] = worldToPx(wx, wz);
            if (idx === 0) ctx.moveTo(sx, sz);
            else ctx.lineTo(sx, sz);
          });
          ctx.closePath();
          ctx.fillStyle = colWater;
          ctx.globalAlpha = 0.85;
          ctx.fill();
          ctx.strokeStyle = colAlly;
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = Math.max(1.2, 2.2 * scale);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        // 3. Real OSM Road Network & Bridges
        for (const road of bago.roads2d) {
          if (road.pts.length < 2) continue;
          const isArterial =
            road.hw === 'trunk' ||
            road.hw === 'primary' ||
            road.hw === 'secondary' ||
            road.hw === 'tertiary';
          ctx.strokeStyle = road.bridge ? colBridge : isArterial ? colText : colBorder;
          ctx.globalAlpha = road.bridge ? 0.95 : isArterial ? 0.68 : 0.45;
          ctx.lineWidth = road.bridge
            ? Math.max(4, 12 * scale)
            : isArterial
              ? Math.max(2.4, 9 * scale)
              : Math.max(1.0, 4 * scale);
          ctx.beginPath();
          road.pts.forEach(([wx, wz], idx) => {
            const [sx, sz] = worldToPx(wx, wz);
            if (idx === 0) ctx.moveTo(sx, sz);
            else ctx.lineTo(sx, sz);
          });
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        // 3B. Real OpenStreetMap Myanmar & English Road Names + Water/Lake Names (anti-overlap culled)
        const placedBoxes: Array<{
          readonly x0: number;
          readonly y0: number;
          readonly x1: number;
          readonly y1: number;
        }> = [];
        const canPlaceBox = (cx: number, cy: number, bw: number, bh: number): boolean => {
          const pad = 4;
          const x0 = cx - bw * 0.5 - pad;
          const y0 = cy - bh * 0.5 - pad;
          const x1 = cx + bw * 0.5 + pad;
          const y1 = cy + bh * 0.5 + pad;
          if (x1 < 0 || y1 < 0 || x0 > w || y0 > ht) return false;
          for (const b of placedBoxes) {
            if (x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0) return false;
          }
          placedBoxes.push({ x0, y0, x1, y1 });
          return true;
        };

        // Water & Lake Labels (Bago River, Mazin Creek, Historic Moat, Lake Pyar Kan, Okktha Lake)
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const wl of BAGO_REAL_WATER_LABELS) {
          const [sx, sy] = worldToPx(wl.x, wl.z);
          const label = tCompact(wl.nameEn, wl.nameMm, lang);
          ctx.font = `700 10px ${fontMyanmar}`;
          const tw = ctx.measureText(label).width;
          const pillW = tw + 14;
          const pillH = 18;
          if (!canPlaceBox(sx, sy, pillW, pillH)) continue;

          ctx.save();
          ctx.translate(sx, sy);
          if (wl.kind === 'river' && Math.abs(wl.angleRad) > 0.05) {
            ctx.rotate(wl.angleRad);
          }
          ctx.fillStyle = colSurface;
          ctx.globalAlpha = 0.86;
          ctx.fillRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH);
          ctx.strokeStyle = colAlly;
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = 1;
          ctx.strokeRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH);
          ctx.globalAlpha = 1;
          ctx.fillStyle = colAlly;
          ctx.fillText(label, 0, 0.5);
          ctx.restore();
        }

        // Real OSM Myanmar Road Names (Arterials always shown; residential streets shown when zoomed >= 1.15x)
        for (const road of BAGO_REAL_NAMED_ROADS) {
          const isMajor =
            road.hw === 'trunk' ||
            road.hw === 'primary' ||
            road.hw === 'secondary' ||
            road.hw === 'tertiary' ||
            road.hw === 'unclassified';
          if (!isMajor && zm < 1.15) continue;

          const [sx, sy] = worldToPx(road.labelX, road.labelZ);
          const label =
            lang === 'MM'
              ? road.nameMm
              : lang === 'EN'
                ? road.nameEn
                : `${road.nameMm} • ${road.nameEn}`;
          const fontSize = isMajor ? 10.5 : 9.5;
          ctx.font = `${isMajor ? 700 : 600} ${fontSize}px ${fontMyanmar}`;
          const tw = ctx.measureText(label).width;
          const pillW = tw + 12;
          const pillH = isMajor ? 18 : 16;

          // Compute rotated screen-space AABB for clean anti-overlap checks
          const cosA = Math.abs(Math.cos(road.angleRad));
          const sinA = Math.abs(Math.sin(road.angleRad));
          const aabbW = pillW * cosA + pillH * sinA;
          const aabbH = pillW * sinA + pillH * cosA;
          if (!canPlaceBox(sx, sy, aabbW, aabbH)) continue;

          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(road.angleRad);
          ctx.fillStyle = colSurface;
          ctx.globalAlpha = isMajor ? 0.88 : 0.78;
          ctx.fillRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH);
          ctx.strokeStyle =
            road.hw === 'trunk' || road.hw === 'secondary' ? colAccent : colBorder;
          ctx.globalAlpha = isMajor ? 0.9 : 0.65;
          ctx.lineWidth = isMajor ? 1.1 : 0.8;
          ctx.strokeRect(-pillW * 0.5, -pillH * 0.5, pillW, pillH);
          ctx.globalAlpha = 1;
          ctx.fillStyle =
            road.hw === 'trunk' || road.hw === 'secondary' ? colAccent : colText;
          ctx.fillText(label, 0, 0.5);
          ctx.restore();
        }
        ctx.textBaseline = 'alphabetic';

        // 4. Verified Eastern Bago Landmarks
        ctx.font = `600 10px ${fontMyanmar}`;
        ctx.textAlign = 'center';
        for (const lm of bago.landmarks) {
          const [lx, lz] = worldToPx(lm.pos[0], lm.pos[2]);
          ctx.fillStyle = colAccent;
          ctx.beginPath();
          ctx.arc(lx, lz, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = colText;
          ctx.fillText(tCompact(lm.name, lm.nameMy, lang), lx, lz - 9);
        }

        // 4B. Large Walled Myanmar Army Compound & Small EAO Outpost Perimeters
        const colTatmadaw = styles.getPropertyValue('--faction-tatmadaw').trim();
        const colEao = styles.getPropertyValue('--faction-eao').trim();
        const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
        const [tcx, tcz] = worldToPx(tc.centerX, tc.centerZ);
        const tcw = tc.halfX * 2 * scale;
        const tch = tc.halfZ * 2 * scale;
        ctx.fillStyle = colTatmadaw;
        ctx.strokeStyle = colTatmadaw;
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = 0.2;
        ctx.fillRect(tcx - tcw * 0.5, tcz - tch * 0.5, tcw, tch);
        ctx.globalAlpha = 1;
        ctx.strokeRect(tcx - tcw * 0.5, tcz - tch * 0.5, tcw, tch);
        ctx.font = '700 11px monospace';
        ctx.fillStyle = colTatmadaw;
        ctx.fillText(
          tCompact('MYANMAR ARMY COMPOUND (WALLED)', 'မြန်မာစစ်တပ် တပ်ဝင်းကြီး', lang),
          tcx,
          tcz - tch * 0.5 - 6
        );

        const eo = BAGO_EAST_BASES.EAO_OUTPOST;
        const [eox, eoz] = worldToPx(eo.centerX, eo.centerZ);
        const eow = eo.halfX * 2 * scale;
        const eoh = eo.halfZ * 2 * scale;
        ctx.fillStyle = colEao;
        ctx.strokeStyle = colEao;
        ctx.lineWidth = 2.0;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(eox - eow * 0.5, eoz - eoh * 0.5, eow, eoh);
        ctx.globalAlpha = 1;
        ctx.strokeRect(eox - eow * 0.5, eoz - eoh * 0.5, eow, eoh);
        ctx.fillStyle = colEao;
        ctx.fillText(
          tCompact('EAO OUTPOST (SMALL)', 'EAO တပ်စခန်းငယ်', lang),
          eox,
          eoz - eoh * 0.5 - 6
        );

        // 4C. Live Local Civilians (ဒေသခံပြည်သူများ) & Civilian Cars / Motorcycles
        const lifeMarkers = gameEngineSingleton.cityLife.getMapMarkers();
        ctx.fillStyle = colText;
        for (const m of lifeMarkers) {
          const [mx, mz] = worldToPx(m.x, m.z);
          ctx.globalAlpha = m.kind === 'CIVILIAN' ? 0.52 : 0.82;
          const sz = m.kind === 'CAR' ? 4.2 : m.kind === 'MOTORCYCLE' ? 3.2 : 2.4;
          ctx.fillRect(mx - sz * 0.5, mz - sz * 0.5, sz, sz);
        }
        ctx.globalAlpha = 1;
        // 5. Required Open Data Attribution Banner (ODbL 1.0 / Copernicus DEM / MIMU)
        ctx.textAlign = 'left';
        ctx.font = '10px monospace';
        ctx.fillStyle = colMuted;
        ctx.fillText(
          'GIS DATA: © OpenStreetMap contributors (ODbL) • Copernicus DEM GLO-30 (ESA/Airbus) • MIMU',
          12,
          ht - 10
        );
      } else if (h.mapId === 'border_battlefield') {
        // Forest Flank zones
        ctx.fillStyle = colForest;
        for (const [fx, fz, rad] of [
          [-95, -155, 65], [108, -148, 62], [-24, 118, 68], [82, 128, 65],
        ] as const) {
          const [rx, rz] = worldToPx(fx, fz);
          ctx.beginPath();
          ctx.arc(rx, rz, rad * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        // Continuous Highway Corridor
        ctx.strokeStyle = colBorder;
        ctx.lineWidth = Math.max(4, 11 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        BORDER_HIGHWAY_POINTS.forEach(([hx, hz], idx) => {
          const [rx, rz] = worldToPx(hx, hz);
          if (idx === 0) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        });
        ctx.stroke();

        // Contested Trench Network
        ctx.strokeStyle = colBridge;
        ctx.lineWidth = Math.max(2, 3.8 * scale);
        for (const seg of BORDER_TRENCH_SEGMENTS) {
          const [ax, az] = worldToPx(seg.ax, seg.az);
          const [bx, bz] = worldToPx(seg.bx, seg.bz);
          ctx.beginPath();
          ctx.moveTo(ax, az);
          ctx.lineTo(bx, bz);
          ctx.stroke();
        }

        // Border Labels
        const borderLabels: ReadonlyArray<readonly [number, number, string, string]> = [
          [-245, 24, 'TATMADAW FOB', 'တပ်မတော် စခန်း'],
          [245, 12, 'EAO OUTPOST', 'EAO စခန်း'],
          [-28, -96, 'BORDER CHECKPOINT', 'နယ်စပ်စစ်ဆေးရေးဂိတ်'],
          [0, 8, 'CONTESTED TRENCHES', 'ကတုတ်ကျင်းဆုံ'],
          [145, -62, 'WEIGH STATION', 'ကုန်တင်ဂိတ်'],
          [0, 122, 'SOUTH FOREST FLANK', 'တောင်ပိုင်းတောအုပ်'],
        ];
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        for (const [lx, lz, en, mm] of borderLabels) {
          const [px, pz] = worldToPx(lx, lz);
          ctx.fillStyle = colText;
          ctx.fillText(tCompact(en, mm, lang), px, pz);
        }
      } else if (h.mapId === 'city_district') {
        // Urban Avenues & Boulevards
        ctx.fillStyle = colBorder;
        const [nwx, nwz] = worldToPx(-178, -99);
        ctx.fillRect(nwx, nwz, 356 * scale, 15 * scale);
        const [swx, swz] = worldToPx(-178, 84);
        ctx.fillRect(swx, swz, 356 * scale, 15 * scale);
        const [wwx, wwz] = worldToPx(-80, -145);
        ctx.fillRect(wwx, wwz, 16 * scale, 290 * scale);
        const [ewx, ewz] = worldToPx(64, -145);
        ctx.fillRect(ewx, ewz, 16 * scale, 290 * scale);

        // East-West Urban Canal
        ctx.fillStyle = colWater;
        const [cx, cz] = worldToPx(-280, -11.5);
        ctx.fillRect(cx, cz, 560 * scale, 23 * scale);

        // 3 Urban Canal Bridges
        for (const br of CITY_DISTRICT_BRIDGES) {
          const [px, pz] = worldToPx(br.x - br.halfWidth, br.z - br.halfLength);
          ctx.fillStyle = colBridge;
          ctx.fillRect(px, pz, br.halfWidth * 2 * scale, br.halfLength * 2 * scale);
        }

        // Suburb & Urban Landmark Labels
        const cityLabels: ReadonlyArray<readonly [number, number, string, string]> = [
          [0, -124, 'MUNICIPAL HQ', 'မြူနီစပယ်ရုံးချုပ်'],
          [0, 124, 'UNION BAZAAR', 'ယူနီယံဈေးကြီး'],
          [-112, -52, 'WEST MARKET', 'အနောက်ဈေး'],
          [114, 52, 'SOUTH SHOPHOUSES', 'တောင်ပိုင်းတိုက်တန်း'],
          [-198, 4, 'WEST SUBURB VILLAGE', 'အနောက်ဆင်ခြေဖုံးရွာ'],
          [198, 4, 'EAST GARDEN VILLAGE', 'အရှေ့ဆင်ခြေဖုံးရွာ'],
        ];
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        for (const [lx, lz, en, mm] of cityLabels) {
          const [px, pz] = worldToPx(lx, lz);
          ctx.fillStyle = colText;
          ctx.fillText(tCompact(en, mm, lang), px, pz);
        }
      } else if (h.mapId === 'highland_village') {
        ctx.fillStyle = colForest;
        for (const [vx, vz, rad] of [
          [-110, -95, 36], [22, -18, 30], [128, -72, 28], [105, 95, 34], [-118, 105, 32],
        ] as const) {
          const [rx, rz] = worldToPx(vx, vz);
          ctx.beginPath();
          ctx.arc(rx, rz, rad * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = colWater;
        ctx.lineWidth = Math.max(8, 16 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let z = -310; z <= 310; z += 12) {
          const [rx, rz] = worldToPx(sampleHighlandRiverCenterX(z), z);
          if (z === -310) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.stroke();

        for (const bz of HIGHLAND_VILLAGE_BRIDGE_ZS) {
          const bx = sampleHighlandRiverCenterX(bz);
          const [px, pz] = worldToPx(bx, bz);
          const bw = Math.max(18, 22.4 * scale);
          const bh = Math.max(7, 6.2 * scale);
          ctx.fillStyle = colBridge;
          ctx.fillRect(px - bw * 0.5, pz - bh * 0.5, bw, bh);
        }

        const vilLabels: ReadonlyArray<readonly [number, number, string, string]> = [
          [-110, -95, 'NORTH HAMLET', 'မြောက်ပိုင်းရွာ'],
          [22, -18, 'BRICK BAZAAR', 'အုတ်ဈေးတန်း'],
          [128, -72, 'MONASTERY COURTYARD', 'ဘုန်းကြီးကျောင်းဝင်း'],
          [105, 95, 'SOUTH VILLAGE', 'တောင်ပိုင်းရွာ'],
          [-118, 105, 'TIMBER COMPOUND', 'သစ်တောစခန်း'],
        ];
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        for (const [lx, lz, en, mm] of vilLabels) {
          const [px, pz] = worldToPx(lx, lz);
          ctx.fillStyle = colText;
          ctx.fillText(tCompact(en, mm, lang), px, pz);
        }
      } else {
        // 2. Rainforest Elevation Contours & Settlement Zones
        ctx.fillStyle = colForest;
        for (const [cx, cz, rMeters] of [
          [-74, -94, 48],
          [68, -92, 50],
          [82, 82, 46],
          [LANDMARKS.VILLAGE_CENTER[0], LANDMARKS.VILLAGE_CENTER[1], 32],
          [LANDMARKS.MILITARY_CAMP_CENTER[0], LANDMARKS.MILITARY_CAMP_CENTER[1], 34],
          [LANDMARKS.RUINS_CENTER[0], LANDMARKS.RUINS_CENTER[1], 24],
          [LANDMARKS.RANGE_CENTER[0], LANDMARKS.RANGE_CENTER[1], 24],
        ] as const) {
          const [px, pz] = worldToPx(cx, cz);
          ctx.beginPath();
          ctx.arc(px, pz, rMeters * scale, 0, Math.PI * 2);
          ctx.fill();
        }

        // 3. Laterite Dirt Road Linking West Village -> South Bridge -> East Camp
        ctx.strokeStyle = colBorder;
        ctx.lineWidth = Math.max(3, 6.5 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let x = -90; x <= 90; x += 6) {
          const [rx, rz] = worldToPx(x, sampleMainRoadZ(x));
          if (x === -90) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.stroke();

        // 4. Winding Bago Yoma Jungle River
        ctx.strokeStyle = colWater;
        ctx.lineWidth = Math.max(8, 16 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let z = -TERRAIN_HALF; z <= TERRAIN_HALF; z += 6) {
          const [rx, rz] = worldToPx(sampleRiverCenterX(z), z);
          if (z === -TERRAIN_HALF) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.stroke();

        // 5. Walkable Wooden Bridges (North Bridge & South Bridge)
        for (const [bz, enName, mmName] of [
          [LANDMARKS.NORTH_BRIDGE_Z, 'NORTH BRIDGE', 'မြောက်တံတား'],
          [LANDMARKS.SOUTH_BRIDGE_Z, 'SOUTH BRIDGE', 'တောင်တံတား'],
        ] as const) {
          const bx = sampleRiverCenterX(bz);
          const [px, pz] = worldToPx(bx, bz);
          const bw = Math.max(18, 18 * scale);
          const bh = Math.max(7, 5.5 * scale);
          ctx.fillStyle = colBridge;
          ctx.fillRect(px - bw * 0.5, pz - bh * 0.5, bw, bh);
          ctx.strokeStyle = colSurface;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(px - bw * 0.5, pz - bh * 0.5, bw, bh);

          ctx.fillStyle = colBridge;
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(tCompact(enName, mmName, lang), px, pz - bh * 0.5 - 5);
        }

        // 6. Named Valley Landmarks
        const landmarks: ReadonlyArray<{
          readonly x: number;
          readonly z: number;
          readonly en: string;
          readonly mm: string;
        }> = [
          {
            x: LANDMARKS.VILLAGE_CENTER[0],
            z: LANDMARKS.VILLAGE_CENTER[1] - 24,
            en: 'TEAK VILLAGE',
            mm: 'ကျွန်းသစ်ရွာ',
          },
          {
            x: LANDMARKS.MILITARY_CAMP_CENTER[0],
            z: LANDMARKS.MILITARY_CAMP_CENTER[1] - 26,
            en: 'FORWARD CAMP',
            mm: 'ရှေ့တန်းစစ်စခန်း',
          },
          {
            x: LANDMARKS.RUINS_CENTER[0],
            z: LANDMARKS.RUINS_CENTER[1] + 24,
            en: 'ANCIENT RUINS',
            mm: 'ရှေးဟောင်းဘုရားပျက်',
          },
          {
            x: LANDMARKS.RANGE_CENTER[0],
            z: LANDMARKS.RANGE_CENTER[1] - 20,
            en: 'FIRING RANGE',
            mm: 'ပစ်ခတ်ကွင်း',
          },
        ];
        ctx.font = '600 11px sans-serif';
        ctx.textAlign = 'center';
        for (const lm of landmarks) {
          const [lx, lz] = worldToPx(lm.x, lm.z);
          ctx.fillStyle = colMuted;
          ctx.fillText(tCompact(lm.en, lm.mm, lang), lx, lz);
        }
      }

      // 7. Chained Upcoming Step-to-Step Preview Line (STEP 1 -> STEP 2 -> STEP 3)
      if (nav && nav.stepWaypoints.length >= 2) {
        ctx.strokeStyle = colRouteNext;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        nav.stepWaypoints.forEach((wp, idx) => {
          const [wx, wz] = worldToPx(wp.x, wp.z);
          if (idx === 0) ctx.moveTo(wx, wz);
          else ctx.lineTo(wx, wz);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 8. Active Step-by-Step Animated Golden Arrow Route (Player -> Bridge/VIP -> Active Step)
      if (nav && nav.activePathPoints.length >= 2) {
        const pts = nav.activePathPoints.map(([wx, wz]) => worldToPx(wx, wz));

        ctx.strokeStyle = colRouteGlow;
        ctx.lineWidth = 10;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach(([px, pz], idx) => {
          if (idx === 0) ctx.moveTo(px, pz);
          else ctx.lineTo(px, pz);
        });
        ctx.stroke();

        ctx.strokeStyle = colRoute;
        ctx.lineWidth = 3.2;
        ctx.setLineDash([9, 6]);
        ctx.lineDashOffset = -(timeMs * 0.038) % 15;
        ctx.beginPath();
        pts.forEach(([px, pz], idx) => {
          if (idx === 0) ctx.moveTo(px, pz);
          else ctx.lineTo(px, pz);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Marching directional arrowheads along every leg of the route
        const spacing = 34;
        const phase = (timeMs * 0.048) % spacing;
        for (let i = 0; i < pts.length - 1; i++) {
          const [x0, y0] = pts[i];
          const [x1, y1] = pts[i + 1];
          const dx = x1 - x0;
          const dy = y1 - y0;
          const len = Math.hypot(dx, dy);
          if (len < 10) continue;
          const ang = Math.atan2(dy, dx);

          for (let d = phase; d < len - 6; d += spacing) {
            drawMapArrowHead(
              ctx,
              x0 + (dx / len) * d,
              y0 + (dy / len) * d,
              ang,
              7.2,
              colRoute
            );
          }
          // Terminal arrowhead right at leg target
          drawMapArrowHead(
            ctx,
            x1 - (dx / len) * 12,
            y1 - (dy / len) * 12,
            ang,
            8.5,
            colRoute
          );
        }
      }

      // 9. Capture Zones & Step Waypoint Rings + Numbered Badges
      if (nav) {
        const pulse = 1 + 0.14 * Math.sin(timeMs * 0.005);
        for (const wp of nav.stepWaypoints) {
          const [wx, wz] = worldToPx(wp.x, wp.z);
          const radPx = Math.max(12, wp.radiusMeters * scale);
          const col =
            wp.status === 'COMPLETED'
              ? colSuccess
              : wp.kind === 'EXTRACTION'
                ? colExtract
                : wp.status === 'ACTIVE'
                  ? colRoute
                  : colRouteNext;

          if (wp.status === 'ACTIVE' || wp.kind === 'EXTRACTION') {
            ctx.fillStyle = wp.kind === 'EXTRACTION' ? colExtractMuted : colRouteGlow;
            ctx.beginPath();
            ctx.arc(wx, wz, radPx * pulse, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.strokeStyle = col;
          ctx.lineWidth = wp.status === 'ACTIVE' ? 2.6 : 1.6;
          ctx.beginPath();
          ctx.arc(wx, wz, radPx, 0, Math.PI * 2);
          ctx.stroke();

          // Numbered Step Pill [1], [2], [3]
          ctx.fillStyle = colSurface;
          ctx.beginPath();
          ctx.arc(wx, wz, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = col;
          ctx.font = 'bold 11px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            wp.status === 'COMPLETED' ? '✓' : String(wp.stepNumber),
            wx,
            wz + 0.5
          );
          ctx.textBaseline = 'alphabetic';
        }
      }

      // 10. Allied Squad, Hostiles, VIP & Extraction Entities
      for (const ent of h.minimapEntities) {
        const [ex, ez] = worldToPx(ent.x, ent.z);
        if (ent.type === 'EXTRACT') {
          ctx.strokeStyle = colExtract;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(ex, ez, 13, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = colExtract;
          ctx.font = 'bold 11px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(tCompact('EXTRACT LZ', 'ကယ်ဆယ်ရေးဇုန်', lang), ex, ez + 24);
        } else if (ent.type === 'VIP') {
          ctx.fillStyle = colRoute;
          ctx.beginPath();
          ctx.arc(ex, ez, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = colSurface;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = colRoute;
          ctx.font = 'bold 11px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`★ ${ent.label ?? 'VIP'}`, ex, ez - 11);
        } else if (ent.type === 'OBJECTIVE') {
          ctx.fillStyle = colAccent;
          ctx.fillRect(ex - 6, ez - 6, 12, 12);
        } else if (ent.type === 'RECON_ZONE') {
          ctx.strokeStyle = colAccent;
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(ex, ez, 16, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = colAccent;
          ctx.font = 'bold 10px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(ent.label ?? 'RECON', ex, ez - 19);
        } else if (ent.type === 'CIVILIAN') {
          ctx.fillStyle = ent.label === 'SAFE' ? colSuccess : colRoute;
          ctx.beginPath();
          ctx.moveTo(ex, ez - 6);
          ctx.lineTo(ex + 5, ez);
          ctx.lineTo(ex, ez + 6);
          ctx.lineTo(ex - 5, ez);
          ctx.closePath();
          ctx.fill();
        } else if (ent.type === 'ZOMBIE') {
          ctx.fillStyle = ent.label === 'ALPHA' ? colAccent : colHostile;
          ctx.beginPath();
          ctx.arc(ex, ez, ent.label === 'ALPHA' ? 7 : 3.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (ent.type === 'VEHICLE') {
          ctx.fillStyle = colHostile;
          ctx.fillRect(ex - 8, ez - 5, 16, 10);
          ctx.strokeStyle = colAccent;
          ctx.lineWidth = 1.6;
          ctx.strokeRect(ex - 8, ez - 5, 16, 10);
          if (ent.label) {
            ctx.fillStyle = colAccent;
            ctx.font = 'bold 10px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(ent.label, ex, ez - 9);
          }
        } else {
          ctx.fillStyle = ent.type === 'ALLY' ? colAlly : colHostile;
          ctx.beginPath();
          ctx.arc(ex, ez, ent.type === 'ALLY' ? 4.5 : 4.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 10B. Pinned 120mm Artillery Strike Target & 18m Blast Danger Ring (visible on ALL maps!)
      if (h.artillery?.pinnedTarget) {
        const [ax, az] = worldToPx(h.artillery.pinnedTarget.x, h.artillery.pinnedTarget.z);
        const blastPx = Math.max(14, h.artillery.blastRadiusMeters * scale);
        const pulse = 0.65 + 0.35 * Math.sin(timeMs * 0.008);

        ctx.save();
        ctx.fillStyle = colHostile;
        ctx.globalAlpha = 0.16 * pulse;
        ctx.beginPath();
        ctx.arc(ax, az, blastPx, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = colHostile;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(ax, az, blastPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Tactical crosshair at pin center
        ctx.beginPath();
        ctx.moveTo(ax - 10, az);
        ctx.lineTo(ax + 10, az);
        ctx.moveTo(ax, az - 10);
        ctx.lineTo(ax, az + 10);
        ctx.stroke();

        ctx.fillStyle = colHostile;
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          h.artillery.incomingShellsCount > 0 ? '120MM INBOUND!' : '120MM ARTILLERY PIN',
          ax,
          az - blastPx - 6
        );
        ctx.restore();
      }

      // 11. Local Player Position + Field-of-View Cone
      const [youX, youZ] = worldToPx(h.playerX, h.playerZ);
      const lookAngle = -h.playerYaw - Math.PI * 0.5;
      ctx.save();
      ctx.translate(youX, youZ);
      ctx.rotate(lookAngle);

      // View cone
      ctx.fillStyle = colAllyMuted;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 38, -0.45, 0.45);
      ctx.closePath();
      ctx.fill();

      // Player chevron
      ctx.fillStyle = colText;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-6.5, -6);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-6.5, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = colText;
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('YOU', youX, youZ + 18);

      rafId = requestAnimationFrame(renderFullMap);
    };

    rafId = requestAnimationFrame(renderFullMap);
    return () => cancelAnimationFrame(rafId);
  }, [hud.isMapOpen]);

  if (!hud.isMapOpen || hud.screen !== 'IN_GAME') return null;

  const lang = hud.language;
  const nav = hud.navigation;
  const mHud = hud.mode === 'CAMPAIGN_MISSION' ? missionUi.activeHud : null;

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    dragStateRef.current = {
      dragging: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: panWorld.x,
      origPanZ: panWorld.z,
    };
  };

  const activeMapHalf =
    hud.mode === 'OPEN_WORLD'
      ? OPEN_WORLD_HALF
      : hud.mapId === 'bago_east'
        ? 1080
        : hud.mapId === 'border_battlefield'
          ? 360
          : hud.mapId === 'city_district' || hud.mapId === 'highland_village'
            ? 320
            : TERRAIN_HALF;

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    if (!dragStateRef.current.dragging || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const maxPan = Math.round(activeMapHalf * 0.8);
    const scale = (Math.min(canvas.width, canvas.height) / (activeMapHalf * 2)) * zoom;
    const dxWorld = (e.clientX - dragStateRef.current.startClientX) / scale;
    const dzWorld = (e.clientY - dragStateRef.current.startClientY) / scale;
    setPanWorld({
      x: Math.max(-maxPan, Math.min(maxPan, dragStateRef.current.origPanX - dxWorld)),
      z: Math.max(-maxPan, Math.min(maxPan, dragStateRef.current.origPanZ - dzWorld)),
    });
  };

  const stopDrag = (e?: React.MouseEvent<HTMLCanvasElement>): void => {
    const wasDragging = dragStateRef.current.dragging;
    dragStateRef.current.dragging = false;

    // Clean click (<6px drag) drops either a 120mm Artillery Target Pin (any map!) or a Bago GPS Waypoint Pin
    if (
      wasDragging &&
      e &&
      (hud.artillery?.available || hud.bagoOps?.active) &&
      canvasRef.current &&
      Math.hypot(
        e.clientX - dragStateRef.current.startClientX,
        e.clientY - dragStateRef.current.startClientY
      ) < 6
    ) {
      const canvas = canvasRef.current;
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        // Map CSS pixel click into canvas internal coordinate space (preserving object-contain letterboxing)
        const canvasAspect = canvas.width / canvas.height;
        const rectAspect = rect.width / rect.height;
        let renderW = rect.width;
        let renderH = rect.height;
        let offsetX = 0;
        let offsetY = 0;
        if (rectAspect > canvasAspect) {
          renderW = rect.height * canvasAspect;
          offsetX = (rect.width - renderW) * 0.5;
        } else {
          renderH = rect.width / canvasAspect;
          offsetY = (rect.height - renderH) * 0.5;
        }
        const cx = ((e.clientX - rect.left - offsetX) / renderW) * canvas.width;
        const cy = ((e.clientY - rect.top - offsetY) / renderH) * canvas.height;
        if (cx >= 0 && cx <= canvas.width && cy >= 0 && cy <= canvas.height) {
          const scale = (Math.min(canvas.width, canvas.height) / (activeMapHalf * 2)) * zoom;
          const wx = panWorld.x + (cx - canvas.width * 0.5) / scale;
          const wz = panWorld.z + (cy - canvas.height * 0.5) / scale;
          if (hud.artillery?.available && (mapPinTool === 'ARTILLERY' || !hud.bagoOps?.active)) {
            gameEngineSingleton.pinArtilleryTarget(wx, wz);
          } else if (hud.bagoOps?.active) {
            gameEngineSingleton.setBagoCustomWaypoint(
              wx,
              wz,
              `CUSTOM PIN (${Math.round(wx)}, ${Math.round(wz)})`,
              `စိတ်ကြိုက် GPS မှတ် (${Math.round(wx)}, ${Math.round(wz)})`
            );
          }
        }
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>): void => {
    if (e.touches.length === 1) {
      pinchRef.current.active = false;
      dragStateRef.current = {
        dragging: true,
        startClientX: e.touches[0].clientX,
        startClientY: e.touches[0].clientY,
        origPanX: panWorld.x,
        origPanZ: panWorld.z,
      };
    } else if (e.touches.length === 2) {
      dragStateRef.current.dragging = false;
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchRef.current = {
        active: true,
        startDist: Math.max(10, d),
        origZoom: zoom,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>): void => {
    if (e.touches.length === 2 && pinchRef.current.active) {
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const nextZoom = pinchRef.current.origZoom * (d / pinchRef.current.startDist);
      setZoom(Math.max(1.0, Math.min(2.6, Number(nextZoom.toFixed(2)))));
      return;
    }
    if (e.touches.length === 1 && dragStateRef.current.dragging && canvasRef.current) {
      const canvas = canvasRef.current;
      const maxPan = Math.round(activeMapHalf * 0.8);
      const scale = (Math.min(canvas.width, canvas.height) / (activeMapHalf * 2)) * zoom;
      const dxWorld = (e.touches[0].clientX - dragStateRef.current.startClientX) / scale;
      const dzWorld = (e.touches[0].clientY - dragStateRef.current.startClientY) / scale;
      setPanWorld({
        x: Math.max(-maxPan, Math.min(maxPan, dragStateRef.current.origPanX - dxWorld)),
        z: Math.max(-maxPan, Math.min(maxPan, dragStateRef.current.origPanZ - dzWorld)),
      });
    }
  };

  const handleTouchEnd = (): void => {
    dragStateRef.current.dragging = false;
    pinchRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>): void => {
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 0.2 : -0.2;
    setZoom((z) => Math.max(1.0, Math.min(2.6, Number((z + delta).toFixed(2)))));
  };

  return (
    <div className="fixed inset-0 z-30 pointer-events-auto bg-bg-primary/85 backdrop-blur-md p-4 sm:p-6 flex flex-col gap-3">
      {/* Top Tactical Map Command Bar */}
      <div className="tactical-glass-strong rounded-sm px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 border border-surface-border">
        <div className="flex items-center gap-2.5">
          <MapIcon className="w-5 h-5 text-accent" />
          <div>
            <h2 className="font-display text-lg sm:text-xl uppercase tracking-wider text-text-primary font-myanmar">
              {tText(
                'BAGO YOMA TACTICAL COMMAND MAP',
                'စစ်မြေပြင် လမ်းညွှန်မြေပုံအပြည့်',
                lang
              )}
            </h2>
            <div className="font-mono text-2xs text-text-muted font-myanmar">
              {hud.artillery?.available && (mapPinTool === 'ARTILLERY' || !hud.bagoOps?.active)
                ? tText(
                    'CLICK ANYWHERE ON MAP TO PIN 120MM ARTILLERY TARGET • THEN FIRE SALVO ON RIGHT',
                    'မြေပုံပေါ်ရှိ မည်သည့်နေရာကိုမဆို နှိပ်၍ ၁၂၀ မမ ပစ်မှတ်မှတ်ပြီး ပစ်ခတ်နိုင်သည်',
                    lang
                  )
                : hud.bagoOps?.active
                  ? tText(
                      'CLICK ANYWHERE ON MAP TO PIN GPS DESTINATION • DRAG TO PAN • SCROLL TO ZOOM',
                      'မြေပုံပေါ်ရှိ မည်သည့်နေရာကိုမဆို နှိပ်၍ GPS မှတ်နိုင်သည် • ဆွဲရွှေ့၍ ကြည့်နိုင်သည်',
                      lang
                    )
                  : tText(
                      'DRAG TO PAN • SCROLL TO ZOOM • CLICK ANY STEP ON RIGHT TO FOCUS',
                      'မြေပုံကို ဆွဲရွှေ့ကြည့်နိုင်သည် • ညာဘက်ရှိ အဆင့်များကို နှိပ်၍ နေရာကြည့်ပါ',
                      lang
                    )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setZoom((z) => Math.max(1.0, Number((z - 0.25).toFixed(2))))}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </Button>
          <span className="font-mono text-xs text-accent px-1.5">{zoom.toFixed(2)}x</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.25).toFixed(2))))}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setPanWorld({ x: hud.playerX, z: hud.playerZ });
              setZoom(1.65);
            }}
          >
            <Crosshair className="w-3.5 h-3.5" />{' '}
            <span className="font-myanmar">{tCompact('CENTER YOU', 'မိမိနေရာ', lang)}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setPanWorld({ x: 0, z: 0 });
              setZoom(1.1);
            }}
          >
            <Compass className="w-3.5 h-3.5" />{' '}
            <span className="font-myanmar">{tCompact('FULL VALLEY', 'တောင်ကြားအပြည့်', lang)}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => gameEngineSingleton.setTacticalMapOpen(false)}
          >
            <X className="w-4 h-4" />{' '}
            <span className="font-myanmar">
              {tCompact('CLOSE [M / ESC]', 'ပိတ်မည် [M]', lang)}
            </span>
          </Button>
        </div>
      </div>

      {/* Center Map Canvas + Right Step-by-Step Mission Walkthrough Sidebar */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 gap-3 sm:gap-4 overflow-y-auto lg:overflow-hidden">
        <div className="lg:col-span-8 h-[46dvh] sm:h-[52dvh] lg:h-full shrink-0 relative rounded-sm overflow-hidden border border-surface-border bg-bg-elevated flex items-center justify-center">
          <canvas
            ref={canvasRef}
            width={820}
            height={680}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={(e) => stopDrag(e)}
            onMouseLeave={() => stopDrag()}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onWheel={handleWheel}
            className="w-full h-full object-contain cursor-grab active:cursor-grabbing touch-action-surface"
          />

          {/* Bottom Map Legend Bar */}
          <div className="absolute bottom-2.5 inset-x-3 px-3 py-1.5 rounded-xs bg-bg-primary/85 border border-surface-border flex flex-wrap items-center justify-between gap-2 font-mono text-2xs font-myanmar pointer-events-none">
            <span className="text-text-primary">▲ {tCompact('YOU', 'သင်', lang)}</span>
            <span className="text-ally">● {tCompact('ALLY SQUAD', 'မဟာမိတ်', lang)}</span>
            <span className="text-hostile">● {tCompact('HOSTILE', 'ရန်သူ', lang)}</span>
            <span className="text-accent">
              ──➤ {tCompact('STEP ROUTE ARROW', 'အဆင့်လိုက် မြားလမ်းညွှန်', lang)}
            </span>
            <span className="text-success">
              ◎ {tCompact('EXTRACTION LZ', 'ကယ်ဆယ်ရေးဇုန်', lang)}
            </span>
          </div>
        </div>

        {/* Right 4 Columns: Step-by-Step Mission Guide */}
        <Card
          variant="strong"
          size="md"
          className="lg:col-span-4 flex flex-col justify-between overflow-y-auto space-y-3"
        >
          <div className="space-y-3">
            {nav && (
              <div className="p-3 rounded-sm bg-accent-muted border border-accent space-y-1.5">
                <div className="flex items-center justify-between font-mono text-2xs text-accent font-bold">
                  <span className="inline-flex items-center gap-1">
                    <Navigation className="w-3.5 h-3.5" />
                    STEP {nav.activeStepNumber} / {nav.totalSteps}
                  </span>
                  <span>
                    {nav.distanceMeters}m • {nav.bearingDeg}°{' '}
                    {cardinalFromDeg(nav.bearingDeg)}
                  </span>
                </div>
                <div className="font-myanmar text-sm font-semibold text-text-primary leading-snug">
                  {tText(nav.headlineEn, nav.headlineMm, lang)}
                </div>
                <div className="font-mono text-2xs text-text-secondary font-myanmar leading-relaxed">
                  {tText(nav.subtextEn, nav.subtextMm, lang)}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full mt-1"
                  onClick={() => {
                    setPanWorld({ x: nav.targetX, z: nav.targetZ });
                    setZoom(1.75);
                  }}
                >
                  <Crosshair className="w-3.5 h-3.5" />{' '}
                  <span className="font-myanmar">
                    {tText('FOCUS ACTIVE TARGET ON MAP', 'လက်ရှိသွားရမည့်နေရာကို ပြပါ', lang)}
                  </span>
                </Button>
              </div>
            )}

            {/* Clickable Step-by-Step Progression List */}
            <div className="space-y-1.5">
              <div className="font-mono text-xs text-accent font-semibold font-myanmar">
                {tText(
                  'STEP-BY-STEP MISSION GUIDE',
                  'စစ်ဆင်ရေး အဆင့်လိုက် လုပ်ဆောင်ရန် လမ်းညွှန်',
                  lang
                )}
              </div>

              {nav?.stepWaypoints.map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() => {
                    setPanWorld({ x: wp.x, z: wp.z });
                    setZoom(1.7);
                  }}
                  className={`w-full text-left p-2.5 rounded-xs border transition-all flex items-start justify-between gap-2 cursor-pointer ${
                    wp.status === 'ACTIVE'
                      ? 'bg-accent-muted border-accent'
                      : wp.status === 'COMPLETED'
                        ? 'bg-surface-muted border-success/50'
                        : 'bg-surface-muted border-surface-border hover:border-text-muted'
                  }`}
                >
                  <div className="inline-flex items-start gap-2 font-myanmar text-xs">
                    {wp.status === 'COMPLETED' ? (
                      <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                    ) : (
                      <Circle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          wp.status === 'ACTIVE' ? 'text-accent' : 'text-text-muted'
                        }`}
                      />
                    )}
                    <div>
                      <div className="font-mono text-2xs text-text-muted">
                        STEP 0{wp.stepNumber}
                      </div>
                      <div className="text-text-primary font-medium">
                        {tText(wp.labelEn, wp.labelMm, lang)}
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant={
                      wp.status === 'COMPLETED'
                        ? 'success'
                        : wp.status === 'ACTIVE'
                          ? 'accent'
                          : 'neutral'
                    }
                  >
                    {wp.status === 'COMPLETED'
                      ? lang === 'MM'
                        ? 'ပြီးပြီ'
                        : 'DONE'
                      : wp.status === 'ACTIVE'
                        ? lang === 'MM'
                          ? 'လက်ရှိ'
                          : 'NOW'
                        : lang === 'MM'
                          ? 'နောက်အဆင့်'
                          : 'NEXT'}
                  </Badge>
                </button>
              ))}
            </div>
          </div>

          {hud.artillery?.available && (
            <div className="p-3 rounded-sm bg-hostile-muted/70 border border-hostile/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-hostile font-myanmar">
                  {tText('[4] 120MM ARTILLERY SUPPORT', '[4] ၁၂၀ မမ လက်နက်ကြီး ပစ်ကူ', lang)}
                </span>
                <Badge variant={hud.artillery.salvosRemaining > 0 ? 'hostile' : 'neutral'} size="sm">
                  {hud.artillery.salvosRemaining}/{hud.artillery.maxSalvos} SALVOS
                </Badge>
              </div>

              {hud.bagoOps?.active && (
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    variant={mapPinTool === 'ARTILLERY' ? 'danger' : 'secondary'}
                    size="sm"
                    onClick={() => setMapPinTool('ARTILLERY')}
                  >
                    120MM PIN
                  </Button>
                  <Button
                    variant={mapPinTool === 'GPS' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setMapPinTool('GPS')}
                  >
                    GPS PIN
                  </Button>
                </div>
              )}

              {hud.artillery.pinnedTarget ? (
                <div className="space-y-1.5">
                  <div className="font-mono text-2xs text-text-primary flex items-center justify-between">
                    <span>
                      TARGET: X:{hud.artillery.pinnedTarget.x} Z:{hud.artillery.pinnedTarget.z}
                    </span>
                    <span className="text-accent font-bold">
                      {hud.artillery.pinnedDistanceMeters ?? 0}M • {hud.artillery.blastRadiusMeters}M BLAST
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="danger"
                      size="sm"
                      className="flex-1"
                      disabled={
                        hud.artillery.salvosRemaining <= 0 || hud.artillery.cooldownSec > 0
                      }
                      onClick={() => {
                        if (gameEngineSingleton.firePinnedArtillery()) {
                          gameEngineSingleton.setTacticalMapOpen(false);
                        }
                      }}
                    >
                      {hud.artillery.cooldownSec > 0
                        ? `RELOADING (${hud.artillery.cooldownSec}s)`
                        : hud.artillery.salvosRemaining <= 0
                          ? 'OUT OF SALVOS'
                          : 'FIRE 120MM SALVO (3× HE)'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => gameEngineSingleton.clearArtilleryPin()}
                    >
                      CLEAR
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="font-mono text-2xs text-text-secondary font-myanmar">
                  {tText(
                    'Click anywhere on the map to pin a 120mm HE target (3 shells per salvo).',
                    'မြေပုံပေါ်တွင် ပစ်မှတ်နေရာနှိပ်၍ ၁၂၀ မမ (၃ လုံးတွဲ) ပစ်ခတ်နိုင်သည်။',
                    lang
                  )}
                </div>
              )}
            </div>
          )}

          {hud.bagoOps?.active && (
            <div className="space-y-2.5 pt-2 border-t border-surface-border">
              <div className="font-mono text-xs text-accent font-semibold font-myanmar">
                {tText('BAGO OPERATIONS MODE', 'ပဲခူးမြို့ စစ်ဆင်ရေးပြောင်းရန်', lang)}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'FREE_ROAM' as const, en: 'FREE ROAM', mm: 'စိတ်ကြိုက်' },
                    { id: 'CITY_PATROL' as const, en: 'PATROL', mm: 'မြို့ပတ်' },
                    { id: 'RECON' as const, en: 'RECON', mm: 'ကင်းထောက်' },
                  ] as const
                ).map((modeBtn) => (
                  <Button
                    key={modeBtn.id}
                    variant={hud.bagoOps?.activityMode === modeBtn.id ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => gameEngineSingleton.setSelectedBagoActivity(modeBtn.id)}
                  >
                    <span className="font-myanmar">{tCompact(modeBtn.en, modeBtn.mm, lang)}</span>
                  </Button>
                ))}
              </div>

              {hud.bagoOps.customWaypoint && (
                <div className="p-2 rounded-xs bg-ally-muted border border-ally/60 flex items-center justify-between gap-2">
                  <div className="min-w-0 font-mono text-2xs font-myanmar">
                    <div className="text-ally font-bold truncate">
                      {tCompact(
                        hud.bagoOps.customWaypoint.labelEn,
                        hud.bagoOps.customWaypoint.labelMm,
                        lang
                      )}
                    </div>
                    <div className="text-text-secondary">
                      X:{hud.bagoOps.customWaypoint.x} Z:{hud.bagoOps.customWaypoint.z}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => gameEngineSingleton.clearBagoCustomWaypoint()}
                  >
                    CLEAR
                  </Button>
                </div>
              )}

              <div className="space-y-1">
                <div className="font-mono text-2xs text-text-muted font-myanmar">
                  {tText('QUICK GPS PIN TO BAGO LANDMARK', 'ပဲခူးအထင်ကရနေရာ GPS မှတ်ရန်', lang)}
                </div>
                <div className="grid grid-cols-1 gap-1 max-h-40 overflow-y-auto pr-0.5">
                  {getBagoEastLandmarkQuickPins().map((pin) => (
                    <button
                      key={pin.id}
                      type="button"
                      onClick={() => {
                        gameEngineSingleton.setBagoCustomWaypoint(
                          pin.x,
                          pin.z,
                          pin.labelEn,
                          pin.labelMm
                        );
                        setPanWorld({ x: pin.x, z: pin.z });
                        setZoom(1.65);
                      }}
                      className="w-full text-left px-2 py-1.5 rounded-xs border border-surface-border bg-surface-muted hover:border-accent text-xs font-myanmar flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-text-primary truncate">
                        {tText(pin.labelEn, pin.labelMm, lang)}
                      </span>
                      <span className="font-mono text-2xs text-accent shrink-0">PIN</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-1.5 border-t border-surface-border space-y-1.5">
                <div className="font-mono text-2xs text-text-muted font-myanmar">
                  {tText('SQUAD & VEHICLE COMMANDS', 'တပ်စိတ်နှင့် ကားတင်/ချ အမိန့်ပေးရန်', lang)}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    variant={hud.bagoOps.squadCommand === 'FOLLOW' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => gameEngineSingleton.issueBagoSquadCommand('FOLLOW')}
                  >
                    [G] {lang === 'MM' ? 'လိုက်ပါ' : 'FOLLOW'}
                  </Button>
                  <Button
                    variant={hud.bagoOps.squadCommand === 'HOLD' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => gameEngineSingleton.issueBagoSquadCommand('HOLD')}
                  >
                    [H] {lang === 'MM' ? 'နေရာယူ' : 'HOLD'}
                  </Button>
                  <Button
                    variant={hud.bagoOps.squadCommand === 'REGROUP' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => gameEngineSingleton.issueBagoSquadCommand('REGROUP')}
                  >
                    [J] {lang === 'MM' ? 'ပြန်စုဖွဲ့' : 'REGROUP'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => gameEngineSingleton.toggleSquadVehicleBoarding()}
                  >
                    [T] {lang === 'MM' ? 'ကားတက်/ဆင်း' : 'BOARD/EXIT'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {mHud && (
            <div className="pt-2.5 border-t border-surface-border space-y-1.5">
              <div className="font-mono text-2xs text-text-muted font-myanmar">
                {tText('ISSUE SQUAD COMMAND', 'မဟာမိတ်တပ်စိတ် အမိန့်ပေးရန်', lang)}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <Button
                  variant={mHud.squadCommand === 'FOLLOW' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() =>
                    gameEngineSingleton.missionManager?.issueSquadCommand(
                      'FOLLOW',
                      gameEngineSingleton.player.feetPos
                    )
                  }
                >
                  [G] {lang === 'MM' ? 'လိုက်ပါ' : 'FOLLOW'}
                </Button>
                <Button
                  variant={mHud.squadCommand === 'HOLD' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() =>
                    gameEngineSingleton.missionManager?.issueSquadCommand(
                      'HOLD',
                      gameEngineSingleton.player.feetPos
                    )
                  }
                >
                  [H] {lang === 'MM' ? 'နေရာယူ' : 'HOLD'}
                </Button>
                <Button
                  variant={mHud.squadCommand === 'REGROUP' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() =>
                    gameEngineSingleton.missionManager?.issueSquadCommand(
                      'REGROUP',
                      gameEngineSingleton.player.feetPos
                    )
                  }
                >
                  [J] {lang === 'MM' ? 'ပြန်စုဖွဲ့' : 'REGROUP'}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

