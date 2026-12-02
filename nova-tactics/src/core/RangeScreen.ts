import * as THREE from 'three';
import type { App, Screen } from './App';
import { MapRuntime } from '../maps/MapRuntime';
import { Combatant } from './Combatant';
import { PlayerController } from '../player/PlayerController';
import { AbilityController } from '../player/AbilityController';
import { HUD } from '../ui/HUD';
import { AGENTS, agent } from '../agents/AgentDefs';
import { fillAllCharges } from '../agents/AbilitySystem';
import { Gun } from '../weapons/Gun';
import { WEAPONS, weapon } from '../weapons/WeaponDefs';
import { CATEGORY_LABEL } from '../weapons/types';
import { Settings } from './Settings';
import { Spike, DEFUSE_TIME, PLANT_TIME } from './Spike';
import { canvasTexture } from '../render/Textures';
import type { DynamicBox } from '../maps/World';
import { ROLE_LABEL } from './types';

interface Target {
  c: Combatant;
  home: THREE.Vector3;
  kind: 'static' | 'strafe' | 'peek' | 'popup';
  speed: number;
  amp: number;
  respawnAt: number;
  phase: number;
  life: number;
}

interface Console {
  pos: THREE.Vector3;
  label: string;
  action: () => void;
  mesh: THREE.Group;
}

/** Training range: moving targets, spray-pattern wall, spike plant/defuse practice. */
export class RangeScreen implements Screen {
  app!: App;
  rt!: MapRuntime;
  pc!: PlayerController;
  ab!: AbilityController;
  hud!: HUD;
  spike!: Spike;
  private targets: Target[] = [];
  private consoles: Console[] = [];
  private stats = { shots: 0, hits: 0, heads: 0, kills: 0 };
  private statsEl!: HTMLDivElement;
  private helpEl!: HTMLDivElement;
  private panel: HTMLDivElement | null = null;
  private board!: THREE.Mesh;
  private boardBox!: DynamicBox;
  private boardTex: THREE.CanvasTexture | null = null;
  private boardGun = '';
  private spawn = new THREE.Vector3();
  private practiceDefuse = false;
  private onExit?: () => void;

  constructor(onExit?: () => void) {
    this.onExit = onExit;
  }

