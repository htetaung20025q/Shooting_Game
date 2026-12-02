import * as THREE from 'three';
import type { SquadPassengerState } from '../../contracts/game.contracts';
import type { OperatorRigVisual } from '../combat/OperatorRigVisual';
import type { TacticalMapDefinition } from '../map/MapTypes';
import type { SquadNavigation } from '../mission/SquadNavigation';
import type { TerrainHeightSampler } from './VehiclePhysics';
import type { DrivableVehicleRuntime, VehicleManager, VehicleSeatSlot } from './VehicleManager';

export interface PassengerAgent {
  readonly id: string;
  readonly callsign: string;
  alive: boolean;
  readonly pos: THREE.Vector3;
  yaw: number;
  crouched: boolean;
  readonly rig: OperatorRigVisual;
}

export interface PassengerAssignment {
  readonly memberId: string;
  state: SquadPassengerState;
  vehicleId: string | null;
  seatIndex: number;
  seatRole: string | null;
  doorName: VehicleSeatSlot['doorName'];
  actionTimer: number;
  boardingTimer: number;
  readonly entryWorldPos: THREE.Vector3;
  readonly exitWorldPos: THREE.Vector3;
}

/**
 * Coordinates AI Squad Vehicle Transport:
 * - Pathfinds boarding soldiers to their assigned vehicle doors
 * - Animates vehicle doors swinging open/closed during entry & exit
 * - Synchronizes seated passenger world positions & suspension orientation with zero teleporting
 * - Disembarks passengers safely beside the vehicle onto walkable terrain
 */
export class PassengerSystem {
  private readonly assignments = new Map<string, PassengerAssignment>();
  private readonly tmpSeatWorldPos = new THREE.Vector3();
  private readonly tmpMoveVec = new THREE.Vector3();
  private readonly tmpSeatYawQuat = new THREE.Quaternion();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  public clear(): void {
    this.assignments.clear();
  }

  public getAssignment(memberId: string): PassengerAssignment {
    let existing = this.assignments.get(memberId);
    if (!existing) {
      existing = {
        memberId,
        state: 'ON_FOOT',
        vehicleId: null,
        seatIndex: -1,
        seatRole: null,
        doorName: null,
        actionTimer: 0,
        boardingTimer: 0,
        entryWorldPos: new THREE.Vector3(),
        exitWorldPos: new THREE.Vector3(),
      };
      this.assignments.set(memberId, existing);
    }
    return existing;
  }

  public getStatus(memberId: string): {
    readonly state: SquadPassengerState;
    readonly seatRole: string | null;
    readonly vehicleId: string | null;
  } {
    const a = this.assignments.get(memberId);
    return a
      ? { state: a.state, seatRole: a.seatRole, vehicleId: a.vehicleId }
      : { state: 'ON_FOOT', seatRole: null, vehicleId: null };
  }

  public hasActivePassengers(vehicleId: string): boolean {
    for (const a of this.assignments.values()) {
      if (a.vehicleId === vehicleId && (a.state === 'BOARDING' || a.state === 'SEATED')) {
        return true;
      }
    }
    return false;
  }

  public hasAnyConvoyPassengers(vehicles: ReadonlyArray<DrivableVehicleRuntime>): boolean {
    for (const v of vehicles) {
      if (this.hasActivePassengers(v.id)) return true;
    }
    return false;
  }

  public hasAnyBoardingInProgress(vehicles: ReadonlyArray<DrivableVehicleRuntime>): boolean {
    const ids = new Set(vehicles.map((v) => v.id));
    for (const a of this.assignments.values()) {
      if (a.vehicleId && ids.has(a.vehicleId) && a.state === 'BOARDING') {
        return true;
      }
    }
    return false;
  }

  public getSeatedCountInConvoy(vehicles: ReadonlyArray<DrivableVehicleRuntime>): number {
    const ids = new Set(vehicles.map((v) => v.id));
    let count = 0;
    for (const a of this.assignments.values()) {
      if (a.vehicleId && ids.has(a.vehicleId) && a.state === 'SEATED') {
        count++;
      }
    }
    return count;
  }

  public getSeatedCountInVehicle(vehicleId: string): number {
    let count = 0;
    for (const a of this.assignments.values()) {
      if (a.vehicleId === vehicleId && a.state === 'SEATED') {
        count++;
      }
    }
    return count;
  }

  public getTotalActivePassengerCount(): number {
    let count = 0;
    for (const a of this.assignments.values()) {
      if (a.state === 'BOARDING' || a.state === 'SEATED') {
        count++;
      }
    }
    return count;
  }

