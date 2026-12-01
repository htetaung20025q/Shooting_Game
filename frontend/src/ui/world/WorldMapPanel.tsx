import React, { useEffect, useRef } from 'react';
import {
  CheckCircle2,
  Compass,
  Crosshair,
  Lock,
  MapPin,
  Navigation,
  Shield,
  Sun,
  Trash2,
  Truck,
  Undo2,
  Users,
} from 'lucide-react';
import type {
  CustomBattleStyle,
  FactionId,
  WorldTimeOfDay,
} from '../../contracts/game.contracts';
import { getFactionVehicleRoster } from '../../engine/vehicle/VehicleConfig';
import {
  useWorldMapUi,
  worldUiController,
} from '../../engine/world/WorldUIController';
import { tCompact, tText } from '../../i18n/localization';
import { useHudTelemetry } from '../../store/useGameStore';
import { Badge, Button, Card } from '../primitives/Atoms';

const TIME_OPTIONS: ReadonlyArray<{
  readonly id: WorldTimeOfDay;
  readonly label: string;
}> = [
  { id: 'DAWN', label: 'DAWN' },
  { id: 'DAY', label: 'DAY' },
  { id: 'DUSK', label: 'DUSK' },
  { id: 'NIGHT', label: 'NIGHT' },
];

const BATTLE_STYLE_OPTIONS: ReadonlyArray<{
  readonly id: CustomBattleStyle;
  readonly en: string;
  readonly mm: string;
}> = [
  { id: 'ASSAULT', en: 'ASSAULT', mm: 'ထိုးစစ်' },
  { id: 'AMBUSH', en: 'AMBUSH', mm: 'ချုံခိုတိုက်' },
  { id: 'CAPTURE', en: 'CAPTURE', mm: 'သိမ်းပိုက်' },
  { id: 'DEFEND', en: 'DEFEND', mm: 'ခံစစ်' },
  { id: 'RESCUE', en: 'RESCUE', mm: 'ကယ်ဆယ်' },
];

