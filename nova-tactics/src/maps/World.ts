import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { SurfaceType } from '../core/types';

export const SURFACES: SurfaceType[] = ['concrete', 'metal', 'wood', 'snow', 'sand', 'glass', 'water', 'tile', 'fabric', 'energy', 'flesh'];
const SURF_ID = new Map(SURFACES.map((s, i) => [s, i]));

export interface RayHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  surface: SurfaceType;
  dynamic?: DynamicBox;
}

export interface WallSegment {
  enter: number;
  exit: number;
  surface: SurfaceType;
  normal: THREE.Vector3;
  exitNormal: THREE.Vector3;
}

/** A yaw-rotated solid box (doors, ability walls, round-start barriers). */
export interface DynamicBox {
  id: number;
  center: THREE.Vector3;
  half: THREE.Vector3;
  yaw: number;
  surface: SurfaceType;
  enabled: boolean;
  blocksBullets: boolean;
  blocksTeam?: 'atk' | 'def' | 'all'; // barrier only blocks a team
  hp?: number; // destructible
  onHit?: (dmg: number) => void;
  owner?: unknown;
  /** One-way passage: solid only for combatants already on the +dir side. */
  oneWayDir?: THREE.Vector3;
}

/** Collects collision triangles (with surface ids) to build the BVH. */
export class CollisionBuilder {
  private pos: number[] = [];
  private surf: number[] = [];

  add(geo: THREE.BufferGeometry, surface: SurfaceType, matrix?: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const p = g.getAttribute('position');
    const sid = SURF_ID.get(surface) ?? 0;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.surf.push(sid);
    }
    g.dispose();
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, surface: SurfaceType, ry = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (ry) g.rotateY(ry);
    g.translate(cx, cy, cz);
    this.add(g, surface);
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('surface', new THREE.Uint8BufferAttribute(this.surf, 1));
    const idx = new Uint32Array(this.pos.length / 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
}

const _ray = new THREE.Ray();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _seg = new THREE.Line3();
const _box = new THREE.Box3();
const _tri = new THREE.Vector3();
const _cap = new THREE.Vector3();

export interface CapsuleResult {
  grounded: boolean;
  groundNormal: THREE.Vector3;
  hitCeiling: boolean;
  pushed: THREE.Vector3;
}

/** Physics/collision world for static map geometry plus dynamic boxes. */
export class World {
  geometry: THREE.BufferGeometry;
  bvh: MeshBVH;
  dynamics: DynamicBox[] = [];
  private nextId = 1;
  bounds = new THREE.Box3();

  constructor(geo: THREE.BufferGeometry) {
    this.geometry = geo;
    this.bvh = new MeshBVH(geo, { targetLeafSize: 8 });
    geo.computeBoundingBox();
    this.bounds.copy(geo.boundingBox!);
  }

  addDynamic(d: Omit<DynamicBox, 'id'>): DynamicBox {
    const box = { ...d, id: this.nextId++ } as DynamicBox;
    this.dynamics.push(box);
    return box;
  }

  removeDynamic(b: DynamicBox) {
    const i = this.dynamics.indexOf(b);
    if (i >= 0) this.dynamics.splice(i, 1);
  }

  private surfaceOf(faceIndex: number): SurfaceType {
    const vi = this.geometry.index!.getX(faceIndex * 3);
    return SURFACES[(this.geometry.getAttribute('surface') as THREE.BufferAttribute).getX(vi)] ?? 'concrete';
  }

