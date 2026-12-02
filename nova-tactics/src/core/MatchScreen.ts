import * as THREE from 'three';
import type { App, Screen } from './App';
import { MapRuntime } from '../maps/MapRuntime';
import { Combatant } from './Combatant';
import { PlayerController } from '../player/PlayerController';
import { AbilityController } from '../player/AbilityController';
import { HUD } from '../ui/HUD';
import { MatchHUD } from '../ui/MatchHUD';
import { BuyMenu } from '../ui/BuyMenu';
import { Match } from './Match';
import { AGENTS, agent } from '../agents/AgentDefs';
import { Settings } from './Settings';
import { DEFUSE_TIME, PLANT_TIME } from './Spike';
import { damp } from './math';
import { renderPortraits } from '../ui/AgentSelectScreen';
import { Minimap } from '../ui/Minimap';
import { KillerCard, Scoreboard } from '../ui/MatchPanels';
import { SettingsPanel } from '../ui/SettingsPanel';
import { MatchBroadcaster } from '../net/MatchBroadcaster';
import { BroadcastTransport } from '../net/Transport';

export interface MatchOpts {
  mapId: string;
  agentId: string;
  onExit: (result: MatchResult | null) => void;
  /** Optional AI factory (stage 7 installs the bot brains). */
  botFactory?: (screen: MatchScreen, c: Combatant) => { update(dt: number): void; onRoundStart?(): void } | null;
  /** Observer mode: all ten slots are bots, the camera follows them (bot match / balance tests). */
  observer?: boolean;
}

export interface MatchResult {
  winner: 0 | 1;
  score: [number, number];
  players: Combatant[];
  match: Match;
  mapName: string;
}

export const BOT_NAMES = ['Kartal', 'Poyraz', 'Lodos', 'Atlas', 'Mira', 'Kuzgun', 'Zeyna', 'Rüzgar', 'Orkun', 'Nehir', 'Toprak', 'Ayaz', 'Defne', 'Kaya', 'Ece', 'Tuna', 'Vega', 'Sirius', 'Lyra', 'Bora'];

/** A full 5v5 match against bots on a chosen map. */
export class MatchScreen implements Screen {
  app!: App;
  rt!: MapRuntime;
  match!: Match;
  pc!: PlayerController;
  ab!: AbilityController;
  hud!: HUD;
  mhud!: MatchHUD;
  me!: Combatant;
  o: MatchOpts;
  buy: BuyMenu | null = null;
  bots: Array<{ c: Combatant; brain: { update(dt: number): void; onRoundStart?(): void } | null }> = [];
  private spectating: Combatant | null = null;
  private specYaw = 0;
  private pause: HTMLDivElement | null = null;
  private over = false;
  requestedWeapon: string | null = null;
  minimap!: Minimap;
  killer!: KillerCard;
  board!: Scoreboard;
  private settingsPanel: SettingsPanel | null = null;

  constructor(o: MatchOpts) {
    this.o = o;
  }

