import * as THREE from 'three';

export type VehicleImpactFxKind = 'SPARK' | 'GLASS' | 'TIRE_RUBBER' | 'CANVAS';

interface PooledFxParticle {
  readonly mesh: THREE.Mesh;
  readonly vel: THREE.Vector3;
  readonly rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  growRate: number;
  gravity: number;
  baseOpacity: number;
  active: boolean;
}

/**
 * Fixed-capacity Object Pool for Vehicle Damage & Impact Effects:
 * - Bullet sparks on steel armor / cargo beds
 * - Translucent glass shards when windshields/windows are hit or shattered
 * - Dark rubber bursts on tire punctures & off-road dust
 * - Engine smoke & fire plumes below 60% / 25% vehicle HP
 * All geometries and materials are shared & bounded for low-end PC 60 FPS performance.
 */
export class VehicleEffectsPool {
  private readonly particles: PooledFxParticle[] = [];
  private cursor = 0;

  private readonly shardGeo = new THREE.BoxGeometry(0.11, 0.08, 0.025);
  private readonly sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.16);
  private readonly smokeGeo = new THREE.DodecahedronGeometry(0.46, 0);

  private readonly sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffb84d,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  private readonly glassMat = new THREE.MeshBasicMaterial({
    color: 0xbce6f5,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  private readonly tireMat = new THREE.MeshBasicMaterial({
    color: 0x1b1c1e,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  private readonly smokeMat = new THREE.MeshBasicMaterial({
    color: 0x26282a,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  private readonly fireMat = new THREE.MeshBasicMaterial({
    color: 0xff5a18,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  private readonly exhaustMat = new THREE.MeshBasicMaterial({
    color: 0x5c5b56,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });

  public constructor(
    private readonly sceneRoot: THREE.Group,
    maxParticles = 96
  ) {
    for (let i = 0; i < maxParticles; i++) {
      const mesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
      mesh.visible = false;
      mesh.frustumCulled = true;
      sceneRoot.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.6,
        startScale: 0.4,
        growRate: 0.5,
        gravity: 0,
        baseOpacity: 0.8,
        active: false,
      });
    }
  }

  private acquire(): PooledFxParticle {
    const slot = this.particles[this.cursor % this.particles.length];
    this.cursor = (this.cursor + 1) % this.particles.length;
    return slot;
  }

  public spawnImpact(
    kind: VehicleImpactFxKind,
    point: THREE.Vector3,
    normal: THREE.Vector3
  ): void {
    const count = kind === 'GLASS' ? 5 : kind === 'SPARK' ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const p = this.acquire();
      p.active = true;
      p.age = 0;

      if (kind === 'SPARK') {
        p.mesh.geometry = this.sparkGeo;
        p.mesh.material = this.sparkMat;
        p.maxAge = 0.24 + Math.random() * 0.16;
        p.startScale = 0.75 + Math.random() * 0.5;
        p.growRate = -1.6;
        p.gravity = 11.0;
        p.baseOpacity = 0.95;
      } else if (kind === 'GLASS') {
        p.mesh.geometry = this.shardGeo;
        p.mesh.material = this.glassMat;
        p.maxAge = 0.55 + Math.random() * 0.3;
        p.startScale = 0.65 + Math.random() * 0.7;
        p.growRate = -0.35;
        p.gravity = 14.5;
        p.baseOpacity = 0.8;
      } else {
        p.mesh.geometry = this.smokeGeo;
        p.mesh.material = this.tireMat;
        p.maxAge = 0.42 + Math.random() * 0.25;
        p.startScale = 0.28;
        p.growRate = 0.9;
        p.gravity = 3.0;
        p.baseOpacity = 0.72;
      }

      p.mesh.position.copy(point).addScaledVector(normal, 0.06);
      const speed = kind === 'SPARK' ? 5.2 : 3.2;
      p.vel
        .copy(normal)
        .multiplyScalar(speed * (0.6 + Math.random() * 0.6))
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 3.4,
            0.9 + Math.random() * 2.4,
            (Math.random() - 0.5) * 3.4
          )
        );
      p.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      );
      p.mesh.scale.setScalar(p.startScale);
      p.mesh.visible = true;
    }
  }

  public spawnEnginePlume(worldPos: THREE.Vector3, criticalFire: boolean): void {
    const smoke = this.acquire();
    smoke.active = true;
    smoke.age = 0;
    smoke.maxAge = criticalFire ? 1.4 : 1.05;
    smoke.mesh.geometry = this.smokeGeo;
    smoke.mesh.material = this.smokeMat;
    smoke.startScale = criticalFire ? 0.62 : 0.44;
    smoke.growRate = 1.25;
    smoke.gravity = -1.8;
    smoke.baseOpacity = criticalFire ? 0.66 : 0.46;
    smoke.mesh.position.set(
      worldPos.x + (Math.random() - 0.5) * 0.35,
      worldPos.y,
      worldPos.z + (Math.random() - 0.5) * 0.35
    );
    smoke.vel.set((Math.random() - 0.5) * 0.7, 1.5 + Math.random() * 1.1, (Math.random() - 0.5) * 0.7);
    smoke.rotVel.set(1.2, 1.8, 0.9);
    smoke.mesh.scale.setScalar(smoke.startScale);
    smoke.mesh.visible = true;

    if (criticalFire) {
      const flame = this.acquire();
      flame.active = true;
      flame.age = 0;
      flame.maxAge = 0.28;
      flame.mesh.geometry = this.smokeGeo;
      flame.mesh.material = this.fireMat;
      flame.startScale = 0.42;
      flame.growRate = 0.95;
      flame.gravity = -2.2;
      flame.baseOpacity = 0.92;
      flame.mesh.position.set(worldPos.x, worldPos.y - 0.08, worldPos.z);
      flame.vel.set((Math.random() - 0.5) * 0.4, 2.2, (Math.random() - 0.5) * 0.4);
      flame.rotVel.set(4, 4, 4);
      flame.mesh.scale.setScalar(flame.startScale);
      flame.mesh.visible = true;
    }
  }

  public spawnExhaustPuff(worldPos: THREE.Vector3, backwardX: number, backwardZ: number, speedMps: number): void {
    const puff = this.acquire();
    puff.active = true;
    puff.age = 0;
    puff.maxAge = 0.62;
    puff.mesh.geometry = this.smokeGeo;
    puff.mesh.material = this.exhaustMat;
    puff.startScale = 0.22 + Math.min(0.24, Math.abs(speedMps) * 0.015);
    puff.growRate = 0.95;
    puff.gravity = -0.95;
    puff.baseOpacity = 0.28;
    puff.mesh.position.copy(worldPos);
    puff.vel.set(
      backwardX * 1.4 + (Math.random() - 0.5) * 0.45,
      0.55 + Math.random() * 0.35,
      backwardZ * 1.4 + (Math.random() - 0.5) * 0.45
    );
    puff.rotVel.set(1.4, 1.8, 1.1);
    puff.mesh.scale.setScalar(puff.startScale);
    puff.mesh.visible = true;
  }

  public step(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      const t = p.age / p.maxAge;
      const scale = Math.max(0.05, p.startScale + p.growRate * p.age);
      p.mesh.scale.setScalar(scale * (1 - t * 0.22));
    }
  }

  public clear(): void {
    for (const p of this.particles) {
      p.active = false;
      p.mesh.visible = false;
    }
  }

  public dispose(): void {
    this.clear();
    for (const p of this.particles) {
      this.sceneRoot.remove(p.mesh);
    }
    this.particles.length = 0;
    this.shardGeo.dispose();
    this.sparkGeo.dispose();
    this.smokeGeo.dispose();
    this.sparkMat.dispose();
    this.glassMat.dispose();
    this.tireMat.dispose();
    this.smokeMat.dispose();
    this.fireMat.dispose();
    this.exhaustMat.dispose();
  }
}
