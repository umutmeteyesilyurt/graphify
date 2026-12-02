import * as THREE from 'three';
import type { MapKit } from './MapKit';
import type { MapLayout } from './layouts';
import type { LightingConfig } from '../render/Renderer';
import { stdMat, glowMat, plainMat, registerMaterial } from '../render/Materials';
import { canvasTexture } from '../render/Textures';
import type { SurfaceType } from '../core/types';
import type { AbilitySoundKind } from '../audio/SoundBank';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type WeatherKind = 'snow' | 'drizzle' | 'sand' | 'rain' | 'dust' | 'motes' | 'none';

export interface ThemeMats {
  floorOut: THREE.Material; floorIn: THREE.Material; site: THREE.Material; ramp: THREE.Material;
  wall: THREE.Material; wallAlt: THREE.Material; wallTop: THREE.Material; trim: THREE.Material;
  thin: THREE.Material; roof: THREE.Material; pillar: THREE.Material; crate: THREE.Material; crateBig: THREE.Material;
  glow: THREE.Material; siteLine: THREE.Material;
  x: Record<string, THREE.Material>;
}

export interface WallFace {
  x: number; z: number; dx: number; dz: number; h: number; pos: THREE.Vector3; roof: number | null; top: number;
}

export interface DecorCtx {
  kit: MapKit;
  roofKit: MapKit;
  mats: ThemeMats;
  layout: MapLayout;
  grid: string[][];
  heights: number[][];
  base: number[][];
  wallFaces: WallFace[];
  rng: () => number;
  cell: number;
  cellCenter(x: number, z: number): THREE.Vector3;
  isFloor(x: number, z: number): boolean;
  roofAt(x: number, z: number): number | null;
  animators: Array<(dt: number, t: number) => void>;
  pool(p: THREE.Vector3, color: THREE.ColorRepresentation, radius: number): void;
  wallH: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface Theme {
  id: string;
  lighting: LightingConfig;
  mats(): ThemeMats;
  surfaces: { floorOut: SurfaceType; floorIn: SurfaceType; wall: SurfaceType; thin: SurfaceType };
  wallHeight: number;
  stairs: boolean;
  siteColor: string;
  weather: WeatherKind;
  room: [number, number, number];
  ambient: { kind: AbilitySoundKind; pitch: number; vol: number };
  crate(kit: MapKit, mats: ThemeMats, p: THREE.Vector3, big: boolean, r: () => number): void;
  decorate(ctx: DecorCtx): void;
  backdrop(ctx: DecorCtx): void;
}

// ------------------------------------------------------------------ helpers
/** Point on a wall face at height `y` above the floor, pushed `off` metres into the room. */
function onWall(f: WallFace, y: number, off = 0.05, along = 0): THREE.Vector3 {
  const tx = f.dz !== 0 ? 1 : 0, tz = f.dx !== 0 ? 1 : 0;
  return new THREE.Vector3(f.pos.x - f.dx * off + tx * along, f.h + y, f.pos.z - f.dz * off + tz * along);
}
function faceYaw(f: WallFace): number {
  return Math.atan2(-f.dx, -f.dz);
}
function plane(w: number, h: number, mat: THREE.Material, p: THREE.Vector3, yaw: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.copy(p);
  m.rotation.y = yaw;
  return m;
}
/** Merge many static pieces per material into one shadow-casting mesh each (fewer draw calls). */
function pushMerged(ctx: DecorCtx, items: Array<{ mat: THREE.Material; geo: THREE.BufferGeometry }>, castShadow = true) {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const it of items) {
    const g = it.geo.index ? it.geo.toNonIndexed() : it.geo;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!byMat.has(it.mat)) byMat.set(it.mat, []);
    byMat.get(it.mat)!.push(g);
  }
  for (const [mat, geos] of byMat) {
    const m = new THREE.Mesh(mergeGeometries(geos, false)!, mat);
    geos.forEach((g) => g.dispose());
    m.castShadow = castShadow;
    m.receiveShadow = true;
    ctx.kit.extra.push(m);
  }
}

/**
 * Many identical swinging props (lanterns...) as instanced meshes: one draw call per part,
 * animated by rewriting the instance matrices.
 */
function swingingInstances(ctx: DecorCtx, parts: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material }>, spots: THREE.Vector3[], speed = 1.4, amp = 0.08) {
  if (!spots.length) return;
  const meshes = parts.map((p) => {
    const im = new THREE.InstancedMesh(p.geo, p.mat, spots.length);
    im.frustumCulled = false;
    ctx.kit.extra.push(im);
    return im;
  });
  const phase = spots.map(() => ctx.rng() * 6);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  const write = (t: number) => {
    for (let i = 0; i < spots.length; i++) {
      q.setFromEuler(e.set(0, 0, Math.sin(t * speed + phase[i]) * amp));
      m4.compose(spots[i], q, one);
      for (const im of meshes) im.setMatrixAt(i, m4);
    }
    for (const im of meshes) im.instanceMatrix.needsUpdate = true;
  };
  write(0);
  ctx.animators.push((_dt, t) => write(t));
}

/** Generic animated instanced prop: `pose(i, t, out)` writes instance i's matrix. */
function animatedInstances(ctx: DecorCtx, geo: THREE.BufferGeometry, mat: THREE.Material, n: number, pose: (i: number, t: number, out: THREE.Matrix4) => void, castShadow = false) {
  if (!n) return;
  const im = new THREE.InstancedMesh(geo, mat, n);
  im.frustumCulled = false;
  im.castShadow = castShadow;
  im.receiveShadow = true;
  ctx.kit.extra.push(im);
  const m4 = new THREE.Matrix4();
  const write = (t: number) => {
    for (let i = 0; i < n; i++) {
      pose(i, t, m4);
      im.setMatrixAt(i, m4);
    }
    im.instanceMatrix.needsUpdate = true;
  };
  write(0);
  ctx.animators.push((_dt, t) => write(t));
}

function textTexture(text: string, color: string, bg = 'rgba(0,0,0,0)', w = 512, h = 128, font = '900 78px Segoe UI, sans-serif', glow = true) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (glow) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 22;
    }
    ctx.fillStyle = color;
    ctx.fillText(text, w / 2, h / 2 + 4);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, w - 20, h - 20);
  });
}
/** Every n-th wall face (deterministic) that is not under a roof (unless allowed). */
function pickFaces(ctx: DecorCtx, chance: number, indoor: boolean | 'any' = 'any'): WallFace[] {
  const out: WallFace[] = [];
  for (const f of ctx.wallFaces) {
    if (indoor !== 'any' && (f.roof !== null) !== indoor) continue;
    if (ctx.rng() < chance) out.push(f);
  }
  return out;
}
function floorCells(ctx: DecorCtx, pred: (c: string) => boolean = (c) => c === '.') {
  const out: Array<[number, number]> = [];
  for (let z = 0; z < ctx.layout.h; z++) for (let x = 0; x < ctx.layout.w; x++) if (pred(ctx.grid[z][x])) out.push([x, z]);
  return out;
}
/** Is the cell next to a wall (good for props that should hug walls)? */
function wallNeighbour(ctx: DecorCtx, x: number, z: number): [number, number] | null {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (ctx.grid[z + dz]?.[x + dx] === '#') return [dx, dz];
  return null;
}
function addAnimatedMesh(ctx: DecorCtx, m: THREE.Object3D, fn?: (dt: number, t: number) => void) {
  ctx.kit.extra.push(m);
  if (fn) ctx.animators.push(fn);
}
function vertexColored(geos: Array<{ g: THREE.BufferGeometry; c: THREE.Color }>): THREE.BufferGeometry {
  const list = geos.map(({ g, c }) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k);
    const n = ng.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return ng;
  });
  return mergeGeometries(list, false)!;
}
function backdropMesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}
const ringPoints = (ctx: DecorCtx, n: number, rMin: number, rMax: number) => {
  const cx = (ctx.bounds.minX + ctx.bounds.maxX) / 2, cz = (ctx.bounds.minZ + ctx.bounds.maxZ) / 2;
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + ctx.rng() * 0.3;
    const r = rMin + ctx.rng() * (rMax - rMin);
    out.push(new THREE.Vector3(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r));
  }
  return out;
};

