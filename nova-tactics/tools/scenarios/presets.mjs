export async function run({ shot, step, tap, evalJs }) {
  await evalJs(() => { const s = window.__nova.screen; s.pos.set(4, 0.1, 6); s.yaw = 0.2; s.pitch = -0.1; });
  for (const p of ['low', 'medium', 'high', 'ultra']) {
    await evalJs((pp) => { window.__nova_settings?.applyPreset?.(pp); }, p);
    await tap('KeyV');
    await step(6);
    const info = await evalJs(() => ({ preset: JSON.parse(localStorage.getItem('nova-tactics-settings')).graphics.preset, calls: window.__nova.renderer.stats.calls }));
    console.log(JSON.stringify(info));
    await shot('preset-' + info.preset);
  }
}
