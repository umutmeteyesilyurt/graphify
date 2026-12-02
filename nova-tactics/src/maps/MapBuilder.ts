import * as THREE from 'three';
import { MapKit } from './MapKit';
import { LAYOUTS, type MapLayout } from './layouts';
import { THEMES, type Theme, type DecorCtx, type WallFace } from './Themes';
import { rampGeometry, stairsGeometry } from '../render/geom';
import { canvasTexture, softSprite } from '../render/Textures';
import type { LightingConfig } from '../render/Renderer';
import type { SurfaceType, Team } from '../core/types';
import { rng } from '../core/math';

export const CELL = 3;
const FLOORISH = new Set('.ABCadbekKp|-=/DTtUuOw'.split(''));

export interface SiteInfo {
  name: 'A' | 'B' | 'C';
  cells: Array<[number, number]>;
  center: THREE.Vector3;
  min: THREE.Vector3;
  max: THREE.Vector3;
}

export interface BarrierInfo {
  team: Team;
  center: THREE.Vector3;
  half: THREE.Vector3;
}

export interface DoorInfo {
  cells: Array<[number, number]>;
  center: THREE.Vector3;
  half: THREE.Vector3;
}

export interface TeleInfo {
  a: THREE.Vector3;
  b: THREE.Vector3;
  cellA: [number, number];
  cellB: [number, number];
}

export interface OneWayInfo {
  center: THREE.Vector3;
  half: THREE.Vector3;
  dir: THREE.Vector3;
  cells: Array<[number, number]>;
}

export interface RampInfo {
  h: number;
  axis: 'x' | 'z';
  ha: number;
  hb: number;
}

/** A fully built map: visuals, collision, gameplay zones and navigation grid. */
export interface GameMap {
  id: string;
  name: string;
  desc: string;
  layout: MapLayout;
  theme: Theme;
  visual: THREE.Group;
  roofs: THREE.Group;
  collision: THREE.BufferGeometry;
  lighting: LightingConfig;
  w: number;
  h: number;
  grid: string[][];
  heights: number[][]; // walk height of each cell (ramps interpolated)
  ramps: Map<string, RampInfo>;
  spawns: Record<Team, THREE.Vector3[]>;
  sites: SiteInfo[];
  barriers: BarrierInfo[];
  doors: DoorInfo[];
  teleporters: TeleInfo[];
  oneWays: OneWayInfo[];
  animators: Array<(dt: number, t: number) => void>;
  cellCenter(x: number, z: number): THREE.Vector3;
  worldToCell(p: THREE.Vector3): [number, number];
  isWalkable(x: number, z: number): boolean;
  siteAt(p: THREE.Vector3): SiteInfo | null;
}

function heightRects(layout: MapLayout) {
  const H: number[][] = [];
  for (let z = 0; z < layout.h; z++) {
    H.push(new Array(layout.w).fill(0));
    for (let x = 0; x < layout.w; x++) {
      for (const [x0, z0, x1, z1, h] of layout.heights) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) H[z][x] = h;
    }
  }
  return H;
}

/** Ramp heights interpolated between floor cells at both ends (matches tools/mapgen.py). */
function computeRamps(grid: string[][], base: number[][], w: number, h: number) {
  const ramps = new Map<string, RampInfo>();
  const isFloor = (x: number, z: number) => x >= 0 && z >= 0 && x < w && z < h && FLOORISH.has(grid[z][x]) && grid[z][x] !== '/';
  for (let z = 0; z < h; z++)
    for (let x = 0; x < w; x++) {
      if (grid[z][x] !== '/') continue;
      // choose the axis with the shorter run (tie -> z), like tools/mapgen.py
      let best: { n: number; zPref: number; info: RampInfo } | null = null;
      for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
        let ax = x, az = z;
        while (ax >= 0 && az >= 0 && grid[az]?.[ax] === '/') { ax -= dx; az -= dz; }
        let bx = x, bz = z;
        while (bx < w && bz < h && grid[bz]?.[bx] === '/') { bx += dx; bz += dz; }
        if (!isFloor(ax, az) || !isFloor(bx, bz)) continue;
        const ha = base[az][ax], hb = base[bz][bx];
        if (ha === hb) continue;
        const n = bx - ax + (bz - az) - 1;
        const i = x - ax + (z - az) - 1;
        const t = (i + 0.5) / n;
        const info: RampInfo = { h: ha + (hb - ha) * t, axis: dx ? 'x' : 'z', ha: ha + ((hb - ha) * i) / n, hb: ha + ((hb - ha) * (i + 1)) / n };
        const zPref = dz ? 0 : 1;
        if (!best || n < best.n || (n === best.n && zPref < best.zPref)) best = { n, zPref, info };
      }
      if (best) ramps.set(`${x},${z}`, best.info);
    }
  return ramps;
}

