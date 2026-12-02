import * as THREE from 'three';
import type { App, Screen } from '../core/App';
import { LAYOUTS } from '../maps/layouts';
import { CELL } from '../maps/MapBuilder';
import { mapCanvas } from '../ui/MapPreview';
import { agent } from '../agents/AgentDefs';
import { portrait } from '../ui/AgentSelectScreen';
import { weaponIconSvg } from '../ui/WeaponIcons';
import { WEAPON_MAP } from '../weapons/WeaponDefs';
import { formatTime } from '../core/math';
import { decodeSnapshot, isSnapshot, PF, PROTOCOL_VERSION, SnapshotBuffer, type ControlMessage, type NetPlayer, type RosterEntry } from './Protocol';
import { BroadcastTransport, type Transport } from './Transport';

const PHASE_TEXT: Record<string, string> = { buy: 'SATIN ALMA', live: 'RAUNT', planted: 'BOMBA KURULDU', end: 'RAUNT SONU', half: 'DEVRE ARASI', over: 'MAÇ BİTTİ' };
const REASON_TEXT: Record<string, string> = { elim: 'Takım yok edildi', defuse: 'Bomba imha edildi', boom: 'Bomba patladı', time: 'Süre doldu' };
const SQUAD_COLOR = ['#3dffb0', '#ff4d6a'];

/**
 * Live spectator (open `#spectate` in another tab while a match runs): a 2D tactical view
 * fed only by the network protocol: roster, interpolated snapshots, kill and round events.
 */
export class SpectatorScreen implements Screen {
  private el!: HTMLDivElement;
  private cv!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private tx: Transport;
  private buf = new SnapshotBuffer();
  private roster = new Map<number, RosterEntry>();
  private weapons: string[] = [];
  private mapId = '';
  private mapName = '';
  private matchId = '';
  private bg: HTMLCanvasElement | null = null;
  private px = 12;
  private feed: Array<{ html: string; t: number }> = [];
  private banner: { html: string; t: number } | null = null;
  private lastMsg = -999;
  private uiT = 0;
  private helloT = 0;
  private now = 0;
  private unsub: () => void = () => {};
  /** Statistics for the debug line and tests. */
  stats = { snapshots: 0, bytes: 0, controls: 0 };

  constructor(tx?: Transport) {
    this.tx = tx ?? new BroadcastTransport();
  }

  enter(app: App) {

    app.input.exitLock();
    app.renderer.setLighting({
      sky: { top: 0x04060c, horizon: 0x0a0f1a, bottom: 0x04060c, sunDir: new THREE.Vector3(0, 1, 0), sunColor: 0xffffff, sunSize: 0, stars: 0.3, clouds: 0, cloudColor: 0 },
      sunIntensity: 0.5, hemiSky: 0x404860, hemiGround: 0x101014, hemiIntensity: 0.3, envIntensity: 0.2, fogColor: 0x04060c, fogDensity: 0.01, exposure: 1,
    });
    this.el = document.createElement('div');
    this.el.className = 'spectate';
    this.el.innerHTML = `
      <div class="sp-top"><div class="sp-team l"></div><div class="sp-mid"><div class="sp-score"><b class="a">0</b><span>:</span><b class="b">0</b></div><div class="sp-time">--:--</div><div class="sp-phase">BAĞLANIYOR</div></div><div class="sp-team r"></div></div>
      <div class="sp-body"><div class="sp-col l"></div><div class="sp-map"><canvas></canvas><div class="sp-feed"></div><div class="sp-banner"></div></div><div class="sp-col r"></div></div>
      <div class="sp-wait"><h2>CANLI YAYIN BEKLENİYOR</h2><p>Bu sekme, aynı tarayıcıda başka bir sekmede oynanan NOVA TACTICS maçını ağ protokolü üzerinden canlı izler.<br>Diğer sekmede bir maç başlat (OYNA ya da BOT MAÇI İZLE); yayın otomatik olarak burada görünür.</p></div>
      <div class="sp-foot"><span class="sp-net"></span><button class="sp-back">← ANA MENÜ</button></div>`;
    app.ui.appendChild(this.el);
    this.cv = this.el.querySelector('canvas')!;
    this.ctx = this.cv.getContext('2d')!;
    this.el.querySelector('.sp-back')!.addEventListener('click', () => {
      location.hash = '';
      location.reload();
    });
    this.unsub = this.tx.onMessage((m) => this.onMessage(m));
    this.tx.send({ t: 'hello', v: PROTOCOL_VERSION, role: 'spectator' });
  }

