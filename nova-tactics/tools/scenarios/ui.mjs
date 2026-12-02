export async function run({ shot, step, tap, key, evalJs, page }) {
  const click = async (sel) => { await page.click(sel); await step(4); };
  await step(30);
  await shot('ui-01-menu');
  await click('[data-a="play"]');
  await shot('ui-02-setup');
  await click('.ps-back');
  await click('[data-a="settings"]');
  await shot('ui-03-settings-game');
  await click('[data-t="graphics"]'); await shot('ui-04-settings-gfx');
  await click('[data-t="keys"]'); await shot('ui-05-settings-keys');
  await click('[data-t="crosshair"]'); await shot('ui-06-settings-xhair');
  await click('.st-close');
  await click('[data-a="armory"]');
  await step(20);
  await shot('ui-07-armory');
  await click('[data-s="1"]'); await step(10);
  await shot('ui-08-armory-skin');
  await click('[data-k="tezca"]'); await step(10);
  await shot('ui-09-armory-knife');
  await click('.ar-back');
  await click('[data-a="agents"]'); await step(20);
  await shot('ui-10-agents');
  await click('.as-back');
  await click('[data-a="play"]');
  await click('[data-m="harbor"]');
  await click('.ps-go');
  await step(20);
  await click('.as-card[data-i="5"]');
  await click('.as-lock');
  await page.waitForTimeout(1300);
  await step(30);
  console.log('screen after lock', await evalJs(() => !!window.__nova.screen.match));
  await evalJs(() => { const m = window.__nova.screen.match; m.phaseT = 0.2; });
  await step(400, 1 / 30);
  await shot('ui-11-match-minimap');
  await key('Tab', true); await step(3); await shot('ui-12-scoreboard'); await key('Tab', false);
  await key('KeyM', true); await step(3); await shot('ui-13-bigmap'); await key('KeyM', false);
  // killed by an enemy -> killer card
  await evalJs(() => { const s = window.__nova.screen; const e = s.match.all.find(c => c.squad === 1 && c.alive); s.rt.sim.applyDamage(s.me, 999, e, 'head', e.gun.def.id, s.me.headPos()); });
  await step(20);
  await shot('ui-14-killercard');
  // force match end
  await evalJs(() => { const m = window.__nova.screen.match; m.score = [12, 7]; m.endRound(0, 'elim'); m.phaseT = 0.01; });
  await step(10);
  await page.waitForTimeout(3800);
  await step(10);
  await shot('ui-15-endscreen');
}
