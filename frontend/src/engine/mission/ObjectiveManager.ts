import type { AIAlertState } from '../../contracts/game.contracts';
import type { CaptureZoneState } from './CaptureZoneManager';
import type { MissionDefinition, MissionObjectiveSpec } from './MissionDefinition';

export type ObjectiveStatus = 'LOCKED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';

export interface ObjectiveRuntimeState {
  readonly spec: MissionObjectiveSpec;
  status: ObjectiveStatus;
  currentValue: number;
  targetValue: number;
  progressText: string;
}

export interface MissionEvaluationContext {
  readonly playerPos: readonly [number, number, number];
  readonly totalEnemiesDefeated: number;
  readonly hvtKilled?: number;
  readonly headshots?: number;
  readonly vehiclesDestroyed: number;
  readonly wavesCleared: number;
  readonly totalWaves: number;
  readonly remainingEnemiesAlive: number;
  readonly captureZones: readonly CaptureZoneState[];
  readonly npcRescued: boolean;
  readonly npcExtracted: boolean;
  readonly npcHpPct: number;
  readonly defenseIntegrityPct: number;
  readonly survivalElapsedSec: number;
  readonly squadCasualties: number;
  readonly overallAlertState: AIAlertState;
}

/**
 * Modular Objective Manager supporting sequential stages, independent multi-zone security,
 * wave counters, rescue/escort states, survival timers, and optional bonus objectives.
 */
export class ObjectiveManager {
  public readonly states: ObjectiveRuntimeState[] = [];
  private everEnteredCombatBeforeStealthGoal = false;

  public initialize(mission: MissionDefinition): void {
    this.states.length = 0;
    this.everEnteredCombatBeforeStealthGoal = false;

    for (const spec of mission.objectives) {
      const targetVal = spec.targetCount ?? 1;
      const isInitialActive = !spec.sequentialStep || spec.sequentialStep === 1;
      this.states.push({
        spec,
        status: isInitialActive ? 'IN_PROGRESS' : 'LOCKED',
        currentValue: 0,
        targetValue: targetVal,
        progressText: '',
      });
    }
  }