function baseCrate(kit: MapKit, mats: ThemeMats, p: THREE.Vector3, big: boolean, r: () => number) {
  if (big) {
    kit.box(mats.crateBig, 'wood', p.x, p.y + 0.6, p.z, 1.8, 1.2, 1.8, { ry: (r() - 0.5) * 0.3 });
    kit.box(mats.crate, 'wood', p.x + (r() - 0.5) * 0.3, p.y + 1.75, p.z + (r() - 0.5) * 0.3, 1.3, 1.1, 1.3, { ry: (r() - 0.5) * 0.6 });
  } else {
    kit.box(mats.crate, 'wood', p.x, p.y + 0.5, p.z, 1.5, 1.0, 1.5, { ry: (r() - 0.5) * 0.4 });
  }
}

// ======================================================================== THEMES
const SNOW: Theme = {
  id: 'snow',
  lighting: {
    sky: { top: 0x6f8fb3, horizon: 0xe3ebf2, bottom: 0xcfd8e0, sunDir: new THREE.Vector3(-0.45, 0.32, -0.55), sunColor: 0xfff0dc, sunSize: 0.8, stars: 0, clouds: 0.85, cloudColor: 0xf2f6fa },
    sunIntensity: 2.4, hemiSky: 0xcfe0f5, hemiGround: 0x8a96a8, hemiIntensity: 0.75, envIntensity: 0.8, fogColor: 0xdbe4ec, fogDensity: 0.0085, exposure: 0.95,
    grade: { contrast: 1.04, saturation: 0.92, tint: { x: 0.96, y: 1.0, z: 1.06 }, bloom: 0.4, bloomThreshold: 0.88, vignette: 0.25 },
  },
  mats: () => ({
    floorOut: stdMat({ tex: 'snow', repeat: 5, color: 0xf4f7fb }),
    floorIn: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x7d8794, metalness: 0.7 }),
    site: stdMat({ tex: 'concrete', repeat: 4, color: 0xb7c2cf }),
    ramp: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x6f7987, metalness: 0.7 }),
    wall: stdMat({ tex: 'concrete', repeat: 4, color: 0xa7b0bb }),
    wallAlt: stdMat({ tex: 'corrugated', repeat: 3, color: 0x7c93a8, metalness: 0.5 }),
    wallTop: stdMat({ tex: 'snow', repeat: 4, color: 0xffffff }),
    trim: stdMat({ tex: 'metalPanel', repeat: 1, color: 0xd9a020, metalness: 0.6 }),
    thin: stdMat({ tex: 'wood', repeat: 1.5, color: 0xb59c80 }),
    roof: stdMat({ tex: 'corrugated', repeat: 3, color: 0x6d7a88, metalness: 0.6 }),
    pillar: stdMat({ tex: 'concrete', repeat: 2, color: 0x9aa4b0 }),
    crate: stdMat({ tex: 'wood', repeat: 1.2, color: 0xa88a66 }),
    crateBig: stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x3d6f9a, metalness: 0.6 }),
    glow: glowMat(0xdff3ff, 3),
    siteLine: glowMat(0xffb347, 3),
    x: { snowPile: stdMat({ tex: 'snow', repeat: 3, color: 0xffffff }), pipe: plainMat(0x8a5a2a, 0.5, 0.7), lamp: glowMat(0xfff2d0, 4), rock: stdMat({ tex: 'rock', repeat: 8, color: 0x7d8590 }) },
  }),
  surfaces: { floorOut: 'snow', floorIn: 'metal', wall: 'concrete', thin: 'wood' },
  wallHeight: 7,
  stairs: false,
  siteColor: '#ffb347',
  weather: 'snow',
  room: [2.2, 3, 0.35],
  ambient: { kind: 'wind', pitch: 0.6, vol: 0.18 },
  crate(kit, mats, p, big, r) {
    baseCrate(kit, mats, p, big, r);
    // snow caps on crates
    kit.decoBox(mats.x.snowPile, p.x, p.y + (big ? 2.32 : 1.04), p.z, big ? 1.2 : 1.4, 0.1, big ? 1.2 : 1.4);
  },
  decorate(ctx) {
    const { kit, mats } = ctx;
    // snow drifts at wall bases outdoors
    for (const f of pickFaces(ctx, 0.45, false)) {
      const p = onWall(f, 0.15, 0.35, (ctx.rng() - 0.5) * 1.5);
      kit.decoBox(mats.x.snowPile, p.x, p.y, p.z, 1.6 + ctx.rng(), 0.45, 0.9, { ry: faceYaw(f) + (ctx.rng() - 0.5) * 0.3 });
    }
    // horizontal pipes + wall lamps
    for (const f of pickFaces(ctx, 0.22)) {
      const p = onWall(f, 3.4, 0.3);
      kit.decor.cylinder(mats.x.pipe, p.x, p.y, p.z, 0.14, 0.14, ctx.cell, 10, { rx: Math.PI / 2, ry: faceYaw(f) + Math.PI / 2 });
    }
    for (const f of pickFaces(ctx, 0.12)) {
      const p = onWall(f, 2.9, 0.12);
      kit.decoBox(mats.x.lamp, p.x, p.y, p.z, f.dx ? 0.1 : 0.6, 0.18, f.dx ? 0.6 : 0.1);
      ctx.pool(new THREE.Vector3(p.x, f.h, p.z).add(new THREE.Vector3(-f.dx, 0, -f.dz).multiplyScalar(1.2)), 0xffe8c0, 2.4);
    }
    // warning stripes on spawn exits (site lines already)
  },
  backdrop(ctx) {
    const parts: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
    for (const p of ringPoints(ctx, 22, 130, 230)) {
      const h = 50 + ctx.rng() * 90, r = 40 + ctx.rng() * 50;
      const g = new THREE.ConeGeometry(r, h, 7, 1);
      g.translate(p.x, h / 2 - 8, p.z);
      parts.push({ g, c: new THREE.Color(0x6f7782) });
      const cap = new THREE.ConeGeometry(r * 0.42, h * 0.42, 7, 1);
      cap.translate(p.x, h - 8 - h * 0.21 + 0.5, p.z);
      parts.push({ g: cap, c: new THREE.Color(0xf6f9fc) });
    }
    const geo = vertexColored(parts);
    const m = backdropMesh(geo, registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true })));
    ctx.kit.extra.push(m);
    // radio mast with blinking light
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.5, 30, 6), plainMat(0x9aa3ad, 0.5, 0.6));
    mast.position.set(ctx.bounds.maxX + 12, 15, ctx.bounds.minZ + 20);
    const blink = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3030 }));
    blink.position.set(0, 15.5, 0);
    mast.add(blink);
    addAnimatedMesh(ctx, mast, (_dt, t) => ((blink.material as THREE.MeshBasicMaterial).color.setScalar(0).setRGB(Math.sin(t * 3) > 0 ? 4 : 0.2, 0, 0)));
  },
};

