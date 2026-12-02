import type { App } from '../core/App';
import type { Combatant } from '../core/Combatant';
import { BUYABLE, ARMOR, weapon } from '../weapons/WeaponDefs';
import { CATEGORY_LABEL, type WeaponCategory } from '../weapons/types';
import { buyAbility, buyArmor, buyWeapon, sellAbility, sellArmor, sellWeapon } from '../core/Economy';
import { agent, type AbilityKey } from '../agents/AgentDefs';
import { iconSvg } from './AbilityBar';
import { weaponIconSvg } from './WeaponIcons';

export interface BuyMenuOpts {
  player: Combatant;
  team: () => Combatant[];
  onChange: () => void;
  onRequest: (weaponId: string) => void;
  onClose: () => void;
}

const COLS: WeaponCategory[] = ['sidearm', 'smg', 'shotgun', 'rifle', 'sniper', 'heavy'];

/** Buy phase shop: weapons, armour, abilities, buying for teammates and requests. */
export class BuyMenu {
  el: HTMLDivElement;
  private app: App;
  private o: BuyMenuOpts;
  private target: Combatant;
  private msgT = 0;

  constructor(app: App, o: BuyMenuOpts) {
    this.app = app;
    this.o = o;
    this.target = o.player;
    this.el = document.createElement('div');
    this.el.className = 'buymenu';
    app.ui.appendChild(this.el);
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.render();
  }

  private say(t: string, bad = true) {
    const m = this.el.querySelector('.bm-msg') as HTMLElement;
    if (!m) return;
    m.textContent = t;
    m.className = 'bm-msg ' + (bad ? 'bad' : 'good');
    this.msgT = 2;
    this.app.audio.play(bad ? 'ui_error' : 'ui_buy', 0.5);
  }

