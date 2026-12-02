import * as THREE from 'three';
import type { App, Screen } from './App';
import { buildShowcase } from '../maps/ShowcaseMap';
import { World } from '../maps/World';
import { Sim } from './Sim';
import { Combatant } from './Combatant';
import { PlayerController } from '../player/PlayerController';
import { Crosshair } from '../ui/Crosshair';
import { CrosshairEditor } from '../ui/CrosshairEditor';
import { DamageNumbers } from '../ui/DamageNumbers';
import { ScopeOverlay } from '../ui/ScopeOverlay';
import { AbilityController } from '../player/AbilityController';
import { AbilityBar } from '../ui/AbilityBar';
import { AGENTS, agent } from '../agents/AgentDefs';
import { fillAllCharges } from '../agents/AbilitySystem';
import { DEFAULT_LOOK } from '../agents/CharacterModel';
import { Gun } from '../weapons/Gun';
import { WEAPONS } from '../weapons/WeaponDefs';
import { Settings, type QualityPreset } from './Settings';
import { MapRuntime } from '../maps/MapRuntime';

interface Dummy {
  c: Combatant;
  home: THREE.Vector3;
  move: number; // strafe amplitude
  crouch: boolean;
  armor: number;
  respawnAt: number;
}

/** Gameplay test area: movement, weapons, penetration, crosshair editor. */
export class SandboxScreen implements Screen {
  app!: App;
  sim!: Sim;
  pc!: PlayerController;
  private dummies: Dummy[] = [];
  private cross!: Crosshair;
  private dmg!: DamageNumbers;
  private editor: CrosshairEditor | null = null;
  private hud!: HTMLElement;
  private help!: HTMLElement;
  private weaponIdx = 0;
  private secIdx = 0;
  private scope!: ScopeOverlay;
  ab!: AbilityController;
  private abBar!: AbilityBar;
  private agentIdx = 0;
  private toast!: HTMLDivElement;
  rt: MapRuntime | null = null;
  private mapId: string | null;

  constructor(mapId: string | null = null) {
    this.mapId = mapId;
  }

