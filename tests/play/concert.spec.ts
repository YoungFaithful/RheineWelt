// The way into the concert, through it and out again (switch `concert`), with the real keys' meaning and the real physics.
// The world the tests run on has no arena yet: the page gets content files whose hall and front lie over ground that is
// there. Take `MOVE` away as soon as the arena's tiles are in the test world.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const CONTENT = new URL('../../regions/de-0211-duesseldorf/content/', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, CONTENT), 'utf8'));
const MOVE: [number, number] = [9564.6, 11852.1];
const FLOOR = 120;
const SHOTS = process.env.SHOTS;

const game = <T>(page: Page, f: (g: any) => T): Promise<T> => page.evaluate(`(${f.toString()})(window.__game)`) as Promise<T>;
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const pictures = (page: Page, n = 8) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
const concert = (page: Page) => game(page, (g) => g.concert.state());
const hint = (page: Page) => game(page, (g) => g.state().game.hint as string | null);

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const moved = (json: unknown) => ({ contentType: 'text/javascript', body: `export default ${JSON.stringify(json)}` });
  const by = ([x, z]: number[]) => [x! + MOVE[0], z! + MOVE[1]];
  await page.route('**/content/concert/hall.json*', (r) => {
    const h = read('concert/hall.json');
    h.place = { ...h.place, x: h.place.x + MOVE[0], z: h.place.z + MOVE[1], floor: FLOOR };
    Object.assign(h.front, { from: by(h.front.from), to: by(h.front.to) });
    return r.fulfill(moved(h));
  });
  await page.route('**/content/events/arena-konzert.json*', (r) => {
    const e = read('events/arena-konzert.json');
    return r.fulfill(moved({ ...e, place: by(e.place) }));
  });
  await page.goto(process.env.PLAYER ? '/?as=player&on=concert' : '/?on=street,clock,calendar,concert,figures,xmas');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000 });
  await game(page, (g) => {
    g.start(true);
    g.holdTime(true);
    g.setQuality('high');
    g.setDate('2005-12-30', 19.8);
  });
  await advance(page, 1);
  return errors;
}

/** Stands before a gate. */
async function toGate(page: Page, n = 0): Promise<void> {
  await page.evaluate((n) => {
    const g = (window as any).__game;
    const { x, z } = g.concert.state().gates[n];
    g.teleport(x, z);
  }, n);
  await advance(page, 1);
}

/** Presses the key and waits until the picture is there again. */
async function through(page: Page, row?: string): Promise<void> {
  await game(page, (g) => g.press('interact'));
  await advance(page, 0.2);
  if (row) {
    await page.evaluate((row) => {
      const g = (window as any).__game;
      g.events.emit('input.menu_pick', { index: g.state().game.menu.rows.findIndex((r: any) => (r.id ?? r) === row) });
    }, row);
  }
  for (let i = 0; i < 200; i++) {
    await advance(page, 0.2);
    await pictures(page, 2);
    if (i > 3 && !(await concert(page)).busy) return;
  }
  throw new Error('the picture stayed black');
}

