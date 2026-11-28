import {
  CampaignProgressDtoSchema,
  type CampaignProgressDto,
  type MissionCompletionRecordDto,
  type MissionDifficulty,
  type MissionId,
  type MissionRating,
  type PlayerProfileDto,
} from '../../contracts/game.contracts';
import { apiClient } from '../../services/apiClient';
import { CAMPAIGN_MISSIONS, getMissionDefinitionById } from './MissionDefinition';

const STORAGE_KEY = 'vanguard_campaign_progress_v1';

const DIFFICULTY_MULT: Record<MissionDifficulty, number> = {
  RECRUIT: 1.0,
  VETERAN: 1.25,
  ELITE: 1.55,
};

/**
 * Campaign Progression Tracker:
 * - Strictly enforces sequential mission unlocks based ONLY on verified completion records
 *   (Mission 1 unlocked initially; Mission N+1 unlocks ONLY when Mission N is completed).
 * - Syncs with FastAPI + SQLite when authenticated, and persists validated local records offline.
 */
export class MissionProgressTracker {
  private completedMap = new Map<MissionId, MissionCompletionRecordDto>();
  private unlockedSet = new Set<MissionId>(['op_01_river_outpost']);
  private readonly listeners = new Set<() => void>();
  public onProfileSynced: ((profile: PlayerProfileDto) => void) | null = null;

  public constructor() {
    this.loadFromLocalStorage();
  }

  public onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  private recomputeUnlockedChain(): void {
    this.unlockedSet.clear();
    for (const m of CAMPAIGN_MISSIONS) {
      if (
        m.prerequisiteMissionId === null ||
        this.completedMap.has(m.prerequisiteMissionId)
      ) {
        this.unlockedSet.add(m.id);
      }
    }
  }