  enter(app: App) {
    this.app = app;
    let m: { spawn: THREE.Vector3 } = { spawn: new THREE.Vector3() };
    if (this.mapId) {
      this.rt = new MapRuntime(app, this.mapId);
      this.sim = this.rt.sim;
      m.spawn = this.rt.map.spawns.atk[0].clone();
    } else {
      const sm = buildShowcase();
      app.renderer.scene.add(sm.visual);
      app.renderer.setLighting(sm.lighting);
      const world = new World(sm.collision);
      this.sim = new Sim(app, world, sm.visual);
      m = sm;
    }
    const me = new Combatant(Settings.data.playerName, 'atk', false, { ...DEFAULT_LOOK, accent: '#3dffb0' });
    me.pos.copy(m.spawn);
    me.yaw = 0;
    me.armor = me.armorMax = 50;
    const prim = WEAPONS.filter((w) => w.slot === 'primary');
    this.weaponIdx = Math.max(0, prim.findIndex((w) => w.id === 'lancer'));
    me.primary = new Gun(prim[this.weaponIdx], Settings.data.skins[prim[this.weaponIdx].id] ?? 0);
    me.slot = 'primary';
    this.sim.add(me);
    me.agentId = Settings.data.lastAgent;
    this.agentIdx = Math.max(0, AGENTS.findIndex((a) => a.id === me.agentId));
    fillAllCharges(me);
    this.pc = new PlayerController(app, this.sim, me);
    this.ab = new AbilityController(app, this.sim, this.pc);
    this.abBar = new AbilityBar(app.ui);
    this.toast = document.createElement('div');
    this.toast.className = 'toast';
    this.toast.style.opacity = '0';
    app.ui.appendChild(this.toast);
    this.ab.onMessage = (t) => this.showToast(t);
    this.applyAgent();
    const spots: Array<[number, number, number, boolean, number]> = [
      [0, 0, 5, false, 0], [4, 0, 0, false, 0], [-4, 0, -2, true, 0], [2, 0, -12, false, 3], [-8, 0, -10, false, 0], [12, 0, -24, false, 0], [-14, 0, -26, false, 50],
    ];
    if (this.rt) {
      spots.length = 0;
      for (const p of this.rt.map.spawns.def.filter((_, i) => i % 9 === 0).slice(0, 5)) spots.push([p.x, p.y, p.z, false, 0]);
    }
    for (const [x, y, z, crouch, mv] of spots) {
      const look = { ...DEFAULT_LOOK, primary: '#6b4a3a', secondary: '#2a2522', accent: '#ff5a6e', headgear: 'visor' as const };
      const d = new Combatant('Hedef', 'def', true, look);
      d.isDummy = true;
      d.pos.set(x, y, z);
      d.yaw = Math.PI;
      d.crouch = crouch;
      d.crouchT = crouch ? 1 : 0;
      const armor = mv === 50 ? 50 : 0;
      d.armor = armor;
      this.sim.add(d);
      d.model.setWeapon(WEAPONS[1]);
      this.dummies.push({ c: d, home: new THREE.Vector3(x, y, z), move: mv === 50 ? 0 : mv, crouch, armor, respawnAt: 0 });
    }
    this.cross = new Crosshair(app.ui);
    this.scope = new ScopeOverlay(app.ui);
    this.dmg = new DamageNumbers(app.ui);
    this.sim.events.on('damage', (e) => {
      if (e.attacker === me && e.target !== me) {
        this.dmg.add(e.pos, e.amount, e.zone, e.killed);
        this.cross.showHit(e.zone === 'head', e.killed);
      }
    });
    this.sim.events.on('kill', (e) => {
      if (e.killer === me) app.audio.play(e.headshot ? 'kill_head' : 'kill', 0.6, 1, 'ui');
      const d = this.dummies.find((x) => x.c === e.victim);
      if (d) d.respawnAt = this.sim.time + 2.5;
    });
    this.hud = document.createElement('div');
    this.hud.className = 'dev-hud';
    app.ui.appendChild(this.hud);
    this.help = document.createElement('div');
    this.help.className = 'dev-help';
    this.help.innerHTML = `<b>NOVA TACTICS – Oynanış Test Alanı</b><br>Tıkla: fareyi kilitle · WASD · Shift: yürü (sessiz) · Ctrl: çömel · Boşluk: zıpla<br>
      Sol tık: ateş · Sağ tık: nişan/alternatif · R: şarjör · F: incele · 1/2/3: silahlar · N: sonraki ana silah · M: sonraki tabanca · K: nişangah editörü · C/Q/E/X: yetenekler · L: sonraki ajan · J: şarjları doldur · V: kalite`;
    app.ui.appendChild(this.help);
    app.renderer.gl.domElement.addEventListener('click', this.onClick);
  }

  private toastT = 0;
  private showToast(t: string) {
    this.toast.textContent = t;
    this.toast.style.opacity = '1';
    this.toastT = 1.5;
  }

  private applyAgent() {
    const a = AGENTS[this.agentIdx];
    const c = this.pc.c;
    c.agentId = a.id;
    c.knifeStyle = a.knifeStyle;
    c.look = a.look;
    this.pc.vm.setHandColors({ glove: '#1b1d22', sleeve: a.look.primary, accent: a.look.accent });
    fillAllCharges(c);
    if (c.slot === 'melee') this.pc.equip('melee', true);
    this.showToast(`${a.name} · ${agent(a.id).abilities.map((x) => x.key + ': ' + x.name).join(' · ')}`);
  }

  private onClick = () => {
    if (!this.editor) this.app.input.requestLock();
  };

  private toggleEditor() {
    if (this.editor) {
      this.editor.dispose();
      this.editor = null;
      this.pc.enabled = true;
      this.app.input.requestLock();
    } else {
      this.app.input.exitLock();
      this.pc.enabled = false;
      this.editor = new CrosshairEditor(this.app.ui, () => this.toggleEditor());
    }
  }

