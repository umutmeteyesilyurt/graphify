import * as THREE from 'three';
import type { App, Screen } from '../core/App';
import { MapKit } from '../maps/MapKit';
import { World } from '../maps/World';
import { Sim } from '../core/Sim';
import { Combatant } from '../core/Combatant';
import { AGENTS, ROLE_ICON, agent, type AbilityDef, type AgentDef } from '../agents/AgentDefs';
import { ROLE_LABEL } from '../core/types';
import { stdMat, glowMat } from '../render/Materials';
import { castAbility, fillAllCharges, ABILITY_IMPL } from '../agents/AbilitySystem';
import { iconSvg } from './AbilityBar';
import { CharacterModel } from '../agents/CharacterModel';
import { weapon } from '../weapons/WeaponDefs';
import { Gun } from '../weapons/Gun';
import { Settings } from '../core/Settings';
import { damp } from '../core/math';
import { stepMovement } from '../player/Movement';

export interface AgentSelectOpts {
  mode: 'pick' | 'browse';
  title?: string;
  onPick?: (agentId: string) => void;
  onBack?: () => void;
  timer?: number; // seconds to lock in (pick mode)
}

const portraitCache = new Map<string, string>();

/** Portrait studio shared by the async (boot) and sync (fallback) paths. */
function portraitStudio(app: App, size: number) {
  const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4, colorSpace: THREE.SRGBColorSpace });
  const scene = new THREE.Scene();
  scene.background = null;
  const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 10);
  const key = new THREE.DirectionalLight(0xffffff, 3);
  key.position.set(1, 2, 2);
  const rim = new THREE.DirectionalLight(0xaaccff, 2.5);
  rim.position.set(-2, 1, -2);
  scene.add(key, rim, new THREE.HemisphereLight(0xdde8ff, 0x302820, 1.2));
  scene.environment = app.renderer.scene.environment;
  const gl = app.renderer.gl;
  /** Render one agent into the target; returns a cleanup function. */
  const shoot = (a: AgentDef) => {
    const m = new CharacterModel(a.look);
    m.setPose(new THREE.Vector3(), Math.PI, 1, { speed: 0, moveYaw: 0, grounded: true, crouch: false, pitch: 0, firing: false, planting: false, alive: true, walking: false });
    scene.add(m.root);
    m.root.updateMatrixWorld(true);
    const head = m.headWorld;
    cam.position.set(head.x + 0.25, head.y + 0.02, head.z + 1.05);
    cam.lookAt(head.x, head.y - 0.06, head.z);
    const prev = gl.getRenderTarget();
    gl.setRenderTarget(rt);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    gl.render(scene, cam);
    gl.setRenderTarget(prev);
    return () => {
      scene.remove(m.root);
      m.dispose();
    };
  };
  const toUrl = (buf: Uint8Array) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(buf.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL();
  };
  return { rt, shoot, toUrl };
}

/**
 * Renders head-and-shoulders portraits of every agent into data URLs once, at boot.
 * Uses asynchronous (PBO + fence) read-back so the GPU never stalls.
 */
export async function preparePortraits(app: App): Promise<void> {
  if (portraitCache.size === AGENTS.length) return;
  const size = 160;
  const st = portraitStudio(app, size);
  const buf = new Uint8Array(size * size * 4);
  for (const a of AGENTS) {
    const done = st.shoot(a);
    await app.renderer.gl.readRenderTargetPixelsAsync(st.rt, 0, 0, size, size, buf);
    portraitCache.set(a.id, st.toUrl(buf));
    done();
  }
  st.rt.dispose();
}

/** Synchronous fallback (only if a screen needs portraits before boot finished preparing them). */
export function renderPortraits(app: App): void {
  if (portraitCache.size === AGENTS.length) return;
  const size = 160;
  const st = portraitStudio(app, size);
  const buf = new Uint8Array(size * size * 4);
  for (const a of AGENTS) {
    if (portraitCache.has(a.id)) continue;
    const done = st.shoot(a);
    app.renderer.gl.readRenderTargetPixels(st.rt, 0, 0, size, size, buf);
    portraitCache.set(a.id, st.toUrl(buf));
    done();
  }
  st.rt.dispose();
}

