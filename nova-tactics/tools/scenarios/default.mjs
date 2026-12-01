export async function run({ shot, step, key, tap, evalJs }) {
  await step(60);
  await shot('01-start');
  // look around a bit and fire
  await evalJs(() => { const s = window.__nova.screen; s.yaw = 0.6; s.pitch = -0.05; });
  await key('Mouse0', true);
  await step(20);
  await shot('02-firing');
  await step(10);
  await key('Mouse0', false);
  await tap('KeyG');
  await step(6);
  await shot('03-explosion');
  await tap('KeyT');
  await step(80);
  await shot('04-smoke');
  await tap('KeyF');
  await step(60);
  await shot('05-inspect');
  await tap('KeyR');
  await step(50);
  await shot('06-reload');
}
