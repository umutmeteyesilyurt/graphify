export async function run({ step, evalJs }) {
  await step(5);
  const res = await evalJs(() => {
    const a = window.__nova; const rows = [];
    a.renderer.scene.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry; const idx = g.index ? g.index.count : g.attributes.position.count;
      const inst = o.isInstancedMesh ? o.count : 1;
      let path = o.name || o.type; let p = o.parent; let depth = 0;
      while (p && depth < 3) { path = (p.name || p.type) + '/' + path; p = p.parent; depth++; }
      rows.push({ path, mat: (Array.isArray(o.material) ? o.material[0] : o.material).type + ':' + ((Array.isArray(o.material) ? o.material[0] : o.material).name || ''), tris: Math.round(idx / 3) * inst, inst, shadow: o.castShadow });
    });
    rows.sort((x, y) => y.tris - x.tris);
    const total = rows.reduce((s, r) => s + r.tris, 0);
    return { total, n: rows.length, top: rows.slice(0, 25) };
  });
  console.log('total tris', res.total, 'meshes', res.n);
  for (const r of res.top) console.log(r.tris, r.inst, r.shadow ? 'S' : '-', r.mat, r.path);
}
