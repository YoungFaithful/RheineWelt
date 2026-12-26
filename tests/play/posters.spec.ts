// Posters in the streets: on pillars, shelters, lamp posts and walls. WORLD=full (with the whole town linked) looks in the city too.
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const full = process.env.WORLD === 'full';
const PLACES = full ? [[531, -560], [-1500, -8200], [-2750, -5250]] : [[531, -560]];

test('posters hang where they belong', async ({ page }, info) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`/?on=streetKit,posters,barriers${full ? ',fullWorld' : ''}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000, polling: 500 });
  await page.evaluate(() => (window as any).__game.start(true));
  const sheet = await page.evaluate(async () => {
    const load = (p: string): Promise<any> => import(/* @vite-ignore */ p);
    return (await load('/src/world/dressing/posters/look.ts')).posterSheet(1).image.toDataURL('image/png') as string;
  });
  writeFileSync(info.outputPath('sheet.png'), Buffer.from(sheet.split(',')[1]!, 'base64'));
  const kinds = new Map<string, number>();
  for (const [n, [x, z]] of PLACES.entries()) {
    expect(await page.evaluate(([x, z]) => (window as any).__game.world.groundAt(x, z) !== null, [x!, z!]), `${x}, ${z} is in the linked world`).toBe(true);
    await page.evaluate(([x, z]) => (window as any).__game.teleport(x, z, 0), [x!, z!]);
    await page.waitForFunction(([x, z]) => (window as any).__game.world.isLoaded(x, z), [x!, z!], { timeout: 120_000, polling: 500 });
    await page.waitForTimeout(full ? 12_000 : 6000);
    const found = await page.evaluate(() => {
      const g = (window as any).__game;
      const d = g.world.dressing;
      const parts = d.parts ? [...d.shown].map((id: string) => d.parts.get(id)) : [d.plan];
      const model = new Map<string, string>(parts.flatMap((p: any) => p.objects.map((o: any) => [o.id, o.model])));
      const me = g.player.getPosition();
      const all = parts.flatMap((p: any) => p.posters).map((o: any) => ({ ...o, on: o.id.startsWith('poster ') ? (o.w > 1 ? 'board' : 'wall') : model.get(o.id.split('#')[0])!.replace(/^lamp.*/, 'lamp') }));
      const near = (on: string) => all.filter((o: any) => o.on === on && (!o.round || o.id.endsWith('#poster6'))).sort((a: any, b: any) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z)).slice(0, 2);
      const count: Record<string, number> = {};
      for (const o of all) count[o.on] = (count[o.on] ?? 0) + 1;
      return { count, show: ['litfass', 'shelter', 'lamp', 'wall', 'board'].flatMap(near) };
    });
    console.log(x, z, JSON.stringify(found.count));
    for (const [k, v] of Object.entries(found.count)) kinds.set(k, (kinds.get(k) ?? 0) + v);
    for (const [i, s] of found.show.entries()) {
      await page.evaluate((s) => {
        const g = (window as any).__game;
        const far = s.round ? 4.5 : 2 + 2.2 * s.w;
        const [fx, fz] = [Math.sin(s.r), Math.cos(s.r)];
        const [x, z] = [s.x + fx * far + fz * 1.4, s.z + fz * far - fx * 1.4];
        g.teleport(x + fx * 3, z + fz * 3, 0);
        g.freeCamera([x, (s.round ? s.y + 0.6 : s.y) + 0.1, z], [s.x, s.round ? s.y + 0.5 : s.y, s.z]);
      }, s);
      await page.waitForTimeout(3000);
      await page.screenshot({ path: info.outputPath(`place${n}-${i}-${s.on}.png`) });
      await page.evaluate(() => (window as any).__game.freeCamera(null));
    }
  }
  console.log(JSON.stringify([...kinds]));
  expect([...kinds.keys()]).toContain('shelter');
  if (full) for (const k of ['litfass', 'lamp', 'wall']) expect([...kinds.keys()]).toContain(k);
  expect(errors).toEqual([]);
});
