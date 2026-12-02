import * as THREE from 'three';
import type { Sim } from '../core/Sim';
import type { Combatant } from '../core/Combatant';
import { agent, type AbilityDef, type AbilityKey } from './AgentDefs';
import type { AbilityAim, AbilityImpl, PlacePreview } from './abilities/common';
import { DUELIST } from './abilities/duelist';
import { INITIATOR } from './abilities/initiator';
import { CONTROLLER } from './abilities/controller';
import { SENTINEL } from './abilities/sentinel';

export const ABILITY_IMPL: Record<string, AbilityImpl> = { ...DUELIST, ...INITIATOR, ...CONTROLLER, ...SENTINEL };

export function abilityDef(c: Combatant, key: AbilityKey): AbilityDef | null {
  const a = agent(c.agentId);
  return a.abilities.find((x) => x.key === key) ?? null;
}

export function ultCost(c: Combatant): number {
  return abilityDef(c, 'X')?.ultPoints ?? 7;
}

export function ultReady(c: Combatant): boolean {
  return c.ult >= ultCost(c);
}

/** Round start: free signature charges; C/Q are kept (bought). */
export function refreshRoundCharges(c: Combatant) {
  const a = agent(c.agentId);
  for (const ab of a.abilities) {
    if (ab.key === 'X') continue;
    if (ab.freeCharges > 0) c.charges[ab.key] = Math.max(c.charges[ab.key], ab.freeCharges);
  }
}

/** Give everything (training range). */
export function fillAllCharges(c: Combatant) {
  const a = agent(c.agentId);
  for (const ab of a.abilities) if (ab.key !== 'X') c.charges[ab.key] = ab.maxCharges;
  c.ult = ultCost(c);
}

export function addUltPoint(c: Combatant, sim: Sim, n = 1) {
  const cost = ultCost(c);
  const was = c.ult >= cost;
  c.ult = Math.min(cost, c.ult + n);
  if (!was && c.ult >= cost && sim.isLocal(c)) sim.audio.play('ult_ready', 0.6, 1, 'ui');
  else if (!was && sim.isLocal(c)) sim.audio.play('ult_point', 0.4, 1, 'ui');
}

export function canUse(c: Combatant, key: AbilityKey): { ok: boolean; reason?: string } {
  if (!c.alive) return { ok: false, reason: 'Ölüsün' };
  if (c.status.suppress > 0) return { ok: false, reason: 'Bastırıldın' };
  if (c.planting || c.defusing) return { ok: false, reason: 'Meşgul' };
  if (key === 'X') return ultReady(c) ? { ok: true } : { ok: false, reason: 'Ulti hazır değil' };
  return c.charges[key] > 0 ? { ok: true } : { ok: false, reason: 'Şarj yok' };
}

/** Cast an ability; consumes the charge on success. */
export function castAbility(sim: Sim, c: Combatant, key: AbilityKey, aim: AbilityAim): boolean {
  const def = abilityDef(c, key);
  if (!def) return false;
  if (!canUse(c, key).ok) return false;
  const impl = ABILITY_IMPL[def.id];
  if (!impl) return false;
  const ok = impl.cast(sim, c, def, aim);
  if (ok) {
    if (key === 'X') c.ult = 0;
    else c.charges[key] = Math.max(0, c.charges[key] - 1);
    c.abilityLock = 0.35;
    sim.events.emit('ability', { caster: c, key, abilityId: def.id });
  }
  return ok;
}

export function previewAbility(sim: Sim, c: Combatant, key: AbilityKey, aim: AbilityAim): PlacePreview | null {
  const def = abilityDef(c, key);
  if (!def) return null;
  const impl = ABILITY_IMPL[def.id];
  return impl?.preview ? impl.preview(sim, c, def, aim) : null;
}

export function aimOf(c: Combatant): AbilityAim {
  return { origin: c.eye(new THREE.Vector3()), dir: c.forward(new THREE.Vector3()) };
}
