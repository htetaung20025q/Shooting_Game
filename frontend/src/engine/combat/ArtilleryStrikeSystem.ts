import * as THREE from 'three';
import {
  ArtilleryPinSchema,
  type ArtilleryHudState,
  type ArtilleryPin,
  type FactionId,
  type MinimapEntity,
} from '../../contracts/game.contracts';

export const ARTILLERY_120MM_CONFIG = {
  CALIBER_LABEL: '120MM HE ARTILLERY',
  CALIBER_LABEL_MM: '၁၂၀ မမ လက်နက်ကြီး',
  MAX_SALVOS: 6,
  SHELLS_PER_SALVO: 3,
  SALVO_STAGGER_SEC: 0.58,
  COOLDOWN_SEC: 8.0,
  BLAST_RADIUS_METERS: 18.0,
  MAX_DAMAGE: 280,
  APEX_ALTITUDE_METERS: 165.0,
  DESCENT_SPEED_MPS: 86.0,
  DISPERSION_METERS: 6.5,
  DIRECT_AIM_MAX_RANGE_METERS: 550.0,
} as const;

export interface PendingArtilleryShell {
  readonly id: string;
  readonly targetX: number;
  readonly targetZ: number;
  readonly attackerFaction: FactionId;
  readonly attackerCallsign: string;
  launchDelaySec: number;
}

export interface ActiveArtilleryShell {
  readonly id: string;
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  readonly targetX: number;
  readonly targetZ: number;
  readonly targetGroundY: number;
  readonly attackerFaction: FactionId;
  readonly attackerCallsign: string;
  readonly group: THREE.Group | null;
  smokeTimer: number;
  whistlePlayed: boolean;
}

export interface ArtilleryLaunchEvent {
  readonly shellId: string;
  readonly targetX: number;
  readonly targetZ: number;
  readonly startPos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  readonly targetGroundY: number;
  readonly attackerFaction: FactionId;
  readonly attackerCallsign: string;
}

export interface ArtilleryImpactEvent {
  readonly shellId: string;
  readonly impactPoint: THREE.Vector3;
  readonly blastRadiusMeters: number;
  readonly maxDamage: number;
  readonly attackerFaction: FactionId;
  readonly attackerCallsign: string;
}

function clampCoord(val: number, halfExtent: number): number {
  const limit = Math.max(40, halfExtent - 6);
  return Math.max(-limit, Math.min(limit, Math.round(val)));
}

/**
 * Pure domain service for Position 4: 120mm Heavy Mortar / Howitzer Artillery Support.
 * Handles map-pinned and crosshair-designated target coordinates, atomic ammo/cooldown
 * enforcement, staggered 3-shell barrage scheduling, and ballistic descent physics.
 */
export class ArtilleryStrikeSystem {
  public equipped = false;
  private salvosRemaining: number = ARTILLERY_120MM_CONFIG.MAX_SALVOS;
  private cooldownSec = 0;
  private pinnedTarget: ArtilleryPin | null = null;
  private readonly pendingShells: PendingArtilleryShell[] = [];
  public readonly activeShells: ActiveArtilleryShell[] = [];
  private shellSeq = 0;

  public reset(onRemoveMesh?: (group: THREE.Group) => void): void {
    this.equipped = false;
    this.salvosRemaining = ARTILLERY_120MM_CONFIG.MAX_SALVOS;
    this.cooldownSec = 0;
    this.pinnedTarget = null;
    this.pendingShells.length = 0;
    for (const s of this.activeShells) {
      if (s.group && onRemoveMesh) {
        onRemoveMesh(s.group);
      }
    }
    this.activeShells.length = 0;
  }

  public setPin(
    x: number,
    z: number,
    boundsHalfX: number,
    boundsHalfZ: number
  ): ArtilleryPin | null {
    const parsed = ArtilleryPinSchema.safeParse({ x, z });
    if (!parsed.success) return null;
    const clamped: ArtilleryPin = {
      x: clampCoord(parsed.data.x, boundsHalfX),
      z: clampCoord(parsed.data.z, boundsHalfZ),
    };
    this.pinnedTarget = clamped;
    return clamped;
  }

  public clearPin(): void {
    this.pinnedTarget = null;
  }

  public getPin(): ArtilleryPin | null {
    return this.pinnedTarget;
  }

  public canFire(): boolean {
    return this.salvosRemaining > 0 && this.cooldownSec <= 0;
  }

  public getSalvosRemaining(): number {
    return this.salvosRemaining;
  }

  public getCooldownSec(): number {
    return this.cooldownSec;
  }

