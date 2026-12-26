// The Japan day (switch `japanDay`) with real keys: the offer at the stage on an ordinary day, the jump, the card, one go at the
// drums and one at the firing desk, again at one key, and out again. SHOTS = folder for pictures. Needs the larger world.
import { expect, test, type Page } from '@playwright/test';
import { loaded, open } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
const part = (page: Page, name: 'japanDrums' | 'japanFireworks') => page.evaluate((n) => (window as any).__game.eventParts[n].state(), name);
const hint = (page: Page) => page.evaluate(() => (window as any).__game.state().game.hint as string | null);
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.jpg`, type: 'jpeg', quality: 88 })));
const stand = async (page: Page, x: number, z: number, to: number) => {
  for (let i = 0; i < 2; i++) {
    await page.evaluate(([x, z, to]) => (window as any).__game.teleport(x, z, to), [x, z, to] as const);
    await loaded(page);
  }
};
/** Presses the real keys of the notes when they are due, through the browser's own key events; leaves every `skip`th out. */
const play = (page: Page, name: 'japanDrums' | 'japanFireworks', keys: Record<string, string>, skip = 0) =>
  page.evaluate(({ name, keys, skip }) => {
    const p = (window as any).__game.eventParts[name].play;
    const done = new Set();
    let n = 0;
    clearInterval((window as any).__hands);
    (window as any).__hands = setInterval(() => {
      if (p.phase !== 'go') return;
      const { heard } = p.state();
      for (const note of p.piece.notes) {
        if (done.has(note) || note.at > heard + 0.004) continue;
        done.add(note);
        if (heard - note.at > 0.1 || (skip && ++n % skip === 0)) continue;
        for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: keys[note.key], bubbles: true, cancelable: true }));
      }
    }, 4);
  }, { name, keys, skip });

test('the drums by day and the firing desk by night, from the offer to the result', async ({ page }) => {
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  const problems = await open(page, 'districtPlate', 'japanDay');
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.weather.setWeather('rain', { now: true });
    g.setDate('2005-05-10', 14);
    g.weather.release();
    g.holdTime(false);
  });

  // an ordinary day: a post, a mark on the map, an offer
  await stand(page, -6625, -8432.5, 23);
  await expect.poll(() => hint(page)).toContain('Japan-Tag');
  await shot(page, 'k0-post');
  await page.keyboard.press('KeyE');
  await expect.poll(() => page.evaluate(() => (window as any).__game.state().game.menu?.id ?? null)).toBe('event-offer');
  await shot(page, 'k1-offer');
  await page.keyboard.press('Enter');

  // the day itself
  await expect.poll(async () => (await part(page, 'japanDrums')).site, { timeout: 90_000 }).toMatchObject({ up: 'day', building: false });
  await expect.poll(async () => (await part(page, 'japanDrums')).card, { timeout: 20_000 }).toBe(true);
  expect((await part(page, 'japanDrums')).site.people).toBeGreaterThan(300);
  // it rained when he left; the day is dry, the ground too
  expect(await page.evaluate(() => (window as any).__game.weather.getWeather())).toMatchObject({ state: 'clear', held: false, rain: 0, wet: 0, puddles: 0 });
  await page.waitForTimeout(1200);
  await shot(page, 'k2-card');
  await expect.poll(() => hint(page)).toContain('Mittrommeln');
  await page.keyboard.press('KeyE');
  await expect.poll(async () => (await part(page, 'japanDrums')).play.phase).toBe('pick');
  await page.waitForTimeout(900);
  await shot(page, 'k3-pick');
  await play(page, 'japanDrums', { l: 'KeyD', L: 'KeyF', R: 'KeyJ', r: 'KeyK' }, 7);
  await page.keyboard.press('KeyF');
  await expect.poll(async () => (await part(page, 'japanDrums')).play.phase).toBe('go');
  await page.waitForTimeout(12_000);
  await shot(page, 'k4-drums');
  await expect.poll(async () => (await part(page, 'japanDrums')).play.phase, { timeout: 150_000 }).toBe('over');
  await page.waitForTimeout(800);
  const drums = (await part(page, 'japanDrums')).play;
  console.log('drums', JSON.stringify(drums));
  await shot(page, 'k5-result');
  expect(drums.share).toBeGreaterThan(0.6);
  expect(drums.share).toBeLessThan(0.95); // every seventh was left out
  await page.keyboard.press('KeyJ');
  await expect.poll(async () => (await part(page, 'japanDrums')).play.phase).toBe('go');
  await page.keyboard.press('KeyQ');
  await expect.poll(async () => (await part(page, 'japanDrums')).play.phase).toBe('off');

  // the evening of the same day
  await page.evaluate(() => (window as any).__game.setDate('2005-05-28', 22.95));
  await stand(page, -7275.6, -8222.5, 107);
  await expect.poll(() => hint(page), { timeout: 30_000 }).toContain('Feuerwerk zünden');
  expect(await page.evaluate(() => (window as any).__game.weather.getWeather())).toMatchObject({ state: 'clear', held: false, rain: 0, wet: 0 });
  await shot(page, 'k6-desk');
  await page.keyboard.press('KeyE');
  await expect.poll(async () => (await part(page, 'japanFireworks')).play.phase).toBe('pick');
  await page.waitForTimeout(900);
  await play(page, 'japanFireworks', { 1: 'KeyD', 2: 'KeyF', 3: 'KeyJ', 4: 'KeyK' });
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(20_000);
  await shot(page, 'k7-firing');
  const desk = await part(page, 'japanFireworks');
  console.log('desk', JSON.stringify(desk));
  expect(desk.play.phase).toBe('go');
  expect(desk.play.points).toBeGreaterThan(0);
  expect(desk.burning).toBeGreaterThan(0);
  await page.keyboard.press('KeyQ');
  await expect.poll(async () => (await part(page, 'japanFireworks')).play.phase).toBe('off');
  expect(problems).toEqual([]);
});

test('the drums with a controller, and what the day costs to draw', async ({ page }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  const problems = await open(page, 'districtPlate', 'japanDay');
  const at = async (day: string, hour: number, x: number, z: number, to: number) => {
    await page.evaluate(([day, hour]) => {
      const g = (window as any).__game;
      g.weather.setWeather('clear', { now: true });
      g.setQuality('high');
      g.setDate(day, hour);
      g.holdTime(false);
    }, [day, hour] as const);
    await stand(page, x, z, to);
    await page.waitForTimeout(6000);
    return page.evaluate(() => (({ calls, triangles, programs }) => ({ calls, triangles, programs }))((window as any).__game.state().renderer));
  };
  console.log('night, ordinary', JSON.stringify(await at('2005-05-10', 23.05, -6645, -8475, 300)));
  console.log('night, fireworks', JSON.stringify(await at('2005-05-28', 23.05, -6645, -8475, 300)));
  await shot(page, 'p0-night');
  console.log('day, ordinary', JSON.stringify(await at('2005-05-10', 15, -6625, -8432.5, 23)));
  console.log('day, Japan day', JSON.stringify(await at('2005-05-28', 15, -6625, -8432.5, 23)));
  await expect.poll(async () => (await part(page, 'japanDrums')).site, { timeout: 60_000 }).toMatchObject({ up: 'day', building: false });

  const tap = async (button: number) => {
    await page.evaluate((b) => (window as any).__game.pad({ buttons: { [b]: 1 } }), button);
    await page.waitForTimeout(120);
    await page.evaluate(() => (window as any).__game.pad({}));
    await page.waitForTimeout(120);
  };
  const [TRIANGLE, L1, R1, CIRCLE] = [3, 4, 5, 1];
  await tap(TRIANGLE);
  await expect.poll(async () => (await part(page, 'japanDrums')).play.phase).toBe('pick');
  await page.waitForTimeout(900);
  await shot(page, 'p1-pad');
  await page.evaluate(([l, r]) => {
    const g = (window as any).__game;
    const p = g.eventParts.japanDrums.play;
    const done = new Set();
    setInterval(() => {
      if (p.phase !== 'go') return;
      const { heard } = p.state();
      for (const n of p.piece.notes) {
        if (done.has(n) || n.at > heard + 0.01) continue;
        done.add(n);
        g.pad({ buttons: { [n.key === 'L' ? l : r]: 1 } });
        setTimeout(() => g.pad({}), 60);
      }
    }, 4);
  }, [L1, R1] as const);
  await tap(L1);
  await page.waitForTimeout(20_000);
  const { play: go } = await part(page, 'japanDrums');
  console.log('controller', JSON.stringify(go));
  await shot(page, 'p2-pad');
  expect(go.phase).toBe('go');
  expect(go.share).toBeGreaterThan(0.6);
  await tap(CIRCLE);
  await expect.poll(async () => (await part(page, 'japanDrums')).play.phase).toBe('off');
  expect(problems).toEqual([]);
});
