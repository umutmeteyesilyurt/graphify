import * as THREE from 'three';
import type { App, Screen } from '../core/App';
import { AGENTS } from '../agents/AgentDefs';
import { CharacterModel } from '../agents/CharacterModel';
import { weapon } from '../weapons/WeaponDefs';
import { stdMat, glowMat } from '../render/Materials';
import { canvasTexture } from '../render/Textures';
import { Settings } from '../core/Settings';
import { SettingsPanel } from './SettingsPanel';
import { PlaySetup } from './PlaySetup';
import { rand } from '../core/math';

export interface MainMenuActions {
  play: (mapId: string, observer?: boolean) => void;
  range: () => void;
  agents: () => void;
  armory: () => void;
}

const TIPS = [
  'Koşarken ateş etmek isabeti ciddi biçimde düşürür. Ateş etmeden önce dur ya da Shift ile yürü.',
  'Her silahın sekme deseni sabittir: antrenman alanındaki desen tahtasıyla öğrenebilirsin.',
  'İnce ahşap ve metal duvarlar delinebilir. Ağır silahlar daha kalın duvarlardan geçer.',
  'Kontrolcüler E tuşuyla kuş bakışı taktik haritayı açıp dumanları istedikleri yere atabilir.',
  'Bombayı imha ederken yarı yola ulaşırsan, bıraksan bile ilerlemen orada kaydedilir.',
  'Satın alma menüsünde takım arkadaşına tıklayıp ona silah ısmarlayabilirsin.',
  'Düşmanın ayak seslerini kulaklıkla dinle: sesler 3D konumsaldır, yönünü duyabilirsin.',
];

/** Animated 3D main menu: agent line-up on a stage with lights and particles. */
export class MainMenu implements Screen {
  private app!: App;
  private el!: HTMLDivElement;
  private group = new THREE.Group();
  private models: CharacterModel[] = [];
  private t = 0;
  private a: MainMenuActions;
  private settings: SettingsPanel | null = null;
  private setup: PlaySetup | null = null;
  private light: THREE.PointLight;
  private light2: THREE.PointLight;
  private tipT = 0;
  private tipI = Math.floor(Math.random() * TIPS.length);
  private ring: THREE.Mesh | null = null;
  private emblem: THREE.Mesh | null = null;

  constructor(a: MainMenuActions) {
    this.a = a;
    this.light = new THREE.PointLight(0x3dffb0, 30, 18, 1.6);
    this.light2 = new THREE.PointLight(0xff3d8b, 30, 18, 1.6);
  }

