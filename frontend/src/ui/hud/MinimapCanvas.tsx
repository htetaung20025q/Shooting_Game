import React, { useEffect, useRef } from 'react';
import { Maximize2 } from 'lucide-react';
import type { MultiplayerMapId } from '../../../../shared/multiplayerTypes';
import { BAGO_EAST_BASES, getBagoEastServerBundle } from '../../../../shared/mapLayout';
import { BAGO_REAL_LAKES } from '../../../../shared/bagoRealRoadsAndLakes';
import { gameEngineSingleton } from '../../engine/GameEngine';
import {
  BORDER_HIGHWAY_POINTS,
  BORDER_TRENCH_SEGMENTS,
  CITY_DISTRICT_BRIDGES,
  HIGHLAND_VILLAGE_BRIDGE_ZS,
  sampleHighlandRiverCenterX,
} from '../../../../shared/terrainMath';
import type {
  GameModeId,
  LanguageMode,
  MinimapEntity,
  ObjectiveMarker,
  TacticalNavigationState,
} from '../../contracts/game.contracts';
import { LANDMARKS, sampleRiverCenterX } from '../../engine/map/TerrainHeightfield';
import {
  OPEN_WORLD_BRIDGES,
  sampleOpenWorldRiverCenterX,
} from '../../engine/world/OpenWorldHeightfield';
import { WORLD_REGIONS } from '../../engine/world/RegionManager';
import { OPEN_WORLD_ROADS } from '../../engine/world/WorldManager';
import { tCompact } from '../../i18n/localization';

interface MinimapCanvasProps {
  readonly mode?: GameModeId;
  readonly mapId?: MultiplayerMapId | 'bago_open_world';
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly entities: readonly MinimapEntity[];
  readonly objectives: readonly ObjectiveMarker[];
  readonly navigation: TacticalNavigationState | null;
  readonly language: LanguageMode;
  readonly compact?: boolean;
  readonly onOpenFullMap: () => void;
}

