import * as THREE from 'three';
import type { App, Screen } from '../core/App';
import { WEAPONS } from '../weapons/WeaponDefs';
import { CATEGORY_LABEL, type WeaponCategory, type WeaponDef } from '../weapons/types';
import { buildKnifeModel, buildWeaponModel, type WeaponModel } from '../weapons/WeaponModels';
import { SKINS } from '../weapons/Skins';
import { AGENTS, agent } from '../agents/AgentDefs';
import { Settings } from '../core/Settings';
import { stdMat, glowMat } from '../render/Materials';
import { weaponIconSvg } from './WeaponIcons';
import { damp } from '../core/math';

const CATS: WeaponCategory[] = ['sidearm', 'smg', 'shotgun', 'rifle', 'sniper', 'heavy'];

/** Armory: inspect every weapon in 3D, read its stats and pick one of the original skins. */
export class ArmoryScreen implements Screen {
  private app!: App;
  private el!: HTMLDivElement;
  private group = new THREE.Group();
  private pivot = new THREE.Group();
  private model: WeaponModel | null = null;
  private sel: WeaponDef = WEAPONS.find((w) => w.id === 'widow')!;
  private knifeAgent: string | null = null;
  private yaw = 0.6;
  private pitch = 0.1;
  private dist = 1.6;
  private auto = true;
  private dragging = false;
  private lx = 0;
  private ly = 0;
  private onBack: () => void;
  private light: THREE.PointLight;

  constructor(onBack: () => void) {
    this.onBack = onBack;
    this.light = new THREE.PointLight(0x57d6ff, 12, 8, 1.5);
  }

