import * as THREE from 'three';
import type { GameSettings } from '../../contracts/game.contracts';

const BASE_RAD_PER_PX = 0.00145;
const MAX_EVENT_DELTA_PX = 160;
const RENDER_SMOOTH_LAMBDA = 72; // Ultra-fast micro-smoothing: eliminates 125Hz polling judder with <15ms settling

export class FirstPersonCamera {
  public yaw = 0;
  public pitch = 0;

  private renderYaw = 0;
  private renderPitch = 0;
  private renderInitialized = false;

  private recoilPitchOffset = 0;
  private recoilYawOffset = 0;
  private recoilPitchVel = 0;
  private recoilYawVel = 0;

  private landingDip = 0;
  private landingDipVel = 0;
  private damageRoll = 0;

  private bobPhase = 0;
  public readonly bobOffset = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly bobWorldScratch = new THREE.Vector3();
  private strideRoll = 0;
  public lastMouseDeltaX = 0;
  public lastMouseDeltaY = 0;

  public setOrientation(yaw: number, pitch = 0): void {
    const clampedPitch = THREE.MathUtils.clamp(pitch, -Math.PI * 0.485, Math.PI * 0.485);
    this.yaw = yaw;
    this.pitch = clampedPitch;
    this.renderYaw = yaw;
    this.renderPitch = clampedPitch;
    this.renderInitialized = true;
    this.recoilPitchOffset = 0;
    this.recoilYawOffset = 0;
    this.recoilPitchVel = 0;
    this.recoilYawVel = 0;
    this.lastMouseDeltaX = 0;
    this.lastMouseDeltaY = 0;
  }

  public consumeMouseLook(
    dx: number,
    dy: number,
    settings: GameSettings,
    isAds: boolean,
    adsBlend?: number,
    currentFovDeg?: number
  ): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    // Reject browser PointerLock glitch spikes (e.g., Chromium/Linux sudden +/-400px jump frames)
    const clampedDx = THREE.MathUtils.clamp(dx, -MAX_EVENT_DELTA_PX, MAX_EVENT_DELTA_PX);
    const clampedDy = THREE.MathUtils.clamp(dy, -MAX_EVENT_DELTA_PX, MAX_EVENT_DELTA_PX);

    const effectiveAdsBlend =
      adsBlend !== undefined ? THREE.MathUtils.clamp(adsBlend, 0, 1) : isAds ? 1 : 0;

    // Continuous FOV-proportional scaling keeps sniper scopes & red dots smooth and consistent
    let fovScale = 1.0;
    if (currentFovDeg !== undefined && Number.isFinite(currentFovDeg) && currentFovDeg > 5) {
      const baseTan = Math.tan(THREE.MathUtils.degToRad(settings.fov * 0.5));
      const curTan = Math.tan(THREE.MathUtils.degToRad(currentFovDeg * 0.5));
      if (baseTan > 1e-4) {
        fovScale = THREE.MathUtils.clamp(curTan / baseTan, 0.16, 1.25);
      }
    }

    const adsMult = THREE.MathUtils.lerp(1.0, settings.adsSensitivityMultiplier, effectiveAdsBlend);
    const scale = BASE_RAD_PER_PX * settings.mouseSensitivity * adsMult * fovScale;
    const ySign = settings.invertY ? 1 : -1;