  private onMessage(m: ArrayBuffer | ControlMessage) {
    this.lastMsg = this.now;
    if (m instanceof ArrayBuffer) {
      if (!isSnapshot(m)) return;
      try {
        const s = decodeSnapshot(m);
        if (this.buf.latest && s.seq < this.buf.latest.seq - 50) this.buf.reset(); // a new match started
        this.buf.push(s, this.now);
        this.stats.snapshots++;
        this.stats.bytes += m.byteLength;
      } catch {
        /* incompatible protocol version: ignore */
      }
      return;
    }
    this.stats.controls++;
    switch (m.t) {
      case 'roster':
        if (m.matchId !== this.matchId) {
          this.matchId = m.matchId;
          this.buf.reset();
          this.feed = [];
        }
        this.roster = new Map(m.players.map((p) => [p.id, p]));
        this.weapons = m.weapons;
        if (m.mapId !== this.mapId) {
          this.mapId = m.mapId;
          const layout = LAYOUTS.find((l) => l.id === m.mapId);
          this.bg = layout ? mapCanvas(layout, this.px, true) : null;
        }
        this.mapName = m.mapName;
        break;
      case 'kill': {
        const k = m.killer !== null ? this.roster.get(m.killer) : null;
        const v = this.roster.get(m.victim);
        if (!v) break;
        const w = WEAPON_MAP.get(m.weapon);
        const who = (r: RosterEntry) => `<span style="color:${SQUAD_COLOR[r.squad]}"><img src="${portrait(r.agentId)}">${r.name}</span>`;
        this.feed.unshift({ html: `${k && k !== v ? who(k) : ''}<i>${w ? weaponIconSvg(w.id) : m.weapon === 'spike' ? '✹' : '◆'}</i>${m.headshot ? '<em>✦</em>' : ''}${who(v)}`, t: 6 });
        this.feed.length = Math.min(this.feed.length, 6);
        break;
      }
      case 'round':
        this.banner = { html: `<b style="color:${SQUAD_COLOR[m.winner]}">TAKIM ${m.winner + 1} RAUNDU ALDI</b><span>${REASON_TEXT[m.reason] ?? ''}</span>`, t: 4 };
        break;
      case 'end':
        this.banner = { html: `<b style="color:${SQUAD_COLOR[m.winner]}">TAKIM ${m.winner + 1} MAÇI KAZANDI</b><span>${m.score[0]} : ${m.score[1]}</span>`, t: 30 };
        break;
      case 'bye':
        this.banner = { html: '<b>YAYIN SONA ERDİ</b><span>Yeni bir maç başladığında yayın otomatik olarak devam eder.</span>', t: 30 };
        break;
    }
  }

  private toPx(x: number, z: number, scale: number, ox: number, oy: number): [number, number] {
    const layout = LAYOUTS.find((l) => l.id === this.mapId);
    if (!layout) return [0, 0];
    const wx = (-layout.w * CELL) / 2, wz = (-layout.h * CELL) / 2;
    return [ox + ((x - wx) / CELL) * this.px * scale, oy + ((z - wz) / CELL) * this.px * scale];
  }

