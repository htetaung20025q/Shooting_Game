import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { TacticalMapDefinition, PropPlacement } from '../map/MapTypes';
import { buildCompiledTerrain, type CompiledTerrainData } from '../map/TerrainHeightfield';

export interface WorldRayHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly surfaceType: 'concrete' | 'metal' | 'dirt';
  readonly propId: string | null;
}

interface ColliderMeta {
  surfaceType: 'concrete' | 'metal' | 'dirt';
  propId: string | null;
}

export class PhysicsWorld {
  private static wasmReadyPromise: Promise<void> | null = null;

  public world!: RAPIER.World;
  public playerBody!: RAPIER.RigidBody;
  public playerCollider!: RAPIER.Collider;
  public characterController!: RAPIER.KinematicCharacterController;
  public compiledTerrain!: CompiledTerrainData;

  private readonly colliderMeta = new Map<number, ColliderMeta>();
  private readonly propColliders = new Map<
    string,
    { body: RAPIER.RigidBody; collider: RAPIER.Collider; def: PropPlacement }
  >();
  private currentCapsuleHalfHeight = 0.52;
  private borderClamp = 162;

  public static async ensureInitialized(): Promise<void> {
    if (!PhysicsWorld.wasmReadyPromise) {
      PhysicsWorld.wasmReadyPromise = RAPIER.init();
    }
    await PhysicsWorld.wasmReadyPromise;
  }

