import * as THREE from 'three';
import type { App } from '../core/App';
import type { Sim } from '../core/Sim';

export interface TacticalMapOpts {
  title: string;
  hint: string;
  maxPoints: number;
  range: number; // max distance from caster
  origin: THREE.Vector3;
  radius: number; // visual radius of each marker (m)
  color: string;
  onConfirm: (points: THREE.Vector3[]) => void;
  onCancel: () => void;
}

/**
 * Bird's-eye tactical view (orthographic render of the real map) used by
 * controllers to choose where to drop smokes / map-targeted ultimates.
 */
export class TacticalMap {
  private app: App;
  private sim: Sim;
  private cam: THREE.OrthographicCamera;
  private el: HTMLDivElement;
  private markers: HTMLDivElement;
  private points: THREE.Vector3[] = [];
  private o: TacticalMapOpts;
  private cursor: HTMLDivElement;
  private rangeRing: HTMLDivElement;
  private hidden: THREE.Object3D[] = [];
  active = true;

  constructor(app: App, sim: Sim, o: TacticalMapOpts) {
    this.app = app;
    this.sim = sim;
    this.o = o;
    const b = sim.world.bounds;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const w = b.max.x - b.min.x, d = b.max.z - b.min.z;
    const aspect = window.innerWidth / window.innerHeight;
    const half = Math.max(w / aspect, d) / 2 + 4;
    this.cam = new THREE.OrthographicCamera(-half * aspect, half * aspect, half, -half, 1, 400);
    this.cam.position.set(cx, b.max.y + 120, cz);
    this.cam.up.set(0, 0, -1);
    this.cam.lookAt(cx, 0, cz);
    this.cam.updateMatrixWorld();
    // hide roofs so the layout is readable
    sim.levelRoot.traverse((obj) => {
      if (obj.userData.roof && obj.visible) {
        obj.visible = false;
        this.hidden.push(obj);
      }
    });
    app.renderer.setViewCamera(this.cam);
    app.input.exitLock();
    this.el = document.createElement('div');
    this.el.className = 'tacmap';
    this.el.innerHTML = `<div class="tm-head"><b>${o.title}</b><span>${o.hint}</span></div>
      <div class="tm-markers"></div><div class="tm-range"></div><div class="tm-cursor"></div>
      <div class="tm-foot"><span class="tm-count"></span><button class="tm-ok">ONAYLA (Enter)</button><button class="tm-cancel">İPTAL (Esc)</button></div>`;
    app.ui.appendChild(this.el);
    this.markers = this.el.querySelector('.tm-markers')!;
    this.cursor = this.el.querySelector('.tm-cursor')!;
    this.rangeRing = this.el.querySelector('.tm-range')!;
    this.el.addEventListener('mousemove', this.onMove);
    this.el.addEventListener('mousedown', this.onDown);
    this.el.querySelector('.tm-ok')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.confirm();
    });
    this.el.querySelector('.tm-cancel')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cancel();
    });
    window.addEventListener('keydown', this.onKey);
    this.refresh();
  }

  private worldToScreen(p: THREE.Vector3) {
    const v = p.clone().project(this.cam);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  private pxPerMeter() {
    return window.innerHeight / (this.cam.top - this.cam.bottom);
  }

  private screenToWorld(x: number, y: number): THREE.Vector3 | null {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.cam);
    const h = this.sim.world.raycast(ray.ray.origin, ray.ray.direction, 600);
    return h ? h.point : null;
  }

  private onMove = (e: MouseEvent) => {
    this.cursor.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    const p = this.screenToWorld(e.clientX, e.clientY);
    const ok = !!p && p.distanceTo(this.o.origin) <= this.o.range;
    this.cursor.classList.toggle('bad', !ok);
  };

  private onDown = (e: MouseEvent) => {
    if ((e.target as HTMLElement).tagName === 'BUTTON') return;
    if (e.button === 2) {
      if (this.points.length) this.points.pop();
      else this.cancel();
      this.refresh();
      return;
    }
    const p = this.screenToWorld(e.clientX, e.clientY);
    if (!p || p.distanceTo(this.o.origin) > this.o.range) {
      this.app.audio.play('ui_error', 0.5);
      return;
    }
    if (this.points.length >= this.o.maxPoints) this.points.shift();
    this.points.push(p);
    this.app.audio.play('ui_click', 0.5);
    this.refresh();
    if (this.o.maxPoints === 1) this.confirm();
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'Enter' || e.code === 'Space') this.confirm();
    else if (e.code === 'Escape') this.cancel();
  };

  private refresh() {
    const ppm = this.pxPerMeter();
    const o = this.worldToScreen(this.o.origin);
    const r = this.o.range * ppm;
    this.rangeRing.style.cssText = `left:${o.x - r}px;top:${o.y - r}px;width:${r * 2}px;height:${r * 2}px`;
    this.markers.innerHTML = '';
    const mk = (p: THREE.Vector3, cls: string, size: number, label = '') => {
      const s = this.worldToScreen(p);
      const d = document.createElement('div');
      d.className = 'tm-mark ' + cls;
      d.style.cssText = `left:${s.x - size / 2}px;top:${s.y - size / 2}px;width:${size}px;height:${size}px;--c:${this.o.color}`;
      d.textContent = label;
      this.markers.appendChild(d);
    };
    // allies & self
    for (const c of this.sim.combatants) {
      if (!c.alive || !this.sim.player || c.team !== this.sim.player.team) continue;
      mk(c.pos, c === this.sim.player ? 'me' : 'ally', 12);
    }
    this.points.forEach((p, i) => mk(p, 'pt', this.o.radius * 2 * ppm, String(i + 1)));
    (this.el.querySelector('.tm-count') as HTMLElement).textContent = `${this.points.length} / ${this.o.maxPoints} nokta`;
  }

  confirm() {
    if (!this.active) return;
    if (!this.points.length) {
      this.cancel();
      return;
    }
    const pts = this.points.slice();
    this.close();
    this.o.onConfirm(pts);
  }

  cancel() {
    if (!this.active) return;
    this.close();
    this.o.onCancel();
  }

  private close() {
    this.active = false;
    this.app.renderer.setViewCamera(null);
    for (const h of this.hidden) h.visible = true;
    window.removeEventListener('keydown', this.onKey);
    this.el.remove();
    this.app.input.requestLock();
  }
}
