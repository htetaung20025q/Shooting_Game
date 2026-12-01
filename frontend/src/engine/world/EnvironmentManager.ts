import * as THREE from 'three';
import type { RegionId, WorldTimeOfDay } from '../../contracts/game.contracts';
import type { RegionManager } from './RegionManager';

export interface TimeOfDayLightingPreset {
  readonly skyColorHex: number;
  readonly zenithColorHex: number;
  readonly horizonColorHex: number;
  readonly fogColorHex: number;
  readonly fogMultiplier: number;
  readonly sunDir: readonly [number, number, number];
  readonly sunColorHex: number;
  readonly sunIntensityMult: number;
  readonly hemiIntensity: number;
  readonly sunShaftOpacity: number;
}

export const TIME_OF_DAY_PRESETS: Readonly<Record<WorldTimeOfDay, TimeOfDayLightingPreset>> = {
  DAWN: {
    skyColorHex: 0x9b796f,
    zenithColorHex: 0x263f66,
    horizonColorHex: 0xe29d6e,
    fogColorHex: 0xd0a48a,
    fogMultiplier: 1.25,
    sunDir: [0.82, 0.24, -0.52],
    sunColorHex: 0xffb36c,
    sunIntensityMult: 0.82,
    hemiIntensity: 0.95,
    sunShaftOpacity: 0.16,
  },
  DAY: {
    skyColorHex: 0x628292,
    zenithColorHex: 0x204b82,
    horizonColorHex: 0xb1c4bd,
    fogColorHex: 0x93aba0,
    fogMultiplier: 1.0,
    sunDir: [0.48, 0.56, -0.68],
    sunColorHex: 0xffeed0,
    sunIntensityMult: 0.9,
    hemiIntensity: 1.06,
    sunShaftOpacity: 0.1,
  },
  DUSK: {
    skyColorHex: 0x5c475e,
    zenithColorHex: 0x1a264a,
    horizonColorHex: 0xd66e46,
    fogColorHex: 0x8e6760,
    fogMultiplier: 1.2,
    sunDir: [-0.82, 0.19, 0.54],
    sunColorHex: 0xff8b4b,
    sunIntensityMult: 0.72,
    hemiIntensity: 0.84,
    sunShaftOpacity: 0.14,
  },
  NIGHT: {
    skyColorHex: 0x09101d,
    zenithColorHex: 0x050914,
    horizonColorHex: 0x18263b,
    fogColorHex: 0x111a28,
    fogMultiplier: 1.4,
    sunDir: [-0.36, 0.65, -0.67],
    sunColorHex: 0x7ca2d6,
    sunIntensityMult: 0.34,
    hemiIntensity: 0.42,
    sunShaftOpacity: 0.02,
  },
};

export interface EnvironmentUpdateTargets {
  readonly scene: THREE.Scene;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly skyUniforms?: {
    readonly uSunDir: { value: THREE.Vector3 };
    readonly uHorizonColor?: { value: THREE.Color };
    readonly uZenithColor?: { value: THREE.Color };
  };
  readonly sunShaftOpacityUniform?: { value: number };
}

/**
 * Dynamically blends lighting, sky dome, fog density/color, and cascading sun shadow
 * anchor across all 7 regions and DAWN/DAY/DUSK/NIGHT time presets.
 */
export class EnvironmentManager {
  public currentRegionId: RegionId = 'MILITARY_CAMP';
  public currentTimeOfDay: WorldTimeOfDay = 'DAY';

  private readonly tmpSky = new THREE.Color();
  private readonly tmpFog = new THREE.Color();
  private readonly tmpSun = new THREE.Color();
  private readonly tmpHemiSky = new THREE.Color();
  private readonly tmpHemiGnd = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpZenith = new THREE.Color();
  private readonly tmpSunDir = new THREE.Vector3();

  public constructor(private readonly regions: RegionManager) {}