  private draw(players: NetPlayer[]) {
    const cv = this.cv;
    const host = cv.parentElement!;
    const W = host.clientWidth, H = host.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    const c = this.ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!this.bg) return;
    const scale = Math.min((W - 20) / this.bg.width, (H - 20) / this.bg.height);
    const ox = (W - this.bg.width * scale) / 2, oy = (H - this.bg.height * scale) / 2;
    c.imageSmoothingEnabled = false;
    c.drawImage(this.bg, ox, oy, this.bg.width * scale, this.bg.height * scale);
    const snap = this.buf.latest;
    if (!snap) return;
    const r = Math.max(5, 0.55 * this.px * scale * 0.5);
    // spike
    const sp = snap.spike;
    if (sp.state !== 'carried' && sp.state !== 'exploded') {
      const [x, y] = this.toPx(sp.x, sp.z, scale, ox, oy);
      c.save();
      c.translate(x, y);
      c.rotate(Math.PI / 4);
      c.fillStyle = sp.state === 'planted' && Math.sin(this.now * 8) > 0 ? '#ff3355' : sp.state === 'defused' ? '#57d6ff' : '#ffb347';
      c.fillRect(-r, -r, r * 2, r * 2);
      c.restore();
    }
    for (const p of players) {
      const ro = this.roster.get(p.id);
      if (!ro) continue;
      const [x, y] = this.toPx(p.x, p.z, scale, ox, oy);
      const col = SQUAD_COLOR[ro.squad];
      if (!(p.flags & PF.Alive)) {
        c.strokeStyle = col + '88';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x - r * 0.7, y - r * 0.7); c.lineTo(x + r * 0.7, y + r * 0.7);
        c.moveTo(x + r * 0.7, y - r * 0.7); c.lineTo(x - r * 0.7, y + r * 0.7);
        c.stroke();
        continue;
      }
      // view cone
      c.save();
      c.translate(x, y);
      c.rotate(-p.yaw);
      c.fillStyle = (p.flags & PF.Firing) ? 'rgba(255,230,140,0.35)' : 'rgba(255,255,255,0.12)';
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, r * 4.5, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
      c.fill();
      c.restore();
      // body: agent colour fill, squad ring, health arc
      c.fillStyle = agent(ro.agentId).color;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = col;
      c.stroke();
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * p.hp) / 100);
      c.stroke();
      if (p.flags & PF.Spike) {
        c.fillStyle = '#ffb347';
        c.fillRect(x + r * 0.6, y - r * 1.6, r * 0.9, r * 0.9);
      }
      if (p.flags & (PF.Planting | PF.Defusing)) {
        c.strokeStyle = p.flags & PF.Planting ? '#ff5a6e' : '#4ad7ff';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, r + 7 + Math.sin(this.now * 10) * 2, 0, Math.PI * 2);
        c.stroke();
      }
      c.font = '600 11px Segoe UI, sans-serif';
      c.textAlign = 'center';
      c.fillStyle = 'rgba(0,0,0,0.6)';
      c.fillText(ro.name, x + 1, y - r - 7);
      c.fillStyle = '#fff';
      c.fillText(ro.name, x, y - r - 8);
    }
  }

  private renderUi(players: NetPlayer[]) {
    const snap = this.buf.latest;
    const live = !!snap && this.now - this.lastMsg < 3;
    (this.el.querySelector('.sp-wait') as HTMLElement).style.display = snap ? 'none' : 'flex';
    if (!snap) return;
    const q = (s: string) => this.el.querySelector(s) as HTMLElement;
    q('.sp-score .a').textContent = String(snap.score[0]);
    q('.sp-score .b').textContent = String(snap.score[1]);
    q('.sp-time').textContent = snap.phase === 'planted' ? `◆ ${snap.spike.timer.toFixed(0)}` : formatTime(snap.phaseT);
    q('.sp-phase').textContent = `${PHASE_TEXT[snap.phase] ?? ''} · R${snap.round} · ${this.mapName}`;
    q('.sp-team.l').innerHTML = `TAKIM 1 <small>${snap.atkSquad === 0 ? 'SALDIRI' : 'SAVUNMA'}</small>`;
    q('.sp-team.r').innerHTML = `<small>${snap.atkSquad === 1 ? 'SALDIRI' : 'SAVUNMA'}</small> TAKIM 2`;
    for (const squad of [0, 1] as const) {
      const rows = players
        .filter((p) => this.roster.get(p.id)?.squad === squad)
        .map((p) => {
          const ro = this.roster.get(p.id)!;
          const a = agent(ro.agentId);
          const wid = this.weapons[p.weapon];
          const alive = !!(p.flags & PF.Alive);
          return `<div class="sp-card ${alive ? '' : 'dead'}" style="--c:${a.color};--s:${SQUAD_COLOR[squad]}"><img src="${portrait(ro.agentId)}"><div class="sp-info"><b>${ro.name}</b><small>${a.name}${p.flags & PF.Spike ? ' · ◆ BOMBA' : ''}</small>
            <div class="sp-hp"><i style="width:${alive ? p.hp : 0}%"></i></div></div><div class="sp-gear"><span>${alive && p.armor > 0 ? '⛨ ' + p.armor : ''}</span>${alive && wid && wid !== 'spike' && WEAPON_MAP.has(wid) ? weaponIconSvg(wid) : ''}</div></div>`;
        })
        .join('');
      q(`.sp-col.${squad === 0 ? 'l' : 'r'}`).innerHTML = rows;
    }
    q('.sp-feed').innerHTML = this.feed.map((f) => `<div style="opacity:${Math.min(1, f.t)}">${f.html}</div>`).join('');
    const b = q('.sp-banner');
    b.style.display = this.banner ? 'flex' : 'none';
    if (this.banner) b.innerHTML = this.banner.html;
    q('.sp-net').textContent = `${live ? '● CANLI' : '○ bağlantı bekleniyor'} · ${this.stats.snapshots} anlık görüntü · ${(this.stats.bytes / 1024).toFixed(1)} KB · protokol v${PROTOCOL_VERSION}`;
  }

  update(dt: number) {
    this.now += dt;
    // keep asking until a broadcaster answers (it may start after us)
    this.helloT -= dt;
    if (!this.buf.latest && this.helloT <= 0) {
      this.helloT = 1;
      this.tx.send({ t: 'hello', v: PROTOCOL_VERSION, role: 'spectator' });
    }
    for (const f of this.feed) f.t -= dt;
    this.feed = this.feed.filter((f) => f.t > 0);
    if (this.banner && (this.banner.t -= dt) <= 0) this.banner = null;
    const players = this.buf.sample(this.now);
    this.draw(players);
    this.uiT -= dt;
    if (this.uiT <= 0) {
      this.uiT = 0.1;
      this.renderUi(players);
    }
  }

  exit() {
    this.unsub();
    this.tx.close();
    this.el.remove();
  }
}
