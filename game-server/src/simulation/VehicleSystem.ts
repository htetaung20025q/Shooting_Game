import {
  buildMultiplayerVehicleSpawns,
  buildZombieConvoyVehicleSpawns,
  type ColliderBoxSpec,
} from '../../../shared/mapLayout.js';
import {
  HELI_CANNON_SPECS,
  SHARED_VEHICLE_SPECS,
  TANK_CANNON_SPECS,
  type ClientTankFireCommand,
  type ClientVehicleDriveCommand,
  type TeamSide,
} from '../../../shared/multiplayerTypes.js';
import {
  clampNumber,
  getMapBoundsHalfX,
  getMapBoundsHalfZ,
  sampleMapTerrainHeight,
  sampleMapWalkableHeight,
} from '../../../shared/terrainMath.js';
import type { AllySoldierState } from '../state/AllySoldierState.js';
import type { GameState } from '../state/GameState.js';
import type { PlayerState } from '../state/PlayerState.js';
import { VehicleState } from '../state/VehicleState.js';
import { forwardVectorFromAngles, type Vec3 } from './HitDetection.js';

interface VehicleRuntimeMeta {
  lastDriveSeq: number;
  throttle: number;
  steer: number;
  strafe: number;
  ascend: boolean;
  descend: boolean;
  boost: boolean;
  handbrake: boolean;
  vx: number;
  vy: number;
  vz: number;
  lastDriveInputMs: number;
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  spawnYaw: number;
}

export interface VehicleRayHit {
  readonly vehicle: VehicleState;
  readonly distance: number;
  readonly point: Vec3;
}

export interface VehicleDamageResult {
  readonly vehicleId: string;
  readonly damageApplied: number;
  readonly destroyedNow: boolean;
  readonly hpRemaining: number;
  readonly blastCenter: Vec3;
  readonly ejectedVictims: readonly PlayerState[];
}

export interface VehicleRamImpact {
  readonly driver: PlayerState;
  readonly victim: PlayerState;
  readonly vehicleId: string;
  readonly vehicleType: VehicleState['typeId'];
  readonly impactSpeedMps: number;
  readonly damage: number;
  readonly impactPoint: Vec3;
}

const VEHICLE_RESPAWN_DELAY_SEC = 35;

/**
 * Authoritative 30 Hz server vehicle simulation:
 * - Spawns & respawns 6 vehicles (1 Military Truck, 1 Car/Raptor, 1 105mm Tank per team)
 * - Enforces single-team seat locks & driver/passenger occupancy for Truck/Car/Tank
 * - Runs kinematic driving over shared heightfields/bridges + world collider push-out
 * - Computes Tank 105mm turret aim, cooldown, muzzle origins, & anti-armor damage
 */
export class VehicleSystem {
  private readonly meta = new Map<string, VehicleRuntimeMeta>();
  private readonly ramCooldownByVictim = new Map<string, number>();

  public spawnInitialVehicles(state: GameState): void {
    state.vehicles.clear();
    this.meta.clear();

    const specs =
      state.mode === 'ZOMBIE_COOP'
        ? buildZombieConvoyVehicleSpawns(state.mapId)
        : buildMultiplayerVehicleSpawns(state.mapId);
    for (const sp of specs) {
      const cfg = SHARED_VEHICLE_SPECS[sp.typeId];
      const veh = new VehicleState();
      veh.vehicleId = sp.vehicleId;
      veh.typeId = sp.typeId;
      veh.initialTeam = sp.team;
      veh.occupyingTeam = '';
      veh.x = sp.pos[0];
      veh.y = sp.pos[1];
      veh.z = sp.pos[2];
      veh.yaw = sp.yaw;
      veh.pitchRad = 0;
      veh.rollRad = 0;
      veh.speedMps = 0;
      veh.rotorRpm = 0;
      veh.turretYaw = sp.yaw;
      veh.cannonPitch = 0.02;
      veh.hp = cfg.maxHp;
      veh.maxHp = cfg.maxHp;
      veh.destroyed = false;
      veh.respawnTimerSec = 0;
      veh.cannonCooldownSec = 0;
      veh.driverPlayerId = '';
      for (let i = 0; i < cfg.seats.length; i++) {
        veh.occupantIds.push('');
      }
      state.vehicles.set(veh.vehicleId, veh);
      this.meta.set(veh.vehicleId, {
        lastDriveSeq: 0,
        throttle: 0,
        steer: 0,
        strafe: 0,
        ascend: false,
        descend: false,
        boost: false,
        handbrake: true,
        vx: 0,
        vy: 0,
        vz: 0,
        lastDriveInputMs: 0,
        spawnX: sp.pos[0],
        spawnY: sp.pos[1],
        spawnZ: sp.pos[2],
        spawnYaw: sp.yaw,
      });
    }
  }

  public findNearestOpenTruckForAlly(
    state: GameState,
    x: number,
    z: number,
    preferredVehicleId?: string
  ): VehicleState | null {
    let best: VehicleState | null = null;
    let bestScore = Infinity;

    state.vehicles.forEach((v) => {
      if (v.destroyed) return;
      if (v.typeId !== 'military_truck' && v.typeId !== 'ford_raptor') return;
      if (v.occupyingTeam !== '' && v.occupyingTeam !== 'TATMADAW') return;
      let hasOpenPassengerSeat = false;
      for (let i = 1; i < v.occupantIds.length; i++) {
        if (!v.occupantIds[i]) {
          hasOpenPassengerSeat = true;
          break;
        }
      }
      if (!hasOpenPassengerSeat) return;

      const dist = Math.hypot(v.x - x, v.z - z);
      // Prefer military_truck and preferred player-driven vehicle first
      const prefBonus = preferredVehicleId && v.vehicleId === preferredVehicleId ? -45 : 0;
      const typeBonus = v.typeId === 'military_truck' ? -18 : 0;
      const score = dist + prefBonus + typeBonus;
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
    });
    return best;
  }

