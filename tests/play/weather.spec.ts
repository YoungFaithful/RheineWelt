// Steps through all states of the weather in the running game: nothing may fail (page, console,
// shaders), and the values others read must fit. PICTURES=<folder> keeps one picture per state;
// series of three spots and the cost per state: tools/shots/weather.mjs.
import { expect, test } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const STATES = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'storm', 'fog', 'snow', 'clearing'];
/** x, z, looking towards, pitch: palace forecourt and flyover; every other state in the residential street. */
const SPOT: Record<string, [number, number, number, number]> = {
  overcast: [95, -845, 185, 0.03],
  fog: [95, -845, 185, 0.03],
  drizzle: [690, -862, 262, 0.05],
  storm: [601, -803, 80, 0], // in the car
};

test('weather: all states, grip, sight, roofs, forecast', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /THREE\.|WebGL|shader/i.test(m.text())) errors.push(m.text().slice(0, 800));
  });
  await page.goto('/?on=weather');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 180_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.3);
  });
  const begin = await page.evaluate(() => (window as any).__game.weather.getWeather());
  expect(begin).toMatchObject({ state: 'clear', month: 12, date: 20, held: false, wet: 0, snowCover: 0 });

  const seen: Record<string, any> = {};
  for (const state of STATES) {
    seen[state] = await page.evaluate(async (s) => {
      const g = (window as any).__game;
      g.teleport(95, -845, 185); // palace forecourt, open sky
      g.weather.setWeather(s, { now: true });
      for (let i = 0; i < 6; i++) {
        g.advance(0.2);
        await new Promise((r) => requestAnimationFrame(r));
      }
      const w = g.weather;
      return { ...w.getWeather(), open: w.gripAt(95, -845), person: w.sight(90), police: w.sight(60), beds: w.sound().beds.map((b: any) => b.id) };
    }, state);
    if (process.env.PICTURES) {
      // one spot per state, so that the nine pictures show all three
      const spot = SPOT[state] ?? [543, -652, 205, 0.1];
      await page.evaluate(async ([x, z, look, pitch]) => {
        const g = (window as any).__game;
        // the storm is looked at from behind the wheel: drops and wipers are only there
        if (g.weather.getWeather().state === 'storm') {
          g.placeCar(600, -806, 80);
          g.teleport(601, -803);
          g.advance(0.3);
          g.player.enterVehicle(true);
          g.setCamera({ firstPerson: true });
        } else {
          g.teleport(x, z, look);
        }
        g.setCamera({ compassDeg: look, pitch });
        for (let i = 0; i < 10; i++) {
          g.advance(0.1);
          await new Promise((r) => requestAnimationFrame(r));
        }
      }, spot);
      await page.screenshot({ path: `${process.env.PICTURES}/${state}.jpg`, type: 'jpeg', quality: 86 });
      await page.evaluate(() => {
        const g = (window as any).__game;
        g.setCamera({ firstPerson: false });
        if (g.state().player.mode === 'car') g.player.exitVehicle();
      });
    }
    expect.soft(errors, state).toEqual([]);
    errors.length = 0;
    expect.soft(seen[state].state).toBe(state);
  }
  expect.soft(seen.clear.grip.asphalt).toBe(1);
  expect.soft(seen.clear.person).toBeGreaterThan(85);
  expect.soft(seen.rain.grip.asphalt).toBeLessThan(0.85);
  expect.soft(seen.storm.grip.asphalt).toBeLessThan(seen.rain.grip.asphalt);
  expect.soft(seen.snow.grip.asphalt).toBeLessThan(seen.storm.grip.asphalt);
  expect.soft(seen.rain.open).toBeLessThan(0.9);
  expect.soft(seen.fog.person).toBeLessThan(60);
  expect.soft(seen.rain.beds).toContain('bed_rain_light');
  expect.soft(seen.snow.snowDepth).toBeGreaterThan(0.03);

  // a slow change by hand, then back to the forecast; the F9 key
  const slow = await page.evaluate(() => {
    const g = (window as any).__game;
    const w = g.weather;
    w.setWeather('clear', { now: true });
    w.setWeather('rain');
    const at: number[] = [];
    for (let i = 0; i < 6; i++) {
      g.advance(40);
      at.push(w.getWeather().rain);
    }
    w.release();
    return { at, tomorrow: w.forecast(1).text, eve: w.forecast(4) };
  });
  expect.soft(slow.at[0]).toBeLessThan(0.3);
  expect.soft(slow.at[5]).toBeGreaterThan(0.4);
  expect.soft(slow.tomorrow).toMatch(/Grad/);
  expect.soft(slow.eve).toMatchObject({ month: 12, date: 24 });
  expect.soft(slow.eve.spells.map((s: any) => s.state)).toContain('snow');
  await page.evaluate(() => (window as any).__game.weather.setWeather('clear', { now: true }));
  await page.keyboard.press('F9');
  expect.soft(await page.evaluate(() => (window as any).__game.weather.getWeather().state)).toBe('fair');

  // under the flyover the road stays dry for the tyres
  const under = await page.evaluate(() => {
    const g = (window as any).__game;
    g.weather.setWeather('rain', { now: true });
    g.teleport(690, -872, 262);
    g.advance(0.3);
    const p = g.state().player.position ?? { x: 690, z: -872 };
    return g.weather.gripAt(p.x, p.z);
  });
  expect.soft(under).toBe(1);

  // low quality, and dusk, compile their own shaders
  for (const q of ['low', 'high', 'medium']) {
    await page.evaluate(async (v) => {
      const g = (window as any).__game;
      g.setQuality(v);
      g.setPreset(v === 'low' ? 'dusk' : 'day');
      for (const s of ['rain', 'snow']) {
        g.weather.setWeather(s, { now: true });
        for (let i = 0; i < 5; i++) {
          g.advance(0.1);
          await new Promise((r) => requestAnimationFrame(r));
        }
      }
    }, q);
  }
  expect.soft(errors).toEqual([]);
});
