import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AssetRegistry } from '../renderer/AssetRegistry';
import { WEAPON_REGISTRY } from '../weapons/WeaponRegistry';
import { WeaponSystem } from '../weapons/WeaponSystem';
import { WeaponViewModel } from '../weapons/WeaponViewModel';
import { resolveWeaponAnimationProfile } from '../weapons/MagazineAnimationController';

function createMockWeaponGraph(): THREE.Group {
  const root = new THREE.Group();
  const receiver = new THREE.Group();
  receiver.name = 'Receiver';

  const mag = new THREE.Mesh(
    new THREE.BoxGeometry(0.025, 0.14, 0.06),
    new THREE.MeshStandardMaterial()
  );
  mag.name = 'Magazine';
  mag.position.set(0, -0.05, -0.03);

  const bolt = new THREE.Mesh(
    new THREE.BoxGeometry(0.01, 0.015, 0.06),
    new THREE.MeshStandardMaterial()
  );
  bolt.name = 'SlideOrBolt';
  bolt.position.set(0.02, 0.02, 0);

  const trig = new THREE.Mesh(
    new THREE.BoxGeometry(0.006, 0.02, 0.008),
    new THREE.MeshStandardMaterial()
  );
  trig.name = 'Trigger';

  const muzzle = new THREE.Group();
  muzzle.name = 'Muzzle';
  muzzle.position.set(0, 0.02, -0.55);

  const ads = new THREE.Group();
  ads.name = 'ADS_Anchor';
  ads.position.set(0, 0.07, 0.14);

  receiver.add(mag, bolt, trig, muzzle, ads);
  root.add(receiver);
  return root;
}

function createMockFpArms(): THREE.Group {
  const root = new THREE.Group();
  const left = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.04, 0.2),
    new THREE.MeshStandardMaterial({ name: 'FPSleeveFabric' })
  );
  left.name = 'LeftArm';
  const right = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.04, 0.2),
    new THREE.MeshStandardMaterial({ name: 'FPSleeveFabric' })
  );
  right.name = 'RightArm';
  root.add(left, right);
  return root;
}

