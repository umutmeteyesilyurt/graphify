import type { Combatant } from './Combatant';
import { Gun } from '../weapons/Gun';
import { ARMOR, weapon } from '../weapons/WeaponDefs';
import type { WeaponDef } from '../weapons/types';
import { abilityDef } from '../agents/AbilitySystem';
import type { AbilityKey } from '../agents/AgentDefs';
import { Settings } from './Settings';

export const ECON = {
  start: 800,
  win: 3000,
  loss: [1900, 2400, 2900],
  kill: 200,
  plant: 300,
  max: 9000,
  overtime: 5000,
  buyTime: 30,
  roundTime: 100,
  endTime: 5,
  halfTime: 7,
  roundsToWin: 13,
  halfAt: 12,
};

export function lossBonus(streak: number) {
  return ECON.loss[Math.min(ECON.loss.length - 1, Math.max(0, streak - 1))];
}

export function addCredits(c: Combatant, n: number) {
  c.credits = Math.max(0, Math.min(ECON.max, c.credits + n));
}

export interface BuyResult {
  ok: boolean;
  reason?: string;
}

/** Buy a weapon for `buyer`, delivered to `target` (defaults to buyer). */
export function buyWeapon(buyer: Combatant, def: WeaponDef, target: Combatant = buyer): BuyResult {
  if (buyer.credits < def.price) return { ok: false, reason: 'Yetersiz kredi' };
  const slotKey = def.slot === 'primary' ? 'primary' : 'secondary';
  const current = target[slotKey];
  if (current && current.def.id === def.id) return { ok: false, reason: 'Zaten sahip' };
  buyer.credits -= def.price;
  const g = new Gun(def, Settings.data.skins[def.id] ?? 0);
  g.boughtBy = buyer.id;
  // refund an item the target bought this round in the same slot
  const prevPurchase = target.purchases.findIndex((p) => p.kind === 'weapon' && (weapon(p.id).slot === def.slot));
  if (prevPurchase >= 0 && target === buyer) {
    const p = target.purchases[prevPurchase];
    buyer.credits += p.cost;
    target[slotKey] = (p.prev as Gun | null) ?? (def.slot === 'secondary' ? new Gun(weapon('spark')) : null);
    target.purchases.splice(prevPurchase, 1);
  }
  buyer.purchases.push({ kind: 'weapon', id: def.id, cost: def.price, prev: target[slotKey], forId: target.id });
  target[slotKey] = g;
  return { ok: true };
}

/** Undo a purchase made this buy phase. */
export function sellWeapon(c: Combatant, def: WeaponDef): BuyResult {
  const i = c.purchases.findIndex((p) => p.kind === 'weapon' && p.id === def.id && p.forId === c.id);
  if (i < 0) return { ok: false, reason: 'Bu raunt alınmadı' };
  const p = c.purchases[i];
  const slotKey = def.slot === 'primary' ? 'primary' : 'secondary';
  c[slotKey] = (p.prev as Gun | null) ?? (def.slot === 'secondary' ? new Gun(weapon('spark')) : null);
  c.credits += p.cost;
  c.purchases.splice(i, 1);
  return { ok: true };
}

export function buyArmor(c: Combatant, kind: 'light' | 'heavy'): BuyResult {
  const a = ARMOR[kind];
  if (c.armor >= a.amount) return { ok: false, reason: 'Zırhın zaten dolu' };
  // upgrading from bought light armor refunds it
  const prev = c.purchases.findIndex((p) => p.kind === 'armor');
  let refund = 0;
  if (prev >= 0) refund = c.purchases[prev].cost;
  if (c.credits + refund < a.price) return { ok: false, reason: 'Yetersiz kredi' };
  if (prev >= 0) c.purchases.splice(prev, 1);
  c.credits += refund - a.price;
  c.armor = a.amount;
  c.armorMax = a.amount;
  c.purchases.push({ kind: 'armor', id: kind, cost: a.price });
  return { ok: true };
}

export function sellArmor(c: Combatant): BuyResult {
  const i = c.purchases.findIndex((p) => p.kind === 'armor');
  if (i < 0) return { ok: false };
  c.credits += c.purchases[i].cost;
  c.purchases.splice(i, 1);
  c.armor = 0;
  c.armorMax = 0;
  return { ok: true };
}

export function buyAbility(c: Combatant, key: AbilityKey): BuyResult {
  const def = abilityDef(c, key);
  if (!def || key === 'X' || key === 'E') return { ok: false, reason: 'Satın alınamaz' };
  if (c.charges[key] >= def.maxCharges) return { ok: false, reason: 'Şarj dolu' };
  if (c.credits < def.cost) return { ok: false, reason: 'Yetersiz kredi' };
  c.credits -= def.cost;
  c.charges[key]++;
  c.purchases.push({ kind: 'ability', id: key, cost: def.cost });
  return { ok: true };
}

export function sellAbility(c: Combatant, key: AbilityKey): BuyResult {
  const i = c.purchases.findIndex((p) => p.kind === 'ability' && p.id === key);
  if (i < 0) return { ok: false };
  c.credits += c.purchases[i].cost;
  c.charges[key]--;
  c.purchases.splice(i, 1);
  return { ok: true };
}

/** Value of a combatant's loadout (for team economy display & bot decisions). */
export function loadoutValue(c: Combatant): number {
  return (c.primary?.def.price ?? 0) + (c.secondary?.def.price ?? 0) + (c.armor >= 50 ? 1000 : c.armor > 0 ? 400 : 0);
}
