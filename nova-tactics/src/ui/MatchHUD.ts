import type { App } from '../core/App';
import type { Match } from '../core/Match';
import { REASON_TEXT, type RoundRecord } from '../core/Match';
import type { Combatant } from '../core/Combatant';
import type { KillEvent } from '../core/Sim';
import { agent, AGENTS } from '../agents/AgentDefs';
import { WEAPON_MAP } from '../weapons/WeaponDefs';
import { iconSvg } from './AbilityBar';
import { portrait } from './AgentSelectScreen';
import { weaponIconSvg } from './WeaponIcons';
import { formatTime } from '../core/math';
import { keyLabel } from '../core/Input';
import { Settings } from '../core/Settings';


/** Match-specific HUD: score/timer bar, alive chips, kill feed, round banners, credits. */
export class MatchHUD {
  el: HTMLDivElement;
  private match: Match;
  private me: Combatant;
  private top: HTMLDivElement;
  private feed: HTMLDivElement;
  private banner: HTMLDivElement;
  private bannerT = 0;
  private info: HTMLDivElement;
  private last = '';

  constructor(app: App, match: Match, me: Combatant) {
    this.match = match;
    this.me = me;
    this.el = document.createElement('div');
    this.el.className = 'mhud passthrough';
    this.top = document.createElement('div');
    this.top.className = 'mh-top';
    this.feed = document.createElement('div');
    this.feed.className = 'mh-feed';
    this.banner = document.createElement('div');
    this.banner.className = 'mh-banner';
    this.info = document.createElement('div');
    this.info.className = 'mh-info';
    this.el.append(this.top, this.feed, this.banner, this.info);
    app.ui.appendChild(this.el);
    match.events.on('killfeed', (e) => this.addKill(e));
    match.events.on('roundEnd', (r) => this.roundBanner(r));
    match.events.on('roundStart', (e) => this.showBanner(`<small>${e.overtime ? 'UZATMA · ' : ''}RAUNT ${e.round}</small><b>${this.match.teamOf(0) === 'atk' ? 'SALDIRI' : 'SAVUNMA'}</b>`, 'neutral', 2.2));
    match.events.on('halftime', () => this.showBanner('<small>DEVRE ARASI</small><b>TARAF DEĞİŞİYOR</b>', 'neutral', 6));
    match.events.on('planted', (e) => this.showBanner(`<small>${e.site} BÖLGESİ</small><b>BOMBA KURULDU</b>`, 'warn', 2));
    match.events.on('defused', () => this.showBanner('<b>BOMBA İMHA EDİLDİ</b>', 'neutral', 2));
    match.events.on('buyEnd', () => this.showBanner('<b>BARİYERLER KALKTI</b>', 'neutral', 1.4));
  }

  private showBanner(html: string, kind: 'win' | 'lose' | 'neutral' | 'warn', t: number) {
    this.banner.innerHTML = html;
    this.banner.className = 'mh-banner show ' + kind;
    this.bannerT = t;
  }

  private roundBanner(r: RoundRecord) {
    const won = r.winner === 0;
    this.showBanner(`<small>RAUNT ${r.round}</small><b>${won ? 'RAUNT KAZANILDI' : 'RAUNT KAYBEDİLDİ'}</b><em>${REASON_TEXT[r.reason]}</em>${this.historyStrip()}`, won ? 'win' : 'lose', 4.6);
  }

  private historyStrip() {
    const icons: Record<string, string> = { elim: '✕', defuse: '◇', boom: '✹', time: '⧗' };
    return `<div class="mh-hist">${this.match.history.map((h) => `<i class="${h.winner === 0 ? 'w' : 'l'}">${icons[h.reason]}</i>`).join('')}</div>`;
  }

