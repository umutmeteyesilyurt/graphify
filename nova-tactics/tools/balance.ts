// Balance report: shots-to-kill and time-to-kill per weapon for each armor level.
// Build & run: npx rolldown tools/balance.ts --file /tmp/balance.mjs && node /tmp/balance.mjs
import { WEAPONS } from '../src/weapons/WeaponDefs';
import type { WeaponDef } from '../src/weapons/types';

function dmgAt(def: WeaponDef, dist: number, zone: 'head' | 'body' | 'legs') {
  for (const b of def.damage) if (dist <= b.range) return b[zone];
  return def.damage[def.damage.length - 1][zone];
}

function shotsToKill(def: WeaponDef, dist: number, zone: 'head' | 'body' | 'legs', armor: number) {
  let hp = 100, ar = armor, n = 0;
  const pellets = def.pellets ?? 1;
  const hitFrac = pellets > 1 ? Math.max(0.15, Math.min(1, 6 / Math.max(1, dist))) : 1; // rough pellet hit ratio
  while (hp > 0 && n < 60) {
    let a = dmgAt(def, dist, zone) * pellets * hitFrac;
    if (ar > 0) { const ab = Math.min(ar, a * 0.66); ar -= ab; a -= ab; }
    hp -= a;
    n++;
  }
  return n;
}

const rows: string[] = [];
const pad = (s: string | number, n: number) => String(s).padEnd(n);
rows.push([pad('silah', 10), pad('fiyat', 6), pad('atış/s', 7), pad('DPS10', 6), pad('G/H0', 6), pad('G/H50', 6), pad('K50@10', 7), pad('K50@40', 7), pad('TTK50 gövde', 12), pad('TTK50 kafa', 10)].join(''));
for (const w of WEAPONS) {
  if (!w.damage?.length || w.category === 'melee') continue;
  const rate = w.fireRate;
  const b0 = shotsToKill(w, 10, 'body', 0), b50 = shotsToKill(w, 10, 'body', 50);
  const h10 = shotsToKill(w, 10, 'head', 50), h40 = shotsToKill(w, 40, 'head', 50);
  const dps = Math.round(dmgAt(w, 10, 'body') * (w.pellets ?? 1) * rate);
  rows.push([pad(w.name, 10), pad(w.price, 6), pad(rate, 7), pad(dps, 6), pad(b0, 6), pad(b50, 6), pad(h10, 7), pad(h40, 7), pad(((b50 - 1) / rate).toFixed(2) + 's', 12), pad(((h10 - 1) / rate).toFixed(2) + 's', 10)].join(''));
}
console.log(rows.join('\n'));
