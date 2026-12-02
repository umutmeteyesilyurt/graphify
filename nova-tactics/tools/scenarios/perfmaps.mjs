// Per-map render cost: draw calls / triangles for each graphics preset, plus simulation CPU time.
export async function run({ step, evalJs }) {
  await step(5);
  await evalJs(() => { const m = window.__nova.screen.match; m.phaseT = 0.1; });
  await step(450, 1 / 30); // bots spread into the map
  const res = await evalJs(() => {
    const a = window.__nova; const S = a.settingsRef ?? null;
    const out = {};
    // simulation-only cost (no rendering)
    a.skipRender = true;
    let t0 = performance.now();
    for (let i = 0; i < 120; i++) a.step(1 / 60);
    out.simMs = +((performance.now() - t0) / 120).toFixed(2);
    let meshes = 0, casters = 0, tris = 0;
    a.renderer.scene.traverse((o) => { if (o.isMesh && o.visible) { meshes++; if (o.castShadow) casters++; } });
    out.meshes = meshes; out.casters = casters;
    a.skipRender = false;
    for (const p of ['low', 'medium', 'high', 'ultra']) {
      window.__setPreset(p);
      a.step(1 / 60); a.step(1 / 60);
      const g = a.renderer.gl.getContext(); g.finish();
      out[p] = { calls: a.renderer.stats.calls, tris: Math.round(a.renderer.stats.triangles / 1000) + 'k' };
    }
    a.skipRender = true;
    return out;
  });
  console.log('PERF ' + JSON.stringify(res));
}
