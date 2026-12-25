// The maps: corner radar and full-screen map, the way-point with mouse, keyboard and the simulated
// controller, its route on both maps and the arrows on the road.
import { expect, test, type Page } from '@playwright/test';

const B = { cross: 0, circle: 1, triangle: 3, R2: 7, up: 12, down: 13, right: 15, touch: 17 } as const;
/** On the Brucknerstraße, some hundred metres from the avenue. */
const STREET = { x: 605, z: -429 };

interface MapView {
  open: boolean;
  cx: number;
  cz: number;
  zoom: number;
  legend: string[];
  selected: string;
  waypoint: { x: number; z: number } | null;
  way: { length: number; left: number; points: number } | null;
  routes: string[];
  radar: { visible: boolean; up: number; routes: string[]; marks: { kind: string; stuck: boolean }[]; cost: { pictures: number; meanMs: number; worst: number } };
}
const map = (page: Page) => page.evaluate(() => (window as any).__game.map() as MapView);
const state = (page: Page) => page.evaluate(() => (window as any).__game.state());
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const pictures = (page: Page, n = 2) =>
  page.evaluate(async (n) => {
    const g = (window as any).__game;
    const from = g.state().frames;
    while (g.state().frames < from + n) await new Promise((r) => setTimeout(r, 5));
  }, n);
const tap = async (page: Page, button: number) => {
  await page.evaluate((b) => (window as any).__game.pad({ buttons: { [b]: 1 } }), button);
  await pictures(page);
  await page.evaluate(() => (window as any).__game.pad({}));
  await pictures(page);
};
/** Where a place of the world lies on the page. */
const onPage = async (page: Page, p: { x: number; z: number }) => {
  const m = await map(page);
  const box = (await page.locator('#map > canvas').boundingBox())!;
  return { x: box.x + box.width / 2 + (p.x - m.cx) * m.zoom, y: box.y + box.height / 2 + (p.z - m.cz) * m.zoom };
};
/** The way as World gives it, from where the player is. */
const expected = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.state().player;
    return g.route(p.position, g.map().waypoint, { for: p.mode }).length as number;
  });
/** Pixels in the colour of the way-point's route on a map. Read from a copy, so the map's own canvas stays on the graphics card. */
const routePixels = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const from = document.querySelector(selector) as HTMLCanvasElement;
    const c = document.createElement('canvas');
    c.width = from.width;
    c.height = from.height;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(from, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 200 && Math.abs(d[i]! - 255) < 12 && Math.abs(d[i + 1]! - 63) < 12 && Math.abs(d[i + 2]! - 160) < 12) n++;
    return n;
  }, selector);

