import * as THREE from 'three';
import type { GameSettings } from '../../contracts/game.contracts';

export class FirstPersonCamera {
  public yaw = 0;
  public pitch = 0;

  private recoilPitchOffset = 0;
  private recoilYawOffset = 0;
  private recoilPitchVel = 0;
  private recoilYawVel = 0;

  private landingDip = 0;
  private landingDipVel = 0;
  private damageRoll = 0;

  private bobPhase = 0;
  public readonly bobOffset = new THREE.Vector3();
  public lastMouseDeltaX = 0;
  public lastMouseDeltaY = 0;

  public consumeMouseLook(
    dx: number,
    dy: number,
    settings: GameSettings,
    isAds: boolean
  ): void {
    const baseRadPerPx = 0.0021 * settings.mouseSensitivity;
    const scale = isAds ? baseRadPerPx * settings.adsSensitivityMultiplier : baseRadPerPx;
    const ySign = settings.invertY ? 1 : -1;

    this.yaw -= dx * scale;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + dy * scale * ySign,
      -Math.PI * 0.485,
      Math.PI * 0.485
    );
    this.lastMouseDeltaX = dx;
    this.lastMouseDeltaY = dy;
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

    // 3. Velocity-Driven Figure-8 Head Bobbing
    if (grounded && horizontalSpeed > 0.35) {
      const freq = isSprinting ? 13.2 : 9.4;
      this.bobPhase += dt * freq * Math.min(1.25, horizontalSpeed / 5.2);
      const ampScale = isAds ? 0.18 : isSprinting ? 1.35 : 0.78;
      this.bobOffset.set(
        Math.cos(this.bobPhase * 0.5) * 0.022 * ampScale,
        Math.abs(Math.sin(this.bobPhase)) * 0.032 * ampScale,
        0
      );
    } else {
      this.bobOffset.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dt * 10));
    }

    // 4. Smooth ADS & Sprint FOV Transitions
    const targetFov = isAds ? adsFov : isSprinting && horizontalSpeed > 4.5 ? baseFov + 4.5 : baseFov;
    if (Math.abs(camera.fov - targetFov) > 0.02) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 13.5, dt);
      camera.updateProjectionMatrix();
    }

    // 5. Apply Final Camera Transform (YXZ Euler Order for FPS)
    const finalPitch = THREE.MathUtils.clamp(
      this.pitch + this.recoilPitchOffset,
      -Math.PI * 0.49,
      Math.PI * 0.49
    );
    const finalYaw = this.yaw + this.recoilYawOffset;
    camera.rotation.order = 'YXZ';
    camera.rotation.set(finalPitch, finalYaw, this.damageRoll);

    const localBob = this.bobOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), finalYaw);
    camera.position.set(
      eyeWorldPos.x + localBob.x,
      eyeWorldPos.y + localBob.y + this.landingDip,
      eyeWorldPos.z + localBob.z
    );

    // Decay per-frame mouse delta for weapon sway
    this.lastMouseDeltaX = THREE.MathUtils.damp(this.lastMouseDeltaX, 0, 18, dt);
    this.lastMouseDeltaY = THREE.MathUtils.damp(this.lastMouseDeltaY, 0, 18, dt);
  }
}