  private addKill(e: KillEvent) {
    const row = document.createElement('div');
    const mine = e.killer === this.me || e.victim === this.me;
    row.className = 'mh-kill' + (mine ? ' me' : '');
    const side = (c: Combatant | null) => (c ? (c.squad === 0 ? 'ally' : 'enemy') : 'enemy');
    const w = WEAPON_MAP.get(e.weaponId);
    let wHtml = '';
    if (w) wHtml = weaponIconSvg(w.id);
    else {
      const ab = AGENTS.flatMap((a) => a.abilities).find((x) => x.id === e.weaponId);
      if (ab) wHtml = `<span class="mh-abic" style="--c:${ab.color}">${iconSvg(ab.icon)}</span>`;
      else wHtml = `<span class="mh-wtxt">${e.weaponId === 'spike' ? 'BOMBA' : e.weaponId === 'fall' ? 'DÜŞME' : e.weaponId === 'turret' ? 'TARET' : '—'}</span>`;
    }
    row.innerHTML = `${e.killer && e.killer !== e.victim ? `<span class="${side(e.killer)}"><img src="${portrait(e.killer.agentId)}">${e.killer.name}</span>` : ''}
      <span class="mh-w">${wHtml}${e.headshot ? '<b class="hs">⌖</b>' : ''}${e.penetrated ? '<b class="wb">▥</b>' : ''}</span>
      <span class="${side(e.victim)}"><img src="${portrait(e.victim.agentId)}">${e.victim.name}</span>`;
    this.feed.prepend(row);
    setTimeout(() => row.classList.add('fade'), 6000);
    setTimeout(() => row.remove(), 6600);
    while (this.feed.children.length > 6) this.feed.lastChild?.remove();
  }

  update(dt: number, opts: { spectating: Combatant | null }) {
    const m = this.match;
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.banner.className = 'mh-banner';
    }
    const t = m.phase === 'planted' ? '' : formatTime(m.phaseT);
    const chips = (squad: 0 | 1) =>
      m.all
        .filter((c) => c.squad === squad)
        .map((c) => `<i class="${c.alive ? '' : 'dead'} ${c === this.me ? 'me' : ''}" style="--c:${agent(c.agentId).color}"><img src="${portrait(c.agentId)}"></i>`)
        .join('');
    const myTeam = m.teamOf(0);
    const key = `${t}|${m.phase}|${m.score}|${m.all.map((c) => +c.alive).join('')}|${this.me.credits}|${opts.spectating?.id}|${m.spike.state}`;
    if (key !== this.last) {
      this.last = key;
      const phaseTxt = m.phase === 'buy' ? 'SATIN ALMA' : m.phase === 'planted' ? '' : m.phase === 'end' ? 'RAUNT SONU' : m.phase === 'half' ? 'DEVRE ARASI' : '';
      this.top.innerHTML = `
        <div class="mh-side ally"><div class="mh-chips">${chips(0)}</div><div class="mh-score">${m.score[0]}</div></div>
        <div class="mh-mid ${m.phase === 'planted' ? 'planted' : ''}">${m.phase === 'planted' ? '<div class="mh-spike">◆</div>' : `<div class="mh-time ${m.phaseT < 10 && m.phase === 'live' ? 'low' : ''}">${t}</div>`}<div class="mh-phase">${phaseTxt}</div><div class="mh-round">R${m.round} · ${myTeam === 'atk' ? 'SALDIRI' : 'SAVUNMA'}</div></div>
        <div class="mh-side enemy"><div class="mh-score">${m.score[1]}</div><div class="mh-chips">${chips(1)}</div></div>`;
      const buyKey = keyLabel(Settings.data.keys.buy);
      this.info.innerHTML = `<div class="mh-credits">${this.me.credits} <span>₵</span></div>` +
        (m.phase === 'buy' ? `<div class="mh-tip">${buyKey}: Satın alma menüsü</div>` : '') +
        (opts.spectating ? `<div class="mh-spec">İZLENİYOR: <b style="color:${agent(opts.spectating.agentId).color}">${opts.spectating.name}</b> · Sol/Sağ tık: değiştir</div>` : '');
    }
  }

  dispose() {
    this.el.remove();
  }
}
