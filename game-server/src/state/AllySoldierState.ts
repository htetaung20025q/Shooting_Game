import { Schema, type } from '@colyseus/schema';
import type { AllySoldierAiState, AllySoldierRole } from '../../../shared/multiplayerTypes.js';

export class AllySoldierState extends Schema {
  @type('string') public allyId = '';
  @type('string') public callsign = 'SOLDIER';
  @type('string') public role: AllySoldierRole = 'RIFLEMAN';
  @type('string') public aiState: AllySoldierAiState = 'FOLLOW';
  @type('float32') public x = 0;
  @type('float32') public y = 0;
  @type('float32') public z = 0;
  @type('float32') public yaw = 0;
  @type('uint16') public hp = 150;
  @type('uint16') public maxHp = 150;
  @type('string') public vehicleId = '';
  @type('int8') public seatIndex = -1;
  @type('boolean') public isFiring = false;
}
