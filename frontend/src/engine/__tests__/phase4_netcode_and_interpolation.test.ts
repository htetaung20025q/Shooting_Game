import { describe, expect, it } from 'vitest';
import type { ClientInputCommand } from '../../../../shared/multiplayerTypes';
import {
  buildLobbySnapshotFromSchema,
  EventDeduplicator,
  formatLobbySnapshotHash,
} from '../net/ColyseusMultiplayerManager';
import { ReconciliationBuffer } from '../net/ReconciliationBuffer';
import {
  RemoteInterpolationBuffer,
  type InterpolatedEntityPose,
} from '../net/RemoteInterpolationBuffer';
import { WeaponSystem } from '../weapons/WeaponSystem';

function makeCmd(seq: number, forward = true): ClientInputCommand {
  return {
    seq,
    dt: 1 / 30,
    forward,
    backward: false,
    left: false,
    right: false,
    analogX: 0,
    analogZ: 0,
    sprint: false,
    crouch: false,
    jump: false,
    ads: false,
    yaw: 0,
    pitch: 0,
    weaponSlot: 0,
  };
}

describe('Phase 4: Client Prediction Reconciliation, Interpolation Buffer, Weapon Sync & Audio Dedup', () => {
  it('reconciles prediction frames, prunes acknowledged inputs, and replays unacknowledged commands', () => {
    const buf = new ReconciliationBuffer(64);
    buf.pushFrame({ seq: 1, dt: 1 / 30, cmd: makeCmd(1), predictedX: 0, predictedY: 1, predictedZ: -0.2 });
    buf.pushFrame({ seq: 2, dt: 1 / 30, cmd: makeCmd(2), predictedX: 0, predictedY: 1, predictedZ: -0.4 });
    buf.pushFrame({ seq: 3, dt: 1 / 30, cmd: makeCmd(3), predictedX: 0, predictedY: 1, predictedZ: -0.6 });

    // Minor drift (0.05m <= 0.18m) requires no correction, and acks frame 1
    const okRes = buf.reconcile(1, 0, 1, -0.25, 0, 1, -0.6);
    expect(okRes.shouldCorrect).toBe(false);
    expect(buf.pendingCount).toBe(2);

    // Significant server correction on frame 2 -> replays unacked frame 3 (+0.2m forward along -Z)
    const mispredict = buf.reconcile(
      2,
      0,
      1,
      -2.2,
      0,
      1,
      -0.6,
      (x, y, z) => ({ x, y, z: z - 0.2 })
    );
    expect(mispredict.shouldCorrect).toBe(true);
    expect(mispredict.hardSnap).toBe(true);
    expect(mispredict.replayedCount).toBe(1);
    expect(mispredict.targetZ).toBeCloseTo(-2.4, 3);
    expect(buf.pendingCount).toBe(1);
  });

  it('interpolates remote positions, wraps yaw smoothly across +/-PI, and syncs weapon/stance state', () => {
    const interp = new RemoteInterpolationBuffer(100);
    interp.pushSnapshot({
      timestampMs: 1000,
      x: 0,
      y: 1,
      z: 0,
      yaw: Math.PI - 0.1,
      stance: 'STAND',
      alive: true,
      isReloading: false,
      weaponId: 'ma1_carbine',
    });
    interp.pushSnapshot({
      timestampMs: 1100,
      x: 10,
      y: 1,
      z: 0,
      yaw: -Math.PI + 0.1,
      stance: 'CROUCH',
      alive: true,
      isReloading: true,
      weaponId: 'awm_sniper',
    });

    const pose: InterpolatedEntityPose = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      horizontalSpeed: 0,
      crouched: false,
      sprinting: false,
      alive: true,
      reloading: false,
      weaponId: 'ma1_carbine',
    };

    // Sample at nowMs=1150 with bufferMs=100 -> renderTs = 1050 (exact midpoint alpha=0.5)
    const ok = interp.sampleInto(1150, pose);
    expect(ok).toBe(true);
    expect(pose.x).toBeCloseTo(5, 3);
    // Midpoint between (PI - 0.1) and (-PI + 0.1) shortest arc is +/-PI
    expect(Math.abs(Math.abs(pose.yaw) - Math.PI)).toBeLessThan(0.01);
    expect(pose.reloading).toBe(true);
    expect(pose.weaponId).toBe('awm_sniper');
  });

  it('deduplicates repeated network eventIds for audio/UI and syncs authoritative server ammo', () => {
    const dedup = new EventDeduplicator(8);
    expect(dedup.markAndCheckNew(101)).toBe(true);
    expect(dedup.markAndCheckNew(101)).toBe(false);
    expect(dedup.markAndCheckNew(102)).toBe(true);

    const weapons = new WeaponSystem('ma1_carbine', 'usp45_pistol', 'rpg7_launcher');
    weapons.syncAuthoritativeSlotState('ma1_carbine', 19, 140, false);
    expect(weapons.activeState.ammoInMag).toBe(19);
    expect(weapons.activeState.ammoReserve).toBe(140);
  });

  it('guards undefined schema fields before initial ROOM_STATE packet arrives', () => {
    const emptyInitialState = {};
    const snap = buildLobbySnapshotFromSchema(emptyInitialState, {
      colyseusRoomId: 'coly_123',
      dbRoomId: 'db_123',
      roomCode: 'ABCD-1234',
      selfPlayerId: 'player_1',
      selfPingMs: 0,
      lastError: null,
    });
    expect(snap.inRoom).toBe(true);
    expect(snap.countdownSec).toBe(0);
    expect(snap.matchTimerSec).toBeGreaterThan(0);
    expect(() => formatLobbySnapshotHash(snap)).not.toThrow();
    expect(formatLobbySnapshotHash(snap)).toContain('|0.0|');
  });
});
