import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Recompute UVs from world-space position using the dominant normal axis (box/tri-planar style). */
export function worldUV(geo: THREE.BufferGeometry, scale = 1, offset = 0) {
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i)), nz = Math.abs(nrm.getZ(i));
    let u: number, v: number;
    if (ny >= nx && ny >= nz) {
      u = x; v = z;
    } else if (nx >= nz) {
      u = z * Math.sign(nrm.getX(i) || 1); v = y;
    } else {
      u = -x * Math.sign(nrm.getZ(i) || 1); v = y;
    }
    uv[i * 2] = u * scale + offset;
    uv[i * 2 + 1] = v * scale + offset;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

interface Bucket {
  mat: THREE.Material;
  geos: THREE.BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

export interface BoxOpts {
  rx?: number; ry?: number; rz?: number;
  worldUV?: boolean; // default true
  uvScale?: number;
  shadow?: boolean;
}

/** Collects many primitives per material and merges them into a few draw calls. */
export class GeoBuilder {
  private buckets = new Map<THREE.Material, Bucket>();
  triangles = 0;

  private bucket(mat: THREE.Material, shadow = true): Bucket {
    let b = this.buckets.get(mat);
    if (!b) {
      b = { mat, geos: [], castShadow: shadow, receiveShadow: true };
      this.buckets.set(mat, b);
    }
    return b;
  }

  add(mat: THREE.Material, geo: THREE.BufferGeometry, matrix?: THREE.Matrix4, opts: { worldUV?: boolean; uvScale?: number; shadow?: boolean } = {}) {
    let g = geo.index ? geo : geo; // keep index
    if (matrix) {
      g = g.clone();
      g.applyMatrix4(matrix);
    }
    if (opts.worldUV ?? true) worldUV(g, opts.uvScale ?? 1);
    // normalise attribute set
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!g.index) {
      const idx = new Array(g.getAttribute('position').count).fill(0).map((_, i) => i);
      g.setIndex(idx);
    }
    this.bucket(mat, opts.shadow ?? true).geos.push(g);
    this.triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  }

  box(mat: THREE.Material, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, o: BoxOpts = {}) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    _e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    _q.setFromEuler(_e);
    _m.compose(_p.set(cx, cy, cz), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    this.add(mat, g, undefined, { worldUV: o.worldUV ?? true, uvScale: o.uvScale, shadow: o.shadow });
  }

  cylinder(mat: THREE.Material, cx: number, cy: number, cz: number, rTop: number, rBot: number, h: number, seg = 12, o: BoxOpts = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    _e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    _q.setFromEuler(_e);
    _m.compose(_p.set(cx, cy, cz), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    this.add(mat, g, undefined, { worldUV: o.worldUV ?? true, uvScale: o.uvScale, shadow: o.shadow });
  }

  build(name = 'merged'): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const b of this.buckets.values()) {
      if (!b.geos.length) continue;
      const merged = mergeGeometries(b.geos, false);
      for (const g of b.geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = b.receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      group.add(mesh);
    }
    return group;
  }
}

/** Sloped ramp/wedge box: rises along +X (local) from h0 to h1. */
export function rampGeometry(sx: number, sz: number, h0: number, h1: number, thickness = 0.3): THREE.BufferGeometry {
  const x0 = -sx / 2, x1 = sx / 2, z0 = -sz / 2, z1 = sz / 2;
  const b0 = Math.min(h0, h1) - thickness;
  const v: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    v.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  // top
  quad([x0, h0, z1], [x1, h1, z1], [x1, h1, z0], [x0, h0, z0]);
  // bottom
  quad([x0, b0, z0], [x1, b0, z0], [x1, b0, z1], [x0, b0, z1]);
  // sides
  quad([x0, b0, z1], [x1, b0, z1], [x1, h1, z1], [x0, h0, z1]);
  quad([x1, b0, z0], [x0, b0, z0], [x0, h0, z0], [x1, h1, z0]);
  quad([x1, b0, z1], [x1, b0, z0], [x1, h1, z0], [x1, h1, z1]);
  quad([x0, b0, z0], [x0, b0, z1], [x0, h0, z1], [x0, h0, z0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** Stairs geometry: steps rising along +X. */
export function stairsGeometry(sx: number, sz: number, h0: number, h1: number, steps: number): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  const dx = sx / steps;
  for (let i = 0; i < steps; i++) {
    const top = h0 + ((h1 - h0) * (i + 1)) / steps;
    const bottom = Math.min(h0, h1) - 0.2;
    const g = new THREE.BoxGeometry(dx, top - bottom, sz);
    g.translate(-sx / 2 + dx * (i + 0.5), (top + bottom) / 2, 0);
    geos.push(g);
  }
  const m = mergeGeometries(geos)!;
  geos.forEach((g) => g.dispose());
  return m;
}