export function portrait(id: string): string {
  return portraitCache.get(id) ?? '';
}

/** Build the small studio stage used for previews and live ability demos. */
function buildStage() {
  const k = new MapKit();
  const floor = stdMat({ tex: 'hexPanel', repeat: 3, color: 0x1a2230, metalness: 0.6, roughness: 1, emissive: 0x2a6cff, emissiveIntensity: 0.25, useEmissiveMap: true });
  const wall = stdMat({ tex: 'scifi', repeat: 4, color: 0x202838, metalness: 0.5, roughness: 1 });
  const ped = stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x3a4456, metalness: 0.8, roughness: 1 });
  k.box(floor, 'metal', 0, -0.25, -4, 40, 0.5, 40);
  k.box(wall, 'metal', 0, 4, -16, 40, 8, 1);
  k.box(wall, 'metal', -14, 4, -4, 1, 8, 30);
  k.box(wall, 'metal', 14, 4, -4, 1, 8, 30);
  k.cylinder(ped, 'metal', 0, 0.12, 0, 1.3, 0.24, 40);
  k.decoBox(glowMat(0x3dffb0, 3), 0, 0.245, 0, 2.5, 0.01, 0.04);
  // demo props: cover wall + boxes
  k.box(wall, 'metal', 5, 1.2, -9, 4, 2.4, 0.3);
  k.box(ped, 'metal', -4, 0.5, -10, 1, 1, 1);
  for (let i = 0; i < 6; i++) k.decoBox(glowMat(0x57d6ff, 2.5), -12 + i * 4.8, 7.5, -15.45, 2.4, 0.08, 0.05);
  return k.build();
}

/** Agent selection / gallery with 3D preview, bios and live ability demos. */
export class AgentSelectScreen implements Screen {
  private app!: App;
  private sim!: Sim;
  private o: AgentSelectOpts;
  private el!: HTMLDivElement;
  private selected = 0;
  private hero: Combatant | null = null;
  private dummy: Combatant | null = null;
  private ally: Combatant | null = null;
  private dragYaw = 0;
  private dragging = false;
  private lastX = 0;
  private camPos = new THREE.Vector3(0, 1.45, 3.6);
  private camLook = new THREE.Vector3(0, 1.1, 0);
  private demo: { ab: AbilityDef; t: number } | null = null;
  private rimLight: THREE.PointLight;
  private timeLeft = 0;
  private locked = false;

  constructor(o: AgentSelectOpts) {
    this.o = o;
    this.rimLight = new THREE.PointLight(0xffffff, 0, 12, 1.5);
  }

  enter(app: App) {
    this.app = app;
    const r = app.renderer;
    const stage = buildStage();
    r.scene.add(stage.visual);
    r.setLighting({
      sky: { top: 0x05070c, horizon: 0x101828, bottom: 0x05070c, sunDir: new THREE.Vector3(0.3, 0.9, 0.6), sunColor: 0xffffff, sunSize: 0, stars: 0.3, clouds: 0, cloudColor: 0xffffff },
      sunIntensity: 2.2, hemiSky: 0x9fb8ff, hemiGround: 0x202020, hemiIntensity: 0.5, envIntensity: 0.7, fogColor: 0x070a10, fogDensity: 0.02, exposure: 1.05,
      grade: { contrast: 1.1, saturation: 1.12, bloom: 0.75, bloomThreshold: 0.7, vignette: 0.45 },
    });
    this.rimLight.position.set(-1.5, 2.5, -1.5);
    r.scene.add(this.rimLight);
    this.sim = new Sim(app, new World(stage.collision), stage.visual);
    renderPortraits(app);
    this.selected = Math.max(0, AGENTS.findIndex((a) => a.id === Settings.data.lastAgent));
    this.timeLeft = this.o.timer ?? 0;
    this.buildUI();
    this.showAgent(this.selected);
    app.input.exitLock();
    app.renderer.gl.domElement.addEventListener('mousedown', this.onDown);
    window.addEventListener('mouseup', this.onUp);
    window.addEventListener('mousemove', this.onMove);
  }

