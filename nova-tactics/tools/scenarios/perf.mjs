export async function run({ evalJs }) {
  const r = await evalJs(() => {
    const a = window.__nova; const g = a.renderer.gl.getContext();
    const meas = (label, n, before) => { const out = { label, cpu: 0, gpu: 0 }; for (let i = 0; i < n; i++) { before && before(i); const t0 = performance.now(); a.step(1/60); const t1 = performance.now(); g.finish(); const t2 = performance.now(); out.cpu += t1 - t0; out.gpu += t2 - t1; } out.cpu /= n; out.gpu /= n; out.calls = a.renderer.stats.calls; return out; };
    const res = [];
    res.push(meas('idle', 10));
    a.input.simulate('Mouse0', true);
    res.push(meas('firing', 30));
    a.input.simulate('Mouse0', false);
    res.push(meas('after', 30));
    a.renderer.post.gtao.enabled = false; res.push(meas('no-gtao', 10));
    a.renderer.post.bloom.enabled = false; res.push(meas('no-bloom', 10));
    a.renderer.post.smaa.enabled = false; res.push(meas('no-smaa', 10));
    return res;
  });
  for (const x of r) console.log(JSON.stringify(x));
}