  public boardAllyIntoVehicle(
    state: GameState,
    ally: AllySoldierState,
    preferredVehicleId?: string
  ): boolean {
    if (ally.hp <= 0 || ally.aiState === 'DEAD' || ally.vehicleId) return false;
    const veh = this.findNearestOpenTruckForAlly(state, ally.x, ally.z, preferredVehicleId);
    if (!veh) return false;
    if (Math.hypot(veh.x - ally.x, veh.z - ally.z) > 6.8) return false;

    let openSeat = -1;
    for (let i = 1; i < veh.occupantIds.length; i++) {
      if (!veh.occupantIds[i]) {
        openSeat = i;
        break;
      }
    }
    if (openSeat < 1) return false;

    veh.occupantIds[openSeat] = ally.allyId;
    veh.occupyingTeam = 'TATMADAW';
    ally.vehicleId = veh.vehicleId;
    ally.seatIndex = openSeat;
    ally.aiState = 'SEATED';
    this.syncSeatedAllyPose(veh, ally, openSeat);
    return true;
  }

  public disembarkAllyFromVehicle(
    state: GameState,
    ally: AllySoldierState,
    colliders: readonly ColliderBoxSpec[]
  ): void {
    const vehId = ally.vehicleId;
    if (!vehId) return;
    const veh = state.vehicles.get(vehId);
    const oldSeat = ally.seatIndex;
    ally.vehicleId = '';
    ally.seatIndex = -1;

    if (!veh) return;
    if (oldSeat >= 0 && oldSeat < veh.occupantIds.length && veh.occupantIds[oldSeat] === ally.allyId) {
      veh.occupantIds[oldSeat] = '';
    } else {
      for (let i = 0; i < veh.occupantIds.length; i++) {
        if (veh.occupantIds[i] === ally.allyId) veh.occupantIds[i] = '';
      }
    }
    this.recomputeOccupyingTeam(state, veh);

    if (ally.hp > 0 && ally.aiState !== 'DEAD') {
      const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
      const cos = Math.cos(veh.yaw);
      const sin = Math.sin(veh.yaw);
      const sideSign = oldSeat % 2 === 0 ? 1 : -1;
      const side = cfg.hullHalfExtents[0] + 1.45 + (oldSeat % 3) * 0.45;
      const rear = (oldSeat - 3) * 0.85;
      const boundsHalfX = getMapBoundsHalfX(state.mapId) - 2;
      const boundsHalfZ = getMapBoundsHalfZ(state.mapId) - 2;
      const candX = clampNumber(veh.x + cos * side * sideSign + sin * rear, -boundsHalfX, boundsHalfX);
      const candZ = clampNumber(veh.z - sin * side * sideSign + cos * rear, -boundsHalfZ, boundsHalfZ);
      const candY = sampleMapWalkableHeight(state.mapId, candX, candZ);
      if (!this.isPointBlocked(candX, candY + 0.9, candZ, 0.4, colliders)) {
        ally.x = candX;
        ally.y = candY;
        ally.z = candZ;
      } else {
        const backX = clampNumber(veh.x + sin * (cfg.hullHalfExtents[2] + 2.2), -boundsHalfX, boundsHalfX);
        const backZ = clampNumber(veh.z + cos * (cfg.hullHalfExtents[2] + 2.2), -boundsHalfZ, boundsHalfZ);
        ally.x = backX;
        ally.z = backZ;
        ally.y = sampleMapWalkableHeight(state.mapId, backX, backZ);
      }
      ally.aiState = 'FOLLOW';
    }
  }

  public clearAll(state: GameState): void {
    state.vehicles.clear();
    this.meta.clear();
    this.ramCooldownByVictim.clear();
  }

  public toggleInteract(
    state: GameState,
    player: PlayerState,
    requestedVehicleId: string | undefined,
    colliders: readonly ColliderBoxSpec[]
  ): { ok: true; action: 'MOUNTED' | 'DISMOUNTED'; vehicleId: string } | { ok: false; reason: string } {
    if (!player.alive) return { ok: false, reason: 'Cannot enter vehicle while downed' };

    // 1. Dismount if currently seated inside any vehicle
    if (player.vehicleId) {
      const exitVehId = player.vehicleId;
      this.dismountPlayer(state, player, colliders);
      return { ok: true, action: 'DISMOUNTED', vehicleId: exitVehId };
    }

    // 2. Find closest alive vehicle within 5.5m (server distance validation)
    let bestVeh: VehicleState | null = null;
    let bestDist = 5.5;
    state.vehicles.forEach((v) => {
      if (v.destroyed) return;
      if (requestedVehicleId && v.vehicleId !== requestedVehicleId) return;
      const dist = Math.hypot(v.x - player.x, v.z - player.z);
      if (dist <= bestDist && Math.abs(v.y - player.y) < 4.5) {
        bestDist = dist;
        bestVeh = v;
      }
    });

    if (!bestVeh) {
      return { ok: false, reason: 'No operable vehicle within boarding range' };
    }

    const veh = bestVeh as VehicleState;
    if (veh.occupyingTeam !== '' && veh.occupyingTeam !== player.team) {
      return { ok: false, reason: 'Enemy squad currently occupies this vehicle' };
    }

    // Prefer driver seat (0) when empty, otherwise first open passenger seat
    let targetSeat = -1;
    for (let i = 0; i < veh.occupantIds.length; i++) {
      if (!veh.occupantIds[i]) {
        targetSeat = i;
        break;
      }
    }
    if (targetSeat < 0) {
      return { ok: false, reason: 'All seats in this vehicle are occupied' };
    }

    veh.occupantIds[targetSeat] = player.playerId;
    if (targetSeat === 0) {
      veh.driverPlayerId = player.playerId;
    }
    veh.occupyingTeam = player.team as TeamSide;

    player.vehicleId = veh.vehicleId;
    player.seatIndex = targetSeat;
    player.isReloading = false;
    player.isHealing = false;
    player.healProgress = 0;
    this.syncSeatedPlayerPose(veh, player, targetSeat);

    return { ok: true, action: 'MOUNTED', vehicleId: veh.vehicleId };
  }