  exit() {
    this.sim.dispose();
    this.app.renderer.scene.remove(this.rimLight);
    this.el.remove();
    this.app.renderer.gl.domElement.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mouseup', this.onUp);
    window.removeEventListener('mousemove', this.onMove);
  }

  private onDown = (e: MouseEvent) => {
    this.dragging = true;
    this.lastX = e.clientX;
  };
  private onUp = () => (this.dragging = false);
  private onMove = (e: MouseEvent) => {
    if (!this.dragging || this.demo) return;
    this.dragYaw += (e.clientX - this.lastX) * 0.01;
    this.lastX = e.clientX;
  };

  private buildUI() {
    this.el = document.createElement('div');
    this.el.className = 'agent-select';
    const grid = AGENTS.map(
      (a, i) => `<button class="as-card" data-i="${i}" style="--c:${a.color}"><img src="${portrait(a.id)}" alt=""><span>${a.name}</span><svg viewBox="0 0 24 24" class="as-role"><path d="${ROLE_ICON[a.role]}"/></svg></button>`,
    ).join('');
    this.el.innerHTML = `
      <div class="as-top"><h2>${this.o.title ?? (this.o.mode === 'pick' ? 'AJANINI SEÇ' : 'AJANLAR')}</h2><div class="as-timer"></div>${this.o.onBack ? '<button class="as-back">← GERİ</button>' : ''}</div>
      <div class="as-grid">${grid}</div>
      <div class="as-info"></div>
      <div class="as-name"></div>
      ${this.o.mode === 'pick' ? '<button class="as-lock">KİLİTLE</button>' : ''}`;
    this.app.ui.appendChild(this.el);
    this.el.querySelectorAll<HTMLButtonElement>('.as-card').forEach((b) => {
      b.addEventListener('click', () => {
        if (this.locked) return;
        this.app.audio.play('ui_select', 0.5);
        this.showAgent(Number(b.dataset.i));
      });
      b.addEventListener('mouseenter', () => this.app.audio.play('ui_hover', 0.3));
    });
    this.el.querySelector('.as-back')?.addEventListener('click', () => {
      this.app.audio.play('ui_back', 0.5);
      this.o.onBack?.();
    });
    this.el.querySelector('.as-lock')?.addEventListener('click', () => this.lockIn());
  }

  private lockIn() {
    if (this.locked) return;
    this.locked = true;
    const a = AGENTS[this.selected];
    Settings.data.lastAgent = a.id;
    Settings.save();
    this.app.audio.play('ui_lockin', 0.7);
    this.app.audio.speak(a.quote, a.voicePitch, 1);
    this.el.classList.add('locked');
    setTimeout(() => this.o.onPick?.(a.id), 900);
  }

  private showAgent(i: number) {
    this.selected = i;
    const a = AGENTS[i];
    this.el.querySelectorAll('.as-card').forEach((b, j) => b.classList.toggle('on', j === i));
    const abil = a.abilities
      .map(
        (ab) => `<div class="as-ab" data-k="${ab.key}" style="--c:${ab.color}">
        <div class="as-ab-ic">${iconSvg(ab.icon)}<b>${ab.key}</b></div>
        <div class="as-ab-tx"><h4>${ab.name} <small>${ab.key === 'X' ? `ULTİ · ${ab.ultPoints} puan` : ab.key === 'E' ? 'İMZA · her raunt ücretsiz' : `${ab.cost} ₵ · en fazla ${ab.maxCharges}`}</small></h4><p>${ab.desc}</p></div>
        <button class="as-demo">▶ CANLI DEMO</button></div>`,
      )
      .join('');
    (this.el.querySelector('.as-info') as HTMLElement).innerHTML = `
      <div class="as-role-row" style="--c:${a.color}"><svg viewBox="0 0 24 24"><path d="${ROLE_ICON[a.role]}"/></svg><span>${ROLE_LABEL[a.role].toUpperCase()}</span><em>${a.origin}</em></div>
      <p class="as-bio">${a.bio}</p>
      <blockquote>“${a.quote}” <button class="as-voice" title="Repliği dinle">🔊</button></blockquote>
      <div class="as-abs">${abil}</div>`;
    (this.el.querySelector('.as-name') as HTMLElement).innerHTML = `<span style="color:${a.color}">${a.name}</span>`;
    this.el.style.setProperty('--agent', a.color);
    this.el.querySelectorAll<HTMLElement>('.as-ab').forEach((row) => {
      const key = row.dataset.k as AbilityDef['key'];
      row.querySelector('.as-demo')!.addEventListener('click', () => this.startDemo(a.abilities.find((x) => x.key === key)!));
      row.addEventListener('mouseenter', () => this.app.audio.play('ui_hover', 0.25));
    });
    this.el.querySelector('.as-voice')!.addEventListener('click', () => this.app.audio.speak(a.quote, a.voicePitch, 1));
    this.spawnHero(a);
    this.rimLight.color.set(a.color);
    this.rimLight.intensity = 25;
  }

