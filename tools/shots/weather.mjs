// Pictures of three spots in every state of the weather, at noon and at dusk, and the cost of
// each state against clear weather. Hidden browser. Needs a running server.
//   PORT=5209 node tools/shots/weather.mjs pictures <folder> [states,…] [day,dusk] [spots,…]
//   PORT=5209 node tools/shots/weather.mjs cost [low,medium]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

export const SPOTS = {
  schloss: { at: [95, -845], look: 185, pitch: 0.03 },
  street: { at: [543, -640], look: 200, pitch: 0.12 },
  flyover: { at: [690, -862], look: 262, pitch: 0.05 },
};
const STATES = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'storm', 'fog', 'snow', 'clearing'];
const [mode = 'pictures', a, b, c, d] = process.argv.slice(2);
const list = (v, all) => (v && v !== 'all' ? v.split(',') : all);

const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: mode === 'cost' ? 2 : 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(m.type(), m.text().slice(0, 1500)));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5174}/?on=weather`);
await page.waitForFunction(() => window.__game?.isReady(), null, { timeout: 180000 });
await page.evaluate((q) => {
  const g = window.__game;
  g.start(true);
  g.holdTime(true);
  g.setQuality(q);
  document.querySelector('#ui').style.display = 'none';
}, process.env.QUALITY || 'medium');
await page.waitForTimeout(4000); // the palace's detailed level

const stand = (s) => page.evaluate(({ at, look, pitch }) => {
  const g = window.__game;
  g.teleport(at[0], at[1], look);
  g.setCamera({ compassDeg: look, pitch });
  g.advance(0.3);
}, s);

if (mode === 'pictures') {
  mkdirSync(a, { recursive: true });
  for (const [name, spot] of Object.entries(SPOTS)) {
    if (!list(d, Object.keys(SPOTS)).includes(name)) continue;
    await stand(spot);
    for (const time of list(c, ['day', 'dusk'])) {
      await page.evaluate((t) => window.__game.setPreset(t), time);
      for (const state of list(b, STATES)) {
        const s = await page.evaluate(async (st) => {
          const g = window.__game;
          g.weather.setWeather(st, { now: true });
          for (let i = 0; i < 12; i++) {
            g.advance(0.25);
            await new Promise((r) => requestAnimationFrame(r));
          }
          return g.weather.debugState();
        }, state);
        await page.screenshot({ path: `${a}/${name}-${time}-${state}.jpg`, type: 'jpeg', quality: 86 });
        console.log(name, time, state, JSON.stringify(s));
      }
    }
  }
} else if (mode === 'extra') {
  // what the three spots do not show: behind the wheel, spray, lightning, night, half-way states
  mkdirSync(a, { recursive: true });
  const shot = (n) => page.screenshot({ path: `${a}/${n}.jpg`, type: 'jpeg', quality: 86 });
  const run = (f, arg) => page.evaluate(f, arg);
  const frames = (n) => run(async (k) => { for (let i = 0; i < k; i++) { window.__game.advance(0.1); await new Promise((r) => requestAnimationFrame(r)); } }, n);
  await run(() => {
    const g = window.__game;
    g.setPreset('day');
    g.weather.setWeather('rain', { now: true });
    g.placeCar(600, -806, 80);
    g.teleport(601, -803);
    g.advance(0.3);
    g.player.enterVehicle(true);
    g.advance(1.5);
    g.setInput({ forward: 1, right: 0 });
  });
  await frames(45);
  await shot('spray-rain');
  console.log('car', JSON.stringify(await run(() => window.__game.state().player)));
  await run(() => window.__game.setCamera({ firstPerson: true }));
  await frames(12);
  await shot('bonnet-rain');
  await run(() => window.__game.weather.setWeather('storm', { now: true }));
  await frames(16);
  await shot('bonnet-storm');
  await run(() => { const g = window.__game; g.setInput({ forward: 0, right: 0, handbrake: true }); g.weather.setWeather('snow', { now: true }); g.setCamera({ firstPerson: false }); });
  await frames(12);
  await shot('car-snow');
  await run(() => { const g = window.__game; g.advance(3); g.setInput(null); g.player.exitVehicle(); g.weather.setWeather('storm', { now: true }); });
  await stand({ at: [95, -845], look: 185, pitch: 0.03 });
  const flash = await run(async () => {
    const g = window.__game;
    for (let i = 0; i < 1200; i++) {
      g.advance(0.034);
      if (g.weather.debugState().flash > 0.35) return i;
      if (i % 20 === 0) await new Promise((r) => requestAnimationFrame(r));
    }
    return -1;
  });
  console.log('lightning after steps', flash);
  await page.waitForTimeout(60);
  await shot('lightning');
  await run(() => window.__game.setPreset('night'));
  for (const [n, at] of [['night-rain', [543, -652]], ['night-snow', [543, -652]], ['night-fog', [543, -652]]]) {
    await run((s) => window.__game.weather.setWeather(s, { now: true }), n.slice(6));
    await stand({ at, look: 205, pitch: 0.1 });
    await frames(8);
    await shot(n);
  }
  await run(() => { const g = window.__game; g.setPreset('day'); g.weather.setWeather('fair', { now: true }); });
  for (const cover of [0.25, 0.55]) {
    await run((c) => window.__game.weather.setSnowCover(c), cover);
    await stand({ at: [543, -652], look: 205, pitch: 0.1 });
    await frames(6);
    await shot(`snow-cover-${cover}`);
  }
} else {
  for (const q of list(a, ['low', 'medium'])) {
    await page.evaluate((v) => window.__game.setQuality(v), q);
    for (const [name, spot] of Object.entries(SPOTS)) {
      await stand(spot);
      const bench = (st) => page.evaluate((s) => {
        const g = window.__game;
        g.weather.setWeather(s, { now: true });
        g.advance(1);
        g.benchRender(10);
        // the best of several: other work on this machine only ever adds
        return Math.min(...Array.from({ length: 5 }, () => g.benchRender(20)));
      }, st);
      const row = {};
      for (const s of STATES) {
        const base = await bench('clear');
        const ms = await bench(s);
        row[s] = `${ms.toFixed(2)} (${(ms - base >= 0 ? '+' : '') + (ms - base).toFixed(2)})`;
      }
      console.log(q, name, JSON.stringify(row));
    }
  }
}
await browser.close();
