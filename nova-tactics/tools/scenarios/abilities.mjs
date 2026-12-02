// Cast every ability of every agent in the sandbox; screenshot effects.
export async function run({ shot, step, key, tap, evalJs }) {
  await step(10);
  const agents = await evalJs(() => window.__nova.screen.constructor.name && 10);
  for (let a = 0; a < 10; a++) {
    if (a > 0) { await tap('KeyL'); }
    await evalJs(() => { const s = window.__nova.screen; s.pc.c.pos.set(0, 0.05, 10); s.pc.setAim(0, -0.15); s.pc.c.hp = 60; for (const d of s.dummies) if (!d.c.alive) d.respawnAt = 0; });
    await step(5);
    const name = await evalJs(() => window.__nova.screen.pc.c.agentId);
    const results = [];
    for (const k of ['C', 'Q', 'E', 'X']) {
      const info = await evalJs((k) => {
        const s = window.__nova.screen; const c = s.pc.c;
        const ag = window.__nova_agents?.[c.agentId];
        return null;
      }, k);
      const def = await evalJs((k) => { const s = window.__nova.screen; const A = s.pc.c; return window.__abilityDef ? null : k; }, k);
      // press key
      const before = await evalJs((k) => { const c = window.__nova.screen.pc.c; return k === 'X' ? c.ult : c.charges[k]; }, k);
      await tap('Key' + k);
      await step(2);
      const mode = await evalJs(() => window.__nova.screen.ab.mode.kind);
      if (mode === 'place') { await tap('Mouse0'); await step(2); }
      if (mode === 'map') {
        await evalJs(() => { const m = window.__nova.screen.ab.mode.map; const c = window.__nova.screen.pc.c; m.points = [new window.__THREE.Vector3(c.pos.x + 2, 0, c.pos.z - 10)]; m.confirm(); });
        await step(2);
      }
      const after = await evalJs((k) => { const c = window.__nova.screen.pc.c; return k === 'X' ? c.ult : c.charges[k]; }, k);
      results.push(`${k}:${before}->${after}${mode !== 'idle' ? '(' + mode + ')' : ''}`);
      await step(25);
      if (k === 'Q' || k === 'X') await shot(`ab-${a}-${name}-${k}`);
      await step(30);
    }
    const ents = await evalJs(() => window.__nova.screen.sim.entities.length);
    console.log(name, results.join(' '), 'entities', ents);
    await step(240);
    await evalJs(() => { window.__nova.screen.sim.clearEntities(); });
  }
}
