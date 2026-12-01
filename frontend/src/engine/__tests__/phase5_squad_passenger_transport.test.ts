import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '../audio/AudioManager';
import { MissionEventSystem } from '../mission/MissionEventSystem';
import { SquadManager } from '../mission/SquadManager';
import { SquadNavigation } from '../mission/SquadNavigation';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { MapRenderer } from '../renderer/MapRenderer';
import { QUALITY_PROFILES } from '../core/QualityManager';
import { PassengerSystem } from '../vehicle/PassengerSystem';
import { VehicleManager } from '../vehicle/VehicleManager';
import {
  buildOpenWorldCompiledTerrain,
  classifyOpenWorldSurface,
  OPEN_WORLD_BRIDGES,
  sampleOpenWorldRiverCenterX,
  sampleOpenWorldWalkableHeight,
} from '../world/OpenWorldHeightfield';
import { buildOpenWorldMapDefinition } from '../world/OpenWorldMapBuilder';

function createMockSoldierGroup(): THREE.Group {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.name = 'Pelvis';
  const torso = new THREE.Group();
  torso.name = 'Torso';
  const head = new THREE.Group();
  head.name = 'Head';
  const leftArm = new THREE.Group();
  leftArm.name = 'LeftArm';
  const leftForeArm = new THREE.Group();
  leftForeArm.name = 'LeftForeArm';
  const rightArm = new THREE.Group();
  rightArm.name = 'RightArm';
  const rightForeArm = new THREE.Group();
  rightForeArm.name = 'RightForeArm';
  const leftLeg = new THREE.Group();
  leftLeg.name = 'LeftLeg';
  const leftShin = new THREE.Group();
  leftShin.name = 'LeftShin';
  const rightLeg = new THREE.Group();
  rightLeg.name = 'RightLeg';
  const rightShin = new THREE.Group();
  rightShin.name = 'RightShin';

  leftArm.add(leftForeArm);
  rightArm.add(rightForeArm);
  torso.add(head, leftArm, rightArm);
  leftLeg.add(leftShin);
  rightLeg.add(rightShin);
  pelvis.add(torso, leftLeg, rightLeg);
  root.add(pelvis);
  return root;
}

