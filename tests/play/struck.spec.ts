// Running into people: they are knocked over beside the car, get up again, and the stars are there at once.
import { expect, test } from '@playwright/test';

test('a person who is run into falls, gets up, and three stars or more are lit at once', async ({ page }, info) => {
  await page.routeWebSocket(/.*/, () => {});
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/?on=walkers,blaulicht,crash,figures');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.teleport(531, -560, 0);
  });
  await page.waitForTimeout(6000);
  const hit = await page.evaluate(() => {
    const g = (window as any).__game;
    const w = g.walkers();
    const said: string[] = [];
    g.events.on('toast', (t: { text: string }) => said.push(t.text));
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    const tried = [];
    for (const p of [...w.list]) {
      // room for a car in front of him, on flat ground, too near for him to leap clear
      if (p.mode !== 'walk') continue;
      const [fx, fz] = [Math.sin(p.heading), Math.cos(p.heading)];
      const [x, z] = [p.x + fx * 5.5, p.z + fz * 5.5];
      const there = g.world.standAt(x, z);
      if (there === null || Math.abs(there - p.y) > 0.5 || !w.ctx.world.free(x, z, there)) continue;
      // each try from nothing: a wall hit in the last one has lit a star of its own
      g.game.police.test.calm();
      g.player.placeCar(x, z, Math.atan2(-(p.x - x), -(p.z - z)));
      const car = g.player.car;
      const h = car.heading();
      car.body.setLinvel({ x: -Math.sin(h) * 14, y: 0, z: -Math.cos(h) * 14 }, true);
      const before = w.counts.struck;
      const stage = g.state().game.blaulicht.stage;
      for (let i = 0; i < 40 && w.counts.struck === before; i++) g.advance(1 / 30);
      tried.push({ struck: w.counts.struck - before, stage, after: g.state().game.blaulicht.stage, mode: p.mode, dmg: car.damage?.front ?? 0 });
      // between walls he only stands his ground: on to the next one, until somebody has room to fall
      const down = w.list.find((q: { mode: string }) => q.mode === 'down');
      if (w.counts.struck > before && down) {
        (window as any).victim = down;
        return { tried, said };
      }
    }
    return { tried, said };
  });
  console.log(JSON.stringify(hit));
  // the game goes on by itself for a moment, so that the picture shows him falling
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.setInput({ forward: 0, right: 0, handbrake: true });
    const v = (window as any).victim;
    if (v) g.setCamera({ distance: 9, pitch: 0.35 });
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('down.png') });
  const later = await page.evaluate(() => {
    const g = (window as any).__game;
    const v = (window as any).victim;
    const c = g.player.car.position();
    if (!v) return { now: null, modes: [], struck: 0 };
    const now = { mode: v.mode, from: Math.hypot(v.x - c.x, v.z - c.z), stage: g.state().game.blaulicht.stage };
    const modes = new Set<string>([v.mode]);
    for (let i = 0; i < 300; i++) {
      g.advance(1 / 30);
      modes.add(v.mode);
    }
    return { now, modes: [...modes], struck: g.walkers().counts.struck };
  });
  await page.screenshot({ path: info.outputPath('later.png') });
  console.log(JSON.stringify(later));
  const first = hit.tried[hit.tried.length - 1]!;
  expect(first.stage).toBe(0);
  expect(first.after).toBeGreaterThanOrEqual(3);
  expect(hit.said.join()).toContain('Augen im Kopf');
  expect(later.modes).toContain('down');
  expect(later.modes).toContain('rise');
  expect(later.modes).toContain('startled');
  expect(errors).toEqual([]);
});
