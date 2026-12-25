// Pictures of landmarks from road spots, by day and by night. Hidden browser. Needs a running server.
//   PORT=5203 node tools/shots/landmarks.mjs <folder> <spots.json> [day,night] [names,...]
// spots.json: [{ "name": "a", "at": [x, z], "look": 120, "pitch": 0.03, "free": [[x, y, z], [x, y, z]] }]; look in compass degrees,
// free = free camera (eye, target), fov = its angle of view (a long lens, as the photo), then "at" only says which tiles are loaded.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out, file, times = 'day,night', only] = process.argv.slice(2);
const spots = JSON.parse(readFileSync(file, 'utf8')).filter((s) => !only || only.split(',').includes(s.name));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('error', m.text().slice(0, 1200)));
  await page.goto(`http://127.0.0.1:${process.env.PORT || 5174}/?on=${process.env.ON || 'fullWorld,overview,weather'}`);
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 180000 });
  await page.evaluate((q) => {
    const g = window.__game;
    g.start(true);
    g.holdTime(true);
    g.setQuality(q);
    document.querySelector('#ui').style.display = 'none';
  }, process.env.QUALITY || 'high');
  for (const s of spots) {
    await page.evaluate((s) => {
      const g = window.__game;
      g.freeCamera(null);
      g.teleport(s.at[0], s.at[1], s.look ?? 0);
      g.setCamera({ compassDeg: s.look ?? 0, pitch: s.pitch ?? 0 });
    }, s);
    for (const t of times.split(',')) {
      await page.evaluate(async ({ s, t }) => {
        const g = window.__game;
        g.setPreset(t);
        g.weather.setWeather('clear', { now: true });
        if (s.free) g.freeCamera(...s.free);
        for (let i = 0; i < (t === 'day' ? 40 : 10); i++) {
          g.advance(0.2);
          if (s.fov) {
            g.camera.fov = s.fov;
            g.camera.updateProjectionMatrix();
            g.freeCamera(...s.free);
          }
          await new Promise((r) => setTimeout(r, 200)); // tiles arrive in real time
        }
      }, { s, t });
      await page.screenshot({ path: `${out}/${s.name}-${t}.jpg`, type: 'jpeg', quality: 88 });
      const r = await page.evaluate(() => { const v = window.__game.state(); return { at: v.player.position ?? v.player, calls: v.renderer.calls, triangles: v.renderer.triangles, textures: v.renderer.textures, programs: window.__game.look().programs }; });
      console.log(s.name, t, JSON.stringify(r).slice(0, 400));
    }
  }
} finally {
  await browser.close();
}
