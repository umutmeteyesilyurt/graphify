// Headless smoke test: loads the built game, runs a scripted scenario,
// collects console errors/warnings and saves screenshots.
// Usage: node tools/smoke.mjs <url> <outDir> [scenario]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import fs from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? './shots';
const scenario = process.argv[4] ?? 'default';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__nova && !!window.__nova.screen, null, { timeout: 60000 });
await page.evaluate(() => { window.__nova.paused = true; window.__nova.skipRender = true; });
const t0 = Date.now();
await page.evaluate(() => window.__nova.step(1 / 60));
console.log('first frame ms', Date.now() - t0, 'warnings at boot', logs.filter((l) => l.startsWith('[warning]')).length);
const t1 = Date.now();
await page.evaluate(() => { const g = window.__nova.renderer.gl.getContext(); for (let i = 0; i < 5; i++) { window.__nova.step(1 / 60); g.finish(); } });
console.log('frame ms', (Date.now() - t1) / 5, 'warnings so far', logs.filter((l) => l.startsWith('[warning]')).length);
const shot = async (name) => {
  await page.evaluate(() => { const a = window.__nova; a.skipRender = false; a.step(1 / 60); a.step(1 / 60); a.renderer.gl.getContext().finish(); a.skipRender = true; });
  await page.screenshot({ path: `${out}/${name}.png`, timeout: 90000 });
};
const step = async (frames = 30, dt = 1 / 60) => page.evaluate(([f, d]) => { const a = window.__nova; for (let i = 0; i < f; i++) a.step(d); }, [frames, dt]);
const key = async (code, down) => page.evaluate(([c, d]) => window.__nova.input.simulate(c, d), [code, down]);
const tap = async (code, frames = 2) => { await key(code, true); await step(frames); await key(code, false); await step(1); };
const evalJs = async (fn, arg) => page.evaluate(fn, arg);

const mod = await import(`./scenarios/${scenario}.mjs`);
await mod.run({ page, shot, step, key, tap, evalJs, logs });

const errors = logs.filter((l) => l.startsWith('[error]') || l.startsWith('[pageerror]'));
const warns = logs.filter((l) => l.startsWith('[warning]'));
fs.writeFileSync(`${out}/console.log`, logs.join('\n'));
console.log(`errors: ${errors.length}, warnings: ${warns.length}`);
for (const e of [...errors, ...warns].slice(0, 40)) console.log(e.slice(0, 600));
await browser.close();
