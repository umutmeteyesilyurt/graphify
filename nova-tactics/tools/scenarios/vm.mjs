export async function run({ shot, step, key, tap, evalJs }) {
  await step(10);
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.c.pos.set(-3, 0.1, -3); pc.c.vel.set(0, 0, 0); pc.setAim(2.3, -0.1); });
  await step(70);
  await shot('vm-01');
  await key('Mouse0', true); await step(2); await shot('vm-02-fire'); await key('Mouse0', false);
  await step(30);
  await tap('KeyR'); await step(40); await shot('vm-03-reload');
  await step(60);
  await tap('KeyF'); await step(70); await shot('vm-04-inspect');
  await step(240);
  await tap('Digit2'); await step(60); await shot('vm-05-pistol');
  await tap('Digit3'); await step(40); await shot('vm-06-knife');
  await key('Mouse0', true); await step(8); await shot('vm-07-knifeswing'); await key('Mouse0', false);
  await tap('Digit1'); await step(70);
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.c.pos.set(10, 0.1, 18); pc.c.vel.set(0, 0, 0); pc.setAim(0.3, -0.15); });
  await step(4);
  await tap('KeyY'); await step(3); await shot('vm-08-hitglow');
  await tap('KeyG'); await step(5); await shot('vm-09-explosion');
}