const NEON_TEXTS = ['NOVA RAMEN', 'GECE 24', 'HOLO KLİNİK', 'SİBER ÇAY', 'KUANTUM BAR', 'ROBOT TAMİR', 'YILDIZ OTEL', 'NEO SİNEMA', 'DÖNER 2099', 'VİRAL OYUN'];
const NEON_COLORS = ['#ff3d8b', '#22e6ff', '#b14dff', '#ffd23d', '#3dff8c', '#ff7a2a'];

const NEON: Theme = {
  id: 'neon',
  lighting: {
    sky: { top: 0x04020c, horizon: 0x2b1146, bottom: 0x090512, sunDir: new THREE.Vector3(-0.3, 0.65, 0.35), sunColor: 0x8fa2ff, sunSize: 0.4, stars: 0.5, clouds: 0.35, cloudColor: 0x2a1840 },
    sunIntensity: 0.9, hemiSky: 0x7a68c0, hemiGround: 0x2a2038, hemiIntensity: 1.35, envIntensity: 1.2, fogColor: 0x24163a, fogDensity: 0.014, exposure: 1.45,
    grade: { contrast: 1.08, saturation: 1.18, lift: { x: 0.03, y: 0.015, z: 0.05 }, bloom: 0.8, bloomThreshold: 0.65, bloomRadius: 0.5, vignette: 0.35 },
  },
  mats: () => ({
    floorOut: stdMat({ tex: 'asphalt', repeat: 5, color: 0x5a5868, roughness: 0.45, metalness: 0.15, envMapIntensity: 1.6 }),
    floorIn: stdMat({ tex: 'tiles', repeat: 2.5, color: 0x3d3a4d, roughness: 0.5 }),
    site: stdMat({ tex: 'gridFloor', repeat: 3, color: 0x4a4560, roughness: 0.4, metalness: 0.3 }),
    ramp: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x4a4658, metalness: 0.7 }),
    wall: stdMat({ tex: 'brick', repeat: 3, color: 0x6a5f78 }),
    wallAlt: stdMat({ tex: 'concrete', repeat: 4, color: 0x4b4a5a }),
    wallTop: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x2a2836, metalness: 0.6 }),
    trim: stdMat({ tex: 'metalPanel', repeat: 1, color: 0x2a2836, metalness: 0.8 }),
    thin: stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x5a5470, metalness: 0.5 }),
    roof: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x2a2836, metalness: 0.6 }),
    pillar: stdMat({ tex: 'concrete', repeat: 2, color: 0x5a5868 }),
    crate: stdMat({ tex: 'corrugated', repeat: 1.5, color: 0x3d8aa8, metalness: 0.5 }),
    crateBig: stdMat({ tex: 'scifi', repeat: 2, color: 0x3a3650, metalness: 0.6, emissive: 0xff3d8b, emissiveIntensity: 1.6, useEmissiveMap: true }),
    glow: glowMat(0xff3d8b, 3),
    siteLine: glowMat(0x22e6ff, 4),
    x: { vend: stdMat({ tex: 'metalPanel', repeat: 1, color: 0x2a2a38, metalness: 0.7 }), puddle: registerMaterial(new THREE.MeshStandardMaterial({ color: 0x08060f, roughness: 0.02, metalness: 0.9, envMapIntensity: 2 })) },
  }),
  surfaces: { floorOut: 'concrete', floorIn: 'tile', wall: 'concrete', thin: 'metal' },
  wallHeight: 8,
  stairs: true,
  siteColor: '#22e6ff',
  weather: 'drizzle',
  room: [2.5, 2.5, 0.5],
  ambient: { kind: 'drone', pitch: 0.5, vol: 0.12 },
  crate: baseCrate,
  decorate(ctx) {
    const { kit, mats } = ctx;
    // neon signs
    let i = 0;
    for (const f of pickFaces(ctx, 0.14)) {
      const text = NEON_TEXTS[i % NEON_TEXTS.length];
      const color = NEON_COLORS[i % NEON_COLORS.length];
      i++;
      const mat = new THREE.MeshBasicMaterial({ map: textTexture(text, color), transparent: true, color: new THREE.Color(2.2, 2.2, 2.2), depthWrite: false });
      const p = onWall(f, 3.6 + ctx.rng() * 1.5, 0.08);
      const sign = plane(3.2, 0.8, mat, p, faceYaw(f));
      const flickerSeed = ctx.rng() * 10;
      const fl = ctx.rng() < 0.3;
      addAnimatedMesh(ctx, sign, fl ? (_dt, t) => mat.color.setScalar(Math.sin(t * 13 + flickerSeed) > -0.7 || Math.sin(t * 2.1 + flickerSeed) > 0 ? 2.2 : 0.3) : undefined);
      ctx.pool(new THREE.Vector3(p.x - f.dx * 1.5, f.h, p.z - f.dz * 1.5), color, 3.2);
    }
    // vending machines against walls
    for (const f of pickFaces(ctx, 0.06)) {
      const p = onWall(f, 1.0, 0.55);
      kit.box(mats.x.vend, 'metal', p.x, p.y, p.z, f.dx ? 0.9 : 1.2, 2.0, f.dx ? 1.2 : 0.9);
      const col = NEON_COLORS[Math.floor(ctx.rng() * NEON_COLORS.length)];
      const front = onWall(f, 1.15, 1.02);
      kit.decoBox(glowMat(col, 2.2), front.x, front.y, front.z, f.dx ? 0.02 : 1.0, 1.4, f.dx ? 1.0 : 0.02);
      ctx.pool(new THREE.Vector3(front.x, f.h, front.z).add(new THREE.Vector3(-f.dx, 0, -f.dz)), col, 2);
    }
    // overhead cables between walls
    for (const f of pickFaces(ctx, 0.08)) {
      const p = onWall(f, 6, 0.05);
      const g = new THREE.CylinderGeometry(0.03, 0.03, 9, 4);
      kit.decor.add(mats.trim, g, new THREE.Matrix4().compose(p.clone().add(new THREE.Vector3(-f.dx * 4.5, -0.6, -f.dz * 4.5)), new THREE.Quaternion().setFromEuler(new THREE.Euler(f.dz ? Math.PI / 2 : 0.1, 0, f.dx ? Math.PI / 2 : 0)), new THREE.Vector3(1, 1, 1)));
    }
    // puddles
    for (const [x, z] of floorCells(ctx).filter(() => ctx.rng() < 0.08)) {
      if (ctx.roofAt(x, z) !== null) continue;
      const c = ctx.cellCenter(x, z);
      const pud = new THREE.Mesh(new THREE.CircleGeometry(0.8 + ctx.rng() * 0.9, 20), mats.x.puddle);
      pud.rotation.x = -Math.PI / 2;
      pud.scale.y = 0.6 + ctx.rng() * 0.6;
      pud.position.set(c.x + (ctx.rng() - 0.5), c.y + 0.015, c.z + (ctx.rng() - 0.5));
      pud.receiveShadow = true;
      kit.extra.push(pud);
    }
  },
  backdrop(ctx) {
    const win = canvasTexture(256, 512, (c, w, h) => {
      c.fillStyle = '#0b0a14';
      c.fillRect(0, 0, w, h);
      for (let y = 8; y < h; y += 16)
        for (let x = 8; x < w; x += 14) {
          const r = Math.random();
          if (r < 0.35) {
            c.fillStyle = r < 0.05 ? '#ff6ab0' : r < 0.1 ? '#6ae8ff' : `rgba(255,${200 + Math.floor(Math.random() * 50)},150,${0.5 + Math.random() * 0.5})`;
            c.fillRect(x, y, 8, 9);
          }
        }
    });
    win.wrapS = win.wrapT = THREE.RepeatWrapping;
    const mat = registerMaterial(new THREE.MeshStandardMaterial({ color: 0x15131f, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 1.4, map: win, roughness: 0.6 }));
    const geos: THREE.BufferGeometry[] = [];
    for (const p of ringPoints(ctx, 70, 85, 190)) {
      const h = 35 + ctx.rng() * 110, w = 14 + ctx.rng() * 18, d = 14 + ctx.rng() * 18;
      const g = new THREE.BoxGeometry(w, h, d);
      const uv = g.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * (w / 20), uv.getY(k) * (h / 40));
      g.translate(p.x, h / 2 - 5, p.z);
      geos.push(g);
    }
    ctx.kit.extra.push(backdropMesh(mergeGeometries(geos, false)!, mat));
    // giant holo billboard
    const holo = new THREE.MeshBasicMaterial({ map: textTexture('NOVA', '#22e6ff', 'rgba(10,0,30,0.4)', 512, 256, '900 170px Segoe UI'), transparent: true, color: new THREE.Color(2, 2, 2), side: THREE.DoubleSide, depthWrite: false });
    const bb = plane(60, 30, holo, new THREE.Vector3(0, 55, ctx.bounds.minZ - 70), 0);
    addAnimatedMesh(ctx, bb, (_dt, t) => {
      holo.opacity = 0.75 + Math.sin(t * 1.3) * 0.2;
      bb.position.y = 55 + Math.sin(t * 0.5) * 1.5;
    });
  },
};

