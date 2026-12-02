export async function run({ shot, step, evalJs }) {
  await step(5);
  // freeze dummy 1 facing -z, view from front-left and side
  const views = [[4, 1.2, -3.2, 'front'], [6.5, 1.2, 0, 'side'], [4.5, 1.2, 2.6, 'back']];
  for (const [x, y, z, name] of views) {
    await evalJs(([x, y, z]) => {
      const s = window.__nova.screen; const pc = s.pc; pc.c.pos.set(x, 0.05, z);
      const d = s.dummies[1].c; d.yaw = 0; s.dummies[1].lockYaw = true;
      const e = pc.c.eye(); const h = d.chestPos(); const dx = h.x-e.x, dy=h.y-e.y, dz=h.z-e.z; pc.setAim(Math.atan2(-dx,-dz), Math.atan2(dy, Math.hypot(dx,dz)));
    }, [x, y, z]);
    await step(4);
    await shot('char-' + name);
  }
}