  public dismountPlayer(
    state: GameState,
    player: PlayerState,
    colliders: readonly ColliderBoxSpec[]
  ): void {
    const vehId = player.vehicleId;
    if (!vehId) return;
    const veh = state.vehicles.get(vehId);
    const oldSeat = player.seatIndex;

    player.vehicleId = '';
    player.seatIndex = -1;
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;

    if (!veh) return;
    if (oldSeat >= 0 && oldSeat < veh.occupantIds.length && veh.occupantIds[oldSeat] === player.playerId) {
      veh.occupantIds[oldSeat] = '';
    } else {
      for (let i = 0; i < veh.occupantIds.length; i++) {
        if (veh.occupantIds[i] === player.playerId) {
          veh.occupantIds[i] = '';
        }
      }
    }
    if (veh.driverPlayerId === player.playerId) {
      veh.driverPlayerId = '';
      const rt = this.meta.get(veh.vehicleId);
      if (rt) {
        rt.throttle = 0;
        rt.steer = 0;
        rt.handbrake = true;
      }
    }

    this.recomputeOccupyingTeam(state, veh);

    if (player.alive) {
      const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
      const cos = Math.cos(veh.yaw);
      const sin = Math.sin(veh.yaw);
      const side = cfg.hullHalfExtents[0] + 1.25;
      const rear = cfg.hullHalfExtents[2] + 1.35;
      const candidates: ReadonlyArray<readonly [number, number]> = [
        [veh.x - cos * side, veh.z + sin * side],
        [veh.x + cos * side, veh.z - sin * side],
        [veh.x + sin * rear, veh.z + cos * rear],
        [veh.x - sin * rear, veh.z - cos * rear],
      ];

      const boundsHalfX = getMapBoundsHalfX(state.mapId) - 2;
      const boundsHalfZ = getMapBoundsHalfZ(state.mapId) - 2;
      let chosenX = clampNumber(candidates[0][0], -boundsHalfX, boundsHalfX);
      let chosenZ = clampNumber(candidates[0][1], -boundsHalfZ, boundsHalfZ);
      for (const [cx, cz] of candidates) {
        const bx = clampNumber(cx, -boundsHalfX, boundsHalfX);
        const bz = clampNumber(cz, -boundsHalfZ, boundsHalfZ);
        const gy = Math.max(
          sampleMapTerrainHeight(state.mapId, bx, bz),
          sampleMapWalkableHeight(state.mapId, bx, bz)
        );
        if (!this.isPointBlocked(bx, gy + 0.9, bz, 0.45, colliders)) {
          chosenX = bx;
          chosenZ = bz;
          break;
        }
      }

      player.x = chosenX;
      player.z = chosenZ;
      player.y = Math.max(
        sampleMapTerrainHeight(state.mapId, chosenX, chosenZ),
        sampleMapWalkableHeight(state.mapId, chosenX, chosenZ)
      );
      player.yaw = veh.yaw;
      player.pitch = 0;
    }
  }

  public vacatePlayerFromAnyVehicle(
    state: GameState,
    player: PlayerState,
    colliders: readonly ColliderBoxSpec[]
  ): void {
    if (player.vehicleId) {
      this.dismountPlayer(state, player, colliders);
    }
  }

  public handleDriveInput(
    state: GameState,
    player: PlayerState,
    cmd: ClientVehicleDriveCommand,
    nowMs: number
  ): boolean {
    if (!player.alive || !player.vehicleId || player.seatIndex !== 0) return false;
    const veh = state.vehicles.get(player.vehicleId);
    if (!veh || veh.destroyed || veh.driverPlayerId !== player.playerId) return false;

    const rt = this.meta.get(veh.vehicleId);
    if (!rt) return false;
    if (cmd.seq > 0 && cmd.seq <= rt.lastDriveSeq) return false;
    rt.lastDriveSeq = cmd.seq;
    rt.throttle = cmd.throttle;
    rt.steer = cmd.steer;
    rt.strafe = cmd.strafe ?? 0;
    rt.ascend = Boolean(cmd.ascend);
    rt.descend = Boolean(cmd.descend);
    rt.boost = Boolean(cmd.boost);
    rt.handbrake = cmd.handbrake;
    rt.lastDriveInputMs = nowMs;

    if (veh.typeId === 'tank') {
      veh.turretYaw = cmd.turretYaw;
      veh.cannonPitch = clampNumber(cmd.cannonPitch, -0.2, 0.44);
    } else if (veh.typeId === 'helicopter') {
      veh.turretYaw = cmd.turretYaw;
      veh.cannonPitch = clampNumber(cmd.cannonPitch, -0.92, 0.34);
    }
    player.yaw = cmd.turretYaw;
    return true;
  }

  public prepareTankFire(
    state: GameState,
    player: PlayerState,
    cmd: ClientTankFireCommand
  ):
    | {
        ok: true;
        vehicle: VehicleState;
        weaponId: 'tank_cannon' | 'heli_cannon';
        muzzleOrigin: Vec3;
        dir: Vec3;
        maxRangeMeters: number;
        infantrySplashDamage: number;
        vehicleDirectDamage: number;
        splashRadiusMeters: number;
      }
    | { ok: false } {
    if (!player.alive || !player.vehicleId || player.seatIndex !== 0) return { ok: false };
    const veh = state.vehicles.get(player.vehicleId);
    if (
      !veh ||
      veh.destroyed ||
      (veh.typeId !== 'tank' && veh.typeId !== 'helicopter') ||
      veh.driverPlayerId !== player.playerId ||
      veh.cannonCooldownSec > 0
    ) {
      return { ok: false };
    }

    const isHeli = veh.typeId === 'helicopter';
    veh.turretYaw = cmd.turretYaw;
    veh.cannonPitch = isHeli
      ? clampNumber(cmd.cannonPitch, -0.92, 0.34)
      : clampNumber(cmd.cannonPitch, -0.2, 0.44);
    veh.cannonCooldownSec = isHeli ? HELI_CANNON_SPECS.cooldownSec : TANK_CANNON_SPECS.cooldownSec;

    player.isHealing = false;
    player.healProgress = 0;

    const dir = forwardVectorFromAngles(veh.turretYaw, veh.cannonPitch);
    const heightOff = isHeli
      ? HELI_CANNON_SPECS.muzzleHeightOffset
      : TANK_CANNON_SPECS.muzzleHeightOffset;
    const fwdOff = isHeli ? HELI_CANNON_SPECS.muzzleForwardOffset : TANK_CANNON_SPECS.muzzleForwardOffset;
    const turretBaseX = veh.x;
    const turretBaseY = veh.y + heightOff;
    const turretBaseZ = veh.z;
    const muzzleOrigin: Vec3 = {
      x: turretBaseX + dir.x * fwdOff,
      y: isHeli ? turretBaseY + dir.y * fwdOff : Math.max(turretBaseY + dir.y * fwdOff, veh.y + 1.25),
      z: turretBaseZ + dir.z * fwdOff,
    };

    return {
      ok: true,
      vehicle: veh,
      weaponId: isHeli ? HELI_CANNON_SPECS.weaponId : TANK_CANNON_SPECS.weaponId,
      muzzleOrigin,
      dir,
      maxRangeMeters: isHeli ? HELI_CANNON_SPECS.maxRangeMeters : TANK_CANNON_SPECS.maxRangeMeters,
      infantrySplashDamage: isHeli
        ? HELI_CANNON_SPECS.infantrySplashDamage
        : TANK_CANNON_SPECS.infantrySplashDamage,
      vehicleDirectDamage: isHeli
        ? HELI_CANNON_SPECS.vehicleDirectDamage
        : TANK_CANNON_SPECS.vehicleDirectDamage,
      splashRadiusMeters: isHeli
        ? HELI_CANNON_SPECS.splashRadiusMeters
        : TANK_CANNON_SPECS.splashRadiusMeters,
    };
  }

