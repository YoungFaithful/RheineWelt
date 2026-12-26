// Pictures of crashes, to look at: a wall at 30, 50 and 80 km/h, a lamp post on a corner, a rival in a race.
// SHOTS = folder, TAG = first part of the names, OFF = parts to leave out (the picture before), WHAT = which ones.
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUT = process.env.SHOTS ?? 'test-results';
const TAG = process.env.TAG ?? 'after';
const WHAT = (process.env.WHAT ?? 'wall30,wall50,wall80,post,rival').split(',');
const KIND = process.env.KIND ?? 'hatch_turbo';
test.use({ viewport: { width: 1920, height: 1080 } });

const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${TAG}-${name}.jpg`, type: 'jpeg', quality: 85 });
};
const settle = async (page: Page) => {
  for (let i = 0; i < 60; i++) {
    const open = await page.evaluate(() => {
      const g = (window as any).__game;
      g.advance(0.1);
      const s = g.world.stream?.stats();
      return s ? s.coming + s.missing : 0;
    });
    if (!open && i > 3) return;
    await page.waitForTimeout(500);
  }
};
/** The car whole again, at a spot, he in it. */
const setDown = (page: Page, at: { x: number; z: number; heading: number }, kind = KIND) =>
  page.evaluate(({ at, kind }) => {
    const g = (window as any).__game;
    if (g.player.cars()[0]?.kind !== kind) g.player.swapCar(kind, at);
    g.player.placeCar(at.x, at.z, at.heading);
    if (g.player.mode === 'foot') g.player.enterVehicle(true);
    g.advance(0.6);
    g.player.mendVehicle(null);
    g.advance(0.1);
  }, { at, kind });
/** Off with this speed; stops `after` seconds after the first blow, and says what it did. */
const crashInto = (page: Page, kmh: number, after = 0.12) =>
  page.evaluate(({ kmh, after }) => {
    const g = (window as any).__game;
    const { body } = g.player.car;
    const h = g.player.getHeading();
    body.setLinvel({ x: (-Math.sin(h) * kmh) / 3.6, y: 0, z: (-Math.cos(h) * kmh) / 3.6 }, true);
    const was = JSON.stringify(g.crash().last);
    for (let i = 0; i < 120 && JSON.stringify(g.crash().last) === was; i++) g.advance(1 / 60);
    g.advance(after);
    const c = g.crash();
    return { last: c.last, damage: c.damage, thrown: c.thrown, noise: c.noise, health: 1 - (c.damage ? c.damage.front + 0.6 * c.damage.rear + 0.5 * c.damage.left + 0.5 * c.damage.right : 0) / 100 };
  }, { kmh, after });
/** The car alone on the road as it is now, seen from the front left and the front right, close. */
const portrait = async (page: Page, name: string, road: { x: number; z: number; heading: number }, sides: [string, number, number][]) => {
  await page.evaluate((r) => {
    const g = (window as any).__game;
    g.player.teleport(r.x, r.z, r.heading);
    g.advance(1);
  }, road);
  for (const [side, right, ahead] of sides) {
    await page.evaluate(({ right, ahead }) => {
      const g = (window as any).__game;
      const [p, h] = [g.player.car.position(), g.player.getHeading()];
      const [s, c] = [Math.sin(h), Math.cos(h)];
      const long = g.player.car.frame.half.z;
      const [r, a] = [right, ahead + long];
      g.freeCamera([p.x + r * c - a * s, p.y + 0.75, p.z - r * s - a * c], [p.x - long * 0.65 * s, p.y - 0.1, p.z - long * 0.65 * c]);
      g.advance(0.02);
    }, { right, ahead });
    await shot(page, `${name}${side}`);
  }
  await page.evaluate(() => (window as any).__game.freeCamera(null));
};
const FRONT: [string, number, number][] = [['-left', -1.9, 1.6], ['-right', 1.9, 1.6]];

async function open(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => (m.type() === 'error' || /THREE.WebGLProgram|shader/i.test(m.text())) && problems.push(m.text().slice(0, 600)));
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(() => localStorage.clear());
  await page.goto(`/?start=schloss&as=player&weather=clear&off=blaulicht,cyclists${process.env.OFF ? `,${process.env.OFF}` : ''}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 300_000 });
  await page.evaluate((night) => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
    g.setPreset(night ? 'night' : 'day');
  }, !!process.env.NIGHT);
  return problems;
}