/** Greedy rectangle decomposition of cells satisfying `pred` with equal key. */
function greedyRects(w: number, h: number, key: (x: number, z: number) => string | null) {
  const used = new Uint8Array(w * h);
  const out: Array<{ x0: number; z0: number; x1: number; z1: number; k: string }> = [];
  for (let z = 0; z < h; z++)
    for (let x = 0; x < w; x++) {
      if (used[z * w + x]) continue;
      const k = key(x, z);
      if (k === null) continue;
      let x1 = x;
      while (x1 + 1 < w && !used[z * w + x1 + 1] && key(x1 + 1, z) === k) x1++;
      let z1 = z;
      outer: while (z1 + 1 < h) {
        for (let xx = x; xx <= x1; xx++) if (used[(z1 + 1) * w + xx] || key(xx, z1 + 1) !== k) break outer;
        z1++;
      }
      for (let zz = z; zz <= z1; zz++) for (let xx = x; xx <= x1; xx++) used[zz * w + xx] = 1;
      out.push({ x0: x, z0: z, x1, z1, k });
    }
  return out;
}

function siteLetterTexture(letter: string, color: string) {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = color;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 110, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = '900 170px Segoe UI, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, w / 2, h / 2 + 10);
  });
}

const builtCache = new Map<string, GameMap>();

export function mapIds(includeRange = false) {
  return LAYOUTS.filter((l) => includeRange || l.id !== 'range').map((l) => l.id);
}

export function layoutOf(id: string): MapLayout {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
}

