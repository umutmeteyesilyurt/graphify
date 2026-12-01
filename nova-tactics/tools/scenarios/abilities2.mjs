// Targeted checks: smoke look, panopticon, kaan devices, amara revive
export async function run({ shot, step, tap, evalJs }) {
  await step(5);
  const setAgent = async (id) => evalJs((id) => { const s = window.__nova.screen; const i = s.constructor && 0; while (s.pc.c.agentId !== id) { s.agentIdx = (s.agentIdx + 1) % 10; s.applyAgent(); } }, id);
  // Selin map smoke viewed from outside
  await setAgent('selin');
  await evalJs(() => { const s = window.__nova.screen; s.pc.c.pos.set(0, 0.05, 14); s.pc.setAim(0, -0.05); });
  await tap('KeyE'); await step(2);
  await evalJs(() => { const m = window.__nova.screen.ab.mode.map; m.points = [new window.__THREE.Vector3(-3, 0, 4), new window.__THREE.Vector3(4, 0, 2)]; m.confirm(); });
  await step(90);
  await shot('a2-selin-smokes');
  // walk into smoke
  await evalJs(() => { const s = window.__nova.screen; s.pc.c.pos.set(-3, 0.05, 4.5); });
  await step(20);
  await shot('a2-inside-smoke');
  await evalJs(() => { window.__nova.screen.sim.clearEntities(); window.__nova.effects.clear(); });
  // Talos panopticon
  await setAgent('talos');
  await evalJs(() => { const s = window.__nova.screen; s.pc.c.pos.set(0, 0.05, 14); s.pc.setAim(0, 0); });
  await tap('KeyX'); await step(70);
  await shot('a2-panopticon');
  await step(150);
  // Kaan: turret on ground nearby, wire on wood wall, camera on wall
  await setAgent('kaan');
  await evalJs(() => { const s = window.__nova.screen; s.pc.c.pos.set(-8, 0.05, -4); s.pc.setAim(0, -0.45); });
  await tap('KeyE'); await step(2); await tap('Mouse0'); await step(5);
  await evalJs(() => { const s = window.__nova.screen; s.pc.setAim(0, 0.0); });
  await tap('KeyC'); await step(2); await tap('Mouse0'); await step(5);
  await tap('KeyQ'); await step(2); await tap('Mouse0'); await step(5);
  await evalJs(() => { const s = window.__nova.screen; s.pc.setAim(Math.PI, -0.3); });
  await tap('KeyX'); await step(2); await tap('Mouse0'); await step(5);
  const r = await evalJs(() => { const s = window.__nova.screen; return { ents: s.sim.entities.map(e => e.label || e.constructor.name), ch: { ...s.pc.c.charges }, ult: s.pc.c.ult }; });
  console.log('kaan', JSON.stringify(r));
  await evalJs(() => { const s = window.__nova.screen; s.pc.setAim(Math.PI * 0.85, -0.1); });
  await step(200);
  await shot('a2-kaan');
  // camera view
  await tap('KeyQ'); await step(5);
  console.log('cam mode', await evalJs(() => window.__nova.screen.ab.mode.kind));
  await shot('a2-kaan-camview');
  await tap('KeyQ'); await step(5);
  // Amara revive: kill a fake ally
  await setAgent('amara');
  await evalJs(() => { const s = window.__nova.screen; const d = s.dummies[0]; d.c.team = 'atk'; d.c.hp = 0; s.sim.kill(d.c, null, 'test', false, false); d.respawnAt = 1e9; s.pc.c.pos.set(0, 0.05, 7.5); s.pc.setAim(0, -0.4); });
  await step(60);
  await tap('KeyX'); await step(100);
  console.log('revived', await evalJs(() => window.__nova.screen.dummies[0].c.alive));
  await shot('a2-amara-revive');
}
