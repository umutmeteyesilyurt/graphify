export async function run({ step, evalJs }) {
  await step(5);
  const res = await evalJs(() => {
    const a = window.__nova; const by = {};
    a.renderer.scene.traverse((o) => {
      if (!o.isMesh || !o.visible || o.isSkinnedMesh) return;
      let grp = o.parent; let gname = grp?.name || grp?.type;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const key = `${gname} | ${m.type}:${m.name || m.uuid.slice(0, 4)} ${o.isInstancedMesh ? 'inst' : ''} ${o.castShadow ? 'S' : ''}`;
      by[key] = (by[key] || 0) + 1;
    });
    return Object.entries(by).sort((x, y) => y[1] - x[1]).slice(0, 30);
  });
  for (const [k, n] of res) console.log(n, k);
}
