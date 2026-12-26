// Drives the player's car to a place on the road network, for play tests: in the right-hand lane, slower for
// corners, and behind whatever is ahead of it (the idea of the rivals in src/game/street/races/rival.ts). It
// passes what stands in its lane when nothing comes the other way. It does not know traffic lights.
import type { Page } from '@playwright/test';

export interface Drive {
  /** The end was reached before the time was up. */
  there: boolean;
  seconds: number;
  /** One line every three seconds. */
  trace: string[];
}

/** `until`: a goal of the running job; it ends when that goal changes, or after `most` seconds. `pause`: at this second time stands still for a picture. */
export function driveTo(page: Page, until: { x: number; z: number }, most = 240, pause?: number, nose = 0): Promise<Drive> {
  return page.evaluate(
    async ({ goal, most, pause, nose }) => {
      /* eslint-disable @typescript-eslint/no-explicit-any */
      const g = (window as any).__game;
      const p0 = g.player.getPosition();
      const middle: { x: number; z: number }[] = [...g.route({ x: p0.x, z: p0.z }, goal, { for: 'car' }).points];
      // a point every 4 m, moved into the right-hand lane
      const way: { x: number; z: number }[] = [];
      for (let i = 0; i + 1 < middle.length; i++) {
        const [a, b] = [middle[i]!, middle[i + 1]!];
        const l = Math.hypot(b.x - a.x, b.z - a.z);
        if (l < 0.1) continue;
        const [ux, uz] = [(b.x - a.x) / l, (b.z - a.z) / l];
        for (let d = 0; d < l; d += 4) {
          const [x, z] = [a.x + ux * d, a.z + uz * d];
          const width = g.nearestRoad(x, z, { for: 'car', maxDistance: 3 })?.width ?? 5;
          const off = width > 7 ? Math.min(1.9, width / 4) : 0.4; // in a small street parked cars have the edge
          way.push({ x: x - uz * off, z: z + ux * off });
        }
      }
      way.push(goal);
      const at = (i: number) => way[Math.min(way.length - 1, Math.max(0, i))]!;
      const bend = (i: number): number => {
        const [a, b, c] = [at(i - 2), at(i), at(i + 2)];
        const [ax, az, bx, bz] = [b.x - a.x, b.z - a.z, c.x - b.x, c.z - b.z];
        return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
      };
      const trace: string[] = [];
      let k = 0;
      let stands = 0;
      let back = 0;
      let around = 0;
      let stuckAt = { x: 0, z: 0, n: 0 };
      let next = 0;
      let paused = pause === undefined;
      const finish = (there: boolean, seconds: number) => (g.setInput(null), { there, seconds, trace });
      for (let t = 0; t < most; t += 0.1) {
        const now = g.state().game.street.jobs.running?.goal;
        if (!now || now.x !== goal.x || now.z !== goal.z) return finish(true, t);
        const p = g.player.getPosition();
        const v = g.player.getSpeed();
        const h = g.player.getHeading();
        while (k < way.length - 1 && Math.hypot(at(k + 1).x - p.x, at(k + 1).z - p.z) <= Math.hypot(at(k).x - p.x, at(k).z - p.z)) k++;
        // the nose goes to the mark
        const rest = Math.max(0, Math.hypot(goal.x - p.x, goal.z - p.z) - nose);
        if (nose && rest < 3 && v < 0.2) return finish(true, t);
        const ahead = at(k + Math.round((5 + v * 0.7) / 4));
        const [fx, fz] = [-Math.sin(h), -Math.cos(h)];
        // others in front: how far, in its lane, and whether something comes the other way
        const others = [...(g.traffic()?.sim.vehicles ?? [])].map((o: any) => {
          const [dx, dz] = [o.x - p.x, o.z - p.z];
          return { along: dx * fx + dz * fz, across: dx * -fz + dz * fx, half: (o.kind.length ?? 4.5) / 2, speed: o.v };
        });
        const inLane = others.filter((o) => o.along > 0 && o.along < 12 + v * 2 && Math.abs(o.across) < 1.9);
        const coming = others.some((o) => o.along > -4 && o.along < 45 && o.across < -1 && o.across > -6 && Math.abs(o.speed) > 0.5);
        const gap = Math.min(Infinity, ...inLane.map((o) => o.along - o.half - 2.4));
        let limit = 12.5;
        // round a bend at 3 m/s² sideways, braking at 3 before it
        for (let i = k; i < k + 14; i++) limit = Math.min(limit, Math.sqrt((3 * 8) / Math.max(0.01, bend(i)) + 6 * 4 * Math.max(0, i - k - 1)));
        if (rest < 45) limit = Math.min(limit, rest < 3 ? 0 : 1.5 + rest / 5);
        if (around > 0) limit = Math.min(limit, 5);
        else if (gap < Infinity) limit = Math.min(limit, Math.sqrt(2 * 3.5 * Math.max(0, gap - 3)));
        stands = v < 0.6 && rest > 4 ? stands + 0.1 : 0;
        if (stands > 1.5 && gap < 8 && !coming) [around, back, stands] = [gap < 4 ? 7 : 5, gap < 4 ? 2 : 0, 0]; // what is there does not go away: round it, with a run-up when it is close
        else if (stands > 2.5 && gap >= 8) {
          // against something that is no vehicle: back; the third time at one place the key that puts one back on the road
          stuckAt = Math.hypot(p.x - stuckAt.x, p.z - stuckAt.z) < 8 ? { ...stuckAt, n: stuckAt.n + 1 } : { x: p.x, z: p.z, n: 1 };
          [back, stands] = [1.8, 0];
          if (stuckAt.n > 2) {
            stuckAt.n = 0;
            back = 0;
            trace.push('R');
            g.press('recover');
          }
        }
        around -= 0.1;
        back -= 0.1;
        const side = around > 0 ? -3.2 : 0;
        const [tx, tz] = [ahead.x - fz * side, ahead.z + fx * side];
        const want = Math.atan2(-(tx - p.x), -(tz - p.z));
        const err = Math.atan2(Math.sin(want - h), Math.cos(want - h));
        if (t >= next) {
          next += 3;
          trace.push(`${Math.round(t)}s ${Math.round(p.x)},${Math.round(p.z)} ${Math.round(v * 3.6)} km/h, ${Math.round(rest)} m to go, gap ${gap < Infinity ? Math.round(gap) : '-'}${around > 0 ? ', round it' : ''}${back > 0 ? ', back' : ''}`);
        }
        const gas = back > 0 ? -1 : v > limit + 0.6 ? -Math.min(1, (v - limit) / 1.5) : v > limit ? 0 : 0.7;
        g.setInput({ forward: limit === 0 && v < 0.4 ? 0 : gas, right: Math.max(-1, Math.min(1, -err * 2)) * (back > 0 ? -1 : 1) });
        g.advance(0.1);
        if (!paused && t > pause!) {
          paused = true;
          (window as any).__shot = true;
          await new Promise((r) => setTimeout(r, 2500)); // the picture is taken meanwhile, time stands still
        }
      }
      return finish(false, most);
    },
    { goal: until, most, pause, nose },
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export const game = (page: Page) => page.evaluate(() => (window as any).__game.state().game as any);
export const press = (page: Page, name: string) =>
  page.evaluate((n) => {
    (window as any).__game.press(n);
    (window as any).__game.advance(0.1);
  }, name);
export const picture = async (page: Page, name: string) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `docs/screenshots/jobs/${name}.jpg`, type: 'jpeg', quality: 82 });
};
/** Until everything round the player is loaded. */
export const loaded = async (page: Page) => {
  for (let i = 0; i < 40; i++) {
    const open = await page.evaluate(() => {
      const g = (window as any).__game;
      g.advance(0.1);
      const s = g.world.stream?.stats();
      return s ? s.coming + s.missing : 0;
    });
    if (!open && i > 2) return;
    await page.waitForTimeout(500);
  }
};
/** The player's own car, him in it, at a spot. */
export const setDown = async (page: Page, at: { x: number; z: number; heading?: number }) => {
  const put = () =>
    page.evaluate((at) => {
      const g = (window as any).__game;
      if (g.player.mode === 'car') g.player.teleport(at.x, at.z, at.heading ?? 0);
      else {
        g.player.placeCar(at.x, at.z, at.heading ?? 0);
        g.player.enterVehicle(true);
      }
      g.advance(0.2);
    }, at);
  await put();
  await loaded(page);
  await put();
};

