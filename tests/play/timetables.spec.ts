// Pictures of the timetable at a stop from three distances, the hint, and the sheet large on the screen, with what a player gets;
// then the same views with the plain cases, for comparison and cost.
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Stops: name, id of the pole, a place close by. No id: the case with the most sticker remains round there. */
const STOPS: [string, string, number, number][] = [['orangerie', 'stop:243_-546', 243, -546], ['stickers', '', 605, -921]];

async function begin(page: Page, more: string): Promise<void> {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`/?as=player${more}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000, polling: 500 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.setPreset('day');
  });
}
const go = async (page: Page, x: number, z: number, deg: number, wait: number): Promise<void> => {
  await page.evaluate(([x, z, deg]) => (window as any).__game.teleport(x, z, deg), [x, z, deg]);
  await page.waitForFunction(([x, z]) => (window as any).__game.world.isLoaded(x, z), [x, z], { timeout: 120_000, polling: 500 });
  await page.waitForTimeout(wait);
};
/** Metres and degrees beside the front, for each view of the case. */
const VIEWS: Record<string, [number, number]> = { '1.5m': [1.5, 0], '0.5m': [0.5, 0], '6m': [6, 0], '0.5m-side': [0.5, 50], '1.5m-side': [1.5, 50], '6m-side': [6, 50], back: [0.8, 150] };
const IN_SHELTER = ['1.5m', '0.5m', '1.5m-side'];
/** Says what each view costs, as the mean of 60 pictures. */
async function views(page: Page, c: any, path: (name: string) => string, which = Object.keys(VIEWS)): Promise<Record<string, any>> {
  const cost: Record<string, any> = {};
  for (const [view, [metres, deg]] of Object.entries(VIEWS)) {
    if (!which.includes(view)) continue;
    await page.evaluate(({ c, metres, deg }) => {
      const g = (window as any).__game;
      const y = g.world.standAt(c.x, c.z) ?? g.world.groundAt(c.x, c.z);
      g.teleport(c.x + c.nx * 8, c.z + c.nz * 8, 0); // out of the picture
      const [s, k] = [Math.sin((deg * Math.PI) / 180) * metres, Math.cos((deg * Math.PI) / 180) * metres];
      const eye = [c.x + c.nx * k - c.nz * s, y + 1.5 + (deg ? 0.12 * metres : 0), c.z + c.nz * k + c.nx * s];
      g.freeCamera(eye, [c.x, y + 1.5, c.z]);
    }, { c, metres, deg });
    await page.waitForTimeout(3000);
    await page.addStyleTag({ content: '#hint { visibility: hidden }' }).then((s) => s.evaluate((e) => ((e as HTMLElement).className = 'no-hint')));
    cost[view] = await page.evaluate(async () => {
      const g = (window as any).__game;
      const sum = { calls: 0, triangles: 0, programs: 0 };
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const r = g.state().renderer;
        for (const k of ['calls', 'triangles', 'programs'] as const) sum[k] += r[k] / 60;
      }
      const cases: string[] = [];
      g.scene.getObjectByName('timetable cases')?.traverse((m: any) => m.isInstancedMesh && m.visible && m.count > 0 && cases.push(`${m.count} x ${m.name} ${m.material.name} ${(m.geometry.index ?? m.geometry.attributes.position).count / 3}`));
      return { ...sum, cases };
    });
    await page.screenshot({ path: path(view) });
  }
  await page.evaluate(() => {
    document.querySelectorAll('.no-hint').forEach((e) => e.remove());
    (window as any).__game.freeCamera(null);
  });
  return cost;
}

test('the timetable at the stop and large on the screen', async ({ page }, info) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await begin(page, '');
  const seen: any[] = [];
  const names = new Map<string, string>();
  const shelters: [string, any][] = [];
  for (const [name, wish, x, z] of STOPS) {
    await page.evaluate(() => (window as any).__game.holdTime(true));
    await go(page, x, z, 0, 8000);
    const find = (): Promise<any> => page.evaluate(async ([x, z, wish]) => {
      const t = (window as any).__game.world.dressing?.timetables();
      const all: any[] = t?.near(x, z, wish ? 300 : 700) ?? [];
      // the board in the shelter has the same id: the case on the post is the one at the pole
      const far = (q: any): number => Math.hypot(q.x - x, q.z - z);
      if (wish) return all.filter((q) => q.id === wish).sort((a, b) => far(a) - far(b))[0] ?? null;
      // the game's own modules, served as they are
      const [film, board] = ['/src/world/stops/film.ts', '/src/world/stops/board.ts'];
      const { wearOf } = await import(/* @vite-ignore */ film!);
      const { boardFor, departures } = await import(/* @vite-ignore */ board!);
      const stuck = (q: any): number => (departures(t.times, q.id).length ? wearOf(q.id, boardFor(t.times, q.id)).remains.length : 0);
      return all.filter((q) => stuck(q) > 0).sort((a, b) => stuck(b) - stuck(a))[0] ?? null;
    }, [x, z, wish] as const);
    await expect.soft.poll(find, { message: `the case ${name}`, timeout: 60_000 }).toBeTruthy();
    const c = await find();
    if (!c) continue;
    const id: string = c.id;
    names.set(id, name);
    seen.push(c);
    console.log(name, 'moulded', JSON.stringify(await views(page, c, (v) => info.outputPath(`${name}-${v}.png`))));
    if (wish) {
      const board = await page.evaluate(({ c }) => ((window as any).__game.world.dressing?.timetables()?.near(c.x, c.z, 14) ?? []).find((q: any) => q.id === c.id && Math.hypot(q.x - c.x, q.z - c.z) > 1) ?? null, { c });
      expect.soft(board, 'the board in the shelter').toBeTruthy();
      if (board) {
        shelters.push([name, board]);
        console.log(name, 'shelter', JSON.stringify(board), JSON.stringify(await views(page, board, (v) => info.outputPath(`${name}-shelter-${v}.png`), IN_SHELTER)));
      }
    }
    const deg = (Math.atan2(-c.nx, c.nz) * 180) / Math.PI;
    await page.evaluate(() => (window as any).__game.holdTime(false)); // the hint is renewed only while time runs
    await go(page, c.x + c.nx * 1.6, c.z + c.nz * 1.6, deg, 4000);
    await page.screenshot({ path: info.outputPath(`${name}-hint.png`) });
    const hint = await page.evaluate(() => document.querySelector('#hint')?.textContent ?? '');
    console.log(name, JSON.stringify(c), `hint: ${hint}`);
    expect.soft(hint).toContain('Fahrplan ansehen');
    const reading = (): Promise<string | null> => page.evaluate(() => (window as any).__game.timetable.reading);
    for (const close of ['KeyE', 'Escape', 'KeyW']) {
      await page.keyboard.press('KeyE');
      await expect.soft.poll(reading, { message: `opens before ${close}` }).toBe(id);
      if ((await reading()) !== id) await page.evaluate(() => (window as any).__game.timetable.action('E')?.run());
      await page.waitForTimeout(700);
      if (close === 'KeyE') await page.screenshot({ path: info.outputPath(`${name}-large.png`) });
      await page.keyboard.press(close);
      await expect.soft.poll(reading, { message: `${close} closes` }).toBeNull();
      await page.waitForTimeout(500);
    }
  }
  await begin(page, '&off=mouldedCases,shelterTimetables');
  for (const [i, c] of seen.entries()) {
    const name = names.get(c.id)!;
    await go(page, c.x + c.nx * 8, c.z + c.nz * 8, 0, i ? 8000 : 12_000);
    console.log(name, 'plain', JSON.stringify(await views(page, c, (v) => info.outputPath(`${name}-${v}-plain.png`))));
  }
  for (const [name, board] of shelters) {
    await go(page, board.x + board.nx * 8, board.z + board.nz * 8, 0, 8000);
    console.log(name, 'shelter plain', JSON.stringify(await views(page, board, (v) => info.outputPath(`${name}-shelter-${v}-plain.png`), IN_SHELTER)));
  }
  expect(errors).toEqual([]);
});
