import {
  SIMULATION_CONSTANTS,
  type MultiplayerMode,
  type TeamSide,
} from '../../../shared/multiplayerTypes.js';

export interface TeamCountSnapshot {
  readonly tatmadaw: number;
  readonly eao: number;
}

export class TeamBalancer {
  public static getMaxPerTeam(mode: MultiplayerMode): number {
    if (mode === 'DUEL_1V1') return 1;
    if (mode === 'ZOMBIE_COOP') return SIMULATION_CONSTANTS.ZOMBIE_COOP_MAX_PLAYERS;
    return SIMULATION_CONSTANTS.TEAM_MAX_PER_SIDE;
  }

  public static getMaxTotalPlayers(mode: MultiplayerMode): number {
    if (mode === 'DUEL_1V1') return SIMULATION_CONSTANTS.DUEL_MAX_PLAYERS;
    if (mode === 'ZOMBIE_COOP') return SIMULATION_CONSTANTS.ZOMBIE_COOP_MAX_PLAYERS;
    return SIMULATION_CONSTANTS.TEAM_BATTLE_MAX_PLAYERS;
  }

  public static pickInitialTeam(
    mode: MultiplayerMode,
    counts: TeamCountSnapshot,
    preferred?: TeamSide
  ): TeamSide | null {
    const maxPerTeam = TeamBalancer.getMaxPerTeam(mode);
    const total = counts.tatmadaw + counts.eao;
    if (total >= TeamBalancer.getMaxTotalPlayers(mode)) {
      return null;
    }

    if (mode === 'ZOMBIE_COOP') {
      return counts.tatmadaw < maxPerTeam ? 'TATMADAW' : null;
    }

    if (preferred === 'TATMADAW' && counts.tatmadaw < maxPerTeam) {
      return 'TATMADAW';
    }
    if (preferred === 'EAO' && counts.eao < maxPerTeam) {
      return 'EAO';
    }

    if (counts.tatmadaw <= counts.eao && counts.tatmadaw < maxPerTeam) {
      return 'TATMADAW';
    }
    if (counts.eao < maxPerTeam) {
      return 'EAO';
    }
    if (counts.tatmadaw < maxPerTeam) {
      return 'TATMADAW';
    }
    return null;
  }

  public static canSwitchTeam(
    mode: MultiplayerMode,
    currentTeam: TeamSide,
    targetTeam: TeamSide,
    counts: TeamCountSnapshot
  ): boolean {
    if (mode === 'ZOMBIE_COOP') return false;
    if (currentTeam === targetTeam) return false;
    const maxPerTeam = TeamBalancer.getMaxPerTeam(mode);
    return targetTeam === 'TATMADAW' ? counts.tatmadaw < maxPerTeam : counts.eao < maxPerTeam;
  }

  public static validateStartBalance(
    mode: MultiplayerMode,
    counts: TeamCountSnapshot
  ): { ok: true } | { ok: false; reason: string } {
    if (mode === 'ZOMBIE_COOP') {
      if (counts.tatmadaw < 1) {
        return { ok: false, reason: 'Zombie Outbreak requires at least 1 survivor to deploy' };
      }
      return { ok: true };
    }

    if (mode === 'DUEL_1V1') {
      if (counts.tatmadaw !== 1 || counts.eao !== 1) {
        return { ok: false, reason: '1v1 Duel requires exactly 2 players (1 per side) to start' };
      }
      return { ok: true };
    }

    if (counts.tatmadaw === 0 || counts.eao === 0) {
      return {
        ok: false,
        reason: 'Team Battle requires at least 1 player on each team before starting',
      };
    }
    return { ok: true };
  }
}
