import * as THREE from 'three';
import { bulletHoleTexture, softSprite } from './Textures';

/** Ring-buffer of instanced quad decals (bullet holes, scorch marks, glowing impact marks). */
export class DecalLayer {
  mesh: THREE.InstancedMesh;
  private idx = 0;
  private max: number;
  private ages: Float32Array;
  private glowFade: boolean;
  private colors: Float32Array;
  private baseColors: Float32Array;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private z = new THREE.Vector3(0, 0, 1);

  constructor(max: number, material: THREE.Material, glowFade = false) {
    this.max = max;
    this.glowFade = glowFade;
    const g = new THREE.PlaneGeometry(1, 1);
    this.mesh = new THREE.InstancedMesh(g, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 5;
    this.ages = new Float32Array(max);
    this.colors = new Float32Array(max * 3);
    this.baseColors = new Float32Array(max * 3);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(this.colors, 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    // hide all initially
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.m);
  }

  add(pos: THREE.Vector3, normal: THREE.Vector3, size: number, color = new THREE.Color(1, 1, 1)) {
    const i = this.idx;
    this.idx = (this.idx + 1) % this.max;
    this.q.setFromUnitVectors(this.z, normal);
    const spin = new THREE.Quaternion().setFromAxisAngle(this.z, Math.random() * Math.PI * 2);
    this.q.multiply(spin);
    this.p.copy(pos).addScaledVector(normal, 0.004 + Math.random() * 0.002);
    this.s.set(size, size, size);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(i, this.m);
    this.baseColors[i * 3] = color.r;
    this.baseColors[i * 3 + 1] = color.g;
    this.baseColors[i * 3 + 2] = color.b;
    this.colors.set(this.baseColors.subarray(i * 3, i * 3 + 3), i * 3);
    this.ages[i] = 0;
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number) {
    if (!this.glowFade || this.mesh.count === 0) return;
    let dirty = false;
    for (let i = 0; i < this.mesh.count; i++) {
      if (this.ages[i] > 6) continue;
      this.ages[i] += dt;
      const k = Math.max(0, 1 - this.ages[i] / 6);
      const f = k * k;
      this.colors[i * 3] = this.baseColors[i * 3] * f;
      this.colors[i * 3 + 1] = this.baseColors[i * 3 + 1] * f;
      this.colors[i * 3 + 2] = this.baseColors[i * 3 + 2] * f;
      dirty = true;
    }
    if (dirty) this.mesh.instanceColor!.needsUpdate = true;
  }

  clear() {
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, this.m);
    this.mesh.count = 0;
    this.idx = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function makeHoleLayer(max = 220) {
  const mat = new THREE.MeshBasicMaterial({
    map: bulletHoleTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    color: 0xffffff,
  });
  return new DecalLayer(max, mat);
}

export function makeGlowDecalLayer(max = 80) {
  const mat = new THREE.MeshBasicMaterial({
    map: softSprite(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  return new DecalLayer(max, mat, true);
}