  render() {
    const p = this.o.player;
    const t = this.target;
    const forOther = t !== p;
    const owned = (id: string) => p.primary?.def.id === id || p.secondary?.def.id === id;
    const cols = COLS.map((cat) => {
      const items = BUYABLE.filter((w) => w.category === cat)
        .map((w) => {
          const own = forOther ? t.primary?.def.id === w.id || t.secondary?.def.id === w.id : owned(w.id);
          const afford = p.credits >= w.price;
          return `<button class="bm-item ${own ? 'own' : ''} ${afford ? '' : 'poor'}" data-w="${w.id}">
            <div class="bm-icon">${weaponIconSvg(w.id)}</div><div class="bm-name">${w.name}</div><div class="bm-price">${w.price === 0 ? 'ÜCRETSİZ' : w.price + ' ₵'}</div></button>`;
        })
        .join('');
      return `<div class="bm-col"><h4>${CATEGORY_LABEL[cat].toUpperCase()}</h4>${items}</div>`;
    }).join('');
    const a = agent(p.agentId);
    const abil = a.abilities
      .filter((ab) => ab.key === 'C' || ab.key === 'Q')
      .map((ab) => {
        const dots = Array.from({ length: ab.maxCharges }, (_, i) => `<i class="${i < p.charges[ab.key] ? 'on' : ''}"></i>`).join('');
        return `<button class="bm-ab" data-ab="${ab.key}" style="--c:${ab.color}">${iconSvg(ab.icon)}<div><b>${ab.name}</b><small>${ab.cost} ₵</small><span class="bm-dots">${dots}</span></div></button>`;
      })
      .join('');
    const armor = (['light', 'heavy'] as const)
      .map((k) => `<button class="bm-armor ${p.armor >= ARMOR[k].amount ? 'own' : ''} ${p.credits >= ARMOR[k].price ? '' : 'poor'}" data-armor="${k}"><svg viewBox="0 0 24 24"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/></svg><div><b>${ARMOR[k].name}</b><small>${ARMOR[k].amount} zırh · ${ARMOR[k].price} ₵</small></div></button>`)
      .join('');
    const team = this.o
      .team()
      .map((m) => `<button class="bm-mate ${m === t ? 'on' : ''}" data-mate="${m.id}" style="--c:${agent(m.agentId).color}"><b>${m === p ? 'SEN' : m.name}</b><span>${m.credits} ₵</span><small>${m.primary ? m.primary.def.name : m.secondary?.def.name ?? '-'} ${m.armor >= 50 ? '· Ağır' : m.armor > 0 ? '· Hafif' : ''}</small></button>`)
      .join('');
    this.el.innerHTML = `
      <div class="bm-head"><h2>CEPHANE DEPOSU</h2><div class="bm-credits">${p.credits} <span>₵</span></div>
        <div class="bm-hint">${forOther ? `<b>${t.name}</b> için ısmarlıyorsun — kendine dönmek için "SEN"e tıkla` : 'Sol tık: satın al · Sağ tık: bu raunt aldığını iade et'}</div>
        <button class="bm-close">KAPAT [B]</button></div>
      <div class="bm-cols">${cols}</div>
      <div class="bm-bottom">
        <div class="bm-sec"><h4>ZIRH</h4>${armor}</div>
        <div class="bm-sec"><h4>YETENEKLER</h4>${abil}</div>
        <div class="bm-sec bm-team"><h4>TAKIM EKONOMİSİ · ISMARLA</h4><div>${team}</div><button class="bm-request">${p.primary ? '' : 'SİLAH İSTE'}</button></div>
      </div>
      <div class="bm-msg"></div>`;
    this.el.querySelector('.bm-close')!.addEventListener('click', () => this.o.onClose());
    this.el.querySelectorAll<HTMLButtonElement>('[data-w]').forEach((b) => {
      const def = weapon(b.dataset.w!);
      b.addEventListener('click', () => {
        const r = buyWeapon(p, def, this.target);
        if (r.ok) {
          this.say(forOther ? `${def.name} → ${this.target.name}` : `${def.name} satın alındı`, false);
          this.o.onChange();
          this.render();
        } else this.say(r.reason ?? 'Satın alınamadı');
      });
      b.addEventListener('contextmenu', () => {
        if (sellWeapon(p, def).ok) {
          this.say(`${def.name} iade edildi`, false);
          this.o.onChange();
          this.render();
        }
      });
      b.addEventListener('mouseenter', () => this.app.audio.play('ui_hover', 0.25));
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-armor]').forEach((b) => {
      b.addEventListener('click', () => {
        const r = buyArmor(p, b.dataset.armor as 'light' | 'heavy');
        if (r.ok) {
          this.say('Zırh alındı', false);
          this.render();
        } else this.say(r.reason ?? '');
      });
      b.addEventListener('contextmenu', () => {
        if (sellArmor(p).ok) this.render();
      });
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-ab]').forEach((b) => {
      const k = b.dataset.ab as AbilityKey;
      b.addEventListener('click', () => {
        const r = buyAbility(p, k);
        if (r.ok) {
          this.say('Yetenek şarjı alındı', false);
          this.render();
        } else this.say(r.reason ?? '');
      });
      b.addEventListener('contextmenu', () => {
        if (sellAbility(p, k).ok) this.render();
      });
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-mate]').forEach((b) =>
      b.addEventListener('click', () => {
        const m = this.o.team().find((x) => String(x.id) === b.dataset.mate);
        if (m) this.target = m;
        this.app.audio.play('ui_click', 0.4);
        this.render();
      }),
    );
    this.el.querySelector('.bm-request')?.addEventListener('click', () => {
      this.o.onRequest('widow');
      this.say('Takımdan silah istendi', false);
    });
  }

  update(dt: number) {
    if (this.msgT > 0) {
      this.msgT -= dt;
      if (this.msgT <= 0) (this.el.querySelector('.bm-msg') as HTMLElement).textContent = '';
    }
  }

  dispose() {
    this.el.remove();
  }
}