  /** Ray vs yaw-rotated box in local space. Returns [tEnter, tExit] or null. */
  private rayBox(b: DynamicBox, o: THREE.Vector3, d: THREE.Vector3): [number, number, THREE.Vector3] | null {
    const c = Math.cos(-b.yaw), s = Math.sin(-b.yaw);
    const ox = o.x - b.center.x, oz = o.z - b.center.z;
    const lo = [ox * c - oz * s, o.y - b.center.y, ox * s + oz * c];
    const ld = [d.x * c - d.z * s, d.y, d.x * s + d.z * c];
    const h = [b.half.x, b.half.y, b.half.z];
    let t0 = -Infinity, t1 = Infinity, axis = 0, sign = 1;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ld[i]) < 1e-9) {
        if (lo[i] < -h[i] || lo[i] > h[i]) return null;
        continue;
      }
      let ta = (-h[i] - lo[i]) / ld[i];
      let tb = (h[i] - lo[i]) / ld[i];
      let sg = -1;
      if (ta > tb) {
        const t = ta; ta = tb; tb = t;
        sg = 1;
      }
      if (ta > t0) {
        t0 = ta;
        axis = i;
        sign = sg;
      }
      t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    if (t1 < 0) return null;
    const ln = [0, 0, 0];
    ln[axis] = sign;
    // rotate normal back to world
    const cw = Math.cos(b.yaw), sw = Math.sin(b.yaw);
    const n = new THREE.Vector3(ln[0] * cw - ln[2] * sw, ln[1], ln[0] * sw + ln[2] * cw);
    return [Math.max(0, t0), t1, n];
  }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, opts: { bullets?: boolean; team?: string } = {}): RayHit | null {
    _ray.origin.copy(origin);
    _ray.direction.copy(dir);
    const h = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, maxDist);
    let best: RayHit | null = null;
    if (h) {
      const n = h.face ? h.face.normal.clone() : new THREE.Vector3(0, 1, 0);
      if (n.dot(dir) > 0) n.negate();
      best = { point: h.point.clone(), normal: n, distance: h.distance, surface: this.surfaceOf(h.faceIndex ?? 0) };
    }
    for (const b of this.dynamics) {
      if (!b.enabled) continue;
      if (opts.bullets && !b.blocksBullets) continue;
      if (b.blocksTeam && b.blocksTeam !== 'all' && opts.team && b.blocksTeam !== opts.team) continue;
      const r = this.rayBox(b, origin, dir);
      if (!r) continue;
      if (r[0] <= maxDist && (!best || r[0] < best.distance)) {
        best = { point: origin.clone().addScaledVector(dir, r[0]), normal: r[2], distance: r[0], surface: b.surface, dynamic: b };
      }
    }
    return best;
  }

  /** All wall segments (entry/exit pairs) along a ray, for penetration. */
  wallSegments(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): WallSegment[] {
    _ray.origin.copy(origin);
    _ray.direction.copy(dir);
    const hits = this.bvh.raycast(_ray, THREE.DoubleSide, 0, maxDist);
    hits.sort((a, b) => a.distance - b.distance);
    const segs: WallSegment[] = [];
    let depth = 0;
    let cur: WallSegment | null = null;
    let lastD = -1;
    for (const h of hits) {
      if (Math.abs(h.distance - lastD) < 1e-4) continue; // shared edges
      lastD = h.distance;
      const n = h.face!.normal;
      const entering = n.dot(dir) < 0;
      if (entering) {
        if (depth === 0) cur = { enter: h.distance, exit: maxDist, surface: this.surfaceOf(h.faceIndex ?? 0), normal: n.clone(), exitNormal: n.clone().negate() };
        depth++;
      } else {
        if (depth > 0) depth--;
        if (depth === 0 && cur) {
          cur.exit = h.distance;
          cur.exitNormal = n.clone();
          segs.push(cur);
          cur = null;
        } else if (!cur && segs.length === 0) {
          // started inside geometry
          segs.push({ enter: 0, exit: h.distance, surface: this.surfaceOf(h.faceIndex ?? 0), normal: n.clone().negate(), exitNormal: n.clone() });
        }
      }
    }
    if (cur) segs.push(cur);
    for (const b of this.dynamics) {
      if (!b.enabled || !b.blocksBullets) continue;
      const r = this.rayBox(b, origin, dir);
      if (r && r[0] <= maxDist) {
        segs.push({ enter: r[0], exit: Math.min(r[1], maxDist), surface: b.surface, normal: r[2], exitNormal: r[2].clone().negate() });
        (segs[segs.length - 1] as any).dynamic = b;
      }
    }
    segs.sort((a, b) => a.enter - b.enter);
    return segs;
  }

  /** Line of sight test (static + dynamic bullet-blocking geometry). */
  visible(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _v.subVectors(b, a);
    const d = _v.length();
    if (d < 1e-4) return true;
    _v.divideScalar(d);
    return !this.raycast(a, _v, d - 0.05, { bullets: true });
  }

  groundAt(x: number, z: number, fromY = 50): number | null {
    _v.set(x, fromY, z);
    _v2.set(0, -1, 0);
    const h = this.raycast(_v, _v2, 200);
    return h ? h.point.y : null;
  }

  /**
   * Resolve a vertical capsule (feet position) against the world.
   * `pos` is modified in place. Returns contact info.
   */
  resolveCapsule(pos: THREE.Vector3, radius: number, height: number, team?: string): CapsuleResult {
    const res: CapsuleResult = { grounded: false, groundNormal: new THREE.Vector3(0, 1, 0), hitCeiling: false, pushed: new THREE.Vector3() };
    const start = pos.clone();
    for (let iter = 0; iter < 3; iter++) {
      _seg.start.set(pos.x, pos.y + radius, pos.z);
      _seg.end.set(pos.x, pos.y + height - radius, pos.z);
      _box.makeEmpty();
      _box.expandByPoint(_seg.start);
      _box.expandByPoint(_seg.end);
      _box.min.addScalar(-radius);
      _box.max.addScalar(radius);
      let moved = false;
      this.bvh.shapecast({
        intersectsBounds: (box) => box.intersectsBox(_box),
        intersectsTriangle: (tri) => {
          const dist = tri.closestPointToSegment(_seg, _tri, _cap);
          if (dist < radius) {
            const depth = radius - dist;
            const dir = _cap.clone().sub(_tri);
            if (dir.lengthSq() < 1e-10) dir.copy(tri.getNormal(new THREE.Vector3()));
            dir.normalize();
            _seg.start.addScaledVector(dir, depth);
            _seg.end.addScaledVector(dir, depth);
            if (dir.y > 0.55) {
              res.grounded = true;
              res.groundNormal.copy(dir);
            }
            if (dir.y < -0.5) res.hitCeiling = true;
            moved = true;
          }
          return false;
        },
      });
      // dynamic boxes
      for (const b of this.dynamics) {
        if (!b.enabled) continue;
        if (b.blocksTeam && b.blocksTeam !== 'all' && team && b.blocksTeam !== team) continue;
        if (b.blocksTeam && b.blocksTeam !== 'all' && !team) continue;
        if (b.oneWayDir) {
          const side = (_seg.start.x - b.center.x) * b.oneWayDir.x + (_seg.start.z - b.center.z) * b.oneWayDir.z;
          if (side < 0) continue;
        }
        const c = Math.cos(-b.yaw), s = Math.sin(-b.yaw);
        const ox = _seg.start.x - b.center.x, oz = _seg.start.z - b.center.z;
        const lx = ox * c - oz * s, lz = ox * s + oz * c;
        const y0 = _seg.start.y - b.center.y, y1 = _seg.end.y - b.center.y;
        const cx = Math.max(-b.half.x, Math.min(b.half.x, lx));
        const cz = Math.max(-b.half.z, Math.min(b.half.z, lz));
        let sy: number, by: number;
        if (y1 < -b.half.y) { sy = y1; by = -b.half.y; }
        else if (y0 > b.half.y) { sy = y0; by = b.half.y; }
        else { sy = Math.max(y0, Math.min(y1, 0)); by = Math.max(-b.half.y, Math.min(b.half.y, sy)); }
        let dx = lx - cx, dy = sy - by, dz = lz - cz;
        let dist = Math.hypot(dx, dy, dz);
        if (dist >= radius) continue;
        if (dist < 1e-6) {
          // inside: push out along smallest axis in XZ
          const px = b.half.x - Math.abs(lx), pz = b.half.z - Math.abs(lz);
          if (px < pz) { dx = Math.sign(lx) || 1; dz = 0; dist = -px; }
          else { dz = Math.sign(lz) || 1; dx = 0; dist = -pz; }
          dy = 0;
        } else {
          dx /= dist; dy /= dist; dz /= dist;
        }
        const depth = radius - dist;
        const cw = Math.cos(b.yaw), sw = Math.sin(b.yaw);
        const wx = dx * cw - dz * sw, wz = dx * sw + dz * cw;
        _seg.start.x += wx * depth; _seg.start.y += dy * depth; _seg.start.z += wz * depth;
        _seg.end.x += wx * depth; _seg.end.y += dy * depth; _seg.end.z += wz * depth;
        if (dy > 0.55) res.grounded = true;
        moved = true;
      }
      pos.set(_seg.start.x, _seg.start.y - radius, _seg.start.z);
      if (!moved) break;
    }
    res.pushed.subVectors(pos, start);
    return res;
  }

  /** Sweep a sphere-ish projectile: returns hit along segment or null. */
  sweep(from: THREE.Vector3, to: THREE.Vector3): RayHit | null {
    _v.subVectors(to, from);
    const d = _v.length();
    if (d < 1e-6) return null;
    _v.divideScalar(d);
    return this.raycast(from, _v, d, { bullets: true });
  }
}