const DESERT: Theme = {
  id: 'desert',
  lighting: {
    sky: { top: 0x2f73c9, horizon: 0xf3d6a6, bottom: 0xc9a77a, sunDir: new THREE.Vector3(0.55, 0.42, 0.28), sunColor: 0xffd59a, sunSize: 1.3, stars: 0, clouds: 0.15, cloudColor: 0xfff0dc },
    sunIntensity: 3.7, hemiSky: 0xbcd0f0, hemiGround: 0xa8865c, hemiIntensity: 0.6, envIntensity: 0.6, fogColor: 0xe8cfa3, fogDensity: 0.008, exposure: 0.92,
    grade: { contrast: 1.1, saturation: 1.12, tint: { x: 1.06, y: 1.0, z: 0.9 }, bloom: 0.45, bloomThreshold: 0.85, vignette: 0.3 },
  },
  mats: () => ({
    floorOut: stdMat({ tex: 'ground', repeat: 5, color: 0xe2c79a }),
    floorIn: stdMat({ tex: 'sandstone', repeat: 3, color: 0xc9a77c }),
    site: stdMat({ tex: 'marble', repeat: 3, color: 0xe8dcc8 }),
    ramp: stdMat({ tex: 'sandstone', repeat: 2, color: 0xd8b98c }),
    wall: stdMat({ tex: 'sandstone', repeat: 3, color: 0xe6c89a }),
    wallAlt: stdMat({ tex: 'sandstone', repeat: 2, color: 0xc89f6c }),
    wallTop: stdMat({ tex: 'sandstone', repeat: 2, color: 0xd9b98c }),
    trim: stdMat({ tex: 'sandstone', repeat: 1, color: 0x9a7448 }),
    thin: stdMat({ tex: 'wood', repeat: 1.5, color: 0x8a6a48 }),
    roof: stdMat({ tex: 'sandstone', repeat: 3, color: 0xb8956a }),
    pillar: stdMat({ tex: 'marble', repeat: 2, color: 0xe2d2b8 }),
    crate: stdMat({ tex: 'wood', repeat: 1.2, color: 0x9a7a52 }),
    crateBig: stdMat({ tex: 'sandstone', repeat: 1.5, color: 0xbf9a6a }),
    glow: glowMat(0xffb04a, 3),
    siteLine: glowMat(0x3dffd0, 3),
    x: { cloth: stdMat({ tex: 'fabric', repeat: 1, color: 0xb8352a, side: THREE.DoubleSide, emissive: 0xb8352a, emissiveIntensity: 0.25 }), cloth2: stdMat({ tex: 'fabric', repeat: 1, color: 0x2a5bb8, side: THREE.DoubleSide, emissive: 0x2a5bb8, emissiveIntensity: 0.25 }), sand: stdMat({ tex: 'ground', repeat: 4, color: 0xe8cf9f }), carve: glowMat(0x3dffd0, 1.6), bronze: plainMat(0x8a5a2a, 0.35, 0.9) },
  }),
  surfaces: { floorOut: 'sand', floorIn: 'concrete', wall: 'concrete', thin: 'wood' },
  wallHeight: 7.5,
  stairs: true,
  siteColor: '#3dffd0',
  weather: 'sand',
  room: [2.8, 2.2, 0.4],
  ambient: { kind: 'wind', pitch: 0.9, vol: 0.14 },
  crate(kit, mats, p, big, r) {
    if (big) {
      // broken statue block
      kit.box(mats.crateBig, 'concrete', p.x, p.y + 1.1, p.z, 1.7, 2.2, 1.7, { ry: (r() - 0.5) * 0.2 });
      kit.decoBox(mats.trim, p.x, p.y + 2.3, p.z, 1.9, 0.2, 1.9);
    } else baseCrate(kit, mats, p, false, r);
  },
  decorate(ctx) {
    const { kit, mats } = ctx;
    // sand drifts
    for (const f of pickFaces(ctx, 0.4, false)) {
      const p = onWall(f, 0.1, 0.4, (ctx.rng() - 0.5));
      kit.decoBox(mats.x.sand, p.x, p.y, p.z, 1.8 + ctx.rng(), 0.4, 1.1, { ry: faceYaw(f), rx: 0.15 });
    }
    // carved glowing glyph panels (original geometric motifs)
    const glyph = canvasTexture(256, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 6;
      c.beginPath();
      c.arc(w / 2, h / 2, 90, 0, Math.PI * 2);
      c.moveTo(w / 2, 20); c.lineTo(w / 2, h - 20);
      c.moveTo(20, h / 2); c.lineTo(w - 20, h / 2);
      c.rect(w / 2 - 40, h / 2 - 40, 80, 80);
      c.stroke();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        c.beginPath();
        c.arc(w / 2 + Math.cos(a) * 110, h / 2 + Math.sin(a) * 110, 8, 0, Math.PI * 2);
        c.fill();
      }
    });
    const gm = new THREE.MeshBasicMaterial({ map: glyph, transparent: true, color: new THREE.Color(0.6, 2.2, 1.9), depthWrite: false });
    // glowing glyphs: one merged mesh, one shared pulsing material
    const glyphs: Array<{ mat: THREE.Material; geo: THREE.BufferGeometry }> = [];
    for (const f of pickFaces(ctx, 0.1)) {
      const p = onWall(f, 3.2, 0.04);
      glyphs.push({ mat: gm, geo: new THREE.PlaneGeometry(2.2, 2.2).applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, faceYaw(f), 0)), new THREE.Vector3(1, 1, 1))) });
    }
    pushMerged(ctx, glyphs, false);
    ctx.animators.push((_dt, t) => gm.color.setRGB(0.6, 1.6 + Math.sin(t * 1.5) * 0.6, 1.5));
    // hanging cloth banners (instanced per colour, gently swaying)
    const banners: Array<Array<{ p: THREE.Vector3; yaw: number; ph: number }>> = [[], []];
    for (const f of pickFaces(ctx, 0.1, false)) banners[ctx.rng() < 0.5 ? 0 : 1].push({ p: onWall(f, 4.2, 0.12), yaw: faceYaw(f), ph: ctx.rng() * 6 });
    const bannerGeo = new THREE.PlaneGeometry(1.2, 3.2);
    const bq = new THREE.Quaternion(), be = new THREE.Euler(), bs = new THREE.Vector3(1, 1, 1);
    banners.forEach((list, k) =>
      animatedInstances(ctx, bannerGeo, k ? mats.x.cloth2 : mats.x.cloth, list.length, (i, t, out) => {
        const b = list[i];
        out.compose(b.p, bq.setFromEuler(be.set(Math.sin(t * 1.7 + b.ph) * 0.06, b.yaw, 0)), bs);
      }, true),
    );
    // braziers with fire (flames instanced, flickering)
    const fires: Array<{ p: THREE.Vector3; ph: number }> = [];
    for (const [x, z] of floorCells(ctx, (c) => c === '.' || c === 'A' || c === 'B').filter(() => ctx.rng() < 0.025)) {
      if (!wallNeighbour(ctx, x, z)) continue;
      const c = ctx.cellCenter(x, z);
      kit.cylinder(mats.x.bronze, 'metal', c.x, c.y + 0.5, c.z, 0.35, 1.0, 10);
      kit.decor.cylinder(mats.x.bronze, c.x, c.y + 1.05, c.z, 0.55, 0.35, 0.2, 12);
      fires.push({ p: new THREE.Vector3(c.x, c.y + 1.55, c.z), ph: ctx.rng() * 6 });
      ctx.pool(c, 0xff9a3a, 3.5);
    }
    const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.8, 0.4), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const fq = new THREE.Quaternion(), fs = new THREE.Vector3();
    animatedInstances(ctx, new THREE.ConeGeometry(0.35, 0.9, 8), flameMat, fires.length, (i, t, out) => {
      const f = fires[i];
      out.compose(f.p, fq, fs.set(1 + Math.sin(t * 9 + f.ph) * 0.12, 1 + Math.sin(t * 13 + f.ph) * 0.2, 1 + Math.cos(t * 8 + f.ph) * 0.12));
    });
  },
  backdrop(ctx) {
    // dunes ring
    const g = new THREE.RingGeometry(70, 420, 64, 12);
    g.rotateX(-Math.PI / 2);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const r = Math.hypot(x, z);
      const h = Math.max(0, (Math.sin(x * 0.03) * Math.cos(z * 0.025) * 0.5 + 0.5) * 16 + Math.sin(x * 0.011 + z * 0.017) * 9) * Math.min(1, (r - 70) / 40);
      pos.setY(i, h - 2);
    }
    g.computeVertexNormals();
    const dunes = backdropMesh(g, stdMat({ tex: 'ground', repeat: 12, color: 0xe6c895 }));
    dunes.receiveShadow = false;
    ctx.kit.extra.push(dunes);
    // distant step pyramids
    const parts: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
    for (const p of ringPoints(ctx, 5, 160, 260)) {
      const s = 30 + ctx.rng() * 30;
      for (let k = 0; k < 5; k++) {
        const b = new THREE.BoxGeometry(s * (1 - k * 0.18), s * 0.16, s * (1 - k * 0.18));
        b.translate(p.x, s * 0.08 + k * s * 0.16, p.z);
        parts.push({ g: b, c: new THREE.Color(0xc9a274) });
      }
    }
    ctx.kit.extra.push(backdropMesh(vertexColored(parts), registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }))));
  },
};

