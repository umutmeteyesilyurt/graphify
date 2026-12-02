import * as THREE from 'three';
import type { Match } from '../core/Match';
import type { Combatant } from '../core/Combatant';
import { CELL } from '../maps/MapBuilder';
import { mapCanvas } from './MapPreview';
import { agent } from '../agents/AgentDefs';
import { Settings } from '../core/Settings';

/**
 * Minimap (corner, zoomed, optionally rotating) and full tactical map (M key).
 * Shows teammates, enemies currently spotted by the team, the spike and sites.
 */
export class Minimap {
  private match: Match;
  private me: Combatant;
  el: HTMLCanvasElement;
  big: HTMLDivElement;
  private bigCanvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement;
  private spotted = new Map<number, number>(); // enemy id -> time last spotted
  private spotT = 0;
  private px = 8;

  constructor(parent: HTMLElement, match: Match, me: Combatant) {
    this.match = match;
    this.me = me;
    this.bg = mapCanvas(match.rt.map.layout, this.px, true);
    this.el = document.createElement('canvas');
    this.el.width = this.el.height = 230;
    this.el.className = 'minimap passthrough';
    this.ctx = this.el.getContext('2d')!;
    this.big = document.createElement('div');
    this.big.className = 'bigmap passthrough';
    this.bigCanvas = document.createElement('canvas');
    this.bigCanvas.width = this.bg.width;
    this.bigCanvas.height = this.bg.height;
    this.big.innerHTML = `<h3>${match.rt.map.name}</h3>`;
    this.big.appendChild(this.bigCanvas);
    this.bctx = this.bigCanvas.getContext('2d')!;
    parent.append(this.el, this.big);
  }

  /** World → background canvas pixel. */
  private toPx(p: THREE.Vector3): [number, number] {
    const map = this.match.rt.map;
    const ox = (-map.w * CELL) / 2, oz = (-map.h * CELL) / 2;
    return [((p.x - ox) / CELL) * this.px, ((p.z - oz) / CELL) * this.px];
  }

  private updateSpotted(dt: number) {
    this.spotT -= dt;
    if (this.spotT > 0) return;
    this.spotT = 0.2;
    const sim = this.match.rt.sim;
    const now = sim.time;
    const allies = this.match.all.filter((c) => c.squad === this.me.squad && c.alive);
    for (const e of this.match.all) {
      if (e.squad === this.me.squad || !e.alive) continue;
      if (e.status.revealed > 0) {
        this.spotted.set(e.id, now);
        continue;
      }
      const chest = e.chestPos(new THREE.Vector3());
      for (const a of allies) {
        const eye = a.eye(new THREE.Vector3());
        if (eye.distanceTo(chest) > 60) continue;
        const fwd = a.forward(new THREE.Vector3()).setY(0).normalize();
        const to = chest.clone().sub(eye).setY(0).normalize();
        if (fwd.dot(to) < 0.2) continue;
        if (sim.canSee(eye, chest)) {
          this.spotted.set(e.id, now);
          break;
        }
      }
    }
  }

  private drawSymbols(ctx: CanvasRenderingContext2D, scale: number, rotateYaw: number | null) {
    const sim = this.match.rt.sim;
    const now = sim.time;
    const dot = (p: THREE.Vector3, color: string, r: number, yaw?: number, ring = false) => {
      const [x, y] = this.toPx(p);
      ctx.save();
      ctx.translate(x, y);
      if (yaw !== undefined) {
        ctx.rotate(-yaw);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r * 4.2, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
        ctx.fill();
      }
      if (rotateYaw !== null) ctx.rotate(0);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5 / scale;
      ctx.beginPath();
      if (yaw !== undefined) {
        ctx.moveTo(0, -r * 1.5);
        ctx.lineTo(r, r);
        ctx.lineTo(-r, r);
        ctx.closePath();
      } else ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (ring) {
        ctx.strokeStyle = '#fff';
        ctx.beginPath();
        ctx.arc(0, 0, r + 2.5 / scale, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    };
    const r = 4.5 / scale;
    // spike
    const sp = this.match.spike;
    if (sp.state === 'planted' || sp.state === 'dropped' || (sp.carrier && sp.carrier.squad === this.me.squad)) {
      const pos = sp.state === 'carried' && sp.carrier ? sp.carrier.pos : sp.pos;
      const [x, y] = this.toPx(pos);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      const blink = sp.state === 'planted' && Math.sin(now * 8) > 0;
      ctx.fillStyle = blink ? '#ff3355' : '#ffb347';
      ctx.fillRect(-r * 1.4, -r * 1.4, r * 2.8, r * 2.8);
      ctx.restore();
    }
    for (const c of this.match.all) {
      if (!c.alive) {
        if (c.squad === this.me.squad) {
          const [x, y] = this.toPx(c.pos);
          ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          ctx.lineWidth = 2 / scale;
          ctx.beginPath();
          ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
          ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
          ctx.stroke();
        }
        continue;
      }
      if (c.squad === this.me.squad) {
        dot(c.pos, c === this.me ? '#ffffff' : agent(c.agentId).color, c === this.me ? r * 1.3 : r, c.yaw, c === this.me);
      } else {
        const t = this.spotted.get(c.id);
        if (t !== undefined && now - t < 1.2) dot(c.pos, '#ff3d55', r, c.yaw);
        else if (t !== undefined && now - t < 4) {
          const [x, y] = this.toPx(c.pos);
          ctx.fillStyle = 'rgba(255,61,85,0.35)';
          ctx.font = `${14 / scale}px sans-serif`;
          ctx.fillText('?', x - 3 / scale, y + 4 / scale);
        }
      }
    }
  }

  update(dt: number, showBig: boolean) {
    this.updateSpotted(dt);
    const ctx = this.ctx;
    const W = this.el.width;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(6,10,16,0.75)';
    ctx.fillRect(0, 0, W, W);
    const zoom = 1.25;
    const [mx, my] = this.toPx(this.me.alive ? this.me.pos : this.match.rt.map.spawns[this.me.team][0]);
    const rotate = Settings.p.showMinimapRotate;
    ctx.translate(W / 2, W / 2);
    if (rotate) ctx.rotate(this.me.yaw);
    ctx.scale(zoom, zoom);
    ctx.translate(-mx, -my);
    ctx.drawImage(this.bg, 0, 0);
    this.drawSymbols(ctx, zoom, rotate ? this.me.yaw : null);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();
    // north marker
    if (rotate) {
      ctx.save();
      ctx.translate(W / 2, W / 2);
      ctx.rotate(this.me.yaw);
      ctx.fillStyle = '#ffb347';
      ctx.font = '700 12px Segoe UI';
      ctx.textAlign = 'center';
      ctx.fillText('K', 0, -W / 2 + 14);
      ctx.restore();
    }
    this.big.style.display = showBig ? 'flex' : 'none';
    if (showBig) {
      const b = this.bctx;
      b.clearRect(0, 0, this.bigCanvas.width, this.bigCanvas.height);
      b.drawImage(this.bg, 0, 0);
      this.drawSymbols(b, 1, null);
    }
  }

  dispose() {
    this.el.remove();
    this.big.remove();
  }
}
