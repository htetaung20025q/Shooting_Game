import { ArraySchema, MapSchema, Schema, type } from '@colyseus/schema';
import type {
  AllySquadOrder,
  DuelRuleset,
  MultiplayerMapId,
  MultiplayerMode,
  RoomLifecycleStatus,
  RoundPhase,
  ZombieCityPhase,
  ZombieMissionStyle,
} from '../../../shared/multiplayerTypes.js';
import { AllySoldierState } from './AllySoldierState.js';
import { CivilianState } from './CivilianState.js';
import { PlayerState } from './PlayerState.js';
import { ReconZoneState } from './ReconZoneState.js';
import { VehicleState } from './VehicleState.js';
import { ZombieState } from './ZombieState.js';

export class KillFeedEntrySchema extends Schema {
  @type('string') public id = '';
  @type('string') public killerCallsign = '';
  @type('string') public killerTeam = '';
  @type('string') public victimCallsign = '';
  @type('string') public victimTeam = '';
  @type('string') public weaponId = '';
  @type('boolean') public headshot = false;
  @type('uint32') public serverTick = 0;
}

export class GameState extends Schema {
  @type('string') public roomId = '';
  @type('string') public mode: MultiplayerMode = 'DUEL_1V1';
  @type('string') public ruleset: DuelRuleset = 'DEATHMATCH';
  @type('string') public mapId: MultiplayerMapId = 'sector_zero';
  @type('string') public mapVersion = '1.0.0';
  @type('string') public status: RoomLifecycleStatus = 'LOBBY';
  @type('string') public hostPlayerId = '';
  @type('uint8') public maxPlayers = 2;
  @type('uint16') public scoreLimit = 10;
  @type('uint16') public matchDurationSec = 480;
  @type('float32') public countdownSec = 0;
  @type('float32') public matchTimerSec = 480;
  @type('uint16') public tatmadawScore = 0;
  @type('uint16') public eaoScore = 0;
  @type('uint8') public roundNumber = 1;
  @type('string') public roundPhase: RoundPhase = 'ACTIVE';
  @type('float32') public roundPhaseTimerSec = 0;
  @type('boolean') public sidesSwitched = false;
  @type('string') public roundWinnerTeam = '';
  @type('string') public captureOwner = '';
  @type('string') public captureLeadingTeam = '';
  @type('float32') public captureProgress = 0;
  @type('boolean') public captureContested = false;

  // Zombie Outbreak City Liberation & Battalion Convoy state
  @type('uint8') public zombieCityStage = 1;
  @type('string') public zombieMissionStyle: ZombieMissionStyle = 'HOLDOUT_DEFENSE';
  @type('string') public zombiePhase: ZombieCityPhase = 'RECON';
  @type('uint8') public zombieWave = 1;
  @type('uint16') public zombieTotalInCity = 0;
  @type('uint16') public zombieKilledInCity = 0;
  @type('uint8') public civiliansSaved = 0;
  @type('uint8') public civiliansTotal = 0;
  @type('uint8') public reconCompleted = 0;
  @type('uint8') public reconTotal = 0;
  @type('uint8') public allySquadCount = 12;
  @type('string') public allySquadOrder: AllySquadOrder = 'FOLLOW';
  @type('uint8') public alliesAlive = 0;
  @type('uint8') public alliesSeated = 0;
  @type('uint16') public holdoutHp = 1000;
  @type('uint16') public holdoutMaxHp = 1000;
  @type('string') public liberatedCitiesCsv = '';

  @type('string') public winnerTeam = '';
  @type('string') public winnerPlayerId = '';
  @type('uint32') public serverTick = 0;

  @type({ map: PlayerState }) public players = new MapSchema<PlayerState>();
  @type({ map: VehicleState }) public vehicles = new MapSchema<VehicleState>();
  @type({ map: AllySoldierState }) public allySoldiers = new MapSchema<AllySoldierState>();
  @type({ map: ZombieState }) public zombies = new MapSchema<ZombieState>();
  @type({ map: CivilianState }) public civilians = new MapSchema<CivilianState>();
  @type({ map: ReconZoneState }) public reconZones = new MapSchema<ReconZoneState>();
  @type([KillFeedEntrySchema]) public killFeed = new ArraySchema<KillFeedEntrySchema>();
}
