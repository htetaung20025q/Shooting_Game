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
  },
  MEDIUM: {
    preset: 'MEDIUM',
    dprMax: 1.25,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    anisotropy: 4,
    lodNearMeters: 45,
    lodFarMeters: 115,
    vegetationDensityMultiplier: 0.65,
    maxDecals: 56,
    maxShellCasings: 24,
    maxSmokeParticles: 24,
    dynamicMuzzleLight: true,
    postProcessing: true,
    envMapIntensity: 0.85,
  },
  HIGH: {
    preset: 'HIGH',
    dprMax: 1.65,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    anisotropy: 8,
    lodNearMeters: 68,
    lodFarMeters: 165,
    vegetationDensityMultiplier: 0.9,
    maxDecals: 96,
    maxShellCasings: 45,
    maxSmokeParticles: 44,
    dynamicMuzzleLight: true,
    postProcessing: true,
    envMapIntensity: 1.05,
  },
  ULTRA: {
    preset: 'ULTRA',
    dprMax: 2.0,
    shadowsEnabled: true,
    shadowMapSize: 4096,
    anisotropy: 16,
    lodNearMeters: 95,
    lodFarMeters: 230,
    vegetationDensityMultiplier: 1.2,
    maxDecals: 150,
    maxShellCasings: 80,
    maxSmokeParticles: 72,
    dynamicMuzzleLight: true,
    postProcessing: true,
    envMapIntensity: 1.2,
  },
};
