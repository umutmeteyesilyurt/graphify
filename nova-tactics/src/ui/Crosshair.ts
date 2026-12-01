import { Settings, type CrosshairSettings } from '../core/Settings';

/** Draws a crosshair with the user's settings. `extraGap` adds dynamic spread (px). */
export function drawCrosshair(ctx: CanvasRenderingContext2D, cs: CrosshairSettings, w: number, h: number, extraGap = 0, scale = 1) {
  ctx.clearRect(0, 0, w, h);
  const cx = Math.round(w / 2), cy = Math.round(h / 2);
  const t = Math.max(1, Math.round(cs.thickness * scale));
  const len = Math.round(cs.length * scale);
  const gap = Math.round((cs.gap + (cs.dynamic ? extraGap : 0)) * scale);
  const ot = Math.round(cs.outlineThickness * scale);
  const rect = (x: number, y: number, rw: number, rh: number) => {
    if (cs.outline && ot > 0) {
      ctx.fillStyle = `rgba(0,0,0,${cs.outlineOpacity})`;
      ctx.fillRect(x - ot, y - ot, rw + ot * 2, rh + ot * 2);
    }
  };
  const fill = (x: number, y: number, rw: number, rh: number) => {
    ctx.fillStyle = cs.color;
    ctx.globalAlpha = cs.opacity;
    ctx.fillRect(x, y, rw, rh);
    ctx.globalAlpha = 1;
  };
  const shapes: Array<[number, number, number, number]> = [];
  if (cs.innerLines && len > 0) {
    const o = Math.floor(t / 2);
    shapes.push([cx - gap - len, cy - o, len, t]);
    shapes.push([cx + gap + (t % 2 ? 1 : 0), cy - o, len, t]);
    shapes.push([cx - o, cy - gap - len, t, len]);
    shapes.push([cx - o, cy + gap + (t % 2 ? 1 : 0), t, len]);
  }
  if (cs.dot) {
    const d = Math.max(1, Math.round(cs.dotSize * scale));
    shapes.push([cx - Math.floor(d / 2), cy - Math.floor(d / 2), d, d]);
  }
  for (const s of shapes) rect(...s);
  for (const s of shapes) fill(...s);
}

/** HUD crosshair element (canvas centred on screen) with hit-marker overlay. */
export class Crosshair {
  el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hit: HTMLDivElement;
  private hitT = 0;
  private lastGap = -1;
  private dirty = true;
  visible = true;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('canvas');
    this.el.width = 160;
    this.el.height = 160;
    this.el.className = 'crosshair passthrough';
    this.ctx = this.el.getContext('2d')!;
    parent.appendChild(this.el);
    this.hit = document.createElement('div');
    this.hit.className = 'hitmarker passthrough';
    this.hit.innerHTML = '<i></i><i></i><i></i><i></i>';
    parent.appendChild(this.hit);
    Settings.onChange(() => (this.dirty = true));
  }

  showHit(head: boolean, kill: boolean) {
    if (!Settings.p.hitMarkers) return;
    this.hitT = kill ? 0.45 : 0.22;
    this.hit.classList.toggle('head', head);
    this.hit.classList.toggle('kill', kill);
    this.hit.style.opacity = '1';
  }

  update(dt: number, spreadDeg: number, fovDeg: number) {
    this.el.style.display = this.visible ? 'block' : 'none';
    // convert spread angle to pixels at current fov
    const px = (Math.tan((spreadDeg * Math.PI) / 180) / Math.tan((fovDeg * Math.PI) / 360)) * (window.innerHeight / 2);
    const gap = Math.min(40, Math.round(px * 0.6));
    if (this.dirty || gap !== this.lastGap) {
      drawCrosshair(this.ctx, Settings.c, 160, 160, gap);
      this.lastGap = gap;
      this.dirty = false;
    }
    if (this.hitT > 0) {
      this.hitT -= dt;
      if (this.hitT <= 0) this.hit.style.opacity = '0';
    }
  }

  dispose() {
    this.el.remove();
    this.hit.remove();
  }
}
