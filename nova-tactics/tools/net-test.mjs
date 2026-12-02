// Two-tab network test: tab A runs a bot match (observer mode), tab B watches it on #spectate
// through the BroadcastChannel transport. Verifies decoding accuracy, events and the UI.
// Usage: node tools/net-test.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? './shots';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const logs = [];
const A = await ctx.newPage();
const B = await ctx.newPage();
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('console', (m) => logs.push(`${n} [${m.type()}] ${m.text()}`));
  p.on('pageerror', (e) => logs.push(`${n} [pageerror] ${e.message}`));
}
await B.goto(base + '#spectate');
await B.waitForFunction(() => window.__nova?.screen, null, { timeout: 60000 });
await A.goto(base + '#watch=harbor');
await A.waitForFunction(() => window.__nova?.screen?.match, null, { timeout: 60000 });
await A.evaluate(() => { window.__nova.paused = true; window.__nova.skipRender = true; });
// play ~70 s of match time on A in chunks, letting B receive in real time
for (let i = 0; i < 14; i++) {
  await A.evaluate(() => { const a = window.__nova; for (let k = 0; k < 150; k++) a.step(1 / 30); });
  await B.waitForTimeout(120);
}
// compare A's authoritative state with what B decoded
const truth = await A.evaluate(() => window.__nova.screen.match.all.map((c) => ({ id: c.id, x: c.pos.x, z: c.pos.z, hp: Math.ceil(c.hp), alive: c.alive })));
await B.waitForTimeout(300);
const seen = await B.evaluate(() => { const s = window.__nova.screen; const l = s.buf.latest; return { stats: s.stats, roster: s.roster.size, players: l ? l.players.map((p) => ({ id: p.id, x: p.x, z: p.z, hp: p.hp, alive: !!(p.flags & 1) })) : [] }; });
let maxErr = 0, hpMismatch = 0;
for (const t of truth) {
  const p = seen.players.find((q) => q.id === t.id);
  if (!p) { hpMismatch++; continue; }
  maxErr = Math.max(maxErr, Math.hypot(p.x - t.x, p.z - t.z));
  if (p.alive !== t.alive || (t.alive && p.hp !== t.hp)) hpMismatch++;
}
console.log('spectator stats', JSON.stringify(seen.stats), 'roster', seen.roster, 'players', seen.players.length);
console.log('max position error (m)', maxErr.toFixed(3), 'state mismatches', hpMismatch);
await B.screenshot({ path: `${out}/net-spectator.png` });
const errors = logs.filter((l) => l.includes('[error]') || l.includes('[pageerror]'));
console.log(`errors: ${errors.length}`);
for (const e of errors.slice(0, 10)) console.log(e);
await browser.close();
