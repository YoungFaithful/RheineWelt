// Klingelstreich in two streets: ring, somebody comes, seen or got away, the streak; and every bell of a block at night.
import { expect, test, type Page } from '@playwright/test';
import { loaded, open } from './_driver';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUT = process.env.PICTURES || 'test-results/streich';
test.use({ viewport: { width: 1920, height: 1080 } });

interface Home { id: string; x: number; y: number; z: number; yaw: number; w: number; kind: string }
const DEG = 180 / Math.PI;
const state = (page: Page): Promise<any> => page.evaluate(() => (window as any).__game.state().game.street.streich);
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const picture = async (page: Page, name: string) => (await page.waitForTimeout(700), page.screenshot({ path: `${OUT}/${name}.png` }));
const homes = (page: Page, x: number, z: number, r: number): Promise<Home[]> => page.evaluate(([x, z, r]) => (window as any).__game.game.street.test.homes(x, z, r), [x, z, r] as const);
/** So many metres before the door, looking at it. */
const stand = (page: Page, h: Home, out: number, side = 0) =>
  page.evaluate(([x, y, z, deg]) => { const g = (window as any).__game; g.teleport(x, z, deg, y); g.setCamera({ compassDeg: deg, pitch: 0.08 }); g.advance(0.4); },
    [h.x + Math.sin(h.yaw) * out + Math.cos(h.yaw) * side, h.y, h.z + Math.cos(h.yaw) * out - Math.sin(h.yaw) * side, -h.yaw * DEG] as const);
/** Until the visit of a home is at a phase, or gone. */
async function until(page: Page, id: string, phase: string[], most = 9): Promise<any> {
  for (let t = 0; t < most; t += 0.1) {
    const v = (await state(page)).visits.find((v: any) => v.id === id);
    if (!v || phase.includes(v.phase)) return v ?? null;
    await advance(page, 0.1);
  }
  return null;
}