/** Straight at a house wall that stands square to a free way of 14 m. */
const findWall = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    const { physics } = g.player;
    const me = g.player.getPosition();
    const R = physics.ray ?? null;
    void R;
    const road = g.nearestRoad(me.x, me.z, { for: 'car', maxDistance: 200 });
    let best: any = null;
    for (let dx = -120; dx <= 120; dx += 8) for (let dz = -120; dz <= 120; dz += 8) {
      const [x, z] = [road.x + dx, road.z + dz];
      const y = g.world.standAt(x, z);
      if (y === null) continue;
      for (let k = 0; k < 24; k++) {
        const h = (k / 24) * 2 * Math.PI;
        const hits = [-0.9, 0, 0.9].map((o) => g.wallAhead(x + o * Math.cos(h), y + 0.7, z - o * Math.sin(h), h, 16));
        const [a, b, c] = hits;
        if (!a || !b || !c || Math.min(a.far, b.far, c.far) < 7 || b.far > 13 || Math.abs(a.far - c.far) > 0.12) continue;
        const y2 = g.world.standAt(x - Math.sin(h) * (b.far - 1), z - Math.cos(h) * (b.far - 1));
        if (y2 === null || Math.abs(y2 - y) > 0.25) continue;
        if (!best || Math.abs(a.far - c.far) < best.off) best = { x, z, heading: h, far: b.far, off: Math.abs(a.far - c.far) };
      }
    }
    return best;
  });

test('crashes to look at', async ({ page }) => {
  test.setTimeout(1_500_000);
  const problems = await open(page);
  await settle(page);
  await page.evaluate(async () => {
    // a ray against houses, by the physics' own library
    const g = (window as any).__game;
    const w = g.player.physics.world;
    g.wallAhead = (x: number, y: number, z: number, h: number, far: number) => {
      const hit = w.castRay({ origin: { x, y, z }, dir: { x: -Math.sin(h), y: 0, z: -Math.cos(h) } }, far, true);
      return hit && (hit.collider.collisionGroups() >>> 16) & 2 ? { far: hit.timeOfImpact ?? hit.toi } : hit ? null : null;
    };
  });
  const me = await page.evaluate(() => (window as any).__game.player.getPosition());
  const road = await page.evaluate((me) => (window as any).__game.nearestRoad(me.x, me.z, { for: 'car', maxDistance: 200 }), me);
  const log: Record<string, unknown> = {};
  if (WHAT.some((w) => w.startsWith('wall'))) {
    const wall = await findWall(page);
    expect(wall, 'a wall').not.toBeNull();
    log.wall = wall;
    for (const kmh of [30, 50, 80]) {
      if (!WHAT.includes(`wall${kmh}`)) continue;
      await setDown(page, wall);
      log[`wall${kmh}`] = await crashInto(page, kmh);
      await shot(page, `wall${kmh}-moment`);
      await portrait(page, `wall${kmh}`, road, FRONT);
    }
  }
  if (WHAT.includes('post')) {
    const post = await page.evaluate(() => {
      const g = (window as any).__game;
      const p = g.player.getPosition();
      const all = g.player.physics.objectsIn({ x: p.x, y: p.y, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, { x: 150, y: 20, z: 150 });
      // a lamp first, else a signal
      const list = [...all.filter((o: any) => /lamp/.test(o.model ?? '')), ...all.filter((o: any) => /traffic-light|signal/.test(o.model ?? ''))];
      const lost = { ground: 0, things: 0, solid: 0 };
      for (const o of list) for (let k = 0; k < 24; k++) {
        const h = (k / 24) * 2 * Math.PI;
        const [s, c] = [Math.sin(h), Math.cos(h)];
        // the post stands before the left corner
        const [x, z] = [o.x + s * 8 + c * 0.62, o.z + c * 8 - s * 0.62];
        const y = g.world.standAt(x, z);
        if (y === null || Math.abs(y - o.y) > 0.35) { lost.ground++; continue; }
        if (g.player.physics.objectsIn({ x: x - s * 4, y: y + 1, z: z - c * 4 }, { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) }, { x: 1.3, y: 0.5, z: 6.4 }).some((q: any) => q.id !== o.id)) { lost.things++; continue; }
        const free = g.player.physics.world.castRay({ origin: { x, y: y + 0.8, z }, dir: { x: -s, y: 0, z: -c } }, 9, true);
        if (free) { lost.solid++; continue; }
        return { x, z, heading: h, model: o.model };
      }
      return { none: true, lost, posts: list.length, models: [...new Set(all.map((o: any) => o.model))].slice(0, 40) };
    });
    log.postAt = post;
    if (!('none' in post)) {
      await setDown(page, post);
      log.post = await crashInto(page, 40);
      await shot(page, 'post-moment');
      await portrait(page, 'post', road, FRONT);
    }
  }
  if (WHAT.includes('rival')) {
    await setDown(page, road);
    const started = await page.evaluate(() => (window as any).__game.game.street.test.start('sprint-allee'));
    expect(started).toBe(true);
    for (let i = 0; i < 30 && (await page.evaluate(() => (window as any).__game.state().game.street.race?.phase)) !== 'run'; i++) await (advance(page, 0.5), page.waitForTimeout(200));
    await advance(page, 4);
    log.rival = await page.evaluate(() => {
      const g = (window as any).__game;
      const v = g.state().game.street.race.rivals[0];
      // beside him, the same way and a little faster, closing in from the left
      const r = g.nearestRoad(v.x, v.z, { for: 'car', maxDistance: 60 });
      const later = (g.advance(0.1), g.state().game.street.race.rivals[0]);
      const h = Math.atan2(-(later.x - v.x), -(later.z - v.z));
      void r;
      const [s, c] = [Math.sin(h), Math.cos(h)];
      const { body } = g.player.car;
      body.setTranslation({ x: later.x - c * 2.4 + s * 0.8, y: g.world.standAt(later.x - c * 2.4, later.z + s * 2.4) + 0.75, z: later.z + s * 2.4 + c * 0.8 }, true);
      const turned = h - 0.35; // nose towards him
      body.setRotation({ x: 0, y: Math.sin(turned / 2), z: 0, w: Math.cos(turned / 2) }, true);
      const f = later.speed + 1;
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.setLinvel({ x: -s * f + c * 9, y: 0, z: -c * f - s * 9 }, true);
      const was = JSON.stringify(g.crash().last);
      for (let i = 0; i < 40 && JSON.stringify(g.crash().last) === was; i++) g.advance(1 / 30);
      g.advance(1 / 30);
      const k = g.crash();
      return { last: k.last, damage: k.damage, thrown: k.thrown, rubbing: k.rubbing, noise: k.noise };
    });
    await shot(page, 'rival-moment');
    await page.evaluate(() => (window as any).__game.game.street.test.quit());
    await advance(page, 1);
    await page.evaluate(() => (window as any).__game.press('menuBack'));
    await advance(page, 0.5);
    await portrait(page, 'rival', road, [['-side', 3.2, 0.4]]);
  }
  console.log(JSON.stringify(log, null, 1));
  expect(problems).toEqual([]);
});