  private loadFromLocalStorage(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this.recomputeUnlockedChain();
        return;
      }
      const parsed = CampaignProgressDtoSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        this.completedMap.clear();
        for (const rec of parsed.data.completed_missions) {
          this.completedMap.set(rec.mission_id, rec);
        }
      }
    } catch {
      // Ignore malformed storage
    }
    this.recomputeUnlockedChain();
  }

  private saveToLocalStorage(): void {
    try {
      const dto = this.getProgressSnapshot();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(dto));
    } catch {
      // Storage quota graceful fallback
    }
  }

  public resetProgressForTesting(): void {
    this.completedMap.clear();
    this.recomputeUnlockedChain();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    this.notify();
  }

  public isMissionUnlocked(missionId: MissionId): boolean {
    return this.unlockedSet.has(missionId);
  }

  public getCompletionRecord(missionId: MissionId): MissionCompletionRecordDto | null {
    return this.completedMap.get(missionId) ?? null;
  }

  public getProgressSnapshot(): CampaignProgressDto {
    const unlocked: MissionId[] = [];
    for (const m of CAMPAIGN_MISSIONS) {
      if (this.unlockedSet.has(m.id)) {
        unlocked.push(m.id);
      }
    }
    return {
      unlocked_missions: unlocked,
      completed_missions: Array.from(this.completedMap.values()),
    };
  }

  public async syncFromBackendIfAuthenticated(): Promise<void> {
    if (!apiClient.isAuthenticated) return;
    try {
      const remote = await apiClient.fetchCampaignProgress();
      for (const rec of remote.completed_missions) {
        this.completedMap.set(rec.mission_id, rec);
      }
      this.recomputeUnlockedChain();
      this.saveToLocalStorage();
      this.notify();
    } catch {
      // Offline fallback keeps local validated records
    }
  }

  public async recordMissionVictory(params: {
    readonly missionId: MissionId;
    readonly difficulty: MissionDifficulty;
    readonly durationSec: number;
    readonly kills: number;
    readonly headshots: number;
    readonly optionalCompleted: boolean;
    readonly squadSurvivedRatio: number;
  }): Promise<{
    readonly rating: MissionRating;
    readonly xpAwarded: number;
    readonly creditsAwarded: number;
    readonly newlyUnlockedMission: MissionId | null;
  }> {
    const def = getMissionDefinitionById(params.missionId);
    const prevUnlocked = new Set(this.unlockedSet);

    if (apiClient.isAuthenticated) {
      try {
        const res = await apiClient.completeMission({
          mission_id: params.missionId,
          difficulty: params.difficulty,
          duration_sec: Math.max(1, params.durationSec),
          kills: params.kills,
          headshots: params.headshots,
          optional_completed: params.optionalCompleted,
          squad_survived_ratio: params.squadSurvivedRatio,
        });
        this.completedMap.clear();
        for (const rec of res.progress.completed_missions) {
          this.completedMap.set(rec.mission_id, rec);
        }
        this.recomputeUnlockedChain();
        this.saveToLocalStorage();
        this.onProfileSynced?.(res.profile);
        this.notify();
        return {
          rating: res.rating,
          xpAwarded: res.xp_awarded,
          creditsAwarded: res.credits_awarded,
          newlyUnlockedMission: res.newly_unlocked_mission,
        };
      } catch {
        // Fall back to deterministic local persistence if network drops mid-mission
      }
    }

    // Deterministic Local Rating & Progression Calculation
    let pts = 0;
    if (params.durationSec <= def.rewards.parDurationSec) pts += 2;
    else if (params.durationSec <= def.rewards.parDurationSec * 1.45) pts += 1;
    if (params.optionalCompleted) pts += 2;
    if (params.squadSurvivedRatio >= 0.99) pts += 1;

    const rating: MissionRating =
      pts >= 4 ? 'S' : pts >= 3 ? 'A' : pts >= 1 ? 'B' : 'C';
    const mult = DIFFICULTY_MULT[params.difficulty];
    const xpAwarded = Math.round((def.rewards.baseXp + params.kills * 15) * mult);
    const creditsAwarded = Math.round(
      (def.rewards.baseCredits +
        (params.optionalCompleted ? def.rewards.optionalBonusCredits : 0)) *
        mult
    );

    const existing = this.completedMap.get(params.missionId);
    const rankOrder: Record<MissionRating, number> = { S: 4, A: 3, B: 2, C: 1 };
    const diffOrder: Record<MissionDifficulty, number> = {
      ELITE: 3,
      VETERAN: 2,
      RECRUIT: 1,
    };

    const durInt = Math.max(1, Math.round(params.durationSec));
    const updated: MissionCompletionRecordDto = existing
      ? {
          mission_id: params.missionId,
          difficulty:
            diffOrder[params.difficulty] >= diffOrder[existing.difficulty]
              ? params.difficulty
              : existing.difficulty,
          rating:
            rankOrder[rating] >= rankOrder[existing.rating] ? rating : existing.rating,
          best_duration_sec: Math.min(existing.best_duration_sec, durInt),
          kills: Math.max(existing.kills, params.kills),
          optional_completed: existing.optional_completed || params.optionalCompleted,
          completions_count: existing.completions_count + 1,
        }
      : {
          mission_id: params.missionId,
          difficulty: params.difficulty,
          rating,
          best_duration_sec: durInt,
          kills: params.kills,
          optional_completed: params.optionalCompleted,
          completions_count: 1,
        };

    this.completedMap.set(params.missionId, updated);
    this.recomputeUnlockedChain();
    this.saveToLocalStorage();

    let newlyUnlockedMission: MissionId | null = null;
    for (const m of CAMPAIGN_MISSIONS) {
      if (this.unlockedSet.has(m.id) && !prevUnlocked.has(m.id)) {
        newlyUnlockedMission = m.id;
        break;
      }
    }

    this.notify();
    return { rating, xpAwarded, creditsAwarded, newlyUnlockedMission };
  }
}
