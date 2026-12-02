import type { Combatant } from '../core/Combatant';
import type { Match } from '../core/Match';
import { buyAbility, buyArmor, buyWeapon } from '../core/Economy';
import { weapon } from '../weapons/WeaponDefs';
import { agent } from '../agents/AgentDefs';
import type { Difficulty } from './Difficulty';

/** Buying decisions for bots: pistol round, eco/save, force buy, full buy, gifting. */
export function botBuy(c: Combatant, match: Match, diff: Difficulty, requests: Array<{ who: Combatant; weaponId: string }>) {
  const mates = match.all.filter((o) => o.squad === c.squad);
  const avg = mates.reduce((a, o) => a + o.credits, 0) / mates.length;
  const role = agent(c.agentId).role;
  const pistolRound = match.round === 1 || match.round === 13;
  const lastOfHalf = match.round === 12 || match.round === 24;
  const lossStreak = match.lossStreak[c.squad];
  const hasRifle = !!c.primary && ['rifle', 'sniper', 'heavy'].includes(c.primary.def.category);

  const buyAbilities = (budget: number) => {
    for (const k of ['C', 'Q', 'C', 'Q'] as const) {
      if (c.credits - budget < 0) break;
      buyAbility(c, k);
    }
  };

  if (pistolRound) {
    // light armour or a pistol upgrade + utility
    if (Math.random() < 0.5) buyArmor(c, 'light');
    else {
      const p = ['triad', 'whisper', 'hail'][Math.floor(Math.random() * 3)];
      buyWeapon(c, weapon(p));
    }
    buyAbilities(0);
    return;
  }

  const fullBuyAt = 3900;
  const teamCanBuy = avg >= 3600 || lastOfHalf;
  const force = (lossStreak >= 2 && avg >= 2200) || lastOfHalf;

  // gift weapons to teammates who asked / are broke when we are rich
  for (const r of requests) {
    if (r.who === c || r.who.primary) continue;
    const def = weapon(r.weaponId);
    if (c.credits >= def.price + fullBuyAt + 400) {
      buyWeapon(c, def, r.who);
      r.who.purchases.push({ kind: 'weapon', id: def.id, cost: 0 });
    }
  }

  if (hasRifle) {
    if (c.armor < 50) buyArmor(c, c.credits >= 1000 ? 'heavy' : 'light');
    buyAbilities(0);
    return;
  }

  if (c.credits >= fullBuyAt && (teamCanBuy || c.credits >= 5000)) {
    // full buy: rifle (some roles prefer snipers / heavies) + heavy armour
    let pick = Math.random() < 0.5 ? 'widow' : 'breeze';
    if (role === 'sentinel' && c.credits >= 5900 && Math.random() < 0.35 && diff.id !== 'easy') pick = 'summit';
    else if (role === 'initiator' && Math.random() < 0.25) pick = 'bolt';
    else if (role === 'sentinel' && Math.random() < 0.2) pick = 'bulwark';
    buyWeapon(c, weapon(pick));
    buyArmor(c, c.credits >= 1000 ? 'heavy' : 'light');
    buyAbilities(0);
    // rich bots gift a rifle to a broke teammate
    if (c.credits >= 3400) {
      const poor = mates.find((o) => o !== c && !o.primary && o.credits < 2000);
      if (poor) buyWeapon(c, weapon('breeze'), poor);
    }
    return;
  }
  if (force && c.credits >= 1600) {
    const opts = c.credits >= 2400 ? ['falcon', 'storm', 'jackal', 'bolt'] : ['hornet', 'slap', 'needle'];
    buyWeapon(c, weapon(opts[Math.floor(Math.random() * opts.length)]));
    if (c.credits >= 400) buyArmor(c, 'light');
    buyAbilities(200);
    return;
  }
  // eco / save round: maybe a cheap pistol, keep credits for next round
  if (c.credits >= 1500 && Math.random() < 0.5) buyWeapon(c, weapon(Math.random() < 0.5 ? 'verdict' : 'triad'));
  if (c.credits > 2600) buyAbilities(2000);
}