test('the same blows on many kinds of vehicle', async ({ page }) => {
  test.skip(!process.env.KINDS, 'KINDS=estate,van,bus,… to take these');
  test.setTimeout(1_500_000);
  const problems = await open(page);
  await settle(page);
  const road = await page.evaluate(() => {
    const g = (window as any).__game;
    const me = g.player.getPosition();
    return g.nearestRoad(me.x, me.z, { for: 'car', maxDistance: 200 });
  });
  for (const kind of process.env.KINDS!.split(',')) {
    await setDown(page, road, kind);
    await page.waitForTimeout(1500); // its file
    await advance(page, 0.3);
    // a post at 50 km/h on the left corner, a wall at 45 degrees on the right one at 50, somebody in the left side at 40
    const ms = await page.evaluate(() => {
      const g = (window as any).__game;
      const { half } = g.player.car.frame;
      const d = Math.SQRT1_2;
      g.player.car.damage = {
        front: 9, rear: 0, left: 4, right: 3, lamp: 'left',
        marks: [
          { x: -half.x * 0.6, z: -half.z, nx: 0, nz: 1, deep: 0.2, wide: 0.3 },
          { x: half.x, z: -half.z, nx: -d, nz: d, deep: 0.12, wide: 0 },
          { x: -half.x, z: half.z * 0.3, nx: 1, nz: 0, deep: 0.09, wide: 0.75 },
        ],
      };
      const step = () => {
        const from = performance.now();
        g.advance(1 / 30);
        return Math.round(performance.now() - from);
      };
      const first = step();
      const plain = [step(), step(), step(), step(), step()].sort((a, b) => a - b)[2];
      g.player.car.damage = { ...g.player.car.damage, marks: g.player.car.damage.marks.map((m: any) => ({ ...m, deep: m.deep + 0.01 })) };
      return { first, second: step(), plain };
    });
    console.log(kind, JSON.stringify(ms), 'ms: the step with the first blow, with a second one, and without');
    await portrait(page, `kind-${kind}`, road, FRONT);
  }
  expect(problems).toEqual([]);
});
