import type { GraphicsPreset } from '../../contracts/game.contracts';

export interface QualityProfile {
  readonly preset: GraphicsPreset;
  readonly dprMax: number;
  readonly shadowsEnabled: boolean;
  readonly shadowMapSize: number;
  readonly anisotropy: number;
  readonly lodNearMeters: number;
  readonly lodFarMeters: number;
  readonly vegetationDensityMultiplier: number;
  readonly maxDecals: number;
  readonly maxShellCasings: number;
  readonly maxSmokeParticles: number;
  readonly dynamicMuzzleLight: boolean;
  readonly postProcessing: boolean;
  readonly envMapIntensity: number;
  readonly aoStrength: number;
  readonly rainEnabled: boolean;
}

export const QUALITY_PROFILES: Record<GraphicsPreset, QualityProfile> = {
  LOW: {
    preset: 'LOW',
    dprMax: 1.0,
    shadowsEnabled: false,
    shadowMapSize: 512,
    anisotropy: 2,
    lodNearMeters: 28,
    lodFarMeters: 75,
    vegetationDensityMultiplier: 0.38,
    maxDecals: 28,
    maxShellCasings: 12,
    maxSmokeParticles: 12,
    dynamicMuzzleLight: false,
    postProcessing: false,
    envMapIntensity: 0.65,
    aoStrength: 0.0,
    rainEnabled: false,
  },
  MEDIUM: {
    preset: 'MEDIUM',
    dprMax: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    anisotropy: 4,
    lodNearMeters: 42,
    lodFarMeters: 105,
    vegetationDensityMultiplier: 0.55,
    maxDecals: 48,
    maxShellCasings: 20,
    maxSmokeParticles: 20,
    dynamicMuzzleLight: true,
    postProcessing: true,
    envMapIntensity: 0.85,
    aoStrength: 0.18,
    rainEnabled: true,
  },
  HIGH: {
    preset: 'HIGH',
    dprMax: 1.15,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    anisotropy: 8,
    lodNearMeters: 62,
    lodFarMeters: 150,
    vegetationDensityMultiplier: 0.72,
    maxDecals: 72,
    maxShellCasings: 32,
    maxSmokeParticles: 32,
    dynamicMuzzleLight: true,
    postProcessing: true,
    envMapIntensity: 1.0,
    aoStrength: 0.28,
    rainEnabled: true,
  },
  ULTRA: {
    preset: 'ULTRA',
    dprMax: 1.35,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    anisotropy: 8,
    lodNearMeters: 80,
    lodFarMeters: 195,
    vegetationDensityMultiplier: 0.9,
    maxDecals: 100,
    maxShellCasings: 48,
    maxSmokeParticles: 44,
    dynamicMuzzleLight: true,
    postProcessing: true,
    envMapIntensity: 1.1,
    aoStrength: 0.34,
    rainEnabled: true,
  },
};
