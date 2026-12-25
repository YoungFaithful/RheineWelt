// Pictures of fences, walls, guard rails and railings, each with the switch `barriers` off and on, in a
// HIDDEN browser. Usage: PORT=5215 WORLD=<baked world with barriers/> node tools/shots/barriers.mjs [outDir]
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GAME_DATA } from '../paths.mjs';

const out = process.argv[2] ?? 'docs/screenshots/barriers';
const port = process.env.PORT || 5215;
const world = process.env.WORLD ?? `${GAME_DATA}/barriers/world`;
mkdirSync(out, { recursive: true });
// name, eye [x, metres above the ground, z], look at [x, metres above the ground, z]
const SPOTS = [
  ['01-street-eye', [611.5, 1.7, -300], [616.5, 0.8, -345]],
  ['02-street-above', [650, 30, -330], [602, 0, -372]],
  ['03-picket-close', [612.8, 1.6, -447], [618, 0.6, -452]],
  ['04-hunters-fence-close', [595.5, 1.6, -327], [590, 0.5, -332]],
  ['05-trunk-road-central-reserve', [851, 1.7, -650], [885, 0.8, -600]],
  ['06-ramp-guard-rail', [665, 4, -940], [690, 0.5, -938]],
  ['07-bridge-deck', [607, 2.2, -815], [610, 1, -850]],
  ['08-path-along-water', [168, 1.7, -176], [196, 0.3, -196]],
  ['09-railway-fence', [925, 3.5, -580], [905, 0.5, -628]],
  ['10-mapped-chain-link', [722, 1.7, -770], [765, 0.8, -718]],
  ['11-palace-railing', [352, 1.7, -800], [345, 0.8, -740]],
  ['12-area-above', [700, 170, -120], [690, 0, -290]],
];
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const report = {};
for (const on of [false, true]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 400)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.routeWebSocket(/.*/, () => {});
  for (const what of ['manifest.json', 'barriers/*']) {
    await page.route(`**/world/${what}`, (r) => {
      const f = join(world, new URL(r.request().url()).pathname.replace(/^\/world\//, ''));
      return existsSync(f) ? r.fulfill({ body: readFileSync(f), contentType: 'application/json' }) : r.continue();
    });
  }
  await page.goto(`http://127.0.0.1:${port}/${on ? '?on=barriers' : ''}`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 180000 });
  await page.evaluate(() => { window.__game.start(true); window.__game.holdTime(true); window.__game.advance(0.5); });
  for (const [name, eye, at] of SPOTS) {
    const cost = await page.evaluate(async ([eye, at]) => {
      const g = window.__game;
      const y = (p) => [p[0], (g.world.standAt(p[0], p[2]) ?? 40) + p[1], p[2]];
      g.teleport(eye[0], eye[2], 0);
      g.freeCamera(y(eye), y(at));
      g.advance(0.2);
      await new Promise((r) => setTimeout(r, 900));
      const { calls, triangles } = g.state().renderer;
      return { calls, triangles };
    }, [eye, at]);
    report[name] = { ...report[name], [on ? 'on' : 'off']: cost };
    await page.screenshot({ path: `${out}/${name}-${on ? 'on' : 'off'}.jpg`, type: 'jpeg', quality: 82 });
  }
  if (on) {
    report.stats = await page.evaluate(() => window.__game.world.barriers?.stats ?? null);
    // on foot: the railing at x 616.3 holds, the gate beside it lets one through
    for (const [what, z] of [['railing', -411.5], ['gate', -409.45]]) {
      report[what] = await page.evaluate(([z]) => {
        const g = window.__game;
        g.freeCamera(null);
        g.teleport(613.5, z, 90);
        g.setCamera({ compassDeg: 90 });
        g.setInput({ forward: 1, right: 0, run: false });
        g.advance(2);
        g.setInput(null);
        const p = g.state().player;
        return p.walker ?? p.position ?? p;
      }, [z]);
    }
  }
  await page.close();
}
await browser.close();
writeFileSync(join(out, 'cost.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