  enter(app: App) {
    this.app = app;
    renderPortraits(app);
    this.rt = new MapRuntime(app, this.o.mapId);
    const sim = this.rt.sim;
    // squads: player + 4 allies vs 5 enemies, unique agents per squad
    const pick = (taken: Set<string>) => {
      const free = AGENTS.filter((a) => !taken.has(a.id));
      const a = free[Math.floor(Math.random() * free.length)];
      taken.add(a.id);
      return a;
    };
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    const all: Combatant[] = [];
    const takenA = new Set<string>([this.o.agentId]);
    const takenB = new Set<string>();
    const meDef = agent(this.o.agentId);
    const observer = !!this.o.observer;
    this.me = new Combatant(observer ? names[9] : Settings.data.playerName || 'Oyuncu', 'atk', observer, meDef.look);
    this.me.agentId = meDef.id;
    this.me.knifeStyle = meDef.knifeStyle;
    this.me.squad = 0;
    all.push(this.me);
    for (let i = 0; i < 9; i++) {
      const squad = i < 4 ? 0 : 1;
      const a = pick(squad === 0 ? takenA : takenB);
      const c = new Combatant(names[i], 'atk', true, a.look);
      c.agentId = a.id;
      c.knifeStyle = a.knifeStyle;
      c.squad = squad;
      all.push(c);
    }
    for (const c of all) sim.add(c);
    this.match = new Match(this.rt, all);
    this.pc = new PlayerController(app, sim, this.me);
    this.ab = new AbilityController(app, sim, this.pc);
    this.hud = new HUD(app);
    this.ab.onMessage = (t) => this.hud.toast(t);
    this.rt.mech.onPrompt = null;
    if (observer) {
      // nobody is local: every combatant is drawn and heard in the world
      sim.player = null;
      sim.playerMuzzle = null;
      this.pc.enabled = false;
      this.hud.root.classList.add('observer');
    }
    this.mhud = new MatchHUD(app, this.match, this.me);
    this.minimap = new Minimap(this.hud.root, this.match, this.me);
    this.killer = new KillerCard(this.hud.root);
    this.board = new Scoreboard(this.hud.root);
    for (const c of all) if (c.isBot) this.bots.push({ c, brain: this.o.botFactory?.(this, c) ?? null });
    sim.events.on('damage', (e) => {
      if (this.o.observer) return;
      if (e.attacker === this.me && e.target !== this.me) {
        this.hud.dmg.add(e.pos, e.amount, e.zone, e.killed);
        this.hud.cross.showHit(e.zone === 'head', e.killed);
      }
      if (e.target === this.me && e.attacker && e.attacker !== this.me) this.hud.hitFrom(e.attacker.pos, this.pc);
    });
    sim.events.on('kill', (e) => {
      if (e.killer === this.me && e.victim.team !== this.me.team) app.audio.play(e.headshot ? 'kill_head' : 'kill', 0.6, 1, 'ui');
      if (e.victim === this.me && !this.o.observer) {
        this.spectating = null;
        this.killer.show(e);
      }
    });
    this.match.events.on('roundStart', () => this.onRoundStart());
    this.match.events.on('buyEnd', () => this.closeBuy());
    this.match.events.on('credits', (e) => {
      if (e.c === this.me && e.amount > 0 && (e.reason === 'Öldürme' || e.reason === 'Bomba kuruldu')) this.hud.toast(`+${e.amount} ₵ · ${e.reason}`, 1.2);
    });
    this.match.events.on('matchEnd', (e) => {
      this.over = true;
      this.closeBuy();
      app.input.exitLock();
      setTimeout(() => this.o.onExit({ winner: e.winner, score: e.score, players: this.match.all, match: this.match, mapName: this.rt.map.name }), 3500);
    });
    app.renderer.gl.domElement.addEventListener('click', this.onClick);
    // live stream for spectators in other tabs (#spectate)
    this.broadcast = new MatchBroadcaster(this.match, new BroadcastTransport());
    this.match.start();
  }

  private onClick = () => {
    if (this.o.observer) return;
    if (!this.buy && !this.pause && !this.over) this.app.input.requestLock();
  };

  private onRoundStart() {
    this.closeBuy();
    this.ab.cancel();
    this.spectating = null;
    if (!this.o.observer) {
      this.pc.setAim(this.me.yaw, 0);
      this.pc.equip(this.me.primary ? 'primary' : 'secondary', true);
      this.app.renderer.setViewCamera(null);
    }
    for (const b of this.bots) b.brain?.onRoundStart?.();
  }

  openBuy() {
    if (this.o.observer || this.buy || this.match.phase !== 'buy' || !this.me.alive) return;
    this.app.input.exitLock();
    this.pc.enabled = false;
    this.buy = new BuyMenu(this.app, {
      player: this.me,
      team: () => this.match.all.filter((c) => c.squad === 0),
      onChange: () => this.pc.refreshWeapon(),
      onRequest: (id) => (this.requestedWeapon = id),
      onClose: () => this.closeBuy(),
    });
  }