/** Build a map from its ASCII layout and theme. */
export function buildMap(id: string): GameMap {
  const cached = builtCache.get(id);
  if (cached) return cached;
  const layout = layoutOf(id);
  const theme = THEMES[layout.theme] ?? THEMES.range;
  const W = layout.w, H = layout.h;
  const grid = layout.rows.map((r) => r.split(''));
  const base = heightRects(layout);
  const ramps = computeRamps(grid, base, W, H);
  const heights = base.map((row, z) => row.map((v, x) => ramps.get(`${x},${z}`)?.h ?? v));
  const ox = (-W * CELL) / 2, oz = (-H * CELL) / 2;
  const cx = (x: number) => ox + (x + 0.5) * CELL;
  const cz = (z: number) => oz + (z + 0.5) * CELL;
  const cellCenter = (x: number, z: number) => new THREE.Vector3(cx(x), heights[z]?.[x] ?? 0, cz(z));
  const isFloor = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < H && FLOORISH.has(grid[z][x]);
  const roofAt = (x: number, z: number): number | null => {
    for (const [x0, z0, x1, z1, rh] of layout.roofs) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return rh;
    return null;
  };
  const mats = theme.mats();
  const kit = new MapKit();
  const roofKit = new MapKit();
  const surf = theme.surfaces;
  const wallH = theme.wallHeight;

  // ---------------------------------------------------------------- floors
  const floorKey = (x: number, z: number) => {
    if (!isFloor(x, z) || grid[z][x] === '/') return null;
    const site = 'ABC'.includes(grid[z][x]);
    const indoor = roofAt(x, z) !== null;
    return `${base[z][x]}|${site ? 's' : indoor ? 'i' : 'o'}`;
  };
  for (const r of greedyRects(W, H, floorKey)) {
    const [hs, kind] = r.k.split('|');
    const top = Number(hs);
    const mat = kind === 's' ? mats.site : kind === 'i' ? mats.floorIn : mats.floorOut;
    const s: SurfaceType = kind === 'i' ? surf.floorIn : surf.floorOut;
    const x0 = ox + r.x0 * CELL, x1 = ox + (r.x1 + 1) * CELL, z0 = oz + r.z0 * CELL, z1 = oz + (r.z1 + 1) * CELL;
    if (top > 0.35) {
      kit.aabb(mats.ramp, s, x0, -1.2, z0, x1, top - 0.3, z1);
      kit.aabb(mat, s, x0, top - 0.3, z0, x1, top, z1);
      // edge trim on raised platforms
      kit.decoBox(mats.trim, (x0 + x1) / 2, top - 0.31, (z0 + z1) / 2, x1 - x0 + 0.08, 0.06, z1 - z0 + 0.08);
    } else kit.aabb(mat, s, x0, -1.2, z0, x1, top, z1);
  }
  // ramps / stairs
  for (const [k, info] of ramps) {
    const [x, z] = k.split(',').map(Number);
    const lo = Math.min(info.ha, info.hb);
    // supporting block below the ramp
    if (lo > 0.01) kit.aabb(mats.ramp, surf.floorOut, cx(x) - CELL / 2, -1.2, cz(z) - CELL / 2, cx(x) + CELL / 2, lo - 0.02, cz(z) + CELL / 2);
    const dir = info.axis === 'x' ? 0 : 1; // ramp rises along +x or +z when hb > ha
    kit.ramp(mats.ramp, surf.floorOut, cx(x), cz(z), CELL, CELL, info.ha, info.hb, dir, theme.stairs);
  }

  // ----------------------------------------------------------------- walls
  const wallFaces: WallFace[] = [];
  const isWall = (x: number, z: number) => x < 0 || z < 0 || x >= W || z >= H || grid[z][x] === '#';
  const neighbourTop = (x: number, z: number) => {
    let m = -1;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (isFloor(nx, nz)) m = Math.max(m, Math.max(base[nz][nx], heights[nz][nx]));
    }
    return m;
  };
  const wallKey = (x: number, z: number) => {
    if (grid[z][x] !== '#') return null;
    const t = neighbourTop(x, z);
    if (t < 0) return 'cap';
    return 'w' + Math.ceil(t);
  };
  for (const r of greedyRects(W, H, wallKey)) {
    const x0 = ox + r.x0 * CELL, x1 = ox + (r.x1 + 1) * CELL, z0 = oz + r.z0 * CELL, z1 = oz + (r.z1 + 1) * CELL;
    if (r.k === 'cap') {
      kit.decoBox(mats.wallTop, (x0 + x1) / 2, wallH + 0.15, (z0 + z1) / 2, x1 - x0, 0.3, z1 - z0);
      continue;
    }
    const top = Number(r.k.slice(1)) + wallH;
    const mat = (r.x0 * 7 + r.z0 * 13) % 5 === 0 ? mats.wallAlt : mats.wall;
    kit.aabb(mat, surf.wall, x0, -1.2, z0, x1, top, z1);
    kit.decoBox(mats.wallTop, (x0 + x1) / 2, top + 0.1, (z0 + z1) / 2, x1 - x0 + 0.1, 0.2, z1 - z0 + 0.1);
  }
  // collect wall faces adjacent to floor (for trims & decoration)
  for (let z = 0; z < H; z++)
    for (let x = 0; x < W; x++) {
      if (!isFloor(x, z)) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (!isWall(x + dx, z + dz)) continue;
        const h = Math.max(base[z][x], heights[z][x]);
        const wx = cx(x) + dx * CELL * 0.5, wz = cz(z) + dz * CELL * 0.5;
        wallFaces.push({ x, z, dx, dz, h, pos: new THREE.Vector3(wx, h, wz), roof: roofAt(x, z), top: neighbourTop(x + dx, z + dz) + wallH });
      }
    }
  // trims: baseboard + mid band along every wall face
  for (const f of wallFaces) {
    const along = f.dx !== 0 ? 'z' : 'x';
    const len = CELL + 0.02;
    const px = f.pos.x - f.dx * 0.06, pz = f.pos.z - f.dz * 0.06;
    if (along === 'z') kit.decoBox(mats.trim, px, f.h + 0.15, pz, 0.12, 0.3, len);
    else kit.decoBox(mats.trim, px, f.h + 0.15, pz, len, 0.3, 0.12);
  }

  // ------------------------------------------------------------ cell props
  const r = rng(layout.id.length * 1013);
  for (let z = 0; z < H; z++)
    for (let x = 0; x < W; x++) {
      const c = grid[z][x];
      const p = cellCenter(x, z);
      const hz = base[z][x];
      switch (c) {
        case 'k':
          theme.crate(kit, mats, p.clone().setY(hz), false, r);
          break;
        case 'K':
          theme.crate(kit, mats, p.clone().setY(hz), true, r);
          break;
        case '|':
          kit.box(mats.thin, surf.thin, p.x, hz + 1.9, p.z, 0.25, 3.8, CELL);
          kit.decoBox(mats.trim, p.x, hz + 3.85, p.z, 0.32, 0.12, CELL);
          break;
        case '-':
          kit.box(mats.thin, surf.thin, p.x, hz + 1.9, p.z, CELL, 3.8, 0.25);
          kit.decoBox(mats.trim, p.x, hz + 3.85, p.z, CELL, 0.12, 0.32);
          break;
        case '=': {
          const alongX = grid[z][x - 1] === '=' || grid[z][x + 1] === '=';
          kit.box(mats.trim, 'metal', p.x, hz + 0.55, p.z, alongX ? CELL : 0.12, 1.1, alongX ? 0.12 : CELL);
          break;
        }
        case 'p': {
          const rh = roofAt(x, z);
          const top = rh !== null ? hz + rh : hz + wallH * 0.75;
          kit.cylinder(mats.pillar, surf.wall, p.x, hz + top / 2 - hz / 2 + 0, p.z, 0.6, top - hz, 18);
          kit.decoBox(mats.trim, p.x, hz + 0.2, p.z, 1.5, 0.4, 1.5);
          kit.decoBox(mats.trim, p.x, top - 0.2, p.z, 1.5, 0.4, 1.5);
          break;
        }
        default:
          break;
      }
    }

  // ----------------------------------------------------------------- roofs
  for (const [x0, z0, x1, z1, rh] of layout.roofs) {
    let maxH = 0;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (isFloor(x, z)) maxH = Math.max(maxH, heights[z][x]);
    const wx0 = ox + x0 * CELL, wx1 = ox + (x1 + 1) * CELL, wz0 = oz + z0 * CELL, wz1 = oz + (z1 + 1) * CELL;
    const y = maxH + rh;
    roofKit.aabb(mats.roof, surf.wall, wx0 - 0.3, y, wz0 - 0.3, wx1 + 0.3, y + 0.45, wz1 + 0.3);
    // ceiling light strips
    for (let z = z0; z <= z1; z++) roofKit.decoBox(mats.glow, (wx0 + wx1) / 2, y - 0.03, cz(z), (wx1 - wx0) * 0.7, 0.05, 0.12);
    // columns on open edges hold the roof
    for (const [xx, zz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      if (!isFloor(xx, zz)) continue;
      const fx = ox + xx * CELL + (xx === x0 ? 0.25 : CELL - 0.25), fz = oz + zz * CELL + (zz === z0 ? 0.25 : CELL - 0.25);
      kit.box(mats.trim, 'metal', fx, (heights[zz][xx] + y) / 2, fz, 0.35, y - heights[zz][xx], 0.35);
    }
  }

  // ----------------------------------------------------- sites, spawns, mechanics
  const sites: SiteInfo[] = [];
  const spawns: Record<Team, THREE.Vector3[]> = { atk: [], def: [] };
  for (const letter of ['A', 'B', 'C'] as const) {
    const cells: Array<[number, number]> = [];
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (grid[z][x] === letter) cells.push([x, z]);
    if (!cells.length) continue;
    const min = new THREE.Vector3(Infinity, 0, Infinity), max = new THREE.Vector3(-Infinity, 0, -Infinity);
    const center = new THREE.Vector3();
    for (const [x, z] of cells) {
      const p = cellCenter(x, z);
      center.add(p);
      min.x = Math.min(min.x, p.x - CELL / 2); min.z = Math.min(min.z, p.z - CELL / 2);
      max.x = Math.max(max.x, p.x + CELL / 2); max.z = Math.max(max.z, p.z + CELL / 2);
    }
    center.divideScalar(cells.length);
    // snap center to the nearest walkable site cell (for bots / plant default)
    let best = cells[0], bd = Infinity;
    for (const c of cells) {
      if ('kKp|-='.includes(grid[c[1]][c[0]])) continue;
      const d = cellCenter(c[0], c[1]).distanceTo(center);
      if (d < bd) { bd = d; best = c; }
    }
    const cc = cellCenter(best[0], best[1]);
    sites.push({ name: letter, cells, center: cc, min, max });
    // floor letter decal
    const tex = siteLetterTexture(letter, theme.siteColor);
    const dec = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -4 }));
    dec.rotation.x = -Math.PI / 2;
    dec.position.copy(cc).add(new THREE.Vector3(0, 0.03, 0));
    kit.extra.push(dec);
    // site border glow lines on edges of the site region
    for (const [x, z] of cells) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = grid[z + dz]?.[x + dx];
        if (n === letter || n === undefined || n === '#') continue;
        if ('kKp'.includes(n)) continue;
        const p = cellCenter(x, z);
        const ex = p.x + dx * CELL * 0.48, ez = p.z + dz * CELL * 0.48;
        kit.decoBox(mats.siteLine, ex, p.y + 0.02, ez, dx ? 0.08 : CELL, 0.02, dx ? CELL : 0.08);
      }
    }
  }
  for (let z = 0; z < H; z++)
    for (let x = 0; x < W; x++) {
      if (grid[z][x] === 'a') spawns.atk.push(cellCenter(x, z));
      if (grid[z][x] === 'd') spawns.def.push(cellCenter(x, z));
    }

  // groups of contiguous special cells
  const groups = (ch: string) => {
    const seen = new Set<string>();
    const out: Array<Array<[number, number]>> = [];
    for (let z = 0; z < H; z++)
      for (let x = 0; x < W; x++) {
        if (grid[z][x] !== ch || seen.has(`${x},${z}`)) continue;
        const g: Array<[number, number]> = [];
        const q: Array<[number, number]> = [[x, z]];
        seen.add(`${x},${z}`);
        while (q.length) {
          const [qx, qz] = q.pop()!;
          g.push([qx, qz]);
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = qx + dx, nz = qz + dz;
            if (grid[nz]?.[nx] === ch && !seen.has(`${nx},${nz}`)) {
              seen.add(`${nx},${nz}`);
              q.push([nx, nz]);
            }
          }
        }
        out.push(g);
      }
    return out;
  };
  const boxOf = (g: Array<[number, number]>, height: number) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, hy = 0;
    for (const [x, z] of g) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      hy = Math.max(hy, base[z][x]);
    }
    const center = new THREE.Vector3((ox + x0 * CELL + ox + (x1 + 1) * CELL) / 2, hy + height / 2, (oz + z0 * CELL + oz + (z1 + 1) * CELL) / 2);
    const half = new THREE.Vector3(((x1 - x0 + 1) * CELL) / 2, height / 2, ((z1 - z0 + 1) * CELL) / 2);
    return { center, half, x0, x1, z0, z1 };
  };
  const barriers: BarrierInfo[] = [];
  for (const [ch, team] of [['b', 'atk'], ['e', 'def']] as const) {
    for (const g of groups(ch)) {
      const b = boxOf(g, 6);
      // thin along the exit direction: the barrier is a slab across the opening
      if (b.x1 - b.x0 >= b.z1 - b.z0) b.half.z = 0.3;
      else b.half.x = 0.3;
      barriers.push({ team, center: b.center, half: b.half });
    }
  }
  const doors: DoorInfo[] = groups('D').map((g) => {
    const b = boxOf(g, 4.2);
    if (b.x1 - b.x0 >= b.z1 - b.z0) b.half.z = 0.25;
    else b.half.x = 0.25;
    return { cells: g, center: b.center, half: b.half };
  });
  const oneDir = { n: new THREE.Vector3(0, 0, -1), s: new THREE.Vector3(0, 0, 1), e: new THREE.Vector3(1, 0, 0), w: new THREE.Vector3(-1, 0, 0) }[(layout.oneWayDir ?? 'e') as 'n'];
  const oneWays: OneWayInfo[] = groups('O').map((g) => {
    const b = boxOf(g, 4);
    if (Math.abs(oneDir.x) > 0) b.half.x = 0.15;
    else b.half.z = 0.15;
    // bazaar has two passages: the right one flows west→east, the left one too
    return { center: b.center, half: b.half, dir: oneDir.clone(), cells: g };
  });
  const teleporters: TeleInfo[] = [];
  for (const [A, B] of [['T', 't'], ['U', 'u']]) {
    let a: [number, number] | null = null, b: [number, number] | null = null;
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
      if (grid[z][x] === A) a = [x, z];
      if (grid[z][x] === B) b = [x, z];
    }
    if (a && b) teleporters.push({ a: cellCenter(a[0], a[1]), b: cellCenter(b[0], b[1]), cellA: a, cellB: b });
  }

  // ------------------------------------------------------------ theme decor
  const animators: Array<(dt: number, t: number) => void> = [];
  const pools = new LightPools(260);
  const ctx: DecorCtx = {
    kit, roofKit, mats, layout, grid, heights, base, wallFaces, rng: rng(layout.id.length * 31 + 7), cell: CELL, cellCenter, isFloor, roofAt,
    animators, pool: (p, color, radius) => pools.add(p, color, radius), wallH,
    bounds: { minX: ox, maxX: -ox, minZ: oz, maxZ: -oz },
  };
  theme.decorate(ctx);
  theme.backdrop(ctx);
  // teleporter pad visuals & one-way membranes & doors are built by Mechanics at runtime

  const built = kit.build();
  const roofBuilt = roofKit.build();
  const roofs = roofBuilt.visual;
  roofs.userData.roof = true;
  roofs.traverse((o) => (o.userData.roof = true));
  const visual = built.visual;
  visual.add(roofs);
  visual.add(pools.mesh);
  // merge collision: level + roofs
  const colA = built.collision;
  const colB = roofBuilt.collision;
  const merged = new THREE.BufferGeometry();
  const pa = colA.getAttribute('position').array as Float32Array, pb = colB.getAttribute('position').array as Float32Array;
  const sa = colA.getAttribute('surface').array as Uint8Array, sb = colB.getAttribute('surface').array as Uint8Array;
  const pos = new Float32Array(pa.length + pb.length);
  pos.set(pa);
  pos.set(pb, pa.length);
  const sur = new Uint8Array(sa.length + sb.length);
  sur.set(sa);
  sur.set(sb, sa.length);
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('surface', new THREE.BufferAttribute(sur, 1));
  const idx = new Uint32Array(pos.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  merged.setIndex(new THREE.BufferAttribute(idx, 1));

  const gm: GameMap = {
    id: layout.id, name: layout.name, desc: layout.desc, layout, theme, visual, roofs, collision: merged, lighting: theme.lighting,
    w: W, h: H, grid, heights, ramps, spawns, sites, barriers, doors, teleporters, oneWays, animators,
    cellCenter,
    worldToCell: (p) => [Math.floor((p.x - ox) / CELL), Math.floor((p.z - oz) / CELL)],
    isWalkable: (x, z) => isFloor(x, z) && !'kKp|-='.includes(grid[z][x]),
    siteAt: (p) => {
      const [x, z] = gm.worldToCell(p);
      const ch = grid[z]?.[x];
      return sites.find((s) => s.name === ch) ?? null;
    },
  };
  // keep only the current map in memory
  for (const old of builtCache.values()) {
    old.visual.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
  }
  builtCache.clear();
  builtCache.set(id, gm);
  return gm;
}

/** Fake light pools: additive gradient discs on surfaces (no real light cost). */
export class LightPools {
  mesh: THREE.InstancedMesh;
  private n = 0;
  private m = new THREE.Matrix4();
  constructor(max: number) {
    const mat = new THREE.MeshBasicMaterial({ map: softSprite(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  }
  add(p: THREE.Vector3, color: THREE.ColorRepresentation, radius: number, normal?: THREE.Vector3) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    const q = new THREE.Quaternion();
    if (normal) q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
    this.m.compose(p.clone().add(new THREE.Vector3(0, 0.02, 0)), q, new THREE.Vector3(radius * 2, 1, radius * 2));
    this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.setColorAt(this.n, new THREE.Color(color));
    this.n++;
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

export { rampGeometry, stairsGeometry };