  private computeDoorApproachWorld(
    v: DrivableVehicleRuntime,
    seat: VehicleSeatSlot,
    out: THREE.Vector3,
    lateralMeters?: number
  ): THREE.Vector3 {
    const hullHalfX = v.physics.config.hullHalfExtents[0];
    const hullHalfZ = v.physics.config.hullHalfExtents[2];
    const sideSign = seat.localOffset[0] >= 0 ? 1 : -1;
    const isRearBedApproach = seat.isBedSeat || seat.doorName === 'Tailgate';
    const latDist = lateralMeters ?? hullHalfX + 0.65;
    const localX = isRearBedApproach ? sideSign * 0.56 : sideSign * latDist;
    const localZ = isRearBedApproach ? hullHalfZ + 0.72 : seat.localOffset[2];
    const cosY = Math.cos(v.physics.yaw);
    const sinY = Math.sin(v.physics.yaw);
    const wx = v.physics.pos.x + localX * cosY + localZ * sinY;
    const wz = v.physics.pos.z - localX * sinY + localZ * cosY;
    return out.set(wx, v.physics.pos.y, wz);
  }

  public orderBoardVehicle(
    vehicle: DrivableVehicleRuntime,
    members: ReadonlyArray<PassengerAgent>,
    allowDriverSeat = vehicle.convoyRole === 'AI_ESCORT'
  ): number {
    if (vehicle.destroyed) return 0;

    // Collect available passenger seats (reserve seat 0 DRIVER on player-lead vehicle)
    const claimedIndices = new Set<number>();
    for (const a of this.assignments.values()) {
      if (a.vehicleId === vehicle.id && (a.state === 'BOARDING' || a.state === 'SEATED')) {
        claimedIndices.add(a.seatIndex);
      }
    }

    const freeSeats = vehicle.seats.filter(
      (s) =>
        (allowDriverSeat || s.index > 0) &&
        s.occupantId === null &&
        !claimedIndices.has(s.index)
    );
    let assignedCount = 0;

    // Preserve squad roster order when all eligible teammates fit; prioritize nearest teammates when a larger platoon competes for seats
    const eligible = members.filter((m) => {
      if (!m.alive) return false;
      const a = this.getAssignment(m.id);
      return !(a.vehicleId !== null && (a.state === 'BOARDING' || a.state === 'SEATED'));
    });
    const vx = vehicle.physics.pos.x;
    const vz = vehicle.physics.pos.z;
    const orderedMembers =
      eligible.length > freeSeats.length
        ? [...eligible].sort(
            (a, b) =>
              Math.hypot(a.pos.x - vx, a.pos.z - vz) - Math.hypot(b.pos.x - vx, b.pos.z - vz)
          )
        : eligible;

    for (const m of orderedMembers) {
      const a = this.getAssignment(m.id);
      const seat = freeSeats.shift();
      if (!seat) break;

      a.state = 'BOARDING';
      a.vehicleId = vehicle.id;
      a.seatIndex = seat.index;
      a.seatRole = seat.role;
      a.doorName = seat.doorName;
      a.actionTimer = 0;
      a.boardingTimer = 0;
      this.computeDoorApproachWorld(vehicle, seat, a.entryWorldPos);
      assignedCount++;
    }
    return assignedCount;
  }

  /**
   * Distributes an entire allied platoon (up to 29 AI soldiers) across a lead vehicle
   * and all overflow AI escort vehicles so nobody is left stranded behind.
   */
  public orderBoardConvoy(
    vehicles: ReadonlyArray<DrivableVehicleRuntime>,
    members: ReadonlyArray<PassengerAgent>
  ): number {
    const ordered = [...vehicles].sort((a, b) => a.convoyOrderIndex - b.convoyOrderIndex);
    let totalAssigned = 0;
    for (const veh of ordered) {
      if (veh.destroyed) continue;
      totalAssigned += this.orderBoardVehicle(veh, members, veh.convoyRole === 'AI_ESCORT');
    }
    return totalAssigned;
  }

  public orderDisembarkConvoy(
    vehicles: ReadonlyArray<DrivableVehicleRuntime>,
    members: ReadonlyArray<PassengerAgent>,
    sampleWalkableHeight: TerrainHeightSampler
  ): number {
    let totalDisembarked = 0;
    for (const veh of vehicles) {
      totalDisembarked += this.orderDisembarkVehicle(veh, members, sampleWalkableHeight);
    }
    return totalDisembarked;
  }

