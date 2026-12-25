// The automatic picture quality in a browser: chosen at the start, kept while it runs well, one step down
// when the pictures stay slow (every picture is held up by 45 ms), medium tried again, medium after a new start.
import { launch, open, serve, throughQueues, systems } from './lib.mjs';
throughQueues('tools/perf/steady.mjs');
const stop = await serve();
const browser = await launch();
try {
  const names = systems().filter((n) => !['crash', 'perf'].includes(n));
  const { page, auto, notes, readyMs } = await open(browser, names, {
    // the settings survive the reload (lib.mjs clears them for every page)
    before: (page) => page.addInitScript(() => { const k = sessionStorage.getItem('keep'); if (k) for (const [a, b] of JSON.parse(k)) localStorage.setItem(a, b); }),
  });
  const look = () => page.evaluate(() => ({ quality: window.__game.look().quality, stored: /quality|autoLow/i.test(Object.values(localStorage).join()) }));
  const slow = (on) => page.evaluate((on) => {
    window.__slow = on;
    const burn = () => { if (!window.__slow) return; const t = performance.now(); while (performance.now() - t < 45); requestAnimationFrame(burn); };
    if (on) requestAnimationFrame(burn);
  }, on);
  const step = async (what, seconds) => {
    // how the pictures came meanwhile, by the steady rule's own limit of 22 ms
    const came = await page.evaluate((seconds) => new Promise((done) => {
      const all = [];
      let was = performance.now();
      const end = was + seconds * 1000;
      const f = (now) => { all.push(now - was); was = now; if (now < end) requestAnimationFrame(f); else done({ mean: Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10, slowShare: Math.round((all.filter((m) => m > 22).reduce((a, b) => a + b, 0) / (seconds * 10))) / 100, over50: all.filter((m) => m > 50).length }); };
      requestAnimationFrame(f);
    }), seconds);
    console.log(what, JSON.stringify({ ...(await look()), ...came }));
  };
  console.log('ready', readyMs, 'start', JSON.stringify(auto));
  await page.evaluate(() => window.__game.holdTime(false));
  await step('after 35 s of undisturbed play', 35);
  await slow(true);
  await step('after 40 s of slow pictures', 40);
  await slow(false);
  await step('75 s undisturbed: medium is tried', 75);
  await slow(true);
  await step('40 s slow again', 40);
  await slow(false);
  await step('75 s undisturbed: low stays', 75);
  await page.evaluate(() => sessionStorage.setItem('keep', JSON.stringify(Object.entries(localStorage))));
  await page.reload();
  await page.waitForFunction(() => window.__game?.isReady() && window.__game.state().frames > 0, null, { timeout: 300_000 });
  await step('started again', 10);
  console.log('notes', JSON.stringify([...notes]));
} finally {
  await browser.close();
  await stop?.();
}
process.exit(0);
