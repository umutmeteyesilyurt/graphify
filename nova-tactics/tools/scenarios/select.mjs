export async function run({ shot, step, evalJs, page }) {
  await step(30);
  await shot('sel-01');
  for (const i of [3, 7]) {
    await page.click(`.as-card[data-i="${i}"]`);
    await step(20);
    await shot('sel-agent-' + i);
  }
  // live demos for several abilities of agent 7 (tezca) then others
  const demos = [[7, 'C'], [7, 'X'], [5, 'E'], [1, 'Q'], [8, 'C'], [9, 'E'], [4, 'E'], [0, 'E']];
  for (const [i, k] of demos) {
    await page.click(`.as-card[data-i="${i}"]`);
    await step(10);
    await page.click(`.as-ab[data-k="${k}"] .as-demo`);
    await step(k === 'X' ? 200 : 90);
    await shot(`demo-${i}-${k}`);
  }
  await page.click('.as-lock');
  await step(5);
  await page.waitForTimeout(1200);
  await step(30);
  console.log('screen', await evalJs(() => window.__nova.screen.constructor.name + ' ' + window.__nova.screen.pc?.c.agentId));
}
