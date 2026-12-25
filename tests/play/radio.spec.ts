// The car radio in a real browser: music starts in the car, the keys work, and it gets quieter outside.
import { expect, test, type Page } from '@playwright/test';

interface RadioState {
  playing: boolean;
  on: boolean;
  station: string;
  track: string | null;
  seconds: number;
  volume: number;
  level: number;
  context: string;
}
const radio = (page: Page) => page.evaluate(() => (window as any).__game.radio.state() as RadioState);

/** Average over some seconds, so a pause between two drum hits does not count as silence. */
async function loudness(page: Page, seconds = 2): Promise<number> {
  return page.evaluate(async (ms) => {
    let sum = 0;
    let n = 0;
    for (const end = performance.now() + ms; performance.now() < end; n++) {
      sum += (window as any).__game.radio.state().level ** 2;
      await new Promise((r) => setTimeout(r, 40));
    }
    return Math.sqrt(sum / n);
  }, seconds * 1000);
}

const enterCar = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    const c = g.state().player.car;
    g.teleport(c.x + 2, c.z, 0);
    g.advance(0.2);
    g.player.enterVehicle();
  });

async function play(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.click('#play, #continue');
  await page.waitForFunction(() => (window as any).__game.isStarted());
}

test('the radio plays in the car, follows its keys and fades outside', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // the second tape stands in the middle of an even track, so the loudness comparisons below are fair
  await page.addInitScript(() => localStorage.setItem('suedwaerts.radio.v1', JSON.stringify({ spots: { feierabend: { track: 'feierabend/robbero-dirtbag.mp3', seconds: 40 } } })));
  await page.goto('/');
  await play(page);

  // on foot, before ever sitting in the car: silence
  expect((await radio(page)).playing).toBe(false);
  await page.keyboard.press('b');
  expect((await radio(page)).station).toBe('boombap');

  await enterCar(page);
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(1);
  await expect(page.locator('#radio')).toHaveClass('on');
  await page.screenshot({ path: 'test-results/radio-display.png' });
  expect(await loudness(page)).toBeGreaterThan(0.001); // any track of the tape, some begin softly

  // N: another track of the same tape
  const first = await radio(page);
  await page.keyboard.press('n');
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(1);
  const second = await radio(page);
  expect(second.station).toBe(first.station);
  expect(second.track).not.toBe(first.track);

  // B: the other tape
  await page.keyboard.press('b');
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(41);
  const third = await radio(page);
  expect(third.station).toBe('feierabend');
  expect(await loudness(page)).toBeGreaterThan(0.005);

  // volume keys, kept apart from the save game
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  expect((await radio(page)).volume).toBeCloseTo(0.4);
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('suedwaerts.radio.v1') ?? '{}'));
  expect(stored).toMatchObject({ volume: 0.6, station: 'feierabend' });

  // dialogue ducks the music
  const talk = (on: boolean) =>
    page.evaluate((on) => {
      const e = (window as any).__game.events;
      if (on) e.emit('dialogue.show', { speaker: '', text: '', index: 0, count: 1, options: [] });
      else e.emit('dialogue.hide', {});
    }, on);
  const before = await loudness(page);
  await talk(true);
  await page.waitForTimeout(500);
  expect(await loudness(page)).toBeLessThan(before * 0.6);
  await talk(false);
  await page.waitForTimeout(1000);

  // pause menu: silence, then on again
  await page.evaluate(() => (window as any).__game.events.emit('game.paused', { paused: true }));
  await page.waitForTimeout(600);
  expect(await loudness(page, 0.5)).toBeLessThan(0.001);
  await page.evaluate(() => (window as any).__game.events.emit('game.paused', { paused: false }));
  await page.waitForTimeout(600);
  const again = await loudness(page);
  expect(again).toBeGreaterThan(0.005);

  // out of the car: much quieter beside it, silent and stopped far away, back again on return
  await page.evaluate(() => (window as any).__game.player.exitVehicle());
  await page.waitForTimeout(800);
  const beside = await loudness(page);
  expect(beside).toBeGreaterThan(0);
  expect(beside).toBeLessThan(again * 0.5);
  const car = await page.evaluate(() => (window as any).__game.state().player.car as { x: number; z: number });
  await page.evaluate(({ x, z }) => (window as any).__game.teleport(x + 45, z, 0), car);
  await expect.poll(async () => (await radio(page)).playing).toBe(false);
  await page.waitForTimeout(600);
  expect(await loudness(page, 0.5)).toBeLessThan(0.0005);
  await page.evaluate(({ x, z }) => (window as any).__game.teleport(x + 3, z, 0), car);
  await expect.poll(async () => (await radio(page)).playing).toBe(true);
  console.log(`level: in the car ${again.toFixed(4)}, beside it ${beside.toFixed(4)}`);
  expect(errors).toEqual([]);
});

