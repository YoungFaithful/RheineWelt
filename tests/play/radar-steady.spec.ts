// The radar and the full map must not blink: at rest every picture is the same and never empty,
// while turning the picture changes a little with every frame. Checked on a Retina and a normal
// screen at the page zooms people use (a zoom makes the pixel ratio a fraction: the radar once
// emptied itself in every picture then), and on a machine that only manages 20 pictures a second.
import { expect, test, type Browser } from '@playwright/test';

interface Frame {
  hash: number;
  /** pixels that are not see-through */
  opaque: number;
  /** mean change per colour value against the frame before */
  diff: number;
  width: number;
}

const SCREENS: { name: string; ratio: number; slowMs?: number }[] = [
  { name: 'Retina 100 %', ratio: 2 },
  { name: 'Retina 80 %', ratio: 1.6 },
  { name: 'Retina 90 %, 20 pictures a second', ratio: 1.8, slowMs: 45 },
  { name: 'Retina 110 %', ratio: 2.2 },
  { name: 'Retina 125 %', ratio: 2.5 },
  { name: 'normal screen 90 %', ratio: 0.9 },
  { name: 'normal screen 110 %', ratio: 1.1 },
];

async function open(browser: Browser, ratio: number) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: ratio });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => (window as any).__game.start(true));
  await page.waitForTimeout(1500);
  // near the eastern edge: streets, the hatched land beyond the area and symbols on the rim
  await page.evaluate(() => (window as any).__game.teleport(905, -500, 90));
  await page.waitForTimeout(1200);
  return { context, page, errors };
}

/** Reads a canvas after each of `n` consecutive pictures of the running game. */
const record = (page: import('@playwright/test').Page, selector: string, n: number, turnDeg: number, slowMs: number) =>
  page.evaluate(
    async ({ selector, n, turnDeg, slowMs }) => {
      const g = (window as any).__game;
      const from = document.querySelector(selector) as HTMLCanvasElement;
      const copy = document.createElement('canvas');
      const c = copy.getContext('2d', { willReadFrequently: true })!; // a copy: the game's own canvas stays on the graphics card
      const frames: Frame[] = [];
      let before: Uint8ClampedArray | null = null;
      let deg = 90;
      for (let i = 0; i < n; i++) {
        if (turnDeg) g.setCamera({ compassDeg: (deg += turnDeg) });
        await new Promise((r) => requestAnimationFrame(r));
        const t = performance.now();
        while (performance.now() - t < slowMs) {
          /* a loaded machine */
        }
        copy.width = from.width;
        copy.height = from.height;
        c.drawImage(from, 0, 0);
        const d = c.getImageData(0, 0, copy.width, copy.height).data;
        let hash = 0;
        let opaque = 0;
        let diff = 0;
        for (let k = 0; k < d.length; k += 4) {
          hash = (hash * 31 + d[k]! + d[k + 1]! * 3 + d[k + 2]! * 7 + d[k + 3]! * 11) | 0;
          if (d[k + 3]! > 100) opaque++;
          if (before) diff += Math.abs(d[k]! - before[k]!) + Math.abs(d[k + 1]! - before[k + 1]!) + Math.abs(d[k + 2]! - before[k + 2]!) + Math.abs(d[k + 3]! - before[k + 3]!);
        }
        before = d;
        frames.push({ hash, opaque, diff: diff / d.length, width: from.width });
      }
      return frames;
    },
    { selector, n, turnDeg, slowMs },
  );

for (const screen of SCREENS) {
  test(`radar and map do not blink: ${screen.name}`, async ({ browser }) => {
    const { context, page, errors } = await open(browser, screen.ratio);
    const slow = screen.slowMs ?? 0;
    await expect(page.locator('#radar')).toBeVisible();

    // ---- at rest: 60 pictures, all the same, the disc filled
    const rest = await record(page, '#radar canvas', 60, 0, slow);
    const disc = Math.PI * (98 / 208) ** 2 * rest[0]!.width ** 2;
    expect(Number.isInteger(rest[0]!.width), 'whole pixels').toBe(true);
    expect(new Set(rest.map((f) => f.hash)).size, 'the same picture in every frame at rest').toBe(1);
    expect(Math.min(...rest.map((f) => f.opaque)), 'never empty').toBeGreaterThan(disc * 0.95);

    // ---- turning slowly: a new picture every frame, each a small step from the one before
    const turn = (await record(page, '#radar canvas', 60, 0.4, slow)).slice(1);
    expect(Math.min(...turn.map((f) => f.opaque)), 'never empty while turning').toBeGreaterThan(disc * 0.95);
    const steps = turn.map((f) => f.diff).sort((a, b) => a - b);
    const median = steps[steps.length >> 1]!;
    console.log(`${screen.name}: radar ${rest[0]!.width} px, change per frame while turning ${steps[0]!.toFixed(2)} to ${steps.at(-1)!.toFixed(2)} (median ${median.toFixed(2)}) of 255`);
    expect(steps[0], 'every frame is drawn anew').toBeGreaterThan(0);
    expect(steps.at(-1)!, 'no jump: the largest change stays close to the usual one').toBeLessThan(median * 1.6);
    expect(median, 'no shimmer: a small turn changes the picture a little').toBeLessThan(6);

    // ---- the full map at rest
    await page.keyboard.press('KeyM');
    await expect(page.locator('#map')).toBeVisible();
    await page.waitForTimeout(700); // the sharp picture follows the first one
    const full = await record(page, '#map > canvas', 30, 0, slow);
    expect(new Set(full.map((f) => f.hash)).size, 'the full map rests').toBe(1);
    expect(Math.min(...full.map((f) => f.opaque)), 'the full map is filled').toBe(full[0]!.width * Math.round((full[0]!.width * 720) / 1280));
    await page.keyboard.press('KeyM');
    await expect(page.locator('#radar')).toBeVisible();
    const back = await record(page, '#radar canvas', 10, 0, slow);
    expect(Math.min(...back.map((f) => f.opaque)), 'the radar is back and filled').toBeGreaterThan(disc * 0.95);

    expect(errors).toEqual([]);
    await context.close();
  });
}
