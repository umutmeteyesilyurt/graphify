// Simulate a bot match quickly (no rendering) and report what happens.
export async function run({ shot, step, evalJs }) {
  await step(5);
  await evalJs(() => {
    const s = window.__nova.screen; const m = s.match;
    window.__log = [];
    m.events.on('killfeed', (e) => window.__log.push(`R${m.round} ${e.killer?.name ?? '-'}(${e.killer?.squad}) -> ${e.victim.name}(${e.victim.squad}) ${e.weaponId}${e.headshot ? ' HS' : ''}`));
    m.events.on('planted', (e) => window.__log.push(`R${m.round} PLANT ${e.site} by ${e.by.name}`));
    m.events.on('defused', (e) => window.__log.push(`R${m.round} DEFUSE by ${e.by.name}`));
    m.events.on('roundEnd', (r) => window.__log.push(`R${r.round} END winner=${r.winner} ${r.reason} score=${m.score.join('-')}`));
    s.rt.sim.events.on('ability', (e) => { window.__abil = (window.__abil || 0) + 1; window.__abilIds = window.__abilIds || {}; window.__abilIds[e.abilityId] = (window.__abilIds[e.abilityId] || 0) + 1; });
    s.me.invulnerable = true;
    const fix = () => { if (m.spike.carrier === s.me) { const o = m.all.find(c => c.team === 'atk' && c !== s.me); if (o) m.spike.give(o); } };
    fix(); m.events.on('roundStart', () => setTimeout(fix, 0));
    m.events.on('buyEnd', fix);
    window.__dbg = () => { const b = m.spike.carrier?.brain; return b ? `carrier ${m.spike.carrier.name} state ${b.state} exec ${b.team.executing} site ${b.team.targetSite?.name} strat ${b.team.strategy}` : 'spike ' + m.spike.state; };
  });
  // run ~4 rounds of game time
  for (let k = 0; k < 16; k++) {
    await step(900, 1 / 30);
    const st = await evalJs(() => { const m = window.__nova.screen.match; return `round ${m.round} phase ${m.phase} t=${m.phaseT.toFixed(0)} score ${m.score.join('-')} alive ${m.alive('atk').length}v${m.alive('def').length}`; });
    console.log(st, await evalJs(() => window.__dbg()));
    if (k === 2) await shot('bm-mid');
  }
  const log = await evalJs(() => window.__log);
  console.log(log.join('\n'));
  console.log('abilities used', await evalJs(() => JSON.stringify(window.__abilIds)));
  const loadouts = await evalJs(() => window.__nova.screen.match.all.map(c => `${c.name}:${c.primary?.def.id ?? c.secondary?.def.id}:${c.armor}:${c.credits}`).join(' | '));
  console.log(loadouts);
}
