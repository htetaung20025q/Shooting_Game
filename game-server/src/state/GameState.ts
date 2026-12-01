import { ArraySchema, MapSchema, Schema, type } from '@colyseus/schema';
import type {
  MultiplayerMapId,
  MultiplayerMode,
  RoomLifecycleStatus,
} from '../../../shared/multiplayerTypes.js';
import { PlayerState } from './PlayerState.js';
import { VehicleState } from './VehicleState.js';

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
  @type('string') public mapId: MultiplayerMapId = 'sector_zero';
  @type('string') public status: RoomLifecycleStatus = 'LOBBY';
  @type('string') public hostPlayerId = '';
  @type('uint8') public maxPlayers = 2;
  @type('uint16') public scoreLimit = 10;
  @type('uint16') public matchDurationSec = 480;
  @type('float32') public countdownSec = 0;
  @type('float32') public matchTimerSec = 480;
  @type('uint16') public tatmadawScore = 0;
  @type('uint16') public eaoScore = 0;
  @type('string') public winnerTeam = '';
  @type('string') public winnerPlayerId = '';
  @type('uint32') public serverTick = 0;

  @type({ map: PlayerState }) public players = new MapSchema<PlayerState>();
  @type({ map: VehicleState }) public vehicles = new MapSchema<VehicleState>();
  @type([KillFeedEntrySchema]) public killFeed = new ArraySchema<KillFeedEntrySchema>();
}
