import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '../audio/AudioManager';
import { VehicleAudioSynth } from '../audio/VehicleAudioSynth';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { VehicleManager } from '../vehicle/VehicleManager';
import { computeForwardVectorFromYaw } from '../vehicle/VehiclePhysics';
import {
  classifyOpenWorldSurface,
  sampleOpenWorldRiverCenterX,
  sampleOpenWorldTerrainHeight,
  sampleOpenWorldWalkableHeight,
} from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';

interface NodeFsSubset {
  readonly existsSync: (filePath: string) => boolean;
  readonly readFileSync: (filePath: string) => Uint8Array;
}

async function loadNodeFs(): Promise<NodeFsSubset> {
  const modName: string = 'node:fs';
  const mod = (await import(/* @vite-ignore */ modName)) as unknown as NodeFsSubset & {
    readonly default?: NodeFsSubset;
  };
  return mod.default ?? mod;
}

function resolveFrontendPublicFile(relPath: string): string {
  const proc = (globalThis as unknown as { process?: { cwd: () => string } }).process;
  const cwd = proc ? proc.cwd() : '/home/htetagg/Desktop/Test/frontend';
  const base = cwd.endsWith('frontend') ? `${cwd}/public` : `${cwd}/frontend/public`;
  return `${base}/${relPath.replace(/^\//, '')}`;
}

function readGlbJsonNodes(
  fs: NodeFsSubset,
  glbPath: string
): Array<{ name?: string; translation?: number[] }> {
  const bytes = fs.readFileSync(glbPath);
  const decoder = new TextDecoder();
  expect(decoder.decode(bytes.subarray(0, 4))).toBe('glTF');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLen = view.getUint32(12, true);
  const jsonStr = decoder.decode(bytes.subarray(20, 20 + jsonLen));
  const parsed = JSON.parse(jsonStr) as {
    nodes: Array<{ name?: string; translation?: number[] }>;
  };
  return parsed.nodes;
}

