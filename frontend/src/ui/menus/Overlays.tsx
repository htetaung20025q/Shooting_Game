import React, { useState } from 'react';
import { gameEngineSingleton } from '../../engine/GameEngine';
import { useHudTelemetry } from '../../store/useGameStore';
import { Button, Card, DataTable } from '../primitives/Atoms';
import { SettingsModal } from './MainMenuHub';
import type { ScoreboardRow } from '../../contracts/game.contracts';

export const GameOverlays: React.FC = () => {
  const hud = useHudTelemetry();
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (hud.screen !== 'PAUSED' && hud.screen !== 'GAME_OVER') return null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-bg-primary/75 p-6">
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
            <Button variant="secondary" size="md" onClick={() => setSettingsOpen(true)}>
              GRAPHICS & AUDIO SETTINGS
            </Button>
            <Button
              variant="danger"
              size="md"
              onClick={() => gameEngineSingleton.returnToMainMenu()}
            >
              ABORT TO COMMAND HUB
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
