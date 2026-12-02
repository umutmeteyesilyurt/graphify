// Round flow test: buy, kills, plant/explode, defuse, halftime, overtime.
export async function run({ shot, step, tap, key, evalJs }) {
  await step(10);
  const st = () => evalJs(() => { const m = window.__nova.screen.match; return { round: m.round, phase: m.phase, t: +m.phaseT.toFixed(1), score: m.score.join('-'), atk: m.atkSquad, me: window.__nova.screen.me.team, cred: window.__nova.screen.me.credits }; });
  console.log('start', JSON.stringify(await st()));
  await shot('m-01-buyphase');
  await tap('KeyB'); await step(3);
  await shot('m-02-buymenu');
  // buy a rifle + heavy armor via UI clicks
  await evalJs(() => { document.querySelector('[data-w="widow"]').click(); document.querySelector('[data-armor="heavy"]').click(); });
  await step(2);
  console.log('after buy', JSON.stringify(await evalJs(() => { const me = window.__nova.screen.me; return { cred: me.credits, prim: me.primary?.def.id, armor: me.armor }; })));
  await shot('m-03-bought');
  await tap('KeyB');
  // skip buy phase
  await evalJs(() => { window.__nova.screen.match.phaseT = 0.01; });
  await step(5);
  console.log('live', JSON.stringify(await st()));
  // kill all enemies -> round win
  await evalJs(() => { const s = window.__nova.screen; for (const c of s.match.all) if (c.squad === 1) s.rt.sim.applyDamage(c, 999, s.me, 'head', 'widow', c.chestPos()); });
  await step(10);
  console.log('after elim', JSON.stringify(await st()));
  await shot('m-04-roundwin');
  await step(330);
  console.log('round2', JSON.stringify(await st()), 'survivor kept gun', await evalJs(() => window.__nova.screen.me.primary?.def.id));
  // round 2: plant by spike carrier and explode
  await evalJs(() => { const m = window.__nova.screen.match; m.phaseT = 0.01; });
  await step(3);
  await evalJs(() => { const s = window.__nova.screen; const m = s.match; const c = m.spike.carrier; const site = s.rt.map.sites[0]; c.pos.copy(site.center); m.spike.plant(c, site); m.spike.timer = 0.5; });
  await step(5);
  await shot('m-05-planted');
  await step(60);
  console.log('after boom', JSON.stringify(await st()), 'history', await evalJs(() => JSON.stringify(window.__nova.screen.match.history.map(h => h.reason))));
  await step(330);
  // fast-forward to round 12 end -> halftime
  await evalJs(() => { const m = window.__nova.screen.match; m.score = [6, 5]; m.round = 11; });
  await evalJs(() => { const m = window.__nova.screen.match; m.startRound(); m.endRound(0, 'time'); m.phaseT = 0.01; });
  await step(5);
  console.log('halftime?', JSON.stringify(await st()));
  await shot('m-06-halftime');
  await evalJs(() => { window.__nova.screen.match.phaseT = 0.01; });
  await step(5);
  console.log('after half (sides swapped)', JSON.stringify(await st()));
  // overtime: 12-12
  await evalJs(() => { const m = window.__nova.screen.match; m.score = [12, 11]; m.round = 23; m.endRound(1, 'elim'); m.phaseT = 0.01; });
  await step(5);
  console.log('OT start', JSON.stringify(await st()));
  await evalJs(() => { const m = window.__nova.screen.match; m.endRound(0, 'elim'); m.phaseT = 0.01; });
  await step(5);
  console.log('OT 13-12', JSON.stringify(await st()));
  await evalJs(() => { const m = window.__nova.screen.match; m.endRound(0, 'elim'); m.phaseT = 0.01; });
  await step(5);
  console.log('final', JSON.stringify(await st()));
  await shot('m-07-over');
}
