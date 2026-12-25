// Money, bottles and the two shops, with reloads in between. It continues a real save of the version before
// money existed. Ways are teleported here.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface Row {
  id: string;
  enabled: boolean;
  reason?: string;
  price?: number;
}
interface GameState {
  dialogueOpen: boolean;
  hint: string | null;
  money: number;
  items: Record<string, number>;
  effect: { item: string; until: number } | null;
  menu: { id: string; selected: string; rows: Row[] } | null;
  pickups: { active: { i: number; x: number; z: number }[] }[];
  people: { id: string; x: number; z: number }[];
}

const V1 = JSON.parse(readFileSync(new URL('../fixtures/save-v1.json', import.meta.url), 'utf8')) as { done: unknown };

const game = (page: Page) => page.evaluate(() => (window as any).__game.state().game as GameState);
const advance = (page: Page, seconds: number) => page.evaluate((s) => (window as any).__game.advance(s), seconds);
const press = (page: Page, ...names: string[]) =>
  page.evaluate((names) => {
    for (const n of names) {
      (window as any).__game.press(n);
      (window as any).__game.advance(0.1);
    }
  }, names);
const goTo = (page: Page, x: number, z: number) =>
  page.evaluate(([x, z]) => {
    (window as any).__game.teleport(x, z);
    (window as any).__game.advance(0.3);
  }, [x, z]);

/** Stands 1.6 m from the person and presses E. */
async function talkTo(page: Page, id: string): Promise<void> {
  const p = (await game(page)).people.find((x) => x.id === id)!;
  for (const [dx, dz] of [[0, 1.6], [-1.6, 0], [1.6, 0], [0, -1.6]] as const) {
    await goTo(page, p.x + dx, p.z + dz);
    if ((await game(page)).hint?.includes('sprechen')) break;
  }
  expect((await game(page)).hint, id).toContain('sprechen');
  await press(page, 'interact');
}
async function select(page: Page, id: string): Promise<Row> {
  for (let i = 0; i < 20; i++) {
    const m = (await game(page)).menu;
    if (m?.selected === id) return m.rows.find((r) => r.id === id)!;
    await press(page, 'menuDown');
  }
  throw new Error(`no row ${id} in ${JSON.stringify((await game(page)).menu)}`);
}
async function choose(page: Page, id: string): Promise<void> {
  await select(page, id);
  await press(page, 'menuConfirm');
}
async function reload(page: Page): Promise<void> {
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.locator('#continue').click();
  await page.waitForFunction(() => (window as any).__game.isStarted());
  await advance(page, 0.3);
}
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()} (${m.location().url})`);
  });
  return problems;
}
async function open(page: Page): Promise<void> {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.evaluate((s) => localStorage.setItem('suedwaerts.save.v1', JSON.stringify(s)), V1.done);
  await reload(page);
}
test('bottles, kiosk, bakery, bag', async ({ page }) => {
  const problems = watch(page);
  await open(page);
  expect((await game(page)).money, 'a save from before money: 20.00').toBe(2000);

  // ---- bottles: ten fit without the bag, the eleventh is refused
  for (let n = 1; n <= 11; n++) {
    const b = (await game(page)).pickups[0]!.active[0]!;
    await goTo(page, b.x, b.z);
    expect((await game(page)).hint).toContain('aufheben');
    await press(page, 'interact');
    expect((await game(page)).items['pfandflasche']).toBe(Math.min(n, 10));
  }
  await expect(page.locator('#toasts')).toContainText('Mehr als 10');

  // ---- kiosk: empties, lemonade, too expensive
  await talkTo(page, 'herr-kappes');
  expect((await game(page)).menu?.id).toBe('shop:buedchen-am-park');
  await choose(page, 'empties');
  let s = await game(page);
  expect(s.money, 'ten bottles at 0.25').toBe(2250);
  expect(s.items['pfandflasche'] ?? 0).toBe(0);
  await choose(page, 'buy:limo');
  const shoes = await select(page, 'buy:turnschuhe');
  expect(shoes.enabled).toBe(false);
  expect(shoes.reason).toBe('Dir fehlen 28,45 €');
  await press(page, 'menuConfirm');
  expect((await game(page)).money, 'nothing bought, nothing paid').toBe(2055);
  await press(page, 'menuBack');
  await press(page, 'bag');
  await choose(page, 'item:limo');
  await press(page, 'menuBack');
  s = await game(page);
  expect(s.effect?.item).toBe('limo');
  expect(s.items).toEqual({ pfandflasche: 1 });
  await talkTo(page, 'herr-kappes');
  await choose(page, 'empties');
  await press(page, 'menuBack');
  expect((await game(page)).money, 'the bottle of the lemonade gives 0.25').toBe(2080);

  // ---- bakery
  await talkTo(page, 'frau-aydin');
  await choose(page, 'buy:streuselkuchen');
  await choose(page, 'buy:streuselkuchen');
  await press(page, 'menuBack');
  s = await game(page);
  expect(s.money, 'two pieces cost 5.60').toBe(1520);
  expect(s.items).toEqual({ streuselkuchen: 2 });

  // ---- everything survives a reload
  await reload(page);
  const end = await game(page);
  expect(end.money).toBe(s.money);
  expect(end.items).toEqual(s.items);
  expect(problems, problems.join('\n')).toEqual([]);
});
