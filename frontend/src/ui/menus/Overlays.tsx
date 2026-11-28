import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  Play,
  RotateCcw,
  Skull,
  Star,
  XCircle,
} from 'lucide-react';
import { gameEngineSingleton } from '../../engine/GameEngine';
import {
  missionUiController,
  useMissionUi,
} from '../../engine/mission/MissionUIController';
import { useHudTelemetry } from '../../store/useGameStore';
import { Badge, Button, Card, DataTable } from '../primitives/Atoms';
import { SettingsModal } from './MainMenuHub';
import type { ScoreboardRow } from '../../contracts/game.contracts';

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const GameOverlays: React.FC = () => {
  const hud = useHudTelemetry();
  const missionUi = useMissionUi();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const visible =
    hud.screen === 'PAUSED' ||
    hud.screen === 'GAME_OVER' ||
    hud.screen === 'MISSION_COMPLETE' ||
    hud.screen === 'MISSION_FAILED';

  if (!visible) return null;

  const debrief = missionUi.debrief;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-bg-primary/80 p-6 overflow-y-auto">
      {hud.screen === 'PAUSED' && (
        <Card variant="strong" size="lg" className="w-full max-w-md space-y-3 text-center">
          <h2 className="font-display text-2xl uppercase tracking-wider text-text-primary">
            OPERATION PAUSED
          </h2>
          <p className="font-mono text-xs text-text-muted">
            {hud.mapName} // {hud.mode.replace('_', ' ')}
          </p>
          <div className="pt-2 space-y-2 flex flex-col">
            <Button
              variant="primary"
              size="lg"
              onClick={() => gameEngineSingleton.resumeMatch()}
            >
              RESUME COMBAT
            </Button>
            {hud.mode === 'CAMPAIGN_MISSION' && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => gameEngineSingleton.restartCampaignMission()}
              >
                <RotateCcw className="w-4 h-4" /> RESTART MISSION
              </Button>
            )}
            <Button variant="secondary" size="md" onClick={() => setSettingsOpen(true)}>
              GRAPHICS & AUDIO SETTINGS
            </Button>
            <Button
              variant="danger"
              size="md"
              onClick={() => gameEngineSingleton.returnToMainMenu()}
            >
              RETURN TO MISSION HUB
            </Button>
          </div>
        </Card>
      )}

      {/* TACTICAL MISSION COMPLETE SCREEN */}
      {hud.screen === 'MISSION_COMPLETE' && debrief && (
        <Card variant="strong" size="lg" className="w-full max-w-2xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border pb-3">
            <div>
              <div className="font-mono text-xs text-success inline-flex items-center gap-1.5">
                <Award className="w-4 h-4" /> TACTICAL OPERATION ACCOMPLISHED
              </div>
              <h2 className="font-display text-3xl uppercase tracking-wider text-text-primary mt-0.5">
                {debrief.codeName} // {debrief.title}
              </h2>
            </div>
            <div className="px-4 py-2 rounded-sm bg-accent-muted border border-accent text-center">
              <div className="font-mono text-2xs text-accent">PERFORMANCE RATING</div>
              <div className="font-display text-3xl font-bold text-accent">
                {debrief.rating}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-mono text-2xs text-text-muted uppercase">
              COMPLETED OBJECTIVES & BONUS CRITERIA
            </div>
            {debrief.completedObjectives.map((obj) => (
              <div
                key={obj.id}
                className="p-2.5 rounded-xs bg-surface-muted border border-surface-border flex items-center justify-between text-xs"
              >
                <span className="inline-flex items-center gap-2">
                  {obj.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-text-muted shrink-0" />
                  )}
                  <span className="text-text-primary">{obj.title}</span>
                  {obj.optional && <Badge variant="accent">OPTIONAL</Badge>}
                </span>
                <span
                  className={`font-mono text-2xs ${
                    obj.completed ? 'text-success font-semibold' : 'text-text-muted'
                  }`}
                >
                  {obj.completed ? 'COMPLETED' : 'MISSED'}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-sm bg-surface-muted border border-surface-border font-mono text-xs">
            <div>
              <div className="text-2xs text-text-muted">DURATION</div>
              <div className="text-base text-text-primary font-bold">
                {formatDuration(debrief.durationSec)}
              </div>
            </div>
            <div>
              <div className="text-2xs text-text-muted">HOSTILES DOWN</div>
              <div className="text-base text-text-primary font-bold">
                {debrief.kills} ({debrief.headshots} HS)
              </div>
            </div>
            <div>
              <div className="text-2xs text-text-muted">SQUAD SURVIVAL</div>
              <div className="text-base text-ally font-bold">
                {debrief.squadAlive} / {debrief.squadTotal} ALIVE
              </div>
            </div>
            <div>
              <div className="text-2xs text-text-muted">REWARDS EARNED</div>
              <div className="text-base text-accent font-bold">
                +{debrief.xpAwarded} XP • +{debrief.creditsAwarded} CR
              </div>
            </div>
          </div>

          {debrief.newlyUnlockedMission && (
            <div className="p-3 rounded-sm bg-ally-muted border border-ally flex items-center justify-between">
              <div className="inline-flex items-center gap-2 font-mono text-xs text-ally">
                <Star className="w-4 h-4" />
                <span>
                  NEW CAMPAIGN OPERATION UNLOCKED:{' '}
                  <strong>
                    {
                      missionUi.missions.find(
                        (m) => m.id === debrief.newlyUnlockedMission
                      )?.codeName
                    }
                  </strong>
                </span>
              </div>
              <Badge variant="ally">UNLOCKED</Badge>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 pt-2">
            <Button
              variant="secondary"
              size="md"
              onClick={() => gameEngineSingleton.returnToMainMenu()}
            >
              RETURN TO MISSION BRIEFING
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => gameEngineSingleton.restartCampaignMission()}
            >
              <RotateCcw className="w-4 h-4" /> REPLAY MISSION
            </Button>
            {debrief.newlyUnlockedMission && (
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  const nextId = debrief.newlyUnlockedMission!;
                  missionUiController.selectMission(nextId);
                  gameEngineSingleton.startCampaignMission(nextId, debrief.difficulty);
                }}
              >
                <Play className="w-4 h-4" /> DEPLOY NEXT MISSION
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* TACTICAL MISSION FAILED SCREEN */}
      {hud.screen === 'MISSION_FAILED' && (
        <Card variant="strong" size="lg" className="w-full max-w-lg space-y-4 text-center">
          <div className="border-b border-surface-border pb-3">
            <Skull className="w-10 h-10 text-hostile mx-auto mb-2" />
            <div className="font-mono text-xs text-hostile">OPERATION TERMINATED</div>
            <h2 className="font-display text-3xl uppercase tracking-wider text-hostile mt-0.5">
              MISSION FAILED
            </h2>
            {debrief && (
              <div className="font-mono text-xs text-text-secondary mt-1">
                {debrief.codeName} // {debrief.title}
              </div>
            )}
          </div>

          <div className="p-3 rounded-sm bg-hostile-muted border border-hostile font-mono text-xs text-text-primary">
            <div className="text-2xs text-hostile uppercase mb-0.5">FAILURE REASON</div>
            <div className="text-sm font-semibold">
              {debrief?.failureReason ?? 'PRIMARY OBJECTIVE FAILED'}
            </div>
          </div>

          {debrief && (
            <div className="grid grid-cols-2 gap-3 p-2.5 rounded-xs bg-surface-muted border border-surface-border font-mono text-xs">
              <div>
                <div className="text-2xs text-text-muted">TIME ELAPSED</div>
                <div className="text-text-primary font-bold">
                  {formatDuration(debrief.durationSec)}
                </div>
              </div>
              <div>
                <div className="text-2xs text-text-muted">HOSTILES NEUTRALIZED</div>
                <div className="text-text-primary font-bold">{debrief.kills}</div>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-1">
            <Button
              variant="secondary"
              size="md"
              onClick={() => gameEngineSingleton.returnToMainMenu()}
            >
              RETURN TO MISSION SELECTION
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => gameEngineSingleton.restartCampaignMission()}
            >
              <RotateCcw className="w-4 h-4" /> RESTART MISSION
            </Button>
          </div>
        </Card>
      )}

      {hud.screen === 'GAME_OVER' && (
        <Card variant="strong" size="lg" className="w-full max-w-2xl space-y-4">
          <div className="text-center border-b border-surface-border pb-3">
            <div className="font-mono text-xs text-accent">AFTER-ACTION REPORT</div>
            <h2 className="font-display text-3xl uppercase tracking-wider text-text-primary mt-1">
              {hud.winnerText ?? 'MATCH COMPLETE'}
            </h2>
            <div className="font-mono text-sm text-text-secondary mt-1">
              MYANMAR ARMY {hud.tatmadawScore} — {hud.eaoScore} EAO FORCES
            </div>
          </div>

          <DataTable<ScoreboardRow>
            rows={hud.scoreboard}
            rowKey={(r) => r.id}
            highlightRow={(r) => r.isLocal}
            columns={[
              { key: 'callsign', header: 'OPERATOR', render: (r) => r.callsign },
              { key: 'team', header: 'SQUAD', render: (r) => r.team },
              { key: 'k', header: 'KILLS', align: 'right', render: (r) => r.kills },
              { key: 'd', header: 'DEATHS', align: 'right', render: (r) => r.deaths },
              { key: 'hs', header: 'HEADSHOTS', align: 'right', render: (r) => r.headshots },
              { key: 's', header: 'SCORE', align: 'right', render: (r) => r.score },
            ]}
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="secondary"
              size="md"
              onClick={() => gameEngineSingleton.returnToMainMenu()}
            >
              RETURN TO COMMAND HUB
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => gameEngineSingleton.startSoloMatch(hud.mode)}
            >
              REDEPLOY OPERATION
            </Button>
          </div>
        </Card>
      )}

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