  enter(app: App) {
    this.app = app;
    const r = app.renderer;
    r.setLighting({
      sky: { top: 0x020308, horizon: 0x0d1428, bottom: 0x020308, sunDir: new THREE.Vector3(-0.3, 0.8, 0.5), sunColor: 0xcfe0ff, sunSize: 0, stars: 0.6, clouds: 0, cloudColor: 0, aurora: 0.6 },
      sunIntensity: 1.6, hemiSky: 0x7a90c0, hemiGround: 0x101018, hemiIntensity: 0.4, envIntensity: 0.6, fogColor: 0x05070e, fogDensity: 0.028, exposure: 1.1,
      grade: { contrast: 1.12, saturation: 1.15, bloom: 0.9, bloomThreshold: 0.6, vignette: 0.5 },
    });
    // stage
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 96), stdMat({ tex: 'hexPanel', repeat: 8, color: 0x1a2232, metalness: 0.7, roughness: 1, emissive: 0x2a6cff, emissiveIntensity: 0.4, useEmissiveMap: true }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.04, 8, 96), glowMat(0x3dffb0, 4));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.02;
    this.group.add(this.ring);
    // holographic emblem behind the line-up (hexagon + star), kept dim so bloom doesn't blow it out
    const emblem = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({
      map: canvasTexture(512, 512, (c, w, h) => {
        c.clearRect(0, 0, w, h);
        c.translate(w / 2, h / 2);
        c.strokeStyle = '#3dffb0';
        c.shadowColor = '#3dffb0';
        c.shadowBlur = 18;
        const hex = (r: number, lw: number) => {
          c.lineWidth = lw;
          c.beginPath();
          for (let i = 0; i <= 6; i++) {
            const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
            i ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          c.stroke();
        };
        hex(230, 6);
        hex(205, 2);
        c.lineWidth = 4;
        c.beginPath();
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
          const r = i % 2 ? 46 : 150;
          i ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.stroke();
      }), transparent: true, depthWrite: false, opacity: 0.26, color: new THREE.Color(0.9, 0.9, 0.9), fog: false,
    }));
    emblem.position.set(0, 4.2, -9);
    this.emblem = emblem;
    this.group.add(emblem);
    // agents in a V formation (random five)
    const picks = [...AGENTS].sort(() => Math.random() - 0.5).slice(0, 5);
    const spots: Array<[number, number, number]> = [[0, 0, 0.6], [-1.6, -1.1, 0.35], [1.6, -1.1, -0.35], [-3.1, -2.2, 0.5], [3.1, -2.2, -0.5]];
    const guns = ['widow', 'breeze', 'summit', 'falcon', 'vortex', 'bolt', 'storm'];
    picks.forEach((a, i) => {
      const m = new CharacterModel(a.look);
      m.setWeapon(weapon(guns[(i * 3) % guns.length]), (i % 4));
      const [x, z, yaw] = spots[i];
      m.root.position.set(x, 0, z);
      (m as any).__yaw = Math.PI + yaw;
      this.group.add(m.root);
      this.models.push(m);
    });
    this.light.position.set(-4, 3.5, 2);
    this.light2.position.set(4, 3.5, 2);
    this.group.add(this.light, this.light2);
    r.scene.add(this.group);
    // UI
    this.el = document.createElement('div');
    this.el.className = 'mainmenu';
    this.el.innerHTML = `
      <div class="mm-logo">NOVA<span>TACTICS</span></div>
      <div class="mm-sub">5v5 TAKTİKSEL NİŞANCI</div>
      <nav class="mm-nav">
        <button data-a="play" class="primary">OYNA</button>
        <button data-a="range">ANTRENMAN</button>
        <button data-a="agents">KARAKTERLER</button>
        <button data-a="armory">CEPHANELİK</button>
        <button data-a="settings">AYARLAR</button>
      </nav>
      <div class="mm-player"><span>OYUNCU</span><b>${Settings.data.playerName}</b></div>
      <div class="mm-tip"><b>İPUCU</b><p></p></div>
      <div class="mm-ver">v1.0 · Tüm modeller, dokular ve sesler kodla üretilmiştir</div>`;
    app.ui.appendChild(this.el);
    this.el.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => {
      b.addEventListener('mouseenter', () => app.audio.play('ui_hover', 0.3));
      b.addEventListener('click', () => {
        app.audio.play('ui_click', 0.5);
        const act = b.dataset.a!;
        if (act === 'settings') this.openSettings();
        else if (act === 'play') this.openSetup();
        else (this.a as any)[act]();
      });
    });
    (this.el.querySelector('.mm-tip p') as HTMLElement).textContent = TIPS[this.tipI];
    app.input.exitLock();
    app.audio.playMusic('music_menu', 0.8);
  }

  private openSetup() {
    if (this.setup) return;
    this.el.style.display = 'none';
    this.setup = new PlaySetup(
      this.app,
      (mapId, observer) => this.a.play(mapId, observer),
      () => {
        this.setup?.dispose();
        this.setup = null;
        this.el.style.display = '';
      },
    );
  }

  private openSettings() {
    if (this.settings) return;
    this.el.style.display = 'none';
    this.settings = new SettingsPanel(this.app, () => {
      this.settings?.dispose();
      this.settings = null;
      this.el.style.display = '';
      (this.el.querySelector('.mm-player b') as HTMLElement).textContent = Settings.data.playerName;
    });
  }

  exit() {
    this.settings?.dispose();
    this.setup?.dispose();
    this.el.remove();
    this.app.renderer.scene.remove(this.group);
    for (const m of this.models) m.dispose();
    this.app.audio.stopMusic();
  }

  update(dt: number) {
    this.t += dt;
    const r = this.app.renderer;
    const cam = r.camera;
    const a = Math.sin(this.t * 0.12) * 0.5;
    cam.position.set(Math.sin(a) * 8.6, 2.4 + Math.sin(this.t * 0.2) * 0.3, Math.cos(a) * 8.6);
    cam.lookAt(-1.6, 1.6, -1);
    cam.updateMatrixWorld();
    r.setFov(75);
    this.models.forEach((m, i) => {
      m.setPose(m.root.position, (m as any).__yaw + Math.sin(this.t * 0.6 + i) * 0.06, dt, {
        speed: 0, moveYaw: 0, grounded: true, crouch: false, pitch: Math.sin(this.t * 0.5 + i) * 0.05 - 0.05, firing: false, planting: false, alive: true, walking: false,
      });
    });
    this.light.intensity = 26 + Math.sin(this.t * 2) * 6;
    this.light2.intensity = 26 + Math.cos(this.t * 1.7) * 6;
    if (this.ring) this.ring.scale.setScalar(1 + Math.sin(this.t * 1.5) * 0.03);
    if (this.emblem) this.emblem.rotation.z = this.t * 0.05;
    // floating motes
    if (Math.random() < 0.5) {
      this.app.effects.add.spawn({ x: rand(-8, 8), y: rand(0, 1), z: rand(-6, 4), vy: rand(0.2, 0.6), vx: rand(-0.1, 0.1), life: rand(3, 6), size0: 0.04, size1: 0.02, r: 0.6, g: 2, b: 1.5, a: 0.8, a1: 0 });
    }
    this.tipT += dt;
    if (this.tipT > 8) {
      this.tipT = 0;
      this.tipI = (this.tipI + 1) % TIPS.length;
      const p = this.el.querySelector('.mm-tip p') as HTMLElement | null;
      if (p) p.textContent = TIPS[this.tipI];
    }
  }
}
