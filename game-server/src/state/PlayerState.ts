import { Schema, type } from '@colyseus/schema';
import { HEAL_CONSTANTS, type PlayerStance, type TeamSide } from '../../../shared/multiplayerTypes.js';
import type { SharedWeaponId } from '../../../shared/weaponSpecs.js';

export class PlayerState extends Schema {
  @type('string') public playerId = '';
  @type('string') public sessionId = '';
  @type('string') public callsign = 'OPERATOR';
  @type('string') public team: TeamSide = 'EAO';
  @type('boolean') public isHost = false;
  @type('boolean') public isBot = false;
  @type('boolean') public ready = false;
  @type('boolean') public connected = true;
  @type('boolean') public alive = true;

  // Spatial transform & locomotion state (authoritative, float32 delta-compressed)
  @type('float32') public x = 0;
  @type('float32') public y = 0;
  @type('float32') public z = 0;
  @type('float32') public vx = 0;
  @type('float32') public vy = 0;
  @type('float32') public vz = 0;
  @type('float32') public yaw = 0;
  @type('float32') public pitch = 0;
  @type('string') public stance: PlayerStance = 'STAND';

  // Combat & weapon state
  @type('uint8') public hp = 100;
  @type('uint8') public maxHp = 100;
  @type('uint8') public activeSlot = 0;
  @type('string') public activeWeaponId: SharedWeaponId = 'ma1_carbine';
  @type('uint16') public ammoInMag = 35;
  @type('uint16') public ammoReserve = 175;
  @type('boolean') public isReloading = false;
  @type('uint8') public medkits: number = HEAL_CONSTANTS.STARTING_MEDKITS;
  @type('boolean') public isHealing = false;
  @type('float32') public healProgress = 0;
  @type('string') public vehicleId = '';
  @type('int8') public seatIndex = -1;
  @type('float32') public spawnProtectSec = 0;
  @type('float32') public respawnTimerSec = 0;

  // Match scorecard
  @type('uint8') public roundWins = 0;
  @type('uint32') public roundDamageDealt = 0;
  @type('uint16') public kills = 0;
  @type('uint16') public deaths = 0;
  @type('uint16') public headshots = 0;
  @type('uint32') public damageDealt = 0;
  @type('int32') public score = 0;
  @type('uint32') public lastAckSeq = 0;
  @type('uint16') public pingMs = 0;
}
