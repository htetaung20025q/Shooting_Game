import React, { useEffect, useRef } from 'react';
import {
  CheckCircle2,
  Compass,
  Lock,
  MapPin,
  Play,
  Shield,
  Sparkles,
  Star,
  Target,
  Users,
} from 'lucide-react';
import type {
  FactionId,
  LanguageMode,
  MissionDifficulty,
  MissionType,
} from '../../contracts/game.contracts';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { LANDMARKS, sampleRiverCenterX } from '../../engine/map/TerrainHeightfield';
import type { MissionDefinition } from '../../engine/mission/MissionDefinition';
import {
  missionUiController,
  useMissionUi,
} from '../../engine/mission/MissionUIController';
import { buildRiverAwarePath } from '../../engine/mission/MissionNavigationGuide';
import {
  formatDifficultyLabel,
  tCompact,
} from '../../i18n/localization';
import { useHudTelemetry } from '../../store/useGameStore';
import { Badge, Button } from '../primitives/Atoms';

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function shortMissionType(type: MissionType, lang: LanguageMode): string {
  const map: Record<MissionType, readonly [string, string]> = {
    OUTPOST_CAPTURE: ['OUTPOST CAPTURE', 'စခန်းသိမ်းပိုက်ရေး'],
    BASE_DEFENSE: ['BASE DEFENSE', 'စခန်းကာကွယ်ရေး'],
    AREA_SECURITY: ['AREA CLEARANCE', 'နယ်မြေရှင်းလင်းရေး'],
    RESCUE: ['HOSTAGE RESCUE', 'ကယ်ဆယ်ရေး'],
    ESCORT: ['VIP ESCORT', 'လိုက်ပါစောင့်ရှောက်ရေး'],
    SURVIVAL: ['LAST STAND', 'ခံစစ်တိုက်ပွဲ'],
    CONVOY_AMBUSH: ['CONVOY AMBUSH', 'ယာဉ်တန်း ချုံခိုတိုက်ပွဲ'],
    TOWN_CAPTURE: ['TOWN CAPTURE', 'မြို့သိမ်းတိုက်ပွဲ'],
    VIP_ASSASSINATION: ['VIP AMBUSH', 'VIP ယာဉ်တန်း ချုံခိုလုပ်ကြံမှု'],
    SNIPER_OVERWATCH: ['SNIPER OPS', 'စနိုက်ပါ တာဝေးစစ်ဆင်ရေး'],
  };
  const [en, mm] = map[type];
  return lang === 'MM' ? mm : en;
}

