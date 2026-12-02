import type { Combatant } from '../core/Combatant';
import { agent } from '../agents/AgentDefs';
import { ultCost } from '../agents/AbilitySystem';
import { keyLabel } from '../core/Input';
import { Settings } from '../core/Settings';

export function iconSvg(path: string, cls = ''): string {
  return `<svg viewBox="0 0 24 24" class="${cls}"><path d="${path}"/></svg>`;
}

/** Bottom-centre ability slots with charges and ultimate points. */
export class AbilityBar {
  el: HTMLDivElement;
  private agentId = '';
  private last = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'ab-bar passthrough';
    parent.appendChild(this.el);
  }

  update(c: Combatant) {
    const a = agent(c.agentId);
    const cost = ultCost(c);
    const sig = `${c.agentId}|${c.charges.C}|${c.charges.Q}|${c.charges.E}|${c.ult}|${c.status.suppress > 0}`;
    if (sig === this.last) return;
    this.last = sig;
    if (this.agentId !== c.agentId) this.agentId = c.agentId;
    const keys = { C: Settings.data.keys.abilityC, Q: Settings.data.keys.abilityQ, E: Settings.data.keys.abilityE, X: Settings.data.keys.abilityX };
    this.el.innerHTML = a.abilities
      .map((ab) => {
        if (ab.key === 'X') {
          const ready = c.ult >= cost;
          const pips = Array.from({ length: cost }, (_, i) => `<i class="${i < c.ult ? 'on' : ''}"></i>`).join('');
          return `<div class="ab-slot ult ${ready ? 'ready' : 'empty'}" style="--c:${ab.color}"><span class="k">${keyLabel(keys.X)}</span>${iconSvg(ab.icon)}<div class="ultpips">${pips}</div></div>`;
        }
        const n = c.charges[ab.key];
        const dots = Array.from({ length: ab.maxCharges }, (_, i) => `<i class="${i < n ? '' : 'off'}"></i>`).join('');
        const empty = n <= 0 || c.status.suppress > 0;
        return `<div class="ab-slot ${empty ? 'empty' : ''}" style="--c:${ab.color}"><span class="k">${keyLabel(keys[ab.key])}</span>${iconSvg(ab.icon)}<div class="n">${dots}</div></div>`;
      })
      .join('');
  }

  dispose() {
    this.el.remove();
  }
}