test('one gets in with a ticket, walks about on all levels and gets out again', async ({ page }) => {
  test.setTimeout(500_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const errors = await open(page);
  await toGate(page, 2);
  const shot = async (name: string) => {
    if (!SHOTS) return;
    await pictures(page, 20);
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  };
  const money = () => game(page, (g) => g.state().game.money as number);
  const rich = await money();
  const programs = () => game(page, (g) => g.state().renderer.programs as number);

  expect((await concert(page)).outside.stands).toBe(true);
  await advance(page, 6);
  expect(await hint(page)).toContain('Karte kaufen');
  if (SHOTS) {
    await page.evaluate(() => {
      const g = (window as any).__game;
      const [a, b] = [g.concert.state().gates[2], g.concert.state().gates[3]];
      const w = g.state().player.walker;
      const [ux, uz] = [(b.x - a.x) / 11, (b.z - a.z) / 11];
      g.freeCamera([a.x - uz * 11 - ux * 5, w.y + 2.6, a.z + ux * 11 - uz * 5], [a.x + ux * 3, w.y + 1.8, a.z + uz * 3]);
    });
    await shot('gate-from-the-road');
    await game(page, (g) => g.freeCamera(null));
  }
  await shot('gate');

  await pictures(page, 20);
  const before = await programs();
  await through(page);
  expect(await money()).toBe(rich - 3800);
  let s = await concert(page);
  expect(s).toMatchObject({ inside: true, phase: 'before' });
  expect(Math.abs(s.at[1])).toBeLessThan(0.2);
  await pictures(page, 20);
  expect(await programs(), 'no new shader inside').toBe(before);
  await shot('inside-before');
  // the evening begins; the clock goes on while he is inside
  await game(page, (g) => g.setDate('2005-12-30', 21));
  await advance(page, 1);
  s = await concert(page);
  console.log('after a jump of the date', JSON.stringify({ inside: s.inside, phase: s.phase }));
  if (!s.inside) {
    await toGate(page, 2);
    expect(await hint(page)).toContain('reingehen');
    expect(await hint(page)).not.toContain('kaufen');
    await through(page);
    expect(await money()).toBe(rich - 3800);
  }
  await shot('inside-floor-door');

  // towards the stage, through the crowd
  await page.evaluate(() => (window as any).__game.setInput({ forward: 1, right: 0, run: true }));
  await advance(page, 6);
  await page.evaluate(() => (window as any).__game.setInput(null));
  await advance(page, 0.5);
  s = await concert(page);
  console.log('walked to', JSON.stringify(s.at), JSON.stringify(s.hall), JSON.stringify(await game(page, (g) => g.state().renderer)));
  expect(Math.abs(s.at[1])).toBeLessThan(0.3);
  console.log('camera', await page.evaluate(() => { const g = (window as any).__game; const w = g.state().player.walker; const c = g.camera.position; return JSON.stringify([c.x - w.x, c.y - w.y, c.z - w.z, g.player.drawn().figure.visible]); }));
  await shot('inside-crowd');
  expect(await game(page, (g) => g.save.get('player')?.mode ?? 'foot')).toBe('foot');

  /** The camera stands well behind the player and over him, not in the rows. */
  const free = async () => {
    await pictures(page);
    const [back, up] = await page.evaluate(() => {
      const g = (window as any).__game;
      const [w, c] = [g.state().player.walker, g.camera.position];
      return [Math.hypot(c.x - w.x, c.z - w.z), c.y - w.y];
    });
    expect(back).toBeGreaterThan(1.6);
    expect(up).toBeGreaterThan(2);
  };
  // back to a door, up, down, out
  const doorAt = async (where: string) => {
    await page.evaluate(async (where) => {
      const g = (window as any).__game;
      const { DOORS } = await import('/src/game/events/concert/doors.ts' as string);
      const d = DOORS.find((o: any) => o.where === where);
      const [x, y, z] = g.concert.hall().world(d.x, d.y, d.z);
      g.teleport(x, z, undefined, y);
    }, where);
    await advance(page, 0.5);
    expect(await hint(page)).toContain('gehen');
  };
  await doorAt('floor');
  await through(page, 'concert-upper');
  s = await concert(page);
  expect(s.at[1]).toBeGreaterThan(25);
  await free();
  await shot('inside-upper');
  await doorAt('upper');
  await through(page, 'concert-lower');
  s = await concert(page);
  expect(s.at[1]).toBeGreaterThan(8);
  await free();
  await shot('inside-lower');
  await doorAt('lower');
  // what is saved now lies outside, at the gate
  await advance(page, 6);
  const saved = await game(page, (g) => g.save.get('player'));
  const gate = s.gates[2];
  expect(Math.hypot(saved.x - gate.x, saved.z - gate.z)).toBeLessThan(5);
  expect(saved.y).toBeUndefined();

  await through(page, 'concert-out');
  s = await concert(page);
  expect(s.inside).toBe(false);
  const me = await game(page, (g) => g.state().player.walker);
  expect(Math.hypot(me.x - gate.x, me.z - gate.z)).toBeLessThan(5);
  expect(Math.abs(me.y - me.ground)).toBeLessThan(0.5);
  await shot('outside-again');

  // at the end of the evening everybody is put out
  await toGate(page, 2);
  await through(page);
  expect((await concert(page)).inside).toBe(true);
  await game(page, (g) => g.setDate('2006-01-10', 12));
  await advance(page, 1);
  s = await concert(page);
  expect(s).toMatchObject({ inside: false, phase: null });
  expect(s.outside.stands).toBe(false);
  await pictures(page);
  await shot('next-year');
  expect(errors).toEqual([]);
});
