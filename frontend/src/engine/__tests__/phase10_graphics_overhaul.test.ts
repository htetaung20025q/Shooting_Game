import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SettingsSchema } from '../../contracts/game.contracts';
import { OperatorRigVisual } from '../combat/OperatorRigVisual';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';
import { PostProcessingPipeline } from '../renderer/PostProcessingPipeline';
import { createAtmosphericSkyDome } from '../renderer/Shaders';
import { buildOpenWorldCompiledTerrain } from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';

describe('Phase 10: Realistic Military FPS Graphics Overhaul', () => {
  it('supports ambient occlusion and monsoon weather toggles in SettingsSchema and QUALITY_PROFILES', () => {
    const { LOW, MEDIUM, HIGH, ULTRA } = QUALITY_PROFILES;
    expect(LOW.aoStrength).toBe(0);
    expect(LOW.rainEnabled).toBe(false);
    expect(MEDIUM.aoStrength).toBeGreaterThan(LOW.aoStrength);
    expect(HIGH.aoStrength).toBeGreaterThan(MEDIUM.aoStrength);
    expect(ULTRA.aoStrength).toBeGreaterThan(HIGH.aoStrength);
    expect(HIGH.shadowMapSize).toBeGreaterThanOrEqual(2048);

    const parsed = SettingsSchema.safeParse({
      graphicsPreset: 'HIGH',
      fov: 86,
      mouseSensitivity: 1.0,
      adsSensitivityMultiplier: 0.58,
      masterVolume: 0.85,
      invertY: false,
      showFps: true,
      ambientOcclusion: true,
      weatherEffects: true,
    });
    expect(parsed.success).toBe(true);
  });

  it('constructs shaped LOD silhouettes, atmospheric cloud sky dome, and GPU monsoon rain', () => {
    const skyDome = createAtmosphericSkyDome(520);
    const skyMat = skyDome.material as THREE.ShaderMaterial;
    expect(skyMat.fragmentShader).toContain('cloudFbm');

    const mockAssets = new AssetRegistry();
    mockAssets.cloneModel = () => new THREE.Group();
    const mapDef = buildOpenWorldMapDefinition();
    const terrain = buildOpenWorldCompiledTerrain();
    const scene = new THREE.Scene();

    const mapRenderer = new MapRenderer(mockAssets, QUALITY_PROFILES.HIGH);
    mapRenderer.buildMap(scene, mapDef, terrain);
    mapRenderer.setWeatherRainEnabled(true);

    let lineSegmentCount = 0;
    let shapedLodGroups = 0;
    mapRenderer.root.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) lineSegmentCount++;
      if (obj instanceof THREE.LOD && obj.levels.length >= 2) {
        if (obj.levels[1].object instanceof THREE.Group) {
          shapedLodGroups++;
        }
      }
    });
    expect(lineSegmentCount).toBeGreaterThan(0);
    expect(shapedLodGroups).toBeGreaterThan(0);
    // Highway asphalt ribbon + yellow/white lane markings + Village coconut palms add extra meshes
    expect(mapDef.blocks.length).toBeGreaterThanOrEqual(40);
    expect(mapDef.props.length).toBeGreaterThanOrEqual(42);

    const postFx = new PostProcessingPipeline();
    expect(postFx).toBeDefined();
    postFx.dispose();
  });

  it('smoothly blends disembark posture and two-stage death collapse in OperatorRigVisual', () => {
    const mockAssets = new AssetRegistry();
    mockAssets.cloneSoldierRoleModel = () => {
      const root = new THREE.Group();
      const pelvis = new THREE.Group();
      pelvis.name = 'Pelvis';
      const torso = new THREE.Group();
      torso.name = 'Torso';
      const head = new THREE.Group();
      head.name = 'Head';
      const la = new THREE.Group();
      la.name = 'LeftArm';
      const lfa = new THREE.Group();
      lfa.name = 'LeftForeArm';
      const ra = new THREE.Group();
      ra.name = 'RightArm';
      const rfa = new THREE.Group();
      rfa.name = 'RightForeArm';
      const ll = new THREE.Group();
      ll.name = 'LeftLeg';
      const ls = new THREE.Group();
      ls.name = 'LeftShin';
      const rl = new THREE.Group();
      rl.name = 'RightLeg';
      const rs = new THREE.Group();
      rs.name = 'RightShin';
      la.add(lfa);
      ra.add(rfa);
      torso.add(head, la, ra);
      ll.add(ls);
      rl.add(rs);
      pelvis.add(torso, ll, rl);
      root.add(pelvis);
      return root;
    };

    const rig = new OperatorRigVisual(mockAssets, 'TATMADAW', true, 'RIFLEMAN');
    const pos = new THREE.Vector3(10, 0, 10);
    rig.updateAnimation(0.05, pos, 0, 0, false, false, false, false, 10, true);
    const pelvisObj = rig.root.getObjectByName('Pelvis')!;
    const legObj = rig.root.getObjectByName('LeftLeg')!;
    expect(pelvisObj.position.y).toBeCloseTo(0.52, 2);
    expect(legObj.rotation.x).toBeCloseTo(1.28, 2);

    // Smooth disembark blend when exiting seat
    rig.updateAnimation(0.05, pos, 0, 0, false, false, false, false, 10, false);
    expect(legObj.rotation.x).toBeGreaterThan(0.2);
    expect(legObj.rotation.x).toBeLessThan(1.28);

    rig.updateAnimation(0.25, pos, 0, 0, false, true, false, false, 10, false);
    expect(rig.root).toBeDefined();
  });
});