/** The game with the player's parts, started; the errors it reports are collected in the list. */
export async function open(page: Page, off = 'clock', on = ''): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(`/?start=schloss&as=player&off=${off}${on && `&on=${on}`}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 240_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
  });
  return problems;
}

/** Into the ring of a place where jobs are offered, once it has found its ground. */
export async function toPlace(page: Page, id: string): Promise<{ x: number; z: number; heading: number; name: string }> {
  const find = async () => (await game(page)).street.jobs.sites.find((s: any) => s.id === id);
  await setDown(page, await page.evaluate((s) => (window as any).__game.nearestRoad(s.x, s.z, { for: 'car', maxDistance: 90 }), await find()));
  await page.evaluate(() => (window as any).__game.advance(4));
  const site = await find();
  if (!site.settled) throw new Error(`no ground for ${id}`);
  await setDown(page, site);
  await page.evaluate(() => (window as any).__game.advance(1));
  return site;
}

/** On the lane, nose along the way to `goal`: the driver cannot turn round in a street. */
export const ontoLane = async (page: Page, goal: { x: number; z: number }) =>
  setDown(page, await page.evaluate((goal) => {
    const g = (window as any).__game;
    const p = g.player.getPosition();
    const way = g.route({ x: p.x, z: p.z }, goal, { for: 'car' }).points;
    // the first place on the way, 12 m on or more, where nobody stands or comes
    const cars = g.traffic()?.sim.vehicles ?? [];
    for (let i = 0, gone = 0; i + 1 < way.length; i++) {
      const [u, v] = [way[i], way[i + 1]];
      const l = Math.hypot(v.x - u.x, v.z - u.z);
      for (let d = 0; d < l; d += 3, gone += 3) {
        const [x, z] = [u.x + ((v.x - u.x) / l) * d, u.z + ((v.z - u.z) / l) * d];
        if (gone >= 12 && (gone > 90 || cars.every((o: any) => Math.hypot(o.x - x, o.z - z) > 14))) return { x, z, heading: Math.atan2(-(v.x - u.x), -(v.z - u.z)) };
      }
    }
    return { x: p.x, z: p.z, heading: g.player.getHeading() };
  }, goal));

/** The picture of a drive, taken while `driveTo` lets time stand still. */
export const pictureOnTheWay = (page: Page, name: string) =>
  page
    .evaluate(() => void ((window as any).__shot = false))
    .then(() => page.waitForFunction(() => (window as any).__shot === true, null, { timeout: 300_000 }))
    .then(() => page.screenshot({ path: `docs/screenshots/jobs/${name}.jpg`, type: 'jpeg', quality: 82 }), () => undefined);