test('after a reload the tape goes on where it stopped, and own files play', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'suedwaerts.radio.v1',
      JSON.stringify({ on: true, volume: 0.5, carSound: false, station: 'boombap', spots: { boombap: { track: 'boombap/robbero-spheres.mp3', seconds: 100 } } }),
    );
  });
  await page.goto('/');
  await play(page);
  await enterCar(page);
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(100.5);
  expect((await radio(page)).track).toBe('boombap/robbero-spheres.mp3');

  await page.keyboard.press('p');
  await page.click('#pm-settings');
  await page.click('#pm-tab-sound');
  await expect(page.locator('#radio-menu')).toBeVisible();
  await page.locator('#radio-menu').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/radio-menu.png' });
  const chooser = page.waitForEvent('filechooser');
  await page.click('#radio-files');
  await (await chooser).setFiles(['public/radio/boombap/macleod-griphop.mp3', 'package.json']);
  await expect(page.locator('#radio-note')).toContainText('1 Titel');
  await page.click('#resume');
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(1);
  expect(await radio(page)).toMatchObject({ station: 'eigene', track: 'macleod-griphop.mp3', playing: true });
  expect(await loudness(page)).toBeGreaterThan(0.005);
});

test('a track fades into the next one at its end', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('suedwaerts.radio.v1', JSON.stringify({ spots: { boombap: { track: 'boombap/robbero-this-beat.mp3', seconds: 188 } } })));
  await page.goto('/');
  await play(page);
  await enterCar(page);
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(188);
  await expect.poll(async () => (await radio(page)).track, { timeout: 20_000 }).not.toBe('boombap/robbero-this-beat.mp3');
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(0.5);
  expect(await radio(page)).toMatchObject({ playing: true, station: 'boombap' });
});

test('a chosen folder is remembered for the next visit', async ({ page }) => {
  // stands in for Chrome's folder dialog: a folder in the browser's own storage, with a sub-folder
  await page.addInitScript(() => {
    (window as any).showDirectoryPicker = async () => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('Musik', { create: true });
      const sub = await dir.getDirectoryHandle('Album', { create: true });
      const write = async (d: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const w = await (await d.getFileHandle(name, { create: true })).createWritable();
        await w.write(data);
        await w.close();
      };
      await write(sub, '01 - Jemand - Lied.mp3', await (await fetch('/radio/feierabend/robbero-dirtbag.mp3')).blob());
      await write(dir, 'liesmich.txt', new Blob(['x']));
      return dir;
    };
  });
  await page.goto('/');
  await play(page);
  await page.keyboard.press('p');
  await page.click('#pm-settings');
  await page.click('#pm-tab-sound');
  await page.click('#radio-folder');
  await expect(page.locator('#radio-note')).toContainText('„Musik“: 1 Titel');

  await page.reload();
  await play(page);
  await enterCar(page);
  await expect.poll(async () => (await radio(page)).seconds, { timeout: 20_000 }).toBeGreaterThan(1);
  expect(await radio(page)).toMatchObject({ station: 'eigene', track: 'Album/01 - Jemand - Lied.mp3' });
  await expect(page.locator('#radio .track')).toHaveText('Jemand – Lied');
});
