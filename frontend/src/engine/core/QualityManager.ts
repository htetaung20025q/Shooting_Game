import type { GraphicsPreset } from '../../contracts/game.contracts';

export interface QualityProfile {
  readonly preset: GraphicsPreset;
  readonly dprMax: number;
  readonly renderScale: number;
  readonly cameraFarMeters: number;
  readonly fastShaders: boolean;
  readonly hudHz: number;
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
    renderScale: 0.72,
    cameraFarMeters: 300,
    fastShaders: true,
    hudHz: 12,
    shadowsEnabled: false,
    shadowMapSize: 512,
    anisotropy: 1,
    lodNearMeters: 22,
    lodFarMeters: 52,
    vegetationDensityMultiplier: 0.18,
    maxDecals: 16,
    maxShellCasings: 6,
    maxSmokeParticles: 6,
    dynamicMuzzleLight: false,
    postProcessing: false,
    envMapIntensity: 0.0,
    aoStrength: 0.0,
    rainEnabled: false,
  },
  MEDIUM: {
    preset: 'MEDIUM',
    dprMax: 1.0,
    renderScale: 0.9,
    cameraFarMeters: 540,
    fastShaders: false,
    hudHz: 16,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    anisotropy: 4,
    lodNearMeters: 42,
    lodFarMeters: 105,
    vegetationDensityMultiplier: 0.5,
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
    renderScale: 1.0,
    cameraFarMeters: 850,
    fastShaders: false,
    hudHz: 20,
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
    renderScale: 1.0,
    cameraFarMeters: 1200,
    fastShaders: false,
    hudHz: 20,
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
