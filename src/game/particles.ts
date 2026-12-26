import * as THREE from 'three';

interface ParticleItem {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  startScale: number;
  endScale: number;
  color: THREE.Color;
  gravity: number;
}

const POOL_SIZE = 240;
const _dummy = new THREE.Object3D();

export class ParticlePoolSystem {
  public readonly mesh: THREE.InstancedMesh;
  private readonly items: ParticleItem[] = [];
  private cursor = 0;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.geometry = new THREE.IcosahedronGeometry(0.24, 1);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, POOL_SIZE);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < POOL_SIZE; i++) {
      this.items.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        startScale: 0.4,
        endScale: 1.5,
        color: new THREE.Color(0xffffff),
        gravity: 0,
      });
      _dummy.position.set(0, -500, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  public emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    life: number,
    startScale: number,
    endScale: number,
    gravity = 0,
  ): void {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % POOL_SIZE;
    p.active = true;
    p.age = 0;
    p.life = life;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.startScale = startScale;
    p.endScale = endScale;
    p.color.setHex(colorHex);
    p.gravity = gravity;
  }

  public update(dt: number): void {
    let anyColor = false;
    for (let i = 0; i < POOL_SIZE; i++) {
      const p = this.items[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -500, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const t = p.age / p.life;
      p.vel.y += p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);

      // Fade scale smoothly at end
      const s =
        t < 0.75
          ? THREE.MathUtils.lerp(p.startScale, p.endScale, t / 0.75)
          : THREE.MathUtils.lerp(p.endScale, 0.02, (t - 0.75) / 0.25);

      _dummy.position.copy(p.pos);
      _dummy.scale.setScalar(s);
      _dummy.rotation.set(t * 2.1, t * 1.7, 0);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, p.color);
      anyColor = true;
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (anyColor && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