  public buildFromMap(
    mapDef: TacticalMapDefinition,
    compiledTerrainOverride?: CompiledTerrainData
  ): void {
    this.world = new RAPIER.World({ x: 0, y: -22.0, z: 0 });
    this.borderClamp =
      mapDef.id === 'city_district' || mapDef.id === 'highland_village'
        ? 300
        : Math.max(162, mapDef.boundsHalfExtent - 16);
    this.colliderMeta.clear();
    this.propColliders.clear();

    // 1. Continuous 3D Terrain Trimesh Collider (360m Sector Zero or 1080m Open-World)
    this.compiledTerrain = compiledTerrainOverride ?? buildCompiledTerrain();
    const terrainBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const terrainColDesc = RAPIER.ColliderDesc.trimesh(
      this.compiledTerrain.trimeshVertices,
      this.compiledTerrain.trimeshIndices
    );
    const terrainCol = this.world.createCollider(terrainColDesc, terrainBody);
    this.colliderMeta.set(terrainCol.handle, { surfaceType: 'dirt', propId: null });

    // 2. Static Architectural Map Blocks (Bridges, Barracks, Ruins, Watchtower Ramp, Fences)
    for (const blk of mapDef.blocks) {
      if (blk.surface === 'water') continue;
      const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
        blk.pos[0],
        blk.pos[1],
        blk.pos[2]
      );
      if (blk.rotY) {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), blk.rotY);
        bodyDesc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
      }
      const body = this.world.createRigidBody(bodyDesc);
      const colDesc = RAPIER.ColliderDesc.cuboid(
        blk.size[0] * 0.5,
        blk.size[1] * 0.5,
        blk.size[2] * 0.5
      );
      const col = this.world.createCollider(colDesc, body);
      const surfaceType: 'concrete' | 'metal' | 'dirt' =
        blk.surface === 'gunmetal' || blk.surface === 'corrugated'
          ? 'metal'
          : blk.surface === 'laterite' || blk.surface === 'forest_floor'
            ? 'dirt'
            : 'concrete';
      this.colliderMeta.set(col.handle, { surfaceType, propId: null });
    }

    // 3. Vehicles, Stilt Houses, Bridges, Tents, Bunkers & Destructible Props
    for (const prop of mapDef.props) {
      this.spawnPropCollider(prop);
    }

    // 4. Kinematic Swept Character Capsule Controller (Radius = 0.36m, Standing height = 1.76m)
    const pBodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 4.0, 20);
    this.playerBody = this.world.createRigidBody(pBodyDesc);
    const pColDesc = RAPIER.ColliderDesc.capsule(this.currentCapsuleHalfHeight, 0.36);
    this.playerCollider = this.world.createCollider(pColDesc, this.playerBody);

    this.characterController = this.world.createCharacterController(0.03);
    this.characterController.enableAutostep(0.46, 0.22, true);
    this.characterController.enableSnapToGround(0.38);
    this.characterController.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    this.characterController.setMinSlopeSlideAngle((58 * Math.PI) / 180);
  }

  private spawnPropCollider(prop: PropPlacement): void {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), prop.rotY);
    const offset = new THREE.Vector3(
      prop.colliderCenterOffset[0],
      prop.colliderCenterOffset[1],
      prop.colliderCenterOffset[2]
    ).applyQuaternion(q);

    const bodyDesc = RAPIER.RigidBodyDesc.fixed()
      .setTranslation(prop.pos[0] + offset.x, prop.pos[1] + offset.y, prop.pos[2] + offset.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    const body = this.world.createRigidBody(bodyDesc);
    const [hx, hy, hz] = prop.colliderHalfExtents;
    const col = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz), body);
    const isMetal =
      prop.modelPath.includes('apc') ||
      prop.modelPath.includes('truck') ||
      prop.modelPath.includes('container') ||
      prop.modelPath.includes('barrel');
    const isDirt = prop.modelPath.includes('sandbag') || prop.modelPath.includes('tree');
    this.colliderMeta.set(col.handle, {
      surfaceType: isMetal ? 'metal' : isDirt ? 'dirt' : 'concrete',
      propId: prop.id,
    });
    this.propColliders.set(prop.id, { body, collider: col, def: prop });
  }

  public removePropCollider(propId: string): void {
    const entry = this.propColliders.get(propId);
    if (!entry) return;
    this.colliderMeta.delete(entry.collider.handle);
    this.world.removeRigidBody(entry.body);
    this.propColliders.delete(propId);
  }

  public resetDestructibleProps(mapDef: TacticalMapDefinition): void {
    for (const prop of mapDef.props) {
      if (prop.destructible && !this.propColliders.has(prop.id)) {
        this.spawnPropCollider(prop);
      }
    }
  }

  public setPlayerPosition(x: number, yFeet: number, z: number): void {
    const centerY = yFeet + this.currentCapsuleHalfHeight + 0.36;
    this.playerBody.setNextKinematicTranslation({ x, y: centerY, z });
    this.playerBody.setTranslation({ x, y: centerY, z }, true);
  }

  public moveCharacter(
    desiredDelta: { x: number; y: number; z: number },
    crouched: boolean
  ): { feetPos: THREE.Vector3; grounded: boolean; surfaceType: 'concrete' | 'metal' | 'dirt' } {
    const targetHalfH = crouched ? 0.24 : 0.52;
    if (Math.abs(targetHalfH - this.currentCapsuleHalfHeight) > 0.01) {
      const pos = this.playerBody.translation();
      const feetY = pos.y - (this.currentCapsuleHalfHeight + 0.36);
      this.world.removeCollider(this.playerCollider, false);
      this.currentCapsuleHalfHeight = targetHalfH;
      this.playerCollider = this.world.createCollider(
        RAPIER.ColliderDesc.capsule(this.currentCapsuleHalfHeight, 0.36),
        this.playerBody
      );
      this.playerBody.setTranslation(
        { x: pos.x, y: feetY + this.currentCapsuleHalfHeight + 0.36, z: pos.z },
        true
      );
    }

    this.characterController.computeColliderMovement(
      this.playerCollider,
      desiredDelta,
      undefined,
      undefined,
      (col) => col.handle !== this.playerCollider.handle
    );

    const corrected = this.characterController.computedMovement();
    const cur = this.playerBody.translation();
    // Soft mountain border clamp derived from active map bounds
    const nx = THREE.MathUtils.clamp(cur.x + corrected.x, -this.borderClamp, this.borderClamp);
    const ny = cur.y + corrected.y;
    const nz = THREE.MathUtils.clamp(cur.z + corrected.z, -this.borderClamp, this.borderClamp);
    this.playerBody.setNextKinematicTranslation({ x: nx, y: ny, z: nz });

    const grounded = this.characterController.computedGrounded();
    const feetY = ny - (this.currentCapsuleHalfHeight + 0.36);

    let surfaceType: 'concrete' | 'metal' | 'dirt' = 'dirt';
    const downRay = new RAPIER.Ray({ x: nx, y: feetY + 0.25, z: nz }, { x: 0, y: -1, z: 0 });
    const floorHit = this.world.castRay(
      downRay,
      0.65,
      true,
      undefined,
      undefined,
      this.playerCollider
    );
    if (floorHit) {
      const meta = this.colliderMeta.get(floorHit.collider.handle);
      if (meta) surfaceType = meta.surfaceType;
    }

    return {
      feetPos: new THREE.Vector3(nx, feetY, nz),
      grounded,
      surfaceType,
    };
  }

  public castWorldRay(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number
  ): WorldRayHit | null {
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: direction.x, y: direction.y, z: direction.z }
    );
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      undefined,
      undefined,
      this.playerCollider
    );
    if (!hit) return null;

    const pt = ray.pointAt(hit.timeOfImpact);
    const meta = this.colliderMeta.get(hit.collider.handle);
    return {
      distance: hit.timeOfImpact,
      point: new THREE.Vector3(pt.x, pt.y, pt.z),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z).normalize(),
      surfaceType: meta?.surfaceType ?? 'dirt',
      propId: meta?.propId ?? null,
    };
  }

  public isPositionIndoors(pos: THREE.Vector3): boolean {
    const upRay = new RAPIER.Ray({ x: pos.x, y: pos.y + 1.2, z: pos.z }, { x: 0, y: 1, z: 0 });
    const hit = this.world.castRay(upRay, 10.0, true, undefined, undefined, this.playerCollider);
    return hit !== null;
  }

  public step(): void {
    this.world.step();
  }
}