export const WorldMapPanel: React.FC<{
  readonly selectedFaction: FactionId;
  readonly onStageJourney?: () => void;
}> = ({ selectedFaction, onStageJourney }) => {
  const hud = useHudTelemetry();
  const lang = hud.language;
  const ui = useWorldMapUi();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { map } = ui;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const styles = getComputedStyle(document.documentElement);
    const bgCol = styles.getPropertyValue('--bg-elevated').trim() || 'rgb(14, 21, 30)';
    const gridCol = styles.getPropertyValue('--map-grid').trim() || 'rgba(148,179,204,0.12)';
    const forestCol = styles.getPropertyValue('--radar-forest').trim() || 'rgba(42,78,44,0.35)';
    const waterCol = styles.getPropertyValue('--radar-water').trim() || 'rgba(45,138,158,0.55)';
    const roadAsphalt = styles.getPropertyValue('--text-secondary').trim() || 'rgb(203,213,225)';
    const roadDirt = styles.getPropertyValue('--radar-bridge').trim() || 'rgb(200,157,102)';
    const accentCol = styles.getPropertyValue('--accent').trim() || 'rgb(230,157,36)';
    const allyCol = styles.getPropertyValue('--ally').trim() || 'rgb(56,189,248)';
    const hostileCol = styles.getPropertyValue('--hostile').trim() || 'rgb(239,68,68)';
    const successCol = styles.getPropertyValue('--success').trim() || 'rgb(34,197,94)';
    const mutedCol = styles.getPropertyValue('--text-muted').trim() || 'rgb(148,163,184)';
    const textCol = styles.getPropertyValue('--text-primary').trim() || 'rgb(241,245,249)';
    const routeCol = styles.getPropertyValue('--map-route').trim() || 'rgb(251,191,36)';

    const toPx = (nx: number, ny: number): [number, number] => [nx * w, ny * h];

    // 1. Background & Topographic Grid (100m increments across 1080m)
    ctx.fillStyle = bgCol;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    const gridStep = w / 10;
    for (let g = gridStep; g < w; g += gridStep) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(w, g);
      ctx.stroke();
    }

    // 2. 7 Distinct Geographical Region Territories
    for (const rPin of map.regions) {
      const [rx, ry] = toPx(rPin.normX, rPin.normY);
      const rad = rPin.normRadius * w;
      const isSelected = rPin.spec.id === map.selectedRegion.id;

      ctx.save();
      ctx.fillStyle = isSelected ? 'rgba(230, 157, 36, 0.14)' : forestCol;
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isSelected
        ? accentCol
        : rPin.unlocked
          ? allyCol
          : mutedCol;
      ctx.lineWidth = isSelected ? 2.4 : 1.2;
      if (!rPin.unlocked) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Connected River Corridor
    if (map.riverNormPoints.length >= 2) {
      ctx.save();
      ctx.strokeStyle = waterCol;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      map.riverNormPoints.forEach((pt, idx) => {
        const [px, py] = toPx(pt[0], pt[1]);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 4. Interconnected Highway & Trail Road Network
    for (const road of map.roads) {
      ctx.save();
      ctx.strokeStyle = road.spec.surface === 'ASPHALT' ? roadAsphalt : roadDirt;
      ctx.lineWidth = road.spec.surface === 'ASPHALT' ? 4 : 2.5;
      if (road.spec.surface === 'DIRT') ctx.setLineDash([6, 4]);
      ctx.beginPath();
      road.normPoints.forEach((pt, idx) => {
        const [px, py] = toPx(pt[0], pt[1]);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 5. GPS Journey Route Polyline to Selected Mission Destination
    if (map.destinationMarker.routeNormPoints.length >= 2) {
      ctx.save();
      ctx.strokeStyle = routeCol;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      map.destinationMarker.routeNormPoints.forEach((pt, idx) => {
        const [px, py] = toPx(pt[0], pt[1]);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 6. Region Names (Displayed above zone rings)
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    for (const rPin of map.regions) {
      const [rx, ry] = toPx(rPin.normX, rPin.normY);
      ctx.fillStyle = rPin.spec.id === map.selectedRegion.id ? accentCol : textCol;
      const shortLabel = rPin.spec.id.replace('_', ' ');
      ctx.fillText(
        rPin.unlocked ? shortLabel : `[LOCKED] ${shortLabel}`,
        rx,
        ry - rPin.normRadius * h + 14
      );
    }

    // 7. Mission Location Pins (Connected 1:1 to World Coordinates)
    for (const mPin of map.missions) {
      const [mx, my] = toPx(mPin.normX, mPin.normY);
      const isSelected = mPin.spec.id === map.selectedMission.id;
      const fill =
        mPin.status === 'COMPLETED'
          ? successCol
          : mPin.status === 'LOCKED'
            ? mutedCol
            : isSelected
              ? accentCol
              : hostileCol;

      if (isSelected) {
        ctx.strokeStyle = accentCol;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx, my, 13, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(mx, my, isSelected ? 7.5 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = bgCol;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = textCol;
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`OW-${String(mPin.spec.orderIndex).padStart(2, '0')}`, mx, my + 16);
    }

    // 8. Vehicle Staging / Current Vehicle Marker
    {
      const [vx, vy] = toPx(map.vehicleMarker.normX, map.vehicleMarker.normY);
      ctx.save();
      ctx.translate(vx, vy);
      ctx.fillStyle = accentCol;
      ctx.fillRect(-6, -4, 12, 8);
      ctx.strokeStyle = bgCol;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-6, -4, 12, 8);
      ctx.restore();
    }

    // 9. Custom 30v30 Scenario Overlay: Staging Base Triangle & Player-Placed Enemy Pockets
    if (map.plannerMode === 'CUSTOM') {
      const [sx, sy] = toPx(
        map.customScenario.stagingNorm[0],
        map.customScenario.stagingNorm[1]
      );
      ctx.fillStyle = successCol;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 9);
      ctx.lineTo(sx - 8, sy + 7);
      ctx.lineTo(sx + 8, sy + 7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = bgCol;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = successCol;
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `STAGING (${map.customScenario.convoyVehiclesRequired} VEH • ${map.customScenario.allyCount} TROOPS)`,
        sx,
        sy - 13
      );

      map.customScenario.enemyPins.forEach((ep, idx) => {
        const [ex, ey] = toPx(ep.normX, ep.normY);
        ctx.strokeStyle = hostileCol;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ex, ey, 16, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(ex - 21, ey);
        ctx.lineTo(ex - 9, ey);
        ctx.moveTo(ex + 9, ey);
        ctx.lineTo(ex + 21, ey);
        ctx.moveTo(ex, ey - 21);
        ctx.lineTo(ex, ey - 9);
        ctx.moveTo(ex, ey + 9);
        ctx.lineTo(ex, ey + 21);
        ctx.stroke();

        ctx.fillStyle = hostileCol;
        ctx.beginPath();
        ctx.arc(ex, ey, 5, 0, Math.PI * 2);
        ctx.fill();

        const perPocket = Math.ceil(
          map.customScenario.enemyCount / map.customScenario.enemyPins.length
        );
        ctx.font = 'bold 10px monospace';
        ctx.fillText(`ENEMY #${idx + 1} (~${perPocket})`, ex, ey + 27);
      });
    }

    // 10. Live Player Current Location Marker
    {
      const [px, py] = toPx(map.playerMarker.normX, map.playerMarker.normY);
      ctx.fillStyle = allyCol;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = textCol;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [map]);

  const onCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    worldUiController.handleMapClick(nx, ny);
  };

  const selectedMissionPin =
    map.missions.find((m) => m.spec.id === map.selectedMission.id) ?? map.missions[0];

  return (
    <div className="lg:col-span-12 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Top Planner Mode Bar: Preset Campaign Ops vs Custom 30v30 Tactical Sandbox */}
      <div className="lg:col-span-12 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-sm bg-bg-elevated/90 border border-surface-border">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={map.plannerMode === 'PRESET' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => worldUiController.setPlannerMode('PRESET')}
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="font-myanmar">
              {tCompact('CAMPAIGN OPERATIONS (8)', 'စစ်ဆင်ရေး (၈ ခု)', lang)}
            </span>
          </Button>
          <Button
            variant={map.plannerMode === 'CUSTOM' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => worldUiController.setPlannerMode('CUSTOM')}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="font-myanmar">
              {tCompact('CUSTOM OPEN BATTLE (UP TO 30v30)', 'စိတ်ကြိုက် ၃၀v၃၀ တိုက်ပွဲ', lang)}
            </span>
          </Button>
        </div>
        <div className="font-mono text-2xs text-accent font-myanmar">
          {map.plannerMode === 'CUSTOM'
            ? tText(
                'CLICK ANYWHERE ON THE MAP TO DEPLOY ENEMIES • OVERFLOW ALLIES AUTO-FOLLOW IN ESCORT TRUCKS',
                'မြေပုံပေါ် နှိပ်၍ ရန်သူနေရာသတ်မှတ်ပါ • ကားတစ်စီးမဆံ့ပါက နောက်ထပ်ယာဉ်တန်း အလိုအလျောက် လိုက်ပါမည်',
                lang
              )
            : tText(
                'SELECT REGION & MISSION PIN ON THE WORLD MAP',
                'မြေပုံပေါ်တွင် နယ်မြေနှင့် စစ်ဆင်ရေးကို ရွေးချယ်ပါ',
                lang
              )}
        </div>
      </div>

      {/* Left 3 Columns: 7 Geographical Regions (Select Region or Custom Staging Base) */}
      <Card variant="strong" size="md" className="lg:col-span-3 space-y-3">
        <div className="flex items-center justify-between border-b border-surface-border pb-2">
          <div>
            <div className="font-mono text-2xs text-accent">
              {map.plannerMode === 'CUSTOM' ? 'CHOOSE STAGING BASE' : 'OPEN-WORLD THEATER'}
            </div>
            <h2 className="font-display text-lg uppercase">7 REGIONS (1.08 KM)</h2>
          </div>
          <Badge variant="ally">
            {map.regions.filter((r) => r.unlocked).length} / {map.regions.length}
          </Badge>
        </div>

        <div className="space-y-1.5 max-h-[54vh] overflow-y-auto pr-1">
          {map.regions.map((r) => {
            const active =
              map.plannerMode === 'CUSTOM'
                ? r.spec.id === map.customScenario.stagingRegion.id
                : r.spec.id === map.selectedRegion.id;
            return (
              <button
                key={r.spec.id}
                type="button"
                onClick={() =>
                  map.plannerMode === 'CUSTOM'
                    ? worldUiController.setCustomStagingRegion(r.spec.id)
                    : worldUiController.selectRegion(r.spec.id)
                }
                className={`w-full text-left p-2.5 rounded-sm border transition-all cursor-pointer ${
                  active
                    ? 'bg-accent/20 border-accent shadow-glow'
                    : r.unlocked || map.plannerMode === 'CUSTOM'
                      ? 'bg-bg-elevated/85 border-surface-border hover:border-text-muted'
                      : 'bg-bg-elevated/60 border-surface-border opacity-70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-2xs text-accent">{r.spec.code}</span>
                  {map.plannerMode === 'CUSTOM' ? (
                    active ? (
                      <Badge variant="success">STAGING BASE</Badge>
                    ) : null
                  ) : r.unlocked ? (
                    <Badge variant="ally">{r.completedMissionCount}/{r.activeMissionCount}</Badge>
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-text-muted shrink-0" />
                  )}
                </div>
                <div className="font-display text-sm uppercase text-text-primary mt-0.5 font-myanmar">
                  {tText(r.spec.name, r.spec.nameMm, lang)}
                </div>
                <div className="font-mono text-2xs text-text-secondary mt-0.5 truncate">
                  {r.spec.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Center 5 Columns: Interactive Coordinate-Accurate World Map Canvas */}
      <Card variant="strong" size="md" className="lg:col-span-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-mono text-2xs text-accent inline-flex items-center gap-1">
              <Compass className="w-3.5 h-3.5" /> TACTICAL WORLD MAP // 1080M × 1080M
            </div>
            <h3 className="font-display text-xl uppercase text-text-primary">
              {map.selectedRegion.name}
            </h3>
          </div>
          <div className="flex items-center gap-1">
            {TIME_OPTIONS.map((t) => (
              <Button
                key={t.id}
                variant={ui.timeOfDay === t.id ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => worldUiController.setTimeOfDay(t.id)}
              >
                <Sun className="w-3 h-3" /> {t.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="relative rounded-sm overflow-hidden border border-surface-border bg-bg-elevated">
          <canvas
            ref={canvasRef}
            width={640}
            height={520}
            onClick={onCanvasClick}
            className="w-full h-auto block cursor-crosshair"
          />
        </div>

        {map.plannerMode === 'CUSTOM' && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
            <div className="flex items-center gap-1.5">
              <Button
                variant={ui.customMapTool === 'REPLACE_ENEMY' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => worldUiController.setCustomMapTool('REPLACE_ENEMY')}
              >
                <Crosshair className="w-3 h-3" /> MOVE TARGET
              </Button>
              <Button
                variant={ui.customMapTool === 'ADD_ENEMY_PIN' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => worldUiController.setCustomMapTool('ADD_ENEMY_PIN')}
              >
                + ADD POCKET ({map.customScenario.enemyPins.length}/5)
              </Button>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => worldUiController.undoCustomEnemyPin()}
              >
                <Undo2 className="w-3 h-3" /> UNDO
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => worldUiController.clearCustomEnemyPins()}
              >
                <Trash2 className="w-3 h-3" /> RESET
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-2xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5 text-ally">
            <span className="w-2.5 h-2.5 rounded-full bg-ally inline-block" />
            PLAYER ({Math.round(map.playerMarker.x)}, {Math.round(map.playerMarker.z)})
          </span>
          <span className="inline-flex items-center gap-1.5 text-accent">
            <Truck className="w-3.5 h-3.5" />
            VEHICLE STAGING ({Math.round(map.vehicleMarker.x)}, {Math.round(map.vehicleMarker.z)})
          </span>
          <span className="inline-flex items-center gap-1.5 text-hostile">
            <MapPin className="w-3.5 h-3.5" />
            DEST: {map.destinationMarker.distanceMeters}M • {map.destinationMarker.bearingDeg}°
          </span>
        </div>
      </Card>

      {/* Right 4 Columns: Region Mission Details, Vehicle Staging & Objectives */}
      <Card variant="strong" size="md" className="lg:col-span-4 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-surface-border pb-2">
          <div>
            <div className="font-mono text-2xs text-accent">{map.selectedMission.codeName}</div>
            <h3 className="font-display text-lg uppercase text-text-primary font-myanmar">
              {tText(map.selectedMission.title, map.selectedMission.titleMm, lang)}
            </h3>
          </div>
          <Badge
            variant={
              map.selectedMissionStatus === 'COMPLETED'
                ? 'success'
                : map.selectedMissionStatus === 'LOCKED'
                  ? 'neutral'
                  : 'accent'
            }
          >
            {map.selectedMissionStatus}
          </Badge>
        </div>

        <p className="text-xs text-text-secondary font-myanmar leading-relaxed">
          {lang === 'MM' ? map.selectedMission.descriptionMm : map.selectedMission.description}
        </p>

        {map.selectedMission.recommendedWeapon && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xs bg-accent/10 border border-accent/40 font-mono text-2xs">
            <span className="text-text-secondary">AUTO-EQUIPPED SNIPER:</span>
            <span className="text-accent font-bold uppercase">
              {map.selectedMission.recommendedWeapon.replace('_', ' ')}
            </span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xs bg-surface-muted border border-surface-border font-mono text-2xs">
          <div>
            <div className="text-text-muted">DISTANCE</div>
            <div className="text-accent font-bold">
              {selectedMissionPin.distanceFromPlayerMeters}m ({selectedMissionPin.bearingFromPlayerDeg}°)
            </div>
          </div>
          <div>
            <div className="text-text-muted">REWARD</div>
            <div className="text-text-primary font-bold">
              {map.selectedMission.rewards.baseXp} XP / {map.selectedMission.rewards.baseCredits} CR
            </div>
          </div>
          <div>
            <div className="text-text-muted">FACTION</div>
            <div className="text-ally font-bold">{selectedFaction}</div>
          </div>
        </div>

        {map.plannerMode === 'CUSTOM' ? (
          <div className="space-y-2.5 p-2.5 rounded-sm bg-surface-muted border border-accent/40">
            <div className="flex items-center justify-between font-mono text-2xs">
              <span className="text-accent font-bold inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> 30 vs 30 FORCE CONFIG
              </span>
              <Badge variant="ally">
                {map.customScenario.allyCount} vs {map.customScenario.enemyCount}
              </Badge>
            </div>

            {/* Battle Posture / Style */}
            <div className="space-y-1">
              <div className="font-mono text-2xs text-text-muted">BATTLE STYLE</div>
              <div className="grid grid-cols-5 gap-1">
                {BATTLE_STYLE_OPTIONS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => worldUiController.setCustomBattleStyle(st.id)}
                    className={`px-1 py-1 rounded-xs border font-mono text-[10px] font-myanmar cursor-pointer ${
                      map.customScenario.battleStyle === st.id
                        ? 'bg-accent/25 border-accent text-text-primary font-bold'
                        : 'bg-bg-elevated border-surface-border text-text-secondary hover:border-text-muted'
                    }`}
                  >
                    {tCompact(st.en, st.mm, lang)}
                  </button>
                ))}
              </div>
            </div>

            {/* Our Forces (1..30) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono text-2xs">
                <span className="text-ally font-bold">
                  OUR FORCES: {map.customScenario.allyCount} / 30
                </span>
                <span className="text-success font-bold">
                  CONVOY: {map.customScenario.convoyVehiclesRequired} × VEHICLE
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                value={map.customScenario.allyCount}
                onChange={(e) =>
                  worldUiController.setCustomForceCounts({
                    allyCount: Number(e.target.value),
                  })
                }
                className="w-full accent-ally cursor-pointer"
              />
              <div className="flex gap-1">
                {[8, 16, 24, 30].map((n) => (
                  <Button
                    key={n}
                    variant={map.customScenario.allyCount === n ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => worldUiController.setCustomForceCounts({ allyCount: n })}
                  >
                    {n}
                  </Button>
                ))}
              </div>
            </div>

            {/* Enemy Forces (1..30) & Armor */}
            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono text-2xs">
                <span className="text-hostile font-bold">
                  ENEMY FORCES: {map.customScenario.enemyCount} / 30
                </span>
                <span className="text-text-muted">
                  ARMOR: {map.customScenario.enemyArmorCount}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                value={map.customScenario.enemyCount}
                onChange={(e) =>
                  worldUiController.setCustomForceCounts({
                    enemyCount: Number(e.target.value),
                  })
                }
                className="w-full accent-hostile cursor-pointer"
              />
              <div className="flex items-center justify-between gap-1">
                <div className="flex gap-1">
                  {[10, 20, 30].map((n) => (
                    <Button
                      key={n}
                      variant={map.customScenario.enemyCount === n ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => worldUiController.setCustomForceCounts({ enemyCount: n })}
                    >
                      {n}
                    </Button>
                  ))}
                </div>
                <div className="flex gap-1">
                  {[0, 1, 2, 4].map((a) => (
                    <Button
                      key={a}
                      variant={map.customScenario.enemyArmorCount === a ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() =>
                        worldUiController.setCustomForceCounts({ enemyArmorCount: a })
                      }
                    >
                      +{a}VEH
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Region Missions Picker */
          <div className="space-y-1">
            <div className="font-mono text-2xs text-text-muted">REGION OPERATIONS</div>
            <div className="space-y-1">
              {map.missions
                .filter((m) => m.spec.regionId === map.selectedRegion.id)
                .map((m) => (
                  <button
                    key={m.spec.id}
                    type="button"
                    onClick={() => worldUiController.selectMission(m.spec.id)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xs border font-mono text-xs flex items-center justify-between cursor-pointer ${
                      m.spec.id === map.selectedMission.id
                        ? 'bg-accent/20 border-accent text-text-primary'
                        : 'bg-surface-muted border-surface-border text-text-secondary hover:border-text-muted'
                    }`}
                  >
                    <span className="truncate">{m.spec.codeName}</span>
                    <span className="text-2xs shrink-0 ml-2">
                      {m.distanceFromPlayerMeters}m
                    </span>
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Faction-Integrated Vehicle Selection */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-2xs text-text-muted">
            <span>TRANSPORT VEHICLE</span>
            <span className="text-ally font-bold">{selectedFaction} FLEET</span>
          </div>
          <div className="space-y-1">
            {getFactionVehicleRoster(selectedFaction).map((v) => {
              const isFactionPrimary = v.factionAffinity === selectedFaction;
              const isSelected = ui.selectedVehicleId === v.typeId;
              return (
                <button
                  key={v.typeId}
                  type="button"
                  onClick={() => worldUiController.selectVehicle(v.typeId)}
                  className={`w-full text-left px-2.5 py-2 rounded-xs border flex items-center justify-between cursor-pointer ${
                    isSelected
                      ? 'bg-ally-muted border-ally text-text-primary'
                      : 'bg-surface-muted border-surface-border text-text-secondary hover:border-text-muted'
                  }`}
                >
                  <div>
                    <div className="font-display text-sm flex items-center gap-1.5">
                      <span>{v.displayName}</span>
                      {isFactionPrimary && (
                        <Badge variant="success" size="sm">
                          PRIMARY
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono text-2xs text-text-muted font-myanmar">
                      {tCompact(v.badge, v.badgeMm, lang)} • {v.seats.length} SEATS
                    </div>
                  </div>
                  {isSelected && (
                    <CheckCircle2 className="w-4 h-4 text-ally shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
          {ui.selectedVehicleId === 'military_truck' && (
            <button
              type="button"
              onClick={() => worldUiController.setTruckCanopy(!ui.selectedTruckCanopy)}
              className="w-full px-2.5 py-1.5 rounded-xs border border-surface-border bg-surface-muted font-mono text-2xs text-text-secondary hover:border-accent flex items-center justify-between cursor-pointer"
            >
              <span>REAR TROOP CANOPY COVER</span>
              <span className={ui.selectedTruckCanopy ? 'text-success font-bold' : 'text-accent font-bold'}>
                {ui.selectedTruckCanopy ? 'CANVAS COVERED' : 'OPEN CARGO BED'}
              </span>
            </button>
          )}
        </div>

        {/* Objectives Summary */}
        <div className="space-y-1">
          <div className="font-mono text-2xs text-text-muted">MISSION OBJECTIVES</div>
          <ul className="space-y-1">
            {map.selectedMission.objectivesSummary.map((o) => (
              <li
                key={o.en}
                className="text-2xs font-mono text-text-secondary flex items-start gap-1.5 font-myanmar"
              >
                <Shield className="w-3 h-3 text-accent shrink-0 mt-0.5" />
                <span>{tCompact(o.en, o.mm, lang)}</span>
              </li>
            ))}
          </ul>
        </div>

        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={map.selectedMissionStatus === 'LOCKED'}
          onClick={() => onStageJourney?.()}
        >
          <Navigation className="w-4 h-4" />
          {map.selectedMissionStatus === 'LOCKED'
            ? tText('REGION LOCKED', 'နယ်မြေ ပိတ်ထားသည်', lang)
            : map.plannerMode === 'CUSTOM'
              ? `DEPLOY ${map.customScenario.allyCount}v${map.customScenario.enemyCount} (${map.customScenario.convoyVehiclesRequired} VEH CONVOY)`
              : `STAGE ${ui.selectedVehicleId.replace('_', ' ').toUpperCase()} ROUTE`}
        </Button>
      </Card>
    </div>
  );
};
