import type { RecoilSpec, SpreadSpec, WeaponDef } from './types';
import { rng } from '../core/math';

/**
 * Procedural, deterministic spray pattern. Each weapon gets its own shape:
 * an initial vertical climb followed by a characteristic horizontal sway.
 * Patterns are identical every spray (plus tiny jitter) so they can be learned.
 */
function pattern(o: {
  shots: number; climb: number; climbShots: number; tail?: number; sway: number; swayPeriod: number; swayDelay?: number; bias?: number; seed: number; kick?: number;
}): Array<[number, number]> {
  const r = rng(o.seed);
  const out: Array<[number, number]> = [];
  let phase = r() * Math.PI;
  for (let i = 0; i < o.shots; i++) {
    const k = i < o.climbShots ? Math.min(1, 0.35 + i / Math.max(1, o.climbShots * 0.6)) : 0;
    const pitch = i < o.climbShots ? o.climb * k : o.climb * (o.tail ?? 0.12);
    let yaw = (r() - 0.5) * 0.08;
    if (i >= (o.swayDelay ?? o.climbShots - 1)) {
      phase += (Math.PI * 2) / o.swayPeriod;
      yaw += Math.cos(phase) * o.sway + (o.bias ?? 0);
    }
    if (i === 0) out.push([0, (o.kick ?? 1) * o.climb * 0.6]);
    else out.push([+yaw.toFixed(3), +pitch.toFixed(3)]);
  }
  return out;
}

const sp = (base: number, perShot: number, max: number, move: number, walk: number, air: number, crouchMul = 0.85, adsMul = 0.8): SpreadSpec => ({ base, perShot, max, move, walk, air, crouchMul, adsMul });
const rc = (p: Array<[number, number]>, recovery: number, resetTime: number, randomness: number, viewFollow: number): RecoilSpec => ({ pattern: p, recovery, resetTime, randomness, viewFollow });