  /**
   * Atomically consumes 1 salvo, starts reload cooldown, and schedules 3 staggered 120mm HE shells
   * around the validated target coordinate.
   */
  public fireSalvo(params: {
    readonly targetX: number;
    readonly targetZ: number;
    readonly boundsHalfX: number;
    readonly boundsHalfZ: number;
    readonly attackerFaction: FactionId;
    readonly attackerCallsign: string;
    readonly rng?: () => number;
  }): { readonly ok: boolean; readonly reason?: 'NO_AMMO' | 'COOLDOWN' | 'INVALID_TARGET'; readonly pin?: ArtilleryPin } {
    if (this.salvosRemaining <= 0) {
      return { ok: false, reason: 'NO_AMMO' };
    }
    if (this.cooldownSec > 0) {
      return { ok: false, reason: 'COOLDOWN' };
    }
    const pin = this.setPin(
      params.targetX,
      params.targetZ,
      params.boundsHalfX,
      params.boundsHalfZ
    );
    if (!pin) {
      return { ok: false, reason: 'INVALID_TARGET' };
    }

    // Atomic state mutation before queuing shells prevents double-fire / TOCTOU races
    this.salvosRemaining -= 1;
    this.cooldownSec = ARTILLERY_120MM_CONFIG.COOLDOWN_SEC;

    const rand = params.rng ?? Math.random;
    for (let i = 0; i < ARTILLERY_120MM_CONFIG.SHELLS_PER_SALVO; i++) {
      // First shell hits near bullseye (±2.2m), follow-up shells bracket the target (±6.5m)
      const spreadMax = i === 0 ? 2.2 : ARTILLERY_120MM_CONFIG.DISPERSION_METERS;
      const angle = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * spreadMax;
      const sx = clampCoord(pin.x + Math.cos(angle) * r, params.boundsHalfX);
      const sz = clampCoord(pin.z + Math.sin(angle) * r, params.boundsHalfZ);
      this.shellSeq += 1;
      this.pendingShells.push({
        id: `arty120_${this.shellSeq}`,
        targetX: sx,
        targetZ: sz,
        attackerFaction: params.attackerFaction,
        attackerCallsign: params.attackerCallsign,
        launchDelaySec: i * ARTILLERY_120MM_CONFIG.SALVO_STAGGER_SEC,
      });
    }

    return { ok: true, pin };
  }

  public step(params: {
    readonly dt: number;
    readonly sampleGroundY: (x: number, z: number) => number;
    readonly createShellMesh?: (pos: THREE.Vector3) => THREE.Group;
    readonly onShellLaunched?: (ev: ArtilleryLaunchEvent) => void;
    readonly onShellWhistle?: (pos: THREE.Vector3) => void;
    readonly onShellSmoke?: (pos: THREE.Vector3) => void;
    readonly onShellImpact: (ev: ArtilleryImpactEvent) => void;
    readonly onRemoveMesh?: (group: THREE.Group) => void;
  }): void {
    const dt = Math.max(0, Math.min(0.1, params.dt));
    if (this.cooldownSec > 0) {
      this.cooldownSec = Math.max(0, this.cooldownSec - dt);
    }

    // 1. Launch staggered shells from high ballistic trajectory above target
    for (let i = this.pendingShells.length - 1; i >= 0; i--) {
      const p = this.pendingShells[i];
      p.launchDelaySec -= dt;
      if (p.launchDelaySec > 0) continue;

      this.pendingShells.splice(i, 1);
      const groundY = params.sampleGroundY(p.targetX, p.targetZ);
      const apexY = groundY + ARTILLERY_120MM_CONFIG.APEX_ALTITUDE_METERS;
      // High-angle 120mm mortar/howitzer entry (~76 deg steep ballistic plunge)
      const lateralOffsetX = -28;
      const lateralOffsetZ = -18;
      const startPos = new THREE.Vector3(p.targetX + lateralOffsetX, apexY, p.targetZ + lateralOffsetZ);
      const impactTarget = new THREE.Vector3(p.targetX, groundY, p.targetZ);
      const flightDir = impactTarget.clone().sub(startPos).normalize();
      const vel = flightDir.multiplyScalar(ARTILLERY_120MM_CONFIG.DESCENT_SPEED_MPS);
      const group = params.createShellMesh ? params.createShellMesh(startPos) : null;

      this.activeShells.push({
        id: p.id,
        pos: startPos.clone(),
        vel,
        targetX: p.targetX,
        targetZ: p.targetZ,
        targetGroundY: groundY,
        attackerFaction: p.attackerFaction,
        attackerCallsign: p.attackerCallsign,
        group,
        smokeTimer: 0,
        whistlePlayed: false,
      });

      params.onShellLaunched?.({
        shellId: p.id,
        targetX: p.targetX,
        targetZ: p.targetZ,
        startPos,
        vel,
        targetGroundY: groundY,
        attackerFaction: p.attackerFaction,
        attackerCallsign: p.attackerCallsign,
      });
    }

    // 2. Step descending 120mm shells & detonate on ground contact
    for (let i = this.activeShells.length - 1; i >= 0; i--) {
      const s = this.activeShells[i];
      s.vel.y -= 14.5 * dt; // Gravity acceleration on terminal plunge
      s.pos.addScaledVector(s.vel, dt);

      if (s.group) {
        s.group.position.copy(s.pos);
        s.group.lookAt(s.pos.clone().add(s.vel));
      }

      if (!s.whistlePlayed && s.pos.y - s.targetGroundY <= 92) {
        s.whistlePlayed = true;
        params.onShellWhistle?.(s.pos.clone());
      }

      s.smokeTimer += dt;
      if (s.smokeTimer >= 0.028) {
        s.smokeTimer = 0;
        params.onShellSmoke?.(s.pos.clone());
      }

      const groundNow = params.sampleGroundY(s.pos.x, s.pos.z);
      if (s.pos.y <= groundNow + 0.25) {
        const impactPoint = new THREE.Vector3(s.pos.x, groundNow + 0.15, s.pos.z);
        if (s.group && params.onRemoveMesh) {
          params.onRemoveMesh(s.group);
        }
        this.activeShells.splice(i, 1);
        params.onShellImpact({
          shellId: s.id,
          impactPoint,
          blastRadiusMeters: ARTILLERY_120MM_CONFIG.BLAST_RADIUS_METERS,
          maxDamage: ARTILLERY_120MM_CONFIG.MAX_DAMAGE,
          attackerFaction: s.attackerFaction,
          attackerCallsign: s.attackerCallsign,
        });
      }
    }
  }

