import { Schema, type } from '@colyseus/schema';
import type { ZombieAiState, ZombieArchetypeId } from '../../../shared/multiplayerTypes.js';

export class ZombieState extends Schema {
  @type('string') public zombieId = '';
  @type('string') public archetype: ZombieArchetypeId = 'WALKER';
  @type('string') public aiState: ZombieAiState = 'PATROL';
  @type('string') public districtId = '';
  @type('uint8') public wave = 1;
  @type('float32') public x = 0;
  @type('float32') public y = 0;
  @type('float32') public z = 0;
  @type('float32') public yaw = 0;
  @type('uint16') public hp = 110;
  @type('uint16') public maxHp = 110;
  @type('float32') public speedMps = 0;
}
