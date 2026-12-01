export async function run({ step, evalJs }) {
  await step(5);
  const r = await evalJs(async () => {
    const s = window.__nova.screen; const d = s.dummies[1]; d.lockYaw = true; d.c.yaw = 0;
    for (let i = 0; i < 60; i++) window.__nova.step(1/60);
    const m = d.c.model; const hp = m.rHand.getWorldPosition(new window.__THREE.Vector3());
    const hd = m.head.getWorldPosition(new window.__THREE.Vector3());
    return { rootRotY: m.root.rotation.y, pos: d.c.pos.toArray(), hand: hp.toArray(), head: hd.toArray() };
  });
  console.log(JSON.stringify(r));
}