const HARBOR: Theme = {
  id: 'harbor',
  lighting: {
    sky: { top: 0x2c3540, horizon: 0x6f7a86, bottom: 0x3a434d, sunDir: new THREE.Vector3(0.25, 0.75, 0.35), sunColor: 0xc7d2dc, sunSize: 0, stars: 0, clouds: 1, cloudColor: 0x4c5562 },
    sunIntensity: 1.5, hemiSky: 0xa8b6c6, hemiGround: 0x4a5058, hemiIntensity: 1.05, envIntensity: 1.1, fogColor: 0x6a747f, fogDensity: 0.016, exposure: 1.2,
    grade: { contrast: 1.08, saturation: 0.88, tint: { x: 0.94, y: 1.0, z: 1.05 }, bloom: 0.55, bloomThreshold: 0.75, vignette: 0.38 },
  },
  mats: () => ({
    floorOut: stdMat({ tex: 'asphalt', repeat: 5, color: 0x6a6f76, roughness: 0.35, metalness: 0.1, envMapIntensity: 1.5 }),
    floorIn: stdMat({ tex: 'concrete', repeat: 4, color: 0x8a8f96 }),
    site: stdMat({ tex: 'metalPanel', repeat: 2.5, color: 0x6f7880, metalness: 0.6, roughness: 0.6 }),
    ramp: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x5d6670, metalness: 0.7 }),
    wall: stdMat({ tex: 'concrete', repeat: 4, color: 0x8c9196 }),
    wallAlt: stdMat({ tex: 'brick', repeat: 3, color: 0x8a6a5a }),
    wallTop: stdMat({ tex: 'concrete', repeat: 3, color: 0x6a6f74 }),
    trim: stdMat({ tex: 'metalPanel', repeat: 1, color: 0xd8a520, metalness: 0.5 }),
    thin: stdMat({ tex: 'corrugated', repeat: 1.5, color: 0x9a9fa6, metalness: 0.6 }),
    roof: stdMat({ tex: 'corrugated', repeat: 3, color: 0x5d6670, metalness: 0.6 }),
    pillar: stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x5d6670, metalness: 0.7 }),
    crate: stdMat({ tex: 'wood', repeat: 1.2, color: 0x7a6248 }),
    crateBig: stdMat({ tex: 'corrugated', repeat: 2, color: 0xb2452e, metalness: 0.5 }),
    glow: glowMat(0xfff2d0, 3),
    siteLine: glowMat(0xffd23d, 3.5),
    x: {
      c1: stdMat({ tex: 'corrugated', repeat: 2, color: 0x2f6aa8, metalness: 0.5 }), c2: stdMat({ tex: 'corrugated', repeat: 2, color: 0x3f8a4a, metalness: 0.5 }),
      c3: stdMat({ tex: 'corrugated', repeat: 2, color: 0xd8a520, metalness: 0.5 }), bollard: plainMat(0x2a2e33, 0.5, 0.8),
      sea: registerMaterial(new THREE.MeshStandardMaterial({ color: 0x1b2a33, roughness: 0.15, metalness: 0.5, envMapIntensity: 1.5 })), hull: stdMat({ tex: 'metalPanel', repeat: 6, color: 0x7a2a2a, metalness: 0.6 }),
      lamp: glowMat(0xfff2d0, 4),
    },
  }),
  surfaces: { floorOut: 'concrete', floorIn: 'concrete', wall: 'concrete', thin: 'metal' },
  wallHeight: 7,
  stairs: false,
  siteColor: '#ffd23d',
  weather: 'rain',
  room: [2.0, 2.8, 0.4],
  ambient: { kind: 'hiss', pitch: 0.7, vol: 0.16 },
  crate(kit, mats, p, big, r) {
    if (big) {
      const mm = [mats.crateBig, mats.x.c1, mats.x.c2, mats.x.c3][Math.floor(r() * 4)];
      kit.box(mm, 'metal', p.x, p.y + 1.3, p.z, 2.6, 2.6, 2.9, { ry: r() < 0.5 ? 0 : Math.PI / 2 });
    } else baseCrate(kit, mats, p, false, r);
  },
  decorate(ctx) {
    const { kit, mats } = ctx;
    // floodlight poles & bollards
    for (const f of pickFaces(ctx, 0.07, false)) {
      const p = onWall(f, 0, 0.5);
      kit.box(mats.x.bollard, 'metal', p.x, f.h + 3, p.z, 0.2, 6, 0.2);
      const head = onWall(f, 5.9, 0.9);
      kit.decoBox(mats.x.lamp, head.x, head.y, head.z, 0.6, 0.15, 0.6);
      ctx.pool(new THREE.Vector3(head.x - f.dx * 1.5, f.h, head.z - f.dz * 1.5), 0xfff0c8, 4);
    }
    for (const [x, z] of floorCells(ctx).filter(() => ctx.rng() < 0.03)) {
      const nb = wallNeighbour(ctx, x, z);
      if (!nb) continue;
      const c = ctx.cellCenter(x, z);
      kit.cylinder(mats.x.bollard, 'metal', c.x + nb[0] * 1, c.y + 0.4, c.z + nb[1] * 1, 0.25, 0.8, 10);
    }
    // puddles (wet ground)
    for (const [x, z] of floorCells(ctx).filter(() => ctx.rng() < 0.12)) {
      if (ctx.roofAt(x, z) !== null) continue;
      const c = ctx.cellCenter(x, z);
      const pud = new THREE.Mesh(new THREE.CircleGeometry(0.7 + ctx.rng() * 1.1, 20), mats.x.sea);
      pud.rotation.x = -Math.PI / 2;
      pud.scale.y = 0.5 + ctx.rng() * 0.5;
      pud.position.set(c.x + (ctx.rng() - 0.5), c.y + 0.015, c.z + (ctx.rng() - 0.5));
      kit.extra.push(pud);
    }
  },
  backdrop(ctx) {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 1, 1), ctx.mats.x.sea);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -2.5;
    ctx.kit.extra.push(sea);
    // big cargo ship hull east of the map
    const hull = new THREE.Mesh(new THREE.BoxGeometry(30, 18, 140), ctx.mats.x.hull);
    hull.position.set(ctx.bounds.maxX + 28, 6, 0);
    ctx.kit.extra.push(hull);
    // container stacks & cranes in the distance
    const parts: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
    const cols = [0xb2452e, 0x2f6aa8, 0x3f8a4a, 0xd8a520, 0x6a6f76];
    for (const p of ringPoints(ctx, 40, 90, 170)) {
      const stack = 1 + Math.floor(ctx.rng() * 4);
      for (let k = 0; k < stack; k++) {
        const b = new THREE.BoxGeometry(6, 2.6, 2.6);
        b.rotateY(ctx.rng() < 0.5 ? 0 : Math.PI / 2);
        b.translate(p.x, 1.3 + k * 2.6, p.z);
        parts.push({ g: b, c: new THREE.Color(cols[Math.floor(ctx.rng() * cols.length)]) });
      }
    }
    for (const p of ringPoints(ctx, 4, 110, 150)) {
      const tower = new THREE.BoxGeometry(2, 40, 2);
      tower.translate(p.x, 20, p.z);
      const arm = new THREE.BoxGeometry(40, 2, 2);
      arm.translate(p.x + 12, 40, p.z);
      parts.push({ g: tower, c: new THREE.Color(0xd8a520) }, { g: arm, c: new THREE.Color(0xd8a520) });
    }
    ctx.kit.extra.push(backdropMesh(vertexColored(parts), registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }))));
  },
};