test('map and radar: way-point with mouse, keys and controller', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.teleport(354, -810, 180);
    g.advance(0.3);
  });

  // ---- the radar while walking: it turns with the view, far symbols stick to the rim
  await expect(page.locator('#radar')).toBeVisible();
  let m = await map(page);
  expect(m.radar.marks.map((k) => k.kind)).toEqual(expect.arrayContaining(['shop', 'stop', 'car']));
  expect(m.radar.marks.some((k) => k.stuck)).toBe(true);
  const up = m.radar.up;
  await page.evaluate(() => (window as any).__game.setCamera({ compassDeg: 90 }));
  await advance(page, 0.1);
  expect(Math.abs((await map(page)).radar.up - up)).toBeGreaterThan(1);

  // ---- mouse: open, zoom out with the wheel, click on a street
  await page.keyboard.press('KeyM');
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#radar'), 'the radar makes room').toBeHidden();
  await expect(page.locator('#map-help')).toContainText('Mausrad');
  const start = await map(page);
  await page.mouse.move(720, 400);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100);
  await page.waitForTimeout(300);
  m = await map(page);
  expect(m.zoom).toBeLessThan(start.zoom);
  let at = await onPage(page, STREET);
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(100);
  m = await map(page);
  expect(m.waypoint!.x).toBeCloseTo(STREET.x, -1);
  expect(m.waypoint!.z).toBeCloseTo(STREET.z, -1);
  const length = await expected(page);
  expect(length, 'some hundred metres').toBeGreaterThan(300);
  expect(Math.abs(m.way!.length - length)).toBeLessThan(3);
  expect(m.routes).toEqual(['way']);
  expect(await routePixels(page, '#map > canvas'), 'the route is drawn on the map').toBeGreaterThan(500);
  await expect(page.locator('#map-way')).toContainText('m');

  // ---- dragging moves the map and sets nothing
  await page.mouse.move(800, 300);
  await page.mouse.down();
  await page.mouse.move(700, 350, { steps: 4 });
  await page.mouse.up();
  expect((await map(page)).cx).not.toBeCloseTo(m.cx, 0);
  expect((await map(page)).waypoint).toEqual(m.waypoint);

  // ---- back in the game: the radar shows it and the arrows on the road lead there
  await page.keyboard.press('KeyM');
  await expect(page.locator('#map')).toBeHidden();
  await advance(page, 0.3);
  m = await map(page);
  expect(m.radar.visible).toBe(true);
  expect(m.radar.routes).toEqual(['way']);
  expect(await routePixels(page, '#radar canvas'), 'the route is drawn on the radar').toBeGreaterThan(40);
  const arrows = (await state(page)).game.route;
  expect(arrows.visible).toBe(true);
  expect(Math.abs(arrows.length - length)).toBeLessThan(3);

  // ---- keyboard: the legend jumps to a symbol, Backspace clears the way-point
  await page.keyboard.press('KeyM');
  for (let i = 0; i < 20 && (await map(page)).selected !== 'stop'; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('KeyE');
  const first = await map(page);
  expect([first.cx, first.cz]).not.toEqual([start.cx, start.cz]);
  await page.keyboard.press('KeyE');
  expect((await map(page)).cx).not.toBe(first.cx);
  await page.keyboard.press('Backspace');
  m = await map(page);
  expect(m.waypoint).toBeNull();
  expect(m.routes).toEqual([]);
  // the legend with the mouse
  await page.locator('#map-legend .row[data-kind="food"]').click();
  expect((await map(page)).selected).toBe('food');
  await page.keyboard.press('Escape');
  await expect(page.locator('#map')).toBeHidden();
  await expect(page.locator('#pause')).toBeHidden();
  await advance(page, 0.3);
  m = await map(page);
  expect(m.radar.routes).toEqual([]);
  expect((await state(page)).game.route, 'no arrows without a goal').toBeNull();
  expect(await routePixels(page, '#radar canvas')).toBeLessThan(10);

  // ---- the same with the controller
  await page.evaluate(() => (window as any).__game.pad({}));
  await pictures(page);
  await tap(page, B.touch);
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#map-help [data-pad="cross"]')).toBeVisible();
  const before = await map(page);
  // the left stick moves the crosshair to the street
  for (let i = 0; i < 400; i++) {
    m = await map(page);
    const dx = STREET.x - m.cx;
    const dz = STREET.z - m.cz;
    const d = Math.hypot(dx, dz);
    if (d < 12) break;
    const k = Math.min(1, 0.3 + d / 150) / d;
    await page.evaluate((axes) => (window as any).__game.pad({ axes }), [dx * k, dz * k, 0, 0]);
    await pictures(page, 1);
  }
  await page.evaluate(() => (window as any).__game.pad({}));
  await pictures(page);
  m = await map(page);
  expect(m.cx).not.toBe(before.cx);
  expect(m.selected, 'the stick does not touch the legend').toBe(before.selected);
  await page.evaluate(() => (window as any).__game.pad({ buttons: { 7: 1 } }));
  await pictures(page, 5);
  await page.evaluate(() => (window as any).__game.pad({}));
  await pictures(page);
  expect((await map(page)).zoom, 'R2 zooms in').toBeGreaterThan(m.zoom);
  await tap(page, B.cross);
  m = await map(page);
  expect(m.waypoint).not.toBeNull();
  expect(Math.hypot(m.waypoint!.x - STREET.x, m.waypoint!.z - STREET.z)).toBeLessThan(25);
  expect(Math.abs(m.way!.length - (await expected(page)))).toBeLessThan(3);
  await tap(page, B.circle);
  await expect(page.locator('#map')).toBeHidden();
  await advance(page, 0.3);
  expect((await map(page)).radar.routes).toEqual(['way']);
  await tap(page, B.touch);
  // the d-pad: legend to the way-point, jump there, and the same button clears it
  for (let i = 0; i < 20 && (await map(page)).selected !== 'way'; i++) await tap(page, B.down);
  await tap(page, B.right);
  await tap(page, B.cross);
  expect((await map(page)).waypoint).toBeNull();
  await tap(page, B.touch);
  await expect(page.locator('#map')).toBeHidden();

  // ---- arriving at a way-point clears it
  await page.keyboard.press('KeyM');
  at = await onPage(page, { x: 470, z: -698 });
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press('KeyM');
  await advance(page, 0.2);
  expect((await map(page)).waypoint).not.toBeNull();
  await page.evaluate(() => {
    const g = (window as any).__game;
    const w = g.map().waypoint;
    g.teleport(w.x + 3, w.z);
    g.advance(0.2);
  });
  expect((await map(page)).waypoint).toBeNull();
  await expect(page.locator('#toasts')).toContainText('Wegpunkt erreicht');

  // ---- cost of the radar
  m = await map(page);
  console.log(`radar: ${m.radar.cost.meanMs.toFixed(3)} ms per picture over ${m.radar.cost.pictures} pictures, worst ${m.radar.cost.worst.toFixed(1)} ms`);
  expect(m.radar.cost.meanMs).toBeLessThan(1.5);
  expect(errors).toEqual([]);
});