  closeBuy() {
    if (!this.buy) return;
    this.buy.dispose();
    this.buy = null;
    this.pc.enabled = !this.o.observer;
    this.pc.refreshWeapon();
    if (!this.over && !this.o.observer) this.app.input.requestLock();
  }

  private togglePause() {
    if (this.pause) {
      this.pause.remove();
      this.pause = null;
      this.pc.enabled = !this.o.observer;
      if (!this.o.observer) this.app.input.requestLock();
      return;
    }
    this.closeBuy();
    this.app.input.exitLock();
    this.pc.enabled = false;
    const p = document.createElement('div');
    p.className = 'pause-menu';
    p.innerHTML = `<h2>DURAKLATILDI</h2><button data-a="resume">DEVAM ET</button><button data-a="settings">AYARLAR</button><button data-a="spectate">CANLI İZLEYİCİ SEKMESİ AÇ</button><button data-a="quit">MAÇTAN ÇIK</button><small>İzleyici sekmesi bu maçı ağ protokolüyle canlı yayınlanmış olarak gösterir.</small>`;
    p.querySelector('[data-a=resume]')!.addEventListener('click', () => this.togglePause());
    p.querySelector('[data-a=settings]')!.addEventListener('click', () => {
      p.style.display = 'none';
      this.settingsPanel = new SettingsPanel(this.app, () => {
        this.settingsPanel?.dispose();
        this.settingsPanel = null;
        p.style.display = '';
      });
    });
    p.querySelector('[data-a=quit]')!.addEventListener('click', () => this.o.onExit(null));
    p.querySelector('[data-a=spectate]')!.addEventListener('click', () => window.open(`${location.pathname}${location.search}#spectate`, '_blank'));
    this.app.ui.appendChild(p);
    this.pause = p;
  }

  exit() {
    this.closeBuy();
    this.pause?.remove();
    this.settingsPanel?.dispose();
    this.minimap.dispose();
    this.killer.dispose();
    this.board.dispose();
    this.ab.dispose();
    this.hud.dispose();
    this.mhud.dispose();
    this.broadcast?.dispose();
    this.match.dispose();
    this.rt.dispose();
    this.app.renderer.setViewCamera(null);
    this.app.renderer.gl.domElement.removeEventListener('click', this.onClick);
  }

  private specCam: THREE.PerspectiveCamera | null = null;
  private broadcast: MatchBroadcaster | null = null;

