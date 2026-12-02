// Cycle the four graphics presets in the sandbox; report draw calls / triangles and screenshot each.
export async function run({ shot, step, evalJs }) {
  await step(10);
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.c.pos.set(4, 0.1, 6); pc.c.vel.set(0, 0, 0); pc.setAim(0.2, -0.1); });
  for (const p of ['low', 'medium', 'high', 'ultra']) {
    await evalJs((pp) => window.__setPreset(pp), p);
    await step(6);
    await shot('preset-' + p);
    const info = await evalJs(() => ({ preset: JSON.parse(localStorage.getItem('nova-tactics-settings')).graphics.preset, calls: window.__nova.renderer.stats.calls, tris: window.__nova.renderer.stats.triangles }));
    console.log(JSON.stringify(info));
  }
}
