import { ArraySchema, Schema, type } from '@colyseus/schema';
import type { SharedVehicleTypeId, TeamSide } from '../../../shared/multiplayerTypes.js';

export class VehicleState extends Schema {
  @type('string') public vehicleId = '';
  @type('string') public typeId: SharedVehicleTypeId = 'military_truck';
  @type('string') public initialTeam: TeamSide = 'TATMADAW';
  @type('string') public occupyingTeam: '' | TeamSide = '';

  @type('float32') public x = 0;
  @type('float32') public y = 0;
  @type('float32') public z = 0;
  @type('float32') public yaw = 0;
  @type('float32') public pitchRad = 0;
  @type('float32') public rollRad = 0;
  @type('float32') public speedMps = 0;
  @type('float32') public rotorRpm = 0;
  @type('float32') public turretYaw = 0;
  @type('float32') public cannonPitch = 0;

  @type('uint16') public hp = 1000;
  @type('uint16') public maxHp = 1000;
  @type('boolean') public destroyed = false;
  @type('float32') public respawnTimerSec = 0;
  @type('float32') public cannonCooldownSec = 0;

  @type('string') public driverPlayerId = '';
  @type(['string']) public occupantIds = new ArraySchema<string>();
}