  public stepVehicles(
    state: GameState,
    dt: number,
    colliders: readonly ColliderBoxSpec[],
    nowMs: number,
    onRamImpact?: (impact: VehicleRamImpact) => void
  ): void {
    const boundsHalfX = getMapBoundsHalfX(state.mapId) - 4;
    const boundsHalfZ = getMapBoundsHalfZ(state.mapId) - 4;

    state.vehicles.forEach((veh) => {
      if (veh.cannonCooldownSec > 0) {
        veh.cannonCooldownSec = Math.max(0, veh.cannonCooldownSec - dt);
      }

      const rt = this.meta.get(veh.vehicleId);
      if (veh.destroyed) {
        veh.respawnTimerSec = Math.max(0, veh.respawnTimerSec - dt);
        if (veh.respawnTimerSec <= 0 && rt) {
          this.respawnVehicleAtPad(state, veh, rt);
        }
        return;
      }

      const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
      if (veh.typeId === 'helicopter' && rt) {
        this.stepHelicopterPhysics(
          state,
          veh,
          rt,
          dt,
          colliders,
          boundsHalfX,
          boundsHalfZ,
          nowMs
        );
        for (let i = 0; i < veh.occupantIds.length; i++) {
          const occId = veh.occupantIds[i];
          if (!occId) continue;
          const occ = state.players.get(occId);
          if (occ) {
            if (!occ.alive || occ.vehicleId !== veh.vehicleId) {
              veh.occupantIds[i] = '';
              if (veh.driverPlayerId === occId) veh.driverPlayerId = '';
              continue;
            }
            this.syncSeatedPlayerPose(veh, occ, i);
            continue;
          }
          const ally = state.allySoldiers.get(occId);
          if (!ally || ally.hp <= 0 || ally.aiState === 'DEAD' || ally.vehicleId !== veh.vehicleId) {
            veh.occupantIds[i] = '';
            continue;
          }
          this.syncSeatedAllyPose(veh, ally, i);
        }
        this.recomputeOccupyingTeam(state, veh);
        this.resolveVehiclePedestrianContacts(
          state,
          veh,
          Math.hypot(rt.vx, rt.vz),
          boundsHalfX,
          boundsHalfZ,
          nowMs,
          onRamImpact
        );
        return;
      }

      let throttle = 0;
      let steer = 0;
      let handbrake = true;

      const driver = veh.driverPlayerId ? state.players.get(veh.driverPlayerId) : undefined;
      if (driver && driver.alive && driver.vehicleId === veh.vehicleId && driver.seatIndex === 0 && rt) {
        // Stale input watchdog after 350ms
        if (nowMs - rt.lastDriveInputMs <= 350) {
          throttle = rt.throttle;
          steer = rt.steer;
          handbrake = rt.handbrake;
        }
      } else {
        if (veh.driverPlayerId) {
          veh.driverPlayerId = '';
          this.recomputeOccupyingTeam(state, veh);
        }
        // AI Convoy Escort Military Truck: follows human lead vehicle/commander when loaded with soldiers
        if (
          state.mode === 'ZOMBIE_COOP' &&
          veh.typeId === 'military_truck' &&
          state.allySquadOrder === 'LOAD_TRUCKS'
        ) {
          let seatedAllies = 0;
          for (let i = 1; i < veh.occupantIds.length; i++) {
            const id = veh.occupantIds[i];
            if (id && state.allySoldiers.has(id)) seatedAllies++;
          }
          if (seatedAllies > 0) {
            const leadTarget = this.findConvoyLeadAnchor(state, veh.vehicleId);
            if (leadTarget) {
              const dx = leadTarget.x - veh.x;
              const dz = leadTarget.z - veh.z;
              const dist = Math.hypot(dx, dz);
              if (dist > 14.5) {
                const desiredYaw = Math.atan2(-dx, -dz);
                const yawErr = Math.atan2(
                  Math.sin(desiredYaw - veh.yaw),
                  Math.cos(desiredYaw - veh.yaw)
                );
                steer = clampNumber(yawErr * 1.4, -1, 1);
                throttle = dist > 24 ? 0.82 : 0.52;
                handbrake = false;
              }
            }
          }
        }
      }

      let speed = veh.speedMps;
      if (handbrake) {
        const drop = cfg.brakeDecelMps2 * dt;
        speed = Math.abs(speed) <= drop ? 0 : speed - Math.sign(speed) * drop;
      } else if (Math.abs(throttle) > 0.04) {
        if (throttle > 0) {
          if (speed < -0.5) {
            speed = Math.min(0, speed + cfg.brakeDecelMps2 * dt);
          } else {
            speed = Math.min(cfg.maxForwardSpeedMps, speed + throttle * cfg.engineAccelMps2 * dt);
          }
        } else {
          if (speed > 0.5) {
            speed = Math.max(0, speed - cfg.brakeDecelMps2 * dt);
          } else {
            speed = Math.max(-cfg.maxReverseSpeedMps, speed + throttle * cfg.engineAccelMps2 * 0.72 * dt);
          }
        }
      } else {
        const drop = cfg.coastDecelMps2 * dt;
        speed = Math.abs(speed) <= drop ? 0 : speed - Math.sign(speed) * drop;
      }

      if (Math.abs(speed) > 0.25 && Math.abs(steer) > 0.02) {
        const dirSign = speed >= 0 ? 1 : -1;
        const speedFactor = clampNumber(Math.abs(speed) / 7.5, 0.28, 1.0);
        veh.yaw += steer * cfg.maxTurnRateRadPerSec * speedFactor * dirSign * dt;
      }

      let nextX = clampNumber(veh.x - Math.sin(veh.yaw) * speed * dt, -boundsHalfX, boundsHalfX);
      let nextZ = clampNumber(veh.z - Math.cos(veh.yaw) * speed * dt, -boundsHalfZ, boundsHalfZ);

      const hitPos = this.resolveVehicleColliders(
        nextX,
        veh.y,
        nextZ,
        Math.max(cfg.hullHalfExtents[0], cfg.hullHalfExtents[2]) * 0.78,
        colliders,
        state.vehicles,
        veh.vehicleId
      );
      if (hitPos.collided) {
        nextX = clampNumber(hitPos.x, -boundsHalfX, boundsHalfX);
        nextZ = clampNumber(hitPos.z, -boundsHalfZ, boundsHalfZ);
        speed *= 0.45;
      }

      veh.x = nextX;
      veh.z = nextZ;
      veh.speedMps = speed;
      veh.y = Math.max(
        sampleMapTerrainHeight(state.mapId, nextX, nextZ),
        sampleMapWalkableHeight(state.mapId, nextX, nextZ)
      );

      // Estimate longitudinal pitch & lateral roll from surrounding terrain/bridge samples
      const fwdX = -Math.sin(veh.yaw);
      const fwdZ = -Math.cos(veh.yaw);
      const rightX = Math.cos(veh.yaw);
      const rightZ = -Math.sin(veh.yaw);
      const yF = sampleMapWalkableHeight(state.mapId, nextX + fwdX * 1.8, nextZ + fwdZ * 1.8);
      const yB = sampleMapWalkableHeight(state.mapId, nextX - fwdX * 1.8, nextZ - fwdZ * 1.8);
      const yR = sampleMapWalkableHeight(state.mapId, nextX + rightX * 1.1, nextZ + rightZ * 1.1);
      const yL = sampleMapWalkableHeight(state.mapId, nextX - rightX * 1.1, nextZ - rightZ * 1.1);
      veh.pitchRad = clampNumber(Math.atan2(yF - yB, 3.6), -0.45, 0.45);
      veh.rollRad = clampNumber(Math.atan2(yL - yR, 2.2), -0.45, 0.45);

      // Keep every seated occupant (human players + AI soldiers) locked onto their seat position
      for (let i = 0; i < veh.occupantIds.length; i++) {
        const occId = veh.occupantIds[i];
        if (!occId) continue;
        const occ = state.players.get(occId);
        if (occ) {
          if (!occ.alive || occ.vehicleId !== veh.vehicleId) {
            veh.occupantIds[i] = '';
            if (veh.driverPlayerId === occId) veh.driverPlayerId = '';
            continue;
          }
          this.syncSeatedPlayerPose(veh, occ, i);
          continue;
        }
        const ally = state.allySoldiers.get(occId);
        if (!ally || ally.hp <= 0 || ally.aiState === 'DEAD' || ally.vehicleId !== veh.vehicleId) {
          veh.occupantIds[i] = '';
          continue;
        }
        this.syncSeatedAllyPose(veh, ally, i);
      }
      this.recomputeOccupyingTeam(state, veh);
      this.resolveVehiclePedestrianContacts(
        state,
        veh,
        Math.abs(veh.speedMps),
        boundsHalfX,
        boundsHalfZ,
        nowMs,
        onRamImpact
      );
    });
  }

