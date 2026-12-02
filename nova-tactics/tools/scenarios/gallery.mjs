export async function run({ shot, step, evalJs }) {
  for (const skin of [0, 1, 2, 3]) {
    await evalJs((s) => { const g = window.__nova.screen; g.skin = s; g.build(); }, skin);
    await step(3);
    await shot('gallery-' + skin);
  }
}
