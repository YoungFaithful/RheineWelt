// Street kit and parked cars with loading by distance: they come and go with their tile, give their
// memory back, are solid, fall over, and cost no long picture on a drive through the larger world.
import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const OUT = process.env.SHOTS ?? 'test-results';

async function open(page: Page, query: string): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || /not loaded|shader|WebGL/i.test(m.text())) problems.push(m.text());
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(() => localStorage.clear()); // always from the start place
  await page.goto(`/${query}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000 });
  const start = await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.setQuality('medium');
    const gl = document.createElement('canvas').getContext('webgl2')!;
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER), loadMs: Math.round(g.world.stats.loadMs), stats: g.world.stream.stats(), dressed: g.world.dressing?.inPicture() ?? null };
  });
  console.log(`${query}: ${JSON.stringify(start)}`);
  return problems;
}

const settle = async (page: Page) => {
  await page.waitForTimeout(900);
  await page.waitForFunction(() => {
    const w = (window as any).__game.world;
    const s = w.stream.stats();
    const far = w.overview.stats();
    return !s.coming && !s.going && s.missing === 0 && far.missing === 0 && far.pending === 0;
  }, null, { timeout: 120_000, polling: 300 });
};
const both = (page: Page, x: number, z: number) =>
  page.evaluate(([x, z]) => {
    const g = (window as any).__game;
    if (g.player.mode === 'car') g.player.exitVehicle();
    g.placeCar(x + 6, z, 0);
    g.teleport(x, z, 0);
  }, [x, z] as const);
const look = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    const d = g.world.dressing;
    return { loaded: g.world.stream.stats().loaded as string[], dressed: d.inPicture() as Record<string, { objects: number; cars: number }>, copies: d.layers.map((l: any) => l.stats.copies) as number[], meshes: d.layers.reduce((n: number, l: any) => n + l.stats.meshes, 0) as number, solid: g.player.physics.objects.size as number, geometries: g.state().renderer.geometries as number, textures: g.state().renderer.textures as number, errors: g.world.stream.stats().errors as number };
  });

test('four tiles: the kit comes and goes with its tile, is solid and falls over', async ({ page }) => {
  test.setTimeout(900_000);
  const problems = await open(page, '?on=tileLoading,streetKit,parkedCars');
  const start = await look(page);
  console.log(`start ${JSON.stringify(start)}`);
  expect(Object.keys(start.dressed).sort()).toEqual(['0_-1', '0_-2', '1_-1', '1_-2']);
  expect(Object.values(start.dressed).reduce((n, t) => n + t.cars, 0)).toBeGreaterThan(780);
  await page.evaluate(() => void ((window as any).__game.world.stream.reach = { load: 60, drop: 130 }));
  // there and back once first: the car is still at the start, and shared things are loaded on the way
  for (const [x, z] of [[860, -130], [130, -870]] as const) {
    await both(page, x, z);
    await settle(page);
  }
  const at: Awaited<ReturnType<typeof look>>[] = [];
  for (let k = 0; k < 2; k++) {
    for (const [x, z] of [[860, -130], [130, -870]] as const) {
      await both(page, x, z);
      await settle(page);
      for (const deg of [0, 90, 180, 270]) {
        await page.evaluate((d) => (window as any).__game.setCamera({ compassDeg: d }), deg);
        await page.waitForTimeout(300);
      }
      at.push(await look(page));
      console.log(`at ${x},${z} ${JSON.stringify(at.at(-1))}`);
    }
  }
  expect(Object.keys(at[0]!.dressed)).toEqual(['1_-1']);
  expect(Object.keys(at[1]!.dressed)).toEqual(['0_-2']);
  expect(at[3]!.copies).toEqual(at[1]!.copies);
  expect(at[3]!.solid).toBe(at[1]!.solid);
  expect(at[3]!.meshes).toBe(at[1]!.meshes);
  expect(Math.abs(at[3]!.geometries - at[1]!.geometries)).toBeLessThanOrEqual(12);
  expect(Math.abs(at[3]!.textures - at[1]!.textures)).toBeLessThanOrEqual(4);

  // a light thing falls, goes with its tile, and stands again when the tile is back
  const fallen = await page.evaluate(() => {
    const g = (window as any).__game;
    const w = g.world;
    g.holdTime(true);
    const [x0, z0] = [0, -1000];
    const light = [...g.player.physics.objects.values()].map((o: any) => o.object).filter((o: any) => o.light && o.x < x0 + 500 && o.z < z0 + 500);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    for (const o of light) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const way = Array.from({ length: 12 }, (_, i) => w.standAt(o.x + Math.sin(a) * i, o.z + Math.cos(a) * i));
        if (way.some((y: number | null) => y === null || Math.abs(y - o.y) > 0.12)) continue;
        g.placeCar(o.x + Math.sin(a) * 6, o.z + Math.cos(a) * 6, (-a * 180) / Math.PI);
        g.advance(0.3);
        g.player.car.body.setLinvel({ x: -Math.sin(a) * 9, y: 0, z: -Math.cos(a) * 9 }, true);
        g.advance(1);
        if (g.knocks().fallen.includes(o.id)) return o.id as string;
      }
    }
    return null;
  });
  console.log(`fell: ${fallen}`);
  expect(fallen).not.toBeNull();
  await page.evaluate(() => (window as any).__game.holdTime(false));
  await both(page, 860, -130);
  await settle(page);
  expect(await page.evaluate(() => (window as any).__game.knocks().fallen)).toEqual([]);
  await both(page, 130, -870);
  await settle(page);
  expect(await page.evaluate((id) => !!(window as any).__game.player.physics.object(id), fallen)).toBe(true);
  expect((await look(page)).errors).toBe(0);
  expect(problems).toEqual([]);
});

/** Along the streets at 50 km/h from an outer tile through the centre into another outer tile, in real time. */
const ride = (page: Page) =>
  page.evaluate(async () => {
    const g = (window as any).__game;
    const w = g.world;
    const p = g.player;
    const stops = [{ x: 936, z: -1315 }, { x: 603, z: -345 }, { x: 672, z: 255 }];
    const path: [number, number][] = [];
    for (let k = 0; k + 1 < stops.length; k++) for (const q of g.route(stops[k], stops[k + 1], { for: 'car' }).points) path.push([q.x, q.z]);
    if (p.mode === 'foot') p.enterVehicle(true);
    g.placeCar(...path[0]!, 0);
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 300));
      const s = w.stream.stats();
      if (!s.coming && !s.going && !s.missing) break;
    }
    const v = 50 / 3.6;
    const times: number[] = [];
    const marks: { ms: number; coming: string | null; going: string | null }[] = [];
    const tiles: string[] = [];
    let before = new Set<string>(w.stream.stats().loaded);
    let [metres, prev] = [0, await new Promise<number>((r) => requestAnimationFrame(r))];
    for (let k = 0; k + 1 < path.length; k++) {
      const [ax, az] = path[k]!;
      const [bx, bz] = path[k + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      for (let s = 0; s < len; ) {
        const now = await new Promise<number>((r) => requestAnimationFrame(r));
        const dt = now - prev;
        prev = now;
        times.push(dt);
        const st = w.stream.stats();
        if (dt > 33) marks.push({ ms: Math.round(dt), coming: st.coming, going: st.going });
        const loaded = new Set<string>(st.loaded);
        const book = w.dressing?.inPicture() ?? {};
        for (const id of loaded) if (!before.has(id)) tiles.push(`+${id} ${book[id] ? `${book[id].objects} objects ${book[id].cars} cars` : ''} at ${Math.round(metres)} m`);
        for (const id of before) if (!loaded.has(id)) tiles.push(`-${id} at ${Math.round(metres)} m, copies left ${w.dressing?.layers[0].stats.copies ?? 0}`);
        before = loaded;
        const step = Math.min((Math.min(dt, 100) / 1000) * v, len - s + 1e-6);
        s += step;
        metres += step;
        const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
        const yaw = Math.atan2(-(bx - ax), -(bz - az));
        p.car.body.setTranslation({ x, y: (w.standAt(x, z) ?? 40) + 0.6, z }, true);
        p.car.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
        p.car.body.setLinvel({ x: ((bx - ax) / len) * v, y: 0, z: ((bz - az) / len) * v }, true);
      }
    }
    const sorted = [...times].sort((a, b) => a - b);
    const st = w.stream.stats();
    return { metres: Math.round(metres), pictures: times.length, mean: sorted.reduce((a, b) => a + b, 0) / times.length, p95: sorted[Math.floor(times.length * 0.95)], p99: sorted[Math.floor(times.length * 0.99)], max: sorted.at(-1), over33: marks.length, by: { coming: marks.filter((m) => m.coming).length, going: marks.filter((m) => !m.coming && m.going).length, still: marks.filter((m) => !m.coming && !m.going).length }, marks: marks.sort((a, b) => b.ms - a.ms).slice(0, 12), tiles, forced: st.forced, errors: st.errors, slowestTileMs: Math.round(st.slowestMs) };
  });

test('larger world: a drive with and without the kit, and two streets for the eye', async ({ page }) => {
  test.skip(!existsSync('public/world-full/manifest.json'), 'public/world-full is not linked in');
  test.setTimeout(1_800_000);
  const problems = await open(page, '?start=schloss&on=fullWorld');
  const off = await ride(page);
  console.log(`drive, kit off: ${JSON.stringify(off)}`);
  problems.push(...(await open(page, `?start=schloss&on=fullWorld,streetKit,parkedCars${process.env.WITH ? `,${process.env.WITH}` : ''}`)));
  const on = await ride(page);
  console.log(`drive, kit on: ${JSON.stringify(on)}`);
  console.log(`after the drive ${JSON.stringify(await look(page))}`);
  for (const [name, eye, at] of [['outer', [658, 0, 261], [692, 0, 247]], ['centre', [603, 0, -343], [604.5, 0, -385]]] as const) {
    await both(page, eye[0] + 30, eye[2] + 30);
    await settle(page);
    await page.evaluate(([e, a]) => {
      const g = (window as any).__game;
      g.freeCamera([e[0], g.world.standAt(e[0], e[2]) + 1.9, e[2]], [a[0], g.world.standAt(a[0], a[2]) + 1.2, a[2]]);
    }, [eye, at] as const);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${OUT}/street-${name}.jpg`, type: 'jpeg', quality: 85 });
    await page.evaluate(() => (window as any).__game.freeCamera(null));
  }
  expect(on.errors).toBe(0);
  expect(on.metres).toBeGreaterThan(1000);
  expect(on.tiles.some((t) => t.startsWith('+') && t.includes('objects'))).toBe(true);
  expect(problems).toEqual([]);
});