  /**
   * Solid vehicle-vs-pedestrian OBB contact solver:
   * - Prevents any moving car, truck, tank, or landed helicopter from passing through on-foot players.
   * - Applies mass- and speed-scaled ramming/roadkill damage when an enemy-driven vehicle strikes
   *   an enemy soldier at speed (>= 4.0 m/s), knocking surviving victims cleanly out of the hull.
   */
  private resolveVehiclePedestrianContacts(
    state: GameState,
    veh: VehicleState,
    horizontalSpeedMps: number,
    boundsHalfX: number,
    boundsHalfZ: number,
    nowMs: number,
    onRamImpact?: (impact: VehicleRamImpact) => void
  ): void {
    if (veh.destroyed) return;
    const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
    const [hx, hy, hz] = cfg.hullHalfExtents;
    const playerRadius = 0.42;
    const cos = Math.cos(veh.yaw);
    const sin = Math.sin(veh.yaw);
    const driver = veh.driverPlayerId ? state.players.get(veh.driverPlayerId) : undefined;
    const hasEnemyDriver = Boolean(
      driver && driver.alive && driver.vehicleId === veh.vehicleId && driver.seatIndex === 0
    );

    state.players.forEach((p) => {
      if (!p.alive || p.vehicleId) return;
      const pHeight = p.stance === 'CROUCH' ? 1.2 : 1.76;
      // Skip if pedestrian is cleanly above the vehicle roof or below a flying helicopter
      if (p.y >= veh.y + hy * 2 - 0.12 || p.y + pHeight <= veh.y + 0.05) return;

      const dx = p.x - veh.x;
      const dz = p.z - veh.z;
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      const ex = hx + playerRadius;
      const ez = hz + playerRadius;

      if (Math.abs(localX) >= ex || Math.abs(localZ) >= ez) return;

      const penX = ex - Math.abs(localX);
      const penZ = ez - Math.abs(localZ);
      let pushLocalX = 0;
      let pushLocalZ = 0;
      if (penX < penZ) {
        pushLocalX = localX >= 0 ? penX + 0.08 : -(penX + 0.08);
      } else {
        pushLocalZ = localZ >= 0 ? penZ + 0.08 : -(penZ + 0.08);
      }

      const pushWorldX = pushLocalX * cos + pushLocalZ * sin;
      const pushWorldZ = -pushLocalX * sin + pushLocalZ * cos;

      p.x = clampNumber(p.x + pushWorldX, -boundsHalfX, boundsHalfX);
      p.z = clampNumber(p.z + pushWorldZ, -boundsHalfZ, boundsHalfZ);
      const floorY = Math.max(
        sampleMapTerrainHeight(state.mapId, p.x, p.z),
        sampleMapWalkableHeight(state.mapId, p.x, p.z)
      );
      if (p.y < floorY) p.y = floorY;

      // Apply authoritative vehicle ramming / roadkill damage against enemy soldiers
      if (
        hasEnemyDriver &&
        driver &&
        driver.team !== p.team &&
        horizontalSpeedMps >= 4.0 &&
        onRamImpact
      ) {
        const cooldownUntil = this.ramCooldownByVictim.get(p.playerId) ?? 0;
        if (nowMs >= cooldownUntil) {
          this.ramCooldownByVictim.set(p.playerId, nowMs + 450);

          // Knockback impulse away from vehicle hull
          const pushMag = Math.max(0.001, Math.hypot(pushWorldX, pushWorldZ));
          const knockSpeed = Math.min(12, 4.5 + horizontalSpeedMps * 0.45);
          p.vx = (pushWorldX / pushMag) * knockSpeed;
          p.vz = (pushWorldZ / pushMag) * knockSpeed;
          p.vy = Math.max(p.vy, 3.6);

          const rawDmg =
            veh.typeId === 'tank'
              ? Math.round(58 + horizontalSpeedMps * 9.5)
              : veh.typeId === 'military_truck'
                ? Math.round(38 + horizontalSpeedMps * 7.5)
                : veh.typeId === 'helicopter'
                  ? Math.round(45 + horizontalSpeedMps * 7.0)
                  : Math.round(32 + horizontalSpeedMps * 6.5);

          onRamImpact({
            driver,
            victim: p,
            vehicleId: veh.vehicleId,
            vehicleType: veh.typeId,
            impactSpeedMps: horizontalSpeedMps,
            damage: Math.max(25, Math.min(200, rawDmg)),
            impactPoint: { x: veh.x, y: veh.y + 1.0, z: veh.z },
          });
        }
      }
    });
  }

