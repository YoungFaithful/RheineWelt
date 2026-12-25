// The one headless look at weeds and paint of a stretch: pictures, and what a picture costs with and without them.
//   PORT=5311 browser-slot.sh node tools/bake/motorway/weeds/look.mjs --world=<joined world> --stretch=<stretch folder> --out=<folder>
//        --shots='[["name", line, metres, across, height, ahead, across there, height there]]' | '[["name", [x, y, z], [x, y, z]]]'
// or '[["name", line, metres, across, "chase"]]': a car stands there, seen from behind
//        [--measure=name] [--width=1920] [--quality=low|medium|high]
// across: metres right of the line; heights above the road.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { showWorld } from '../world_link.mjs';

const o = Object.fromEntries(process.argv.slice(2).map((a) => /^--([\w-]+)(?:=(.*))?$/s.exec(a)).map((m) => [m[1], m[2] ?? true]));
const port = Number(process.env.PORT) || 5311;
const url = `http://127.0.0.1:${port}/`;
if (await fetch(url).then(() => true, () => false)) throw new Error(`port ${port} is taken`);
showWorld(o.world);
const lines = JSON.parse(readFileSync(`${o.stretch}/alignment.json`)).lines;
const at = (id, s, off, up) => {
  const l = lines.find((q) => q.id === id), k = Math.max(0, Math.min(l.x.length - 2, Math.floor(s / l.step))), f = s / l.step - k;
  const n = Math.hypot(l.x[k + 1] - l.x[k], l.z[k + 1] - l.z[k]), [dx, dz] = [(l.x[k + 1] - l.x[k]) / n, (l.z[k + 1] - l.z[k]) / n];
  const mix = (a) => a[k] + (a[k + 1] - a[k]) * f;
  return [mix(l.x) - dz * off, mix(l.y) + up, mix(l.z) + dx * off];
};
const shots = JSON.parse(o.shots).map(([name, a, b, ...r]) => Array.isArray(a) ? [name, a, b] : r[1] === 'chase' ? [name, at(a, b, r[0], 0), at(a, b + 30, r[0], 0), true] : [name, at(a, b, r[0], r[1]), at(a, b + r[2], r[3], r[4])]);
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--force'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
mkdirSync(o.out, { recursive: true });
let browser;
try {
  for (let i = 0; i < 400 && !(await fetch(url).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 300));
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...(o.measure ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])] });
  const page = await browser.newPage({ viewport: { width: Number(o.width ?? 1920), height: Number(o.width ?? 1920) * 9 / 16 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GL Driver|GPU stall/.test(m.text()) && console.log('console', m.text().slice(0, 900)));
  await page.goto(`${url}?as=player&off=traffic,walkers,cyclists,blaulicht,rails,weather,clock,street,mapFog,xmas`, { timeout: 180_000 });
  await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 300_000, polling: 300 });
  await page.evaluate((q) => { const g = window.__game; if (q) g.setQuality(q); g.start(true); g.holdTime(true); g.world.setWinter(true); document.getElementById('ui').style.display = 'none'; }, o.quality ?? null);
  for (const [name, eye, aim, chase] of shots) {
    const deg = (Math.atan2(aim[0] - eye[0], -(aim[2] - eye[2])) * 180) / Math.PI;
    const state = await page.evaluate(async ([eye, aim, deg, chase]) => {
      const g = window.__game;
      g.freeCamera(null);
      if (g.player.mode === 'car') { g.player.exitVehicle(); g.advance(0.2); }
      g.teleport(eye[0], eye[2], deg);
      for (let i = 0; i < 300; i++) { g.advance(0.05); const s = g.world.stream.stats(); if (i > 2 && !s.coming && !s.missing) break; await new Promise((r) => setTimeout(r, 200)); }
      if (chase) {
        const c = g.cheats.spawn('gt_track', { x: eye[0], z: eye[2], compassDeg: deg });
        if (c) { g.player.takeCar(c.vehicle); g.player.enterVehicle(true); }
        g.setInput({ forward: 0, right: 0 }); g.setCamera({ compassDeg: deg }); g.advance(2);
      } else g.freeCamera(eye, aim);
      for (let i = 0; i < 8; i++) { g.advance(0.03); await new Promise((r) => requestAnimationFrame(() => r())); }
      return { renderer: g.state().renderer, weeds: g.world.stream.weeds?.drawn, paint: g.world.stream.graffiti?.drawn };
    }, [eye, aim, deg, chase]);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${o.out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    console.log('picture', name, JSON.stringify(state));
    if (o.measure === name) for (const on of [false, true, false, true]) {
      const r = await page.evaluate(async (on) => {
        const g = window.__game, s = g.world.stream;
        for (const l of [s.weeds, s.graffiti]) if (l) l.group.visible = on;
        g.holdTime(false);
        const f = await g.measureFrames(5);
        g.holdTime(true);
        return f;
      }, on);
      console.log('frames', on ? 'with' : 'without', JSON.stringify(r));
    }
  }
} finally {
  if (browser) await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10_000))]);
  server.kill();
}
process.exit(0);
