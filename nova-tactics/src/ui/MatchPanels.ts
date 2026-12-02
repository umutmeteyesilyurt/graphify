import type { Match } from '../core/Match';
import type { Combatant } from '../core/Combatant';
import type { KillEvent } from '../core/Sim';
import { agent, ROLE_ICON } from '../agents/AgentDefs';
import { ROLE_LABEL } from '../core/types';
import { portrait } from './AgentSelectScreen';
import { weaponIconSvg } from './WeaponIcons';
import { WEAPON_MAP } from '../weapons/WeaponDefs';

/** Card showing who killed you (agent, weapon, remaining health). */
export class KillerCard {
  el: HTMLDivElement;
  private t = 0;
  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'killer-card passthrough';
    parent.appendChild(this.el);
  }
  show(e: KillEvent) {
    const k = e.killer;
    if (!k || k === e.victim) {
      this.el.innerHTML = `<div class="kc-title">ÖLDÜN</div><div class="kc-name">${e.weaponId === 'spike' ? 'Bomba patlaması' : 'Çevresel hasar'}</div>`;
    } else {
      const a = agent(k.agentId);
      const w = WEAPON_MAP.get(e.weaponId);
      const abil = AGENT_ABILITY(e.weaponId);
      this.el.innerHTML = `
        <div class="kc-title">SENİ ÖLDÜREN</div>
        <div class="kc-body" style="--c:${a.color}">
          <img src="${portrait(k.agentId)}">
          <div><div class="kc-name">${k.name}</div><div class="kc-agent"><svg viewBox="0 0 24 24"><path d="${ROLE_ICON[a.role]}"/></svg>${a.name} · ${ROLE_LABEL[a.role]}</div>
          <div class="kc-weap">${w ? weaponIconSvg(w.id) + `<span>${w.name}</span>` : `<span>${abil ?? e.weaponId}</span>`}${e.headshot ? '<b>KAFA</b>' : ''}${e.penetrated ? '<b>DUVAR</b>' : ''}</div>
          <div class="kc-hp">Kalan can <b>${Math.ceil(k.hp)}</b> · zırh <b>${Math.ceil(k.armor)}</b></div></div>
        </div>`;
    }
    this.el.classList.add('show');
    this.t = 4.5;
  }
  update(dt: number) {
    if (this.t > 0) {
      this.t -= dt;
      if (this.t <= 0) this.el.classList.remove('show');
    }
  }
  hide() {
    this.t = 0;
    this.el.classList.remove('show');
  }
  dispose() {
    this.el.remove();
  }
}

function AGENT_ABILITY(id: string): string | null {
  for (const a of ['kora', 'vesna', 'demir', 'mara', 'talos', 'selin', 'haldor', 'tezca', 'amara', 'kaan']) {
    const ab = agent(a).abilities.find((x) => x.id === id);
    if (ab) return ab.name;
  }
  if (id === 'turret') return 'Nöbetçi Taret';
  return null;
}

function rowsFor(match: Match, squad: 0 | 1, me: Combatant) {
  const rounds = Math.max(1, match.history.length);
  return match.all
    .filter((c) => c.squad === squad)
    .sort((a, b) => b.stats.score - a.stats.score)
    .map((c) => {
      const s = c.stats;
      const shots = s.headshots + s.bodyshots + s.legshots;
      const hs = shots ? Math.round((s.headshots / shots) * 100) : 0;
      const a = agent(c.agentId);
      return `<tr class="${c === me ? 'me' : ''} ${c.alive ? '' : 'dead'}"><td class="sb-agent" style="--c:${a.color}"><img src="${portrait(c.agentId)}"><span>${c.name}</span></td>
        <td>${Math.round(s.score / rounds)}</td><td>${s.kills}</td><td>${s.deaths}</td><td>${s.assists}</td><td>${Math.round(s.damage / rounds)}</td><td>%${hs}</td><td>${s.firstBloods}</td><td>${c.credits} ₵</td>
        <td class="sb-gun">${c.primary ? weaponIconSvg(c.primary.def.id) : c.secondary ? weaponIconSvg(c.secondary.def.id) : ''}</td></tr>`;
    })
    .join('');
}

/** Tab scoreboard. */
export class Scoreboard {
  el: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'scoreboard passthrough';
    parent.appendChild(this.el);
  }
  update(show: boolean, match: Match, me: Combatant) {
    this.el.style.display = show ? 'block' : 'none';
    if (!show) return;
    const head = `<tr><th>OYUNCU</th><th>ORT. SKOR</th><th>Ö</th><th>Ö</th><th>A</th><th>ORT. HASAR</th><th>KAFA%</th><th>İLK KAN</th><th>KREDİ</th><th>SİLAH</th></tr>`;
    this.el.innerHTML = `<div class="sb-top"><span class="ally">${match.score[0]}</span><b>${match.rt.map.name} · RAUNT ${match.round}</b><span class="enemy">${match.score[1]}</span></div>
      <table class="ally">${head}${rowsFor(match, 0, me)}</table><table class="enemy">${head}${rowsFor(match, 1, me)}</table>`;
  }
  dispose() {
    this.el.remove();
  }
}

export { rowsFor };
