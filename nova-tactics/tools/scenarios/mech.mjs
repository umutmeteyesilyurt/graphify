export async function run({ step, tap, evalJs, shot }) {
  await step(10);
  const id = await evalJs(() => location.hash.slice(5));
  const r = await evalJs(() => {
    const s = window.__nova.screen; const m = s.rt.mech; const T = window.__THREE;
    return { doors: m.doors.length, teles: m.teles.length, ones: s.rt.map.oneWays.length, barriers: m.barriers.length };
  });
  console.log(id, JSON.stringify(r));
  if (r.doors) {
    await evalJs(() => { const s = window.__nova.screen; const d = s.rt.mech.doors[0]; s.pc.c.pos.copy(d.center).add(new window.__THREE.Vector3(2.5, -d.box.half.y + 0.05, 0)); });
    await step(3); await tap('KeyG'); await step(120);
    console.log('door open?', await evalJs(() => window.__nova.screen.rt.mech.doors[0].open), 'enabled', await evalJs(() => window.__nova.screen.rt.mech.doors[0].box.enabled));
    await shot(id + '-door');
  }
  if (r.teles) {
    await evalJs(() => { const s = window.__nova.screen; const t = s.rt.mech.teles[0]; s.pc.c.pos.copy(t.a).add(new window.__THREE.Vector3(0, 0.05, 0)); });
    await step(60);
    console.log('teleported dist to b', await evalJs(() => { const s = window.__nova.screen; return s.pc.c.pos.distanceTo(s.rt.mech.teles[0].b).toFixed(2); }));
    await shot(id + '-tele');
  }
  if (r.ones) {
    // walk through in allowed dir, then try back
    const res = await evalJs(() => {
      const s = window.__nova.screen; const o = s.rt.map.oneWays[0]; const T = window.__THREE; const c = s.pc.c;
      const start = o.center.clone().addScaledVector(o.dir, -2.5); start.y = o.center.y - o.half.y + 0.05;
      c.pos.copy(start); c.vel.set(0, 0, 0);
      const a = window.__nova; a.input.simulate('KeyW', true);
      s.pc.setAim(Math.atan2(-o.dir.x, -o.dir.z), 0);
      for (let i = 0; i < 90; i++) a.step(1 / 60);
      const passed = c.pos.clone().sub(o.center).dot(o.dir);
      s.pc.setAim(Math.atan2(o.dir.x, o.dir.z), 0);
      for (let i = 0; i < 90; i++) a.step(1 / 60);
      a.input.simulate('KeyW', false);
      const back = c.pos.clone().sub(o.center).dot(o.dir);
      return { passed: passed.toFixed(2), back: back.toFixed(2) };
    });
    console.log('oneway forward side', res.passed, 'after trying back', res.back);
    await shot(id + '-oneway');
  }
}