export const WEAPONS: WeaponDef[] = [
  // ------------------------------------------------------------ SIDEARMS
  {
    id: 'spark', name: 'KIVILCIM', category: 'sidearm', slot: 'secondary', price: 0,
    desc: 'Herkesin raunda başladığı güvenilir tabanca. Sağ tık: yakın mesafe için 3 mermilik panik atışı.',
    damage: [{ range: 30, head: 78, body: 26, legs: 22 }, { range: 999, head: 66, body: 22, legs: 18 }],
    fireRate: 6.75, auto: false, burst: { count: 3, interval: 0.055, altOnly: true }, alt: 'burst', zoom: [], magSize: 12, reserve: 36, reloadTime: 1.75, equipTime: 0.75,
    spread: sp(0.4, 0.5, 3.2, 2.4, 0.9, 5),
    recoil: rc(pattern({ shots: 12, climb: 1.1, climbShots: 6, sway: 0.35, swayPeriod: 5, seed: 11 }), 16, 0.32, 0.18, 0.35),
    penetration: 0.25, moveMul: 1.0, tracer: [1, 0.85, 0.55],
    sound: { body: 150, crack: 0.55, boom: 0.15, tail: 0.45, mech: 0.6, pitch: 1.15, seed: 101 },
    model: { kind: 'pistol', bodyLen: 0.19, bodyH: 0.042, bodyW: 0.032, barrelLen: 0.012, barrelR: 0.007, muzzle: 'none', mag: { type: 'straight', len: 0.1 }, stock: 'none', scope: 'none', handguard: 'none', slide: true },
  },
  {
    id: 'whisper', name: 'FISILTI', category: 'sidearm', slot: 'secondary', price: 400,
    desc: 'Susturuculu, tam otomatik hızlı tabanca. Sesini zor duyarlar ama menzili kısadır.',
    damage: [{ range: 15, head: 70, body: 24, legs: 20 }, { range: 999, head: 54, body: 18, legs: 15 }],
    fireRate: 10, auto: true, alt: 'none', zoom: [], magSize: 16, reserve: 48, reloadTime: 1.6, equipTime: 0.7, silenced: true,
    spread: sp(0.55, 0.45, 3.5, 1.6, 0.6, 4),
    recoil: rc(pattern({ shots: 16, climb: 0.55, climbShots: 7, sway: 0.5, swayPeriod: 6, bias: 0.05, seed: 12 }), 14, 0.3, 0.2, 0.3),
    penetration: 0.25, moveMul: 1.0, tracer: [0.7, 1, 0.85],
    sound: { body: 170, crack: 0, boom: 0, tail: 0.2, mech: 0.8, pitch: 1.2, suppressed: true, seed: 102 },
    model: { kind: 'pistol', bodyLen: 0.2, bodyH: 0.04, bodyW: 0.03, barrelLen: 0.12, barrelR: 0.014, muzzle: 'suppressor', mag: { type: 'straight', len: 0.13 }, stock: 'none', scope: 'none', handguard: 'none', slide: true },
  },
  {
    id: 'triad', name: 'ÜÇLÜ', category: 'sidearm', slot: 'secondary', price: 450,
    desc: 'Her tetikte 3 mermilik seri atan tabanca. Kafaya tam bir seri ölümcüldür.',
    damage: [{ range: 20, head: 72, body: 24, legs: 20 }, { range: 999, head: 60, body: 20, legs: 17 }],
    fireRate: 3.0, auto: false, burst: { count: 3, interval: 0.05 }, alt: 'none', zoom: [], magSize: 18, reserve: 54, reloadTime: 1.85, equipTime: 0.75,
    spread: sp(0.45, 0.35, 2.6, 2.2, 0.8, 5),
    recoil: rc(pattern({ shots: 18, climb: 0.7, climbShots: 3, sway: 0.2, swayPeriod: 3, seed: 13 }), 18, 0.25, 0.12, 0.35),
    penetration: 0.3, moveMul: 1.0, tracer: [1, 0.8, 0.5],
    sound: { body: 135, crack: 0.65, boom: 0.25, tail: 0.5, mech: 0.5, pitch: 1.05, seed: 103 },
    model: { kind: 'pistol', bodyLen: 0.22, bodyH: 0.046, bodyW: 0.034, barrelLen: 0.03, barrelR: 0.008, muzzle: 'flash', mag: { type: 'straight', len: 0.14 }, stock: 'none', scope: 'none', handguard: 'none', slide: true, extras: ['laser'] },
  },
  {
    id: 'hail', name: 'DOLU', category: 'sidearm', slot: 'secondary', price: 500,
    desc: 'Kısa namlulu saçma tabancası. Köşe tutarken burun buruna mesafede yıkıcı.',
    damage: [{ range: 9, head: 22, body: 11, legs: 9 }, { range: 999, head: 12, body: 6, legs: 5 }],
    fireRate: 3.3, auto: false, alt: 'none', zoom: [], magSize: 5, reserve: 15, reloadTime: 1.9, equipTime: 0.75, pellets: 10, pelletSpread: 3.6,
    spread: sp(0.3, 0.2, 1.5, 0.8, 0.4, 2, 1, 1),
    recoil: rc(pattern({ shots: 5, climb: 2.2, climbShots: 2, sway: 0.3, swayPeriod: 2, seed: 14 }), 22, 0.4, 0.2, 0.55),
    penetration: 0.15, moveMul: 1.0, tracer: [1, 0.75, 0.4],
    sound: { body: 110, crack: 0.5, boom: 0.6, tail: 0.6, mech: 0.6, pitch: 0.9, pellets: true, seed: 104 },
    model: { kind: 'pistol', bodyLen: 0.2, bodyH: 0.055, bodyW: 0.04, barrelLen: 0.05, barrelR: 0.014, muzzle: 'wide', mag: { type: 'cylinder', len: 0.05 }, stock: 'none', scope: 'none', handguard: 'none', slide: false, extras: ['shell'] },
  },
  {
    id: 'verdict', name: 'HÜKÜM', category: 'sidearm', slot: 'secondary', price: 800,
    desc: 'Ağır kalibreli tabanca. Zırhlı rakibi bile kafadan tek mermide indirir; yavaş ama acımasız.',
    damage: [{ range: 30, head: 159, body: 55, legs: 47 }, { range: 999, head: 145, body: 50, legs: 43 }],
    fireRate: 2.4, auto: false, alt: 'none', zoom: [], magSize: 7, reserve: 21, reloadTime: 2.25, equipTime: 0.8,
    spread: sp(0.3, 1.4, 4.5, 3.2, 1.4, 6),
    recoil: rc(pattern({ shots: 7, climb: 3.2, climbShots: 3, sway: 0.6, swayPeriod: 3, seed: 15, kick: 1.3 }), 14, 0.55, 0.3, 0.45),
    penetration: 0.9, moveMul: 0.98, tracer: [1, 0.7, 0.35],
    sound: { body: 85, crack: 1.0, boom: 0.9, tail: 1.1, mech: 0.7, pitch: 0.85, seed: 105 },
    model: { kind: 'pistol', bodyLen: 0.25, bodyH: 0.055, bodyW: 0.038, barrelLen: 0.05, barrelR: 0.011, muzzle: 'brake', mag: { type: 'straight', len: 0.11 }, stock: 'none', scope: 'none', handguard: 'none', slide: true, extras: ['fins'] },
  },
  // ------------------------------------------------------------ SMGs
  {
    id: 'hornet', name: 'ARI', category: 'smg', slot: 'primary', price: 950,
    desc: 'Hafif ve çok hızlı ateş eden hafif makineli. Koşarken bile isabetlidir; uzak mesafede zayıflar.',
    damage: [{ range: 12, head: 62, body: 24, legs: 20 }, { range: 999, head: 50, body: 19, legs: 16 }],
    fireRate: 14.5, auto: true, alt: 'ads', zoom: [1.15], magSize: 30, reserve: 90, reloadTime: 2.25, equipTime: 0.75,
    spread: sp(0.75, 0.22, 3.8, 1.4, 0.55, 3, 0.85, 0.75),
    recoil: rc(pattern({ shots: 30, climb: 0.38, climbShots: 9, sway: 0.42, swayPeriod: 9, bias: -0.04, seed: 21 }), 15, 0.3, 0.2, 0.35),
    penetration: 0.3, moveMul: 1.0, tracer: [1, 0.9, 0.6],
    sound: { body: 160, crack: 0.5, boom: 0.15, tail: 0.5, mech: 0.3, pitch: 1.25, seed: 201 },
    model: { kind: 'smg', bodyLen: 0.3, bodyH: 0.07, bodyW: 0.045, barrelLen: 0.1, barrelR: 0.01, muzzle: 'flash', mag: { type: 'straight', len: 0.18, angle: 0.0, at: 0.0 }, stock: 'folding', scope: 'none', handguard: 'slim' },
  },
  {
    id: 'falcon', name: 'ŞAHİN', category: 'smg', slot: 'primary', price: 1600,
    desc: 'Dürbünlü, dengeli hafif makineli. Sağ tık ile 1.5x nişan; orta mesafeye güvenle uzanır.',
    damage: [{ range: 20, head: 78, body: 28, legs: 24 }, { range: 999, head: 68, body: 24, legs: 20 }],
    fireRate: 13.3, auto: true, alt: 'ads', zoom: [1.5], magSize: 30, reserve: 90, reloadTime: 2.25, equipTime: 0.75,
    spread: sp(0.4, 0.18, 3.2, 1.8, 0.7, 4, 0.85, 0.55),
    recoil: rc(pattern({ shots: 30, climb: 0.42, climbShots: 10, sway: 0.32, swayPeriod: 11, bias: 0.03, seed: 22 }), 15, 0.32, 0.15, 0.4),
    penetration: 0.45, moveMul: 0.97, tracer: [0.9, 0.95, 1],
    sound: { body: 140, crack: 0.65, boom: 0.25, tail: 0.6, mech: 0.35, pitch: 1.1, seed: 202 },
    model: { kind: 'smg', bodyLen: 0.34, bodyH: 0.075, bodyW: 0.048, barrelLen: 0.14, barrelR: 0.011, muzzle: 'shroud', mag: { type: 'curved', len: 0.16, angle: 0.25, at: 0.05 }, stock: 'skeleton', scope: 'x2', handguard: 'vented' },
  },
  // ------------------------------------------------------------ SHOTGUNS
  {
    id: 'slap', name: 'TOKAT', category: 'shotgun', slot: 'primary', price: 900,
    desc: 'Ucuz, yarı otomatik pompalı. Dar koridorlarda ekonomi raundunun kurtarıcısı.',
    damage: [{ range: 8, head: 26, body: 13, legs: 11 }, { range: 14, head: 18, body: 9, legs: 8 }, { range: 999, head: 8, body: 4, legs: 3 }],
    fireRate: 2.5, auto: false, alt: 'none', zoom: [], magSize: 7, reserve: 21, reloadTime: 2.4, equipTime: 1.0, pellets: 12, pelletSpread: 3.4,
    spread: sp(0.2, 0.2, 1, 0.6, 0.3, 2, 1, 1),
    recoil: rc(pattern({ shots: 7, climb: 2.6, climbShots: 2, sway: 0.4, swayPeriod: 2, seed: 31 }), 20, 0.5, 0.3, 0.6),
    penetration: 0.2, moveMul: 0.95, tracer: [1, 0.8, 0.45],
    sound: { body: 80, crack: 0.6, boom: 1.0, tail: 0.9, mech: 0.4, pitch: 0.8, pellets: true, seed: 301 },
    model: { kind: 'shotgun', bodyLen: 0.36, bodyH: 0.07, bodyW: 0.05, barrelLen: 0.42, barrelR: 0.014, muzzle: 'wide', mag: { type: 'tube', len: 0.3 }, stock: 'solid', scope: 'none', handguard: 'pump', extras: ['shell'] },
  },
  {
    id: 'storm', name: 'FIRTINA', category: 'shotgun', slot: 'primary', price: 1850,
    desc: 'Tam otomatik, tamburlu pompalı. Bir siteyi tek başına süpürecek kadar yüksek atış hızı.',
    damage: [{ range: 10, head: 30, body: 15, legs: 12 }, { range: 16, head: 20, body: 10, legs: 8 }, { range: 999, head: 9, body: 4, legs: 3 }],
    fireRate: 4.0, auto: true, alt: 'none', zoom: [], magSize: 10, reserve: 30, reloadTime: 2.6, equipTime: 1.1, pellets: 9, pelletSpread: 3.0,
    spread: sp(0.25, 0.3, 1.5, 0.7, 0.35, 2.2, 1, 1),
    recoil: rc(pattern({ shots: 10, climb: 1.6, climbShots: 4, sway: 0.7, swayPeriod: 4, seed: 32 }), 18, 0.4, 0.25, 0.55),
    penetration: 0.25, moveMul: 0.92, tracer: [1, 0.7, 0.4],
    sound: { body: 70, crack: 0.7, boom: 1.0, tail: 0.8, mech: 0.3, pitch: 0.85, pellets: true, seed: 302 },
    model: { kind: 'shotgun', bodyLen: 0.4, bodyH: 0.085, bodyW: 0.055, barrelLen: 0.32, barrelR: 0.016, muzzle: 'brake', mag: { type: 'drum', len: 0.07, at: 0.05 }, stock: 'bullpup', scope: 'reddot', handguard: 'heavy', extras: ['drumguard'] },
  },
  // ------------------------------------------------------------ RIFLES
  {
    id: 'jackal', name: 'ÇAKAL', category: 'rifle', slot: 'primary', price: 1500,
    desc: 'Ucuz, yarı otomatik tüfek. Sabırlı ve isabetli oyuncunun yarı alım raundu silahı.',
    damage: [{ range: 999, head: 125, body: 42, legs: 35 }],
    fireRate: 5.5, auto: false, alt: 'ads', zoom: [1.25], magSize: 15, reserve: 45, reloadTime: 2.4, equipTime: 0.95,
    spread: sp(0.12, 0.6, 3.0, 4.5, 1.4, 7, 0.85, 0.6),
    recoil: rc(pattern({ shots: 15, climb: 1.4, climbShots: 4, sway: 0.25, swayPeriod: 4, seed: 41 }), 16, 0.3, 0.12, 0.45),
    penetration: 0.95, moveMul: 0.95, tracer: [1, 0.85, 0.5],
    sound: { body: 100, crack: 0.9, boom: 0.5, tail: 0.95, mech: 0.6, pitch: 1.0, seed: 401 },
    model: { kind: 'rifle', bodyLen: 0.4, bodyH: 0.075, bodyW: 0.048, barrelLen: 0.38, barrelR: 0.011, muzzle: 'flash', mag: { type: 'straight', len: 0.13 }, stock: 'thumbhole', scope: 'none', handguard: 'slim', extras: ['fins'] },
  },
  {
    id: 'bolt', name: 'ŞİMŞEK', category: 'rifle', slot: 'primary', price: 2050,
    desc: 'Dürbünlü, 3’lü seri atan tüfek. Sağ tık ile 1.35x nişan; orta mesafede çok isabetli.',
    damage: [{ range: 999, head: 116, body: 35, legs: 30 }],
    fireRate: 3.6, auto: false, burst: { count: 3, interval: 0.065 }, alt: 'ads', zoom: [1.35], magSize: 24, reserve: 72, reloadTime: 2.5, equipTime: 1.0,
    spread: sp(0.15, 0.25, 2.2, 4.8, 1.5, 7, 0.85, 0.5),
    recoil: rc(pattern({ shots: 24, climb: 0.55, climbShots: 3, sway: 0.15, swayPeriod: 3, seed: 42 }), 18, 0.28, 0.1, 0.4),
    penetration: 1.0, moveMul: 0.95, tracer: [0.6, 0.9, 1],
    sound: { body: 115, crack: 0.85, boom: 0.45, tail: 0.85, mech: 0.35, pitch: 1.05, energy: true, seed: 402 },
    model: { kind: 'rifle', bodyLen: 0.44, bodyH: 0.08, bodyW: 0.05, barrelLen: 0.32, barrelR: 0.011, muzzle: 'brake', mag: { type: 'box', len: 0.1, at: 0.25 }, stock: 'bullpup', scope: 'x2', handguard: 'heavy', extras: ['coil'] },
  },
  {
    id: 'widow', name: 'KARAKURT', category: 'rifle', slot: 'primary', price: 2900,
    desc: 'Her mesafede kafadan tek atış. Bedeli: sert, dikine tırmanan ve sonra savrulan sekme deseni.',
    damage: [{ range: 999, head: 160, body: 40, legs: 34 }],
    fireRate: 9.75, auto: true, alt: 'ads', zoom: [1.25], magSize: 25, reserve: 75, reloadTime: 2.5, equipTime: 1.0,
    spread: sp(0.18, 0.2, 3.5, 5.2, 1.6, 8, 0.8, 0.75),
    recoil: rc(pattern({ shots: 25, climb: 0.95, climbShots: 9, tail: 0.18, sway: 0.85, swayPeriod: 7, bias: -0.08, seed: 43 }), 13, 0.42, 0.14, 0.42),
    penetration: 1.1, moveMul: 0.95, tracer: [1, 0.75, 0.4],
    sound: { body: 88, crack: 1.0, boom: 0.75, tail: 1.0, mech: 0.45, pitch: 0.92, seed: 403 },
    model: { kind: 'rifle', bodyLen: 0.42, bodyH: 0.08, bodyW: 0.05, barrelLen: 0.36, barrelR: 0.012, muzzle: 'brake', mag: { type: 'curved', len: 0.17, angle: 0.4 }, stock: 'solid', scope: 'none', handguard: 'rail', extras: ['carry'] },
  },
  {
    id: 'breeze', name: 'MELTEM', category: 'rifle', slot: 'primary', price: 2900,
    desc: 'Susturuculu, kontrolü kolay tüfek. Yumuşak sekme deseni ve gizli namlu alevi; uzakta biraz zayıflar.',
    damage: [{ range: 15, head: 156, body: 39, legs: 33 }, { range: 30, head: 140, body: 35, legs: 29 }, { range: 999, head: 124, body: 31, legs: 26 }],
    fireRate: 11, auto: true, alt: 'ads', zoom: [1.25], magSize: 30, reserve: 90, reloadTime: 2.5, equipTime: 1.0, silenced: true,
    spread: sp(0.15, 0.16, 2.8, 4.8, 1.5, 7.5, 0.8, 0.75),
    recoil: rc(pattern({ shots: 30, climb: 0.5, climbShots: 10, tail: 0.1, sway: 0.38, swayPeriod: 10, bias: 0.02, seed: 44 }), 15, 0.38, 0.1, 0.42),
    penetration: 1.0, moveMul: 0.95, tracer: [0.75, 1, 0.8],
    sound: { body: 120, crack: 0, boom: 0, tail: 0.3, mech: 0.9, pitch: 1.0, suppressed: true, seed: 404 },
    model: { kind: 'rifle', bodyLen: 0.4, bodyH: 0.078, bodyW: 0.05, barrelLen: 0.26, barrelR: 0.011, muzzle: 'suppressor', mag: { type: 'curved', len: 0.15, angle: 0.25 }, stock: 'skeleton', scope: 'reddot', handguard: 'vented' },
  },
  // ------------------------------------------------------------ SNIPERS
  {
    id: 'needle', name: 'İĞNE', category: 'sniper', slot: 'primary', price: 1100,
    desc: 'Ucuz, hızlı, tek atışlık keskin nişancı. 3.5x dürbün; kafaya tek atış, hızlı sürgü.',
    damage: [{ range: 999, head: 202, body: 101, legs: 85 }],
    fireRate: 1.5, auto: false, alt: 'zoom', zoom: [3.5], magSize: 5, reserve: 15, reloadTime: 2.5, equipTime: 1.0,
    spread: sp(4.0, 0, 0, 6, 3, 9, 0.9, 0.02),
    recoil: rc(pattern({ shots: 5, climb: 3, climbShots: 1, sway: 0.4, swayPeriod: 2, seed: 51 }), 20, 0.7, 0.3, 0.7),
    penetration: 1.2, moveMul: 0.92, tracer: [0.85, 0.95, 1],
    sound: { body: 95, crack: 1.0, boom: 0.6, tail: 1.3, mech: 0.6, pitch: 1.05, seed: 501 },
    model: { kind: 'sniper', bodyLen: 0.4, bodyH: 0.07, bodyW: 0.045, barrelLen: 0.5, barrelR: 0.01, muzzle: 'flash', mag: { type: 'straight', len: 0.07 }, stock: 'skeleton', scope: 'sniper', handguard: 'slim' },
  },
  {
    id: 'summit', name: 'ZİRVE', category: 'sniper', slot: 'primary', price: 4700,
    desc: 'Ağır keskin nişancı tüfeği. Gövdeye tek atışta öldürür, kalın duvarları deler. İki kademeli dürbün (2.5x / 5x).',
    damage: [{ range: 999, head: 255, body: 150, legs: 127 }],
    fireRate: 0.6, auto: false, alt: 'zoom2', zoom: [2.5, 5], magSize: 5, reserve: 10, reloadTime: 3.7, equipTime: 1.3,
    spread: sp(6.0, 0, 0, 9, 4, 12, 0.9, 0.012),
    recoil: rc(pattern({ shots: 5, climb: 5, climbShots: 1, sway: 0.6, swayPeriod: 2, seed: 52 }), 14, 1.4, 0.4, 0.75),
    penetration: 2.4, moveMul: 0.88, tracer: [1, 0.6, 0.3],
    sound: { body: 60, crack: 1.0, boom: 1.0, tail: 1.8, mech: 0.8, pitch: 0.8, seed: 502 },
    model: { kind: 'sniper', bodyLen: 0.48, bodyH: 0.085, bodyW: 0.055, barrelLen: 0.62, barrelR: 0.015, muzzle: 'brake', mag: { type: 'box', len: 0.08, at: 0.1 }, stock: 'thumbhole', scope: 'sniper', handguard: 'heavy', extras: ['bipod', 'heatsink'] },
  },
  // ------------------------------------------------------------ HEAVY
  {
    id: 'bulwark', name: 'SİPER', category: 'heavy', slot: 'primary', price: 2000,
    desc: 'Orta boy makineli tüfek. 50 mermilik şarjör ile duvar arkasını taramak için ideal.',
    damage: [{ range: 30, head: 79, body: 33, legs: 27 }, { range: 999, head: 72, body: 30, legs: 25 }],
    fireRate: 10, auto: true, alt: 'ads', zoom: [1.25], magSize: 50, reserve: 100, reloadTime: 3.2, equipTime: 1.25,
    spread: sp(0.7, 0.13, 4.0, 4.5, 2.0, 8, 0.8, 0.7),
    recoil: rc(pattern({ shots: 50, climb: 0.42, climbShots: 12, tail: 0.08, sway: 0.55, swayPeriod: 14, bias: 0.03, seed: 61 }), 12, 0.45, 0.15, 0.4),
    penetration: 1.4, moveMul: 0.88, tracer: [1, 0.75, 0.4],
    sound: { body: 92, crack: 0.85, boom: 0.65, tail: 1.0, mech: 0.5, pitch: 0.95, seed: 601 },
    model: { kind: 'lmg', bodyLen: 0.48, bodyH: 0.09, bodyW: 0.06, barrelLen: 0.42, barrelR: 0.014, muzzle: 'shroud', mag: { type: 'box', len: 0.12, at: 0.15 }, stock: 'solid', scope: 'reddot', handguard: 'vented', extras: ['bipod', 'carry'] },
  },
  {
    id: 'vortex', name: 'GİRDAP', category: 'heavy', slot: 'primary', price: 3200,
    desc: 'Döner namlulu büyük makineli. Ateş ettikçe ısınır ve hızlanır; 100 mermilik dev şarjör.',
    damage: [{ range: 30, head: 88, body: 32, legs: 26 }, { range: 999, head: 79, body: 29, legs: 24 }],
    fireRate: 6.6, auto: true, alt: 'ads', zoom: [1.25], magSize: 100, reserve: 200, reloadTime: 5.0, equipTime: 1.25, spinUp: { maxFireRate: 15.5, spinTime: 1.6 },
    spread: sp(0.8, 0.09, 4.2, 4.5, 2.2, 8, 0.8, 0.7),
    recoil: rc(pattern({ shots: 60, climb: 0.32, climbShots: 14, tail: 0.06, sway: 0.65, swayPeriod: 18, bias: -0.02, seed: 62 }), 11, 0.5, 0.18, 0.38),
    penetration: 1.6, moveMul: 0.85, tracer: [1, 0.55, 0.3],
    sound: { body: 78, crack: 0.8, boom: 0.85, tail: 0.9, mech: 0.3, pitch: 0.9, energy: true, seed: 602 },
    model: { kind: 'lmg', bodyLen: 0.5, bodyH: 0.1, bodyW: 0.065, barrelLen: 0.38, barrelR: 0.014, muzzle: 'none', mag: { type: 'drum', len: 0.09, at: 0.12 }, stock: 'bullpup', scope: 'reddot', handguard: 'none', extras: ['spin', 'heatsink', 'drumguard'] },
  },
  // ------------------------------------------------------------ MELEE
  {
    id: 'knife', name: 'BIÇAK', category: 'melee', slot: 'melee', price: 0,
    desc: 'Sol tık hafif kesik, sağ tık ağır saplama. Sırttan vuruşlar çok daha ölümcüldür. Her ajanın kendi bıçak tasarımı vardır.',
    damage: [{ range: 999, head: 50, body: 50, legs: 50 }],
    fireRate: 2.2, auto: true, alt: 'heavy', zoom: [], magSize: 0, reserve: 0, reloadTime: 0, equipTime: 0.5,
    spread: sp(0, 0, 0, 0, 0, 0, 1, 1),
    recoil: rc([[0, 0]], 10, 0.3, 0, 0),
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

export const BUYABLE = WEAPONS.filter((w) => w.category !== 'melee');

export const ARMOR = {
  light: { name: 'Hafif Zırh', price: 400, amount: 25 },
  heavy: { name: 'Ağır Zırh', price: 1000, amount: 50 },
} as const;
