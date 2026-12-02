export async function run({ shot, step, key, tap, evalJs }) {
  await step(10);
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.c.pos.set(0, 0.05, 12); pc.setAim(0, 0.0); });
  for (let i = 0; i < 12; i++) {
    const t0 = Date.now();
    await tap('KeyN'); await step(90);
    const t1 = Date.now();
    await key('Mouse0', true); await step(24); await key('Mouse0', false);
    const t2 = Date.now();
    await tap('Mouse2'); await step(4);
    const info = await evalJs(() => { const pc = window.__nova.screen.pc; const g = pc.c.gun; return { n: g.def.name, ammo: g.ammo, zoom: pc.zoomLevel, scoped: pc.scoped, spin: g.spin.toFixed(2), calls: window.__nova.renderer.stats.calls }; });
    if (i % 4 === 1) await shot('w-' + i);
    await tap('Mouse2'); await tap('Mouse2'); await step(4);
    const t3 = Date.now();
    console.log(JSON.stringify(info), 'equip', t1 - t0, 'fire', t2 - t1, 'rest', t3 - t2);
  }
  await tap('Digit2'); await step(20);
  for (let i = 0; i < 5; i++) {
    await tap('KeyM'); await step(40);
    await key('Mouse0', true); await step(12); await key('Mouse0', false); await step(10);
    const info = await evalJs(() => { const g = window.__nova.screen.pc.c.gun; return { n: g.def.name, ammo: g.ammo }; });
    console.log(JSON.stringify(info));
    if (i === 2) await shot('p-' + i);
  }
}
