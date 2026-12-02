export async function run({ step, tap, evalJs }) {
  await step(5);
  await evalJs(() => { const s = window.__nova.screen; while (s.pc.c.agentId !== 'kaan') { s.agentIdx = (s.agentIdx + 1) % 10; s.applyAgent(); } s.pc.c.pos.set(-8, 0.05, -4); s.pc.setAim(0, 0.0); });
  await step(3);
  await tap('KeyQ'); await step(2);
  console.log('mode', await evalJs(() => JSON.stringify(window.__nova.screen.ab.mode)));
  await tap('Mouse0'); await step(3);
  console.log('after', await evalJs(() => { const s = window.__nova.screen; return JSON.stringify({ mode: s.ab.mode.kind, q: s.pc.c.charges.Q, ents: s.sim.entities.length, locked: document.pointerLockElement != null }); }));
}
