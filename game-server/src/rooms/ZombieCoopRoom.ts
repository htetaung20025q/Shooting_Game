import type { MultiplayerMode } from '../../../shared/multiplayerTypes.js';
import { BaseGameRoom } from './BaseGameRoom.js';

export class ZombieCoopRoom extends BaseGameRoom {
  protected override get expectedMode(): MultiplayerMode {
    return 'ZOMBIE_COOP';
  }
}
