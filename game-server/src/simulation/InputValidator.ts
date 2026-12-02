import { z } from 'zod';
import { clampNumber } from '../../../shared/terrainMath.js';
import type {
  ClientFireCommand,
  ClientInputCommand,
  ClientReloadCommand,
  ClientTankFireCommand,
  ClientVehicleDriveCommand,
  ClientVehicleInteractCommand,
} from '../../../shared/multiplayerTypes.js';
import { ALL_SHARED_WEAPON_IDS, type SharedWeaponId } from '../../../shared/weaponSpecs.js';

const WeaponIdEnum = z.enum(ALL_SHARED_WEAPON_IDS as [SharedWeaponId, ...SharedWeaponId[]]);

const InputCommandSchema = z.object({
  seq: z.number().int().min(1).max(2_000_000_000),
  dt: z.number().finite().min(0.001).max(0.25),
  forward: z.boolean(),
  backward: z.boolean(),
  left: z.boolean(),
  right: z.boolean(),
  analogX: z.number().finite().min(-1.5).max(1.5).default(0),
  analogZ: z.number().finite().min(-1.5).max(1.5).default(0),
  sprint: z.boolean(),
  crouch: z.boolean(),
  prone: z.boolean().optional(),
  jump: z.boolean(),
  ads: z.boolean(),
  yaw: z.number().finite().min(-1000).max(1000),
  pitch: z.number().finite().min(-Math.PI).max(Math.PI),
  weaponSlot: z.union([z.literal(0), z.literal(1), z.literal(2)]),
});

const FireCommandSchema = z.object({
  seq: z.number().int().min(0).max(2_000_000_000),
  shotId: z.string().min(4).max(64),
  yaw: z.number().finite().min(-1000).max(1000),
  pitch: z.number().finite().min(-Math.PI).max(Math.PI),
  ads: z.boolean(),
  weaponId: WeaponIdEnum,
  interpDelayMs: z.number().finite().min(0).max(160).optional(),
});

const ReloadCommandSchema = z.object({
  weaponId: WeaponIdEnum,
});

const LoadoutUpdateSchema = z.object({
  primaryId: WeaponIdEnum,
  secondaryId: WeaponIdEnum,
  heavyId: WeaponIdEnum,
});

const VehicleInteractSchema = z.object({
  vehicleId: z.string().min(1).max(64).optional(),
});

const VehicleDriveSchema = z.object({
  seq: z.number().int().min(0).max(2_000_000_000),
  dt: z.number().finite().min(0.001).max(0.25),
  throttle: z.number().finite().min(-1.5).max(1.5),
  steer: z.number().finite().min(-1.5).max(1.5),
  strafe: z.number().finite().min(-1.5).max(1.5).optional(),
  ascend: z.boolean().optional(),
  descend: z.boolean().optional(),
  boost: z.boolean().optional(),
  handbrake: z.boolean(),
  turretYaw: z.number().finite().min(-1000).max(1000),
  cannonPitch: z.number().finite().min(-Math.PI).max(Math.PI),
});

const TankFireSchema = z.object({
  shotId: z.string().min(4).max(64),
  turretYaw: z.number().finite().min(-1000).max(1000),
  cannonPitch: z.number().finite().min(-Math.PI).max(Math.PI),
});

const ArtilleryFireSchema = z.object({
  strikeId: z.string().min(4).max(64),
  targetX: z.number().finite().min(-2500).max(2500),
  targetZ: z.number().finite().min(-2500).max(2500),
});

export class InputValidator {
  public validateMoveInput(raw: unknown, lastSeq: number): {
    ok: true;
    cmd: ClientInputCommand;
  } | {
    ok: false;
    reason: 'MALFORMED' | 'DUPLICATE_OR_STALE_SEQ';
  } {
    const parsed = InputCommandSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, reason: 'MALFORMED' };
    }

    const d = parsed.data;
    if (d.seq <= lastSeq) {
      return { ok: false, reason: 'DUPLICATE_OR_STALE_SEQ' };
    }

    return {
      ok: true,
      cmd: {
        seq: d.seq,
        dt: clampNumber(d.dt, 0.004, 0.08),
        forward: d.forward,
        backward: d.backward,
        left: d.left,
        right: d.right,
        analogX: clampNumber(d.analogX, -1, 1),
        analogZ: clampNumber(d.analogZ, -1, 1),
        sprint: d.sprint,
        crouch: d.crouch,
        prone: d.prone ?? false,
        jump: d.jump,
        ads: d.ads,
        yaw: d.yaw,
        pitch: clampNumber(d.pitch, -Math.PI * 0.485, Math.PI * 0.485),
        weaponSlot: d.weaponSlot,
      },
    };
  }

  public validateFireCommand(raw: unknown): { ok: true; cmd: ClientFireCommand } | { ok: false } {
    const parsed = FireCommandSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    return {
      ok: true,
      cmd: {
        ...parsed.data,
        pitch: clampNumber(parsed.data.pitch, -Math.PI * 0.485, Math.PI * 0.485),
      },
    };
  }

  public validateReloadCommand(raw: unknown): { ok: true; cmd: ClientReloadCommand } | { ok: false } {
    const parsed = ReloadCommandSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    return { ok: true, cmd: parsed.data };
  }

  public validateLoadoutUpdate(raw: unknown): {
    ok: true;
    primaryId: SharedWeaponId;
    secondaryId: SharedWeaponId;
    heavyId: SharedWeaponId;
  } | { ok: false } {
    const parsed = LoadoutUpdateSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    return { ok: true, ...parsed.data };
  }

  public validateVehicleInteract(
    raw: unknown
  ): { ok: true; cmd: ClientVehicleInteractCommand } | { ok: false } {
    const parsed = VehicleInteractSchema.safeParse(raw ?? {});
    if (!parsed.success) return { ok: false };
    return { ok: true, cmd: parsed.data };
  }

  public validateVehicleDrive(
    raw: unknown
  ): { ok: true; cmd: ClientVehicleDriveCommand } | { ok: false } {
    const parsed = VehicleDriveSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    const d = parsed.data;
    return {
      ok: true,
      cmd: {
        seq: d.seq,
        dt: clampNumber(d.dt, 0.004, 0.08),
        throttle: clampNumber(d.throttle, -1, 1),
        steer: clampNumber(d.steer, -1, 1),
        strafe: clampNumber(d.strafe ?? 0, -1, 1),
        ascend: Boolean(d.ascend),
        descend: Boolean(d.descend),
        boost: Boolean(d.boost),
        handbrake: d.handbrake,
        turretYaw: d.turretYaw,
        cannonPitch: clampNumber(d.cannonPitch, -0.95, 0.48),
      },
    };
  }

  public validateTankFire(
    raw: unknown
  ): { ok: true; cmd: ClientTankFireCommand } | { ok: false } {
    const parsed = TankFireSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    return {
      ok: true,
      cmd: {
        shotId: parsed.data.shotId,
        turretYaw: parsed.data.turretYaw,
        cannonPitch: clampNumber(parsed.data.cannonPitch, -0.95, 0.48),
      },
    };
  }

  public validateArtilleryFire(
    raw: unknown
  ): { ok: true; cmd: { readonly strikeId: string; readonly targetX: number; readonly targetZ: number } } | { ok: false } {
    const parsed = ArtilleryFireSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    return {
      ok: true,
      cmd: {
        strikeId: parsed.data.strikeId,
        targetX: parsed.data.targetX,
        targetZ: parsed.data.targetZ,
      },
    };
  }
}
