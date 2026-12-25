// Loading by distance (switch `tileLoading`). The world here has four tiles only, so these tests
// shorten the reach: tiles then come and go within it.
import { expect, test, type Page } from '@playwright/test';

const SHORT = { load: 60, drop: 130 };

async function open(page: Page, query: string): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || /not loaded|shader|WebGL/i.test(m.text())) problems.push(m.text());
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`/${query}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.setQuality('medium');
  });
  return problems;
}

const reach = (page: Page, r: { load: number; drop: number }) => page.evaluate((r) => void ((window as any).__game.world.stream.reach = r), r);

/** Until nothing comes or goes any more. */
const settle = async (page: Page) => {
  await page.waitForTimeout(700);
  await page.waitForFunction(
    () => {
      const w = (window as any).__game.world;
      const s = w.stream.stats();
      const far = w.overview.stats();
      return !s.coming && !s.going && s.missing === 0 && s.leaving === 0 && far.missing === 0 && far.pending === 0;
    },
    null,
    { timeout: 120_000, polling: 300 },
  );
};

/** Player and car to a place, so that both keep the same tiles. */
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
    const far = g.world.overview.stats();
    const s = g.world.stream.stats();
    return { ...s, twice: far.shown.filter((id: string) => s.loaded.includes(id)), farShown: far.shown.length, geometries: g.state().renderer.geometries as number, textures: g.state().renderer.textures as number };
  });

test('all four tiles at the start, then tiles come and go and give their memory back', async ({ page }) => {
  test.setTimeout(900_000);
  const problems = await open(page, '?on=tileLoading');
  const start = await look(page);
  console.log(`start: ${JSON.stringify(start)}`);
  expect(start.loaded.sort()).toEqual(['0_-1', '0_-2', '1_-1', '1_-2']);
  expect(start.twice).toEqual([]);

  await reach(page, SHORT);
  const A = [130, -870] as const;
  const B = [860, -130] as const;
  await both(page, ...A);
  await settle(page);
  // look round once, so that everything near has been drawn
  const round = async (): Promise<void> => {
    for (const deg of [0, 90, 180, 270]) {
      await page.evaluate((d) => (window as any).__game.setCamera({ compassDeg: d }), deg);
      await page.waitForTimeout(400);
    }
  };
  await round();
  await settle(page);
  const levels: { geometries: number; textures: number }[] = [];
  for (let k = 0; k < 2; k++) {
    await both(page, ...B);
    await settle(page);
    const there = await look(page);
    expect(there.loaded).toEqual(['1_-1']);
    expect(there.twice).toEqual([]);
    await round();
    await both(page, ...A);
    await settle(page);
    await round();
    await settle(page);
    const back = await look(page);
    console.log(`round ${k + 1}: at B ${JSON.stringify(there)}\n         at A ${JSON.stringify(back)}`);
    expect(back.loaded).toEqual(['0_-2']);
    levels.push(back);
  }
  // the first round may still bring things that every later one shares
  expect(Math.abs(levels[1]!.geometries - levels[0]!.geometries), 'geometries').toBeLessThanOrEqual(12);
  expect(Math.abs(levels[1]!.textures - levels[0]!.textures), 'textures').toBeLessThanOrEqual(4);
  expect((await look(page)).errors).toBe(0);
  expect(problems).toEqual([]);
});

test('nobody falls through: teleport, placed car, 250 km/h across unloaded tiles', async ({ page }) => {
  test.setTimeout(600_000);
  const problems = await open(page, '?on=tileLoading');
  await reach(page, SHORT);
  await both(page, 130, -870);
  await settle(page);
  const jump = await page.evaluate(() => {
    const g = (window as any).__game;
    g.holdTime(true);
    const w = g.world;
    const before = w.isLoaded(860, -130);
    g.teleport(860, -130, 0);
    g.placeCar(866, -130, 0);
    const solid = w.stream.stats().solid;
    g.advance(1);
    const s = g.state().player;
    return { before, solid, foot: s.walker.y - w.standAt(s.walker.x, s.walker.z), car: s.car.y - s.car.ground, forced: w.stream.stats().forced };
  });
  console.log(`jump: ${JSON.stringify(jump)}`);
  expect(jump.before).toBe(false);
  expect(jump.solid).toContain('1_-1');
  expect(Math.abs(jump.foot)).toBeLessThan(0.3);
  expect(jump.car).toBeGreaterThan(0.2);

  // pushed at 250 km/h along a road through both southern tiles while no picture is drawn: only `secure` can help
  await both(page, 130, -870);
  await page.evaluate(() => (window as any).__game.holdTime(false));
  await settle(page);
  const fast = await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player;
    g.holdTime(true);
    p.enterVehicle(true);
    g.placeCar(40, -700, 90);
    const v = 250 / 3.6;
    let least = Infinity;
    let metres = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 14; i++) { // the 920 m take 13.3 s
      const at = p.car.position();
      if (at.x > 960) break;
      // held over the ground at a constant pace: buildings do not matter here, the floor does
      // moved by hand, with no speed of its own: walls do not stop it, and it moves once per step
      const x = at.x + v / 60;
      p.car.body.setTranslation({ x, y: Math.max(at.y, g.world.groundAt(x, at.z) + 0.5), z: -700 }, true);
      p.car.body.setLinvel({ x: 0, y: Math.min(0, p.car.body.linvel().y), z: 0 }, true);
      p.fixedUpdate(1 / 60);
      const now = p.car.position();
      least = Math.min(least, now.y - g.world.groundAt(now.x, now.z));
      metres = now.x - 40;
      const id = `${Math.floor(now.x / 500)}_${Math.floor(now.z / 500)}`;
      if (g.world.stream.stats().solid.includes(id)) seen.add(id);
      else return { least, metres, hole: id };
    }
    return { least, metres, seen: [...seen], forced: g.world.stream.stats().forced };
  });
  console.log(`250 km/h: ${JSON.stringify(fast)}`);
  expect(fast.hole).toBeUndefined();
  expect(fast.least).toBeGreaterThan(-0.1);
  expect(fast.metres).toBeGreaterThan(900);
  expect(problems).toEqual([]);
});

test('no long picture while tiles come in at 150 km/h', async ({ page }) => {
  test.setTimeout(900_000);
  /** Carried along Koblenzer Straße and back at 150 km/h in real time; the length of every picture. */
  const ride = (rounds: number) =>
    page.evaluate(async (rounds) => {
      const g = (window as any).__game;
      const p = g.player;
      if (p.mode === 'foot') p.enterVehicle(true);
      const v = 150 / 3.6;
      const path: [number, number][] = [[900, -930], [900, -70], [100, -70]];
      const times: number[] = [];
      const marks: string[] = [];
      let prev = performance.now();
      const real = p.car.body;
      for (let r = 0; r < rounds; r++) {
        for (let k = 0; k + 1 < path.length; k++) {
          const [ax, az] = path[k]!;
          const [bx, bz] = path[k + 1]!;
          const len = Math.hypot(bx - ax, bz - az);
          const t0 = performance.now();
          for (let s = 0; s < len; ) {
            const now = await new Promise<number>((r) => requestAnimationFrame(r));
            const dt = now - prev;
            prev = now;
            const stream = g.world.stream?.stats();
            if (times.length > 30 && dt > 33) marks.push(`${dt.toFixed(0)} ms ${stream ? `coming ${stream.coming} going ${stream.going}` : ''}`);
            times.push(dt);
            s = ((now - t0) / 1000) * v;
            const x = ax + ((bx - ax) * Math.min(s, len)) / len;
            const z = az + ((bz - az) * Math.min(s, len)) / len;
            real.setTranslation({ x, y: (g.world.standAt(x, z) ?? 40) + 14, z }, true); // above the roofs
            real.setLinvel({ x: ((bx - ax) / len) * v, y: 0, z: ((bz - az) / len) * v }, true);
          }
        }
      }
      times.splice(0, 30);
      const sorted = [...times].sort((a, b) => a - b);
      return { n: times.length, mean: sorted.reduce((a, b) => a + b, 0) / sorted.length, p95: sorted[Math.floor(sorted.length * 0.95)]!, p99: sorted[Math.floor(sorted.length * 0.99)]!, max: sorted[sorted.length - 1]!, over33: times.filter((t) => t > 33).length, marks: marks.slice(0, 20) };
    }, rounds);

  await open(page, '');
  const off = await ride(1);
  console.log(`150 km/h, medium, switch off: ${JSON.stringify(off)}`);
  const problems = await open(page, '?on=tileLoading');
  await reach(page, SHORT);
  const on = await ride(1);
  const s = await look(page);
  console.log(`150 km/h, medium, tiles coming and going: ${JSON.stringify(on)}\n${JSON.stringify(s)}`);
  expect(s.errors).toBe(0);
  expect(s.forced, 'solids made in a hurry').toBeLessThanOrEqual(2);
  // other programs on this machine lengthen single pictures too: compared with the switch off
  expect(on.over33 / on.n).toBeLessThanOrEqual(Math.max(0.01, (off.over33 / off.n) * 1.5));
  expect(problems).toEqual([]);
});

test('the swap between far and detailed tile, for the eye', async ({ page }) => {
  test.setTimeout(400_000);
  await open(page, '?on=tileLoading');
  await both(page, 130, -870);
  const shot = async (name: string): Promise<void> => {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `docs/screenshots/overview/${name}.jpg`, type: 'jpeg', quality: 82 });
  };
  await page.evaluate(() => (window as any).__game.freeCamera([330, 75, -800], [620, 45, -800]));
  await settle(page);
  await shot('swap-detailed');
  // the eye counts too: it stands in 0_-2, 170 m from the next tile
  await reach(page, SHORT);
  await settle(page);
  expect((await look(page)).loaded).toEqual(['0_-2']);
  await shot('swap-far');
});