  public raycastVehicles(
    state: GameState,
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    ignoreVehicleId?: string
  ): VehicleRayHit | null {
    let closest: VehicleRayHit | null = null;
    state.vehicles.forEach((veh) => {
      if (veh.destroyed || veh.vehicleId === ignoreVehicleId) return;
      const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
      const dist = this.intersectRayVehicleObb(origin, dir, veh, cfg.hullHalfExtents, maxDist);
      if (dist !== null && (!closest || dist < closest.distance)) {
        closest = {
          vehicle: veh,
          distance: dist,
          point: {
            x: origin.x + dir.x * dist,
            y: origin.y + dir.y * dist,
            z: origin.z + dir.z * dist,
          },
        };
      }
    });
    return closest;
  }

  public applyVehicleDamage(
    state: GameState,
    vehicle: VehicleState,
    rawDamage: number,
    colliders: readonly ColliderBoxSpec[]
  ): VehicleDamageResult | null {
    if (vehicle.destroyed) return null;
    const applied = Math.min(vehicle.hp, Math.max(1, Math.round(rawDamage)));
    vehicle.hp -= applied;
    const blastCenter: Vec3 = { x: vehicle.x, y: vehicle.y + 1.1, z: vehicle.z };
    const destroyedNow = vehicle.hp <= 0;

    const ejectedVictims: PlayerState[] = [];
    if (destroyedNow) {
      vehicle.hp = 0;
      vehicle.destroyed = true;
      vehicle.speedMps = 0;
      vehicle.respawnTimerSec = VEHICLE_RESPAWN_DELAY_SEC;

      for (let i = 0; i < vehicle.occupantIds.length; i++) {
        const occId = vehicle.occupantIds[i];
        if (!occId) continue;
        const occ = state.players.get(occId);
        vehicle.occupantIds[i] = '';
        if (occ) {
          this.dismountPlayer(state, occ, colliders);
          if (occ.alive) ejectedVictims.push(occ);
        } else {
          const ally = state.allySoldiers.get(occId);
          if (ally) {
            this.disembarkAllyFromVehicle(state, ally, colliders);
          }
        }
      }
      vehicle.driverPlayerId = '';
      vehicle.occupyingTeam = '';
    }

    return {
      vehicleId: vehicle.vehicleId,
      damageApplied: applied,
      destroyedNow,
      hpRemaining: vehicle.hp,
      blastCenter,
      ejectedVictims,
    };
  }

  private respawnVehicleAtPad(
    state: GameState,
    veh: VehicleState,
    rt: VehicleRuntimeMeta
  ): void {
    const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
    veh.x = rt.spawnX;
    veh.y = Math.max(
      sampleMapTerrainHeight(state.mapId, rt.spawnX, rt.spawnZ),
      sampleMapWalkableHeight(state.mapId, rt.spawnX, rt.spawnZ)
    );
    veh.z = rt.spawnZ;
    veh.yaw = rt.spawnYaw;
    veh.pitchRad = 0;
    veh.rollRad = 0;
    veh.speedMps = 0;
    veh.rotorRpm = 0;
    veh.turretYaw = rt.spawnYaw;
    veh.cannonPitch = 0.02;
    if (rt) {
      rt.vx = 0;
      rt.vy = 0;
      rt.vz = 0;
      rt.throttle = 0;
      rt.steer = 0;
      rt.strafe = 0;
      rt.ascend = false;
      rt.descend = false;
      rt.boost = false;
    }
    veh.hp = cfg.maxHp;
    veh.maxHp = cfg.maxHp;
    veh.destroyed = false;
    veh.respawnTimerSec = 0;
    veh.cannonCooldownSec = 0;
    veh.driverPlayerId = '';
    veh.occupyingTeam = '';
    for (let i = 0; i < veh.occupantIds.length; i++) {
      veh.occupantIds[i] = '';
    }
  }

