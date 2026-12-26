// Paint on walls: the local club and slogans hang beside the invented tags, flat on their walls. WORLD=full (with the whole town linked) looks at the whole town.
import { expect, test } from '@playwright/test';

const full = process.env.WORLD === 'full';
/** Where the rows of paint are: round the start; in the whole town also where bridges and sheds are many. */
const PLACES = full ? [[531, -560], [-5750, -1250], [-750, -6750], [-2750, -5250]] : [[531, -560]];

test('the club and slogans are sprayed among the tags', async ({ page }, info) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`/?on=streetKit,graffiti,barriers${full ? ',fullWorld' : ''}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000, polling: 500 });
  await page.evaluate(() => (window as any).__game.start(true));

  // the picture itself, with invented and with real names
  for (const real of [false, true]) {
    const url = await page.evaluate(async (real) => {
      const load = (p: string): Promise<any> => import(/* @vite-ignore */ p);
      const names = await load('/src/core/names.ts');
      names.useRealNames(real);
      const { image } = (await load('/src/world/dressing/graffiti-look.ts')).graffitiSheet(1);
      names.useRealNames(false);
      const c = document.createElement('canvas');
      [c.width, c.height] = [image.width, image.height];
      const g = c.getContext('2d')!;
      const out = g.createImageData(c.width, c.height);
      for (let i = 0; i < c.width * c.height; i++) out.data.set([image.data[i * 2 + 1] / 1.4, 30, 40, image.data[i * 2]], i * 4);
      g.putImageData(out, 0, 0);
      g.globalCompositeOperation = 'destination-over';
      g.fillStyle = '#b9b7b0';
      g.fillRect(0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    }, real);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(info.outputPath(`sheet-${real ? 'real' : 'invented'}.png`), Buffer.from(url.split(',')[1]!, 'base64'));
  }

  const total = { all: 0, club: 0, slogans: 0 };
  for (const [n, [x, z]] of PLACES.entries()) {
    expect(await page.evaluate(([x, z]) => (window as any).__game.world.groundAt(x, z) !== null, [x!, z!]), `${x}, ${z} is in the linked world`).toBe(true);
    await page.evaluate(([x, z]) => (window as any).__game.teleport(x, z, 0), [x!, z!]);
    await page.waitForFunction(([x, z]) => (window as any).__game.world.isLoaded(x, z), [x!, z!], { timeout: 120_000, polling: 500 });
    await page.waitForTimeout(full ? 12_000 : 6000);
    const found = await page.evaluate(() => {
      const d = (window as any).__game.world.dressing;
      const all = (d.parts ? [...d.shown].flatMap((id: string) => d.parts.get(id).graffiti) : d.plan.graffiti) as { x: number; y: number; z: number; r: number; w: number; cell: number; id: string }[];
      const walls = all.filter((g) => !g.id.endsWith('grey'));
      const p = (window as any).__game.player.getPosition();
      const near = (from: number, to: number) => walls.filter((g) => g.cell >= from && g.cell < to).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      const [club, slogans] = [near(21, 27), near(27, 99)];
      return { all: walls.length, club: club.length, slogans: slogans.length, show: [...club.filter((g) => g.w > 1.8).slice(0, 2), ...club.filter((g) => g.w < 1.8).slice(0, 1), ...slogans.slice(0, 3)] };
    });
    console.log(x, z, JSON.stringify({ ...found, show: found.show.map((g) => [g.cell, Math.round(g.x), Math.round(g.z), +g.w.toFixed(1)]) }));
    total.all += found.all;
    total.club += found.club;
    total.slogans += found.slogans;
    for (const [i, s] of found.show.entries()) {
      await page.evaluate((s) => {
        const g = (window as any).__game;
        const [far, aside] = [2.5 + 1.6 * s.w, 1.5];
        const [fx, fz] = [Math.sin(s.r), Math.cos(s.r)];
        const [x, z] = [s.x + fx * far + fz * aside, s.z + fz * far - fx * aside];
        g.teleport(x, z, 0);
        g.freeCamera([x, s.y + 0.5, z], [s.x, s.y, s.z]);
      }, s);
      await page.waitForTimeout(3500);
      await page.screenshot({ path: info.outputPath(`place${n}-${i}-cell${s.cell}.png`) });
      await page.evaluate(() => (window as any).__game.freeCamera(null));
    }
  }
  console.log(JSON.stringify(total));
  expect(total.club).toBeGreaterThan(0);
  if (full) expect(total.slogans).toBeGreaterThan(0);
  expect(total.club / total.all).toBeLessThan(0.4);
  expect(errors).toEqual([]);
});

test('a stop without bare slabs, large letters under the bridge, slogans to be read', async ({ page }, info) => {
  test.skip(!full, 'needs the whole town');
  test.setTimeout(600_000);
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/?on=streetKit,graffiti,posters,barriers,fullWorld');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000, polling: 500 });
  await page.evaluate(() => (window as any).__game.start(true));
  const go = async (x: number, z: number): Promise<void> => {
    await page.evaluate(([x, z]) => (window as any).__game.teleport(x, z, 90), [x, z]);
    await page.waitForFunction(([x, z]) => (window as any).__game.world.isLoaded(x, z), [x, z], { timeout: 120_000, polling: 500 });
    await page.waitForTimeout(10_000);
  };
  const look = async (name: string, from: number[], to: number[]): Promise<void> => {
    // never below the ground, and he himself stands well behind the lens
    await page.evaluate(([from, to]) => {
      const g = (window as any).__game;
      const [x, y, z] = from as [number, number, number];
      const [dx, dz] = [x - to![0]!, z - to![2]!];
      const l = Math.hypot(dx, dz);
      g.teleport(x + (dx / l) * 4, z + (dz / l) * 4);
      g.freeCamera([x, Math.max(y, (g.world.standAt(x, z) ?? y) + 1.6), z], to);
    }, [from, to]);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    await page.evaluate(() => (window as any).__game.freeCamera(null));
  };
  await go(384, -991);
  const y = await page.evaluate(() => (window as any).__game.world.groundAt(386, -991) as number);
  await look('stop-end', [383, y + 2, -991], [398, y + 1.3, -991]);
  await look('stop-side', [391, y + 2.2, -980], [394, y + 1.2, -991]);
  const near = await page.evaluate(() => {
    const d = (window as any).__game.world.dressing;
    const all = d.parts ? [...d.shown].flatMap((id: string) => d.parts.get(id).objects) : d.plan.objects;
    return all.filter((o: any) => o.model === 'shelter' && Math.hypot(o.x - 395, o.z + 996) < 30).map((o: any) => [Math.round(o.x), Math.round(o.z)]);
  });
  console.log('shelters', JSON.stringify(near));
  expect(near.some(([x, z]: number[]) => Math.abs(x! - 390) < 3 && Math.abs(z! + 991) < 3)).toBe(true);

  await go(712, -846);
  const paint = await page.evaluate(() => {
    const d = (window as any).__game.world.dressing;
    const all = (d.parts ? [...d.shown].flatMap((id: string) => d.parts.get(id).graffiti) : d.plan.graffiti).filter((g: any) => !g.id.endsWith('grey'));
    const by = (f: (g: any) => boolean, x: number, z: number) => all.filter(f).sort((a: any, b: any) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return { bridge: by(() => true, 712, -846).slice(0, 3), right: by((g) => g.cell === 31, 712, -846).slice(0, 4) };
  });
  console.log('paint', JSON.stringify(paint, (_, v) => (typeof v === 'number' ? +v.toFixed(1) : v)));
  for (const [k, list] of Object.entries(paint)) {
    for (const [i, s] of (list as any[]).entries()) {
      const far = k === 'bridge' ? 11 : 7;
      await go(s.x + Math.sin(s.r) * far, s.z + Math.cos(s.r) * far);
      await look(`${k}-${i}`, [s.x + Math.sin(s.r) * far, s.y + 0.8, s.z + Math.cos(s.r) * far], [s.x, s.y, s.z]);
    }
  }
  expect(paint.right.length).toBeGreaterThan(0);
});