  enter(app: App) {
    this.app = app;
    const r = app.renderer;
    r.setLighting({
      sky: { top: 0x06080e, horizon: 0x141c2c, bottom: 0x06080e, sunDir: new THREE.Vector3(0.4, 0.9, 0.5), sunColor: 0xffffff, sunSize: 0, stars: 0.2, clouds: 0, cloudColor: 0 },
      sunIntensity: 2.4, hemiSky: 0xbfd0ff, hemiGround: 0x202024, hemiIntensity: 0.7, envIntensity: 1.1, fogColor: 0x070a10, fogDensity: 0.03, exposure: 1.1,
      grade: { contrast: 1.08, saturation: 1.1, bloom: 0.7, bloomThreshold: 0.75, vignette: 0.45 },
    });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.25, 48), stdMat({ tex: 'metalPanel', repeat: 1, color: 0x2a3140, metalness: 0.8, roughness: 1 }));
    ped.position.y = -0.55;
    ped.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.02, 8, 64), glowMat(0x57d6ff, 3));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.42;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 48), stdMat({ tex: 'gridFloor', repeat: 2, color: 0x1a2030 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.68;
    floor.receiveShadow = true;
    this.group.add(ped, ring, floor, this.pivot);
    this.light.position.set(-1.5, 1.2, 1.5);
    this.group.add(this.light);
    r.scene.add(this.group);
    this.el = document.createElement('div');
    this.el.className = 'armory';
    app.ui.appendChild(this.el);
    this.renderList();
    this.select(this.sel);
    app.input.exitLock();
    const cv = r.gl.domElement;
    cv.addEventListener('mousedown', this.onDown);
    window.addEventListener('mouseup', this.onUp);
    window.addEventListener('mousemove', this.onMove);
    cv.addEventListener('wheel', this.onWheel, { passive: true });
  }

  private onDown = (e: MouseEvent) => {
    this.dragging = true;
    this.auto = false;
    this.lx = e.clientX;
    this.ly = e.clientY;
  };
  private onUp = () => (this.dragging = false);
  private onMove = (e: MouseEvent) => {
    if (!this.dragging) return;
    this.yaw += (e.clientX - this.lx) * 0.01;
    this.pitch = Math.max(-0.8, Math.min(0.9, this.pitch + (e.clientY - this.ly) * 0.008));
    this.lx = e.clientX;
    this.ly = e.clientY;
  };
  private onWheel = (e: WheelEvent) => {
    this.dist = Math.max(0.6, Math.min(3, this.dist + Math.sign(e.deltaY) * 0.15));
  };

  private renderList() {
    const list = CATS.map((cat) => `<h4>${CATEGORY_LABEL[cat].toUpperCase()}</h4>${WEAPONS.filter((w) => w.category === cat).map((w) => `<button data-w="${w.id}" class="${w === this.sel && !this.knifeAgent ? 'on' : ''}"><span class="ai">${weaponIconSvg(w.id)}</span>${w.name}</button>`).join('')}`).join('');
    const knives = `<h4>BIÇAKLAR (ajanlara özel)</h4>${AGENTS.map((a) => `<button data-k="${a.id}" class="${this.knifeAgent === a.id ? 'on' : ''}" style="border-left:3px solid ${a.color}">${a.name}</button>`).join('')}`;
    const prevScroll = this.el.querySelector('.ar-list')?.scrollTop ?? 0;
    this.el.innerHTML = `<div class="ar-head"><h2>CEPHANELİK</h2><button class="ar-back">← GERİ</button></div><div class="ar-list">${list}${knives}</div><div class="ar-info"></div><div class="ar-hint">Sürükle: döndür · Tekerlek: yakınlaştır</div>`;
    (this.el.querySelector('.ar-list') as HTMLElement).scrollTop = prevScroll;
    this.el.querySelector('.ar-back')!.addEventListener('click', () => {
      this.app.audio.play('ui_back', 0.5);
      this.onBack();
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-w]').forEach((b) =>
      b.addEventListener('click', () => {
        this.app.audio.play('ui_click', 0.4);
        this.knifeAgent = null;
        this.sel = WEAPONS.find((w) => w.id === b.dataset.w)!;
        this.renderList();
        this.select(this.sel);
      }),
    );
    this.el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
      b.addEventListener('click', () => {
        this.app.audio.play('ui_click', 0.4);
        this.knifeAgent = b.dataset.k!;
        this.sel = WEAPONS.find((w) => w.id === 'knife')!;
        this.renderList();
        this.select(this.sel);
      }),
    );
  }

  private buildModel() {
    if (this.model) {
      this.pivot.remove(this.model.group);
      this.model.dispose();
    }
    const def = this.sel;
    if (def.category === 'melee') {
      const a = agent(this.knifeAgent ?? Settings.data.lastAgent);
      this.model = buildKnifeModel(a.knifeStyle, a.look.accent, true);
    } else {
      this.model = buildWeaponModel(def.model, Settings.data.skins[def.id] ?? 0, true);
    }
    // normalise size: longest dimension fits the pedestal
    const size = new THREE.Box3().setFromObject(this.model.group).getSize(new THREE.Vector3());
    const longest = Math.max(size.x, size.y, size.z, 0.05);
    this.model.group.scale.setScalar((def.category === 'melee' ? 1.0 : 1.5) / longest);
    // centre the model
    const box = new THREE.Box3().setFromObject(this.model.group);
    const c = box.getCenter(new THREE.Vector3());
    this.model.group.position.sub(c);
    this.model.group.traverse((o) => (o.castShadow = true));
    this.pivot.add(this.model.group);
  }

  private select(def: WeaponDef) {
    this.sel = def;
    this.buildModel();
    const info = this.el.querySelector('.ar-info') as HTMLElement;
    if (def.category === 'melee') {
      const a = agent(this.knifeAgent ?? Settings.data.lastAgent);
      info.innerHTML = `<h3>${a.name} BIÇAĞI</h3><div class="ar-cat">YAKIN DÖVÜŞ</div><p>${def.desc}</p>
        <table class="ar-dmg"><tr><th></th><th>Önden</th><th>Sırttan</th></tr><tr><td>Hafif (sol tık)</td><td>${def.knife!.light}</td><td>${def.knife!.lightBack}</td></tr><tr><td>Ağır (sağ tık)</td><td>${def.knife!.heavy}</td><td>${def.knife!.heavyBack}</td></tr></table>`;
      return;
    }
    const bar = (label: string, v: number, txt: string) => `<div class="ar-bar"><span>${label}</span><div><i style="width:${Math.round(Math.max(0.04, Math.min(1, v)) * 100)}%"></i></div><b>${txt}</b></div>`;
    const b0 = def.damage[0];
    const dps = (b0.body * def.fireRate * (def.pellets ?? 1));
    const skinIdx = Settings.data.skins[def.id] ?? 0;
    info.innerHTML = `
      <h3>${def.name}</h3><div class="ar-cat">${CATEGORY_LABEL[def.category].toUpperCase()} · ${def.price === 0 ? 'ÜCRETSİZ' : def.price + ' ₵'}</div>
      <p>${def.desc}</p>
      ${bar('Atış hızı', def.fireRate / 16, `${def.fireRate} /sn`)}
      ${bar('Gövde DPS', dps / 450, Math.round(dps) + '')}
      ${bar('Hareket hızı', (def.moveMul - 0.8) / 0.3, Math.round(def.moveMul * 100) + '%')}
      ${bar('Duvar delme', def.penetration / 2.4, def.penetration < 0.5 ? 'Düşük' : def.penetration < 1.2 ? 'Orta' : 'Yüksek')}
      ${bar('Şarjör', def.magSize / 100, `${def.magSize} / ${def.reserve}`)}
      <table class="ar-dmg"><tr><th>Menzil</th><th>Kafa</th><th>Gövde</th><th>Bacak</th></tr>${def.damage.map((d, i) => `<tr><td>${i === 0 ? '0' : def.damage[i - 1].range}–${d.range >= 999 ? '∞' : d.range} m</td><td>${d.head}${def.pellets ? '×' + def.pellets : ''}</td><td>${d.body}</td><td>${d.legs}</td></tr>`).join('')}</table>
      <div class="ar-small">Doldurma ${def.reloadTime} sn · Çekme ${def.equipTime} sn${def.silenced ? ' · Susturuculu' : ''}${def.spinUp ? ` · Isınma: ${def.fireRate}→${def.spinUp.maxFireRate}/sn` : ''}${def.zoom.length ? ` · Dürbün ${def.zoom.map((z) => z + 'x').join(' / ')}` : ''}</div>
      <h4>SEKME DESENİ</h4><canvas class="ar-pattern" width="200" height="160"></canvas>
      <h4>TEMALAR</h4><div class="ar-skins">${SKINS.map((s, i) => `<button data-s="${i}" class="${i === skinIdx ? 'on' : ''}"><i style="background:linear-gradient(135deg, ${s.body}, ${s.body2})"></i><b>${s.name}</b><small>${s.desc}</small></button>`).join('')}</div>`;
    info.querySelectorAll<HTMLButtonElement>('[data-s]').forEach((b) =>
      b.addEventListener('click', () => {
        Settings.data.skins[def.id] = Number(b.dataset.s);
        Settings.save();
        this.app.audio.play('ui_select', 0.4);
        this.select(def);
      }),
    );
    this.drawPattern(info.querySelector('.ar-pattern') as HTMLCanvasElement, def);
  }

  private drawPattern(cv: HTMLCanvasElement, def: WeaponDef) {
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, cv.width, cv.height);
    const pat = def.recoil.pattern;
    let x = 0, y = 0;
    const pts: Array<[number, number]> = [[0, 0]];
    for (let i = 0; i < Math.min(def.magSize || 1, 30); i++) {
      const p = pat[Math.min(pat.length - 1, i)];
      x += p[0];
      y += p[1];
      pts.push([x, y]);
    }
    const maxX = Math.max(1, ...pts.map((p) => Math.abs(p[0]))), maxY = Math.max(1, ...pts.map((p) => p[1]));
    const s = Math.min(80 / maxX, 130 / maxY);
    ctx.strokeStyle = 'rgba(87,214,255,0.5)';
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(100 + px * s, 150 - py * s) : ctx.moveTo(100 + px * s, 150 - py * s)));
    ctx.stroke();
    pts.forEach(([px, py], i) => {
      ctx.fillStyle = i === 0 ? '#ff3355' : `hsl(${190 - i * 4}, 90%, 65%)`;
      ctx.beginPath();
      ctx.arc(100 + px * s, 150 - py * s, 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  exit() {
    this.el.remove();
    this.model?.dispose();
    this.app.renderer.scene.remove(this.group);
    const cv = this.app.renderer.gl.domElement;
    cv.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mouseup', this.onUp);
    window.removeEventListener('mousemove', this.onMove);
    cv.removeEventListener('wheel', this.onWheel);
  }

  update(dt: number) {
    if (this.auto) this.yaw += dt * 0.4;
    this.pivot.rotation.y = damp(this.pivot.rotation.y, this.yaw, 10, dt);
    this.pivot.rotation.x = damp(this.pivot.rotation.x, this.pitch, 10, dt);
    const cam = this.app.renderer.camera;
    cam.position.set(0.3, 0.25, this.dist + 0.8);
    cam.lookAt(0.3, 0.0, 0);
    cam.updateMatrixWorld();
    this.app.renderer.setFov(60);
  }
}
