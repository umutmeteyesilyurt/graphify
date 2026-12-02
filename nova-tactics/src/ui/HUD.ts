import * as THREE from 'three';
import type { App } from '../core/App';
import type { PlayerController } from '../player/PlayerController';
import { Crosshair } from './Crosshair';
import { DamageNumbers } from './DamageNumbers';
import { ScopeOverlay } from './ScopeOverlay';
import { AbilityBar } from './AbilityBar';
import { Settings } from '../core/Settings';

/**
 * In-game heads-up display. Core widgets: health, armor, ammo, abilities,
 * crosshair, scope, damage numbers, prompts and toasts. Match-specific widgets
 * (timer, score, minimap, kill feed) are attached by the match HUD.
 */
export class HUD {
  app: App;
  root: HTMLDivElement;
  cross: Crosshair;
  dmg: DamageNumbers;
  scope: ScopeOverlay;
  abilities: AbilityBar;
  private vitals: HTMLDivElement;
  private ammo: HTMLDivElement;
  private prompt: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private toastT = 0;
  private progress: HTMLDivElement;
  private fps: HTMLDivElement;
  private last = '';
  private hitDir: HTMLDivElement;

  constructor(app: App) {
    this.app = app;
    this.root = document.createElement('div');
    this.root.className = 'hud passthrough';
    app.ui.appendChild(this.root);
    this.cross = new Crosshair(this.root);
    this.dmg = new DamageNumbers(this.root);
    this.scope = new ScopeOverlay(this.root);
    this.abilities = new AbilityBar(this.root);
    this.vitals = document.createElement('div');
    this.vitals.className = 'hud-vitals';
    this.ammo = document.createElement('div');
    this.ammo.className = 'hud-ammo';
    this.prompt = document.createElement('div');
    this.prompt.className = 'hud-prompt';
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast';
    this.progress = document.createElement('div');
    this.progress.className = 'hud-progress';
    this.progress.innerHTML = '<span></span><div><i></i></div>';
    this.fps = document.createElement('div');
    this.fps.className = 'hud-fps';
    this.hitDir = document.createElement('div');
    this.hitDir.className = 'hud-hitdir';
    this.root.append(this.vitals, this.ammo, this.prompt, this.toastEl, this.progress, this.fps, this.hitDir);
  }

  toast(text: string, seconds = 1.8) {
    this.toastEl.textContent = text;
    this.toastEl.style.opacity = '1';
    this.toastT = seconds;
  }

  setPrompt(text: string | null) {
    this.prompt.style.display = text ? 'block' : 'none';
    if (text) this.prompt.textContent = text;
  }

  /** Plant/defuse progress bar (null hides). */
  setProgress(label: string | null, t = 0, color = 'var(--accent)') {
    this.progress.style.display = label ? 'block' : 'none';
    if (!label) return;
    (this.progress.querySelector('span') as HTMLElement).textContent = label;
    const bar = this.progress.querySelector('i') as HTMLElement;
    bar.style.width = `${Math.round(Math.min(1, t) * 100)}%`;
    bar.style.background = color;
  }

  /** Damage direction indicator (world position of the attacker). */
  hitFrom(src: THREE.Vector3, pc: PlayerController) {
    const c = pc.c;
    const to = src.clone().sub(c.pos);
    const ang = Math.atan2(-to.x, -to.z) - c.yaw;
    const el = document.createElement('i');
    el.style.transform = `rotate(${-ang}rad)`;
    this.hitDir.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  update(dt: number, pc: PlayerController) {
    const c = pc.c;
    const r = this.app.renderer;
    this.cross.visible = !pc.scoped && c.alive && c.slot !== 'spike';
    this.cross.update(dt, pc.spreadNow, r.camera.fov);
    this.scope.set(pc.scoped, pc.zoomLevel);
    this.dmg.update(dt, r.camera);
    this.abilities.update(c);
    const g = c.gun;
    const key = `${Math.ceil(c.hp)}|${Math.ceil(c.armor)}|${g.def.id}|${g.ammo}|${g.reserve}|${c.slot}|${g.reloading}|${c.hasSpike}|${Math.round(g.spin * 10)}`;
    if (key !== this.last) {
      this.last = key;
      const hpPct = Math.max(0, Math.min(1, c.hp / c.maxHp));
      this.vitals.innerHTML = `
        <div class="hv-armor ${c.armor > 0 ? '' : 'none'}"><svg viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/></svg><b>${Math.ceil(c.armor)}</b></div>
        <div class="hv-hp ${c.hp < 30 ? 'low' : ''}"><b>${Math.ceil(c.hp)}</b><div class="hv-bar"><i style="width:${hpPct * 100}%"></i></div></div>`;
      const melee = g.isMelee;
      const spike = c.slot === 'spike';
      this.ammo.innerHTML = spike
        ? `<div class="ha-name">BOMBA</div><div class="ha-hint">Sitede sol tık basılı tut: kur</div>`
        : `<div class="ha-name">${g.def.name}${c.hasSpike ? ' <span class="ha-spike">◆ BOMBA</span>' : ''}</div>${melee ? '<div class="ha-count">∞</div>' : `<div class="ha-count ${g.ammo <= g.def.magSize * 0.25 ? 'low' : ''}">${g.reloading ? '<small>DOLDURULUYOR</small>' : g.ammo}<span>/ ${g.reserve}</span></div>`}${g.def.spinUp ? `<div class="ha-heat"><i style="width:${g.spin * 100}%"></i></div>` : ''}`;
    }
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.toastEl.style.opacity = '0';
    }
    this.fps.style.display = Settings.g.showFps ? 'block' : 'none';
    if (Settings.g.showFps) this.fps.textContent = `${Math.round(this.app.fps)} FPS · ${r.stats.calls} çizim`;
  }

  dispose() {
    this.cross.dispose();
    this.dmg.dispose();
    this.scope.dispose();
    this.abilities.dispose();
    this.root.remove();
  }
}
