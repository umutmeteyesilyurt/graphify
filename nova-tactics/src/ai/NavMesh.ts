import * as THREE from 'three';
import { CELL, type GameMap } from '../maps/MapBuilder';

/**
 * Navigation mesh built from the map grid: walkable cells are merged into
 * convex rectangular regions; shared edges become portals. Paths are found
 * with A* over regions and straightened with the funnel algorithm.
 * Supports directed edges (one-way doors), blockable regions (doors) and
 * teleporter links.
 */
export interface NavRegion {
  id: number;
  x0: number; z0: number; x1: number; z1: number; // inclusive cell bounds
  kind: string; // floor | ramp | door | oneway | tele
  center: THREE.Vector3;
  links: NavLink[];
  area: number;
  cells: number;
}

export interface NavLink {
  to: number;
  a: THREE.Vector3; // portal endpoints (world, xz)
  b: THREE.Vector3;
  mid: THREE.Vector3;
  cost: number;
  teleport?: boolean;
}

const BLOCK = new Set('#kKp|-='.split(''));

export class NavMesh {
  map: GameMap;
  regions: NavRegion[] = [];
  cellRegion: Int32Array;
  /** Region-level blockers queried at path time (closed doors). */
  blocked: (r: NavRegion) => boolean = () => false;
  private ox: number;
  private oz: number;

