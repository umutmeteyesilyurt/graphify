import * as THREE from 'three';
import { GeoBuilder, rampGeometry, stairsGeometry, type BoxOpts } from '../render/geom';
import { CollisionBuilder } from './World';
import type { SurfaceType } from '../core/types';

/** Adds visual (merged by material) + collision geometry in one call. */
export class MapKit {
  geo = new GeoBuilder();
  decor = new GeoBuilder(); // no collision
  col = new CollisionBuilder();
  extra: THREE.Object3D[] = [];

  box(mat: THREE.Material, surf: SurfaceType | null, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, o: BoxOpts = {}) {
    this.geo.box(mat, cx, cy, cz, sx, sy, sz, o);
    if (surf) {
      if (o.rx || o.rz) {
        const g = new THREE.BoxGeometry(sx, sy, sz);
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(cx, cy, cz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)),
          new THREE.Vector3(1, 1, 1),
        );
        this.col.add(g, surf, m);
        g.dispose();
      } else this.col.box(cx, cy, cz, sx, sy, sz, surf, o.ry ?? 0);
    }
  }

  /** Box defined by min/max corners (axis aligned). */
  aabb(mat: THREE.Material, surf: SurfaceType | null, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: BoxOpts = {}) {
    this.box(mat, surf, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), o);
  }

  decoBox(mat: THREE.Material, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, o: BoxOpts = {}) {
    this.decor.box(mat, cx, cy, cz, sx, sy, sz, o);
  }

  cylinder(mat: THREE.Material, surf: SurfaceType | null, cx: number, cy: number, cz: number, r: number, h: number, seg = 16, collide = true) {
    this.geo.cylinder(mat, cx, cy, cz, r, r, h, seg);
    if (surf && collide) {
      const g = new THREE.CylinderGeometry(r, r, h, Math.min(seg, 12));
      g.translate(cx, cy, cz);
      this.col.add(g, surf);
      g.dispose();
    }
  }

  /** Ramp rising along direction `dir` (0:+x 1:+z 2:-x 3:-z). */
  ramp(mat: THREE.Material, surf: SurfaceType, cx: number, cz: number, length: number, width: number, h0: number, h1: number, dir: number, stairs = false) {
    const m = new THREE.Matrix4().makeRotationY(-dir * (Math.PI / 2));
    m.setPosition(cx, 0, cz);
    const vis = stairs ? stairsGeometry(length, width, h0, h1, Math.max(3, Math.round(Math.abs(h1 - h0) / 0.22))) : rampGeometry(length, width, h0, h1, 0.4);
    this.geo.add(mat, vis, m);
    vis.dispose();
    // collision is always a smooth ramp (stairs are walkable)
    const col = rampGeometry(length, width, h0, h1, 0.4);
    this.col.add(col, surf, m);
    col.dispose();
  }

  geometryRaw(mat: THREE.Material, surf: SurfaceType | null, g: THREE.BufferGeometry, m?: THREE.Matrix4, decor = false) {
    (decor ? this.decor : this.geo).add(mat, g, m);
    if (surf) this.col.add(g, surf, m);
  }

  build(): { visual: THREE.Group; collision: THREE.BufferGeometry } {
    const visual = new THREE.Group();
    visual.add(this.geo.build('level'));
    const d = this.decor.build('decor');
    d.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false;
    });
    visual.add(d);
    for (const e of this.extra) visual.add(e);
    return { visual, collision: this.col.build() };
  }
}