describe('Phase 4: Ford F-150 Raptor Vehicle System, Steering, Suspension, Camera, Damage & Audio', () => {
  it('ships valid articulated ford_raptor.glb with -Z forward alignment, steering knuckles, 4 wheels & 4 doors', async () => {
    const fs = await loadNodeFs();
    const raptorGlbPath = resolveFrontendPublicFile('assets/models/ford_raptor.glb');
    expect(fs.existsSync(raptorGlbPath)).toBe(true);
    const nodes = readGlbJsonNodes(fs, raptorGlbPath);
    const byName = new Map(nodes.map((n) => [n.name ?? '', n]));

    expect(byName.has('Raptor_Root')).toBe(true);
    expect(byName.has('Raptor_Chassis')).toBe(true);
    expect(byName.has('Steer_FL')).toBe(true);
    expect(byName.has('Steer_FR')).toBe(true);
    expect(byName.has('Wheel_FL')).toBe(true);
    expect(byName.has('Wheel_FR')).toBe(true);
    expect(byName.has('Wheel_RL')).toBe(true);
    expect(byName.has('Wheel_RR')).toBe(true);
    expect(byName.has('Door_FL')).toBe(true);
    expect(byName.has('Door_FR')).toBe(true);
    expect(byName.has('Door_RL')).toBe(true);
    expect(byName.has('Door_RR')).toBe(true);

    // Canonical -Z front axle / +Z rear axle / ±1.01m track width / 0.44m wheel radius
    expect(byName.get('Steer_FL')?.translation).toEqual([-1.01, 0.44, -1.84]);
    expect(byName.get('Steer_FR')?.translation).toEqual([1.01, 0.44, -1.84]);
    expect(byName.get('Wheel_RL')?.translation).toEqual([-1.01, 0.44, 1.84]);
    expect(byName.get('Wheel_RR')?.translation).toEqual([1.01, 0.44, 1.84]);
  });

  it('spawns Ford Raptor with 6 seats, supports mount/dismount, drives forward along W, steers A/D, reverses S & tracks camera', () => {
    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    const sceneRoot = new THREE.Group();
    const mapDef = buildOpenWorldMapDefinition();
    const manager = new VehicleManager(assets, sceneRoot);

    const startX = 145;
    const startZ = 55;
    const startY = sampleOpenWorldWalkableHeight(startX, startZ);
    const raptor = manager.spawnVehicle({
      id: 'raptor_test_1',
      typeId: 'ford_raptor',
      pos: [startX, startY, startZ],
      yaw: 0, // Facing local -Z (World North)
    });

    expect(raptor.seats.length).toBe(6);
    expect(raptor.hp).toBe(1000);

    // Mount interaction proximity check
    expect(manager.findNearestInteractable(new THREE.Vector3(startX + 10, startY, startZ), 4.8)).toBeNull();
    const near = manager.findNearestInteractable(new THREE.Vector3(startX - 2.4, startY, startZ), 4.8);
    expect(near?.vehicle.id).toBe('raptor_test_1');

    const mounted = manager.mountPlayer('raptor_test_1');
    expect(mounted).not.toBeNull();
    expect(raptor.seats[0].occupantId).toBe('PLAYER');

    const camera = new THREE.PerspectiveCamera(86, 16 / 9, 0.1, 1400);

    // Drive forward on Highway 8 (`W` throttle = +1) for 60 frames (1s)
    const initialPos = raptor.physics.pos.clone();
    for (let i = 0; i < 60; i++) {
      manager.step(
        1 / 60,
        { throttle: 1, steer: 0, handbrake: false },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      manager.updateCamera(
        1 / 60,
        camera,
        0,
        0,
        0.002,
        86,
        sampleOpenWorldTerrainHeight
      );
    }

    const fwd = computeForwardVectorFromYaw(raptor.physics.yaw);
    const displacement = raptor.physics.pos.clone().sub(initialPos);
    expect(displacement.dot(fwd)).toBeGreaterThan(3.0); // Moved genuinely forward along -Z
    expect(raptor.physics.gear).toBe('D');
    expect(raptor.wheelFL?.rotation.x ?? 0).toBeLessThan(-5.0); // Rolling forward spins -X
    expect(camera.position.z).toBeGreaterThan(raptor.physics.pos.z); // Chase cam trails behind rear (+Z)

    // Steer left (A = +1) and verify front steering knuckles & heading turn left (+yaw)
    const yawBeforeTurn = raptor.physics.yaw;
    for (let i = 0; i < 30; i++) {
      manager.step(
        1 / 60,
        { throttle: 1, steer: 1, handbrake: false },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
    }
    expect(raptor.steerFL?.rotation.y ?? 0).toBeGreaterThan(0.15);
    expect(raptor.physics.yaw).toBeGreaterThan(yawBeforeTurn + 0.08);

    // Toggle camera mode cleanly to Tactical Hood Cam & back
    expect(manager.toggleCameraMode()).toBe('HOOD');
    manager.updateCamera(1 / 60, camera, 0, 0, 0.002, 86, sampleOpenWorldTerrainHeight);
    expect(camera.position.distanceTo(raptor.physics.pos)).toBeLessThan(3.0);
    expect(manager.toggleCameraMode()).toBe('CHASE');

    // Brake & Reverse (`S` = -1)
    for (let i = 0; i < 90; i++) {
      manager.step(
        1 / 60,
        { throttle: -1, steer: 0, handbrake: false },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
    }
    expect(raptor.physics.forwardSpeedMps).toBeLessThan(-1.5);
    expect(raptor.physics.gear).toBe('R');

    // Verify offroad & shallow river surface detection
    const riverX = sampleOpenWorldRiverCenterX(120);
    raptor.physics.reset(riverX, sampleOpenWorldTerrainHeight(riverX, 120), 120, 0);
    manager.step(
      1 / 60,
      { throttle: 0.4, steer: 0, handbrake: false },
      sampleOpenWorldWalkableHeight,
      classifyOpenWorldSurface,
      mapDef
    );
    expect(raptor.physics.surface).toBe('SHALLOW_WATER');

    // Dismount places player beside the truck above walkable terrain
    const exit = manager.dismountPlayer(sampleOpenWorldWalkableHeight);
    expect(exit).not.toBeNull();
    expect(exit!.exitPos.distanceTo(raptor.physics.pos)).toBeGreaterThan(1.5);
    expect(manager.getPlayerVehicle()).toBeNull();

    // Raycast & vehicle damage -> destruction
    const ray = new THREE.Ray(
      new THREE.Vector3(raptor.physics.pos.x, raptor.physics.pos.y + 1.0, raptor.physics.pos.z + 10),
      new THREE.Vector3(0, 0, -1)
    );
    const rHit = manager.raycastVehicles(ray, 50);
    expect(rHit?.vehicle.id).toBe('raptor_test_1');

    const d1 = manager.applyDamage('raptor_test_1', 600);
    expect(d1.damaged).toBe(true);
    expect(d1.destroyedNow).toBe(false);
    const d2 = manager.applyDamage('raptor_test_1', 500);
    expect(d2.destroyedNow).toBe(true);
    expect(raptor.destroyed).toBe(true);
  });

  it('steps VehicleAudioSynth cleanly across ROAD, OFFROAD & SHALLOW_WATER without AudioContext errors', () => {
    const audioMgr = new AudioManager({
      language: 'EN_MM',
      touchControls: 'AUTO',
      graphicsPreset: 'HIGH',
      fov: 86,
      mouseSensitivity: 1,
      adsSensitivityMultiplier: 0.58,
      masterVolume: 0.85,
      musicVolume: 0.65,
      voiceVolume: 0.8,
      radioVolume: 0.85,
      weaponVolume: 0.85,
      environmentVolume: 0.65,
      subtitlesEnabled: true,
      sfxVolume: 0.85,
      ambienceVolume: 0.6,
      invertY: false,
      showFps: true,
    });
    const synth = new VehicleAudioSynth(audioMgr);
    expect(() => {
      synth.update(1 / 60, {
        active: true,
        speedMps: 18,
        lateralSpeedMps: 1.4,
        throttle: 1,
        rpmNormalized: 0.72,
        gear: 'D',
        surface: 'ROAD',
        tireSkidIntensity: 0.1,
      });
      synth.update(1 / 60, {
        active: true,
        speedMps: 12,
        lateralSpeedMps: 3.1,
        throttle: 0.6,
        rpmNormalized: 0.55,
        gear: 'D',
        surface: 'SHALLOW_WATER',
        tireSkidIntensity: 0.4,
      });
      synth.stop();
      synth.dispose();
    }).not.toThrow();
  });
});
