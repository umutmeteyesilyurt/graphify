// Bot-vs-bot balance run (observer mode, no rendering): plays up to MAX_ROUNDS on the loaded map
// and prints JSON stats: round wins by side & reason, per-agent K/D, kills per weapon.
export async function run({ step, evalJs, shot }) {
  const MAX_ROUNDS = Number(process.env.ROUNDS ?? 14);
  await step(5);
  await evalJs(() => {
    const s = window.__nova.screen; const m = s.match;
    window.__bal = { rounds: [], kills: {}, agents: {}, abilities: {} };
    const B = window.__bal;
    let plantInfo = null;
    m.events.on('roundStart', () => { plantInfo = null; });
    m.events.on('planted', () => { plantInfo = { t: Math.round(m.roundTime), atk: m.alive('atk').length, def: m.alive('def').length }; });
    m.events.on('roundEnd', (r) => B.rounds.push({ round: r.round, winnerTeam: m.all.find((c) => c.squad === r.winner).team, reason: r.reason,
      t: Math.round(m.roundTime), plant: plantInfo, alive: [m.alive('atk').length, m.alive('def').length], spike: m.spike.state,
      carrierDist: m.spike.carrier ? Math.round(Math.min(...m.rt.map.sites.map((st) => st.center.distanceTo(m.spike.carrier.pos)))) : null }));
    s.rt.sim.events.on('kill', (e) => {
      B.kills[e.weaponId] = (B.kills[e.weaponId] || 0) + 1;
      const ka = e.killer?.agentId, va = e.victim.agentId;
      if (ka && e.killer !== e.victim) { B.agents[ka] = B.agents[ka] || { k: 0, d: 0 }; B.agents[ka].k++; }
      B.agents[va] = B.agents[va] || { k: 0, d: 0 }; B.agents[va].d++;
    });
    s.rt.sim.events.on('ability', (e) => { B.abilities[e.abilityId] = (B.abilities[e.abilityId] || 0) + 1; });
  });
  const t0 = Date.now();
  for (let k = 0; k < 400; k++) {
    await step(600, 1 / 30);
    const st = await evalJs(() => { const m = window.__nova.screen.match; return { r: window.__bal.rounds.length, over: m.phase === 'over' }; });
    if (st.over || st.r >= MAX_ROUNDS) break;
  }
  if (process.env.SHOT) await shot('balance-end');
  const res = await evalJs(() => window.__bal);
  res.wallSec = Math.round((Date.now() - t0) / 1000);
  console.log('BALANCE ' + JSON.stringify(res));
}
