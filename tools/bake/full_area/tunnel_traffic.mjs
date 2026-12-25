// Where the traffic drives at the tunnels: every vehicle over a tube's course, whether it is on the tube's floor, on the street above it or on neither.
//   PORT=5262 node tools/bake/full_area/tunnel_traffic.mjs <crossings.json> <out folder> '[[name,x,z,floor,degrees],…]' [seconds]
// Expects a dev server on PORT and public/world-full = the world to look at.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [crossings, out, places, seconds = '60'] = process.argv.slice(2);
const url = `http://127.0.0.1:${process.env.PORT}/`;
const tubes = JSON.parse(readFileSync(crossings, 'utf8')).tubes.map((t) => t.line);
mkdirSync(out, { recursive: true });
/** Heights of all recorded floors within 2.5 m of a point. */
const floors = (x, z) => tubes.flatMap((l) => {
  let best = [2.5];
  for (let i = 0; i + 1 < l.length; i++) {
    const [a, b] = [l[i], l[i + 1]], [dx, dz] = [b[0] - a[0], b[2] - a[2]], k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(a[0] + dx * k - x, a[2] + dz * k - z);
    if (d < best[0]) best = [d, a[1] + (b[1] - a[1]) * k];
  }
  return best.slice(1);
});
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const all = {};
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(`${url}?as=player&off=weather,clock,street,mapFog,xmas`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 300 });
  await page.evaluate(() => { const g = window.__game; g.start(true); g.holdTime(true); });
  for (const [name, x, z, floor, deg] of JSON.parse(places)) {
    await page.evaluate(([x, z, deg, floor]) => window.__game.teleport(x, z, deg, floor), [x, z, deg, floor]);
    for (let i = 0; i < 90; i++) {
      const open = await page.evaluate(() => { const g = window.__game; g.advance(0.05); const s = g.world.stream?.stats(); return s ? s.coming + s.missing : 0; });
      if (!open && i > 1) break;
      await page.waitForTimeout(400);
    }
    const seen = [];
    for (let t = 0; t < Number(seconds); t++) seen.push(...await page.evaluate(([x, z]) => { const g = window.__game; g.advance(1); return g.traffic().near(x, z, 220).map((b) => [b.id, b.x, b.y, b.z, b.speed ?? Math.hypot(b.vx ?? 0, b.vz ?? 0)]); }, [x, z]));
    const by = new Map(), odd = [];
    for (const [id, bx, y, bz, v] of seen) {
      const f = floors(bx, bz);
      if (!f.length) continue;
      const off = f.map((h) => y - h).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
      const what = Math.abs(off) < 0.6 ? 'on the floor' : off > 3.5 ? 'above' : 'between';
      by.set(what, (by.get(what) ?? new Set()).add(id));
      if (what === 'between') odd.push([id, +bx.toFixed(1), +y.toFixed(1), +bz.toFixed(1), +off.toFixed(1)]);
      (all[name] ??= []).push([id, +bx.toFixed(1), +y.toFixed(1), +bz.toFixed(1), +off.toFixed(2), +(v || 0).toFixed(1)]);
    }
    console.log(name, 'samples', seen.length, Object.fromEntries([...by].map(([k, s]) => [k, s.size])), JSON.stringify(odd.slice(0, 5)));
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 80 });
  }
  writeFileSync(`${out}/traffic.json`, JSON.stringify(all));
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10_000))]);
}
process.exit(0);