  public orderDisembarkVehicle(
    vehicle: DrivableVehicleRuntime,
    members: ReadonlyArray<PassengerAgent>,
    sampleWalkableHeight: TerrainHeightSampler
  ): number {
    let disembarkCount = 0;

    for (const m of members) {
      const a = this.assignments.get(m.id);
      if (!a || a.vehicleId !== vehicle.id) continue;

      if (a.state === 'BOARDING') {
        if (a.doorName) vehicle.doorOpenTarget[a.doorName] = 0;
        a.state = 'ON_FOOT';
        a.vehicleId = null;
        a.seatIndex = -1;
        a.seatRole = null;
        a.doorName = null;
        continue;
      }

      if (a.state === 'SEATED') {
        const seat = vehicle.seats[a.seatIndex];
        if (seat) {
          const hullLat = vehicle.physics.config.hullHalfExtents[0] + 1.05 + (seat.index % 2) * 0.45;
          this.computeDoorApproachWorld(vehicle, seat, a.exitWorldPos, hullLat);
          const stagger = ((seat.index % 3) - 1) * 0.7;
          a.exitWorldPos.x += stagger * Math.cos(vehicle.physics.yaw);
          a.exitWorldPos.z -= stagger * Math.sin(vehicle.physics.yaw);
          a.exitWorldPos.y = sampleWalkableHeight(a.exitWorldPos.x, a.exitWorldPos.z);
        } else {
          a.exitWorldPos.set(
            m.pos.x + 2.2,
            sampleWalkableHeight(m.pos.x + 2.2, m.pos.z),
            m.pos.z
          );
        }
        if (a.doorName) {
          vehicle.doorOpenTarget[a.doorName] = a.doorName === 'Tailgate' ? 1.48 : 1.05;
        }
        a.state = 'DISEMBARKING';
        a.actionTimer = 0;
        disembarkCount++;
      }
    }

    return disembarkCount;
  }

  public ejectAllOnDestroyed(
    vehicle: DrivableVehicleRuntime,
    members: ReadonlyArray<PassengerAgent>,
    sampleWalkableHeight: TerrainHeightSampler
  ): void {
    for (const m of members) {
      const a = this.assignments.get(m.id);
      if (!a || a.vehicleId !== vehicle.id) continue;
      const seat = vehicle.seats[a.seatIndex];
      if (seat && seat.occupantId === m.id) {
        seat.occupantId = null;
      }
      if (a.doorName) vehicle.doorOpenTarget[a.doorName] = 0;
      const out = this.computeDoorApproachWorld(vehicle, seat ?? vehicle.seats[1], this.tmpMoveVec, 2.4);
      m.pos.set(out.x, sampleWalkableHeight(out.x, out.z), out.z);
      m.rig.root.rotation.set(0, m.yaw, 0);
      a.state = 'ON_FOOT';
      a.vehicleId = null;
      a.seatIndex = -1;
      a.seatRole = null;
      a.doorName = null;
    }
  }

