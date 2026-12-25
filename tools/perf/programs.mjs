// How many shader programs the page has built, step by step: a change of quality or of the time of day must not
// build the lit ones anew (src/world/shadow-bands.ts). Also counts lit materials without the shadow set-up.
//   node tools/perf/programs.mjs [--steps=low,medium,high,medium,day,dusk,night] [--on=…] [--no-build]
// Counters only: valid on a busy machine. One run takes about two minutes.
import { args, launch, open, outFile, serve, stand, systems, throughQueues } from './lib.mjs';

throughQueues('tools/perf/programs.mjs');

const o = args();
const names = o.names.length ? o.names : systems().filter((n) => !['crash', 'perf'].includes(n));
const steps = String(o.steps ?? 'low,medium,high,medium').split(',');
const stop = await serve(); const browser = await launch();
try {
  const { page, notes } = await open(browser, names, { quality: 'medium', weather: 'clear' });
  const look = () => page.evaluate(() => {
    let top = window.__game.world.stream.host.group; while (top.parent) top = top.parent;
    const by = {}; let lit = 0, without = 0; const kinds = {};
    top.traverse((o) => { if (!o.isMesh) return; for (const m of [o.material].flat()) if (m && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) { lit++; if (/paint/i.test(m.name) || m.userData.paint) kinds[m.type] = (kinds[m.type] ?? 0) + 1; if (!m.customProgramCacheKey().includes('|csm')) { without++; let p = o; while (p.parent && p.parent !== top) p = p.parent; const k = `${p.name || p.type} | ${m.name}`; by[k] = (by[k] ?? 0) + 1; } } });
    return { built: window.__gpuNew.programs, quality: window.__game.look().quality, bands: window.__game.look().shadowCascades, lit, paints: kinds, without, by };
  });
  await stand(page, { x: 300, z: -640, deg: 0 });
  await page.evaluate(() => { window.__game.holdTime(false); window.__still?.(false); });
  await page.waitForTimeout(25_000);
  console.log('medium', JSON.stringify(await look()));
  // the same moment again without a change: what comes by itself while the street goes on
  await page.waitForTimeout(12_000);
  console.log('medium, 12 s later', JSON.stringify(await look()));
  for (const [i, step] of steps.entries()) {
    await page.evaluate((s) => {
      const day = ['day', 'dusk', 'night'].includes(s);
      window.__game.events.emit(day ? 'look.preset' : 'quality.set', day ? { preset: s } : { level: s });
    }, step);
    await page.waitForTimeout(12_000);
    console.log(step, JSON.stringify(await look()));
    await page.screenshot({ path: outFile(`programs-${i + 1}-${step}.png`), timeout: 60_000 }).catch(() => console.log('no picture'));
  }
  console.log('notes', JSON.stringify([...notes]));
} finally { await browser.close(); await stop?.(); }
process.exit(0);