  private stepHelicopterPhysics(
    state: GameState,
    veh: VehicleState,
    rt: VehicleRuntimeMeta,
    dt: number,
    colliders: readonly ColliderBoxSpec[],
    boundsHalfX: number,
    boundsHalfZ: number,
    nowMs: number
  ): void {
    const cfg = SHARED_VEHICLE_SPECS.helicopter;
    const driver = veh.driverPlayerId ? state.players.get(veh.driverPlayerId) : undefined;
    const hasDriver = Boolean(
      driver && driver.alive && driver.vehicleId === veh.vehicleId && driver.seatIndex === 0
    );
    if (!hasDriver && veh.driverPlayerId) {
      veh.driverPlayerId = '';
      this.recomputeOccupyingTeam(state, veh);
    }

    const activeInput = hasDriver && nowMs - rt.lastDriveInputMs <= 350;
    const throttle = activeInput ? rt.throttle : 0;
    const strafe = activeInput ? (Math.abs(rt.strafe) > 0.01 ? rt.strafe : -rt.steer) : 0;
    const ascend = activeInput && rt.ascend;
    const descend = activeInput && rt.descend;
    const boost = activeInput && rt.boost;

    const targetRpm = hasDriver ? 26.0 : 3.2;
    veh.rotorRpm += (targetRpm - veh.rotorRpm) * Math.min(1, dt * 3.8);

    const floorY = Math.max(
      sampleMapTerrainHeight(state.mapId, veh.x, veh.z),
      sampleMapWalkableHeight(state.mapId, veh.x, veh.z)
    );
    const maxY = sampleMapTerrainHeight(state.mapId, veh.x, veh.z) + HELI_CANNON_SPECS.maxAltitudeAboveGround;

    if (hasDriver) {
      const yawDiff = Math.atan2(Math.sin(veh.turretYaw - veh.yaw), Math.cos(veh.turretYaw - veh.yaw));
      veh.yaw += yawDiff * Math.min(1, dt * 4.8);
    }

    // Vertical climb / hover / descend
    if (hasDriver) {
      const vertCmd = (ascend ? 1 : 0) - (descend ? 1 : 0);
      const targetVy = vertCmd * 15.5;
      rt.vy += (targetVy - rt.vy) * Math.min(1, dt * 6.5);
    } else if (veh.y > floorY + 0.15) {
      rt.vy = -5.5;
    } else {
      rt.vy = 0;
    }

    // Horizontal flight thrust in yaw heading frame
    const fwdX = -Math.sin(veh.yaw);
    const fwdZ = -Math.cos(veh.yaw);
    const rightX = Math.cos(veh.yaw);
    const rightZ = -Math.sin(veh.yaw);
    const maxSpd = cfg.maxForwardSpeedMps * (boost ? 1.28 : 1.0);
    const wishVx = (fwdX * throttle + rightX * strafe) * maxSpd;
    const wishVz = (fwdZ * throttle + rightZ * strafe) * maxSpd;
    const grounded = veh.y <= floorY + 0.25 && !ascend;

    if (grounded && Math.abs(throttle) < 0.05 && Math.abs(strafe) < 0.05) {
      rt.vx *= Math.max(0, 1 - dt * 6.5);
      rt.vz *= Math.max(0, 1 - dt * 6.5);
    } else {
      const accelLerp = Math.min(1, dt * 3.4);
      rt.vx += (wishVx - rt.vx) * accelLerp;
      rt.vz += (wishVz - rt.vz) * accelLerp;
    }

    let nextX = clampNumber(veh.x + rt.vx * dt, -boundsHalfX, boundsHalfX);
    let nextZ = clampNumber(veh.z + rt.vz * dt, -boundsHalfZ, boundsHalfZ);
    const nextFloorY = Math.max(
      sampleMapTerrainHeight(state.mapId, nextX, nextZ),
      sampleMapWalkableHeight(state.mapId, nextX, nextZ)
    );
    const nextY = clampNumber(veh.y + rt.vy * dt, nextFloorY, Math.max(nextFloorY, maxY));
    if (nextY <= nextFloorY + 0.01 && rt.vy < 0) {
      rt.vy = 0;
    }

    const hitPos = this.resolveVehicleColliders(
      nextX,
      nextY,
      nextZ,
      1.95,
      colliders,
      state.vehicles,
      veh.vehicleId
    );
    if (hitPos.collided) {
      nextX = clampNumber(hitPos.x, -boundsHalfX, boundsHalfX);
      nextZ = clampNumber(hitPos.z, -boundsHalfZ, boundsHalfZ);
      rt.vx *= 0.4;
      rt.vz *= 0.4;
    }

    veh.x = nextX;
    veh.y = nextY;
    veh.z = nextZ;
    const fwdSpeed = rt.vx * fwdX + rt.vz * fwdZ;
    const sideSpeed = rt.vx * rightX + rt.vz * rightZ;
    veh.speedMps = Math.hypot(rt.vx, rt.vz) * (fwdSpeed >= -0.5 ? 1 : -1);

    // Aerodynamic nose pitch & lateral bank roll when airborne
    if (nextY > nextFloorY + 0.5) {
      veh.pitchRad = clampNumber(-fwdSpeed * 0.009, -0.34, 0.28);
      veh.rollRad = clampNumber(-sideSpeed * 0.013, -0.38, 0.38);
    } else {
      veh.pitchRad = 0;
      veh.rollRad = 0;
    }
  }

  private syncSeatedPlayerPose(veh: VehicleState, player: PlayerState, seatIndex: number): void {
    const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
    const seat = cfg.seats[seatIndex] ?? cfg.seats[0];
    const cos = Math.cos(veh.yaw);
    const sin = Math.sin(veh.yaw);
    const lx = seat.localOffset[0];
    const ly = seat.localOffset[1];
    const lz = seat.localOffset[2];
    player.x = veh.x + lx * cos + lz * sin;
    player.y = veh.y + ly - 0.55;
    player.z = veh.z - lx * sin + lz * cos;
    player.vx = -Math.sin(veh.yaw) * veh.speedMps;
    player.vy = 0;
    player.vz = -Math.cos(veh.yaw) * veh.speedMps;
    player.stance = 'CROUCH';
  }