    this.yaw -= clampedDx * scale;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + clampedDy * scale * ySign,
      -Math.PI * 0.485,
      Math.PI * 0.485
    );
    if (!this.renderInitialized) {
      this.renderYaw = this.yaw;
      this.renderPitch = this.pitch;
      this.renderInitialized = true;
    }

    // Accumulate sub-frame deltas for smooth weapon sway on 500–1000 Hz gaming mice
    this.lastMouseDeltaX = THREE.MathUtils.clamp(this.lastMouseDeltaX + clampedDx * 0.55, -60, 60);
    this.lastMouseDeltaY = THREE.MathUtils.clamp(this.lastMouseDeltaY + clampedDy * 0.55, -60, 60);
  }

  public applyWeaponRecoil(pitchDeg: number, yawDegSigned: number): void {
    const pRad = THREE.MathUtils.degToRad(pitchDeg);
    const yRad = THREE.MathUtils.degToRad(yawDegSigned);
    this.recoilPitchVel += pRad * 16.0;
    this.recoilYawVel += yRad * 14.0;
  }

  public triggerLandingImpulse(fallSpeed: number): void {
    const strength = Math.min(0.22, Math.max(0.02, (fallSpeed - 3.5) * 0.024));
    this.landingDipVel -= strength * 9.5;
  }

  public triggerDamageFlinch(sideSign: number): void {
    this.damageRoll = THREE.MathUtils.clamp(this.damageRoll + sideSign * 0.045, -0.1, 0.1);
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    eyeWorldPos: THREE.Vector3,
    horizontalSpeed: number,
    grounded: boolean,
    isSprinting: boolean,
    isAds: boolean,
    baseFov: number,
    adsFov: number
  ): void {
    if (!this.renderInitialized) {
      this.renderYaw = this.yaw;
      this.renderPitch = this.pitch;
      this.renderInitialized = true;
    } else if (Math.abs(this.yaw - this.renderYaw) > 1.2 || Math.abs(this.pitch - this.renderPitch) > 1.2) {
      // Snap cleanly on programmatic teleport/spawn yaw changes
      this.renderYaw = this.yaw;
      this.renderPitch = this.pitch;
    } else {
      this.renderYaw = THREE.MathUtils.damp(this.renderYaw, this.yaw, RENDER_SMOOTH_LAMBDA, dt);
      this.renderPitch = THREE.MathUtils.damp(this.renderPitch, this.pitch, RENDER_SMOOTH_LAMBDA, dt);
    }

    // 1. Damped Spring Recoil Simulation
    this.recoilPitchOffset += this.recoilPitchVel * dt;
    this.recoilYawOffset += this.recoilYawVel * dt;
    this.recoilPitchVel = THREE.MathUtils.damp(this.recoilPitchVel, -this.recoilPitchOffset * 9.0, 14.0, dt);
    this.recoilYawVel = THREE.MathUtils.damp(this.recoilYawVel, -this.recoilYawOffset * 9.0, 14.0, dt);
    this.recoilPitchOffset = THREE.MathUtils.damp(this.recoilPitchOffset, 0, 8.5, dt);
    this.recoilYawOffset = THREE.MathUtils.damp(this.recoilYawOffset, 0, 8.5, dt);

    // 2. Landing Spring Dip
    this.landingDip += this.landingDipVel * dt;
    this.landingDipVel += (-this.landingDip * 48.0 - this.landingDipVel * 9.5) * dt;
    this.damageRoll = THREE.MathUtils.damp(this.damageRoll, 0, 9.0, dt);

    // 3. Weighted Human Stride Figure-8 Head Bobbing + Subtle Footstep Roll & Idle Breathing
    let targetStrideRoll = 0;
    if (grounded && horizontalSpeed > 0.35) {
      const freq = isSprinting ? 11.4 : 8.2;
      this.bobPhase += dt * freq * Math.min(1.22, horizontalSpeed / 5.2);
      const ampScale = isAds ? 0.14 : isSprinting ? 1.28 : 0.76;
      const lateralStep = Math.sin(this.bobPhase * 0.5);
      const verticalStep = Math.pow(Math.abs(Math.sin(this.bobPhase * 0.5)), 0.78) * 2 - 1;
      this.bobOffset.set(
        lateralStep * 0.024 * ampScale,
        verticalStep * 0.025 * ampScale,
        0
      );
      targetStrideRoll = -lateralStep * 0.0085 * ampScale;
    } else {
      this.bobPhase += dt * 1.45;
      const idleBreathY = Math.sin(this.bobPhase) * 0.004 * (isAds ? 0.2 : 1.0);
      this.bobOffset.x = THREE.MathUtils.damp(this.bobOffset.x, 0, 10, dt);
      this.bobOffset.y = THREE.MathUtils.damp(this.bobOffset.y, idleBreathY, 10, dt);
      this.bobOffset.z = 0;
    }
    this.strideRoll = THREE.MathUtils.damp(this.strideRoll, targetStrideRoll, 11.0, dt);

    // 4. Smooth ADS & Sprint FOV Transitions
    const targetFov = isAds ? adsFov : isSprinting && horizontalSpeed > 4.5 ? baseFov + 4.5 : baseFov;
    if (Math.abs(camera.fov - targetFov) > 0.02) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 13.5, dt);
      camera.updateProjectionMatrix();
    }

    // 5. Apply Final Camera Transform (YXZ Euler Order for FPS)
    const finalPitch = THREE.MathUtils.clamp(
      this.renderPitch + this.recoilPitchOffset,
      -Math.PI * 0.49,
      Math.PI * 0.49
    );
    const finalYaw = this.renderYaw + this.recoilYawOffset;
    camera.rotation.order = 'YXZ';
    camera.rotation.set(finalPitch, finalYaw, this.damageRoll + this.strideRoll);

    this.bobWorldScratch.copy(this.bobOffset).applyAxisAngle(this.upAxis, finalYaw);
    camera.position.set(
      eyeWorldPos.x + this.bobWorldScratch.x,
      eyeWorldPos.y + this.bobWorldScratch.y + this.landingDip,
      eyeWorldPos.z + this.bobWorldScratch.z
    );

    // Decay per-frame mouse delta for weapon sway
    this.lastMouseDeltaX = THREE.MathUtils.damp(this.lastMouseDeltaX, 0, 18, dt);
    this.lastMouseDeltaY = THREE.MathUtils.damp(this.lastMouseDeltaY, 0, 18, dt);
  }
}
