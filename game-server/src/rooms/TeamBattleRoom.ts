import type { MultiplayerMode } from '../../../shared/multiplayerTypes.js';
import { BaseGameRoom } from './BaseGameRoom.js';

export class TeamBattleRoom extends BaseGameRoom {
  protected override get expectedMode(): MultiplayerMode {
    return 'TEAM_5V5';
  }
}