  public step(
    dt: number,
    members: ReadonlyArray<PassengerAgent>,
    vehicleManager: VehicleManager,
    sampleWalkableHeight: TerrainHeightSampler,
    mapDef: TacticalMapDefinition,
    nav: SquadNavigation
  ): void {
    const aliveNeighbors = members.filter((x) => x.alive);

    for (const m of members) {
      const a = this.getAssignment(m.id);

      if (!m.alive) {
        if (a.vehicleId && a.seatIndex >= 0) {
          const v = vehicleManager.vehicles.find((veh) => veh.id === a.vehicleId);
          const seat = v?.seats[a.seatIndex];
          if (seat && seat.occupantId === m.id) seat.occupantId = null;
          if (v && a.doorName) v.doorOpenTarget[a.doorName] = 0;
        }
        a.state = 'ON_FOOT';
        a.vehicleId = null;
        a.seatIndex = -1;
        a.seatRole = null;
        a.doorName = null;
        continue;
      }

      if (a.state === 'ON_FOOT') continue;

      const vehicle = vehicleManager.vehicles.find((v) => v.id === a.vehicleId);
      if (!vehicle || vehicle.destroyed) {
        if (vehicle && a.seatIndex >= 0) {
          const seat = vehicle.seats[a.seatIndex];
          if (seat && seat.occupantId === m.id) seat.occupantId = null;
        }
        a.state = 'ON_FOOT';
        a.vehicleId = null;
        a.seatIndex = -1;
        a.seatRole = null;
        a.doorName = null;
        m.rig.root.rotation.set(0, m.yaw, 0);
        continue;
      }

      const seat = vehicle.seats[a.seatIndex];
      if (!seat) {
        a.state = 'ON_FOOT';
        continue;
      }

      if (a.state === 'BOARDING') {
        this.computeDoorApproachWorld(vehicle, seat, a.entryWorldPos);
        const dx = a.entryWorldPos.x - m.pos.x;
        const dz = a.entryWorldPos.z - m.pos.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 3.2 && a.doorName) {
          vehicle.doorOpenTarget[a.doorName] = a.doorName === 'Tailgate' ? 1.48 : 1.05;
        }

        if (dist > 1.08 && a.boardingTimer < 6.0) {
          a.boardingTimer += dt;
          const [sx, sz] = nav.computeAvoidanceSteering(
            m.pos.x,
            m.pos.z,
            dx / dist,
            dz / dist,
            mapDef,
            aliveNeighbors,
            m.id
          );
          const speed = Math.min(5.8, Math.max(3.6, dist * 4.5));
          m.pos.x += sx * speed * dt;
          m.pos.z += sz * speed * dt;
          m.pos.y = THREE.MathUtils.damp(
            m.pos.y,
            sampleWalkableHeight(m.pos.x, m.pos.z),
            14,
            dt
          );
          m.yaw = Math.atan2(-sx, -sz);
          m.crouched = false;
          m.rig.updateAnimation(dt, m.pos, m.yaw, speed, false, false, false, false, undefined, false);
        } else {
          a.actionTimer += dt;
          if (a.actionTimer >= 0.16 || a.boardingTimer >= 6.0) {
            seat.occupantId = m.id;
            a.state = 'SEATED';
            a.actionTimer = 0;
            a.boardingTimer = 0;
            if (a.doorName && a.doorName !== 'Tailgate') {
              vehicle.doorOpenTarget[a.doorName] = 0;
            }
            this.syncSeatedTransform(dt, m, vehicle, seat);
          } else {
            m.rig.updateAnimation(dt, m.pos, m.yaw, 0, false, false, false, false, undefined, false);
          }
        }
      } else if (a.state === 'SEATED') {
        this.syncSeatedTransform(dt, m, vehicle, seat);
      } else if (a.state === 'DISEMBARKING') {
        a.actionTimer += dt;
        const progress = Math.min(1, a.actionTimer / 0.36);
        m.pos.x = THREE.MathUtils.lerp(m.pos.x, a.exitWorldPos.x, Math.min(1, dt * 11));
        m.pos.z = THREE.MathUtils.lerp(m.pos.z, a.exitWorldPos.z, Math.min(1, dt * 11));
        m.pos.y = sampleWalkableHeight(m.pos.x, m.pos.z);
        m.rig.root.rotation.set(0, m.yaw, 0);
        m.rig.updateAnimation(dt, m.pos, m.yaw, 2.8, false, false, false, false, undefined, false);

        if (progress >= 1) {
          if (seat.occupantId === m.id) {
            seat.occupantId = null;
          }
          if (a.doorName && a.doorName !== 'Tailgate') {
            vehicle.doorOpenTarget[a.doorName] = 0;
          }
          a.state = 'ON_FOOT';
          a.vehicleId = null;
          a.seatIndex = -1;
          a.seatRole = null;
          a.doorName = null;
          a.actionTimer = 0;
        }
      }
    }

    // Close rear Tailgate only once all bed troops finish boarding/disembarking
    for (const veh of vehicleManager.vehicles) {
      if (!veh.doors.Tailgate) continue;
      let tailgateBusy = false;
      for (const a of this.assignments.values()) {
        if (
          a.vehicleId === veh.id &&
          a.doorName === 'Tailgate' &&
          (a.state === 'BOARDING' || a.state === 'DISEMBARKING')
        ) {
          tailgateBusy = true;
          break;
        }
      }
      if (!tailgateBusy) {
        veh.doorOpenTarget.Tailgate = 0;
      }
    }
  }

  private syncSeatedTransform(
    dt: number,
    m: PassengerAgent,
    vehicle: DrivableVehicleRuntime,
    seat: VehicleSeatSlot
  ): void {
    vehicle.root.updateMatrixWorld(true);
    seat.anchor.getWorldPosition(this.tmpSeatWorldPos);
    m.pos.set(
      this.tmpSeatWorldPos.x,
      this.tmpSeatWorldPos.y - 0.5,
      this.tmpSeatWorldPos.z
    );
    m.yaw = vehicle.physics.yaw + seat.seatYawOffset;
    m.crouched = false;
    m.rig.updateAnimation(dt, m.pos, m.yaw, 0, false, false, false, false, undefined, true);
    this.tmpSeatYawQuat.setFromAxisAngle(this.yAxis, seat.seatYawOffset);
    m.rig.root.quaternion.copy(vehicle.root.quaternion).multiply(this.tmpSeatYawQuat);
  }
}