  exit() {
    if (this.rt) this.rt.dispose();
    else this.sim.dispose();
    this.cross.dispose();
    this.scope.dispose();
    this.dmg.dispose();
    this.hud.remove();
    this.help.remove();
    this.editor?.dispose();
    this.ab.dispose();
    this.abBar.dispose();
    this.toast.remove();
    this.app.renderer.gl.domElement.removeEventListener('click', this.onClick);
  }

  update(dt: number) {
    const inp = this.app.input;
    if (inp.keyPressed('KeyK')) this.toggleEditor();
    if (inp.keyPressed('KeyL')) {
      this.agentIdx = (this.agentIdx + 1) % AGENTS.length;
      this.applyAgent();
    }
    if (inp.keyPressed('KeyJ')) fillAllCharges(this.pc.c);
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.toast.style.opacity = '0';
    }
    if (inp.keyPressed('KeyN')) {
      const prim = WEAPONS.filter((w) => w.slot === 'primary');
      this.weaponIdx = (this.weaponIdx + 1) % prim.length;
      const def = prim[this.weaponIdx];
      this.pc.c.primary = new Gun(def, Settings.data.skins[def.id] ?? 0);
      this.pc.equip('primary', true);
    }
    if (inp.keyPressed('KeyM')) {
      const sec = WEAPONS.filter((w) => w.slot === 'secondary');
      this.secIdx = (this.secIdx + 1) % sec.length;
      this.pc.c.secondary = new Gun(sec[this.secIdx], Settings.data.skins[sec[this.secIdx].id] ?? 0);
      this.pc.equip('secondary', true);
    }
    if (inp.keyPressed('KeyV')) {
      const order: QualityPreset[] = ['low', 'medium', 'high', 'ultra'];
      const cur = order.indexOf(Settings.g.preset as QualityPreset);
      Settings.applyPreset(order[(cur + 1) % 4]);
    }
    // dummies
    for (const d of this.dummies) {
      const c = d.c;
      if (!c.alive) {
        if (this.sim.time > d.respawnAt) {
          c.resetForRound();
          c.armor = d.armor;
          c.crouch = d.crouch;
          c.crouchT = d.crouch ? 1 : 0;
          c.pos.copy(d.home);
        }
        continue;
      }
      if (d.move > 0) {
        const t = this.sim.time;
        const nx = d.home.x + Math.sin(t * 1.3) * d.move;
        c.vel.x = (nx - c.pos.x) / Math.max(dt, 1e-3);
        c.pos.x = nx;
      }
      // face the player
      if ((d as any).lockYaw) continue;
      const p = this.pc.c.pos;
      c.yaw = Math.atan2(-(p.x - c.pos.x), -(p.z - c.pos.z));
    }
    if (this.rt && inp.pressed('use')) this.rt.mech.use(this.pc.c);
    this.ab.update(dt);
    this.pc.update(dt);
    this.sim.update(dt);
    this.rt?.update(dt);
    this.abBar.update(this.pc.c);
  }

  lateUpdate(dt: number) {
    const r = this.app.renderer;
    this.cross.update(dt, this.pc.spreadNow, r.camera.fov);
    this.cross.visible = !this.pc.scoped;
    this.scope.set(this.pc.scoped, this.pc.zoomLevel);
    this.dmg.update(dt, r.camera);
    const c = this.pc.c;
    const g = c.gun;
    const sp = Math.hypot(c.vel.x, c.vel.z);
    this.hud.textContent = `FPS ${this.app.fps.toFixed(0)} · çizim ${r.stats.calls} · ${Settings.g.preset.toUpperCase()} · ${g.def.name} ${g.ammo}/${g.reserve} · can ${Math.round(c.hp)} zırh ${Math.round(c.armor)} · hız ${sp.toFixed(2)} · yayılma ${this.pc.spreadNow.toFixed(2)}° · desen ${g.recoilX.toFixed(1)},${g.recoilY.toFixed(1)}${g.def.spinUp ? ' · ısı ' + Math.round(g.spin * 100) + '%' : ''}`;
  }
}
