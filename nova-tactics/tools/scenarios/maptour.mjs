// Tour a map: spawn, sites, mid and an overview. URL: #map=<id>
export async function run({ shot, step, evalJs, page }) {
  await step(20);
  const id = await evalJs(() => location.hash.slice(5));
  const info = await evalJs(() => { const m = window.__nova.screen.rt.map; return { sites: m.sites.map(s => s.name), calls: window.__nova.renderer.stats.calls, tris: 0 }; });
  console.log(id, JSON.stringify(info));
  await shot(`${id}-0-spawn`);
  const spots = await evalJs(() => { const m = window.__nova.screen.rt.map; const mid = m.cellCenter(Math.floor(m.w / 2), Math.floor(m.h / 2)); return [...m.sites.map(s => ({ n: s.name, p: s.center.toArray() })), { n: 'mid', p: mid.toArray() }]; });
  for (const s of spots) {
    await evalJs((s) => { const sc = window.__nova.screen; sc.pc.c.pos.set(s.p[0], s.p[1] + 0.1, s.p[2] + 6); sc.pc.c.vel.set(0, 0, 0); sc.pc.setAim(0, -0.12); }, s);
    await step(20);
    await shot(`${id}-${s.n}`);
  }
  // overview
  await evalJs(() => {
    const a = window.__nova; const T = window.__THREE; const m = a.screen.rt.map;
    const w = m.w * 3, h = m.h * 3; const asp = innerWidth / innerHeight; const half = Math.max(w / asp, h) / 2 + 2;
    const cam = new T.OrthographicCamera(-half * asp, half * asp, half, -half, 1, 500);
    cam.position.set(0, 200, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    m.roofs.visible = false;
    a.renderer.setViewCamera(cam);
  });
  await step(2);
  await shot(`${id}-overview`);
  await evalJs(() => { const a = window.__nova; a.renderer.setViewCamera(null); a.screen.rt.map.roofs.visible = true; });
  const calls = await evalJs(() => window.__nova.renderer.stats);
  console.log('stats', JSON.stringify(calls));
}