  private syncSeatedAllyPose(veh: VehicleState, ally: AllySoldierState, seatIndex: number): void {
    const cfg = SHARED_VEHICLE_SPECS[veh.typeId];
    const seat = cfg.seats[seatIndex] ?? cfg.seats[1] ?? cfg.seats[0];
    const cos = Math.cos(veh.yaw);
    const sin = Math.sin(veh.yaw);
    const lx = seat.localOffset[0];
    const ly = seat.localOffset[1];
    const lz = seat.localOffset[2];
    ally.x = veh.x + lx * cos + lz * sin;
    ally.y = veh.y + ly - 0.55;
    ally.z = veh.z - lx * sin + lz * cos;
    ally.yaw = veh.yaw;
  }

  private findConvoyLeadAnchor(
    state: GameState,
    selfVehicleId: string
  ): { x: number; z: number } | null {
    // Prefer a human-driven ground vehicle as convoy leader
    let lead: { x: number; z: number } | null = null;
    state.vehicles.forEach((v) => {
      if (lead || v.vehicleId === selfVehicleId || v.destroyed || !v.driverPlayerId) return;
      if (v.typeId === 'helicopter') return;
      lead = { x: v.x + Math.sin(v.yaw) * 10, z: v.z + Math.cos(v.yaw) * 10 };
    });
    if (lead) return lead;

    // Fallback to host / nearest alive human player
    const host = state.players.get(state.hostPlayerId);
    if (host && host.alive) return { x: host.x, z: host.z };
    state.players.forEach((p) => {
      if (!lead && p.alive) lead = { x: p.x, z: p.z };
    });
    return lead;
  }

  private recomputeOccupyingTeam(state: GameState, veh: VehicleState): void {
    let foundTeam: '' | TeamSide = '';
    for (let i = 0; i < veh.occupantIds.length; i++) {
      const occId = veh.occupantIds[i];
      if (!occId) continue;
      const p = state.players.get(occId);
      if (p && p.alive) {
        foundTeam = p.team as TeamSide;
        break;
      }
      const ally = state.allySoldiers.get(occId);
      if (ally && ally.hp > 0 && ally.aiState !== 'DEAD') {
        foundTeam = 'TATMADAW';
      }
    }
    veh.occupyingTeam = foundTeam;
  }

  private isPointBlocked(
    x: number,
    y: number,
    z: number,
    radius: number,
    colliders: readonly ColliderBoxSpec[]
  ): boolean {
    for (const col of colliders) {
      const topY = col.pos[1] + col.halfExtents[1];
      const botY = col.pos[1] - col.halfExtents[1];
      if (y + 0.9 <= botY || y - 0.7 >= topY) continue;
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
        return true;
      }
    }
    return false;
  }

  private resolveVehicleColliders(
    x: number,
    y: number,
    z: number,
    radius: number,
    colliders: readonly ColliderBoxSpec[],
    allVehicles: GameState['vehicles'],
    selfVehicleId: string
  ): { x: number; z: number; collided: boolean } {
    let curX = x;
    let curZ = z;
    let collided = false;

    for (const col of colliders) {
      const topY = col.pos[1] + col.halfExtents[1];
      const botY = col.pos[1] - col.halfExtents[1];
      // Drive cleanly across bridge decks / ramps below underbelly
      if (topY <= y + 0.52 || botY >= y + 2.6) continue;
      // Ignore small ground clutter < 0.35m height
      if (col.halfExtents[1] < 0.28) continue;

      const dx = curX - col.pos[0];
      const dz = curZ - col.pos[2];
      const cos = Math.cos(col.rotY);
      const sin = Math.sin(col.rotY);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      const ex = col.halfExtents[0] + radius;
      const ez = col.halfExtents[2] + radius;

      if (Math.abs(localX) < ex && Math.abs(localZ) < ez) {
        const penX = ex - Math.abs(localX);
        const penZ = ez - Math.abs(localZ);
        let pushLocalX = 0;
        let pushLocalZ = 0;
        if (penX < penZ) {
          pushLocalX = localX >= 0 ? penX : -penX;
        } else {
          pushLocalZ = localZ >= 0 ? penZ : -penZ;
        }
        curX += pushLocalX * cos + pushLocalZ * sin;
        curZ += -pushLocalX * sin + pushLocalZ * cos;
        collided = true;
      }
    }

    // Soft sphere-circle separation against other vehicles at matching altitude
    allVehicles.forEach((other) => {
      if (other.vehicleId === selfVehicleId || other.destroyed) return;
      if (Math.abs(y - other.y) >= 3.6) return;
      const dx = curX - other.x;
      const dz = curZ - other.z;
      const d = Math.hypot(dx, dz);
      const minDist = 3.9;
      if (d > 0.001 && d < minDist) {
        const push = minDist - d;
        curX += (dx / d) * push;
        curZ += (dz / d) * push;
        collided = true;
      }
    });

    return { x: curX, z: curZ, collided };
  }

  private intersectRayVehicleObb(
    origin: Vec3,
    dir: Vec3,
    veh: VehicleState,
    halfExtents: readonly [number, number, number],
    maxDist: number
  ): number | null {
    const centerY = veh.y + halfExtents[1];
    const relX = origin.x - veh.x;
    const relY = origin.y - centerY;
    const relZ = origin.z - veh.z;

    const cos = Math.cos(veh.yaw);
    const sin = Math.sin(veh.yaw);

    const localOx = relX * cos - relZ * sin;
    const localOy = relY;
    const localOz = relX * sin + relZ * cos;

    const localDx = dir.x * cos - dir.z * sin;
    const localDy = dir.y;
    const localDz = dir.x * sin + dir.z * cos;

    let tMin = 0;
    let tMax = maxDist;
    const axes: ReadonlyArray<readonly [number, number, number]> = [
      [localOx, localDx, halfExtents[0]],
      [localOy, localDy, halfExtents[1]],
      [localOz, localDz, halfExtents[2]],
    ];
    for (const [o, d, h] of axes) {
      if (Math.abs(d) < 1e-8) {
        if (o < -h || o > h) return null;
        continue;
      }
      let t1 = (-h - o) / d;
      let t2 = (h - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }

    return tMin > 0 && tMin <= maxDist ? tMin : null;
  }
}
