import type { MapLayout } from '../maps/layouts';

const THEME_TINT: Record<string, [number, number, number]> = {
  snow: [170, 190, 210], neon: [120, 80, 170], desert: [210, 170, 110], harbor: [110, 130, 150], space: [80, 110, 170], bazaar: [200, 140, 100], range: [120, 140, 150],
};

function heightAt(l: MapLayout, x: number, z: number) {
  let h = 0;
  for (const [x0, z0, x1, z1, hh] of l.heights) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) h = hh;
  return h;
}

/** Render a top-down tactical picture of a layout into a canvas (cached per size). */
const cache = new Map<string, HTMLCanvasElement>();
export function mapCanvas(l: MapLayout, px = 8, labels = true): HTMLCanvasElement {
  const key = `${l.id}:${px}:${labels}`;
  const c0 = cache.get(key);
  if (c0) return c0;
  const c = document.createElement('canvas');
  c.width = l.w * px;
  c.height = l.h * px;
  const ctx = c.getContext('2d')!;
  const tint = THEME_TINT[l.theme] ?? [140, 140, 140];
  ctx.fillStyle = 'rgba(0,0,0,0)';
  ctx.clearRect(0, 0, c.width, c.height);
  for (let z = 0; z < l.h; z++)
    for (let x = 0; x < l.w; x++) {
      const ch = l.rows[z][x];
      if (ch === '#') continue;
      const h = heightAt(l, x, z);
      let col: string;
      if ('ABC'.includes(ch)) col = 'rgba(255,170,80,0.85)';
      else if (ch === 'a') col = 'rgba(255,90,110,0.55)';
      else if (ch === 'd') col = 'rgba(74,215,255,0.55)';
      else if ('kKp'.includes(ch)) col = 'rgba(30,30,36,0.9)';
      else if ('|-='.includes(ch)) col = 'rgba(240,230,140,0.9)';
      else if (ch === 'D') col = 'rgba(255,80,255,0.9)';
      else if ('TtUu'.includes(ch)) col = 'rgba(60,255,200,0.95)';
      else if (ch === 'O') col = 'rgba(255,130,255,0.9)';
      else {
        const k = 0.55 + h * 0.12;
        col = `rgba(${Math.min(255, tint[0] * k)},${Math.min(255, tint[1] * k)},${Math.min(255, tint[2] * k)},0.82)`;
      }
      ctx.fillStyle = col;
      ctx.fillRect(x * px, z * px, px, px);
    }
  // outline walls
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = Math.max(1, px / 6);
  ctx.beginPath();
  for (let z = 0; z < l.h; z++)
    for (let x = 0; x < l.w; x++) {
      if (l.rows[z][x] === '#') continue;
      if (l.rows[z - 1]?.[x] === '#') { ctx.moveTo(x * px, z * px); ctx.lineTo((x + 1) * px, z * px); }
      if (l.rows[z + 1]?.[x] === '#') { ctx.moveTo(x * px, (z + 1) * px); ctx.lineTo((x + 1) * px, (z + 1) * px); }
      if (l.rows[z]?.[x - 1] === '#') { ctx.moveTo(x * px, z * px); ctx.lineTo(x * px, (z + 1) * px); }
      if (l.rows[z]?.[x + 1] === '#') { ctx.moveTo((x + 1) * px, z * px); ctx.lineTo((x + 1) * px, (z + 1) * px); }
    }
  ctx.stroke();
  if (labels) {
    for (const s of ['A', 'B', 'C']) {
      let sx = 0, sz = 0, n = 0;
      for (let z = 0; z < l.h; z++) for (let x = 0; x < l.w; x++) if (l.rows[z][x] === s) { sx += x; sz += z; n++; }
      if (!n) continue;
      ctx.font = `900 ${px * 3}px Segoe UI, sans-serif`;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 6;
      ctx.fillText(s, (sx / n + 0.5) * px, (sz / n + 0.5) * px);
      ctx.shadowBlur = 0;
    }
  }
  cache.set(key, c);
  return c;
}