  public evaluate(ctx: MissionEvaluationContext): {
    allRequiredComplete: boolean;
    allOptionalComplete: boolean;
    newlyCompletedTitles: string[];
  } {
    const newlyCompletedTitles: string[] = [];

    if (ctx.overallAlertState === 'COMBAT') {
      const stealthObj = this.states.find((s) => s.spec.kind === 'STEALTH_APPROACH');
      if (stealthObj && stealthObj.status !== 'COMPLETED') {
        this.everEnteredCombatBeforeStealthGoal = true;
        stealthObj.status = 'FAILED';
        stealthObj.progressText = 'DETECTED';
      }
    }

    // Unlock sequential steps whose predecessor is COMPLETED
    const completedSteps = new Set<number>();
    for (const st of this.states) {
      if (st.spec.sequentialStep && st.status === 'COMPLETED') {
        completedSteps.add(st.spec.sequentialStep);
      }
    }
    for (const st of this.states) {
      if (
        st.status === 'LOCKED' &&
        st.spec.sequentialStep &&
        completedSteps.has(st.spec.sequentialStep - 1)
      ) {
        st.status = 'IN_PROGRESS';
      }
    }

    for (const st of this.states) {
      if (st.status === 'COMPLETED' || st.status === 'FAILED') continue;

      const { spec } = st;
      let markComplete = false;

      switch (spec.kind) {
        case 'REACH_AREA': {
          if (spec.areaPos && spec.areaRadius) {
            const dist = Math.hypot(
              ctx.playerPos[0] - spec.areaPos[0],
              ctx.playerPos[2] - spec.areaPos[1]
            );
            st.progressText = `${Math.max(0, Math.round(dist - spec.areaRadius))}m`;
            if (st.status === 'IN_PROGRESS' && dist <= spec.areaRadius) {
              markComplete = true;
              st.currentValue = 1;
              st.progressText = 'REACHED';
            }
          }
          break;
        }

        case 'DEFEAT_ENEMIES': {
          st.currentValue = Math.min(st.targetValue, ctx.totalEnemiesDefeated);
          st.progressText = `${st.currentValue}/${st.targetValue}`;
          if (ctx.totalEnemiesDefeated >= st.targetValue) {
            markComplete = true;
          }
          break;
        }

        case 'ELIMINATE_HVT': {
          const killed = ctx.hvtKilled ?? 0;
          st.currentValue = Math.min(st.targetValue, killed);
          st.progressText = killed >= st.targetValue ? 'HVT ELIMINATED' : `${killed}/${st.targetValue}`;
          if (killed >= st.targetValue) {
            markComplete = true;
          }
          break;
        }

        case 'HEADSHOT_KILLS': {
          const hs = ctx.headshots ?? 0;
          st.currentValue = Math.min(st.targetValue, hs);
          st.progressText = `${st.currentValue}/${st.targetValue} HS`;
          if (hs >= st.targetValue) {
            markComplete = true;
          }
          break;
        }

        case 'CAPTURE_ZONE': {
          const z = ctx.captureZones.find((c) => c.id === spec.zoneId);
          if (z) {
            st.currentValue = Math.round(z.progress * 100);
            st.targetValue = 100;
            st.progressText = z.completed
              ? 'SECURED'
              : z.isContested
                ? 'CONTESTED'
                : `${Math.round(z.progress * 100)}%`;
            if (z.completed) {
              markComplete = true;
            }
          }
          break;
        }

        case 'DEFEND_WAVES': {
          st.currentValue = ctx.wavesCleared;
          st.targetValue = Math.max(1, ctx.totalWaves);
          st.progressText = `WAVE ${Math.min(ctx.totalWaves, ctx.wavesCleared + 1)}/${ctx.totalWaves}`;
          if (ctx.wavesCleared >= ctx.totalWaves && ctx.remainingEnemiesAlive === 0) {
            markComplete = true;
            st.progressText = 'ALL WAVES REPELLED';
          }
          break;
        }

        case 'RESCUE_INTERACT': {
          st.progressText = ctx.npcRescued ? 'FREED' : 'HOLD [E]';
          if (ctx.npcRescued) {
            st.currentValue = 1;
            markComplete = true;
          }
          break;
        }

        case 'EXTRACT_NPC': {
          st.progressText = ctx.npcExtracted ? 'EXTRACTED' : `VIP ${ctx.npcHpPct}% HP`;
          if (ctx.npcExtracted) {
            st.currentValue = 1;
            markComplete = true;
          }
          break;
        }

        case 'SURVIVE_TIMER': {
          const rem = Math.max(0, Math.ceil(st.targetValue - ctx.survivalElapsedSec));
          st.currentValue = Math.min(st.targetValue, Math.floor(ctx.survivalElapsedSec));
          st.progressText = rem > 0 ? `${rem}s LEFT` : 'EXTRACTION READY';
          if (ctx.survivalElapsedSec >= st.targetValue) {
            markComplete = true;
          }
          break;
        }

        case 'DESTROY_VEHICLE': {
          st.currentValue = Math.min(st.targetValue, ctx.vehiclesDestroyed);
          st.progressText = `${st.currentValue}/${st.targetValue}`;
          if (ctx.vehiclesDestroyed >= st.targetValue) {
            markComplete = true;
          }
          break;
        }

        case 'STEALTH_APPROACH': {
          if (!this.everEnteredCombatBeforeStealthGoal && spec.areaPos && spec.areaRadius) {
            const dist = Math.hypot(
              ctx.playerPos[0] - spec.areaPos[0],
              ctx.playerPos[2] - spec.areaPos[1]
            );
            st.progressText = 'UNDETECTED';
            if (dist <= spec.areaRadius) {
              st.currentValue = 1;
              markComplete = true;
            }
          }
          break;
        }

        case 'SQUAD_SURVIVAL': {
          if (ctx.squadCasualties > 0) {
            st.status = 'FAILED';
            st.progressText = `${ctx.squadCasualties} KIA`;
          } else {
            st.progressText = 'NO CASUALTIES';
          }
          break;
        }

        case 'PROTECT_INTEGRITY': {
          const metric = Math.min(ctx.defenseIntegrityPct, ctx.npcHpPct);
          st.currentValue = metric;
          st.progressText = `${metric}% >= ${st.targetValue}%`;
          if (metric < st.targetValue) {
            st.status = 'FAILED';
          }
          break;
        }
      }

      if (markComplete) {
        st.status = 'COMPLETED';
        newlyCompletedTitles.push(spec.title);
      }
    }

    const requiredStates = this.states.filter((s) => !s.spec.optional);
    const allRequiredComplete =
      requiredStates.length > 0 && requiredStates.every((s) => s.status === 'COMPLETED');

    // Finalize end-of-mission holdout optional objectives (SQUAD_SURVIVAL / PROTECT_INTEGRITY)
    if (allRequiredComplete) {
      for (const st of this.states) {
        if (
          st.spec.optional &&
          st.status === 'IN_PROGRESS' &&
          (st.spec.kind === 'SQUAD_SURVIVAL' || st.spec.kind === 'PROTECT_INTEGRITY')
        ) {
          st.status = 'COMPLETED';
          newlyCompletedTitles.push(st.spec.title);
        }
      }
    }

    const optionalStates = this.states.filter((s) => s.spec.optional);
    const allOptionalComplete =
      optionalStates.length > 0 && optionalStates.every((s) => s.status === 'COMPLETED');

    return { allRequiredComplete, allOptionalComplete, newlyCompletedTitles };
  }
}