  constructor(map: GameMap) {
    this.map = map;
    const W = map.w, H = map.h;
    this.ox = (-W * CELL) / 2;
    this.oz = (-H * CELL) / 2;
    this.cellRegion = new Int32Array(W * H).fill(-1);
    const grid = map.grid;
    const walk = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < H && !BLOCK.has(grid[z][x]) && map.isWalkable(x, z);
    const keyOf = (x: number, z: number): string | null => {
      if (!walk(x, z)) return null;
      const c = grid[z][x];
      if (c === '/') {
        const r = map.ramps.get(`${x},${z}`);
        return `ramp|${r?.axis}|${x}|${z}`; // every ramp cell is its own region (correct heights)
      }
      if (c === 'D') return 'door';
      if (c === 'O') return 'oneway';
      if ('TtUu'.includes(c)) return `tele|${x}|${z}`;
      return `floor|${map.heights[z][x]}`;
    };
    // greedy rectangles
    const used = new Uint8Array(W * H);
    for (let z = 0; z < H; z++)
      for (let x = 0; x < W; x++) {
        if (used[z * W + x]) continue;
        const k = keyOf(x, z);
        if (k === null) continue;
        let x1 = x;
        while (x1 + 1 < W && !used[z * W + x1 + 1] && keyOf(x1 + 1, z) === k && x1 - x < 6) x1++;
        let z1 = z;
        outer: while (z1 + 1 < H && z1 - z < 6) {
          for (let xx = x; xx <= x1; xx++) if (used[(z1 + 1) * W + xx] || keyOf(xx, z1 + 1) !== k) break outer;
          z1++;
        }
        const id = this.regions.length;
        for (let zz = z; zz <= z1; zz++)
          for (let xx = x; xx <= x1; xx++) {
            used[zz * W + xx] = 1;
            this.cellRegion[zz * W + xx] = id;
          }
        const cx = this.ox + ((x + x1 + 1) / 2) * CELL, cz = this.oz + ((z + z1 + 1) / 2) * CELL;
        const midCell = map.cellCenter(Math.floor((x + x1) / 2), Math.floor((z + z1) / 2));
        this.regions.push({
          id, x0: x, z0: z, x1, z1, kind: k.split('|')[0], center: new THREE.Vector3(cx, midCell.y, cz), links: [],
          area: (x1 - x + 1) * (z1 - z + 1) * CELL * CELL, cells: (x1 - x + 1) * (z1 - z + 1),
        });
      }
    // portals between neighbouring regions (scan cell edges)
    const edgeMap = new Map<string, { a: THREE.Vector3; b: THREE.Vector3 }>();
    const heightOk = (ax: number, az: number, bx: number, bz: number) => Math.abs(map.heights[az][ax] - map.heights[bz][bx]) <= 1.05 && (grid[az][ax] === '/' || grid[bz][bx] === '/' || Math.abs(map.heights[az][ax] - map.heights[bz][bx]) <= 0.6);
    for (let z = 0; z < H; z++)
      for (let x = 0; x < W; x++) {
        const ra = this.cellRegion[z * W + x];
        if (ra < 0) continue;
        for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
          const nx = x + dx, nz = z + dz;
          if (nx >= W || nz >= H) continue;
          const rb = this.cellRegion[nz * W + nx];
          if (rb < 0 || rb === ra) continue;
          if (!heightOk(x, z, nx, nz)) continue;
          // cell edge segment
          const ex = this.ox + (x + 1) * CELL, ez = this.oz + (z + 1) * CELL;
          const p1 = dx ? new THREE.Vector3(ex, 0, this.oz + z * CELL) : new THREE.Vector3(this.ox + x * CELL, 0, ez);
          const p2 = dx ? new THREE.Vector3(ex, 0, this.oz + (z + 1) * CELL) : new THREE.Vector3(this.ox + (x + 1) * CELL, 0, ez);
          for (const [from, to] of [[ra, rb], [rb, ra]]) {
            const key = from + '>' + to;
            const e = edgeMap.get(key);
            if (!e) edgeMap.set(key, { a: p1.clone(), b: p2.clone() });
            else {
              // extend the portal (edges are collinear for rectangle neighbours)
              if (dx) {
                e.a.z = Math.min(e.a.z, p1.z);
                e.b.z = Math.max(e.b.z, p2.z);
              } else {
                e.a.x = Math.min(e.a.x, p1.x);
                e.b.x = Math.max(e.b.x, p2.x);
              }
            }
          }
        }
      }
    // one-way doors: forbid entering the membrane from the +dir side and leaving it towards the -dir side
    const dirVec = map.oneWays[0]?.dir;
    for (const [key, e] of edgeMap) {
      const [from, to] = key.split('>').map(Number);
      const A = this.regions[from], B = this.regions[to];
      if (dirVec && (A.kind === 'oneway' || B.kind === 'oneway')) {
        const travel = B.center.clone().sub(A.center);
        if (travel.dot(dirVec) < 0) continue; // against the allowed direction
      }
      // shrink portal by agent radius so paths don't hug corners
      const len = e.a.distanceTo(e.b);
      const shrink = Math.min(0.62, len * 0.3);
      const dir = e.b.clone().sub(e.a).normalize();
      const a = e.a.clone().addScaledVector(dir, shrink), b = e.b.clone().addScaledVector(dir, -shrink);
      const mid = a.clone().lerp(b, 0.5);
      A.links.push({ to, a, b, mid, cost: A.center.distanceTo(mid) + mid.distanceTo(B.center) });
    }
    // teleporter links
    for (const t of map.teleporters) {
      const ra = this.cellRegion[t.cellA[1] * W + t.cellA[0]], rb = this.cellRegion[t.cellB[1] * W + t.cellB[0]];
      if (ra < 0 || rb < 0) continue;
      this.regions[ra].links.push({ to: rb, a: t.a.clone(), b: t.a.clone(), mid: t.a.clone(), cost: 6, teleport: true });
      this.regions[rb].links.push({ to: ra, a: t.b.clone(), b: t.b.clone(), mid: t.b.clone(), cost: 6, teleport: true });
    }
  }

  regionAt(p: THREE.Vector3): NavRegion | null {
    const [x, z] = this.map.worldToCell(p);
    if (x < 0 || z < 0 || x >= this.map.w || z >= this.map.h) return null;
    const id = this.cellRegion[z * this.map.w + x];
    if (id >= 0) return this.regions[id];
    // off-mesh (e.g. standing next to a crate): nearest region within 1 cell
    let best: NavRegion | null = null, bd = Infinity;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= this.map.w || nz >= this.map.h) continue;
        const r = this.cellRegion[nz * this.map.w + nx];
        if (r < 0) continue;
        const d = this.regions[r].center.distanceTo(p);
        if (d < bd) {
          bd = d;
          best = this.regions[r];
        }
      }
    return best;
  }

  /** Clamp a point into its region (useful for targets on obstacles). */
  snap(p: THREE.Vector3): THREE.Vector3 {
    const r = this.regionAt(p);
    if (!r) return p.clone();
    const x0 = this.ox + r.x0 * CELL + 0.5, x1 = this.ox + (r.x1 + 1) * CELL - 0.5;
    const z0 = this.oz + r.z0 * CELL + 0.5, z1 = this.oz + (r.z1 + 1) * CELL - 0.5;
    return new THREE.Vector3(Math.min(x1, Math.max(x0, p.x)), p.y, Math.min(z1, Math.max(z0, p.z)));
  }

  /** A* over regions; returns the region chain and links used. */
  private astar(start: NavRegion, goal: NavRegion, goalPos: THREE.Vector3): NavLink[] | null {
    if (start === goal) return [];
    const n = this.regions.length;
    const g = new Float32Array(n).fill(Infinity);
    const f = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const cameLink: Array<NavLink | null> = new Array(n).fill(null);
    const open: number[] = [start.id];
    const inOpen = new Uint8Array(n);
    inOpen[start.id] = 1;
    g[start.id] = 0;
    f[start.id] = start.center.distanceTo(goalPos);
    let iter = 0;
    while (open.length && iter++ < 4000) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi];
      open.splice(bi, 1);
      inOpen[cur] = 0;
      if (cur === goal.id) {
        const links: NavLink[] = [];
        let c = cur;
        while (came[c] >= 0) {
          links.push(cameLink[c]!);
          c = came[c];
        }
        return links.reverse();
      }
      for (const l of this.regions[cur].links) {
        const nb = this.regions[l.to];
        if (this.blocked(nb)) continue;
        const ng = g[cur] + l.cost;
        if (ng < g[l.to]) {
          g[l.to] = ng;
          f[l.to] = ng + nb.center.distanceTo(goalPos);
          came[l.to] = cur;
          cameLink[l.to] = l;
          if (!inOpen[l.to]) {
            inOpen[l.to] = 1;
            open.push(l.to);
          }
        }
      }
    }
    return null;
  }

  /** Path as a list of world points (funnel-straightened). */
  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] | null {
    const a = this.regionAt(from), b = this.regionAt(to);
    if (!a || !b) return null;
    const links = this.astar(a, b, to);
    if (!links) return null;
    const end = this.snap(to);
    // split around teleports: funnel each segment separately
    const out: THREE.Vector3[] = [];
    let segStart = from.clone();
    let portals: Array<[THREE.Vector3, THREE.Vector3]> = [];
    for (const l of links) {
      if (l.teleport) {
        out.push(...this.funnel(segStart, l.mid.clone(), portals));
        const dest = this.regions[l.to].center.clone();
        // teleport arrival point is the paired pad (region centre of a 1-cell tele region)
        out.push(l.mid.clone());
        (out[out.length - 1] as THREE.Vector3 & { tele?: boolean }).tele = true;
        segStart = dest;
        portals = [];
        continue;
      }
      portals.push([l.a, l.b]);
    }
    out.push(...this.funnel(segStart, end, portals));
    for (const p of out) {
      const [x, z] = this.map.worldToCell(p);
      const h = this.map.heights[Math.max(0, Math.min(this.map.h - 1, z))]?.[Math.max(0, Math.min(this.map.w - 1, x))] ?? 0;
      p.y = h;
    }
    return out;
  }

  /** Simple stupid funnel algorithm in XZ. */
  private funnel(start: THREE.Vector3, end: THREE.Vector3, portals: Array<[THREE.Vector3, THREE.Vector3]>): THREE.Vector3[] {
    const pts: Array<[THREE.Vector3, THREE.Vector3]> = [[start, start]];
    // orient each portal as (left, right) relative to travel
    let prev = start;
    for (const [p, q] of portals) {
      const mid = p.clone().lerp(q, 0.5);
      const dir = mid.clone().sub(prev);
      const cross = (q.x - p.x) * dir.z - (q.z - p.z) * dir.x;
      pts.push(cross > 0 ? [p, q] : [q, p]);
      prev = mid;
    }
    pts.push([end, end]);
    const tri2 = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => (c.x - a.x) * (b.z - a.z) - (b.x - a.x) * (c.z - a.z);
    const out: THREE.Vector3[] = [];
    let apex = start, left = pts[0][0], right = pts[0][1];
    let apexI = 0, leftI = 0, rightI = 0;
    for (let i = 1; i < pts.length && out.length < 200; i++) {
      const [l, r] = pts[i];
      // right side
      if (tri2(apex, right, r) <= 0) {
        if (apex.equals(right) || tri2(apex, left, r) > 0) {
          right = r;
          rightI = i;
        } else {
          out.push(left.clone());
          apex = left;
          apexI = leftI;
          left = right = apex;
          leftI = rightI = apexI;
          i = apexI;
          continue;
        }
      }
      // left side
      if (tri2(apex, left, l) >= 0) {
        if (apex.equals(left) || tri2(apex, right, l) < 0) {
          left = l;
          leftI = i;
        } else {
          out.push(right.clone());
          apex = right;
          apexI = rightI;
          left = right = apex;
          leftI = rightI = apexI;
          i = apexI;
          continue;
        }
      }
    }
    out.push(end.clone());
    return out;
  }

  /** Random walkable point inside a region set (for spreading bots). */
  randomPointIn(r: NavRegion): THREE.Vector3 {
    const x = r.x0 + Math.floor(Math.random() * (r.x1 - r.x0 + 1));
    const z = r.z0 + Math.floor(Math.random() * (r.z1 - r.z0 + 1));
    return this.map.cellCenter(x, z);
  }

  /** Cells adjacent to walls/cover inside a radius (holding/cover spots). */
  coverSpots(center: THREE.Vector3, radius: number): THREE.Vector3[] {
    const [cx, cz] = this.map.worldToCell(center);
    const rc = Math.ceil(radius / CELL);
    const out: THREE.Vector3[] = [];
    for (let z = cz - rc; z <= cz + rc; z++)
      for (let x = cx - rc; x <= cx + rc; x++) {
        if (x < 0 || z < 0 || x >= this.map.w || z >= this.map.h) continue;
        if (this.cellRegion[z * this.map.w + x] < 0) continue;
        let cover = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const c = this.map.grid[z + dz]?.[x + dx];
          if (c && BLOCK.has(c)) cover++;
        }
        if (cover > 0) out.push(this.map.cellCenter(x, z));
      }
    return out.filter((p) => p.distanceTo(center) <= radius);
  }
}