const SPACE: Theme = {
  id: 'space',
  lighting: {
    sky: { top: 0x010208, horizon: 0x070a1c, bottom: 0x010105, sunDir: new THREE.Vector3(0.75, 0.35, -0.45), sunColor: 0xe8f0ff, sunSize: 1.6, stars: 1, clouds: 0, cloudColor: 0, planet: true },
    sunIntensity: 1.7, hemiSky: 0x3a4a7a, hemiGround: 0x0a0c14, hemiIntensity: 0.45, envIntensity: 0.6, fogColor: 0x05070d, fogDensity: 0.012, exposure: 1.2,
    grade: { contrast: 1.12, saturation: 1.1, lift: { x: 0.0, y: 0.01, z: 0.03 }, bloom: 0.95, bloomThreshold: 0.6, vignette: 0.45 },
  },
  mats: () => ({
    floorOut: stdMat({ tex: 'gridFloor', repeat: 3, color: 0x3a4255, metalness: 0.5, roughness: 0.7 }),
    floorIn: stdMat({ tex: 'hexPanel', repeat: 2.5, color: 0x2a3142, metalness: 0.6, emissive: 0x3a7cff, emissiveIntensity: 0.5, useEmissiveMap: true }),
    site: stdMat({ tex: 'scifi', repeat: 3, color: 0x3d4558, metalness: 0.6, emissive: 0xff5ad0, emissiveIntensity: 1.2, useEmissiveMap: true }),
    ramp: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x4a5266, metalness: 0.7 }),
    wall: stdMat({ tex: 'scifi', repeat: 4, color: 0x7d8699, metalness: 0.6, emissive: 0x33ccff, emissiveIntensity: 1.8, useEmissiveMap: true }),
    wallAlt: stdMat({ tex: 'metalPanel', repeat: 2.5, color: 0x6a7386, metalness: 0.7 }),
    wallTop: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x3a4255, metalness: 0.7 }),
    trim: stdMat({ tex: 'metalPanel', repeat: 1, color: 0x9aa4b8, metalness: 0.9 }),
    thin: stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x5a6276, metalness: 0.7 }),
    roof: stdMat({ tex: 'scifi', repeat: 3, color: 0x4a5266, metalness: 0.6 }),
    pillar: stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x7d8699, metalness: 0.8 }),
    crate: stdMat({ tex: 'metalPanel', repeat: 1.2, color: 0x5d6680, metalness: 0.7 }),
    crateBig: stdMat({ tex: 'scifi', repeat: 1.5, color: 0x4a5266, metalness: 0.7, emissive: 0x3dffb0, emissiveIntensity: 1.5, useEmissiveMap: true }),
    glow: glowMat(0x9fd8ff, 3.2),
    siteLine: glowMat(0xff5ad0, 4),
    x: { holoFrame: plainMat(0x1a1f2a, 0.4, 0.8) },
  }),
  surfaces: { floorOut: 'metal', floorIn: 'metal', wall: 'metal', thin: 'metal' },
  wallHeight: 7,
  stairs: false,
  siteColor: '#ff5ad0',
  weather: 'dust',
  room: [1.4, 3.5, 0.6],
  ambient: { kind: 'drone', pitch: 0.35, vol: 0.14 },
  crate: baseCrate,
  decorate(ctx) {
    const { kit, mats } = ctx;
    // animated holographic screens
    const screens: Array<{ tex: THREE.CanvasTexture; draw: (t: number) => void }> = [];
    let n = 0;
    for (const f of pickFaces(ctx, 0.1)) {
      if (n++ > 18) break;
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 160;
      const c2 = canvas.getContext('2d')!;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const kind = n % 3;
      const hue = ['#5ad7ff', '#ff5ad0', '#7dff9a'][kind];
      const draw = (t: number) => {
        c2.fillStyle = 'rgba(2,8,20,0.85)';
        c2.fillRect(0, 0, 256, 160);
        c2.strokeStyle = hue;
        c2.fillStyle = hue;
        c2.lineWidth = 2;
        c2.strokeRect(4, 4, 248, 152);
        if (kind === 0) {
          c2.beginPath();
          for (let x = 0; x < 240; x += 4) c2.lineTo(8 + x, 80 + Math.sin(x * 0.06 + t * 3) * 30 * Math.sin(t * 0.7 + x * 0.01));
          c2.stroke();
        } else if (kind === 1) {
          for (let i = 0; i < 10; i++) c2.fillRect(14 + i * 23, 140 - (Math.sin(t * 2 + i) * 0.5 + 0.5) * 110, 14, 4 + (Math.sin(t * 2 + i) * 0.5 + 0.5) * 110);
        } else {
          c2.beginPath();
          c2.arc(128, 80, 50, t % (Math.PI * 2), (t % (Math.PI * 2)) + 4.5);
          c2.stroke();
          c2.font = '700 20px monospace';
          c2.fillText('YÖRÜNGE ' + (Math.floor(t * 10) % 1000), 60, 86);
        }
        tex.needsUpdate = true;
      };
      draw(0);
      screens.push({ tex, draw });
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, color: new THREE.Color(1.6, 1.6, 1.6), side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const p = onWall(f, 2.6, 0.35);
      const m = plane(2.4, 1.5, mat, p, faceYaw(f));
      kit.extra.push(m);
      ctx.pool(new THREE.Vector3(p.x - f.dx * 1.3, f.h, p.z - f.dz * 1.3), hue, 2.2);
    }
    let acc = 0;
    let si = 0;
    ctx.animators.push((dt, t) => {
      acc += dt;
      if (acc < 0.1 || !screens.length) return;
      acc = 0;
      // update a few screens per tick to keep CPU low
      for (let k = 0; k < 3; k++) screens[(si++) % screens.length].draw(t);
    });
    // floor guide strips
    for (const f of pickFaces(ctx, 0.25)) {
      const p = onWall(f, 0.02, 0.35);
      kit.decoBox(mats.glow, p.x, p.y, p.z, f.dx ? 0.06 : ctx.cell, 0.02, f.dx ? ctx.cell : 0.06);
    }
  },
  backdrop(ctx) {
    const parts: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
    const ring = new THREE.TorusGeometry(180, 6, 8, 96);
    ring.rotateX(Math.PI / 2 - 0.25);
    ring.translate(0, -30, 0);
    parts.push({ g: ring, c: new THREE.Color(0x4a5266) });
    for (let k = 0; k < 24; k++) {
      const spoke = new THREE.CylinderGeometry(1.5, 1.5, 175, 6);
      spoke.rotateZ(Math.PI / 2);
      spoke.rotateY((k / 24) * Math.PI * 2);
      spoke.translate(0, -30, 0);
      if (k % 3 === 0) parts.push({ g: spoke, c: new THREE.Color(0x3a4255) });
    }
    for (const p of ringPoints(ctx, 8, 90, 140)) {
      const mod = new THREE.CylinderGeometry(6, 6, 30, 12);
      mod.rotateZ(Math.PI / 2);
      mod.rotateY(ctx.rng() * Math.PI);
      mod.translate(p.x, -10 + ctx.rng() * 30, p.z);
      parts.push({ g: mod, c: new THREE.Color(0x6a7386) });
    }
    ctx.kit.extra.push(backdropMesh(vertexColored(parts), registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.7 }))));
  },
};

