import * as THREE from 'three';
import { clamp, makeNoise2D, rng } from '../core/math';

/**
 * Procedural PBR texture generation. Every texture is produced in code:
 * an albedo map, a tangent-space normal map derived from a height field
 * and a roughness map (stored in the green channel as three.js expects).
 */
export interface PBRSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  emissiveMap?: THREE.Texture;
}

interface Px {
  h: number; // height 0..1
  r: number; g: number; b: number; // albedo 0..1
  rough: number; // 0..1
  e?: number; // emissive mask 0..1
}

type Gen = (u: number, v: number, out: Px) => void;

const cache = new Map<string, PBRSet>();
let anisotropy = 4;

export function setTextureAnisotropy(a: number) {
  anisotropy = a;
  for (const s of cache.values()) {
    for (const t of [s.map, s.normalMap, s.roughnessMap]) {
      t.anisotropy = a;
      t.needsUpdate = true;
    }
  }
}

function build(name: string, size: number, gen: Gen, normalStrength = 2.0, emissive = false): PBRSet {
  const n = size * size;
  const H = new Float32Array(n);
  const albedo = new Uint8Array(n * 4);
  const rough = new Uint8Array(n * 4);
  const em = emissive ? new Uint8Array(n * 4) : null;
  const px: Px = { h: 0, r: 0, g: 0, b: 0, rough: 0, e: 0 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      px.e = 0;
      gen(x / size, y / size, px);
      const i = y * size + x;
      H[i] = px.h;
      albedo[i * 4] = clamp(px.r, 0, 1) * 255;
      albedo[i * 4 + 1] = clamp(px.g, 0, 1) * 255;
      albedo[i * 4 + 2] = clamp(px.b, 0, 1) * 255;
      albedo[i * 4 + 3] = 255;
      const rr = clamp(px.rough, 0.02, 1) * 255;
      rough[i * 4] = 255;
      rough[i * 4 + 1] = rr;
      rough[i * 4 + 2] = 0;
      rough[i * 4 + 3] = 255;
      if (em) {
        const e = clamp(px.e ?? 0, 0, 1) * 255;
        em[i * 4] = e;
        em[i * 4 + 1] = e;
        em[i * 4 + 2] = e;
        em[i * 4 + 3] = 255;
      }
    }
  }
  // normal from height (sobel, wrapping)
  const nrm = new Uint8Array(n * 4);
  const s = normalStrength * (size / 256);
  for (let y = 0; y < size; y++) {
    const ym = ((y - 1 + size) % size) * size;
    const y0 = y * size;
    const yp = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (H[ym + xp] + 2 * H[y0 + xp] + H[yp + xp]) - (H[ym + xm] + 2 * H[y0 + xm] + H[yp + xm]);
      const dy = (H[yp + xm] + 2 * H[yp + x] + H[yp + xp]) - (H[ym + xm] + 2 * H[ym + x] + H[ym + xp]);
      let nx = -dx * s;
      let ny = -dy * s;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y0 + x) * 4;
      nrm[i] = (nx * 0.5 + 0.5) * 255;
      nrm[i + 1] = (-ny * 0.5 + 0.5) * 255;
      nrm[i + 2] = (nz * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }
  const mk = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    t.name = name;
    return t;
  };
  const set: PBRSet = { map: mk(albedo, true), normalMap: mk(nrm, false), roughnessMap: mk(rough, false) };
  if (em) set.emissiveMap = mk(em, true);
  return set;
}

const N = makeNoise2D(1337);
const N2 = makeNoise2D(4242);