describe('Phase 5: Squad Passenger Transport, Door Animations, Seated Rig Pose & Navigation', () => {
  it('routes cross-river squad paths onto open-world bridges and avoids obstacles & neighbor overlap', () => {
    const nav = new SquadNavigation();
    const mapDef = buildOpenWorldMapDefinition();

    // Separated across river around z=40 -> should route via ow_bridge_highway_river (-30, 40)
    const wp = nav.resolveRiverBridgeWaypoint(
      25,
      42,
      -90,
      44,
      OPEN_WORLD_BRIDGES,
      sampleOpenWorldRiverCenterX
    );
    expect(wp[0]).toBeCloseTo(OPEN_WORLD_BRIDGES[0].x, 1);
    expect(wp[1]).toBeCloseTo(OPEN_WORLD_BRIDGES[0].z, 1);

    // Obstacle avoidance around a solid building block
    const block = mapDef.blocks.find((b) => !b.invisible && b.surface !== 'water')!;
    const steered = nav.computeAvoidanceSteering(
      block.pos[0],
      block.pos[2] + block.size[2] * 0.4,
      0,
      -1,
      mapDef,
      [{ id: 'other', pos: new THREE.Vector3(block.pos[0] + 0.5, 0, block.pos[2] + block.size[2] * 0.4) }],
      'self'
    );
    expect(Math.hypot(steered[0], steered[1])).toBeCloseTo(1, 3);
    expect(Math.abs(steered[0])).toBeGreaterThan(0.1);

    // Distinct formation layouts
    const leaderPos = new THREE.Vector3(100, 0, 100);
    const w0 = nav.computeFormationTarget(leaderPos, 0, 0, 'WEDGE');
    const c0 = nav.computeFormationTarget(leaderPos, 0, 0, 'COLUMN');
    expect(w0[0]).not.toBeCloseTo(c0[0], 1);
  });

  it('boards AI squad through opening doors, locks passengers to moving Ford Raptor seats, and safely disembarks to follow formation', async () => {
    await PhysicsWorld.ensureInitialized();
    const mapDef = buildOpenWorldMapDefinition();
    const compiledTerrain = buildOpenWorldCompiledTerrain();
    const physics = new PhysicsWorld();
    physics.buildFromMap(mapDef, compiledTerrain);

    const assets = new AssetRegistry();
    assets.cloneModel = () => new THREE.Group();
    assets.cloneSoldierRoleModel = () => createMockSoldierGroup();

    const sceneRoot = new THREE.Group();
    const scene = new THREE.Scene();
    scene.add(sceneRoot);
    const mapRenderer = new MapRenderer(assets, QUALITY_PROFILES.LOW);
    mapRenderer.buildMap(scene, mapDef, compiledTerrain);

    const audio = new AudioManager({
      language: 'EN_MM',
      touchControls: 'AUTO',
      graphicsPreset: 'LOW',
      fov: 86,
      mouseSensitivity: 1,
      adsSensitivityMultiplier: 0.58,
      masterVolume: 0,
      musicVolume: 0,
      voiceVolume: 0,
      radioVolume: 0,
      weaponVolume: 0,
      environmentVolume: 0,
      subtitlesEnabled: false,
      sfxVolume: 0,
      ambienceVolume: 0,
      invertY: false,
      showFps: false,
    });

    const events = new MissionEventSystem();
    const squad = new SquadManager(assets, sceneRoot, events);
    const passengers = new PassengerSystem();
    squad.setPassengerSystem(passengers);

    const vehicles = new VehicleManager(assets, sceneRoot);
    const raptor = vehicles.spawnVehicle({
      id: 'squad_raptor',
      typeId: 'ford_raptor',
      pos: [195, sampleOpenWorldWalkableHeight(195, -10), -10],
      yaw: 0.66, // Aligned cleanly along Highway 8 corridor toward Camp / Highway
    });

    squad.spawnSquad(
      3,
      'TATMADAW',
      { x: 191, z: -6, yaw: 0.66 },
      sampleOpenWorldWalkableHeight
    );
    expect(squad.members.length).toBe(3);

    // Mount driver (player) + order AI squad to board
    vehicles.mountPlayer(raptor.id);
    const boardedCount = passengers.orderBoardVehicle(raptor, squad.members);
    expect(boardedCount).toBe(3);
    expect(squad.getSquadStatuses().every((s) => s.passengerState === 'BOARDING')).toBe(true);

    // Step simulation while squad approaches doors, opens them, climbs in, and doors shut
    let sawDoorOpen = false;
    for (let i = 0; i < 140; i++) {
      vehicles.step(
        1 / 60,
        { throttle: 0, steer: 0, handbrake: true },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      passengers.step(
        1 / 60,
        squad.members,
        vehicles,
        sampleOpenWorldWalkableHeight,
        mapDef,
        squad.navigation
      );
      if ((raptor.doorOpenTarget.Door_FR ?? 0) > 0.5) {
        sawDoorOpen = true;
      }
      if (squad.getSquadStatuses().every((s) => s.passengerState === 'SEATED')) {
        break;
      }
    }

    expect(sawDoorOpen).toBe(true);
    expect(squad.getSquadStatuses().every((s) => s.passengerState === 'SEATED')).toBe(true);
    expect(raptor.doorOpenTarget.Door_FR).toBe(0); // Door shuts cleanly once seated
    expect(raptor.seats[1].occupantId).toBe(squad.members[0].id);
    expect(raptor.seats[2].occupantId).toBe(squad.members[1].id);
    expect(raptor.seats[3].occupantId).toBe(squad.members[2].id);

    // Verify 90-degree bent-knee seated bone pose on rider
    const firstLeg = squad.members[0].rig.root.getObjectByName('LeftLeg');
    expect(firstLeg?.rotation.x).toBeCloseTo(1.28, 2);

    // Drive Ford Raptor forward 90 frames (off-road + highway) and verify passengers stay attached
    const startRaptorPos = raptor.physics.pos.clone();
    const worldAnchorPos = new THREE.Vector3();
    for (let i = 0; i < 90; i++) {
      vehicles.step(
        1 / 60,
        { throttle: 1, steer: 0.2, handbrake: false },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      passengers.step(
        1 / 60,
        squad.members,
        vehicles,
        sampleOpenWorldWalkableHeight,
        mapDef,
        squad.navigation
      );
      raptor.root.updateMatrixWorld(true);
      raptor.seats[1].anchor.getWorldPosition(worldAnchorPos);
      expect(
        Math.hypot(
          squad.members[0].pos.x - worldAnchorPos.x,
          squad.members[0].pos.z - worldAnchorPos.z
        )
      ).toBeLessThan(0.05);
    }
    expect(raptor.physics.pos.distanceTo(startRaptorPos)).toBeGreaterThan(8.0);
    expect(squad.members[0].pos.distanceTo(startRaptorPos)).toBeGreaterThan(7.0);

    // Stop & disembark squad
    const disembarkRequested = passengers.orderDisembarkVehicle(
      raptor,
      squad.members,
      sampleOpenWorldWalkableHeight
    );
    expect(disembarkRequested).toBe(3);

    for (let i = 0; i < 60; i++) {
      vehicles.step(
        1 / 60,
        { throttle: 0, steer: 0, handbrake: true },
        sampleOpenWorldWalkableHeight,
        classifyOpenWorldSurface,
        mapDef
      );
      passengers.step(
        1 / 60,
        squad.members,
        vehicles,
        sampleOpenWorldWalkableHeight,
        mapDef,
        squad.navigation
      );
    }

    expect(squad.getSquadStatuses().every((s) => s.passengerState === 'ON_FOOT')).toBe(true);
    expect(raptor.seats[1].occupantId).toBeNull();
    expect(raptor.doorOpenTarget.Door_FR).toBe(0);

    // Walk player ahead and verify disembarked squad follows cleanly
    const leaderPos = raptor.physics.pos.clone().add(new THREE.Vector3(-12, 0, -14));
    const preFollowDist = squad.members[0].pos.distanceTo(leaderPos);
    for (let i = 0; i < 120; i++) {
      squad.update(
        1 / 60,
        leaderPos,
        0,
        false,
        [],
        physics,
        audio as never,
        mapRenderer,
        () => {},
        undefined,
        {
          sampleWalkableHeight: sampleOpenWorldWalkableHeight,
          sampleRiverCenterX: sampleOpenWorldRiverCenterX,
          bridges: OPEN_WORLD_BRIDGES,
          mapDef,
        }
      );
    }
    expect(squad.members[0].pos.distanceTo(leaderPos)).toBeLessThan(preFollowDist - 3.0);
  });
});
