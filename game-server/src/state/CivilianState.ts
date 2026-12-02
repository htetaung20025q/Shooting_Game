import { Schema, type } from '@colyseus/schema';
import type { CivilianAiState } from '../../../shared/multiplayerTypes.js';

export class CivilianState extends Schema {
  @type('string') public civilianId = '';
  @type('string') public name = '';
  @type('string') public nameMm = '';
  @type('string') public districtId = '';
  @type('string') public aiState: CivilianAiState = 'SHELTERING';
  @type('float32') public x = 0;
  @type('float32') public y = 0;
  @type('float32') public z = 0;
  @type('float32') public yaw = 0;
  @type('uint8') public hp = 100;
  @type('uint8') public maxHp = 100;
  @type('string') public escortPlayerId = '';
}