  public update(
    dt: number,
    focusX: number,
    focusZ: number,
    timeOfDay: WorldTimeOfDay,
    targets: EnvironmentUpdateTargets
  ): RegionId {
    const region = this.regions.resolveRegionAtPosition(focusX, focusZ);
    this.currentRegionId = region.id;
    this.currentTimeOfDay = timeOfDay;

    const tod = TIME_OF_DAY_PRESETS[timeOfDay];
    const regAtm = region.atmosphere;
    const blend = Math.min(1, dt * 1.8);

    // Blend region identity color (Day) with Time-of-Day tint
    this.tmpSky.setHex(regAtm.skyColorHex).lerp(new THREE.Color(tod.skyColorHex), timeOfDay === 'DAY' ? 0.35 : 0.78);
    this.tmpFog.setHex(regAtm.fogColorHex).lerp(new THREE.Color(tod.fogColorHex), timeOfDay === 'DAY' ? 0.35 : 0.8);
    this.tmpSun.setHex(regAtm.sunColorHex).lerp(new THREE.Color(tod.sunColorHex), timeOfDay === 'DAY' ? 0.45 : 0.85);
    this.tmpHemiSky.setHex(regAtm.hemiSkyHex).lerp(new THREE.Color(tod.horizonColorHex), timeOfDay === 'DAY' ? 0.18 : 0.65);
    this.tmpHemiGnd.setHex(regAtm.hemiGroundHex);

    if (targets.scene.background instanceof THREE.Color) {
      targets.scene.background.lerp(this.tmpSky, blend);
    }
    if (targets.scene.fog instanceof THREE.FogExp2) {
      targets.scene.fog.color.lerp(this.tmpFog, blend);
      const targetDensity = regAtm.fogDensity * tod.fogMultiplier;
      targets.scene.fog.density = THREE.MathUtils.lerp(targets.scene.fog.density, targetDensity, blend);
    }

    targets.sunLight.color.lerp(this.tmpSun, blend);
    targets.sunLight.intensity = THREE.MathUtils.lerp(
      targets.sunLight.intensity,
      regAtm.sunIntensity * tod.sunIntensityMult,
      blend
    );
    targets.hemiLight.color.lerp(this.tmpHemiSky, blend);
    targets.hemiLight.groundColor.lerp(this.tmpHemiGnd, blend);
    targets.hemiLight.intensity = THREE.MathUtils.lerp(
      targets.hemiLight.intensity,
      tod.hemiIntensity,
      blend
    );

    // Texel-snap directional shadow frustum around active focus to eliminate shadow edge shimmer!
    this.tmpSunDir.set(tod.sunDir[0], tod.sunDir[1], tod.sunDir[2]).normalize();
    const shadowHalfExtent = Math.max(24, Math.abs(targets.sunLight.shadow.camera.right) || 78);
    const shadowTexels = Math.max(512, targets.sunLight.shadow.mapSize.x || 1024);
    const texelStep = (shadowHalfExtent * 2) / shadowTexels;
    const snapX = Math.round(focusX / texelStep) * texelStep;
    const snapZ = Math.round(focusZ / texelStep) * texelStep;
    targets.sunLight.position.set(
      snapX + this.tmpSunDir.x * 130,
      Math.max(18, this.tmpSunDir.y * 130),
      snapZ + this.tmpSunDir.z * 130
    );
    targets.sunLight.target.position.set(snapX, 0, snapZ);
    targets.sunLight.target.updateMatrixWorld();

    if (targets.skyUniforms) {
      targets.skyUniforms.uSunDir.value.lerp(this.tmpSunDir, blend).normalize();
      if (targets.skyUniforms.uHorizonColor) {
        this.tmpHorizon.setHex(tod.horizonColorHex);
        targets.skyUniforms.uHorizonColor.value.lerp(this.tmpHorizon, blend);
      }
      if (targets.skyUniforms.uZenithColor) {
        this.tmpZenith.setHex(tod.zenithColorHex);
        targets.skyUniforms.uZenithColor.value.lerp(this.tmpZenith, blend);
      }
    }

    if (targets.sunShaftOpacityUniform) {
      targets.sunShaftOpacityUniform.value = THREE.MathUtils.lerp(
        targets.sunShaftOpacityUniform.value,
        tod.sunShaftOpacity,
        blend
      );
    }

    return region.id;
  }
}