test('ring, run, do not be seen', async ({ page }) => {
  test.setTimeout(1_500_000);
  const problems = await open(page, 'clock,traffic,weather,career');
  const go = async (x: number, z: number) => {
    await page.evaluate(([x, z]) => (window as any).__game.teleport(x, z, 0), [x, z] as const);
    await loaded(page);
    await advance(page, 1);
    const all = await homes(page, x, z, 70);
    console.log(`homes about ${x}/${z}: ${all.length}, flats ${all.filter((h) => h.kind === 'flats').length}`);
    return all;
  };
  /** Rings and sprints to the nearest place that cannot be seen from the door, straight, as a player does. */
  const flee = async (h: Home, shoot = ''): Promise<string> => {
    await stand(page, h, 1.1, h.w / 2);
    if ((await state(page)).at?.id !== h.id) return 'not in reach';
    const cover = await page.evaluate((h) => {
      const g = (window as any).__game;
      const { body } = g.player;
      const p = g.player.getPosition();
      const eye = { x: h.x + Math.sin(h.yaw) * 0.6, y: h.y + 1.6, z: h.z + Math.cos(h.yaw) * 0.6 };
      for (let r = 5; r < 26; r += 1.5)
        for (let a = 0; a < Math.PI * 2; a += 0.13) {
          const [x, z] = [p.x + Math.sin(a) * r, p.z + Math.cos(a) * r];
          const y = g.world.standAt(x, z);
          if (y === null || Math.abs(y - p.y) > 1.5 || body.sees(eye, { x, y: y + 1.2, z }) || !body.walks({ x: p.x, y: p.y + 0.8, z: p.z }, { x, y: y + 0.8, z })) continue;
          return { x, z, r };
        }
      return null;
    }, h);
    if (!cover) return 'no straight way to cover';
    const before = (await state(page)).streak;
    await page.evaluate(([x, z]) => { const g = (window as any).__game; const p = g.player.getPosition(); g.press('interact'); g.advance(0.05); g.setCamera({ compassDeg: (Math.atan2(x - p.x, -(z - p.z)) * 180) / Math.PI }); g.setInput({ forward: 1, right: 0, run: true }); }, [cover.x, cover.z] as const);
    for (let t = 0; t < 6; t += 0.05) {
      const p = await page.evaluate(() => (window as any).__game.player.getPosition());
      if (Math.hypot(p.x - cover.x, p.z - cover.z) < 0.7) break;
      await advance(page, 0.05);
    }
    await page.evaluate(() => (window as any).__game.setInput(null));
    const v = await until(page, h.id, ['seen', 'unseen'], 12);
    if (shoot && v?.then === 'chase') {
      await advance(page, 1.9);
      const r = (await state(page)).visits.find((o: any) => o.id === h.id)?.resident;
      if (r) await page.evaluate((r) => { const g = (window as any).__game; const p = g.player.getPosition(); g.setCamera({ compassDeg: (Math.atan2(r.x - p.x, -(r.z - p.z)) * 180) / Math.PI }); g.advance(0.1); }, r);
      await picture(page, shoot);
      for (let t = 0; t < 9 && (await state(page)).visits.find((o: any) => o.id === h.id)?.then === 'chase'; t += 0.2) await advance(page, 0.2);
      console.log('  end of the chase:', (await state(page)).note);
    }
    return v ? `${v.who}: ${v.phase}${v.then ? `, ${v.then}` : ''}, nearest ${v.near.toFixed(1)} m, cover ${cover.r.toFixed(1)} m` : (await state(page)).streak > before ? 'window: unseen' : 'nobody';
  };

  // the first street, by day
  let all = await go(215, -2598);
  expect(all.length).toBeGreaterThan(3);
  let shown = false;
  let angryAt = '';
  for (const h of all) {
    await stand(page, h, 1.1, h.w / 2);
    if ((await state(page)).at?.id !== h.id) continue;
    const hint = await page.locator('#hint').innerText();
    expect(hint).toContain('klingeln');
    if (!shown) (await picture(page, '1-prompt'), (shown = true));
    await page.evaluate(() => (window as any).__game.press('interact'));
    await advance(page, 0.1);
    await stand(page, h, 5.5, 1);
    const v = await until(page, h.id, ['looking']);
    if (v?.who !== 'door') continue;
    await advance(page, 0.25);
    await picture(page, '2-resident');
    const s = await until(page, h.id, ['seen', 'unseen']);
    console.log('stayed in view:', JSON.stringify(s));
    expect(s.phase).toBe('seen');
    await advance(page, 0.7);
    await picture(page, '3-seen');
    angryAt = h.id;
    break;
  }
  await advance(page, 12);
  for (const h of all.slice(0, 16)) console.log(`Hassels ${h.id} ${h.kind}:`, await flee(h, '7-chase'), '| streak', (await state(page)).streak);

  // the same door again and again: from the second answer on they wait behind it, after the fourth the bell is dead
  const angry: string[] = [];
  let chased = '';
  for (let i = 0; i < 14 && !angry.includes('off'); i++) {
    const h = all.find((o) => o.id === angryAt)!;
    await stand(page, h, 1.1, h.w / 2);
    await page.evaluate(() => (window as any).__game.press('interact'));
    await advance(page, 0.1);
    const s = await state(page);
    const v = s.visits.find((o: any) => o.id === h.id);
    if (!v) angry.push(/abgestellt/.test(s.note ?? '') ? 'off' : '?');
    else if (v.who !== 'nobody') {
      angry.push(v.waiting ? 'waiting' : 'comes');
      await stand(page, h, 7, 1);
      if ((await until(page, h.id, ['seen', 'unseen']))?.then === 'chase') {
        await advance(page, 6);
        chased = `${(await state(page)).note ?? ''} / resident ${JSON.stringify((await state(page)).visits[0]?.resident)}`;
      }
    }
    await advance(page, 14);
  }
  console.log('the same door:', angry.join(', '), '| chase, he stands still:', chased || 'none came');
  expect(angry.at(-1)).toBe('off');
  expect(angry.filter((a) => a === 'waiting').length).toBeGreaterThan(1);

  // the second street: Tönisstraße; whoever is out of sight in time gets the streak
  all = await go(33, -3041);
  expect(all.length).toBeGreaterThan(3);
  for (const h of all.slice(0, 14)) console.log(`Tönis ${h.id} ${h.kind}:`, await flee(h), '| streak', (await state(page)).streak);
  for (const h of all.slice(14)) {
    if ((await state(page)).streak >= 3) break;
    await stand(page, h, 1.1, h.w / 2);
    if ((await state(page)).at?.id !== h.id) continue;
    await page.evaluate(() => (window as any).__game.press('interact'));
    await advance(page, 0.1);
    await stand(page, h, 38, 30); // put away by the test, not run
    const v = await until(page, h.id, ['seen', 'unseen'], 12);
    console.log(`put away ${h.id}:`, v?.phase ?? 'nobody', '| streak', (await state(page)).streak);
  }
  expect((await state(page)).streak).toBeGreaterThan(1);
  await picture(page, '4-streak');

  // every bell of a block, at night
  await page.evaluate(() => (window as any).__game.setPreset('night'));
  await advance(page, 6);
  for (const h of all.filter((h) => h.kind === 'flats')) {
    await stand(page, h, 1.1, h.w / 2);
    if ((await state(page)).at?.id !== h.id) continue;
    await page.evaluate(() => (window as any).__game.press('decline'));
    await advance(page, 0.1);
    await stand(page, h, 9, 2);
    if (!(await until(page, h.id, ['looking']))) continue;
    await advance(page, 0.3);
    await picture(page, '5-all-bells-night');
    const v = await until(page, h.id, ['seen', 'unseen']);
    await advance(page, 1.2);
    await picture(page, '6-night-after');
    console.log('all bells:', JSON.stringify(v), 'windows of the street', (await state(page)).wakes);
    break;
  }
  await advance(page, 25);
  const end = await state(page);
  console.log('at the end:', JSON.stringify({ visits: end.visits.length, wakes: end.wakes, best: end.best }));
  expect(end.visits.length + end.wakes).toBe(0);
  expect(problems).toEqual([]);
});