// helpers
const fbm = (u: number, v: number, f: number, oct = 4) => N.fbm(u * f, v * f, oct, f);
const fbm2 = (u: number, v: number, f: number, oct = 4) => N2.fbm(u * f, v * f, oct, f);
const gray = (o: Px, c: number) => {
  o.r = o.g = o.b = c;
};
function cellHash(ix: number, iy: number, seed = 0): number {
  let h = Math.imul(ix * 374761393 + iy * 668265263 + seed * 2246822519, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const GENS: Record<string, { size: number; strength: number; gen: Gen; emissive?: boolean }> = {
  concrete: {
    size: 512,
    strength: 1.6,
    gen: (u, v, o) => {
      const n = fbm(u, v, 8, 5);
      const d = fbm2(u, v, 32, 3);
      const pits = d > 0.72 ? -0.25 : 0;
      o.h = n * 0.6 + d * 0.3 + pits;
      // formwork seams
      const seam = Math.min(Math.abs(((u * 2) % 1) - 0.5), Math.abs(((v * 2) % 1) - 0.5));
      const s = seam > 0.495 ? -0.3 : 0;
      o.h += s;
      gray(o, 0.62 + (n - 0.5) * 0.25 + pits * 0.3 + s * 0.4);
      o.rough = 0.82 + d * 0.15;
    },
  },
  plaster: {
    size: 512,
    strength: 1.2,
    gen: (u, v, o) => {
      const n = fbm(u, v, 6, 5);
      const d = fbm2(u, v, 24, 4);
      o.h = n * 0.5 + d * 0.5;
      const stain = fbm2(u + 3.1, v * 0.4, 3, 3);
      gray(o, 0.8 + (n - 0.5) * 0.15 - Math.max(0, stain - 0.6) * 0.5);
      o.rough = 0.9;
    },
  },
  metalPanel: {
    size: 512,
    strength: 2.4,
    gen: (u, v, o) => {
      const gx = (u * 2) % 1, gy = (v * 2) % 1;
      const edge = Math.min(gx, 1 - gx, gy, 1 - gy);
      const bevel = clamp(edge * 40, 0, 1);
      const rivet = (() => {
        const rx = Math.abs(gx - 0.06), ry = Math.abs(gy - 0.06);
        const rx2 = Math.abs(gx - 0.94), ry2 = Math.abs(gy - 0.94);
        const d = Math.min(Math.hypot(rx, ry), Math.hypot(rx2, ry), Math.hypot(rx, ry2), Math.hypot(rx2, ry2));
        return d < 0.02 ? 1 - d / 0.02 : 0;
      })();
      const scratch = fbm(u * 3, v * 40, 1, 2);
      const n = fbm(u, v, 10, 4);
      o.h = bevel * 0.6 + rivet * 0.4 + n * 0.05;
      gray(o, 0.55 + n * 0.15 - (1 - bevel) * 0.2 + rivet * 0.1);
      o.rough = 0.35 + n * 0.25 + (scratch > 0.62 ? -0.15 : 0);
    },
  },
  brick: {
    size: 512,
    strength: 2.2,
    gen: (u, v, o) => {
      const rows = 8, cols = 4;
      const ry = v * rows;
      const row = Math.floor(ry);
      const off = row % 2 ? 0.5 : 0;
      const rx = u * cols + off;
      const col = Math.floor(rx);
      const fx = rx - col, fy = ry - row;
      const mortar = Math.min(fx, 1 - fx) * 2.2 < 0.12 || Math.min(fy, 1 - fy) < 0.08;
      const hsh = cellHash(col, row, 3);
      const n = fbm(u, v, 16, 4);
      if (mortar) {
        o.h = 0.1 + n * 0.1;
        gray(o, 0.55 + n * 0.1);
        o.rough = 0.95;
      } else {
        o.h = 0.7 + n * 0.25;
        const t = 0.75 + hsh * 0.35;
        o.r = 0.62 * t + n * 0.1;
        o.g = 0.33 * t + n * 0.06;
        o.b = 0.24 * t + n * 0.05;
        o.rough = 0.85;
      }
    },
  },
  sandstone: {
    size: 512,
    strength: 2.0,
    gen: (u, v, o) => {
      const rows = 4;
      const ry = v * rows;
      const row = Math.floor(ry);
      const off = cellHash(row, 7) * 0.7;
      const rx = u * 2 + off;
      const col = Math.floor(rx);
      const fx = rx - col, fy = ry - row;
      const gap = Math.min(fx, 1 - fx) < 0.02 || Math.min(fy, 1 - fy) < 0.03;
      const layer = Math.sin(v * 90 + fbm(u, v, 4) * 8) * 0.5 + 0.5;
      const n = fbm(u, v, 12, 5);
      const ero = fbm2(u, v, 6, 4);
      o.h = gap ? 0.05 : 0.6 + n * 0.3 + layer * 0.08 - Math.max(0, ero - 0.62) * 1.2;
      const t = 0.85 + cellHash(col, row, 11) * 0.2;
      o.r = (0.86 + layer * 0.06 + n * 0.1) * t;
      o.g = (0.7 + layer * 0.05 + n * 0.08) * t;
      o.b = (0.5 + n * 0.06) * t;
      if (gap) {
        o.r *= 0.6; o.g *= 0.6; o.b *= 0.6;
      }
      o.rough = 0.92;
    },
  },
  tiles: {
    size: 512,
    strength: 1.8,
    gen: (u, v, o) => {
      const t = 6;
      const tx = u * t, ty = v * t;
      const ix = Math.floor(tx), iy = Math.floor(ty);
      const fx = tx - ix, fy = ty - iy;
      const grout = Math.min(fx, 1 - fx, fy, 1 - fy) < 0.035;
      const h = cellHash(ix, iy, 5);
      const n = fbm(u, v, 20, 3);
      o.h = grout ? 0.05 : 0.7 + n * 0.08;
      gray(o, grout ? 0.35 : 0.72 + h * 0.18 + n * 0.08);
      o.rough = grout ? 0.95 : 0.25 + h * 0.2;
    },
  },
  snow: {
    size: 512,
    strength: 0.9,
    gen: (u, v, o) => {
      const n = fbm(u, v, 6, 5);
      const sp = fbm2(u, v, 60, 2);
      o.h = n * 0.8 + sp * 0.2;
      const c = 0.9 + n * 0.1;
      o.r = c * 0.95; o.g = c * 0.97; o.b = c;
      o.rough = 0.65 - (sp > 0.7 ? 0.4 : 0);
    },
  },
  ice: {
    size: 512,
    strength: 0.6,
    gen: (u, v, o) => {
      const n = fbm(u, v, 4, 5);
      const cr = Math.abs(fbm2(u, v, 8, 4) - 0.5) < 0.012 ? 1 : 0;
      o.h = n * 0.3 - cr * 0.3;
      o.r = 0.7 + n * 0.1; o.g = 0.85 + n * 0.1; o.b = 0.95;
      o.rough = 0.12 + cr * 0.5;
    },
  },
  wood: {
    size: 512,
    strength: 1.5,
    gen: (u, v, o) => {
      const planks = 5;
      const px = u * planks;
      const p = Math.floor(px);
      const fx = px - p;
      const off = cellHash(p, 1) * 10;
      const len = 0.33 + cellHash(p, 2) * 0.3;
      const seg = Math.floor((v + off) / len);
      const fy = ((v + off) / len) % 1;
      const gap = fx < 0.025 || fx > 0.975 || fy < 0.012;
      const grain = Math.sin((v * 60 + fbm(u * 2, v * 0.4, 6) * 12) + p * 3) * 0.5 + 0.5;
      const n = fbm(u, v, 24, 3);
      const t = 0.8 + cellHash(p, seg, 9) * 0.35;
      o.h = gap ? 0.0 : 0.6 + grain * 0.15 + n * 0.1;
      o.r = (0.5 + grain * 0.12) * t;
      o.g = (0.33 + grain * 0.08) * t;
      o.b = (0.2 + grain * 0.05) * t;
      if (gap) {
        o.r *= 0.4; o.g *= 0.4; o.b *= 0.4;
      }
      o.rough = 0.7 + n * 0.2;
    },
  },
  corrugated: {
    size: 512,
    strength: 3.0,
    gen: (u, v, o) => {
      const w = Math.sin(u * Math.PI * 2 * 16);
      const rust = fbm(u, v, 8, 5);
      const dirt = fbm2(u, v * 0.3, 4, 4);
      o.h = w * 0.5 + 0.5;
      const r = Math.max(0, rust - 0.6) * 2;
      const c = 0.75 - dirt * 0.2;
      o.r = c + r * 0.25;
      o.g = c - r * 0.2;
      o.b = c - r * 0.35;
      o.rough = 0.45 + r * 0.45;
    },
  },
  asphalt: {
    size: 512,
    strength: 1.4,
    gen: (u, v, o) => {
      const n = fbm(u, v, 30, 3);
      const g = cellHash(Math.floor(u * 400), Math.floor(v * 400));
      const crack = Math.abs(fbm2(u, v, 5, 4) - 0.5) < 0.008 ? 1 : 0;
      o.h = n * 0.5 + g * 0.3 - crack * 0.5;
      gray(o, 0.22 + g * 0.12 + n * 0.08 - crack * 0.1);
      o.rough = 0.88 - g * 0.15;
    },
  },
  cobble: {
    size: 512,
    strength: 2.6,
    gen: (u, v, o) => {
      // voronoi cobblestones
      const f = 7;
      const x = u * f, y = v * f;
      const ix = Math.floor(x), iy = Math.floor(y);
      let d1 = 9, d2 = 9, id = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const cx = ix + i, cy = iy + j;
          const wx = ((cx % f) + f) % f, wy = ((cy % f) + f) % f;
          const px = cx + 0.2 + cellHash(wx, wy, 1) * 0.6;
          const py = cy + 0.2 + cellHash(wx, wy, 2) * 0.6;
          const d = Math.hypot(x - px, y - py);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            id = cellHash(wx, wy, 3);
          } else if (d < d2) d2 = d;
        }
      const edge = d2 - d1;
      const n = fbm(u, v, 20, 3);
      const stone = clamp(edge * 6, 0, 1);
      o.h = Math.sqrt(stone) * 0.8 + n * 0.1;
      const t = 0.75 + id * 0.3;
      o.r = (0.55 + n * 0.1) * t * (stone > 0.05 ? 1 : 0.5);
      o.g = (0.5 + n * 0.1) * t * (stone > 0.05 ? 1 : 0.5);
      o.b = (0.45 + n * 0.08) * t * (stone > 0.05 ? 1 : 0.5);
      o.rough = 0.8 - stone * 0.15;
    },
  },
  scifi: {
    size: 512,
    strength: 2.5,
    emissive: true,
    gen: (u, v, o) => {
      const gx = (u * 4) % 1, gy = (v * 2) % 1;
      const ix = Math.floor(u * 4), iy = Math.floor(v * 2);
      const h = cellHash(ix, iy, 21);
      const edge = Math.min(gx, 1 - gx, gy, 1 - gy);
      const bev = clamp(edge * 30, 0, 1);
      const inset = h > 0.5 && gx > 0.2 && gx < 0.8 && gy > 0.15 && gy < 0.85 ? 1 : 0;
      const strip = Math.abs(gy - 0.5) < 0.012 && h < 0.35 ? 1 : 0;
      const n = fbm(u, v, 12, 3);
      o.h = bev * 0.5 - inset * 0.25 + n * 0.04;
      gray(o, 0.5 + n * 0.1 - inset * 0.15);
      o.rough = 0.3 + n * 0.2 + inset * 0.2;
      o.e = strip;
    },
  },
  fabric: {
    size: 256,
    strength: 1.2,
    gen: (u, v, o) => {
      const w = (Math.sin(u * 256 * Math.PI) * Math.sin(v * 256 * Math.PI)) * 0.5 + 0.5;
      const n = fbm(u, v, 8, 3);
      o.h = w * 0.4 + n * 0.3;
      gray(o, 0.75 + w * 0.1 + n * 0.1);
      o.rough = 0.95;
    },
  },
  kilim: {
    size: 512,
    strength: 1.0,
    gen: (u, v, o) => {
      // geometric carpet pattern, original design
      const cx = Math.abs(((u * 4) % 1) - 0.5) * 2;
      const cy = Math.abs(((v * 4) % 1) - 0.5) * 2;
      const dia = cx + cy;
      const band = Math.floor(dia * 4);
      const border = Math.min(u, 1 - u, v, 1 - v) < 0.06;
      const weave = (Math.sin(u * 300) * Math.sin(v * 300)) * 0.5 + 0.5;
      const pal = [
        [0.62, 0.08, 0.1],
        [0.9, 0.7, 0.3],
        [0.08, 0.2, 0.45],
        [0.95, 0.9, 0.8],
        [0.2, 0.35, 0.2],
      ];
      const c = border ? pal[2] : pal[band % pal.length];
      const n = fbm(u, v, 16, 3);
      o.r = c[0] * (0.85 + weave * 0.15) * (0.9 + n * 0.2);
      o.g = c[1] * (0.85 + weave * 0.15) * (0.9 + n * 0.2);
      o.b = c[2] * (0.85 + weave * 0.15) * (0.9 + n * 0.2);
      o.h = weave * 0.5 + n * 0.2;
      o.rough = 0.97;
    },
  },
  ground: {
    size: 512,
    strength: 1.4,
    gen: (u, v, o) => {
      const n = fbm(u, v, 6, 5);
      const pebble = cellHash(Math.floor(u * 90), Math.floor(v * 90)) > 0.93 ? 1 : 0;
      o.h = n * 0.6 + pebble * 0.3;
      o.r = 0.5 + n * 0.2; o.g = 0.43 + n * 0.17; o.b = 0.33 + n * 0.12;
      o.rough = 0.95;
    },
  },
  gridFloor: {
    size: 512,
    strength: 1.0,
    gen: (u, v, o) => {
      const gx = (u * 8) % 1, gy = (v * 8) % 1;
      const line = Math.min(gx, 1 - gx, gy, 1 - gy) < 0.01;
      const major = Math.min((u * 2) % 1, 1 - ((u * 2) % 1), (v * 2) % 1, 1 - ((v * 2) % 1)) < 0.004;
      const n = fbm(u, v, 10, 3);
      o.h = line ? 0.4 : 0.5 + n * 0.05;
      gray(o, major ? 0.95 : line ? 0.7 : 0.42 + n * 0.05);
      o.rough = 0.6;
    },
  },
  marble: {
    size: 512,
    strength: 0.6,
    gen: (u, v, o) => {
      const t = Math.sin((u + v) * 12 + fbm(u, v, 5, 6) * 9) * 0.5 + 0.5;
      const vein = Math.pow(1 - Math.abs(t - 0.5) * 2, 18);
      const ix = Math.floor(u * 2), iy = Math.floor(v * 2);
      const fx = (u * 2) % 1, fy = (v * 2) % 1;
      const grout = Math.min(fx, 1 - fx, fy, 1 - fy) < 0.006;
      o.h = grout ? 0 : 0.6 - vein * 0.05;
      const base = 0.85 + cellHash(ix, iy, 4) * 0.08;
      o.r = base - vein * 0.4; o.g = base - vein * 0.38; o.b = base - vein * 0.33;
      if (grout) gray(o, 0.4);
      o.rough = 0.15 + vein * 0.2;
    },
  },
  rock: {
    size: 512,
    strength: 3.0,
    gen: (u, v, o) => {
      const n = fbm(u, v, 4, 6);
      const r = Math.abs(fbm2(u, v, 7, 5) - 0.5) * 2;
      o.h = n * 0.7 + (1 - r) * 0.3;
      const c = 0.45 + n * 0.25;
      o.r = c; o.g = c * 0.97; o.b = c * 0.94;
      o.rough = 0.9;
    },
  },
  hexPanel: {
    size: 512,
    strength: 2.0,
    emissive: true,
    gen: (u, v, o) => {
      const s = 8;
      let x = u * s, y = v * s * 1.1547;
      const row = Math.floor(y);
      if (row % 2) x += 0.5;
      const fx = (x % 1) - 0.5, fy = (y % 1) - 0.5;
      const d = Math.max(Math.abs(fx) * 0.866 + Math.abs(fy) * 0.5, Math.abs(fy));
      const edge = d > 0.44;
      const n = fbm(u, v, 12, 3);
      o.h = edge ? 0.1 : 0.6;
      gray(o, edge ? 0.2 : 0.45 + n * 0.1);
      o.rough = edge ? 0.6 : 0.35;
      o.e = edge ? 0.8 : 0;
    },
  },
  noise: {
    size: 256,
    strength: 1,
    gen: (u, v, o) => {
      const n = fbm(u, v, 4, 5);
      gray(o, n);
      o.h = n;
      o.rough = 0.5;
    },
  },
};

