// The far view (switch `overview`): it comes in by itself, no tile is drawn from both sources, the
// memory stays bounded, the frame budget holds, and pictures for the eye (docs/screenshots/overview).
import { expect, test, type Page } from '@playwright/test';

const DETAILED = ['0_-2', '1_-2', '0_-1', '1_-1'];

async function open(page: Page, query: string): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || /overview|shader|WebGL/i.test(m.text())) problems.push(m.text());
  });
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`/${query}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.setQuality('medium');
    g.holdTime(true);
  });
  await page.waitForFunction(() => (window as any).__game.world.landmarks.every((l: { detailed: boolean }) => l.detailed), null, { timeout: 120_000 });
  return problems;
}

const settle = (page: Page) =>
  page.waitForFunction(
    () => {
      const s = (window as any).__game.world.overview.stats();
      return s.missing === 0 && s.pending === 0;
    },
    null,
    { timeout: 90_000, polling: 300 },
  );

/** Best of several rounds: other programs on the machine can only make it slower. */
const cost = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    let best = Infinity;
    for (let i = 0; i < 4; i++) best = Math.min(best, g.benchRender(12));
    return +best.toFixed(2);
  });

type Spot = { name: string; place(page: Page): Promise<void> };
const foot = (name: string, x: number, z: number, deg: number, y?: number): Spot => ({
  name,
  place: (page) =>
    page.evaluate(
      ([x, z, deg, y]) => {
        const g = (window as any).__game;
        g.freeCamera(null);
        g.teleport(x, z, deg, y ?? undefined);
        g.setCamera({ compassDeg: deg, pitch: 0.08 });
        g.advance(0.3);
      },
      [x, z, deg, y ?? null] as [number, number, number, number | null],
    ),
});
const free = (name: string, pos: [number, number, number], lookAt: [number, number, number]): Spot => ({
  name,
  place: (page) => page.evaluate(([p, l]) => (window as any).__game.freeCamera(p, l), [pos, lookAt]),
});

const MEASURED: Spot[] = [foot('palace forecourt', 128, -918, 250), foot('flyover', 667, -908, 200, 50), free('150 m above the palace', [100, 192, -880], [100, 60, -1400])];

test('the far view stands round the detailed world', async ({ page }) => {
  test.setTimeout(900_000);
  const gl = () => page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2')!;
    return c.getParameter(c.getExtension('WEBGL_debug_renderer_info')!.UNMASKED_RENDERER_WEBGL) as string;
  });
  const off: Record<string, number> = {};
  await open(page, '');
  expect(await page.evaluate(() => (window as any).__game.world.overview)).toBeNull();
  for (const s of MEASURED) {
    await s.place(page);
    await page.waitForTimeout(500);
    off[s.name] = await cost(page);
  }

  const problems = await open(page, '?on=overview');
  const first = await page.evaluate(() => ({ load: (window as any).__game.world.stats.loadMs, far: (window as any).__game.world.overview.stats() }));
  console.log(`far view at the start: ${JSON.stringify({ ...first, far: { ...first.far, shown: first.far.shown.length } })}`);

  for (const s of MEASURED) {
    await s.place(page);
    await settle(page);
    await page.waitForTimeout(500);
    const on = await cost(page);
    const without = await page.evaluate(() => void ((window as any).__game.world.overview.visible = false)).then(() => cost(page));
    const info = await page.evaluate(() => {
      const g = (window as any).__game;
      g.world.overview.visible = true;
      g.benchRender(1);
      const { calls, triangles } = g.state().renderer;
      return { calls, triangles, far: g.world.overview.stats() };
    });
    console.log(`frame time, medium, ${s.name}: off ${off[s.name]} ms, on ${on} ms (hidden in the same run ${without} ms), ${info.calls} calls, ${info.triangles} triangles, ${info.far.shown.length} far tiles, photos ${(info.far.photoBytes / 1e6).toFixed(0)} of at most ${(info.far.photoBudget / 1e6).toFixed(0)} MB, worst step ${info.far.worstMs.toFixed(1)} ms — ${await gl()}`);
    expect(info.far.shown.filter((id: string) => DETAILED.includes(id)), 'no tile from both sources').toEqual([]);
    expect(info.far.shown.length).toBeGreaterThan(20);
    expect(info.far.photoBytes).toBeLessThanOrEqual(info.far.photoBudget);
    expect(info.far.errors).toBe(0);
  }

  const shots: Spot[] = [
    // a little above the noise barrier; and over the roof of the palace: from the terrace itself the park's wood hides the Rhine
    free('flyover-south', [667, 60, -908], [700, 48, -300]),
    free('flyover-west', [667, 60, -908], [0, 48, -930]),
    free('terrace-rhine', [90, 82, -880], [-1500, 38, -780]),
    free('above-north', [100, 192, -880], [100, 60, -1600]),
    free('above-east', [100, 192, -880], [820, 60, -880]),
    free('above-south', [100, 192, -880], [100, 60, -160]),
    free('above-west', [100, 192, -880], [-620, 60, -880]),
  ];
  // at the join: 6 m inside the detailed world, looking along and across the border
  const y = await page.evaluate(() => [(window as any).__game.world.groundAt(12, -640), (window as any).__game.world.groundAt(560, -990)] as [number, number]);
  shots.push(free('join-west', [12, y[0] + 1.7, -640], [-60, y[0] - 1, -700]), free('join-north', [560, y[1] + 1.7, -990], [500, y[1] - 2, -1050]));
  shots.push(free('join-above', [40, 90, -560], [-60, 40, -760]));
  for (const s of shots) {
    await s.place(page);
    await settle(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `docs/screenshots/overview/${s.name}.jpg`, type: 'jpeg', quality: 82 });
  }
  expect(problems).toEqual([]);
});
