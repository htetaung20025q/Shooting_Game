import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  History,
  KeyRound,
  Play,
  Plus,
  Shield,
  Swords,
  Users,
  Wifi,
} from 'lucide-react';
import {
  MULTIPLAYER_MAP_SPECS,
  SIMULATION_CONSTANTS,
  type DuelRuleset,
  type MultiplayerMapId,
  type MultiplayerMode,
  type PlayerMatchHistoryItem,
  type TeamSide,
} from '../../../../shared/multiplayerTypes';
import { ZOMBIE_CITY_ORDER, ZOMBIE_CITY_STAGES } from '../../../../shared/zombieOutbreak';
import type { FactionId, LanguageMode } from '../../contracts/game.contracts';
import { gameEngineSingleton } from '../../engine/GameEngine';
import type { PrivateLobbyPlayerView } from '../../engine/net/ColyseusMultiplayerManager';
import { tText } from '../../i18n/localization';
import { lobbyStore, useLobbyState } from '../../store/useGameStore';
import { Badge, Button, Card, DataTable } from '../primitives/Atoms';

interface PrivateMultiplayerPanelProps {
  readonly selectedFaction: FactionId;
  readonly onSelectFaction: (faction: FactionId) => void;
  readonly lang: LanguageMode;
  readonly engineReady: boolean;
  readonly engineInitError?: string | null;
}

const DURATION_OPTIONS: ReadonlyArray<{ readonly label: string; readonly sec: number }> = [
  { label: '5 MIN', sec: 300 },
  { label: '8 MIN', sec: 480 },
  { label: '10 MIN', sec: 600 },
  { label: '15 MIN', sec: 900 },
];

const ARENA_MAP_ORDER: readonly MultiplayerMapId[] = [
  'bago_east',
  'border_battlefield',
  'city_district',
  'highland_village',
  'sector_zero',
];

const DUEL_RULESET_OPTIONS: ReadonlyArray<{
  readonly id: DuelRuleset;
  readonly label: string;
  readonly shortLabel: string;
  readonly desc: string;
}> = [
  {
    id: 'ELIMINATION_BO5',
    label: 'TACTICAL ELIMINATION (BO5)',
    shortLabel: 'BO5 ELIM',
    desc: 'Best of 5 rounds • 8 min/round • No respawn • No regen • Side switch after R3',
  },
  {
    id: 'SECTOR_CONTROL',
    label: 'SECTOR CONTROL (CENTRAL OBJ)',
    shortLabel: 'SECTOR CTRL',
    desc: 'Capture & hold central highway/trench sector to 100 pts • Server-authoritative',
  },
  {
    id: 'DEATHMATCH',
    label: 'SKIRMISH DEATHMATCH',
    shortLabel: 'DEATHMATCH',
    desc: 'Classic kill-limit duel with 4s respawn & tactical vehicles',
  },
];

