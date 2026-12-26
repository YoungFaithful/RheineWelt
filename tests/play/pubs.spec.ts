// The breweries in the running game: Altbier is brought, water is ignored, Kölsch ends on the pavement or with a tip, and
// the round is won with one glass in each house. ?on=pubs and what it needs.
import { expect, test, type Page } from '@playwright/test';

type Pubs = { houses: { id: string; doing: string; table: { x: number; z: number }; waiter: { x: number; z: number } }[]; tally: { marks: Record<string, number>; paid: string[] }; round: { phase: string; been: string[] } };
const pubs = (page: Page): Promise<Pubs> => page.evaluate(() => (window as any).__game.pubs.debugState());
const advance = (page: Page, seconds: number): Promise<void> => page.evaluate(async (s) => {
  for (let i = 0; i < s * 5; i++) {
    (window as any).__game.advance(0.2);
    if (i % 5 === 0) await new Promise((r) => setTimeout(r, 20));
  }
}, seconds);
const press = (page: Page, what: string): Promise<void> => page.evaluate((w) => { (window as any).__game.press(w); (window as any).__game.advance(0.05); }, what);
const money = (page: Page): Promise<number> => page.evaluate(() => (window as any).__game.state().game.money);

/** A picture for whoever looks into test-results afterwards. */
const see = async (page: Page, name: string): Promise<void> => void (await page.screenshot({ path: test.info().outputPath(`${name}.jpg`), type: 'jpeg', quality: 85 }));

const AT: Record<string, [number, number]> = { 'brauerei-berger-strasse': [-6564, -8212], 'brauerei-bolkerstrasse': [-6384, -8336], 'brauerei-ratinger-strasse': [-6330, -8698], 'brauerei-wielandstrasse': [-5104, -8628] };

/** A jump asked for in the moment of the start is lost: again until he is there. */
async function jump(page: Page, x: number, z: number, look = 0): Promise<void> {
  await expect.poll(async () => {
    await page.evaluate(([x, z, look]) => (window as any).__game.teleport(x, z, look), [x, z, look]);
    await advance(page, 1);
    return page.evaluate(([x, z]) => { const v = (window as any).__game.state().player; const p = v.position ?? v; return Math.hypot(p.x - x!, p.z - z!) < 4; }, [x, z]);
  }, { timeout: 120_000 }).toBe(true);
}

/** To the player's table of this house, with its waiter on his rounds. */
async function goTo(page: Page, id: string): Promise<void> {
  const [x, z] = AT[id]!;
  await jump(page, x, z);
  await expect.poll(async () => { await advance(page, 1); return (await pubs(page)).houses.find((h) => h.id === id)?.doing; }, { timeout: 120_000 }).toBe('rounds');
  await page.evaluate(({ id, x, z }) => {
    const g = (window as any).__game;
    const t = g.pubs.debugState().houses.find((h: { id: string }) => h.id === id).table;
    const d = Math.hypot(x - t.x, z - t.z);
    // he looks at the house, as whoever comes from the lane does
    const look = (Math.atan2(t.x - x, -(t.z - z)) * 180) / Math.PI;
    g.teleport(t.x + ((x - t.x) / d) * 1.1, t.z + ((z - t.z) / d) * 1.1, look);
    g.setCamera({ compassDeg: look, pitch: 0.15 });
  }, { id, x, z });
  await advance(page, 0.6);
}
/** Runs along the streets towards a place, until this returns true or the seconds are over. */
async function runTo(page: Page, x: number, z: number, seconds: number, until: () => Promise<boolean>): Promise<void> {
  const at = (): Promise<{ x: number; z: number }> => page.evaluate(() => { const v = (window as any).__game.state().player; return v.position ?? v; });
  const way = await page.evaluate(([a, x, z]) => (window as any).__game.world.route(a, { x, z }, { for: 'foot' }).points as { x: number; z: number }[], [await at(), x, z] as const);
  let k = 0;
  for (let t = 0; t < seconds && !(await until()); t += 0.2) {
    const p = await at();
    while (k < way.length - 1 && Math.hypot(way[k]!.x - p.x, way[k]!.z - p.z) < 2) k++;
    await page.evaluate((deg) => { const g = (window as any).__game; g.setCamera({ compassDeg: deg, pitch: 0.1 }); g.setInput({ forward: 1, right: 0, run: true }); g.advance(0.2); }, (Math.atan2(way[k]!.x - p.x, -(way[k]!.z - p.z)) * 180) / Math.PI);
  }
  await page.evaluate(() => (window as any).__game.setInput(null));
}
async function order(page: Page, row: number): Promise<void> {
  await press(page, 'interact');
  for (let i = 0; i < row; i++) await press(page, 'menuDown');
  await press(page, 'interact');
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/?on=street,calendar,clock,figures,fullWorld,pubs');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 400_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.setDate('2006-05-24', 20);
  });
  await advance(page, 1);
});

test('one is brought, two are ignored, one is a mistake', async ({ page }) => {
  const id = 'brauerei-berger-strasse';
  await goTo(page, id);
  const before = await money(page);
  await order(page, 0);
  await advance(page, 18);
  expect((await pubs(page)).tally.marks[id]).toBe(1);
  expect(await money(page)).toBe(before - 160);
  await see(page, 'served');
  for (const row of [1, 2]) {
    await order(page, row);
    await advance(page, 6);
  }
  expect((await pubs(page)).tally.marks[id]).toBe(1);
  expect(await money(page)).toBe(before - 160);
  // stays: is pushed over, and can walk again
  await order(page, 3);
  await advance(page, 1);
  await see(page, 'angry');
  await advance(page, 3);
  await see(page, 'pushed');
  expect(await page.evaluate(() => (window as any).__game.pubs.debugState().dizzy)).toBeGreaterThan(0);
  await advance(page, 12);
  expect((await pubs(page)).houses.find((h) => h.id === id)?.doing).toBe('rounds');
  // runs: a small reward
  await order(page, 3);
  const doing = async (): Promise<string | undefined> => (await pubs(page)).houses.find((h) => h.id === id)?.doing;
  await runTo(page, -6455, -8428, 6, async () => (await doing()) === 'chases');
  expect(await doing()).toBe('chases');
  await see(page, 'chase');
  await runTo(page, -6455, -8428, 40, async () => (await pubs(page)).tally.paid.length > 0 || (await doing()) === 'grabs');
  await see(page, 'away');
  expect((await pubs(page)).tally.paid).toEqual([id]);
  expect(await money(page)).toBe(before - 160 + 200);
});

test('the round is won with one Altbier in each house', async ({ page }) => {
  await jump(page, -6388.6, -8339, 180);
  await expect.poll(async () => { await advance(page, 1); return (await pubs(page)).houses.length; }, { timeout: 120_000 }).toBeGreaterThan(0);
  await press(page, 'interact');
  expect((await pubs(page)).round.phase).toBe('runs');
  for (const id of ['brauerei-wielandstrasse', 'brauerei-bolkerstrasse', 'brauerei-ratinger-strasse', 'brauerei-berger-strasse']) {
    await goTo(page, id);
    await order(page, 0);
    await advance(page, 20);
    expect((await pubs(page)).round.been).toContain(id);
    await see(page, id);
  }
  expect((await pubs(page)).round.phase).toBe('won');
  await see(page, 'won');
});
