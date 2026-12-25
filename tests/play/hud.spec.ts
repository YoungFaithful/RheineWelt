// What is always on screen: the radar at the bottom left, the money at the top right and below it
// the five lamps of the chase. Nothing may lie on top of anything else, at the small size
// (1280 × 720) and at the Retina size, also while somebody talks or a list is open.
import { expect, test, type Page } from '@playwright/test';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const apart = (a: Box, b: Box): boolean => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const emit = (page: Page, name: string, data: unknown) => page.evaluate(([name, data]) => (window as any).__game.events.emit(name, data), [name, data] as const);

/** The boxes of everything visible among the given parts. */
async function boxes(page: Page, ids: string[]): Promise<Record<string, Box>> {
  const out: Record<string, Box> = {};
  for (const id of ids) {
    const part = page.locator(`#${id}`);
    if ((await part.count()) && (await part.isVisible())) out[id] = (await part.boundingBox())!;
  }
  return out;
}
function expectApart(found: Record<string, Box>, what: string): void {
  const ids = Object.keys(found);
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) expect(apart(found[ids[i]!]!, found[ids[j]!]!), `${what}: ${ids[i]} and ${ids[j]} overlap ${JSON.stringify([found[ids[i]!], found[ids[j]!]])}`).toBe(true);
}

for (const screen of [
  { name: '1280 × 720', width: 1280, height: 720, ratio: 1 },
  { name: 'Retina 1512 × 895', width: 1512, height: 895, ratio: 2 },
]) {
  test(`always on screen: radar, money and the lamps of the chase, ${screen.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: screen.ratio });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
    await page.evaluate(() => (window as any).__game.start(true));
    // long after the start: the money stays, it is not a note that goes away
    await page.waitForTimeout(6500);
    await expect(page.locator('#radar')).toBeVisible();
    await expect(page.locator('#wallet')).toBeVisible();
    await expect(page.locator('#wallet')).toHaveText(/^\d[\d.]*,\d\d €$/);
    await expect(page.locator('#pursuit .lamp')).toHaveCount(5);
    await expect(page.locator('#pursuit .lamp.on')).toHaveCount(0);

    // ---- in the car: nothing overlaps
    await emit(page, 'toast', { text: 'Wegpunkt erreicht' });
    await page.evaluate(() => {
      const g = (window as any).__game;
      g.player.enterVehicle(true);
      g.setInput({ forward: 1, right: 0 });
    });
    await page.waitForTimeout(1500);
    const PARTS = ['radar', 'purse', 'toasts', 'hint', 'dial', 'radio'];
    let found = await boxes(page, PARTS);
    console.log(`${screen.name}, in the car: ${Object.keys(found).join(', ')}`);
    expect(Object.keys(found)).toEqual(expect.arrayContaining(['radar', 'purse', 'dial', 'radio']));
    expectApart(found, 'in the car');
    for (const [id, b] of Object.entries(found)) expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= screen.width && b.y + b.height <= screen.height, `${id} lies inside the screen`).toBe(true);
    await page.evaluate(() => (window as any).__game.setInput(null));

    // ---- the money counts to its new value
    const before = await page.evaluate(() => Number((document.querySelector('#wallet') as HTMLElement).dataset.balance));
    const cents = (text: string): number => Number(text.replace(/[^\d]/g, ''));
    await page.evaluate(() => {
      const el = document.querySelector('#wallet')!;
      const seen: string[] = ((window as any).__walletSeen = []);
      new MutationObserver(() => seen.push(el.textContent ?? '')).observe(el, { childList: true, characterData: true, subtree: true });
    });
    await emit(page, 'money.changed', { balance: before + 12_345, delta: 12_345, label: 'Probe' });
    await expect.poll(async () => cents(await page.locator('#wallet').innerText()), { timeout: 5000 }).toBe(before + 12_345);
    const seen = ((await page.evaluate(() => (window as any).__walletSeen)) as string[]).map(cents);
    expect(seen.some((v) => v > before && v < before + 12_345), `the money counts up through values in between: ${seen.slice(0, 8).join(' ')}`).toBe(true);
    expect(seen.every((v, k) => k === 0 || v >= seen[k - 1]!), 'and never back').toBe(true);
    await emit(page, 'money.changed', { balance: before, delta: -12_345, label: 'Probe zurück' });
    await expect.poll(async () => cents(await page.locator('#wallet').innerText()), { timeout: 5000 }).toBe(before);
    found = await boxes(page, PARTS);
    expectApart(found, 'with two notes below the money');

    // ---- the lamps fill with the stage and blink while the police search
    await emit(page, 'pursuit.changed', { stage: 3, searching: false });
    await expect(page.locator('#pursuit .lamp.on')).toHaveCount(3);
    await expect(page.locator('#pursuit')).not.toHaveClass(/searching/);
    await emit(page, 'pursuit.changed', { stage: 5, searching: true });
    await expect(page.locator('#pursuit .lamp.on')).toHaveCount(5);
    await expect(page.locator('#pursuit')).toHaveClass(/searching/);
    await emit(page, 'pursuit.changed', { stage: 0, searching: false });
    await expect(page.locator('#pursuit .lamp.on')).toHaveCount(0);

    // ---- a talk and a list: the radar stays, nothing lies on it
    await emit(page, 'dialogue.show', { speaker: 'Probe', text: 'Ein langer Satz, der über zwei Zeilen geht, damit der Kasten seine volle Größe hat und nichts verdeckt.', index: 0, count: 1, options: [] });
    await expect(page.locator('#dialogue')).toBeVisible();
    await expect(page.locator('#radar'), 'the radar stays during a talk').toBeVisible();
    expectApart(await boxes(page, ['radar', 'purse', 'dialogue']), 'during a talk');
    await emit(page, 'dialogue.hide', {});
    await emit(page, 'menu.show', { id: 'probe', title: 'Probe', note: null, balance: before, rows: [], selected: 0, keys: [] });
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#radar'), 'the radar stays beside a list').toBeVisible();
    expectApart(await boxes(page, ['radar', 'purse', 'menu']), 'beside a list');
    await emit(page, 'menu.hide', {});

    // ---- the pause has the whole screen
    await emit(page, 'game.paused', { paused: true });
    await expect(page.locator('#radar')).toBeHidden();
    await emit(page, 'game.paused', { paused: false });
    await expect(page.locator('#radar')).toBeVisible();

    expect(errors).toEqual([]);
    await context.close();
  });
}
