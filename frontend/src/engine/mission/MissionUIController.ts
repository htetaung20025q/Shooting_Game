import { useSyncExternalStore } from 'react';
import type {
  AIAlertState,
  CampaignProgressDto,
  MissionDifficulty,
  MissionId,
  SquadCommand,
} from '../../contracts/game.contracts';
import { CAMPAIGN_MISSIONS, type MissionDefinition } from './MissionDefinition';
import type { MissionDebriefSummary, MissionManager } from './MissionManager';
import { MissionProgressTracker } from './MissionProgressTracker';

export interface MissionUiSnapshot {
  readonly missions: readonly MissionDefinition[];
  readonly selectedMissionId: MissionId;
  readonly selectedDifficulty: MissionDifficulty;
  readonly progress: CampaignProgressDto;
  readonly activeHud: {
    readonly isActive: boolean;
    readonly codeName: string;
    readonly title: string;
    readonly titleMm: string;
    readonly type: MissionDefinition['type'];
    readonly difficulty: MissionDifficulty;
    readonly alertState: AIAlertState;
    readonly remainingTimeSec: number;
    readonly squadCommand: SquadCommand;
    readonly objectives: ReadonlyArray<{
      readonly id: string;
      readonly title: string;
      readonly titleMm: string;
      readonly optional: boolean;
      readonly status: 'LOCKED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
      readonly progressText: string;
    }>;
    readonly captureZones: ReadonlyArray<{
      readonly id: string;
      readonly name: string;
      readonly nameMm: string;
      readonly progressPct: number;
      readonly isContested: boolean;
      readonly isEligible: boolean;
      readonly allyCount: number;
      readonly enemyCount: number;
      readonly completed: boolean;
    }>;
    readonly vipPrompt: {
      readonly callsign: string;
      readonly hpPct: number;
      readonly isRescued: boolean;
      readonly canInteract: boolean;
      readonly holdProgressPct: number;
    } | null;
    readonly defensePrompt: {
      readonly label: string;
      readonly labelMm: string;
      readonly hpPct: number;
    } | null;
    readonly notification: {
      readonly title: string;
      readonly subtitle?: string;
      readonly tone: 'info' | 'warning' | 'danger' | 'success';
    } | null;
  } | null;
  readonly debrief: MissionDebriefSummary | null;
}

/**
 * Decoupled UI Controller bridging MissionManager & MissionProgressTracker to React
 * via immutable snapshots (zero gameplay or persistence logic inside JSX components).
 */
export class MissionUIController {
  public readonly progressTracker = new MissionProgressTracker();
  private manager: MissionManager | null = null;
  private selectedMissionId: MissionId = 'op_01_river_outpost';
  private selectedDifficulty: MissionDifficulty = 'VETERAN';
  private snapshot: MissionUiSnapshot;
  private readonly listeners = new Set<() => void>();

  public constructor() {
    this.progressTracker.onChange(() => this.publish());
    this.snapshot = this.composeSnapshot();
  }

  public attachMissionManager(manager: MissionManager): void {
    this.manager = manager;
    manager.onChange(() => this.publish());
    this.publish();
  }

  public selectMission(missionId: MissionId): void {
    this.selectedMissionId = missionId;
    const def = CAMPAIGN_MISSIONS.find((m) => m.id === missionId);
    if (def) {
      this.selectedDifficulty = def.recommendedDifficulty;
    }
    this.publish();
  }

  public selectDifficulty(difficulty: MissionDifficulty): void {
    this.selectedDifficulty = difficulty;
    this.publish();
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): MissionUiSnapshot => this.snapshot;

  public publish(): void {
    this.snapshot = this.composeSnapshot();
    for (const fn of this.listeners) fn();
  }

  private composeSnapshot(): MissionUiSnapshot {
    const m = this.manager;
    const hudRaw = m && m.status === 'ACTIVE' ? m.getHudState() : null;

    return {
      missions: CAMPAIGN_MISSIONS,
      selectedMissionId: this.selectedMissionId,
      selectedDifficulty: this.selectedDifficulty,
      progress: this.progressTracker.getProgressSnapshot(),
      activeHud: hudRaw
        ? {
            isActive: true,
            codeName: hudRaw.codeName,
            title: hudRaw.title,
            titleMm: hudRaw.titleMm,
            type: hudRaw.type,
            difficulty: hudRaw.difficulty,
            alertState: hudRaw.alertState,
            remainingTimeSec: hudRaw.remainingTimeSec,
            squadCommand: hudRaw.squadCommand,
            objectives: hudRaw.objectives.map((o) => ({
              id: o.spec.id,
              title: o.spec.title,
              titleMm: o.spec.titleMm,
              optional: o.spec.optional,
              status: o.status,
              progressText: o.progressText,
            })),
            captureZones: hudRaw.captureZones.map((z) => ({
              id: z.id,
              name: z.name,
              nameMm: z.nameMm,
              progressPct: Math.round(z.progress * 100),
              isContested: z.isContested,
              isEligible: z.isEligible,
              allyCount: z.allyCount,
              enemyCount: z.enemyCount,
              completed: z.completed,
            })),
            vipPrompt: hudRaw.vipPrompt
              ? {
                  callsign: hudRaw.vipPrompt.callsign,
                  hpPct: hudRaw.vipPrompt.hpPct,
                  isRescued: hudRaw.vipPrompt.isRescued,
                  canInteract: hudRaw.vipPrompt.canInteract,
                  holdProgressPct: Math.round(hudRaw.vipPrompt.holdProgress * 100),
                }
              : null,
            defensePrompt: hudRaw.defensePrompt,
            notification: hudRaw.notification
              ? {
                  title: hudRaw.notification.title,
                  subtitle: hudRaw.notification.subtitle,
                  tone: hudRaw.notification.tone,
                }
              : null,
          }
        : null,
      debrief: m ? m.debriefSummary : null,
    };
  }
}

export const missionUiController = new MissionUIController();

export function useMissionUi(): MissionUiSnapshot {
  return useSyncExternalStore(
    missionUiController.subscribe,
    missionUiController.getSnapshot,
    missionUiController.getSnapshot
  );
}
