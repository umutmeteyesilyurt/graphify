export async function run({ shot, step, key, tap, evalJs }) {
  await step(30);
  // aim at dummy at (0,0,5)? player spawns at (0,0.1,18) yaw 0 facing -z
  await shot('s2-01-start');
  // spray at wall straight ahead
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.setAim(0, 0.02); });
  await key('Mouse0', true); await step(30); await key('Mouse0', false);
  await step(2);
  await shot('s2-02-spray');
  const st = await evalJs(() => { const s = window.__nova.screen; return s.dummies.map(d => ({ hp: d.c.hp, alive: d.c.alive })); });
  console.log('dummies', JSON.stringify(st));
  // move forward while firing (running inaccuracy)
  await step(60);
  await key('KeyW', true); await step(20);
  const sp = await evalJs(() => window.__nova.screen.pc.spreadNow);
  console.log('run spread', sp);
  await key('ShiftLeft', true); await step(20);
  console.log('walk spread', await evalJs(() => window.__nova.screen.pc.spreadNow));
  await key('ShiftLeft', false); await key('KeyW', false); await step(20);
  console.log('stand spread', await evalJs(() => window.__nova.screen.pc.spreadNow));
  await key('ControlLeft', true); await step(20);
  console.log('crouch spread', await evalJs(() => window.__nova.screen.pc.spreadNow), 'eye', await evalJs(() => window.__nova.screen.pc.c.eyeHeight));
  await key('ControlLeft', false); await step(20);
  await tap('Space'); await step(10);
  console.log('air y', await evalJs(() => window.__nova.screen.pc.c.pos.y), 'air spread', await evalJs(() => window.__nova.screen.pc.spreadNow));
  await step(40);
  console.log('landed y', await evalJs(() => window.__nova.screen.pc.c.pos.y));
  // shoot dummy behind wood wall (-8,0,-10) through wall at z=-8: walk to x=-8 z=-3
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.c.pos.set(-8, 0.05, -3); pc.setAim(0, -0.06); });
  await step(10);
  await key('Mouse0', true); await step(20); await key('Mouse0', false); await step(3);
  await shot('s2-03-wallbang');
  const d = await evalJs(() => window.__nova.screen.dummies[4].c.hp);
  console.log('wallbang dummy hp', d);
  await tap('KeyK'); await step(5);
  await shot('s2-04-editor');
}
