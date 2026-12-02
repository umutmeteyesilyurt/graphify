export async function run({ shot, step, key, tap, evalJs }) {
  await step(20);
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.c.pos.set(1.5, 0.05, 9.5); pc.setAim(0.25, -0.12); });
  await step(10);
  await shot('s2b-01-dummy-close');
  console.log('calls', await evalJs(() => window.__nova.renderer.stats.calls));
  // headshot test on dummy 0 at (0,0,5): aim at head
  await evalJs(() => { const s = window.__nova.screen; const pc = s.pc; pc.c.pos.set(0, 0.05, 12); const d = s.dummies[0].c; const e = pc.c.eye(); const h = d.headPos(); const dx = h.x-e.x, dy=h.y-e.y, dz=h.z-e.z; pc.setAim(Math.atan2(-dx,-dz), Math.atan2(dy, Math.hypot(dx,dz))); });
  await step(30);
  await tap('Mouse0', 1); await step(3);
  console.log('after headshot dummy0', JSON.stringify(await evalJs(() => { const d = window.__nova.screen.dummies[0].c; return { hp: d.hp, alive: d.alive }; })));
  await shot('s2b-02-headshot');
  await step(40);
  await shot('s2b-03-dead');
}
