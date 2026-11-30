import type { MultiplayerMode } from '../../../shared/multiplayerTypes.js';
import { BaseGameRoom } from './BaseGameRoom.js';

export class DuelRoom extends BaseGameRoom {
  protected override get expectedMode(): MultiplayerMode {
    return 'DUEL_1V1';
  }
}
