import { buildMapServerColliders, type ColliderBoxSpec } from '../../../shared/mapLayout.js';
import {
  clampNumber,
  getMapBoundsHalfX,
  getMapBoundsHalfZ,
  sampleMapTerrainHeight,
  sampleMapWalkableHeight,
} from '../../../shared/terrainMath.js';
import {
  SHARED_VEHICLE_SPECS,
  SIMULATION_CONSTANTS,
  type ClientInputCommand,
  type MultiplayerMapId,
} from '../../../shared/multiplayerTypes.js';
import type { PlayerState } from '../state/PlayerState.js';
import type { VehicleState } from '../state/VehicleState.js';

interface RuntimeMoveState {
  grounded: boolean;
  stamina: number;
  coyoteTimer: number;
}

/**
 * Authoritative 30 Hz kinematic player movement simulation mirroring `FPSController.ts`
 * speeds, gravity, stance heights, terrain/bridge surfaces, and map-specific static box colliders.
 */
export class MovementSystem {
  private mapId: MultiplayerMapId = 'sector_zero';
  private colliders: readonly ColliderBoxSpec[] = buildMapServerColliders('sector_zero');
  private readonly runtime = new Map<string, RuntimeMoveState>();

  public setMapId(mapId: MultiplayerMapId): void {
    if (this.mapId === mapId) return;
    this.mapId = mapId;
    this.colliders = buildMapServerColliders(mapId);
  }

  public getMapId(): MultiplayerMapId {
    return this.mapId;
  }

  public getWorldColliders(): readonly ColliderBoxSpec[] {
    return this.colliders;
  }

  public initPlayer(playerId: string): void {
    this.runtime.set(playerId, { grounded: true, stamina: 100, coyoteTimer: 0.1 });
  }

  public clearPlayer(playerId: string): void {
    this.runtime.delete(playerId);
  }

  public clearAll(): void {
    this.runtime.clear();
  }