  private spawnHero(a: AgentDef) {
    this.demo = null;
    this.sim.clearEntities();
    this.app.effects.clear();
    for (const c of [...this.sim.combatants]) this.sim.remove(c);
    const hero = new Combatant(a.name, 'atk', true, a.look);
    hero.agentId = a.id;
    hero.knifeStyle = a.knifeStyle;
    hero.pos.set(0, 0.24, 0);
    hero.yaw = Math.PI;
    hero.primary = new Gun(weapon(a.role === 'sentinel' ? 'widow' : a.role === 'duelist' ? 'breeze' : a.role === 'controller' ? 'falcon' : 'bolt'));
    hero.slot = 'primary';
    this.sim.add(hero);
    hero.model.setWeapon(hero.primary.def);
    fillAllCharges(hero);
    this.hero = hero;
    this.dragYaw = 0;
    this.camPos.set(-0.35, 1.25, 4.3);
    this.camLook.set(-0.35, 1.05, 0);
    this.app.audio.play('equip', 0.3);
  }

  private resetDemoActors() {
    for (const c of [this.dummy, this.ally]) if (c) this.sim.remove(c);
    this.dummy = this.ally = null;
    const d = new Combatant('Hedef', 'def', true, { ...agent('demir').look, primary: '#5a3a3a', secondary: '#2a2020', accent: '#ff4d6a', headgear: 'visor' });
    d.pos.set(1.5, 0, -9.5);
    d.yaw = 0;
    d.isDummy = true;
    d.primary = new Gun(weapon('hornet'));
    d.slot = 'primary';
    this.sim.add(d);
    d.model.setWeapon(d.primary.def);
    this.dummy = d;
  }

  private startDemo(ab: AbilityDef) {
    const hero = this.hero;
    if (!hero) return;
    this.app.audio.play('ui_click', 0.5);
    this.sim.clearEntities();
    this.app.effects.clear();
    this.resetDemoActors();
    fillAllCharges(hero);
    hero.pos.set(0, 0.24, 0);
    hero.vel.set(0, 0, 0);
    hero.hp = ab.id === 'emberHeal' || ab.id === 'adrenaline' || ab.id === 'healingSpring' ? 40 : 100;
    hero.armor = 0;
    hero.yaw = 0; // face the demo area (-z)
    hero.pitch = -0.08;
    if (ab.id === 'rebirth') {
      const al = new Combatant('Takım Arkadaşı', 'atk', true, agent('kora').look);
      al.pos.set(-1.5, 0, -4);
      this.sim.add(al);
      al.hp = 0;
      this.sim.kill(al, null, 'demo', false, false);
      this.ally = al;
    }
    this.demo = { ab, t: 0 };
    this.camPos.set(3.2, 2.4, 3.8);
    this.camLook.set(0.5, 1.0, -5);
    // cast after a short wind-up
    this.sim.schedule(0.5, () => this.castDemo(ab));
  }

