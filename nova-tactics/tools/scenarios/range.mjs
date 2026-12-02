export async function run({ shot, step, key, tap, evalJs }) {
  await step(20);
  await shot('range-01-spawn');
  // aim at static target & fire
  await evalJs(() => { const s = window.__nova.screen; const t = s.targets[0].c; const e = s.pc.c.eye(); const h = t.chestPos(); const dx = h.x-e.x, dy=h.y-e.y, dz=h.z-e.z; s.pc.setAim(Math.atan2(-dx,-dz), Math.atan2(dy, Math.hypot(dx,dz))); });
  await key('Mouse0', true); await step(20); await key('Mouse0', false); await step(10);
  console.log('stats', JSON.stringify(await evalJs(() => window.__nova.screen.stats)));
  // look at spray board
  await evalJs(() => { const s = window.__nova.screen; const b = s.board.position; const e = s.pc.c.eye(); const dx=b.x-e.x, dy=b.y-e.y, dz=b.z-e.z; s.pc.setAim(Math.atan2(-dx,-dz), Math.atan2(dy, Math.hypot(dx,dz)) - 0.08); });
  await step(60);
  await key('Mouse0', true); await step(30); await key('Mouse0', false); await step(5);
  await shot('range-02-board');
  // defuse practice
  await evalJs(() => { const s = window.__nova.screen; const c = s.consoles[0]; s.pc.c.pos.copy(c.pos).add(new window.__THREE.Vector3(0, 0.05, 1.5)); s.pc.setAim(Math.PI, -0.2); });
  await step(5);
  await tap('KeyG'); await step(5);
  console.log('spike', await evalJs(() => window.__nova.screen.spike.state));
  await evalJs(() => { const s = window.__nova.screen; s.pc.c.pos.copy(s.spike.pos).add(new window.__THREE.Vector3(0, 0.05, 1.2)); s.pc.setAim(0, -0.6); });
  await step(5);
  await key('KeyG', true); await step(200);
  await shot('range-03-defusing');
  await step(260); await key('KeyG', false); await step(5);
  console.log('after defuse', await evalJs(() => window.__nova.screen.spike.state));
  // plant practice
  await evalJs(() => { const s = window.__nova.screen; const c = s.consoles[1]; s.pc.c.pos.copy(c.pos).add(new window.__THREE.Vector3(0, 0.05, 1.5)); });
  await step(5); await tap('KeyG'); await step(40);
  await evalJs(() => { const s = window.__nova.screen; s.pc.c.pos.copy(s.rt.map.sites[0].center).add(new window.__THREE.Vector3(1, 0.05, 1)); });
  await step(10);
  await key('Mouse0', true); await step(150);
  await shot('range-04-planting');
  await step(120); await key('Mouse0', false); await step(5);
  console.log('after plant', await evalJs(() => window.__nova.screen.spike.state), await evalJs(() => window.__nova.screen.pc.c.slot));
  await tap('KeyB'); await step(3);
  await shot('range-05-panel');
}