const MissionTopographicPreview: React.FC<{
  readonly mission: MissionDefinition;
  readonly lang: LanguageMode;
}> = ({ mission, lang }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const styles = getComputedStyle(document.documentElement);
    const bgCol = styles.getPropertyValue('--bg-elevated').trim() || 'rgb(12, 19, 27)';
    const forestCol =
      styles.getPropertyValue('--radar-forest').trim() || 'rgba(42,78,44,0.34)';
    const waterCol =
      styles.getPropertyValue('--radar-water').trim() || 'rgba(45,138,158,0.65)';
    const bridgeCol =
      styles.getPropertyValue('--radar-bridge').trim() || 'rgb(181, 141, 88)';
    const accentCol = styles.getPropertyValue('--accent').trim() || 'rgb(230, 157, 36)';
    const allyCol = styles.getPropertyValue('--ally').trim() || 'rgb(56, 189, 248)';
    const hostileCol = styles.getPropertyValue('--hostile').trim() || 'rgb(239, 68, 68)';
    const borderCol =
      styles.getPropertyValue('--surface-border').trim() || 'rgba(148,179,204,0.16)';

    ctx.fillStyle = bgCol;
    ctx.fillRect(0, 0, w, h);

    // Subtle 1:1 tactical grid
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    for (let gx = 24; gx < w; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 24; gy < h; gy += 32) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Aspect-ratio-preserving world -> canvas transform centered on mission action!
    const allPts: Array<[number, number]> = [
      [mission.playerSpawn.x, mission.playerSpawn.z],
      ...mission.captureZones.map((cz): [number, number] => [cz.x, cz.z]),
      ...mission.initialEnemies.slice(0, 12).map((e): [number, number] => [e.x, e.z]),
    ];
    if (mission.npc) allPts.push([mission.npc.startX, mission.npc.startZ]);
    if (mission.defenseTarget) allPts.push([mission.defenseTarget.x, mission.defenseTarget.z]);
    if (mission.convoyVehicles) {
      for (const v of mission.convoyVehicles) {
        for (const wp of v.waypoints) {
          allPts.push([wp[0], wp[1]]);
        }
      }
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of allPts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const spanX = Math.max(130, maxX - minX + 52);
    const spanZ = Math.max(92, maxZ - minZ + 44);
    const scale = Math.min((w - 28) / spanX, (h - 24) / spanZ);

    const toPx = (wx: number, wz: number): [number, number] => [
      w * 0.5 + (wx - centerX) * scale,
      h * 0.5 + (wz - centerZ) * scale,
    ];

    // Rainforest valley backdrop tint
    ctx.fillStyle = forestCol;
    ctx.fillRect(0, 0, w, h);

    // Winding jungle river
    ctx.strokeStyle = waterCol;
    ctx.lineWidth = Math.max(8, 15 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let z = -140; z <= 140; z += 6) {
      const rx = sampleRiverCenterX(z);
      const [px, py] = toPx(rx, z);
      if (z === -140) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Wooden bridges across the river
    ctx.strokeStyle = bridgeCol;
    ctx.lineWidth = Math.max(3.5, 4.5 * scale);
    for (const bz of [LANDMARKS.NORTH_BRIDGE_Z, LANDMARKS.SOUTH_BRIDGE_Z]) {
      const bx = sampleRiverCenterX(bz);
      const [x0, y0] = toPx(bx - 10, bz);
      const [x1, y1] = toPx(bx + 10, bz);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Dashed tactical insertion route arrow from spawn to primary objective
    const primaryTarget: [number, number] | null =
      mission.captureZones.length > 0
        ? [mission.captureZones[0].x, mission.captureZones[0].z]
        : mission.npc
          ? [mission.npc.startX, mission.npc.startZ]
          : mission.defenseTarget
            ? [mission.defenseTarget.x, mission.defenseTarget.z]
            : null;
    if (primaryTarget) {
      const route = buildRiverAwarePath(
        mission.playerSpawn.x,
        mission.playerSpawn.z,
        primaryTarget[0],
        primaryTarget[1]
      );
      if (route.length >= 2) {
        ctx.save();
        ctx.strokeStyle = accentCol;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        route.forEach((pt, idx) => {
          const [px, py] = toPx(pt[0], pt[1]);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      }
    }

    // Capture zones
    for (const cz of mission.captureZones) {
      const [zx, zy] = toPx(cz.x, cz.z);
      const rad = Math.max(9, cz.radius * scale);
      ctx.fillStyle = 'rgba(230, 157, 36, 0.14)';
      ctx.beginPath();
      ctx.arc(zx, zy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accentCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(zx, zy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (mission.npc) {
      const [nx, ny] = toPx(mission.npc.startX, mission.npc.startZ);
      ctx.fillStyle = accentCol;
      ctx.beginPath();
      ctx.arc(nx, ny, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (mission.defenseTarget) {
      const [dx, dy] = toPx(mission.defenseTarget.x, mission.defenseTarget.z);
      ctx.fillStyle = accentCol;
      ctx.fillRect(dx - 5, dy - 5, 10, 10);
    }

    // Hostile convoy vehicle staging markers
    if (mission.convoyVehicles) {
      for (const v of mission.convoyVehicles) {
        const start = v.waypoints[0];
        if (!start) continue;
        const [vx, vy] = toPx(start[0], start[1]);
        ctx.fillStyle = hostileCol;
        ctx.fillRect(vx - 5, vy - 3.5, 10, 7);
        ctx.strokeStyle = accentCol;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(vx - 5, vy - 3.5, 10, 7);
      }
    }

    // Hostile garrison dots
    ctx.fillStyle = hostileCol;
    for (const enm of mission.initialEnemies) {
      const [ex, ey] = toPx(enm.x, enm.z);
      ctx.beginPath();
      ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player insertion marker with halo
    const [sx, sy] = toPx(mission.playerSpawn.x, mission.playerSpawn.z);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.beginPath();
    ctx.arc(sx, sy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = allyCol;
    ctx.beginPath();
    ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }, [mission]);

  return (
    <div className="rounded-sm overflow-hidden border border-surface-border bg-bg-elevated/95">
      <div className="relative h-40">
        <canvas ref={canvasRef} width={440} height={176} className="w-full h-full block" />
        <div className="absolute top-2 left-2 px-2 py-0.5 rounded-xs bg-bg-primary/85 backdrop-blur-sm border border-surface-border font-mono text-[10px] text-accent inline-flex items-center gap-1 font-myanmar">
          <Compass className="w-3 h-3 shrink-0" />
          <span>{lang === 'MM' ? mission.locationLabelMm : mission.locationLabel}</span>
        </div>
      </div>
      <div className="px-3 py-1.5 bg-bg-primary/85 border-t border-surface-border flex items-center justify-between gap-2 font-mono text-[10px] text-text-secondary font-myanmar">
        <span className="inline-flex items-center gap-1.5 text-ally">
          <span className="w-2 h-2 rounded-full bg-ally" />
          {tCompact(`INSERTION (+${mission.squadSize})`, `တပ်စိတ် (+${mission.squadSize})`, lang)}
        </span>
        <span className="inline-flex items-center gap-1.5 text-hostile">
          <span className="w-2 h-2 rounded-full bg-hostile" />
          {tCompact('HOSTILES', 'ရန်သူ', lang)}
        </span>
        <span className="inline-flex items-center gap-1.5 text-accent">
          <span className="w-2 h-2 rounded-full border border-accent" />
          {tCompact('OBJECTIVE', 'ရည်မှန်းချက်', lang)}
        </span>
      </div>
    </div>
  );
};

export const MissionBriefingPanel: React.FC<{
  readonly selectedFaction: FactionId;
  readonly onSelectFaction: (f: FactionId) => void;
  readonly engineReady: boolean;
}> = ({ selectedFaction, onSelectFaction, engineReady }) => {
  const mUi = useMissionUi();
  const hud = useHudTelemetry();
  const lang = hud.language;

  const unlockedSet = new Set(mUi.progress.unlocked_missions);
  const completedMap = new Map(
    mUi.progress.completed_missions.map((c) => [c.mission_id, c])
  );

  const selectedMission =
    mUi.missions.find((m) => m.id === mUi.selectedMissionId) ?? mUi.missions[0];
  const isSelectedUnlocked = unlockedSet.has(selectedMission.id);
  const selectedRecord = completedMap.get(selectedMission.id) ?? null;
  const totalMissionHostiles =
    selectedMission.initialEnemies.length +
    selectedMission.waves.reduce((acc, w) => acc + w.spawns.length, 0);

  const diffMult =
    mUi.selectedDifficulty === 'RECRUIT'
      ? 1.0
      : mUi.selectedDifficulty === 'ELITE'
        ? 1.55
        : 1.25;
  const estXp = Math.round(selectedMission.rewards.baseXp * diffMult);
  const estCredits = Math.round(selectedMission.rewards.baseCredits * diffMult);
  const estBonusCredits = Math.round(
    selectedMission.rewards.optionalBonusCredits * diffMult
  );

  const primaryObjectives = selectedMission.objectives.filter((o) => !o.optional);
  const optionalObjectives = selectedMission.objectives.filter((o) => o.optional);

  return (
    <div className="lg:col-span-12 max-w-[1340px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* ================================================================= */}
      {/* LEFT 4 COLUMNS: Clean Operations Roster + Deployment Config       */}
      {/* ================================================================= */}
      <section className="lg:col-span-4 bg-bg-primary/90 backdrop-blur-lg border border-surface-border rounded-sm p-4 flex flex-col justify-between gap-4 shadow-panel">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-surface-border">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-widest text-accent font-myanmar">
                {lang === 'MM' ? 'တစ်ဦးချင်း စစ်ဆင်ရေး' : 'TACTICAL CAMPAIGN'}
              </div>
              <h2 className="font-display text-lg uppercase tracking-wider text-text-primary leading-tight font-myanmar">
                {lang === 'MM' ? 'ပဲခူးရိုးမ စစ်ဆင်ရေးများ' : 'BAGO YOMA OPERATIONS'}
              </h2>
            </div>
            <Badge variant="ally">
              {mUi.progress.completed_missions.length} / {mUi.missions.length}
            </Badge>
          </div>

          <div className="space-y-2 max-h-[38dvh] lg:max-h-[48vh] overflow-y-auto pr-1">
            {mUi.missions.map((m, idx) => {
              const unlocked = unlockedSet.has(m.id);
              const rec = completedMap.get(m.id);
              const active = m.id === selectedMission.id;
              const prereqDef = m.prerequisiteMissionId
                ? mUi.missions.find((x) => x.id === m.prerequisiteMissionId)
                : null;

              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => missionUiController.selectMission(m.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-sm border transition-all cursor-pointer ${
                    active
                      ? 'bg-accent/20 border-accent shadow-glow'
                      : unlocked
                        ? 'bg-bg-elevated/85 border-surface-border hover:border-text-muted'
                        : 'bg-bg-elevated/60 border-surface-border opacity-70 hover:opacity-90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-xs shrink-0 ${
                          active
                            ? 'bg-accent text-bg-primary'
                            : unlocked
                              ? 'bg-bg-primary/70 text-accent'
                              : 'bg-bg-primary/50 text-text-muted'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="font-mono text-[10px] text-text-secondary uppercase tracking-wide truncate font-myanmar">
                        {shortMissionType(m.type, lang)}
                      </span>
                    </div>

                    {rec ? (
                      <span className="font-mono text-[10px] text-success font-bold shrink-0">
                        {rec.rating} • {formatSec(rec.best_duration_sec)}
                      </span>
                    ) : unlocked ? (
                      <span className="font-mono text-[10px] text-ally font-semibold shrink-0">
                        {lang === 'MM' ? 'အသင့်' : 'READY'}
                      </span>
                    ) : (
                      <Lock className="w-3 h-3 text-text-muted shrink-0" />
                    )}
                  </div>

                  <div className="mt-1.5">
                    <div className="font-display text-sm uppercase tracking-wide text-text-primary leading-snug font-myanmar">
                      {lang === 'MM' ? m.titleMm : m.title}
                    </div>
                    {lang === 'EN_MM' && (
                      <div className="font-myanmar text-xs text-text-secondary/90 mt-0.5 truncate">
                        {m.titleMm}
                      </div>
                    )}
                  </div>

                  {!unlocked && prereqDef && (
                    <div className="font-mono text-[10px] text-warning/90 mt-1 truncate font-myanmar">
                      {lang === 'MM'
                        ? `${prereqDef.codeName} အရင်ပြီးမြောက်ရန်`
                        : `Requires ${prereqDef.codeName}`}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Deployment Config: Faction & Difficulty */}
        <div className="pt-3 border-t border-surface-border grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-text-muted font-myanmar">
              {tCompact('FACTION', 'တပ်ဖွဲ့', lang)}
            </div>
            <div className="grid grid-cols-2 gap-1 bg-bg-elevated/90 p-0.5 rounded-xs border border-surface-border">
              <button
                type="button"
                onClick={() => onSelectFaction('TATMADAW')}
                className={`py-1.5 px-2 rounded-xs font-mono text-[11px] font-semibold transition-colors cursor-pointer font-myanmar ${
                  selectedFaction === 'TATMADAW'
                    ? 'bg-accent text-bg-primary'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {lang === 'MM' ? 'တပ်မတော်' : 'MYANMAR'}
              </button>
              <button
                type="button"
                onClick={() => onSelectFaction('EAO')}
                className={`py-1.5 px-2 rounded-xs font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                  selectedFaction === 'EAO'
                    ? 'bg-accent text-bg-primary'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                EAO
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-text-muted font-myanmar">
              {tCompact('DIFFICULTY', 'အဆင့်', lang)}
            </div>
            <div className="grid grid-cols-3 gap-1 bg-bg-elevated/90 p-0.5 rounded-xs border border-surface-border">
              {(['RECRUIT', 'VETERAN', 'ELITE'] as const).map((diff: MissionDifficulty) => (
                <button
                  key={diff}
                  type="button"
                  onClick={() => missionUiController.selectDifficulty(diff)}
                  className={`py-1.5 px-1 rounded-xs font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                    mUi.selectedDifficulty === diff
                      ? 'bg-accent text-bg-primary'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {diff.slice(0, 3)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* RIGHT 8 COLUMNS: Mission Briefing Dossier                         */}
      {/* ================================================================= */}
      <section className="lg:col-span-8 bg-bg-primary/90 backdrop-blur-lg border border-surface-border rounded-sm p-5 flex flex-col justify-between gap-4 shadow-panel">
        <div className="space-y-4">
          {/* Clean Header Row (Zero Overlapping Badges) */}
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-surface-border">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-accent tracking-wider">
                  {selectedMission.codeName}
                </span>
                <Badge variant="accent">{shortMissionType(selectedMission.type, lang)}</Badge>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-text-muted font-myanmar">
                  <MapPin className="w-3 h-3 text-ally" />
                  {lang === 'MM'
                    ? selectedMission.locationLabelMm
                    : selectedMission.locationLabel}
                </span>
              </div>

              <h2 className="font-display text-2xl uppercase tracking-wider text-text-primary leading-tight font-myanmar">
                {lang === 'MM' ? selectedMission.titleMm : selectedMission.title}
              </h2>
              {lang === 'EN_MM' && (
                <div className="font-myanmar text-sm text-accent/95 leading-snug">
                  {selectedMission.titleMm}
                </div>
              )}
            </div>

            <div className="text-right shrink-0 bg-bg-elevated/90 border border-surface-border rounded-xs px-3 py-1.5 font-mono">
              <div className="text-[10px] text-text-muted uppercase">
                {lang === 'MM' ? 'ခက်ခဲမှုအဆင့်' : 'DIFFICULTY'}
              </div>
              <div className="text-xs font-bold text-accent font-myanmar">
                {formatDifficultyLabel(mUi.selectedDifficulty, lang === 'MM' ? 'MM' : 'EN')}
              </div>
              {selectedRecord && (
                <div className="text-[10px] text-success mt-0.5">
                  BEST {selectedRecord.rating} ({selectedRecord.completions_count}×)
                </div>
              )}
            </div>
          </div>

          {/* Concise Briefing Description */}
          <div className="space-y-1.5">
            {lang !== 'MM' && (
              <p className="text-sm text-text-primary/95 leading-relaxed">
                {selectedMission.description}
              </p>
            )}
            {(lang === 'MM' || lang === 'EN_MM') && (
              <p
                className={`font-myanmar leading-relaxed ${
                  lang === 'MM' ? 'text-sm text-text-primary' : 'text-xs text-text-secondary'
                }`}
              >
                {selectedMission.descriptionMm}
              </p>
            )}
          </div>

          {/* Two-Column Tactical Body: Map & Metrics | Objectives */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            {/* Left 6 cols: 1:1 Aspect Map + 3 Stat Tiles */}
            <div className="md:col-span-6 space-y-2.5">
              <MissionTopographicPreview mission={selectedMission} lang={lang} />

              <div className="grid grid-cols-3 gap-2 font-mono">
                <div className="p-2 rounded-xs bg-bg-elevated/90 border border-surface-border">
                  <div className="text-[10px] text-text-muted font-myanmar">
                    {lang === 'MM' ? 'မဟာမိတ်' : 'ALLIES'}
                  </div>
                  <div className="text-xs text-ally font-bold inline-flex items-center gap-1 mt-0.5">
                    <Users className="w-3.5 h-3.5" /> {selectedMission.squadSize} AI
                  </div>
                </div>
                <div className="p-2 rounded-xs bg-bg-elevated/90 border border-surface-border">
                  <div className="text-[10px] text-text-muted font-myanmar">
                    {lang === 'MM' ? 'ရန်သူ' : 'HOSTILES'}
                  </div>
                  <div className="text-xs text-hostile font-bold inline-flex items-center gap-1 mt-0.5">
                    <Shield className="w-3.5 h-3.5" /> {totalMissionHostiles}
                  </div>
                </div>
                <div className="p-2 rounded-xs bg-bg-elevated/90 border border-surface-border">
                  <div className="text-[10px] text-text-muted font-myanmar">
                    {lang === 'MM' ? 'ဆုလာဘ်' : 'REWARD'}
                  </div>
                  <div className="text-xs text-accent font-bold inline-flex items-center gap-1 mt-0.5">
                    <Sparkles className="w-3 h-3" /> {estCredits} CR
                  </div>
                </div>
              </div>
            </div>

            {/* Right 6 cols: Clean Numbered Objectives */}
            <div className="md:col-span-6 space-y-2">
              <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-text-secondary">
                <span className="inline-flex items-center gap-1.5 font-myanmar">
                  <Target className="w-3.5 h-3.5 text-accent" />
                  {lang === 'MM' ? 'စစ်ဆင်ရေး ရည်မှန်းချက်များ' : 'MISSION OBJECTIVES'}
                </span>
                <span className="text-[10px] text-text-muted">+{estXp} XP</span>
              </div>

              <div className="space-y-1.5">
                {primaryObjectives.map((obj, idx) => (
                  <div
                    key={obj.id}
                    className="px-2.5 py-2 rounded-xs bg-bg-elevated/90 border border-surface-border flex items-start gap-2.5"
                  >
                    <span className="font-mono text-[10px] font-bold text-ally bg-bg-primary/90 border border-ally/35 px-1.5 py-0.5 rounded-xs shrink-0 mt-0.5">
                      0{idx + 1}
                    </span>
                    <div className="min-w-0 leading-snug">
                      <div className="text-xs text-text-primary font-myanmar">
                        {lang === 'MM' ? obj.titleMm : obj.title}
                      </div>
                      {lang === 'EN_MM' && (
                        <div className="text-[11px] text-text-secondary font-myanmar mt-0.5">
                          {obj.titleMm}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {optionalObjectives.map((opt) => (
                  <div
                    key={opt.id}
                    className="px-2.5 py-2 rounded-xs bg-accent/15 border border-accent/45 flex items-start gap-2.5"
                  >
                    <Star className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                    <div className="min-w-0 leading-snug">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-accent">
                          BONUS +{estBonusCredits} CR
                        </span>
                      </div>
                      <div className="text-xs text-text-primary font-myanmar mt-0.5">
                        {lang === 'MM' ? opt.titleMm : opt.title}
                      </div>
                      {lang === 'EN_MM' && (
                        <div className="text-[11px] text-text-secondary font-myanmar mt-0.5">
                          {opt.titleMm}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Clean Action Footer */}
        <div className="pt-3 border-t border-surface-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-text-secondary">
            <span className="px-1.5 py-0.5 rounded-xs bg-bg-elevated/90 border border-surface-border">
              <strong className="text-accent">[G/H/J]</strong> Squad
            </span>
            <span className="px-1.5 py-0.5 rounded-xs bg-bg-elevated/90 border border-surface-border">
              <strong className="text-accent">[O]</strong> Mission Clip
            </span>
            <span className="px-1.5 py-0.5 rounded-xs bg-bg-elevated/90 border border-surface-border">
              <strong className="text-accent">[U]</strong> Allied Clip
            </span>
            <span className="px-1.5 py-0.5 rounded-xs bg-bg-elevated/90 border border-surface-border">
              <strong className="text-accent">[M]</strong> Map
            </span>
          </div>

          <Button
            variant="primary"
            size="lg"
            disabled={!isSelectedUnlocked}
            loading={!engineReady}
            onClick={() =>
              gameEngineSingleton.startCampaignMission(
                selectedMission.id,
                mUi.selectedDifficulty
              )
            }
          >
            {isSelectedUnlocked ? (
              <Play className="w-4 h-4" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span className="font-myanmar">
              {!isSelectedUnlocked
                ? lang === 'MM'
                  ? 'ရှေ့စစ်ဆင်ရေး အရင်ကစားပါ'
                  : 'LOCKED — CLEAR PREVIOUS OP'
                : engineReady
                  ? lang === 'MM'
                    ? `စစ်ဆင်ရေး စတင်မည် (${selectedFaction === 'TATMADAW' ? 'တပ်မတော်' : 'EAO'})`
                    : `START OPERATION (${selectedFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO'})`
                  : 'LOADING ENGINE...'}
            </span>
          </Button>
        </div>
      </section>
    </div>
  );
};