const BAZAAR: Theme = {
  id: 'bazaar',
  lighting: {
    sky: { top: 0x4a74b8, horizon: 0xffb36b, bottom: 0xc08050, sunDir: new THREE.Vector3(-0.62, 0.3, 0.42), sunColor: 0xffbf73, sunSize: 1.5, stars: 0, clouds: 0.4, cloudColor: 0xffd6a8 },
    sunIntensity: 3.0, hemiSky: 0xa8b8e0, hemiGround: 0x8a5a3a, hemiIntensity: 0.6, envIntensity: 0.7, fogColor: 0xd9a272, fogDensity: 0.008, exposure: 0.98,
    grade: { contrast: 1.08, saturation: 1.15, tint: { x: 1.07, y: 1.0, z: 0.9 }, bloom: 0.6, bloomThreshold: 0.78, vignette: 0.32 },
  },
  mats: () => ({
    floorOut: stdMat({ tex: 'cobble', repeat: 4, color: 0xc0a888 }),
    floorIn: stdMat({ tex: 'tiles', repeat: 2.5, color: 0xc8b8a0 }),
    site: stdMat({ tex: 'marble', repeat: 3, color: 0xe8e0d0 }),
    ramp: stdMat({ tex: 'sandstone', repeat: 2, color: 0xc8a882 }),
    wall: stdMat({ tex: 'plaster', repeat: 4, color: 0xe6c8a0 }),
    wallAlt: stdMat({ tex: 'plaster', repeat: 4, color: 0xd99a72 }),
    wallTop: stdMat({ tex: 'tiles', repeat: 2, color: 0x9a5a3a }),
    trim: stdMat({ tex: 'tiles', repeat: 0.8, color: 0x2a7aa8 }),
    thin: stdMat({ tex: 'wood', repeat: 1.5, color: 0x8a5a3a }),
    roof: stdMat({ tex: 'tiles', repeat: 3, color: 0xa8603a }),
    pillar: stdMat({ tex: 'marble', repeat: 2, color: 0xf0e8d8 }),
    crate: stdMat({ tex: 'wood', repeat: 1.2, color: 0x8a6240 }),
    crateBig: stdMat({ tex: 'kilim', repeat: 2, color: 0xffffff }),
    glow: glowMat(0xffc26a, 3),
    siteLine: glowMat(0xff6a3d, 3.5),
    x: {
      kilim: stdMat({ tex: 'kilim', repeat: 3, color: 0xffffff }), copper: plainMat(0xb8693a, 0.3, 0.9),
      lantern: glowMat(0xffb04a, 3.5), aw1: stdMat({ tex: 'fabric', repeat: 1, color: 0xc03a2a, side: THREE.DoubleSide, emissive: 0xc03a2a, emissiveIntensity: 0.35 }),
      aw2: stdMat({ tex: 'fabric', repeat: 1, color: 0x2a7a5a, side: THREE.DoubleSide, emissive: 0x2a7a5a, emissiveIntensity: 0.35 }), aw3: stdMat({ tex: 'fabric', repeat: 1, color: 0xd8a020, side: THREE.DoubleSide, emissive: 0xd8a020, emissiveIntensity: 0.35 }),
      aw4: stdMat({ tex: 'fabric', repeat: 1, color: 0x3a4aa8, side: THREE.DoubleSide, emissive: 0x3a4aa8, emissiveIntensity: 0.35 }),
    },
  }),
  surfaces: { floorOut: 'concrete', floorIn: 'tile', wall: 'concrete', thin: 'wood' },
  wallHeight: 7,
  stairs: true,
  siteColor: '#ff6a3d',
  weather: 'motes',
  room: [2.4, 2.6, 0.45],
  ambient: { kind: 'wind', pitch: 1.3, vol: 0.08 },
  crate(kit, mats, p, big, r) {
    if (big) {
      // market stall: table + stacked goods + carpet bale
      kit.box(mats.crate, 'wood', p.x, p.y + 0.5, p.z, 1.9, 1.0, 1.4);
      kit.box(mats.crateBig, 'fabric', p.x, p.y + 1.45, p.z, 1.5, 0.9, 1.1, { ry: (r() - 0.5) * 0.3 });
      kit.decor.cylinder(mats.x.copper, p.x + 0.6, p.y + 1.15, p.z + 0.3, 0.2, 0.25, 0.3, 10);
    } else {
      baseCrate(kit, mats, p, false, r);
      kit.decor.cylinder(mats.x.copper, p.x, p.y + 1.15, p.z, 0.18, 0.22, 0.3, 10);
    }
  },
  decorate(ctx) {
    const { kit, mats } = ctx;
    const aw = [mats.x.aw1, mats.x.aw2, mats.x.aw3, mats.x.aw4];
    // fabric awnings over corridors (between facing walls)
    const awnings: Array<{ mat: THREE.Material; geo: THREE.BufferGeometry }> = [];
    for (const f of pickFaces(ctx, 0.16, false)) {
      const p = onWall(f, 3.6, 0.9);
      const geo = new THREE.PlaneGeometry(ctx.cell * 0.95, 1.8);
      geo.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.9, faceYaw(f), 0, 'YXZ')), new THREE.Vector3(1, 1, 1)));
      awnings.push({ mat: aw[Math.floor(ctx.rng() * aw.length)], geo });
    }
    pushMerged(ctx, awnings);
    // hanging lanterns (instanced, gently swinging)
    const lanternSpots: THREE.Vector3[] = [];
    for (const f of pickFaces(ctx, 0.12)) {
      const p = onWall(f, 3.0, 0.6);
      lanternSpots.push(p);
      ctx.pool(new THREE.Vector3(p.x, f.h, p.z), 0xffa040, 2.6);
    }
    const lampGeo = new THREE.OctahedronGeometry(0.22, 1).scale(1, 1.4, 1);
    const chainGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.6, 4).translate(0, 0.45, 0);
    swingingInstances(ctx, [{ geo: lampGeo, mat: mats.x.lantern }, { geo: chainGeo, mat: mats.trim }], lanternSpots);
    // carpets on floors
    for (const [x, z] of floorCells(ctx, (c) => c === '.' || c === 'B').filter(() => ctx.rng() < 0.06)) {
      const c = ctx.cellCenter(x, z);
      kit.decoBox(mats.x.kilim, c.x, c.y + 0.01, c.z, 2.2, 0.02, 1.4, { ry: ctx.rng() < 0.5 ? 0 : Math.PI / 2 });
    }
    // arches over doorway-like cells (corridor 2 wide between walls)
    for (const f of pickFaces(ctx, 0.05)) {
      const p = onWall(f, 0, 0.15);
      const arch = new THREE.TorusGeometry(1.4, 0.2, 6, 16, Math.PI);
      kit.decor.add(mats.trim, arch, new THREE.Matrix4().compose(p.clone().add(new THREE.Vector3(0, 3.4, 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, faceYaw(f) + Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1)));
    }
  },
  backdrop(ctx) {
    const parts: Array<{ g: THREE.BufferGeometry; c: THREE.Color }> = [];
    const pal = [0xe6c8a0, 0xd99a72, 0xf0e0c0, 0xc88a60];
    for (const p of ringPoints(ctx, 60, 80, 160)) {
      const h = 6 + ctx.rng() * 14, w = 10 + ctx.rng() * 14;
      const b = new THREE.BoxGeometry(w, h, w);
      b.translate(p.x, h / 2 - 1, p.z);
      parts.push({ g: b, c: new THREE.Color(pal[Math.floor(ctx.rng() * pal.length)]) });
      if (ctx.rng() < 0.15) {
        const d = new THREE.SphereGeometry(w * 0.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        d.translate(p.x, h - 1, p.z);
        parts.push({ g: d, c: new THREE.Color(0x6a8a9a) });
      }
    }
    // grand domes with minarets
    for (const p of ringPoints(ctx, 3, 140, 190)) {
      const base = new THREE.CylinderGeometry(22, 24, 18, 24);
      base.translate(p.x, 9, p.z);
      const dome = new THREE.SphereGeometry(20, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      dome.translate(p.x, 18, p.z);
      parts.push({ g: base, c: new THREE.Color(0xe8dcc8) }, { g: dome, c: new THREE.Color(0x5a7a8a) });
      for (const s of [-1, 1]) {
        const tower = new THREE.CylinderGeometry(1.6, 2, 55, 10);
        tower.translate(p.x + s * 30, 27, p.z);
        const cone = new THREE.ConeGeometry(2.2, 9, 10);
        cone.translate(p.x + s * 30, 59, p.z);
        parts.push({ g: tower, c: new THREE.Color(0xf0e8d8) }, { g: cone, c: new THREE.Color(0x5a7a8a) });
      }
    }
    ctx.kit.extra.push(backdropMesh(vertexColored(parts), registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }))));
  },
};

