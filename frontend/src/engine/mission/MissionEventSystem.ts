import type {
  AIAlertState,
  FactionId,
  SoldierRole,
  SquadCommand,
} from '../../contracts/game.contracts';

export interface MissionEventMap {
  HOSTILE_SHOT_FIRED: {
    readonly origin: readonly [number, number, number];
    readonly soundRadius: number;
    readonly shooterFaction: FactionId;
  };
  EXPLOSION_DETONATED: {
    readonly origin: readonly [number, number, number];
    readonly radius: number;
    readonly attackerFaction: FactionId;
  };
  AI_STATE_CHANGED: {
    readonly unitId: string;
    readonly callsign: string;
    readonly prevState: AIAlertState;
    readonly nextState: AIAlertState;
    readonly position: readonly [number, number, number];
  };
  AI_RADIO_BROADCAST: {
    readonly senderId: string;
    readonly faction: FactionId;
    readonly targetPos: readonly [number, number, number];
    readonly radioRadius: number;
  };
  ENEMY_DEFEATED: {
    readonly unitId: string;
    readonly callsign: string;
    readonly role: SoldierRole;
    readonly position: readonly [number, number, number];
    readonly sectorTag?: string;
    readonly byExplosion: boolean;
  };
  PROP_DESTROYED: {
    readonly propId: string;
    readonly modelPath: string;
    readonly position: readonly [number, number, number];
  };
  CAPTURE_ZONE_UPDATED: {
    readonly zoneId: string;
    readonly name: string;
    readonly progress: number;
    readonly isContested: boolean;
    readonly owner: 'ENEMY' | 'NEUTRAL' | 'ALLY';
    readonly enemyCount: number;
    readonly allyCount: number;
    readonly completed: boolean;
  };
  CAPTURE_ZONE_COMPLETED: {
    readonly zoneId: string;
    readonly name: string;
  };
  SQUAD_ORDER_CHANGED: {
    readonly command: SquadCommand;
  };
  SQUAD_MEMBER_DOWN: {
    readonly memberId: string;
    readonly callsign: string;
  };
  NPC_RESCUED: {
    readonly npcId: string;
    readonly name: string;
  };
  NPC_EXTRACTED: {
    readonly npcId: string;
    readonly name: string;
    readonly hpPct: number;
  };
  NPC_KIA: {
    readonly npcId: string;
    readonly name: string;
  };
  DEFENSE_TARGET_DAMAGED: {
    readonly hp: number;
    readonly maxHp: number;
  };
  WAVE_STARTED: {
    readonly waveIndex: number;
    readonly totalWaves: number;
  };
  WAVE_CLEARED: {
    readonly waveIndex: number;
    readonly totalWaves: number;
  };
  MISSION_NOTIFICATION: {
    readonly title: string;
    readonly subtitle?: string;
    readonly tone: 'info' | 'warning' | 'danger' | 'success';
  };
}

export type MissionEventType = keyof MissionEventMap;
type Listener<K extends MissionEventType> = (payload: MissionEventMap[K]) => void;

/**
 * Decoupled, strongly-typed Mission Event Bus.
 * Keeps AI, Objectives, Capture Zones, Squads, NPCs, and UI strictly separated.
 */
export class MissionEventSystem {
  private readonly handlers = new Map<MissionEventType, Set<(payload: never) => void>>();

  public on<K extends MissionEventType>(type: K, listener: Listener<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    const castFn = listener as unknown as (payload: never) => void;
    set.add(castFn);
    return () => {
      set?.delete(castFn);
    };
  }

  public emit<K extends MissionEventType>(type: K, payload: MissionEventMap[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) {
      (fn as unknown as Listener<K>)(payload);
    }
  }

  public clearAllListeners(): void {
    this.handlers.clear();
  }
}