  enter(app: App) {
    this.app = app;
    this.rt = new MapRuntime(app, 'range');
    const sim = this.rt.sim;
    const map = this.rt.map;
    const a = agent(Settings.data.lastAgent);
    const me = new Combatant(Settings.data.playerName, 'atk', false, a.look);
    me.agentId = a.id;
    me.knifeStyle = a.knifeStyle;
    this.spawn = map.cellCenter(17, 24).add(new THREE.Vector3(0, 0.05, 0));
    me.pos.copy(this.spawn);
    me.armor = me.armorMax = 50;
    me.primary = new Gun(weapon('widow'), Settings.data.skins.widow ?? 0);
    me.slot = 'primary';
    fillAllCharges(me);
    sim.add(me);
    this.pc = new PlayerController(app, sim, me);
    this.ab = new AbilityController(app, sim, this.pc);
    this.hud = new HUD(app);
    this.ab.onMessage = (t) => this.hud.toast(t);
    this.spike = new Spike(sim, map, {
      onPlanted: () => {
        this.hud.toast('Bomba kuruldu! Şimdi imha et (G basılı tut).', 3);
        this.pc.equip(me.primary ? 'primary' : 'secondary');
      },
      onDefused: () => this.hud.toast(`İMHA EDİLDİ! Kalan süre: ${this.spike.timer.toFixed(1)} sn`, 4),
      onExploded: () => this.hud.toast('Bomba patladı — tekrar dene!', 3),
    });
    this.spikeNoDamage();

    // ------------------------------------------------ targets
    const addTarget = (cellX: number, cellZ: number, kind: Target['kind'], speed = 0, amp = 0, armor = 0) => {
      const look = { ...agent('demir').look, primary: '#4a5466', secondary: '#20242c', accent: '#ff4d6a', headgear: 'visor' as const, hair: 'none' as const, coat: false };
      const c = new Combatant('Hedef', 'def', true, look);
      c.isDummy = true;
      const home = map.cellCenter(cellX, cellZ);
      c.pos.copy(home);
      c.yaw = 0;
      c.armor = armor;
      c.primary = new Gun(weapon('hornet'));
      c.slot = 'primary';
      sim.add(c);
      c.model.setWeapon(c.primary.def);
      this.targets.push({ c, home: home.clone(), kind, speed, amp, respawnAt: 0, phase: Math.random() * 6, life: 0 });
    };
    addTarget(12, 18, 'static');
    addTarget(23, 18, 'static', 0, 0, 50);
    addTarget(17, 14, 'strafe', 2.2, 5);
    addTarget(14, 11, 'strafe', 4, 7);
    addTarget(21, 11, 'peek', 1, 0);
    addTarget(9, 13, 'popup');
    addTarget(26, 13, 'popup');
    addTarget(29, 4, 'static');

    // ------------------------------------------------ spray wall
    const bp = map.cellCenter(4, 17);
    this.board = new THREE.Mesh(new THREE.BoxGeometry(6, 4.5, 0.3), [
      new THREE.MeshStandardMaterial({ color: 0x3a3f48 }), new THREE.MeshStandardMaterial({ color: 0x3a3f48 }), new THREE.MeshStandardMaterial({ color: 0x3a3f48 }),
      new THREE.MeshStandardMaterial({ color: 0x3a3f48 }), new THREE.MeshBasicMaterial({ color: 0xb8bcc2 }) as unknown as THREE.MeshStandardMaterial, new THREE.MeshStandardMaterial({ color: 0x3a3f48 }),
    ]);
    this.board.position.set(bp.x + 3, bp.y + 2.6, bp.z - 1);
    this.board.castShadow = true;
    app.renderer.scene.add(this.board);
    this.boardBox = sim.world.addDynamic({ center: this.board.position.clone(), half: new THREE.Vector3(3, 2.25, 0.15), yaw: 0, surface: 'wood', enabled: true, blocksBullets: true });

    // ------------------------------------------------ spike consoles
    const site = map.sites[0];
    const mkConsole = (cellX: number, cellZ: number, label: string, color: number, action: () => void) => {
      const p = map.cellCenter(cellX, cellZ);
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.6), new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.7, roughness: 0.4 }));
      body.position.y = 0.55;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshBasicMaterial({ map: canvasTexture(256, 144, (c2, w, h) => {
        c2.fillStyle = '#061018';
        c2.fillRect(0, 0, w, h);
        c2.fillStyle = '#' + color.toString(16).padStart(6, '0');
        c2.font = '800 26px Segoe UI';
        c2.textAlign = 'center';
        c2.fillText(label, w / 2, 62);
        c2.font = '600 20px Segoe UI';
        c2.fillText('[G] BAŞLAT', w / 2, 104);
      }), color: new THREE.Color(1.6, 1.6, 1.6) }));
      screen.position.set(0, 1.15, 0.05);
      screen.rotation.x = -0.4;
      g.add(body, screen);
      g.position.copy(p);
      app.renderer.scene.add(g);
      sim.world.addDynamic({ center: p.clone().add(new THREE.Vector3(0, 0.55, 0)), half: new THREE.Vector3(0.45, 0.55, 0.3), yaw: 0, surface: 'metal', enabled: true, blocksBullets: true });
      this.consoles.push({ pos: p, label, action, mesh: g });
    };
    mkConsole(15, 10, 'İMHA PRATİĞİ', 0x4ad7ff, () => {
      this.spike.forcePlant(site.center.clone(), site, 30);
      this.practiceDefuse = true;
      this.hud.toast('Bomba A bölgesine kuruldu: 30 saniyen var! (G basılı tut)', 3);
    });
    mkConsole(20, 10, 'KURMA PRATİĞİ', 0xff5a6e, () => {
      this.spike.reset();
      this.spike.give(this.pc.c);
      this.pc.equip('spike');
      this.hud.toast('Bomba sende. A bölgesinde sol tık basılı tutarak kur.', 3);
    });

    // ------------------------------------------------ events & ui
    sim.events.on('shot', (e) => {
      if (e.shooter === me) this.stats.shots++;
    });
    sim.events.on('damage', (e) => {
      if (e.attacker === me && e.target !== me) {
        this.stats.hits++;
        if (e.zone === 'head') this.stats.heads++;
        this.hud.dmg.add(e.pos, e.amount, e.zone, e.killed);
        this.hud.cross.showHit(e.zone === 'head', e.killed);
      }
      if (e.target === me && e.attacker) this.hud.hitFrom(e.attacker.pos, this.pc);
    });
    sim.events.on('kill', (e) => {
      if (e.killer === me) {
        this.stats.kills++;
        app.audio.play(e.headshot ? 'kill_head' : 'kill', 0.6, 1, 'ui');
      }
      const t = this.targets.find((x) => x.c === e.victim);
      if (t) t.respawnAt = sim.time + 1.4;
    });
    this.statsEl = document.createElement('div');
    this.statsEl.className = 'range-stats passthrough';
    this.helpEl = document.createElement('div');
    this.helpEl.className = 'range-help passthrough';
    this.helpEl.innerHTML = `<b>ANTRENMAN ALANI</b><br>
      Hareketli hedefler · Sekme deseni duvarı (soldaki tahta) · A bölgesinde bomba konsolları<br>
      <b>B</b> silah & ajan paneli · <b>P</b> istatistik sıfırla · <b>J</b> yetenekleri doldur · <b>Esc</b> menü`;
    app.ui.append(this.statsEl, this.helpEl);
    app.renderer.gl.domElement.addEventListener('click', this.onClick);
    this.drawBoard();
  }

  private spikeNoDamage() {
    const orig = this.spike.explode.bind(this.spike);
    this.spike.explode = () => {
      const c = this.pc.c;
      c.invulnerable = true;
      orig();
      c.invulnerable = false;
      this.practiceDefuse = false;
    };
  }

  private onClick = () => {
    if (!this.panel) this.app.input.requestLock();
  };

  /** Draw the spray pattern guide for the current gun onto the board. */
  private drawBoard() {
    const g = this.pc.c.gun;
    if (g.def.id === this.boardGun) return;
    this.boardGun = g.def.id;
    const dist = this.board.position.distanceTo(this.spawn.clone().setY(this.board.position.y));
    const pat = g.def.recoil.pattern;
    const tex = canvasTexture(768, 576, (c, w, h) => {
      c.fillStyle = '#e9edf2';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(0,0,0,.08)';
      for (let x = 0; x < w; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
      for (let y = 0; y < h; y += 32) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
      const ppm = w / 6;
      const cx = w / 2, cy = h * 0.82;
      c.fillStyle = '#ff3355';
      c.beginPath();
      c.arc(cx, cy, 10, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#111';
      c.font = '700 22px Segoe UI';
      c.fillText(`${g.def.name} — SEKME DESENİ (≈${dist.toFixed(0)} m)`, 16, 32);
      c.font = '500 16px Segoe UI';
      c.fillText('Kırmızı noktaya nişan al ve tara. Mavi noktalar düzeltme yapmazsan mermilerin gideceği yer.', 16, 56);
      c.fillText('Deseni öğrenmek için fareyi noktaların TERSİ yönünde çek.', 16, 78);
      let rx = 0, ry = 0;
      const n = Math.min(g.def.magSize || 1, 30);
      c.strokeStyle = 'rgba(40,110,220,.5)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(cx, cy);
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < n && pat.length; i++) {
        const idx = i < pat.length ? i : pat.length - 4 + ((i - pat.length) % 4);
        const p = pat[Math.max(0, Math.min(pat.length - 1, idx))];
        const k = i === 0 ? [0.4, 0.6] : [1, 1];
        rx += p[0] * k[0];
        ry += p[1] * k[1];
        const px = cx + Math.tan((rx * Math.PI) / 180) * dist * ppm;
        const py = cy - Math.tan((ry * Math.PI) / 180) * dist * ppm;
        pts.push([px, py]);
        c.lineTo(px, py);
      }
      c.stroke();
      pts.forEach(([px, py], i) => {
        c.fillStyle = i < 5 ? '#1f6fe0' : '#5a9cff';
        c.beginPath();
        c.arc(px, py, 6, 0, Math.PI * 2);
        c.fill();
        if (i % 5 === 4) {
          c.fillStyle = '#222';
          c.font = '600 13px Segoe UI';
          c.fillText(String(i + 1), px + 8, py + 4);
        }
      });
    });
    this.boardTex?.dispose();
    this.boardTex = tex;
    const mats = this.board.material as THREE.MeshStandardMaterial[];
    mats[4].map = tex;
    mats[4].needsUpdate = true;
  }

  private togglePanel() {
    if (this.panel) {
      this.panel.remove();
      this.panel = null;
      this.pc.enabled = true;
      this.app.input.requestLock();
      return;
    }
    this.app.input.exitLock();
    this.pc.enabled = false;
    const p = document.createElement('div');
    p.className = 'range-panel';
    const cats = ['sidearm', 'smg', 'shotgun', 'rifle', 'sniper', 'heavy'] as const;
    p.innerHTML = `<button class="rp-close">✕</button><h3>SİLAHLAR (antrenmanda ücretsiz)</h3>` +
      cats.map((cat) => `<div style="color:var(--muted);font-size:12px;margin:4px 0">${CATEGORY_LABEL[cat]}</div><div class="rp-grid">${WEAPONS.filter((w) => w.category === cat).map((w) => `<button data-w="${w.id}">${w.name}<small>${w.price} ₵ · ${Math.round(w.fireRate * 60)} atış/dk · şarjör ${w.magSize}</small></button>`).join('')}</div>`).join('') +
      `<h3>AJANLAR</h3><div class="rp-grid">${AGENTS.map((a) => `<button data-a="${a.id}" class="${a.id === this.pc.c.agentId ? 'on' : ''}" style="border-left:3px solid ${a.color}">${a.name}<small>${ROLE_LABEL[a.role]}</small></button>`).join('')}</div>`;
    this.app.ui.appendChild(p);
    this.panel = p;
    p.querySelector('.rp-close')!.addEventListener('click', () => this.togglePanel());
    p.querySelectorAll<HTMLButtonElement>('[data-w]').forEach((b) =>
      b.addEventListener('click', () => {
        const def = weapon(b.dataset.w!);
        const c = this.pc.c;
        if (def.slot === 'primary') c.primary = new Gun(def, Settings.data.skins[def.id] ?? 0);
        else c.secondary = new Gun(def, Settings.data.skins[def.id] ?? 0);
        this.pc.equip(def.slot === 'primary' ? 'primary' : 'secondary', true);
        this.app.audio.play('ui_buy', 0.5);
        this.togglePanel();
      }),
    );
    p.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = agent(b.dataset.a!);
        const c = this.pc.c;
        c.agentId = a.id;
        c.knifeStyle = a.knifeStyle;
        Settings.data.lastAgent = a.id;
        Settings.save();
        fillAllCharges(c);
        this.pc.vm.setHandColors({ glove: '#1b1d22', sleeve: a.look.primary, accent: a.look.accent });
        if (c.slot === 'melee') this.pc.equip('melee', true);
        this.app.audio.play('ui_select', 0.5);
        this.togglePanel();
      }),
    );
  }

  exit() {
    this.spike.dispose();
    this.ab.dispose();
    this.hud.dispose();
    this.statsEl.remove();
    this.helpEl.remove();
    this.panel?.remove();
    this.app.renderer.scene.remove(this.board);
    for (const c of this.consoles) this.app.renderer.scene.remove(c.mesh);
    this.rt.dispose();
    this.app.renderer.gl.domElement.removeEventListener('click', this.onClick);
  }

  update(dt: number) {
    const inp = this.app.input;
    const sim = this.rt.sim;
    const me = this.pc.c;
    if (inp.keyPressed('KeyB') && !this.ab.busy) this.togglePanel();
    if (inp.keyPressed('Escape') && this.onExit && !this.panel && !this.ab.busy) {
      this.onExit();
      return;
    }
    if (inp.keyPressed('KeyP')) this.stats = { shots: 0, hits: 0, heads: 0, kills: 0 };
    if (inp.keyPressed('KeyJ')) fillAllCharges(me);
    // consoles
    let prompt: string | null = null;
    for (const cs of this.consoles) {
      if (me.pos.distanceTo(cs.pos) < 2.2) {
        prompt = `${cs.label} [G]`;
        if (inp.pressed('use') && this.spike.state !== 'planted') cs.action();
      }
    }
    // spike plant / defuse
    if (this.spike.state === 'carried' && this.spike.carrier === me) {
      this.spike.plantTick(me, dt, me.slot === 'spike' && inp.fire && this.pc.enabled);
      if (me.slot === 'spike' && !this.spike.canPlant(me)) prompt = 'Bombayı kurmak için A bölgesine git';
    }
    if (this.spike.state === 'planted') this.spike.defuseTick(me, dt, inp.held('use') && this.pc.enabled);
    if (this.spike.planter === me) this.hud.setProgress('BOMBA KURULUYOR', this.spike.plantProgress / PLANT_TIME, '#ff5a6e');
    else if (this.spike.defuser === me) this.hud.setProgress('İMHA EDİLİYOR', this.spike.defuseProgress / DEFUSE_TIME, '#4ad7ff');
    else this.hud.setProgress(null);
    if (this.spike.state === 'planted' && !this.spike.defuser && me.pos.distanceTo(this.spike.pos) < 2.2) prompt = 'İmha etmek için G basılı tut';
    this.hud.setPrompt(prompt);

    // targets
    for (const t of this.targets) {
      const c = t.c;
      if (!c.alive) {
        if (sim.time > t.respawnAt) {
          c.resetForRound();
          c.armor = t.kind === 'static' && t.home.x > 0 ? 50 : 0;
          if (t.kind === 'popup') {
            t.home.copy(this.rt.map.cellCenter(6 + Math.floor(Math.random() * 24), 11 + Math.floor(Math.random() * 6)));
            t.life = 0;
          }
          c.pos.copy(t.home);
        }
        continue;
      }
      t.phase += dt;
      if (t.kind === 'strafe') {
        const nx = t.home.x + Math.sin(t.phase * (t.speed / t.amp)) * t.amp;
        c.vel.x = (nx - c.pos.x) / Math.max(dt, 1e-3);
        c.pos.x = nx;
      } else if (t.kind === 'peek') {
        const out = Math.sin(t.phase * 1.4) > 0.3;
        c.crouch = Math.sin(t.phase * 0.7) > 0.5;
        const target = t.home.x + (out ? 2.5 : 0);
        c.vel.x = (target - c.pos.x) * 6;
        c.pos.x += c.vel.x * dt;
      } else if (t.kind === 'popup') {
        t.life += dt;
        if (t.life > 2.2) {
          t.life = 0;
          t.home.copy(this.rt.map.cellCenter(6 + Math.floor(Math.random() * 24), 11 + Math.floor(Math.random() * 6)));
          c.pos.copy(t.home);
          sim.effects.burst(c.chestPos(), 0xff4d6a, 16, 3, 0.4, 0.06);
        }
      }
      c.yaw = Math.atan2(-(me.pos.x - c.pos.x), -(me.pos.z - c.pos.z));
    }
    // player respawn
    if (!me.alive && sim.time - me.deadTime > 2) {
      me.resetForRound();
      me.armor = 50;
      me.pos.copy(this.spawn);
      fillAllCharges(me);
    }
    if (me.pos.y < -10) me.pos.copy(this.spawn);

    this.ab.update(dt);
    this.pc.update(dt);
    sim.update(dt);
    this.spike.update(dt);
    this.rt.update(dt);
    this.drawBoard();
    void this.boardBox;
    void this.practiceDefuse;
  }

  lateUpdate(dt: number) {
    this.hud.update(dt, this.pc);
    const s = this.stats;
    const acc = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
    const hs = s.hits ? Math.round((s.heads / s.hits) * 100) : 0;
    this.statsEl.innerHTML = `<b>İSTATİSTİK</b><br>Atış: ${s.shots}<br>İsabet: ${s.hits} (%${acc})<br>Kafa vuruşu: %${hs}<br>Öldürme: ${s.kills}` +
      (this.spike.state === 'planted' ? `<br><b style="color:var(--danger)">BOMBA: ${this.spike.timer.toFixed(1)} sn</b>` : '');
  }
}