const RANGE: Theme = {
  id: 'range',
  lighting: {
    sky: { top: 0x2a6fd6, horizon: 0xbfd8ef, bottom: 0x8a8a8a, sunDir: new THREE.Vector3(0.5, 0.55, 0.35), sunColor: 0xffe8c8, sunSize: 1.1, stars: 0, clouds: 0.45, cloudColor: 0xffffff },
    sunIntensity: 3.2, hemiSky: 0xa9c4ef, hemiGround: 0x5b5048, hemiIntensity: 0.5, envIntensity: 0.6, fogColor: 0xbfd8ef, fogDensity: 0.005, exposure: 0.95,
    grade: { contrast: 1.06, saturation: 1.08, bloom: 0.5, bloomThreshold: 0.85 },
  },
  mats: () => ({
    floorOut: stdMat({ tex: 'gridFloor', repeat: 3, color: 0x5d6878 }),
    floorIn: stdMat({ tex: 'gridFloor', repeat: 3, color: 0x4d5868 }),
    site: stdMat({ tex: 'concrete', repeat: 3, color: 0xa8b0bb }),
    ramp: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x7d8794, metalness: 0.6 }),
    wall: stdMat({ tex: 'concrete', repeat: 4, color: 0xb0b6be }),
    wallAlt: stdMat({ tex: 'scifi', repeat: 4, color: 0x9aa6b8, metalness: 0.6, emissive: 0x3dffb0, emissiveIntensity: 1.5, useEmissiveMap: true }),
    wallTop: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x6d7784, metalness: 0.6 }),
    trim: stdMat({ tex: 'metalPanel', repeat: 1, color: 0x3dffb0, metalness: 0.3, emissive: 0x1a8a5a, emissiveIntensity: 0.6 }),
    thin: stdMat({ tex: 'wood', repeat: 1.5, color: 0xb09070 }),
    roof: stdMat({ tex: 'metalPanel', repeat: 2, color: 0x6d7784 }),
    pillar: stdMat({ tex: 'concrete', repeat: 2, color: 0xa0a8b2 }),
    crate: stdMat({ tex: 'wood', repeat: 1.2, color: 0xa88a66 }),
    crateBig: stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x3d6f9a, metalness: 0.6 }),
    glow: glowMat(0x3dffb0, 3),
    siteLine: glowMat(0xffb347, 3),
    x: {},
  }),
  surfaces: { floorOut: 'concrete', floorIn: 'concrete', wall: 'concrete', thin: 'wood' },
  wallHeight: 6,
  stairs: false,
  siteColor: '#ffb347',
  weather: 'none',
  room: [1.6, 3, 0.5],
  ambient: { kind: 'wind', pitch: 1, vol: 0.05 },
  crate: baseCrate,
  decorate() {},
  backdrop() {},
};

export const THEMES: Record<string, Theme> = { snow: SNOW, neon: NEON, desert: DESERT, harbor: HARBOR, space: SPACE, bazaar: BAZAAR, range: RANGE };
