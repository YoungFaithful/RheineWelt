// Fences around Schloss Benrath, before and after, in a HIDDEN browser: the served barrier files against those of
// an addition folder. Usage: PORT=5201 NEW=<folder with {tile}.json> node tools/shots/palace-fences.mjs <outDir>
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { GAME_DATA } from '../paths.mjs';

const out = process.argv[2];
const port = process.env.PORT || 5201;
const fresh = process.env.NEW ?? `${GAME_DATA}/barriers/palace-fences`;
mkdirSync(out, { recursive: true });
// name, eye [x, metres above the ground, z], look at [x, metres above the ground, z]
const SPOTS = [
  ['1-forecourt', [138, 1.7, -931], [112, 2, -906]],
  ['2-pond', [84, 2.2, -966], [140, 0.4, -972]],
  ['2b-east-plaza', [248, 1.8, -872], [285, 0.5, -896]],
  ['3-park-side', [58, 1.7, -845], [84, 1.8, -876]],
  ['4-gate-west', [73, 1.6, -921], [62, 1, -912]],
  ['5-gate-east', [127, 1.6, -924], [137, 1, -911]],
  ['6-fence-close', [124, 1.5, -909], [129, 1.1, -907]],
  ['7-pond-close', [112, 1.4, -967], [119, 0.4, -971]],
];
// on foot: through the four gates of the fence round the palace and past the east wing
const WALKS = [
  ['gate west', [68, -920], [60, -908]],
  ['gate east', [130, -917], [139, -908]],
  ['gate south-west', [60, -864], [67, -873]],
  ['gate south-east', [129, -862], [137, -871]],
  ['gate at the east gatehouse', [211, -990], [211, -975]],
];
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const report = {};
for (const after of [false, true]) {
  const which = after ? 'after' : 'before';
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${which} ${m.type()}]`, m.text().slice(0, 300)); });
  page.on('pageerror', (e) => console.log(`[${which} pageerror]`, e.message));
  await page.routeWebSocket(/.*/, () => {});
  if (after) await page.route('**/world/barriers/*', (r) => {
    const f = join(fresh, basename(new URL(r.request().url()).pathname));
    return existsSync(f) ? r.fulfill({ body: readFileSync(f), contentType: 'application/json' }) : r.continue();
  });
  await page.goto(`http://127.0.0.1:${port}/?on=barriers,streetKit`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 240000 });
  await page.evaluate(() => { window.__game.start(true); window.__game.holdTime(true); window.__game.advance(0.5); });
  const mine = (report[which] = {});
  for (const [name, eye, at] of SPOTS) {
    mine[name] = await page.evaluate(async ([eye, at]) => {
      const g = window.__game;
      const y = (p) => [p[0], (g.world.standAt(p[0], p[2]) ?? 41) + p[1], p[2]];
      g.teleport(eye[0], eye[2], 0);
      g.freeCamera(y(eye), y(at));
      g.advance(0.2);
      await new Promise((r) => setTimeout(r, 900));
      const { calls, triangles, programs } = g.state().renderer;
      return { calls, triangles, programs };
    }, [eye, at]);
    await page.screenshot({ path: `${out}/${name}-${which}.jpg`, type: 'jpeg', quality: 88 });
  }
  mine.stats = await page.evaluate(() => window.__game.world.barriers?.stats ?? null);
  mine.walks = await page.evaluate((walks) => walks.map(([name, a, b]) => {
    const g = window.__game;
    g.freeCamera(null);
    const deg = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
    g.teleport(a[0], a[1], deg);
    g.setCamera({ compassDeg: deg });
    g.setInput({ forward: 1, right: 0, run: false });
    g.advance(12);
    g.setInput(null);
    const s = g.state().player;
    const p = s.walker?.position ?? s.position ?? s;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const gone = ((p.x - a[0]) * (b[0] - a[0]) + (p.z - a[1]) * (b[1] - a[1])) / long;
    return { name, metres: Math.round(gone * 10) / 10, through: gone > long * 0.9 };
  }), WALKS);
  mine.routes = await page.evaluate((walks) => walks.map(([name, a, b]) => {
    try {
      const r = window.__game.route({ x: a[0], z: a[1] }, { x: b[0], z: b[1] }, { for: 'foot' });
      return { name, length: Math.round(r.length), parts: r.parts?.map((p) => `${p.profile}${p.across ? ' across' : ''}`) };
    } catch (e) { return { name, error: String(e) }; }
  }), WALKS);
  await page.close();
}
await browser.close();
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