  public getMinimapEntities(): readonly MinimapEntity[] {
    if (!this.pinnedTarget) return [];
    return [
      {
        id: 'artillery_120mm_pin',
        x: this.pinnedTarget.x,
        z: this.pinnedTarget.z,
        yaw: 0,
        type: 'OBJECTIVE',
        label: '120MM ARTILLERY',
      },
    ];
  }

  public getHudState(params: {
    readonly available: boolean;
    readonly isPrepared: boolean;
    readonly prepareProgressPct: number;
    readonly playerX: number;
    readonly playerZ: number;
    readonly aimDistanceMeters: number | null;
  }): ArtilleryHudState {
    const pinnedDist = this.pinnedTarget
      ? Math.round(
          Math.hypot(this.pinnedTarget.x - params.playerX, this.pinnedTarget.z - params.playerZ)
        )
      : null;

    let soonestEta: number | null = null;
    for (const s of this.activeShells) {
      const remY = Math.max(0, s.pos.y - s.targetGroundY);
      const speedY = Math.max(20, Math.abs(s.vel.y));
      const eta = remY / speedY;
      if (soonestEta === null || eta < soonestEta) {
        soonestEta = eta;
      }
    }
    if (soonestEta === null && this.pendingShells.length > 0) {
      soonestEta = Math.max(0.2, this.pendingShells[0].launchDelaySec + 1.8);
    }

    return {
      available: params.available,
      equipped: params.available && this.equipped,
      isPrepared: params.available && this.equipped && params.isPrepared,
      prepareProgressPct: params.available && this.equipped ? params.prepareProgressPct : 0,
      salvosRemaining: this.salvosRemaining,
      maxSalvos: ARTILLERY_120MM_CONFIG.MAX_SALVOS,
      shellsPerSalvo: ARTILLERY_120MM_CONFIG.SHELLS_PER_SALVO,
      blastRadiusMeters: ARTILLERY_120MM_CONFIG.BLAST_RADIUS_METERS,
      cooldownSec: Number(this.cooldownSec.toFixed(1)),
      maxCooldownSec: ARTILLERY_120MM_CONFIG.COOLDOWN_SEC,
      pinnedTarget: this.pinnedTarget,
      pinnedDistanceMeters: pinnedDist,
      aimDistanceMeters: params.aimDistanceMeters,
      incomingShellsCount: this.activeShells.length + this.pendingShells.length,
      nextImpactSec: soonestEta !== null ? Number(soonestEta.toFixed(1)) : null,
    };
  }
}
