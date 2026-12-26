// Gardens in the full world: the front-garden street, the Rhine by day and in rain (weather and river share one
// picture, src/world/weather/uniforms.ts), and a car driven into a fence, a shed and a washing line. Hidden browser,
// needs a running server.  PORT=5297 node tools/shots/gardens.mjs <folder> [name,…]
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out = process.env.RIG_OUT ?? 'test-results/gardens', only] = process.argv.slice(2);
const wanted = (name) => !only || only.split(',').some((o) => name.startsWith(o));
mkdirSync(out, { recursive: true });

/** Eye and target: x, metres above the ground, z. */
const VIEWS = [
  ['vorgarten', [2446.5, 2.2, 2811], [2453, 0.4, 2826]],
  ['vorgarten-oben', [2445, 11, 2802], [2453, 0, 2828]],
];
const DRIVES = [
  { name: 'zaun', from: [2447.7, 2800.5], compass: 164, target: [2451.7, 2813.9] },
  { name: 'waesche', from: [2419.6, 2770.8], compass: 180, target: [2419.6, 2784.8] },
  { name: 'schuppen', from: [-2435.1, -3800.3], compass: 270, target: [-2444.1, -3800.3] },
  { name: 'zweiter-schuppen', from: [-2229.1, -3591.6], compass: 270, target: [-2238.1, -3591.6] },
];

const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const seen = new Set();
const report = { messages: [] };
const note = (t) => { if (!seen.has(t) && seen.size < 30) { seen.add(t); report.messages.push(t); console.log(t); } };
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && note(`[${m.type()}] ${m.text().slice(0, 900)}`));
page.on('pageerror', (e) => note(`[pageerror] ${e.message}`));
const shot = (name) => page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 85 });

await page.goto(`http://127.0.0.1:${process.env.PORT || 5174}/?start=schloss&as=player`);
const missing = await page.evaluate(async (need) => {
  const have = new Set((await (await fetch('/world-full/manifest.json')).json()).tiles.map((t) => t.id));
  return need.filter((id) => !have.has(id));
}, ['4_5', '-5_-8', '-1_-1', '-2_-1']);
if (missing.length) { console.log('this world lacks the squares', missing); await browser.close(); process.exit(2); }
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000 });
await page.evaluate(() => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  g.weather.setWeather('clear', { now: true });
  g.setPreset('day');
  g.advance(0.5);
  window.wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** On foot at a place, once its square is there. */
  window.go = async (x, z) => {
    const id = `${Math.floor(x / 500)}_${Math.floor(z / 500)}`;
    if (g.player.mode === 'car') g.player.exitVehicle();
    g.teleport(x, z, 0);
    g.advance(0.2);
    const t0 = performance.now();
    while (!g.world.dressing.shown.has(id) && performance.now() - t0 < 100_000) { await window.wait(300); g.advance(0.05); }
    await window.wait(4000);
    g.advance(0.2);
    return g.world.dressing.shown.has(id);
  };
  window.look = (eye, at) => {
    const y = (p) => [p[0], (g.world.standAt(p[0], p[2]) ?? 30) + p[1], p[2]];
    g.freeCamera(y(eye), y(at));
    g.advance(0.2);
  };
});

if (wanted('rhein')) {
  const at = await page.evaluate(async () => {
    const g = window.__game;
    await window.go(-150, -420);
    let x = -150;
    while (x > -900 && g.world.surfaceAt(x, -420) !== 8) x -= 4; // 8 = water
    await window.go(x + 12, -420);
    window.look([x + 10, 3, -420], [x - 150, 0, -330]);
    return x;
  });
  for (const state of ['clear', 'rain']) {
    const w = await page.evaluate(async (state) => {
      const g = window.__game;
      g.weather.setWeather(state, { now: true });
      for (let i = 0; i < 16; i++) { g.advance(0.25); await new Promise((r) => requestAnimationFrame(r)); }
      return g.weather.debugState();
    }, state);
    await shot(`rhein-${state}`);
    // the same water with the sun in the back
    await page.evaluate(async (x) => { window.look([x + 10, 3, -420], [x - 150, 0, -560]); for (let i = 0; i < 8; i++) { window.__game.advance(0.25); await new Promise((r) => requestAnimationFrame(r)); } }, at);
    await shot(`rhein-${state}-nord`);
    await page.evaluate((x) => window.look([x + 10, 3, -420], [x - 150, 0, -330]), at);
    console.log('rhein', at, state, JSON.stringify(w));
  }
  await page.evaluate(() => { window.__game.weather.setWeather('clear', { now: true }); window.__game.advance(1); });
}

for (const [name, eye, at] of VIEWS.filter(([n]) => wanted(n))) {
  const there = await page.evaluate(async ([eye, at]) => { const t = await window.go(eye[0], eye[2]); window.look(eye, at); await window.wait(500); return t; }, [eye, at]);
  await shot(name);
  console.log(name, there);
}

for (const d of DRIVES.filter((d) => wanted(d.name))) {
  await page.evaluate(async (d) => {
    const g = window.__game;
    d.there = await window.go(d.from[0], d.from[1]);
    g.placeCar(d.from[0], d.from[1], d.compass);
    g.player.enterVehicle(true);
    g.advance(0.5);
    const [dx, dz] = [d.target[0] - d.from[0], d.target[1] - d.from[1]];
    const n = Math.hypot(dx, dz);
    window.look([d.from[0] - (dx / n) * 4 - (dz / n) * 5, 5, d.from[1] - (dz / n) * 4 + (dx / n) * 5], [d.target[0], 0.6, d.target[1]]);
  }, d);
  await shot(`${d.name}-1-vorher`);
  const track = await page.evaluate((d) => {
    const g = window.__game;
    const rows = [];
    const row = () => { const p = g.player.getPosition(); rows.push([+p.x.toFixed(2), +p.z.toFixed(2), +p.y.toFixed(2), +g.player.getSpeed().toFixed(1)]); };
    row();
    g.setInput({ forward: 1, right: 0 });
    for (let i = 0; i < 25; i++) { g.advance(0.1); row(); }
    g.setInput(null);
    return { mode: g.player.mode, rows, crash: g.crash(), knocks: g.knocks() };
  }, d);
  await page.waitForTimeout(300);
  await shot(`${d.name}-2-nachher`);
  report[d.name] = { ...d, ...track };
  console.log(d.name, JSON.stringify(track).slice(0, 2500));
}
writeFileSync(`${out}/fahrten.json`, JSON.stringify(report, null, 1));
await browser.close();