export const PrivateMultiplayerPanel: React.FC<PrivateMultiplayerPanelProps> = ({
  selectedFaction,
  onSelectFaction,
  lang,
  engineReady,
  engineInitError,
}) => {
  const lobby = useLobbyState();
  const privateLobby = lobby.privateLobby;

  const [selectedMode, setSelectedMode] = useState<MultiplayerMode>('DUEL_1V1');
  const [selectedRuleset, setSelectedRuleset] = useState<DuelRuleset>('ELIMINATION_BO5');
  const [selectedMapId, setSelectedMapId] = useState<MultiplayerMapId>('border_battlefield');
  const [matchDurationSec, setMatchDurationSec] = useState<number>(
    SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC
  );
  const [duelScoreLimit, setDuelScoreLimit] = useState<number>(
    SIMULATION_CONSTANTS.DUEL_DEFAULT_SCORE_LIMIT
  );
  const [teamScoreLimit, setTeamScoreLimit] = useState<number>(
    SIMULATION_CONSTANTS.TEAM_DEFAULT_SCORE_LIMIT
  );
  const [allySquadCount, setAllySquadCount] = useState<number>(
    SIMULATION_CONSTANTS.ZOMBIE_DEFAULT_ALLY_SQUAD
  );
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const activeScoreLimit =
    selectedMode === 'DUEL_1V1'
      ? selectedRuleset === 'ELIMINATION_BO5'
        ? SIMULATION_CONSTANTS.DUEL_BO5_ROUNDS_TO_WIN
        : selectedRuleset === 'SECTOR_CONTROL'
          ? SIMULATION_CONSTANTS.SECTOR_CONTROL_SCORE_LIMIT
          : duelScoreLimit
      : teamScoreLimit;

  const handleCopyCode = async (code: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard API may be unavailable on non-HTTPS localhost contexts
    }
  };

  if (privateLobby.inRoom) {
    const isHost = privateLobby.selfPlayerId === privateLobby.hostPlayerId;
    const selfView =
      privateLobby.players.find((p) => p.playerId === privateLobby.selfPlayerId) ?? null;
  const tatmadawPlayers = privateLobby.players.filter((p) => p.team === 'TATMADAW');
    const eaoPlayers = privateLobby.players.filter((p) => p.team === 'EAO');
    const hasTestBot = privateLobby.players.some((p) => Boolean(p.isBot));
    const maxPerTeam = privateLobby.mode === 'DUEL_1V1' ? 1 : SIMULATION_CONSTANTS.TEAM_MAX_PER_SIDE;

    const renderPlayerRow = (p: PrivateLobbyPlayerView) => (
      <div
        key={p.playerId}
        className={`px-3 py-2 rounded-xs border flex items-center justify-between gap-2 font-mono text-xs ${
          p.playerId === privateLobby.selfPlayerId
            ? 'bg-accent-muted/40 border-accent'
            : 'bg-surface-muted border-surface-border'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              p.connected ? 'bg-success' : 'bg-warning animate-pulse'
            }`}
          />
          <span className="text-text-primary font-semibold truncate">{p.callsign}</span>
          {p.isHost && <Badge variant="accent">HOST</Badge>}
          {p.isBot && <Badge variant="hostile">BOT</Badge>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-2xs text-text-muted">{p.pingMs}ms</span>
          <Badge variant={p.ready ? 'ally' : 'neutral'}>{p.ready ? 'READY' : 'WAIT'}</Badge>
        </div>
      </div>
    );

    return (
      <Card variant="strong" size="lg" className="lg:col-span-12 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border pb-3">
          <div>
            <div className="inline-flex items-center gap-2 font-mono text-xs text-accent">
              <Wifi className="w-3.5 h-3.5" />
              <span>
                PRIVATE AUTHORITATIVE LOBBY //{' '}
                {privateLobby.mode === 'DUEL_1V1'
                  ? '1v1 DUEL'
                  : privateLobby.mode === 'ZOMBIE_COOP'
                    ? `ZOMBIE OUTBREAK (1–${privateLobby.maxPlayers} CO-OP + BATTALION)`
                    : '5v5 TEAM BATTLE'}
              </span>
            </div>
            <h2 className="font-display text-2xl uppercase tracking-wider text-text-primary mt-0.5 font-myanmar">
              {privateLobby.mode === 'DUEL_1V1'
                ? tText('1v1 TACTICAL DUEL ROOM', '၁ ယောက်ချင်း ယှဉ်ပြိုင်ခန်း', lang)
                : privateLobby.mode === 'ZOMBIE_COOP'
                  ? tText(
                      'ZOMBIE OUTBREAK // CITY LIBERATION ROOM',
                      'ဇွန်ဘီ ရှင်းလင်းရေးနှင့် မြို့ပြန်သိမ်းခန်း',
                      lang
                    )
                  : tText('5v5 SQUAD BATTLE ROOM', '၅ ယောက်ချင်း အဖွဲ့လိုက် တိုက်ပွဲခန်း', lang)}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {privateLobby.roomCode && (
              <div className="px-3 py-1.5 rounded-xs bg-bg-elevated border border-accent flex items-center gap-2 font-mono text-xs">
                <KeyRound className="w-3.5 h-3.5 text-accent" />
                <span className="text-text-muted">CODE:</span>
                <strong className="text-sm text-accent tracking-widest">
                  {privateLobby.roomCode}
                </strong>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleCopyCode(privateLobby.roomCode!)}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedCode ? 'COPIED' : 'COPY'}</span>
                </Button>
              </div>
            )}
            <Badge variant="ally">
              {privateLobby.players.length} / {privateLobby.maxPlayers} SOLDIERS
            </Badge>
            <Button
              variant="danger"
              size="sm"
              loading={lobby.mpBusy}
              onClick={() => void lobbyStore.leavePrivateMultiplayerRoom()}
            >
              LEAVE ROOM
            </Button>
          </div>
        </div>

        {privateLobby.status === 'COUNTDOWN' && (
          <div className="p-4 rounded-sm bg-accent-muted border border-accent text-center space-y-1">
            <div className="font-mono text-xs text-accent uppercase tracking-widest">
              ALL OPERATORS READY — DEPLOYING TO{' '}
              {MULTIPLAYER_MAP_SPECS[privateLobby.mapId]?.name ?? 'BATTLEFIELD'}
            </div>
            <div className="font-display text-4xl font-bold text-text-primary">
              {Math.max(1, Math.ceil(privateLobby.countdownSec))}
            </div>
          </div>
        )}

        {(lobby.mpError || privateLobby.lastError) && (
          <div className="p-2.5 rounded-xs bg-hostile-muted border border-hostile font-mono text-xs text-hostile flex items-center justify-between">
            <span>{lobby.mpError ?? privateLobby.lastError}</span>
            <button
              type="button"
              onClick={() => lobbyStore.clearMpError()}
              className="px-2 font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {privateLobby.mode === 'ZOMBIE_COOP' ? (
          <Card variant="muted" size="md" className="space-y-3 border-hostile/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-display text-lg uppercase text-tatmadaw">
                SURVIVOR RESCUE SQUAD ({tatmadawPlayers.length}/{privateLobby.maxPlayers})
              </div>
              <Badge variant="hostile">
                SOLO OK OR CO-OP • {ZOMBIE_CITY_STAGES[privateLobby.mapId]?.name ?? 'INFESTED CITY'}
              </Badge>
            </div>
            <p className="text-xs text-text-secondary font-myanmar">
              {tText(
                'Defend the civilian sanctuary, press [G] to load soldiers into the 3 Military Trucks & reclaim every city from zombies!',
                'မြို့တွင်းပြည်သူ့ကာကွယ်ရေးစခန်းကို ခုခံကာကွယ်၍ [G] နှိပ်ကာ Military Truck ၃ စီးပေါ် စစ်သားများတင်ဆောင်ပြီး တခြားမြို့များကို ပြန်လည်သိမ်းပိုက်ပါ။',
                lang
              )}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xs bg-bg-elevated border border-surface-border font-mono text-xs">
              <span className="text-text-muted">
                ALLIED AI SOLDIERS:{' '}
                <strong className="text-tatmadaw">{privateLobby.allySquadCount ?? 12} SOLDIERS</strong>{' '}
                • 3× MILITARY TRUCKS (24 SEATS)
              </span>
              {isHost && privateLobby.status === 'LOBBY' && (
                <div className="inline-flex flex-wrap gap-1">
                  {[0, 6, 12, 18, 24].map((cnt) => (
                    <Button
                      key={cnt}
                      variant={(privateLobby.allySquadCount ?? 12) === cnt ? 'primary' : 'ghost'}
                      size="sm"
                      onClick={() =>
                        gameEngineSingleton.colyseusMp.sendHostUpdateConfig(
                          undefined,
                          undefined,
                          undefined,
                          undefined,
                          cnt
                        )
                      }
                    >
                      {cnt}
                    </Button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {tatmadawPlayers.map(renderPlayerRow)}
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card variant="muted" size="md" className="space-y-3 border-tatmadaw/40">
              <div className="flex items-center justify-between">
                <div className="font-display text-lg uppercase text-tatmadaw">
                  MYANMAR ARMY ({tatmadawPlayers.length}/{maxPerTeam})
                </div>
                <Button
                  variant={selfView?.team === 'TATMADAW' ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={
                    privateLobby.status !== 'LOBBY' ||
                    selfView?.team === 'TATMADAW' ||
                    tatmadawPlayers.length >= maxPerTeam
                  }
                  onClick={() => gameEngineSingleton.colyseusMp.sendSelectTeam('TATMADAW')}
                >
                  {selfView?.team === 'TATMADAW' ? 'ASSIGNED' : 'JOIN TATMADAW'}
                </Button>
              </div>
              <div className="space-y-1.5 min-h-24">
                {tatmadawPlayers.map(renderPlayerRow)}
                {tatmadawPlayers.length === 0 && (
                  <div className="p-3 rounded-xs border border-dashed border-surface-border text-center font-mono text-2xs text-text-muted">
                    Waiting for operator...
                  </div>
                )}
              </div>
            </Card>

            <Card variant="muted" size="md" className="space-y-3 border-eao/40">
              <div className="flex items-center justify-between">
                <div className="font-display text-lg uppercase text-eao">
                  EAO FORCES ({eaoPlayers.length}/{maxPerTeam})
                </div>
                <Button
                  variant={selfView?.team === 'EAO' ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={
                    privateLobby.status !== 'LOBBY' ||
                    selfView?.team === 'EAO' ||
                    eaoPlayers.length >= maxPerTeam
                  }
                  onClick={() => gameEngineSingleton.colyseusMp.sendSelectTeam('EAO')}
                >
                  {selfView?.team === 'EAO' ? 'ASSIGNED' : 'JOIN EAO'}
                </Button>
              </div>
              <div className="space-y-1.5 min-h-24">
                {eaoPlayers.map(renderPlayerRow)}
                {eaoPlayers.length === 0 && (
                  <div className="p-3 rounded-xs border border-dashed border-surface-border text-center font-mono text-2xs text-text-muted">
                    Waiting for challenger...
                  </div>
                )}
              </div>
            </Card>
          </div>
        )}

        {/* Host Controls + Ready Action Bar */}
        <div className="p-3.5 rounded-sm bg-surface-muted border border-surface-border flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            <div>
              <span className="text-text-muted mr-1.5">ARENA:</span>
              {isHost && privateLobby.status === 'LOBBY' ? (
                <div className="inline-flex flex-wrap gap-1">
                  {ARENA_MAP_ORDER.map((mId) => (
                    <Button
                      key={mId}
                      variant={privateLobby.mapId === mId ? 'primary' : 'ghost'}
                      size="sm"
                      onClick={() =>
                        gameEngineSingleton.colyseusMp.sendHostUpdateConfig(undefined, undefined, mId)
                      }
                    >
                      {mId === 'bago_east'
                        ? 'EASTERN BAGO (GIS)'
                        : mId === 'border_battlefield'
                          ? '720×540M BORDER'
                          : `${MULTIPLAYER_MAP_SPECS[mId].sizeMeters}M • ${
                              mId === 'city_district'
                                ? 'CITY'
                                : mId === 'highland_village'
                                  ? 'VILLAGE'
                                  : 'VALLEY'
                            }`}
                    </Button>
                  ))}
                </div>
              ) : (
                <span className="text-accent font-bold">
                  {MULTIPLAYER_MAP_SPECS[privateLobby.mapId]?.name ?? privateLobby.mapId}
                </span>
              )}
            </div>

            {privateLobby.mode === 'DUEL_1V1' && (
              <div>
                <span className="text-text-muted mr-1.5">RULESET:</span>
                {isHost && privateLobby.status === 'LOBBY' ? (
                  <div className="inline-flex flex-wrap gap-1">
                    {DUEL_RULESET_OPTIONS.map((r) => (
                      <Button
                        key={r.id}
                        variant={privateLobby.ruleset === r.id ? 'primary' : 'ghost'}
                        size="sm"
                        onClick={() =>
                          gameEngineSingleton.colyseusMp.sendHostUpdateConfig(
                            undefined,
                            undefined,
                            undefined,
                            r.id
                          )
                        }
                      >
                        {r.shortLabel}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <span className="text-accent font-bold">
                    {DUEL_RULESET_OPTIONS.find((r) => r.id === privateLobby.ruleset)?.shortLabel ??
                      privateLobby.ruleset}
                  </span>
                )}
              </div>
            )}

            <div>
              <span className="text-text-muted mr-1.5">TIMER:</span>
              {isHost && privateLobby.status === 'LOBBY' ? (
                <div className="inline-flex gap-1">
                  {DURATION_OPTIONS.map((opt) => (
                    <Button
                      key={opt.sec}
                      variant={privateLobby.matchDurationSec === opt.sec ? 'primary' : 'ghost'}
                      size="sm"
                      onClick={() =>
                        gameEngineSingleton.colyseusMp.sendHostUpdateConfig(opt.sec, undefined)
                      }
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              ) : (
                <span className="text-text-primary font-bold">
                  {Math.round(privateLobby.matchDurationSec / 60)} MIN
                </span>
              )}
            </div>

            <div>
              <span className="text-text-muted mr-1.5">
                {privateLobby.ruleset === 'ELIMINATION_BO5'
                  ? 'FORMAT:'
                  : privateLobby.ruleset === 'SECTOR_CONTROL'
                    ? 'CAPTURE TARGET:'
                    : 'TARGET KILLS:'}
              </span>
              {privateLobby.ruleset === 'ELIMINATION_BO5' ? (
                <span className="text-accent font-bold">BEST OF 5 (FIRST TO 3)</span>
              ) : privateLobby.ruleset === 'SECTOR_CONTROL' ? (
                <span className="text-accent font-bold">{privateLobby.scoreLimit} PTS</span>
              ) : isHost && privateLobby.status === 'LOBBY' ? (
                <div className="inline-flex gap-1">
                  {(privateLobby.mode === 'DUEL_1V1' ? [5, 10, 15] : [25, 50, 75]).map((lim) => (
                    <Button
                      key={lim}
                      variant={privateLobby.scoreLimit === lim ? 'primary' : 'ghost'}
                      size="sm"
                      onClick={() =>
                        gameEngineSingleton.colyseusMp.sendHostUpdateConfig(undefined, lim)
                      }
                    >
                      {lim}
                    </Button>
                  ))}
                </div>
              ) : (
                <span className="text-accent font-bold">{privateLobby.scoreLimit} KILLS</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isHost && privateLobby.status === 'LOBBY' && privateLobby.mode !== 'ZOMBIE_COOP' && (
              <Button
                variant={hasTestBot ? 'danger' : 'secondary'}
                size="md"
                disabled={!hasTestBot && privateLobby.players.length >= privateLobby.maxPlayers}
                onClick={() => {
                  if (hasTestBot) {
                    gameEngineSingleton.colyseusMp.sendHostRemoveTestBot();
                  } else {
                    gameEngineSingleton.colyseusMp.sendHostAddTestBot();
                  }
                }}
              >
                <Plus className="w-4 h-4" />
                <span>{hasTestBot ? 'REMOVE TEST BOT' : '+ ADD TEST ENEMY'}</span>
              </Button>
            )}

            <Button
              variant={selfView?.ready ? 'secondary' : 'primary'}
              size="md"
              disabled={privateLobby.status !== 'LOBBY'}
              onClick={() =>
                gameEngineSingleton.colyseusMp.sendLobbyReady(!(selfView?.ready ?? false))
              }
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{selfView?.ready ? 'READY (CLICK TO CANCEL)' : 'MARK READY'}</span>
            </Button>

            {isHost && (
              <Button
                variant="primary"
                size="md"
                disabled={privateLobby.status !== 'LOBBY' || !engineReady}
                onClick={() => gameEngineSingleton.colyseusMp.sendHostStartMatch()}
              >
                <Play className="w-4 h-4" />
                <span>
                  {engineReady
                    ? 'HOST: START MATCH'
                    : engineInitError
                      ? `ENGINE ERR: ${engineInitError}`
                      : 'LOADING 3D ASSETS...'}
                </span>
              </Button>
            )}
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="lg:col-span-12 space-y-5">
      <Card variant="strong" size="lg" className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl uppercase">
              PRIVATE ONLINE MULTIPLAYER // AUTHORITATIVE SERVER
            </h2>
            <p className="text-xs text-text-secondary font-myanmar">
              {tText(
                'Private invite-only 1v1 Duel & 5v5 Team Battle rooms running at 30 Hz authoritative server tick.',
                'Private invite code ဖြင့် 1v1 Duel နှင့် 5v5 Team Battle တိုက်ပွဲများကို ဖန်တီး/ဝင်ရောက် ကစားနိုင်ပါသည်။',
                lang
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant={selectedFaction === 'TATMADAW' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => onSelectFaction('TATMADAW')}
            >
              MYANMAR ARMY
            </Button>
            <Button
              variant={selectedFaction === 'EAO' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => onSelectFaction('EAO')}
            >
              EAO FORCES
            </Button>
          </div>
        </div>

        {lobby.mpError && (
          <div className="p-2.5 rounded-xs bg-hostile-muted border border-hostile font-mono text-xs text-hostile flex items-center justify-between">
            <span>{lobby.mpError}</span>
            <button type="button" onClick={() => lobbyStore.clearMpError()} className="px-2 font-bold">
              ✕
            </button>
          </div>
        )}

        {/* Mode Selection + Create / Join Private Room */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left 7: Mode Selection */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => setSelectedMode('DUEL_1V1')}
              className={`text-left p-4 rounded-sm border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                selectedMode === 'DUEL_1V1'
                  ? 'bg-accent-muted border-accent shadow-glow'
                  : 'bg-surface-muted border-surface-border hover:border-text-muted'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Badge variant="accent">MODE A // 2 MAX</Badge>
                  <Swords className="w-4 h-4 text-accent" />
                </div>
                <h3 className="font-display text-lg uppercase text-text-primary">
                  1v1 TACTICAL DUEL
                </h3>
                <p className="text-xs text-text-secondary">
                  Competitive 2-player tactical warfare across 720m Border Battlefield or urban/village arenas.
                </p>
              </div>
              <div className="font-mono text-2xs text-accent">
                {selectedRuleset === 'ELIMINATION_BO5'
                  ? 'BEST OF 5 • NO RESPAWN'
                  : selectedRuleset === 'SECTOR_CONTROL'
                    ? 'SECTOR CTRL • 100 PTS'
                    : `FIRST TO ${duelScoreLimit} KILLS`}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSelectedMode('TEAM_5V5')}
              className={`text-left p-4 rounded-sm border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                selectedMode === 'TEAM_5V5'
                  ? 'bg-ally-muted border-ally shadow-glow'
                  : 'bg-surface-muted border-surface-border hover:border-text-muted'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Badge variant="ally">MODE B // 10 MAX</Badge>
                  <Users className="w-4 h-4 text-ally" />
                </div>
                <h3 className="font-display text-lg uppercase text-text-primary">
                  5v5 TEAM BATTLE
                </h3>
                <p className="text-xs text-text-secondary">
                  Private 5v5 squad warfare (Myanmar Army vs EAO Forces). Vehicles, kill feed & scoreboard.
                </p>
              </div>
              <div className="font-mono text-2xs text-ally">
                5 / TEAM • TARGET {teamScoreLimit}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedMode('ZOMBIE_COOP');
                setSelectedMapId('city_district');
                setMatchDurationSec(900);
              }}
              className={`text-left p-4 rounded-sm border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                selectedMode === 'ZOMBIE_COOP'
                  ? 'bg-hostile-muted border-hostile shadow-glow'
                  : 'bg-surface-muted border-surface-border hover:border-text-muted'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Badge variant="hostile">MODE C // 1–10 CO-OP</Badge>
                  <Shield className="w-4 h-4 text-hostile" />
                </div>
                <h3 className="font-display text-lg uppercase text-text-primary font-myanmar">
                  ZOMBIE OUTBREAK
                </h3>
                <p className="text-xs text-text-secondary font-myanmar">
                  {tText(
                    'Defend the last holdout city with civilians & up to 24 allied soldiers, then roll Military Trucks to reclaim all 4 cities.',
                    'ပြည်သူများနှင့် စစ်သား ၂၄ ဦးအထိ ပါဝင်ကာ နောက်ဆုံးမြို့ကို ကာကွယ်ပြီး Military Truck များဖြင့် တခြားမြို့များကို ပြန်သိမ်းပါ။',
                    lang
                  )}
                </p>
              </div>
              <div className="font-mono text-2xs text-hostile">
                1–10 PLAYERS • 0–24 SOLDIERS • 3× TRUCKS
              </div>
            </button>
          </div>

          {/* Right 5: Create Room & Join by Code */}
          <div className="lg:col-span-5 space-y-3">
            <Card variant="muted" size="md" className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display text-base uppercase text-accent inline-flex items-center gap-1.5">
                  <Plus className="w-4 h-4" /> CREATE PRIVATE ROOM
                </span>
                <Badge
                  variant={
                    selectedMode === 'DUEL_1V1'
                      ? 'accent'
                      : selectedMode === 'ZOMBIE_COOP'
                        ? 'hostile'
                        : 'ally'
                  }
                >
                  {selectedMode === 'DUEL_1V1'
                    ? '1v1 DUEL'
                    : selectedMode === 'ZOMBIE_COOP'
                      ? 'ZOMBIE CO-OP'
                      : '5v5 TEAM'}
                </Badge>
              </div>

              {selectedMode === 'ZOMBIE_COOP' ? (
                <div className="space-y-1.5">
                  <span className="block font-mono text-2xs text-text-muted">
                    CITY LIBERATION CAMPAIGN ({lobby.zombieProgress.length}/4 LIBERATED)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ZOMBIE_CITY_ORDER.map((cityId) => {
                      const stage = ZOMBIE_CITY_STAGES[cityId];
                      const active = selectedMapId === cityId;
                      const cleared = lobby.zombieProgress.some((p) => p.cityId === cityId && p.liberatedCount > 0);
                      return (
                        <button
                          key={cityId}
                          type="button"
                          onClick={() => setSelectedMapId(cityId)}
                          className={`p-2 rounded-xs border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-hostile-muted border-hostile text-text-primary'
                              : 'bg-bg-elevated border-surface-border text-text-secondary hover:border-text-muted'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-2xs font-bold">
                            <span>CITY {stage.stageOrder}</span>
                            <span className={cleared ? 'text-success' : 'text-hostile'}>
                              {cleared ? 'LIBERATED' : 'INFESTED'}
                            </span>
                          </div>
                          <div className="font-mono text-2xs text-text-muted truncate font-myanmar">
                            {tText(stage.name, stage.nameMm, lang)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-2xs text-text-secondary font-myanmar">
                    {tText(
                      ZOMBIE_CITY_STAGES[selectedMapId].subtitle,
                      ZOMBIE_CITY_STAGES[selectedMapId].subtitleMm,
                      lang
                    )}
                  </p>
                  <div className="space-y-1 pt-1">
                    <span className="block font-mono text-2xs text-text-muted">
                      ALLIED AI SOLDIERS (BATTALION • 3× MILITARY TRUCKS)
                    </span>
                    <div className="grid grid-cols-5 gap-1">
                      {[0, 6, 12, 18, 24].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setAllySquadCount(cnt)}
                          className={`py-1.5 rounded-xs border font-mono text-2xs font-bold transition-colors cursor-pointer ${
                            allySquadCount === cnt
                              ? 'bg-tatmadaw/25 border-tatmadaw text-text-primary'
                              : 'bg-bg-elevated border-surface-border text-text-secondary hover:border-text-muted'
                          }`}
                        >
                          {cnt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                <span className="block font-mono text-2xs text-text-muted">BATTLEFIELD ARENA</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {ARENA_MAP_ORDER.map((mId) => {
                    const spec = MULTIPLAYER_MAP_SPECS[mId];
                    const active = selectedMapId === mId;
                    return (
                      <button
                        key={mId}
                        type="button"
                        onClick={() => setSelectedMapId(mId)}
                        className={`p-2 rounded-xs border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-accent-muted border-accent text-text-primary'
                            : 'bg-bg-elevated border-surface-border text-text-secondary hover:border-text-muted'
                        }`}
                      >
                        <div className="font-mono text-2xs font-bold truncate">
                          {mId === 'bago_east'
                            ? tText('BAGO EAST', 'ပဲခူးအရှေ့ပိုင်း', lang)
                            : mId === 'border_battlefield'
                              ? tText('BORDER', 'နယ်စပ်တိုက်ပွဲ', lang)
                              : mId === 'city_district'
                                ? tText('CITY', 'မြို့ပြ', lang)
                                : mId === 'highland_village'
                                  ? tText('VILLAGE', 'ကျေးရွာ', lang)
                                  : tText('VALLEY', 'တောတောင်', lang)}
                        </div>
                        <div className="font-mono text-2xs text-accent">
                          {spec.sizeMetersX ?? spec.sizeMeters}M × {spec.sizeMetersZ ?? spec.sizeMeters}M
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-2xs text-text-secondary font-myanmar">
                  {tText(
                    MULTIPLAYER_MAP_SPECS[selectedMapId].summary,
                    MULTIPLAYER_MAP_SPECS[selectedMapId].summaryMm,
                    lang
                  )}
                </p>
              </div>
              )}

              {selectedMode === 'DUEL_1V1' && (
                <div className="space-y-1.5">
                  <span className="block font-mono text-2xs text-text-muted">1V1 RULESET</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {DUEL_RULESET_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSelectedRuleset(opt.id);
                          if (opt.id === 'ELIMINATION_BO5') {
                            setMatchDurationSec(SIMULATION_CONSTANTS.DUEL_ROUND_DURATION_SEC);
                          }
                        }}
                        className={`px-2 py-1.5 rounded-xs border font-mono text-2xs font-bold transition-colors cursor-pointer ${
                          selectedRuleset === opt.id
                            ? 'bg-accent-muted border-accent text-text-primary'
                            : 'bg-bg-elevated border-surface-border text-text-secondary hover:border-text-muted'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    ))}
                  </div>
                  <p className="text-2xs text-text-secondary">
                    {DUEL_RULESET_OPTIONS.find((o) => o.id === selectedRuleset)?.desc}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 font-mono text-2xs">
                <div>
                  <label className="block text-text-muted mb-1">
                    {selectedMode === 'DUEL_1V1' && selectedRuleset === 'ELIMINATION_BO5'
                      ? 'ROUND TIMER'
                      : 'MATCH TIMER'}
                  </label>
                  <select
                    value={matchDurationSec}
                    onChange={(e) => setMatchDurationSec(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-xs bg-bg-elevated border border-surface-border text-text-primary"
                  >
                    {DURATION_OPTIONS.map((o) => (
                      <option key={o.sec} value={o.sec}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-text-muted mb-1">
                    {selectedMode === 'ZOMBIE_COOP'
                      ? 'OBJECTIVE'
                      : selectedMode === 'DUEL_1V1' && selectedRuleset === 'ELIMINATION_BO5'
                        ? 'MATCH FORMAT'
                        : selectedMode === 'DUEL_1V1' && selectedRuleset === 'SECTOR_CONTROL'
                          ? 'SCORE TARGET'
                          : 'KILL TARGET'}
                  </label>
                  {selectedMode === 'ZOMBIE_COOP' ? (
                    <div className="w-full px-2.5 py-1.5 rounded-xs bg-bg-elevated border border-surface-border text-hostile font-bold">
                      RECON + RESCUE + CLEAR
                    </div>
                  ) : selectedMode === 'DUEL_1V1' && selectedRuleset !== 'DEATHMATCH' ? (
                    <div className="w-full px-2.5 py-1.5 rounded-xs bg-bg-elevated border border-surface-border text-accent font-bold">
                      {selectedRuleset === 'ELIMINATION_BO5'
                        ? 'BEST OF 5 (3 WINS)'
                        : '100 CAPTURE PTS'}
                    </div>
                  ) : (
                    <select
                      value={activeScoreLimit}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (selectedMode === 'DUEL_1V1') setDuelScoreLimit(val);
                        else setTeamScoreLimit(val);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-xs bg-bg-elevated border border-surface-border text-text-primary"
                    >
                      {(selectedMode === 'DUEL_1V1' ? [5, 10, 15] : [25, 50, 75]).map((lim) => (
                        <option key={lim} value={lim}>
                          {lim} KILLS
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <Button
                variant="primary"
                size="md"
                className="w-full"
                loading={lobby.mpBusy}
                onClick={() =>
                  void lobbyStore.createPrivateMultiplayerRoom({
                    mode: selectedMode,
                    mapId: selectedMapId,
                    ruleset: selectedMode === 'DUEL_1V1' ? selectedRuleset : 'DEATHMATCH',
                    matchDurationSec,
                    scoreLimit: activeScoreLimit,
                    preferredTeam: selectedFaction as TeamSide,
                    allySquadCount: selectedMode === 'ZOMBIE_COOP' ? allySquadCount : undefined,
                  })
                }
              >
                {`CREATE ${
                  selectedMode === 'DUEL_1V1'
                    ? '1v1 DUEL'
                    : selectedMode === 'ZOMBIE_COOP'
                      ? 'ZOMBIE OUTBREAK'
                      : '5v5 TEAM'
                } ROOM`}
              </Button>
              {!engineReady && (
                <div className="font-mono text-2xs text-text-muted text-center">
                  {engineInitError
                    ? `3D Engine Error: ${engineInitError}`
                    : '3D Battlefield assets warming in background...'}
                </div>
              )}
            </Card>

            <Card variant="muted" size="md" className="space-y-2.5">
              <div className="font-display text-base uppercase text-text-primary inline-flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-ally" /> JOIN PRIVATE ROOM BY CODE
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX"
                  maxLength={12}
                  aria-label="Private Room Code"
                  className="flex-1 px-3 py-2 rounded-xs bg-bg-elevated border border-surface-border font-mono text-sm uppercase tracking-widest text-text-primary placeholder:text-text-muted"
                />
                <Button
                  variant="secondary"
                  size="md"
                  loading={lobby.mpBusy}
                  disabled={joinCodeInput.trim().length < 8}
                  onClick={() =>
                    void lobbyStore.joinPrivateMultiplayerRoom({
                      roomCode: joinCodeInput,
                      preferredTeam: selectedFaction as TeamSide,
                    })
                  }
                >
                  JOIN
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </Card>

      {/* Player Multiplayer Career Statistics & Match History */}
      <Card variant="strong" size="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-display text-lg uppercase inline-flex items-center gap-2">
            <History className="w-4 h-4 text-accent" /> MULTIPLAYER SERVICE RECORD & MATCH HISTORY
          </div>
          <Button variant="ghost" size="sm" onClick={() => void lobbyStore.refreshPrivateMpStats()}>
            REFRESH RECORD
          </Button>
        </div>

        {lobby.mpStats && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs">
            <div className="p-2.5 rounded-xs bg-surface-muted border border-surface-border">
              <div className="text-2xs text-text-muted">1v1 DUELS</div>
              <div className="text-sm font-bold text-accent">
                {lobby.mpStats.duelWins}W - {lobby.mpStats.duelLosses}L
              </div>
            </div>
            <div className="p-2.5 rounded-xs bg-surface-muted border border-surface-border">
              <div className="text-2xs text-text-muted">5v5 BATTLES</div>
              <div className="text-sm font-bold text-ally">
                {lobby.mpStats.teamWins}W - {lobby.mpStats.teamLosses}L
              </div>
            </div>
            <div className="p-2.5 rounded-xs bg-surface-muted border border-surface-border">
              <div className="text-2xs text-text-muted">TOTAL KILLS</div>
              <div className="text-sm font-bold text-text-primary">{lobby.mpStats.totalKills}</div>
            </div>
            <div className="p-2.5 rounded-xs bg-surface-muted border border-surface-border">
              <div className="text-2xs text-text-muted">HEADSHOTS</div>
              <div className="text-sm font-bold text-hostile">{lobby.mpStats.totalHeadshots}</div>
            </div>
            <div className="p-2.5 rounded-xs bg-surface-muted border border-surface-border">
              <div className="text-2xs text-text-muted">ZOMBIE CITIES</div>
              <div className="text-sm font-bold text-hostile">
                {lobby.mpStats.citiesLiberated ?? 0} CLEARED ({lobby.mpStats.zombieKills ?? 0} K)
              </div>
            </div>
          </div>
        )}

        <DataTable<PlayerMatchHistoryItem>
          rows={lobby.mpHistory}
          rowKey={(r) => r.matchId}
          emptyMessage="No completed private multiplayer matches recorded yet."
          columns={[
            {
              key: 'mode',
              header: 'MODE',
              render: (r) =>
                r.mode === 'DUEL_1V1'
                  ? '1v1 DUEL'
                  : r.mode === 'ZOMBIE_COOP'
                    ? 'ZOMBIE CO-OP'
                    : '5v5 TEAM',
            },
            {
              key: 'result',
              header: 'OUTCOME',
              render: (r) => (
                <Badge
                  variant={
                    r.result === 'WIN' ? 'ally' : r.result === 'LOSS' ? 'hostile' : 'neutral'
                  }
                >
                  {r.result}
                </Badge>
              ),
            },
            {
              key: 'team',
              header: 'TEAM',
              render: (r) => (
                <span className="inline-flex items-center gap-1 font-mono text-xs">
                  <Shield className="w-3 h-3" /> {r.team}
                </span>
              ),
            },
            {
              key: 'kd',
              header: 'K / D (HS)',
              align: 'right',
              render: (r) => `${r.kills} / ${r.deaths} (${r.headshots})`,
            },
            {
              key: 'score',
              header: 'MATCH SCORE',
              align: 'right',
              render: (r) => `${r.tatmadawScore} - ${r.eaoScore}`,
            },
          ]}
        />
      </Card>
    </div>
  );
};