describe('Phase 1 & 2 QA: First-Person Weapon Animations, 3D Magazine Detach/Attach & Ammo Sync', () => {
  it('assigns distinct weapon animation profiles across AR, LMG, Pistol, Sniper, Shotgun & Launchers', () => {
    expect(resolveWeaponAnimationProfile('m4a1_tactical')).toBe('ASSAULT_STANAG');
    expect(resolveWeaponAnimationProfile('ma1_carbine')).toBe('ASSAULT_ROCK_LOCK');
    expect(resolveWeaponAnimationProfile('ak47_kalashnikov')).toBe('ASSAULT_ROCK_LOCK');
    expect(resolveWeaponAnimationProfile('m249_saw')).toBe('LMG_BELT_BOX');
    expect(resolveWeaponAnimationProfile('pkm_mg')).toBe('LMG_BELT_BOX');
    expect(resolveWeaponAnimationProfile('usp45_pistol')).toBe('PISTOL_SLIDE');
    expect(resolveWeaponAnimationProfile('awm_sniper')).toBe('SNIPER_BOLT');
    expect(resolveWeaponAnimationProfile('svd_marksman')).toBe('DMR_MARKSMAN');
    expect(resolveWeaponAnimationProfile('m1014_shotgun')).toBe('SHOTGUN_TUBE');
    expect(resolveWeaponAnimationProfile('spas12_shotgun')).toBe('SHOTGUN_TUBE');
    expect(resolveWeaponAnimationProfile('scar_h_battle')).toBe('ASSAULT_STANAG');
    expect(resolveWeaponAnimationProfile('type81_rifle')).toBe('ASSAULT_ROCK_LOCK');
    expect(resolveWeaponAnimationProfile('vector_kriss_smg')).toBe('SMG_COMPACT');
    expect(resolveWeaponAnimationProfile('deagle_50_pistol')).toBe('PISTOL_SLIDE');
    expect(resolveWeaponAnimationProfile('rpg7_launcher')).toBe('LAUNCHER_RPG');
    expect(resolveWeaponAnimationProfile('carl_gustaf_at')).toBe('LAUNCHER_RPG');
    expect(resolveWeaponAnimationProfile('m79_launcher')).toBe('LAUNCHER_BREAK');
  });

  it('visually detaches the 3D Magazine mesh, attaches a fresh magazine without mesh intersection, and updates Ammo UI at MAGAZINE_INSERTED keyframe', () => {
    const assets = new AssetRegistry();
    assets.cloneWeaponModel = () => createMockWeaponGraph();
    assets.cloneFirstPersonArms = () => createMockFpArms();

    const ws = new WeaponSystem('m4a1_tactical', 'usp45_pistol', 'rpg7_launcher');
    const vm = new WeaponViewModel(assets);
    vm.equipWeapon(ws.activeConfig);

    const cam = new THREE.PerspectiveCamera();
    // Fire 5 rounds so magazine has 25 / 30
    for (let i = 0; i < 5; i++) {
      ws.tryFire(true, true, cam, 0, 0, false);
      ws.update(0.12, () => {});
    }
    expect(ws.activeState.ammoInMag).toBe(25);
    const reserveBefore = ws.activeState.ammoReserve;

    const recordedEvents: string[] = [];
    ws.onAnimationEvent((ev) => recordedEvents.push(ev.type));

    // Start reload -> duplicate startReload() must be rejected!
    expect(ws.startReload()).toBe(true);
    expect(ws.startReload()).toBe(false);

    // Immediately after reload starts (and during mag extraction p ~ 0.25), ammo UI MUST NOT have updated yet!
    const totalDur = WEAPON_REGISTRY.m4a1_tactical.reloadDurationSec;
    ws.update(totalDur * 0.25, () => {});
    vm.update(
      0.016,
      ws.activeConfig,
      false,
      ws.activeState.isReloading,
      ws.reloadProgress,
      false,
      0,
      0,
      new THREE.Vector3(),
      ws.activeState.ammoInMag,
      ws.stateManager
    );
    expect(ws.activeState.ammoInMag).toBe(25);
    expect(ws.handlingState).toBe('RELOAD_MAG_OUT');

    // Verify 3D Magazine visually detached and DroppedMagazine clone is falling cleanly below receiver
    const weaponRoot = vm.rig.children[1] as THREE.Group;
    const attachedMag = weaponRoot.getObjectByName('Magazine')!;
    const droppedMag = weaponRoot.getObjectByName('DetachedDroppedMagazine')!;
    expect(attachedMag.visible).toBe(false);
    expect(droppedMag.visible).toBe(true);
    expect(droppedMag.position.y).toBeLessThan(-0.08);

    // Shooting during reload is strictly blocked
    expect(ws.tryFire(true, true, cam, 0, 0, false).fired).toBe(false);

    // Advance past MAGAZINE_INSERTED keyframe (p = 0.65, still before reload finishes!)
    ws.update(totalDur * 0.4, () => {});
    vm.update(
      0.016,
      ws.activeConfig,
      false,
      ws.activeState.isReloading,
      ws.reloadProgress,
      false,
      0,
      0,
      new THREE.Vector3(),
      ws.activeState.ammoInMag,
      ws.stateManager
    );
    // Ammo UI updates right at MAGAZINE_INSERTED while bolt transition is still completing!
    expect(ws.activeState.ammoInMag).toBe(30);
    expect(ws.activeState.ammoReserve).toBe(reserveBefore - 5);
    expect(ws.activeState.isReloading).toBe(true);
    expect(attachedMag.visible).toBe(true);
    expect(droppedMag.visible).toBe(false);

    // Complete WEAPON_ACTION bolt slap -> reload completes & firing is re-enabled!
    ws.update(totalDur * 0.4, () => {});
    expect(ws.activeState.isReloading).toBe(false);
    expect(recordedEvents).toEqual([
      'RELOAD_STARTED',
      'MAGAZINE_REMOVED',
      'MAGAZINE_INSERTED',
      'WEAPON_ACTION_PLAYED',
      'ANIMATION_COMPLETED',
    ]);
    expect(ws.tryFire(true, true, cam, 0, 0, false).fired).toBe(true);
  });

  it('supports per-shell M1014 shotgun loading with tactical fire-interrupt, 2-stage weapon switching, and [F] inspection', () => {
    const assets = new AssetRegistry();
    assets.cloneWeaponModel = () => createMockWeaponGraph();
    assets.cloneFirstPersonArms = () => createMockFpArms();

    const ws = new WeaponSystem('m1014_shotgun', 'glock19_pistol', 'rpg7_launcher');
    const vm = new WeaponViewModel(assets);
    vm.equipWeapon(ws.activeConfig);
    const cam = new THREE.PerspectiveCamera();

    // Fire 3 shells (5 / 8 remaining)
    for (let i = 0; i < 3; i++) {
      expect(ws.tryFire(false, true, cam, 0, 0, false).fired).toBe(true);
      ws.update(0.32, () => {});
    }
    expect(ws.activeState.ammoInMag).toBe(5);

    // Start per-shell reload -> load 1 shell -> tactical fire-interrupt!
    expect(ws.startReload()).toBe(true);
    ws.update(0.75, () => {});
    expect(ws.activeState.ammoInMag).toBeGreaterThanOrEqual(6);
    expect(ws.activeState.isReloading).toBe(true);

    const interruptShot = ws.tryFire(false, true, cam, 0, 0, false);
    expect(interruptShot.fired).toBe(true);
    expect(ws.activeState.isReloading).toBe(false);

    // 2-Stage Weapon Switching: HOLSTER (visualWeaponId stays shotgun) -> DRAW (swaps to pistol) -> IDLE
    ws.update(0.35, () => {});
    expect(ws.switchSlot(1)).toBe(true);
    expect(ws.handlingState).toBe('SWITCHING_OUT');
    expect(ws.stateManager.visualWeaponId).toBe('m1014_shotgun');
    expect(ws.tryFire(false, true, cam, 0, 0, false).fired).toBe(false);

    ws.update(0.12, () => {});
    expect(ws.handlingState).toBe('SWITCHING_IN');
    expect(ws.stateManager.visualWeaponId).toBe('glock19_pistol');

    ws.update(0.15, () => {});
    expect(ws.handlingState).toBe('IDLE');

    // Interactive Weapon Inspection [F] & automatic cancel on ADS
    expect(ws.startInspect()).toBe(true);
    expect(ws.handlingState).toBe('INSPECTING');
    vm.update(0.5, ws.activeConfig, false, false, 0, false, 0, 0, new THREE.Vector3(), 15, ws.stateManager);
    ws.update(0.1, () => {}, true, false);
    expect(ws.stateManager.isInspecting).toBe(false);
    expect(ws.handlingState).toBe('ADS');
  });
});
