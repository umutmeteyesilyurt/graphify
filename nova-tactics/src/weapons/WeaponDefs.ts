import type { WeaponDef } from './types';

/** Weapon roster (expanded in later stages). */
export const WEAPONS: WeaponDef[] = [
  {
    id: 'spark', name: 'KIVILCIM', category: 'sidearm', slot: 'secondary', price: 0,
    desc: 'Herkesin raunda başladığı güvenilir tabanca. Sağ tık: 3 mermilik yakın mesafe saçması.',
    damage: [{ range: 30, head: 78, body: 26, legs: 22 }, { range: 999, head: 66, body: 22, legs: 18 }],
    fireRate: 6.75, auto: false, alt: 'none', zoom: [], magSize: 12, reserve: 36, reloadTime: 1.75, equipTime: 0.75,
    spread: { base: 0.4, perShot: 0.55, max: 3.5, move: 2.6, walk: 1.0, air: 5, crouchMul: 0.85, adsMul: 1 },
    recoil: { pattern: [[0, 1.0], [0.1, 1.1], [-0.1, 1.2], [0.2, 1.2], [-0.2, 1.3]], recovery: 18, resetTime: 0.35, randomness: 0.2, viewFollow: 0.3 },
    penetration: 0.25, moveMul: 1.0, tracer: [1, 0.85, 0.55],
    sound: { body: 140, crack: 0.6, boom: 0.2, tail: 0.5, mech: 0.6, pitch: 1.1, seed: 101 },
    model: { kind: 'pistol', bodyLen: 0.19, bodyH: 0.04, bodyW: 0.03, barrelLen: 0.01, barrelR: 0.007, muzzle: 'none', mag: { type: 'straight', len: 0.1 }, stock: 'none', scope: 'none', handguard: 'none', slide: true },
  },
  {
    id: 'lancer', name: 'MIZRAK-R', category: 'rifle', slot: 'primary', price: 2900,
    desc: 'Dengeli tam otomatik tüfek; öğrenilebilir sekme deseni.',
    damage: [{ range: 999, head: 156, body: 39, legs: 33 }],
    fireRate: 10, auto: true, alt: 'ads', zoom: [1.25], magSize: 30, reserve: 90, reloadTime: 2.3, equipTime: 1.0,
    spread: { base: 0.12, perShot: 0.14, max: 3.0, move: 5.0, walk: 1.6, air: 8, crouchMul: 0.8, adsMul: 0.7 },
    recoil: {
      pattern: [[0, 0.5], [0.05, 0.6], [-0.05, 0.75], [0.1, 0.9], [0.0, 1.0], [-0.15, 1.0], [-0.35, 0.8], [-0.55, 0.5], [-0.6, 0.3], [-0.4, 0.2], [0.2, 0.2], [0.55, 0.2], [0.7, 0.1], [0.5, 0.1], [0.2, 0.1], [-0.3, 0.1], [-0.6, 0.05], [-0.4, 0.05], [0.3, 0.05], [0.6, 0.05]],
      recovery: 14, resetTime: 0.4, randomness: 0.12, viewFollow: 0.45,
    },
    penetration: 1.0, moveMul: 0.95, tracer: [1, 0.8, 0.45],
    sound: { body: 95, crack: 0.9, boom: 0.6, tail: 0.9, mech: 0.4, pitch: 1.0, seed: 201 },
    model: { kind: 'rifle', bodyLen: 0.42, bodyH: 0.07, bodyW: 0.045, barrelLen: 0.34, barrelR: 0.011, muzzle: 'brake', mag: { type: 'curved', len: 0.17, angle: 0.35 }, stock: 'solid', scope: 'none', handguard: 'rail' },
  },
  {
    id: 'knife', name: 'BIÇAK', category: 'melee', slot: 'melee', price: 0,
    desc: 'Sol tık hafif kesik, sağ tık ağır saplama. Sırttan vuruşlar ölümcüldür.',
    damage: [{ range: 999, head: 50, body: 50, legs: 50 }],
    fireRate: 2.2, auto: true, alt: 'heavy', zoom: [], magSize: 0, reserve: 0, reloadTime: 0, equipTime: 0.5,
    spread: { base: 0, perShot: 0, max: 0, move: 0, walk: 0, air: 0, crouchMul: 1, adsMul: 1 },
    recoil: { pattern: [[0, 0]], recovery: 10, resetTime: 0.3, randomness: 0, viewFollow: 0 },
    penetration: 0, moveMul: 1.1, tracer: [1, 1, 1],
    sound: { body: 0, crack: 0, boom: 0, tail: 0, mech: 0, pitch: 1, seed: 1 },
    model: { kind: 'pistol', bodyLen: 0.1, bodyH: 0.02, bodyW: 0.02, barrelLen: 0, barrelR: 0, muzzle: 'none', mag: { type: 'none', len: 0 }, stock: 'none', scope: 'none', handguard: 'none' },
    knife: { light: 50, lightBack: 100, heavy: 75, heavyBack: 150, range: 2.2 },
  },
];

export const WEAPON_MAP = new Map(WEAPONS.map((w) => [w.id, w]));
export function weapon(id: string): WeaponDef {
  const w = WEAPON_MAP.get(id);
  if (!w) throw new Error('unknown weapon ' + id);
  return w;
}
