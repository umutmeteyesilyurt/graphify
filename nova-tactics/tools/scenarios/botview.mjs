export async function run({ shot, step, evalJs }) {
  await step(5);
  await evalJs(() => { const s = window.__nova.screen; s.match.phaseT = 0.5; });
  await step(400, 1 / 30);
  // kill the player to enter spectator mode
  await evalJs(() => { const s = window.__nova.screen; s.rt.sim.applyDamage(s.me, 999, null, 'fall', 'fall', s.me.pos.clone()); });
  for (let i = 0; i < 6; i++) {
    await step(i === 0 ? 70 : 120, 1 / 30);
    const info = await evalJs(() => { const s = window.__nova.screen; const sp = s.spectating; return sp ? `${sp.name} state ${sp.brain?.state} hp ${sp.hp} target ${sp.brain?.target?.name ?? '-'}` : 'none'; });
    console.log(info);
    await shot('bv-' + i);
  }
}