  /** Third-person camera following a living teammate after death. */
  private updateSpectate(dt: number) {
    const inp = this.app.input;
    let mates = this.match.all.filter((c) => c.squad === 0 && c.alive && (c !== this.me || !!this.o.observer));
    if (!mates.length && this.o.observer) mates = this.match.all.filter((c) => c.alive);
    if (!mates.length) {
      this.spectating = null;
      this.app.renderer.setViewCamera(null);
      return;
    }
    if (!this.spectating || !this.spectating.alive) this.spectating = mates[0];
    if (inp.firePressed || inp.altPressed || inp.keyPressed('Space')) {
      const i = mates.indexOf(this.spectating);
      this.spectating = mates[(i + (inp.altPressed ? -1 : 1) + mates.length) % mates.length];
    }
    const t = this.spectating;
    this.specYaw = damp(this.specYaw, t.yaw, 8, dt);
    if (!this.specCam) this.specCam = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 600);
    const cam = this.specCam;
    cam.aspect = window.innerWidth / window.innerHeight;
    cam.updateProjectionMatrix();
    const eye = t.eye(new THREE.Vector3());
    const back = new THREE.Vector3(Math.sin(this.specYaw), 0, Math.cos(this.specYaw)).multiplyScalar(2.6);
    const desired = eye.clone().add(back).add(new THREE.Vector3(0.5, 0.5, 0));
    // keep the camera out of walls
    const dir = desired.clone().sub(eye);
    const len = dir.length();
    const hit = this.rt.world.raycast(eye, dir.normalize(), len);
    cam.position.copy(hit ? eye.clone().addScaledVector(dir, Math.max(0.3, hit.distance - 0.3)) : desired);
    cam.lookAt(eye.clone().add(new THREE.Vector3(-Math.sin(this.specYaw), Math.sin(t.pitch), -Math.cos(this.specYaw)).multiplyScalar(6)));
    cam.updateMatrixWorld();
    this.app.renderer.setViewCamera(cam, true);
    this.app.audio.updateListener(cam.position, new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), new THREE.Vector3(0, 1, 0));
  }

  update(dt: number) {
    const inp = this.app.input;
    const sim = this.rt.sim;
    const me = this.me;
    const m = this.match;
    if (inp.keyPressed('Escape') && !this.ab.busy && !this.buy && !this.over && !this.settingsPanel) this.togglePause();
    if (this.pause) {
      // keep the world simulated in the background (bots continue), like a real match
    }
    if (inp.pressed('buy')) {
      if (this.buy) this.closeBuy();
      else this.openBuy();
    }
    this.buy?.update(dt);
    // spike plant / defuse & doors
    let prompt: string | null = null;
    const spike = m.spike;
    if (me.alive && !this.over && !this.o.observer) {
      if (spike.state === 'carried' && spike.carrier === me) {
        spike.plantTick(me, dt, me.slot === 'spike' && inp.fire && this.pc.enabled && m.phase === 'live');
        if (me.slot === 'spike' && m.phase === 'live') prompt = spike.canPlant(me) ? 'Bombayı kurmak için sol tık basılı tut' : 'Bomba bölgesine git (A/B/C)';
      }
      if (spike.state === 'planted' && me.team === 'def') {
        spike.defuseTick(me, dt, inp.held('use') && this.pc.enabled);
        if (!spike.defuser && me.pos.distanceTo(spike.pos) < 2.2) prompt = 'İmha etmek için G basılı tut';
      } else if (inp.pressed('use') && this.pc.enabled) this.rt.mech.use(me);
      const door = this.rt.mech.nearestDoor(me.pos);
      if (!prompt && door) prompt = door.open ? 'Kapıyı KAPAT [G]' : 'Kapıyı AÇ [G]';
      // a planter who left the spike slot must re-equip
      if (spike.state === 'planted' && me.slot === 'spike') this.pc.equip(me.primary ? 'primary' : 'secondary');
    }
    if (spike.planter === me) this.hud.setProgress('BOMBA KURULUYOR', spike.plantProgress / PLANT_TIME, '#ff5a6e');
    else if (spike.defuser === me) this.hud.setProgress('İMHA EDİLİYOR', spike.defuseProgress / DEFUSE_TIME, '#4ad7ff');
    else this.hud.setProgress(null);
    this.hud.setPrompt(prompt);

    for (const b of this.bots) if (b.c.alive && m.phase !== 'over') b.brain?.update(dt);
    if (!this.over && !this.o.observer) this.ab.update(dt);
    if (!this.o.observer) this.pc.update(dt);
    sim.update(dt);
    m.update(dt);
    this.rt.update(dt);
    this.broadcast?.update(dt);
    if (this.o.observer) this.updateSpectate(dt);
    else if (!me.alive && sim.time - me.deadTime > 1.8 && m.phase !== 'end') this.updateSpectate(dt);
    else if (me.alive && this.spectating === null) this.app.renderer.setViewCamera(null);
  }

  lateUpdate(dt: number) {
    this.hud.update(dt, this.pc);
    const inp = this.app.input;
    this.minimap.update(dt, inp.held('map') && !this.buy);
    this.killer.update(dt);
    if (this.me.alive || this.o.observer) this.killer.hide();
    this.board.update(inp.held('scoreboard') || this.match.phase === 'over', this.match, this.me);
    this.mhud.update(dt, { spectating: this.me.alive && !this.o.observer ? null : this.spectating });
  }
}
