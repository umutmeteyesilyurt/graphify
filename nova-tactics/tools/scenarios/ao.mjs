export async function run({ shot, step, evalJs }) {
  await step(10);
  await evalJs(() => { const pc = window.__nova.screen.pc; pc.c.pos.set(2, 0.1, -2); pc.c.vel.set(0, 0, 0); pc.setAim(0.8, -0.25); });
  await step(10);
  const variants = [
    ['defaults-full', (g) => { g.scale = 1; g.updateGtaoMaterial({ radius: 0.25, distanceExponent: 1, thickness: 1, scale: 1, samples: 16 }); }],
    ['big-full', (g) => { g.scale = 1; g.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1, thickness: 1, scale: 1, samples: 16 }); }],
    ['big-half', (g) => { g.scale = 0.5; g.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1, thickness: 1, scale: 1, samples: 16 }); }],
  ];
  for (const [name] of variants) {
    await evalJs((n) => {
      const r = window.__nova.renderer; const g = r.post.gtao; g.output = 4;
      r.post.bloom.enabled = false; r.post.grade.enabled = false; r.post.vmPass.enabled = false;
      if (n === 'defaults-full') { g.scale = 1; g.updateGtaoMaterial({ radius: 0.25, distanceExponent: 1, thickness: 1, scale: 1, samples: 16 }); }
      if (n === 'big-full') { g.scale = 1; g.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1, thickness: 1, scale: 1, samples: 16 }); }
      if (n === 'big-half') { g.scale = 0.5; g.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1, thickness: 1, scale: 1, samples: 16 }); }
      r.post.setSize();
    }, name);
    await step(2);
    await shot('aov-' + name);
  }
}
