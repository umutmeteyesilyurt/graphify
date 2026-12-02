// Observer-mode visual check: screenshots across buy and live phases.
export async function run({ step, evalJs, shot }) {
  await step(5);
  const info = () => evalJs(() => { const s = window.__nova; const r = s.renderer; const sc = s.screen; const c = r.viewCam ?? r.camera;
    return `phase ${sc.match.phase} spec ${sc.spectating?.name} cam ${JSON.stringify(sc.specCam?.position)} grade ${JSON.stringify(Object.fromEntries(Object.entries(r.post.u).filter(([k,v]) => typeof v.value === 'number').map(([k,v]) => [k, +v.value.toFixed?.(2)])))}`; });
  await step(60, 1 / 30);
  console.log(await info());
  await shot('w-01-buy');
  await step(900, 1 / 30);
  console.log(await info());
  await shot('w-02-live');
  await step(900, 1 / 30);
  console.log(await info());
  await shot('w-03-live');
}