export type TextureName = keyof typeof GENS;

export function getTexture(name: string): PBRSet {
  let s = cache.get(name);
  if (s) return s;
  const g = GENS[name] ?? GENS.concrete;
  s = build(name, g.size, g.gen, g.strength, g.emissive);
  cache.set(name, s);
  return s;
}

/** Soft radial sprite used by particles (smoke puffs, glows). */
let _softSprite: THREE.Texture | null = null;
export function softSprite(): THREE.Texture {
  if (_softSprite) return _softSprite;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const r = rng(77);
  const n = makeNoise2D(99);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5, dy = (y + 0.5) / size - 0.5;
      const d = Math.hypot(dx, dy) * 2;
      const fall = clamp(1 - d, 0, 1);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.pow(fall, 1.6) * 255;
    }
  void r;
  void n;
  const t = new THREE.DataTexture(data, size, size);
  t.needsUpdate = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  _softSprite = t;
  return t;
}

/** Atlas with 4 smoke puff variations (2x2) for billowy smoke. */
let _smokeAtlas: THREE.Texture | null = null;
export function smokeAtlas(): THREE.Texture {
  if (_smokeAtlas) return _smokeAtlas;
  const size = 256;
  const half = size / 2;
  const data = new Uint8Array(size * size * 4);
  for (let q = 0; q < 4; q++) {
    const nz = makeNoise2D(500 + q);
    const ox = (q % 2) * half, oy = Math.floor(q / 2) * half;
    for (let y = 0; y < half; y++)
      for (let x = 0; x < half; x++) {
        const u = x / half, v = y / half;
        const dx = u - 0.5, dy = v - 0.5;
        const d = Math.hypot(dx, dy) * 2;
        const nn = nz.fbm(u * 4, v * 4, 5, 4);
        const a = clamp((1 - d) * 1.4 - (1 - nn) * 0.9, 0, 1);
        const i = ((oy + y) * size + ox + x) * 4;
        const shade = 200 + nn * 55;
        data[i] = data[i + 1] = data[i + 2] = shade;
        data[i + 3] = a * a * 255;
      }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.needsUpdate = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  _smokeAtlas = t;
  return t;
}

/** Bullet-hole decal texture (dark scorched center, cracked rim). */
let _hole: THREE.Texture | null = null;
export function bulletHoleTexture(): THREE.Texture {
  if (_hole) return _hole;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const r = rng(3);
  const spikes = Array.from({ length: 9 }, () => ({ a: r() * Math.PI * 2, l: 0.5 + r() * 0.45 }));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5, dy = (y + 0.5) / size - 0.5;
      const d = Math.hypot(dx, dy) * 2;
      const ang = Math.atan2(dy, dx);
      let crack = 0;
      for (const s of spikes) {
        const da = Math.abs(Math.atan2(Math.sin(ang - s.a), Math.cos(ang - s.a)));
        if (da < 0.06 * (1 - d) && d < s.l) crack = Math.max(crack, 1 - d / s.l);
      }
      const core = d < 0.22 ? 1 : 0;
      const scorch = clamp(1 - d, 0, 1) * 0.55;
      const a = Math.max(core, scorch, crack * 0.8);
      const i = (y * size + x) * 4;
      const c = core ? 8 : 30;
      data[i] = data[i + 1] = data[i + 2] = c;
      data[i + 3] = a * 255;
    }
  const t = new THREE.DataTexture(data, size, size);
  t.needsUpdate = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  _hole = t;
  return t;
}

/** Text/graphic canvas texture helper (signs, holo screens, site markers). */
export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}