  public stepPlayerInput(
    player: PlayerState,
    cmd: ClientInputCommand,
    weaponMoveSpeedMult: number,
    vehicles?: Iterable<VehicleState>
  ): void {
    if (!player.alive) return;

    let rt = this.runtime.get(player.playerId);
    if (!rt) {
      rt = { grounded: true, stamina: 100, coyoteTimer: 0.1 };
      this.runtime.set(player.playerId, rt);
    }

    const dt = cmd.dt;
    player.yaw = cmd.yaw;
    player.pitch = cmd.pitch;

    // 1. Combined Digital + Analog wish direction in XZ (matches Three.js yaw rotation)
    const digitalZ = (cmd.backward ? 1 : 0) - (cmd.forward ? 1 : 0);
    const digitalX = (cmd.right ? 1 : 0) - (cmd.left ? 1 : 0);
    const rawX = clampNumber(digitalX + cmd.analogX, -1, 1);
    const rawZ = clampNumber(digitalZ + cmd.analogZ, -1, 1);
    const analogMag = Math.min(1, Math.hypot(rawX, rawZ));

    let wishX = 0;
    let wishZ = 0;
    if (analogMag > 0.001) {
      const nx = rawX / analogMag;
      const nz = rawZ / analogMag;
      const cos = Math.cos(cmd.yaw);
      const sin = Math.sin(cmd.yaw);
      wishX = nx * cos + nz * sin;
      wishZ = -nx * sin + nz * cos;
    }

    const prevStance = player.stance;
    const rawWantsProne = Boolean(cmd.prone);
    const wantsCrouchRaw = cmd.crouch && !rawWantsProne;
    const desiredHeight = rawWantsProne
      ? SIMULATION_CONSTANTS.PLAYER_PRONE_HEIGHT
      : wantsCrouchRaw
        ? SIMULATION_CONSTANTS.PLAYER_CROUCH_HEIGHT
        : SIMULATION_CONSTANTS.PLAYER_STAND_HEIGHT;
    const currentHeight =
      prevStance === 'PRONE'
        ? SIMULATION_CONSTANTS.PLAYER_PRONE_HEIGHT
        : prevStance === 'CROUCH'
          ? SIMULATION_CONSTANTS.PLAYER_CROUCH_HEIGHT
          : SIMULATION_CONSTANTS.PLAYER_STAND_HEIGHT;

    let wantsProne = rawWantsProne;
    let wantsCrouch = wantsCrouchRaw;
    if (desiredHeight > currentHeight + 0.05) {
      if (!this.hasOverheadClearance(player.x, player.y, player.z, desiredHeight)) {
        if (
          prevStance === 'PRONE' &&
          this.hasOverheadClearance(player.x, player.y, player.z, SIMULATION_CONSTANTS.PLAYER_CROUCH_HEIGHT)
        ) {
          wantsProne = false;
          wantsCrouch = true;
        } else if (prevStance === 'PRONE') {
          wantsProne = true;
          wantsCrouch = false;
        } else {
          wantsProne = false;
          wantsCrouch = true;
        }
      }
    }

    const forwardReq = cmd.forward || cmd.analogZ < -0.25;
    const touchAutoSprint = cmd.analogZ <= -0.82 && Math.abs(cmd.analogX) < 0.65;
    const canSprint =
      (cmd.sprint || touchAutoSprint) &&
      !wantsCrouch &&
      !wantsProne &&
      !cmd.ads &&
      forwardReq &&
      rt.stamina > 6;

    let maxSpeed = SIMULATION_CONSTANTS.SPEED_STAND * weaponMoveSpeedMult;
    if (wantsProne) {
      player.stance = 'PRONE';
      maxSpeed = SIMULATION_CONSTANTS.SPEED_PRONE * weaponMoveSpeedMult * Math.max(0.35, analogMag);
      rt.stamina = Math.min(100, rt.stamina + 28 * dt);
    } else if (wantsCrouch) {
      player.stance = 'CROUCH';
      maxSpeed = SIMULATION_CONSTANTS.SPEED_CROUCH * weaponMoveSpeedMult * Math.max(0.35, analogMag);
      rt.stamina = Math.min(100, rt.stamina + 24 * dt);
    } else if (canSprint && (wishX * wishX + wishZ * wishZ) > 0.1) {
      player.stance = 'SPRINT';
      maxSpeed = SIMULATION_CONSTANTS.SPEED_SPRINT * weaponMoveSpeedMult;
      rt.stamina = Math.max(0, rt.stamina - 22 * dt);
    } else {
      player.stance = 'STAND';
      if (cmd.ads) maxSpeed *= SIMULATION_CONSTANTS.SPEED_ADS_MULT;
      if (analogMag > 0.02 && analogMag < 0.98) {
        maxSpeed *= Math.max(0.28, analogMag);
      }
      rt.stamina = Math.min(100, rt.stamina + 18 * dt);
    }

    // 2. Horizontal acceleration & friction
    let vx = player.vx;
    let vz = player.vz;
    const hSpeed = Math.hypot(vx, vz);
    if (rt.grounded) {
      if (hSpeed > 0.001) {
        const drop = Math.max(hSpeed, 2.2) * SIMULATION_CONSTANTS.GROUND_FRICTION * dt;
        const factor = Math.max(0, hSpeed - drop) / hSpeed;
        vx *= factor;
        vz *= factor;
      }
      vx += wishX * maxSpeed * SIMULATION_CONSTANTS.GROUND_ACCEL * dt;
      vz += wishZ * maxSpeed * SIMULATION_CONSTANTS.GROUND_ACCEL * dt;
      const newSpeed = Math.hypot(vx, vz);
      if (newSpeed > maxSpeed && newSpeed > 0) {
        const s = maxSpeed / newSpeed;
        vx *= s;
        vz *= s;
      }
    } else {
      vx += wishX * maxSpeed * SIMULATION_CONSTANTS.AIR_ACCEL * dt;
      vz += wishZ * maxSpeed * SIMULATION_CONSTANTS.AIR_ACCEL * dt;
      const newSpeed = Math.hypot(vx, vz);
      const airCap = maxSpeed * 1.08;
      if (newSpeed > airCap && newSpeed > 0) {
        const s = airCap / newSpeed;
        vx *= s;
        vz *= s;
      }
    }

    // 3. Gravity & Coyote Jump
    let vy = player.vy;
    if (rt.grounded) {
      rt.coyoteTimer = 0.1;
      if (vy < 0) vy = -1.5;
    } else {
      rt.coyoteTimer = Math.max(0, rt.coyoteTimer - dt);
      vy = Math.max(-36, vy - SIMULATION_CONSTANTS.GRAVITY * dt);
    }

    if (cmd.jump && rt.coyoteTimer > 0 && !wantsCrouch && !wantsProne) {
      vy = SIMULATION_CONSTANTS.JUMP_VELOCITY;
      rt.coyoteTimer = 0;
      rt.grounded = false;
    }

    // 4. Integrate & Resolve World Colliders + Rectangular Map Bounds
    const boundsHalfX = getMapBoundsHalfX(this.mapId);
    const boundsHalfZ = getMapBoundsHalfZ(this.mapId);
    let nextX = clampNumber(player.x + vx * dt, -boundsHalfX, boundsHalfX);
    let nextZ = clampNumber(player.z + vz * dt, -boundsHalfZ, boundsHalfZ);
    let nextY = player.y + vy * dt;

    const playerHeight = wantsProne
      ? SIMULATION_CONSTANTS.PLAYER_PRONE_HEIGHT
      : wantsCrouch
        ? SIMULATION_CONSTANTS.PLAYER_CROUCH_HEIGHT
        : SIMULATION_CONSTANTS.PLAYER_STAND_HEIGHT;
    const radius = SIMULATION_CONSTANTS.PLAYER_CAPSULE_RADIUS;

    let floorY = Math.max(
      sampleMapTerrainHeight(this.mapId, nextX, nextZ),
      sampleMapWalkableHeight(this.mapId, nextX, nextZ)
    );

    const resolveBoxObstacle = (
      cx: number,
      cy: number,
      cz: number,
      hx: number,
      hy: number,
      hz: number,
      rotY: number
    ): void => {
      const topY = cy + hy;
      const botY = cy - hy;
      const playerTop = nextY + playerHeight;

      // Transform player position into box local XZ frame
      const dx = nextX - cx;
      const dz = nextZ - cz;
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;

      const ex = hx + radius;
      const ez = hz + radius;

      if (Math.abs(localX) < ex && Math.abs(localZ) < ez) {
        // Check if standing atop elevated structure/bridge/vehicle hood within autostep height (0.46m)
        if (player.y >= topY - 0.46 && vy <= 0.5) {
          if (topY > floorY) floorY = topY;
          return;
        }
        // Check horizontal push-out if vertically overlapping
        if (playerTop > botY + 0.05 && nextY < topY - 0.05) {
          const penX = ex - Math.abs(localX);
          const penZ = ez - Math.abs(localZ);
          let pushLocalX = 0;
          let pushLocalZ = 0;
          if (penX < penZ) {
            pushLocalX = localX >= 0 ? penX : -penX;
          } else {
            pushLocalZ = localZ >= 0 ? penZ : -penZ;
          }
          nextX = clampNumber(
            nextX + pushLocalX * cos + pushLocalZ * sin,
            -boundsHalfX,
            boundsHalfX
          );
          nextZ = clampNumber(
            nextZ + -pushLocalX * sin + pushLocalZ * cos,
            -boundsHalfZ,
            boundsHalfZ
          );
        }
      }
    };

    const vehicleList = vehicles ? Array.from(vehicles) : [];

    // Two solver passes prevent squeezing through corners between walls and parked cars/tanks
    for (let pass = 0; pass < 2; pass++) {
      for (const col of this.colliders) {
        resolveBoxObstacle(
          col.pos[0],
          col.pos[1],
          col.pos[2],
          col.halfExtents[0],
          col.halfExtents[1],
          col.halfExtents[2],
          col.rotY
        );
      }

      for (const veh of vehicleList) {
        if (veh.destroyed) continue;
        const spec = SHARED_VEHICLE_SPECS[veh.typeId];
        if (!spec) continue;
        const [vhx, vhy, vhz] = spec.hullHalfExtents;
        resolveBoxObstacle(veh.x, veh.y + vhy, veh.z, vhx, vhy, vhz, veh.yaw);
      }
    }

    if (nextY <= floorY) {
      nextY = floorY;
      vy = 0;
      rt.grounded = true;
    } else if (nextY - floorY <= 0.15 && vy <= 0) {
      nextY = floorY;
      vy = 0;
      rt.grounded = true;
    } else {
      rt.grounded = false;
    }

    player.x = nextX;
    player.y = nextY;
    player.z = nextZ;
    player.vx = vx;
    player.vy = vy;
    player.vz = vz;
    player.lastAckSeq = cmd.seq;
  }

  public hasOverheadClearance(x: number, feetY: number, z: number, targetHeight: number): boolean {
    const radius = SIMULATION_CONSTANTS.PLAYER_CAPSULE_RADIUS * 0.92;
    const minCeiling = feetY + targetHeight;
    for (const col of this.colliders) {
      const botY = col.pos[1] - col.halfExtents[1];
      const topY = col.pos[1] + col.halfExtents[1];
      // Only consider overhead geometry (e.g. covered dugout roofs above waist)
      if (botY <= feetY + 0.5 || topY <= feetY + 0.6) continue;
      if (botY >= minCeiling) continue;
      const dx = x - col.pos[0];
      const dz = z - col.pos[2];
      const cos = Math.cos(col.rotY);
      const sin = Math.sin(col.rotY);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      if (
        Math.abs(localX) < col.halfExtents[0] + radius &&
        Math.abs(localZ) < col.halfExtents[2] + radius
      ) {
        return false;
      }
    }
    return true;
  }
}