  private castDemo(ab: AbilityDef) {
    const hero = this.hero;
    const d = this.dummy;
    if (!hero || !d) return;
    const eye = hero.eye(new THREE.Vector3());
    const targetPt = d.chestPos(new THREE.Vector3());
    let dir = targetPt.clone().sub(eye).normalize();
    const impl = ABILITY_IMPL[ab.id];
    const aim: Parameters<typeof castAbility>[3] = { origin: eye, dir };
    if (ab.targeting === 'map') aim.points = [d.pos.clone().add(new THREE.Vector3(-1, 0, 2))];
    if (ab.targeting === 'place') {
      const ground = d.pos.clone().add(new THREE.Vector3(-1.5, 0, 4));
      if (ab.id === 'laserWire' || ab.id === 'watcherCam') {
        aim.dir = new THREE.Vector3(5, 1.2, -8.85).sub(eye).normalize();
        if (ab.id === 'laserWire') {
          // aim at the side wall so the wire spans the corridor
          aim.dir = new THREE.Vector3(-13.4, 0.8, -6).sub(eye).normalize();
        }
      } else if (ab.id === 'stormWall') {
        aim.dir = new THREE.Vector3(-0.3, 0, -1).normalize();
      } else aim.dir = ground.sub(eye).normalize();
    }
    if (ab.id === 'echoArrow') aim.dir = new THREE.Vector3(5, 2.2, -8.85).sub(eye).normalize();
    if (ab.id === 'healingSpring' || ab.id === 'rebirth') aim.target = ab.id === 'rebirth' ? this.ally : hero;
    if (ab.id === 'shadowStep' || ab.id === 'lightDash' || ab.id === 'iceSlide') {
      dir = new THREE.Vector3(0, -0.15, -1).normalize();
      aim.dir = dir;
    }
    hero.yaw = Math.atan2(-aim.dir.x, -aim.dir.z);
    hero.pitch = Math.asin(Math.max(-1, Math.min(1, aim.dir.y)));
    castAbility(this.sim, hero, ab.key, aim);
    void impl;
  }

  update(dt: number) {
    const r = this.app.renderer;
    if (this.o.mode === 'pick' && this.o.timer && !this.locked) {
      this.timeLeft -= dt;
      const t = this.el.querySelector('.as-timer') as HTMLElement;
      t.textContent = String(Math.max(0, Math.ceil(this.timeLeft)));
      if (this.timeLeft <= 0) this.lockIn();
    }
    if (this.hero) {
      if (!this.demo) {
        this.hero.yaw = Math.PI + this.dragYaw + Math.sin(this.sim.time * 0.4) * 0.15;
        this.hero.pitch = 0;
      }
      // hero stays upright on pedestal; dummy faces hero
      if (this.dummy) this.dummy.yaw = Math.atan2(-(this.hero.pos.x - this.dummy.pos.x), -(this.hero.pos.z - this.dummy.pos.z));
    }
    if (this.demo) {
      this.demo.t += dt;
      if (this.demo.t > (this.demo.ab.key === 'X' ? 6 : 4.5)) {
        const a = AGENTS[this.selected];
        this.spawnHero(a);
      }
    }
    if (this.demo && this.hero) stepMovement(this.hero, { wish: new THREE.Vector3(), jump: false, crouch: this.hero.status.slide > 0, walk: false }, this.sim.world, dt);
    for (const c of this.sim.combatants) if (c.isDummy) stepMovement(c, { wish: new THREE.Vector3(), jump: false, crouch: false, walk: false }, this.sim.world, dt);
    this.sim.update(dt);
    const cam = r.camera;
    cam.position.x = damp(cam.position.x, this.camPos.x, 4, dt);
    cam.position.y = damp(cam.position.y, this.camPos.y, 4, dt);
    cam.position.z = damp(cam.position.z, this.camPos.z, 4, dt);
    const look = new THREE.Vector3().copy(this.camLook);
    cam.lookAt(look);
    cam.updateMatrixWorld();
    r.setFov(this.demo ? 80 : 64);
    this.app.audio.updateListener(cam.position, new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), new THREE.Vector3(0, 1, 0));
  }
}
