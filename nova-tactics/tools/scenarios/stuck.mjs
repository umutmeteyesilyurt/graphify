// Detect bots stuck while moving.
export async function run({ step, evalJs }) {
  await step(5);
  await evalJs(() => {
    const s = window.__nova.screen; const m = s.match; s.me.invulnerable = true;
    const fix = () => { if (m.spike.carrier === s.me) { const o = m.all.find(c => c.team === 'atk' && c !== s.me); if (o) m.spike.give(o); } };
    m.events.on('buyEnd', fix); fix();
    window.__stuck = []; window.__track = new Map();
  });
  for (let k = 0; k < 40; k++) {
    await step(300, 1 / 30);
    const r = await evalJs(() => {
      const s = window.__nova.screen; const m = s.match; const out = [];
      for (const c of m.all) {
        if (!c.isBot || !c.alive || m.phase !== 'live' && m.phase !== 'planted') continue;
        const b = c.brain; const prev = window.__track.get(c.id);
        const cell = s.rt.map.worldToCell(c.pos);
        if (prev && prev.pos.distanceTo(c.pos) < 1.0 && (b.state === 'move' || b.state === 'pickup' || b.state === 'postplant' || b.state === 'investigate') && b.goal && b.goal.distanceTo(c.pos) > 2) {
          out.push(`${c.name} ${b.state} cell ${cell} y=${c.pos.y.toFixed(2)} goal ${s.rt.map.worldToCell(b.goal)} pathIdx ${b.pathIdx}/${b.path.length} next ${b.path[b.pathIdx] ? s.rt.map.worldToCell(b.path[b.pathIdx]) : '-'} grounded ${c.grounded}`);
        }
        window.__track.set(c.id, { pos: c.pos.clone() });
      }
      return { out, round: m.round, map: s.rt.map.id };
    });
    if (r.out.length) console.log('R' + r.round, r.out.join('\n   '));
  }
}
