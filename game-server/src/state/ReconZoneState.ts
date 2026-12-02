import { Schema, type } from '@colyseus/schema';

export class ReconZoneState extends Schema {
  @type('string') public zoneId = '';
  @type('string') public code = '';
  @type('string') public name = '';
  @type('string') public nameMm = '';
  @type('float32') public x = 0;
  @type('float32') public y = 0;
  @type('float32') public z = 0;
  @type('float32') public radiusMeters = 18;
  @type('float32') public scanProgress = 0;
  @type('boolean') public scanned = false;
  @type('boolean') public cleared = false;
}
