import React, { useEffect, useRef } from 'react';
import {
  CheckCircle2,
  Lock,
  MapPin,
  Play,
  Shield,
  Star,
  Target,
  Users,
} from 'lucide-react';
import type {
  FactionId,
  LanguageMode,
  MissionDifficulty,
} from '../../contracts/game.contracts';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { sampleRiverCenterX } from '../../engine/map/TerrainHeightfield';
import type { MissionDefinition } from '../../engine/mission/MissionDefinition';
import {
  missionUiController,
  useMissionUi,
} from '../../engine/mission/MissionUIController';
import {
  formatDifficultyLabel,
  formatMissionTypeLabel,
  tCompact,
  tText,
} from '../../i18n/localization';
import { useHudTelemetry } from '../../store/useGameStore';
import { Badge, Button, Card } from '../primitives/Atoms';

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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
    const bgCol = styles.getPropertyValue('--bg-elevated').trim() || 'rgb(13,19,26)';
    const forestCol =
      styles.getPropertyValue('--radar-forest').trim() || 'rgba(42,78,44,0.35)';
    const waterCol =
      styles.getPropertyValue('--radar-water').trim() || 'rgba(45,138,158,0.55)';
    const accentCol = styles.getPropertyValue('--accent').trim() || 'rgb(230,157,36)';
    const allyCol = styles.getPropertyValue('--ally').trim() || 'rgb(56,189,248)';
    const hostileCol = styles.getPropertyValue('--hostile').trim() || 'rgb(239,68,68)';
    const borderCol =
      styles.getPropertyValue('--surface-border').trim() || 'rgba(148,179,204,0.2)';

    ctx.fillStyle = bgCol;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1;
    for (let gx = 0; gx <= w; gx += 32) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy <= h; gy += 32) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    ctx.fillStyle = forestCol;
    ctx.fillRect(8, 8, w - 16, h - 16);

    const toPx = (wx: number, wz: number): [number, number] => [
      ((wx + 115) / 230) * w,
      ((wz + 115) / 230) * h,
    ];

    ctx.strokeStyle = waterCol;
    ctx.lineWidth = 10;
    ctx.beginPath();
    for (let z = -115; z <= 115; z += 8) {
      const rx = sampleRiverCenterX(z);
      const [px, py] = toPx(rx, z);
      if (z === -115) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.strokeStyle = accentCol;
    ctx.lineWidth = 2;
    for (const cz of mission.captureZones) {
      const [zx, zy] = toPx(cz.x, cz.z);
      ctx.beginPath();
      ctx.arc(zx, zy, Math.max(8, (cz.radius / 230) * w), 0, Math.PI * 2);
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

    ctx.fillStyle = hostileCol;
    for (const enm of mission.initialEnemies) {
      const [ex, ey] = toPx(enm.x, enm.z);
      ctx.beginPath();
      ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const [sx, sy] = toPx(mission.playerSpawn.x, mission.playerSpawn.z);
    ctx.fillStyle = allyCol;
    ctx.beginPath();
    ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }, [mission]);

  return (
    <div className="relative w-full h-44 rounded-xs overflow-hidden border border-surface-border bg-bg-elevated">
      <canvas ref={canvasRef} width={384} height={176} className="w-full h-full block" />
      <div className="absolute top-2 left-2.5 px-2 py-0.5 rounded-xs bg-bg-primary/80 font-mono text-2xs text-accent font-myanmar">
        {tText(mission.locationLabel, mission.locationLabelMm, lang)}
      </div>
      <div className="absolute bottom-2 inset-x-2.5 flex items-center justify-between font-mono text-2xs text-text-secondary bg-bg-primary/75 px-2 py-0.5 rounded-xs font-myanmar">
        <span className="text-ally">
          ● {tCompact(`+${mission.squadSize} SQUAD`, `တပ်စိတ် ${mission.squadSize}`, lang)}
        </span>
        <span className="text-hostile">
          ● {tCompact('GARRISON', 'ရန်သူ့စခန်း', lang)}
        </span>
        <span className="text-accent">
          ◎ {tCompact('OBJECTIVE', 'ရည်မှန်းချက်', lang)}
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

  return (
    <div className="lg:col-span-12 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left 5 Columns: Campaign Progression Roster */}
      <Card variant="strong" size="lg" className="lg:col-span-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-mono text-2xs text-accent font-myanmar">
              {tText('SINGLE-PLAYER TACTICAL CAMPAIGN', 'တစ်ဦးချင်း စစ်ဆင်ရေး ကဏ္ဍ', lang)}
            </div>
            <h2 className="font-display text-xl uppercase tracking-wider text-text-primary font-myanmar">
              {tText('BAGO YOMA OPERATIONS', 'ပဲခူးရိုးမ စစ်ဆင်ရေးများ', lang)}
            </h2>
          </div>
          <Badge variant="ally">
            {mUi.progress.completed_missions.length} / {mUi.missions.length}{' '}
            {lang === 'MM' ? 'ပြီးမြောက်' : 'CLEARED'}
          </Badge>
        </div>

        <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1">
          {mUi.missions.map((m) => {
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
                className={`w-full text-left p-3 rounded-sm border transition-all ${
                  active
                    ? 'bg-accent-muted border-accent shadow-glow'
                    : unlocked
                      ? 'bg-surface-muted border-surface-border hover:border-text-muted'
                      : 'bg-bg-elevated/65 border-surface-border opacity-70'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-2xs text-accent">{m.codeName}</span>
                  <div className="flex items-center gap-1.5 font-myanmar">
                    <Badge variant={unlocked ? 'neutral' : 'hostile'}>
                      {formatMissionTypeLabel(m.type, lang)}
                    </Badge>
                    {rec ? (
                      <Badge variant="success">
                        RANK {rec.rating} • {formatSec(rec.best_duration_sec)}
                      </Badge>
                    ) : unlocked ? (
                      <Badge variant="ally">{lang === 'MM' ? 'အသင့်' : 'READY'}</Badge>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono text-2xs text-text-muted">
                        <Lock className="w-3 h-3" /> {lang === 'MM' ? 'ပိတ်ထားသည်' : 'LOCKED'}
                      </span>
                    )}
                  </div>
                </div>

                {(lang === 'EN_MM' || lang === 'MM') && (
                  <div className="font-myanmar text-sm sm:text-base font-semibold text-text-primary mt-1">
                    {m.titleMm}
                  </div>
                )}

                {(lang === 'EN_MM' || lang === 'EN') && (
                  <div
                    className={`font-display uppercase tracking-wide ${
                      lang === 'EN_MM'
                        ? 'text-xs text-text-secondary mt-0.5'
                        : 'text-base text-text-primary mt-0.5'
                    }`}
                  >
                    {m.title}
                  </div>
                )}

                {!unlocked && prereqDef && (
                  <div className="font-mono text-2xs text-warning mt-1 font-myanmar">
                    {tText(
                      `Requires completion of ${prereqDef.codeName}`,
                      `${prereqDef.codeName} အောင်မြင်ပြီးမှ ကစားနိုင်မည်`,
                      lang
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-surface-border grid grid-cols-2 gap-3">
          <div>
            <div className="font-mono text-2xs text-text-muted mb-1 font-myanmar">
              {tCompact('FACTION', 'တပ်ဖွဲ့ ရွေးချယ်ရန်', lang)}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                variant={selectedFaction === 'TATMADAW' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => onSelectFaction('TATMADAW')}
              >
                <span className="font-myanmar">
                  {lang === 'MM' ? 'တပ်မတော်' : 'MYANMAR'}
                </span>
              </Button>
              <Button
                variant={selectedFaction === 'EAO' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => onSelectFaction('EAO')}
              >
                EAO
              </Button>
            </div>
          </div>

          <div>
            <div className="font-mono text-2xs text-text-muted mb-1 font-myanmar">
              {tCompact('DIFFICULTY', 'ခက်ခဲမှုအဆင့်', lang)}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['RECRUIT', 'VETERAN', 'ELITE'] as const).map(
                (diff: MissionDifficulty) => (
                  <Button
                    key={diff}
                    variant={mUi.selectedDifficulty === diff ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => missionUiController.selectDifficulty(diff)}
                  >
                    {diff.slice(0, 3)}
                  </Button>
                )
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Right 7 Columns: Military Mission Briefing Dossier */}
      <Card variant="strong" size="lg" className="lg:col-span-7 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-surface-border pb-3">
          <div>
            <div className="font-mono text-xs text-accent flex flex-wrap items-center gap-2 font-myanmar">
              <span>
                {tText('MISSION BRIEFING', 'စစ်ဆင်ရေး ရှင်းလင်းချက်', lang)} //{' '}
                {selectedMission.codeName}
              </span>
              <Badge variant="accent">
                {formatMissionTypeLabel(selectedMission.type, lang)}
              </Badge>
            </div>
            <h2 className="font-display text-xl sm:text-2xl uppercase tracking-wider text-text-primary mt-1 font-myanmar">
              {tText(selectedMission.title, selectedMission.titleMm, lang)}
            </h2>
            <div className="font-mono text-2xs text-text-muted inline-flex items-center gap-1.5 mt-0.5 font-myanmar">
              <MapPin className="w-3 h-3 text-ally" />{' '}
              {tText(selectedMission.locationLabel, selectedMission.locationLabelMm, lang)}
            </div>
          </div>

          <div className="text-right font-mono text-2xs font-myanmar">
            <div className="text-text-muted">{tCompact('DIFFICULTY', 'အဆင့်', lang)}</div>
            <div className="text-sm font-bold text-accent">
              {formatDifficultyLabel(mUi.selectedDifficulty, lang)}
            </div>
            {selectedRecord && (
              <div className="text-success mt-0.5">
                BEST: {selectedRecord.rating} ({selectedRecord.completions_count}x)
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1">
          {(lang === 'EN_MM' || lang === 'MM') && (
            <p className="font-myanmar text-sm text-text-primary leading-relaxed">
              {selectedMission.descriptionMm}
            </p>
          )}
          {(lang === 'EN_MM' || lang === 'EN') && (
            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
              {selectedMission.description}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
          <div className="md:col-span-6 space-y-2.5">
            <MissionTopographicPreview mission={selectedMission} lang={lang} />
            <div className="p-2.5 rounded-xs bg-surface-muted border border-surface-border grid grid-cols-3 gap-2 font-mono text-2xs font-myanmar">
              <div>
                <div className="text-text-muted">{tCompact('ALLIES', 'မဟာမိတ်', lang)}</div>
                <div className="text-ally font-semibold inline-flex items-center gap-1">
                  <Users className="w-3 h-3" /> {selectedMission.squadSize} AI
                </div>
              </div>
              <div>
                <div className="text-text-muted">{tCompact('HOSTILES', 'ရန်သူ', lang)}</div>
                <div className="text-hostile font-semibold inline-flex items-center gap-1">
                  <Shield className="w-3 h-3" /> {totalMissionHostiles} • NO REVIVE
                </div>
              </div>
              <div>
                <div className="text-text-muted">{tCompact('REWARD', 'ဆုလာဘ်', lang)}</div>
                <div className="text-accent font-semibold">
                  +{estXp} XP / {estCredits} CR
                </div>
              </div>
            </div>
          </div>

          <div className="md:col-span-6 space-y-2.5">
            <div className="font-mono text-xs text-text-primary flex items-center gap-1.5 font-myanmar">
              <Target className="w-3.5 h-3.5 text-accent" />{' '}
              {tText('MISSION OBJECTIVES', 'စစ်ဆင်ရေး ရည်မှန်းချက်များ', lang)}
            </div>
            <div className="space-y-1.5">
              {selectedMission.objectives
                .filter((o) => !o.optional)
                .map((obj, idx) => (
                  <div
                    key={obj.id}
                    className="p-2 rounded-xs bg-surface-muted border border-surface-border flex items-start gap-2 text-xs font-myanmar"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-ally shrink-0 mt-0.5" />
                    <div>
                      <span className="font-mono text-2xs text-text-muted mr-1.5">
                        OBJ 0{idx + 1}
                      </span>
                      <span className="text-text-primary">
                        {tText(obj.title, obj.titleMm, lang)}
                      </span>
                    </div>
                  </div>
                ))}

              {selectedMission.objectives
                .filter((o) => o.optional)
                .map((opt) => (
                  <div
                    key={opt.id}
                    className="p-2 rounded-xs bg-accent-muted/45 border border-accent/40 flex items-start gap-2 text-xs font-myanmar"
                  >
                    <Star className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                    <div>
                      <span className="font-mono text-2xs text-accent mr-1.5">
                        OPTIONAL (+{estBonusCredits} CR)
                      </span>
                      <span className="text-text-primary">
                        {tText(opt.title, opt.titleMm, lang)}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-surface-border flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="font-mono text-2xs text-text-muted font-myanmar">
            {tText(
              'ORDERS: [G] FOLLOW • [H] HOLD • [J] REGROUP • [E] INTERACT',
              'အမိန့်ပေးရန် - [G] လိုက်ပါ • [H] နေရာယူ • [J] ပြန်စုဖွဲ့ • [E] ကယ်ဆယ်ရန်',
              lang
            )}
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
            <Play className="w-4 h-4" />
            <span className="font-myanmar">
              {!isSelectedUnlocked
                ? tText('COMPLETE PREVIOUS MISSION', 'ရှေ့စစ်ဆင်ရေးကို အရင်အောင်မြင်အောင် ကစားပါ', lang)
                : engineReady
                  ? tText(
                      `START MISSION (${selectedFaction === 'TATMADAW' ? 'MYANMAR ARMY' : 'EAO'})`,
                      `စစ်ဆင်ရေး စတင်မည် (${selectedFaction === 'TATMADAW' ? 'မြန်မာ့တပ်မတော်' : 'EAO'})`,
                      lang
                    )
                  : 'LOADING 3D ENGINE...'}
            </span>
          </Button>
        </div>
      </Card>
    </div>
  );
};