function drawChevronHead(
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
  ctx.lineTo(-size * 0.72, -size * 0.68);
  ctx.lineTo(-size * 0.3, 0);
  ctx.lineTo(-size * 0.72, size * 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export const MinimapCanvas: React.FC<MinimapCanvasProps> = ({
  mode,
  mapId,
  playerX,
  playerZ,
  playerYaw,
  entities,
  objectives,
  navigation,
  language,
  compact = false,
  onOpenFullMap,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    mode,
    mapId,
    playerX,
    playerZ,
    playerYaw,
    entities,
    objectives,
    navigation,
    compact,
  });
  propsRef.current = {
    mode,
    mapId,
    playerX,
    playerZ,
    playerYaw,
    entities,
    objectives,
    navigation,
    compact,
  };

  useEffect(() => {
    let rafId = 0;

    // Resolve CSS custom properties once per mount instead of 16x per animation frame
    const styles = getComputedStyle(document.documentElement);
    const colBg = styles.getPropertyValue('--surface-strong').trim();
    const colBorder = styles.getPropertyValue('--surface-border').trim();
    const colAccent = styles.getPropertyValue('--accent').trim();
    const colAlly = styles.getPropertyValue('--ally').trim();
    const colHostile = styles.getPropertyValue('--hostile').trim();
    const colSuccess = styles.getPropertyValue('--success').trim();
    const colText = styles.getPropertyValue('--text-primary').trim();
    const colTatmadaw = styles.getPropertyValue('--faction-tatmadaw').trim();
    const colEao = styles.getPropertyValue('--faction-eao').trim();
    const colWater = styles.getPropertyValue('--radar-water').trim();
    const colForest = styles.getPropertyValue('--radar-forest').trim();
    const colBridge = styles.getPropertyValue('--radar-bridge').trim();
    const colRoute = styles.getPropertyValue('--map-route').trim();
    const colRouteGlow = styles.getPropertyValue('--map-route-glow').trim();
    const colRouteNext = styles.getPropertyValue('--map-route-next').trim();
    const colExtract = styles.getPropertyValue('--map-extract').trim();

    const renderRadar = (timeMs: number): void => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        mode: currentMode,
        mapId: currentMapId,
        playerX: px,
        playerZ: pz,
        playerYaw: pyaw,
        entities: ents,
        objectives: objs,
        navigation: nav,
        compact: isCompact,
      } = propsRef.current;

      const isBagoEast = currentMapId === 'bago_east';
      const is720Border = currentMapId === 'border_battlefield';
      const is640Arena = currentMapId === 'city_district' || currentMapId === 'highland_village';
      const size = canvas.width;
      const half = size * 0.5;
      const metersToPx =
        currentMode === 'OPEN_WORLD'
          ? isCompact
            ? 0.34
            : 0.62
          : isBagoEast
            ? isCompact
              ? 0.24
              : 0.42
            : is720Border
              ? isCompact
                ? 0.40
                : 0.72
              : is640Arena
                ? isCompact
                  ? 0.44
                  : 0.78
                : isCompact
                  ? 0.58
                  : 1.05;

      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = colBg;
      ctx.fillRect(0, 0, size, size);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.clip();

      ctx.translate(half, half);
      ctx.rotate(pyaw);

      const toRadar = (wx: number, wz: number): [number, number] => [
        (wx - px) * metersToPx,
        (wz - pz) * metersToPx,
      ];

      if (currentMode === 'OPEN_WORLD') {
        // 1. Open-World Region Contours
        ctx.fillStyle = colForest;
        for (const region of WORLD_REGIONS) {
          const [rx, rz] = toRadar(region.center[0], region.center[1]);
          ctx.beginPath();
          ctx.arc(rx, rz, region.radiusMeters * metersToPx, 0, Math.PI * 2);
          ctx.fill();
        }

        // 2. Interconnected Highways & Dirt Trails
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const road of OPEN_WORLD_ROADS) {
          ctx.strokeStyle = colBorder;
          ctx.lineWidth = Math.max(2, road.widthMeters * metersToPx * 0.72);
          ctx.beginPath();
          road.points.forEach(([wx, wz], idx) => {
            const [rx, rz] = toRadar(wx, wz);
            if (idx === 0) ctx.moveTo(rx, rz);
            else ctx.lineTo(rx, rz);
          });
          ctx.stroke();
        }

        // 3. Winding Open-World River
        ctx.strokeStyle = colWater;
        ctx.lineWidth = Math.max(5, 22 * metersToPx);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let z = -520; z <= 520; z += 20) {
          const [rx, rz] = toRadar(sampleOpenWorldRiverCenterX(z), z);
          if (z === -520) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.stroke();

        // 4. Open-World River & Stream Bridges
        ctx.fillStyle = colBridge;
        for (const br of OPEN_WORLD_BRIDGES) {
          const [bx, bz] = toRadar(br.x, br.z);
          ctx.save();
          ctx.translate(bx, bz);
          ctx.rotate(-br.rotY);
          const bw = Math.max(8, br.halfLength * 2 * metersToPx);
          const bh = Math.max(3, br.halfWidth * 2 * metersToPx);
          ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
          ctx.restore();
        }
      } else if (isBagoEast) {
        const bago = getBagoEastServerBundle();
        // Water bodies (Bago River, Historic Moat, Lake Pyar Kan)
        ctx.fillStyle = colWater;
        ctx.strokeStyle = colWater;
        for (const wItem of bago.water2d) {
          if (wItem.pts.length < 2) continue;
          ctx.beginPath();
          wItem.pts.forEach(([wx, wz], idx) => {
            const [rx, rz] = toRadar(wx, wz);
            if (idx === 0) ctx.moveTo(rx, rz);
            else ctx.lineTo(rx, rz);
          });
          if (wItem.type === 'poly') {
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.lineWidth = Math.max(2.5, (wItem.width ?? 14) * metersToPx);
            ctx.stroke();
          }
        }
        // Highlight real lakes & historic moat polygons with crisp shoreline outlines
        for (const lake of BAGO_REAL_LAKES) {
          if (lake.ring.length < 3) continue;
          ctx.beginPath();
          lake.ring.forEach(([wx, wz], idx) => {
            const [rx, rz] = toRadar(wx, wz);
            if (idx === 0) ctx.moveTo(rx, rz);
            else ctx.lineTo(rx, rz);
          });
          ctx.closePath();
          ctx.fillStyle = colWater;
          ctx.globalAlpha = 0.86;
          ctx.fill();
          ctx.strokeStyle = colAlly;
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // Real OSM road network
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const road of bago.roads2d) {
          if (road.pts.length < 2) continue;
          const isArterial = road.hw === 'trunk' || road.hw === 'primary' || road.hw === 'secondary' || road.hw === 'tertiary';
          ctx.strokeStyle = road.bridge ? colBridge : isArterial ? colText : colBorder;
          ctx.globalAlpha = road.bridge ? 0.95 : isArterial ? 0.65 : 0.45;
          ctx.lineWidth = road.bridge ? 3.2 : isArterial ? 2.2 : 1.0;
          ctx.beginPath();
          road.pts.forEach(([wx, wz], idx) => {
            const [rx, rz] = toRadar(wx, wz);
            if (idx === 0) ctx.moveTo(rx, rz);
            else ctx.lineTo(rx, rz);
          });
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // Verified landmark dots
        ctx.fillStyle = colAccent;
        for (const lm of bago.landmarks) {
          const [lx, lz] = toRadar(lm.pos[0], lm.pos[2]);
          ctx.beginPath();
          ctx.arc(lx, lz, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        // Large Walled Myanmar Army Compound (104m x 78m) & Small EAO Outpost (34m x 26m)
        const tc = BAGO_EAST_BASES.TATMADAW_COMPOUND;
        const [tcx, tcz] = toRadar(tc.centerX, tc.centerZ);
        ctx.strokeStyle = colTatmadaw;
        ctx.fillStyle = colTatmadaw;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(
          tcx - tc.halfX * metersToPx,
          tcz - tc.halfZ * metersToPx,
          tc.halfX * 2 * metersToPx,
          tc.halfZ * 2 * metersToPx
        );
        ctx.globalAlpha = 0.95;
        ctx.strokeRect(
          tcx - tc.halfX * metersToPx,
          tcz - tc.halfZ * metersToPx,
          tc.halfX * 2 * metersToPx,
          tc.halfZ * 2 * metersToPx
        );

        const eo = BAGO_EAST_BASES.EAO_OUTPOST;
        const [eox, eoz] = toRadar(eo.centerX, eo.centerZ);
        ctx.strokeStyle = colEao;
        ctx.fillStyle = colEao;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(
          eox - eo.halfX * metersToPx,
          eoz - eo.halfZ * metersToPx,
          eo.halfX * 2 * metersToPx,
          eo.halfZ * 2 * metersToPx
        );
        ctx.globalAlpha = 0.95;
        ctx.strokeRect(
          eox - eo.halfX * metersToPx,
          eoz - eo.halfZ * metersToPx,
          eo.halfX * 2 * metersToPx,
          eo.halfZ * 2 * metersToPx
        );
        ctx.globalAlpha = 1;

        // Live local civilians & civilian cars/motorcycles
        const lifeMarkers = gameEngineSingleton.cityLife.getMapMarkers();
        ctx.fillStyle = colText;
        for (const m of lifeMarkers) {
          const [mx, mz] = toRadar(m.x, m.z);
          ctx.globalAlpha = m.kind === 'CIVILIAN' ? 0.45 : 0.72;
          ctx.fillRect(mx - 1.2, mz - 1.2, m.kind === 'CAR' ? 3.2 : 2.2, m.kind === 'CAR' ? 3.2 : 2.2);
        }
        ctx.globalAlpha = 1;
      } else if (currentMapId === 'border_battlefield') {
        ctx.fillStyle = colForest;
        for (const [fx, fz, rad] of [
          [-95, -155, 65], [108, -148, 62], [-24, 118, 68], [82, 128, 65],
        ] as const) {
          const [rx, rz] = toRadar(fx, fz);
          ctx.beginPath();
          ctx.arc(rx, rz, rad * metersToPx, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = colBorder;
        ctx.lineWidth = Math.max(3, 10.6 * metersToPx);
        ctx.lineCap = 'round';
        ctx.beginPath();
        BORDER_HIGHWAY_POINTS.forEach(([hx, hz], idx) => {
          const [rx, rz] = toRadar(hx, hz);
          if (idx === 0) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        });
        ctx.stroke();

        ctx.strokeStyle = colBridge;
        ctx.lineWidth = Math.max(1.5, 3.6 * metersToPx);
        for (const seg of BORDER_TRENCH_SEGMENTS) {
          const [ax, az] = toRadar(seg.ax, seg.az);
          const [bx, bz] = toRadar(seg.bx, seg.bz);
          ctx.beginPath();
          ctx.moveTo(ax, az);
          ctx.lineTo(bx, bz);
          ctx.stroke();
        }
      } else if (currentMapId === 'city_district') {
        // City Avenues & Downtown Grid
        ctx.fillStyle = colBorder;
        const [nwx, nwz] = toRadar(-178, -99);
        ctx.fillRect(nwx, nwz, 356 * metersToPx, 15 * metersToPx);
        const [swx, swz] = toRadar(-178, 84);
        ctx.fillRect(swx, swz, 356 * metersToPx, 15 * metersToPx);
        const [wwx, wwz] = toRadar(-80, -145);
        ctx.fillRect(wwx, wwz, 16 * metersToPx, 290 * metersToPx);
        const [ewx, ewz] = toRadar(64, -145);
        ctx.fillRect(ewx, ewz, 16 * metersToPx, 290 * metersToPx);

        // East-West Canal
        ctx.fillStyle = colWater;
        const [cx, cz] = toRadar(-280, -11.5);
        ctx.fillRect(cx, cz, 560 * metersToPx, 23 * metersToPx);

        // 3 Urban Canal Bridges
        ctx.fillStyle = colBridge;
        for (const br of CITY_DISTRICT_BRIDGES) {
          const [bx, bz] = toRadar(br.x - br.halfWidth, br.z - br.halfLength);
          ctx.fillRect(bx, bz, br.halfWidth * 2 * metersToPx, br.halfLength * 2 * metersToPx);
        }

        // Major City Blocks & Suburbs
        ctx.strokeStyle = colBorder;
        ctx.lineWidth = 1;
        for (const [bx, bz, bw, bd] of [
          [-11, -132, 22, 16], [-11, 116, 22, 16],
          [-42, -55, 16, 14], [26, -55, 16, 14],
          [-42, 41, 16, 14], [26, 41, 16, 14],
          [-215, -45, 36, 95], [179, -45, 36, 95],
        ] as const) {
          const [rx, rz] = toRadar(bx, bz);
          ctx.strokeRect(rx, rz, bw * metersToPx, bd * metersToPx);
        }
      } else if (currentMapId === 'highland_village') {
        ctx.fillStyle = colForest;
        for (const [vx, vz, rad] of [
          [-110, -95, 36], [22, -18, 30], [128, -72, 28], [105, 95, 34], [-118, 105, 32],
        ] as const) {
          const [rx, rz] = toRadar(vx, vz);
          ctx.beginPath();
          ctx.arc(rx, rz, rad * metersToPx, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = colWater;
        ctx.lineWidth = 16 * metersToPx;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let z = -290; z <= 290; z += 18) {
          const [rx, rz] = toRadar(sampleHighlandRiverCenterX(z), z);
          if (z === -290) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.stroke();

        ctx.fillStyle = colBridge;
        for (const bz of HIGHLAND_VILLAGE_BRIDGE_ZS) {
          const bx = sampleHighlandRiverCenterX(bz);
          const [rx, rz] = toRadar(bx - 11.2, bz - 3.1);
          ctx.fillRect(rx, rz, 22.4 * metersToPx, 6.2 * metersToPx);
        }
      } else {
        // 1. Forest Sector Contours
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

        // 2. Winding River
        ctx.strokeStyle = colWater;
        ctx.lineWidth = 15 * metersToPx;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let z = -150; z <= 170; z += 10) {
          const [rx, rz] = toRadar(sampleRiverCenterX(z), z);
          if (z === -150) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        }
        ctx.stroke();

        // 3. Two Walkable Wooden River Bridges
        ctx.fillStyle = colBridge;
        for (const bz of [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]) {
          const bx = sampleRiverCenterX(bz);
          const [rx, rz] = toRadar(bx - 8, bz - 2.4);
          ctx.fillRect(rx, rz, 16 * metersToPx, 4.8 * metersToPx);
        }

        // 4. Settlement Footprints
        ctx.strokeStyle = colBorder;
        ctx.lineWidth = 1;
        const [vilX, vilZ] = toRadar(
          LANDMARKS.VILLAGE_CENTER[0] - 14,
          LANDMARKS.VILLAGE_CENTER[1] - 14
        );
        ctx.strokeRect(vilX, vilZ, 28 * metersToPx, 28 * metersToPx);

        const [cmpX, cmpZ] = toRadar(
          LANDMARKS.MILITARY_CAMP_CENTER[0] - 16,
          LANDMARKS.MILITARY_CAMP_CENTER[1] - 16
        );
        ctx.strokeRect(cmpX, cmpZ, 32 * metersToPx, 32 * metersToPx);
      }

      // 5. Step-by-Step Animated Navigation Route & Marching Arrowheads
      if (nav && nav.activePathPoints.length >= 2) {
        const radarPts = nav.activePathPoints.map(([wx, wz]) => toRadar(wx, wz));

        // Soft tactical glow underlay
        ctx.strokeStyle = colRouteGlow;
        ctx.lineWidth = 5.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        radarPts.forEach(([rx, rz], idx) => {
          if (idx === 0) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        });
        ctx.stroke();

        // Crisp dashed route spine
        ctx.strokeStyle = colRoute;
        ctx.lineWidth = 2.0;
        ctx.setLineDash([5, 4]);
        ctx.lineDashOffset = -(timeMs * 0.024) % 9;
        ctx.beginPath();
        radarPts.forEach(([rx, rz], idx) => {
          if (idx === 0) ctx.moveTo(rx, rz);
          else ctx.lineTo(rx, rz);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Animated marching directional chevrons along each path segment
        const spacingPx = 22;
        const phasePx = (timeMs * 0.032) % spacingPx;
        for (let i = 0; i < radarPts.length - 1; i++) {
          const [x0, y0] = radarPts[i];
          const [x1, y1] = radarPts[i + 1];
          const segDx = x1 - x0;
          const segDy = y1 - y0;
          const segLen = Math.hypot(segDx, segDy);
          if (segLen < 6) continue;
          const ang = Math.atan2(segDy, segDx);

          for (let d = phasePx; d < segLen - 4; d += spacingPx) {
            const cx = x0 + (segDx / segLen) * d;
            const cy = y0 + (segDy / segLen) * d;
            if (Math.hypot(cx, cy) < half - 8) {
              drawChevronHead(ctx, cx, cy, ang, 4.4, colRoute);
            }
          }
        }
      }

      // 6. Step Waypoint Rings & Numbered Pins
      if (nav) {
        for (const wp of nav.stepWaypoints) {
          const [wx, wz] = toRadar(wp.x, wp.z);
          if (Math.hypot(wx, wz) > half + 12) continue;
          const pinCol =
            wp.status === 'COMPLETED'
              ? colSuccess
              : wp.kind === 'EXTRACTION'
                ? colExtract
                : wp.status === 'ACTIVE'
                  ? colRoute
                  : colRouteNext;

          ctx.strokeStyle = pinCol;
          ctx.lineWidth = wp.status === 'ACTIVE' ? 2.2 : 1.3;
          ctx.beginPath();
          ctx.arc(wx, wz, Math.max(6, Math.min(14, wp.radiusMeters * metersToPx * 0.65)), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 7. Capture Zone Squares
      for (const obj of objs) {
        const [ox, oz] = toRadar(obj.x, obj.z);
        ctx.strokeStyle =
          obj.owner === 'TATMADAW'
            ? colTatmadaw
            : obj.owner === 'EAO'
              ? colEao
              : colAccent;
        ctx.lineWidth = 2;
        ctx.strokeRect(ox - 5, oz - 5, 10, 10);
      }

      // 8. Allied, Hostile, VIP & Extraction Entities
      for (const ent of ents) {
        const [ex, ez] = toRadar(ent.x, ent.z);
        const dist = Math.hypot(ex, ez);
        if (dist > half - 6) continue;

        if (ent.type === 'EXTRACT') {
          ctx.strokeStyle = colExtract;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ex, ez, 6.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = colExtract;
          ctx.beginPath();
          ctx.arc(ex, ez, 2.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (ent.type === 'VIP') {
          ctx.fillStyle = colRoute;
          ctx.beginPath();
          ctx.arc(ex, ez, 4.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = colBg;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else if (ent.type === 'OBJECTIVE') {
          ctx.fillStyle = colAccent;
          ctx.fillRect(ex - 4, ez - 4, 8, 8);
        } else if (ent.type === 'RECON_ZONE') {
          ctx.strokeStyle = colAccent;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(ex, ez, 9, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (ent.type === 'CIVILIAN') {
          ctx.fillStyle = ent.label === 'SAFE' ? colSuccess : colRoute;
          ctx.beginPath();
          ctx.moveTo(ex, ez - 4);
          ctx.lineTo(ex + 3.5, ez);
          ctx.lineTo(ex, ez + 4);
          ctx.lineTo(ex - 3.5, ez);
          ctx.closePath();
          ctx.fill();
        } else if (ent.type === 'ZOMBIE') {
          ctx.fillStyle = ent.label === 'ALPHA' ? colAccent : colHostile;
          ctx.beginPath();
          ctx.arc(ex, ez, ent.label === 'ALPHA' ? 4.8 : 2.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (ent.type === 'VEHICLE') {
          ctx.fillStyle = colHostile;
          ctx.fillRect(ex - 5, ez - 3.5, 10, 7);
          ctx.strokeStyle = colAccent;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(ex - 5, ez - 3.5, 10, 7);
        } else {
          ctx.fillStyle = ent.type === 'ALLY' ? colAlly : colHostile;
          ctx.beginPath();
          ctx.arc(ex, ez, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();

      // Radar concentric range rings
      ctx.strokeStyle = colBorder;
      ctx.lineWidth = 1;
      for (const r of isCompact ? [28, 48] : [42, 76]) {
        ctx.beginPath();
        ctx.arc(half, half, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Edge-Clamped Off-Screen Directional Arrowhead + Distance Badge when target > radar radius
      if (nav) {
        const rawDx = (nav.targetX - px) * metersToPx;
        const rawDz = (nav.targetZ - pz) * metersToPx;
        const cosY = Math.cos(pyaw);
        const sinY = Math.sin(pyaw);
        const sx = rawDx * cosY - rawDz * sinY;
        const sy = rawDx * sinY + rawDz * cosY;
        const sDist = Math.hypot(sx, sy);

        if (sDist > half - 14 && sDist > 1) {
          const ang = Math.atan2(sy, sx);
          const clampR = half - 10;
          const edgeX = half + Math.cos(ang) * clampR;
          const edgeY = half + Math.sin(ang) * clampR;

          // Pulsing halo + directional arrowhead on radar rim
          ctx.fillStyle = colRouteGlow;
          ctx.beginPath();
          ctx.arc(edgeX, edgeY, 9, 0, Math.PI * 2);
          ctx.fill();
          drawChevronHead(ctx, edgeX, edgeY, ang, 6.2, colRoute);
        }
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

      rafId = requestAnimationFrame(renderRadar);
    };

    rafId = requestAnimationFrame(renderRadar);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const pxSize = compact ? 96 : 156;

  return (
    <div
      className={`bg-bg-primary/75 backdrop-blur-md border border-surface-border rounded-sm p-1 shadow-panel ${
        compact ? 'w-[104px]' : 'w-[164px]'
      }`}
    >
      <div className="relative">
        <canvas ref={canvasRef} width={pxSize} height={pxSize} className="block rounded-xs" />
        <span className="absolute top-1 left-1.5 px-1 py-0.5 rounded-xs bg-bg-primary/70 font-mono text-[10px] leading-none text-accent/90 tracking-wider">
          RADAR
        </span>
        {navigation && (
          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-xs bg-bg-primary/80 border border-accent/40 font-mono text-[10px] leading-none text-accent font-bold">
            ➤ {navigation.distanceMeters}m
          </span>
        )}
        <button
          type="button"
          onClick={onOpenFullMap}
          title={tCompact('FULL MAP [M]', 'မြေပုံအပြည့် [M]', language)}
          className="pointer-events-auto absolute bottom-1 left-1 px-1.5 py-0.5 rounded-xs bg-bg-primary/85 hover:bg-accent/20 border border-surface-border hover:border-accent transition-colors inline-flex items-center gap-1 font-mono text-[10px] leading-none text-text-primary cursor-pointer"
        >
          <Maximize2 className="w-2.5 h-2.5 text-accent" />
          <span>{compact ? 'MAP' : '[M]'}</span>
        </button>
      </div>
    </div>
  );
};
