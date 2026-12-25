// The other vehicles in the running game: get on with the key, move along a course by the real inputs, get
// off, stand on something solid. One test per kind, each usable alone: --grep "Fahrrad".
// PICTURES=1 writes docs/screenshots/vehicles/<kind>.jpg.
import { expect, test, type Page } from '@playwright/test';

type P = [number, number];
interface Course {
  kind: string;
  /** Where it stands: x, z, compass degrees; `y` = height of a deck or roof. */
  start: [number, number, number, number?];
  points: P[];
  /** m/s. */
  cruise: number;
  near?: number;
}

async function begin(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/WebSocket|\[vite\]/.test(m.text()) && errors.push(m.text()));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
  });
}

/** Puts the vehicle there, the person next to its door, gets in with the key. */
function getOn(page: Page, c: Course) {
  return page.evaluate((c) => {
    const g = (window as any).__game;
    if (g.player.mode === 'car') g.player.exitVehicle();
    const [x, z, deg, y] = c.start;
    g.player.swapCar(c.kind, { x, z, heading: (-deg * Math.PI) / 180, y });
    g.advance(1);
    g.player.enterVehicle(true); // off again at once: that puts the person at the door (or on the bank)
    const off = g.player.exitVehicle();
    g.advance(0.5);
    const foot = g.state().player;
    const reach = g.player.vehicleInReach();
    g.press('interact');
    g.advance(0.3);
    return { off, reach, foot: foot.walker, ground: foot.walker.ground ?? null, mode: g.player.mode, car: g.state().player.car };
  }, c);
}

function ride(page: Page, c: Course, extra = false) {
  return page.evaluate(
    ({ c, extra }) => {
      const g = (window as any).__game;
      const first = g.state().player.car;
      let [reached, minUp, top, seconds, dipped] = [0, 1, 0, 0, 0];
      for (const [tx, tz] of c.points) {
        for (let i = 0; i < 900; i++) {
          const s = g.state().player.car;
          const [dx, dz] = [tx - s.x, tz - s.z];
          if (Math.hypot(dx, dz) < (c.near ?? 4)) {
            reached++;
            break;
          }
          let err = Math.atan2(-dx, -dz) - s.heading;
          err = Math.atan2(Math.sin(err), Math.cos(err));
          const limit = Math.abs(err) > 0.5 ? Math.min(c.cruise, 3) : c.cruise;
          g.setInput({ forward: s.speed < limit ? 1 : s.speed > limit + 1.5 ? -0.6 : 0, right: -Math.max(-1, Math.min(1, err * 2.5)), run: extra, jump: false, handbrake: false });
          g.advance(0.1);
          seconds += 0.1;
          const n = g.state().player.car;
          minUp = Math.min(minUp, n.up);
          top = Math.max(top, n.speed);
          dipped = Math.min(dipped, n.y - n.ground);
          if (g.player.mode !== 'car') return { reached, of: c.points.length, thrown: true, at: [n.x, n.z], minUp, top, seconds, dipped, recoveries: n.recoveries - first.recoveries };
        }
      }
      g.setInput({ forward: 0, right: 0, run: false, jump: false, handbrake: true });
      g.advance(2.5);
      g.setInput(null);
      const n = g.state().player.car;
      return { reached, of: c.points.length, thrown: false, at: [n.x, n.z], minUp, top, seconds, dipped, recoveries: n.recoveries - first.recoveries };
    },
    { c, extra },
  );
}

/** Gets off with the key and walks a little: on solid ground? */
function getOff(page: Page) {
  return page.evaluate(() => {
    const g = (window as any).__game;
    g.press('interact');
    g.advance(0.5);
    const mode = g.player.mode;
    const a = g.state().player.walker;
    g.advance(2);
    const b = g.state().player.walker;
    return { mode, a, b };
  });
}

async function picture(page: Page, name: string, back = 4.5, side = 3, up = 1.9, at = 0.7): Promise<void> {
  if (!process.env.PICTURES) return;
  await page.evaluate(
    ({ back, side, up, at }) => {
      const g = (window as any).__game;
      const c = g.state().player.car;
      const h = c.heading;
      const [fx, fz] = [-Math.sin(h), -Math.cos(h)];
      g.freeCamera([c.x + fx * back - fz * side, c.y + up, c.z + fz * back + fx * side], [c.x, c.y + at - 0.6, c.z]);
      g.advance(0.05);
    },
    { back, side, up, at },
  );
  await page.waitForTimeout(900);
  await page.screenshot({ path: `docs/screenshots/vehicles/${name}.jpg`, type: 'jpeg', quality: 80 });
  await page.evaluate(() => (window as any).__game.freeCamera(null));
}

const SQUARE: P[] = [[232, -893], [246, -889], [246, -898], [225, -897]];

for (const c of [
  { kind: 'bicycle', name: 'Fahrrad', cruise: 6 },
  { kind: 'bmx', name: 'BMX', cruise: 6 },
] as const) {
  test(`${c.name}: aufsteigen, Runde fahren, absteigen`, async ({ page }) => {
    const errors: string[] = [];
    await begin(page, errors);
    const course: Course = { kind: c.kind, start: [215, -893, 90], points: SQUARE, cruise: c.cruise };
    const on = await getOn(page, course);
    console.log(JSON.stringify(on));
    expect(on.off).toBe(true);
    expect(on.reach).toBe(true);
    expect(on.mode).toBe('car');
    await picture(page, `${c.kind}-stand`);
    const r = await ride(page, course);
    console.log(JSON.stringify(r));
    expect(r.reached).toBe(r.of);
    expect(r.thrown).toBe(false);
    expect(r.recoveries).toBe(0);
    expect(r.minUp).toBeGreaterThan(0.95);
    // under way: pedalling, sprint, hop, back-pedal skid
    await page.evaluate(() => {
      const g = (window as any).__game;
      g.player.swapCar(g.state().player.car.kind, { x: 212, z: -893, heading: -Math.PI / 2 });
      g.setInput({ forward: 1, right: 0, run: false, jump: false, handbrake: false });
      g.advance(3.1);
    });
    await picture(page, `${c.kind}-faehrt`, 1.2, 4, 1.2);
    await page.evaluate(() => {
      const g = (window as any).__game;
      g.setInput({ forward: 1, right: 0.6, run: false, jump: false, handbrake: false });
      g.advance(0.7);
    });
    await picture(page, `${c.kind}-kurve`, 4, 1, 1.3);
    const off = await (async () => {
      await page.evaluate(() => {
        const g = (window as any).__game;
        g.setInput({ forward: 0, right: 0, run: false, jump: false, handbrake: true });
        g.advance(3);
        g.setInput(null);
      });
      return getOff(page);
    })();
    console.log(JSON.stringify(off));
    expect(off.mode).toBe('foot');
    expect(Math.abs(off.b.y - off.a.y)).toBeLessThan(0.3);
    expect(errors).toEqual([]);
  });
}

test('Fahrrad: gegen die Wand – hinfallen, aufstehen, wieder aufsteigen', async ({ page }) => {
  const errors: string[] = [];
  await begin(page, errors);
  const r = await page.evaluate(() => {
    const g = (window as any).__game;
    // the concrete wall of the ramp beside Hildener Straße
    g.player.swapCar('bicycle', { x: 645, z: -866, heading: 0 });
    g.advance(1);
    g.player.enterVehicle(true);
    g.player.car.body.setLinvel({ x: 0, y: 0, z: -7 }, true);
    g.setInput({ forward: 1, right: 0, run: true, jump: false, handbrake: false });
    let t = 0;
    while (g.player.mode === 'car' && t < 40) {
      g.advance(0.1);
      t += 0.1;
    }
    g.setInput(null);
    const down = g.state().player;
    return { t, mode: g.player.mode, car: down.car, walker: down.walker };
  });
  console.log(JSON.stringify(r));
  expect(r.mode).toBe('foot');
  await picture(page, 'bicycle-sturz', 1, 5, 2.2, 0.2);
  const after = await page.evaluate(() => {
    const g = (window as any).__game;
    g.advance(2.2);
    const reach = g.player.vehicleInReach();
    g.press('interact');
    g.advance(0.5);
    return { reach, mode: g.player.mode, up: g.state().player.car.up };
  });
  expect(after).toEqual({ reach: true, mode: 'car', up: expect.any(Number) });
  expect(errors).toEqual([]);
});

for (const c of [
  { kind: 'rowboat', name: 'Ruderboot', cruise: 9 },
  { kind: 'motorboat', name: 'Motorboot', cruise: 6 },
] as const) {
  test(`${c.name}: vom Ufer hinein, über den Weiher, wieder an Land`, async ({ page }) => {
    const errors: string[] = [];
    await begin(page, errors);
    const course: Course = { kind: c.kind, start: [70, -600, 0], points: [[86, -570], [88, -500], [88, -440], [84, -420]], cruise: c.cruise, near: 6 };
    const on = await getOn(page, course);
    console.log(JSON.stringify(on));
    expect(on.off, 'there is a bank to stand on').toBe(true);
    expect(on.reach).toBe(true);
    expect(on.mode).toBe('car');
    await picture(page, `${c.kind}-ufer`, 5, 4, 2.2);
    const r = await ride(page, course);
    console.log(JSON.stringify(r));
    expect(r.reached).toBe(r.of);
    expect(r.recoveries).toBe(0);
    expect(Math.abs(r.dipped)).toBeLessThan(0.4);
    await page.evaluate(() => {
      const g = (window as any).__game;
      g.setInput({ forward: 1, right: 0, run: false, jump: false, handbrake: false });
      g.advance(1.2);
    });
    await picture(page, `${c.kind}-faehrt`, 3, 5, 1.8);
    // in the middle one cannot get out, at the bank one can
    const out = await page.evaluate(() => {
      const g = (window as any).__game;
      g.player.swapCar(g.state().player.car.kind, { x: 88, z: -470, heading: 0 });
      g.advance(0.5);
      const middle = g.player.exitVehicle();
      g.setInput({ forward: 1, right: 1, run: false, jump: false, handbrake: false });
      g.advance(1.5);
      let t = 0;
      let ok = false;
      while (!ok && t < 60) {
        g.setInput({ forward: 1, right: 0, run: false, jump: false, handbrake: false });
        g.advance(1);
        t++;
        ok = g.player.exitVehicle();
      }
      g.setInput(null);
      const a = g.state().player.walker;
      g.advance(2);
      return { middle, ok, t, a, b: g.state().player.walker };
    });
    console.log(JSON.stringify(out));
    expect(out.middle).toBe(false);
    expect(out.ok).toBe(true);
    expect(Math.abs(out.b.y - out.a.y)).toBeLessThan(0.3);
    expect(errors).toEqual([]);
  });
}

const HILDENER: P[] = [[674, -860], [706, -858], [719, -859], [729, -860], [739, -861], [759, -859], [813, -855], [885, -853]];

for (const c of [
  { kind: 'moped', name: 'Moped', cruise: 11, points: HILDENER, start: [640, -867, 78] },
  { kind: 'moped_tuned', name: 'frisiertes Moped', cruise: 16, points: HILDENER, start: [640, -867, 78] },
  { kind: 'motorbike', name: 'Motorrad', cruise: 18, points: HILDENER, start: [640, -867, 78] },
  { kind: 'van', name: 'Lieferwagen', cruise: 11, points: HILDENER, start: [640, -867, 78] },
  { kind: 'lorry', name: 'Laster', cruise: 10, points: HILDENER, start: [640, -867, 78] },
  { kind: 'tipper', name: 'Kipper', cruise: 10, points: HILDENER, start: [640, -867, 78] },
  { kind: 'bus', name: 'Gelenkbus', cruise: 10, points: HILDENER, start: [640, -867, 78] },
] as { kind: string; name: string; cruise: number; points: P[]; start: Course['start'] }[]) {
  test(`${c.name}: Hildener Straße unter der Hochstraße durch`, async ({ page }) => {
    const errors: string[] = [];
    await begin(page, errors);
    const course: Course = { ...c, near: 6 };
    const on = await getOn(page, course);
    console.log(JSON.stringify(on));
    expect(on.off).toBe(true);
    expect(on.reach).toBe(true);
    expect(on.mode).toBe('car');
    const big = ['lorry', 'tipper', 'bus'].includes(c.kind) ? 2.2 : c.kind === 'van' ? 1.5 : 1;
    await picture(page, `${c.kind}-stand`, 4.5 * big, 3.2 * big, 1.5 * big, 0.8 * big);
    const r = await ride(page, course);
    console.log(JSON.stringify(r));
    expect(r.reached).toBe(r.of);
    expect(r.thrown).toBe(false);
    expect(r.recoveries).toBe(0);
    expect(r.minUp).toBeGreaterThan(0.95);
    const off = await getOff(page);
    console.log(JSON.stringify(off));
    expect(off.mode).toBe('foot');
    expect(Math.abs(off.b.y - off.a.y)).toBeLessThan(0.3);
    // a bend, seen from outside
    await page.evaluate((kind) => {
      const g = (window as any).__game;
      g.player.swapCar(kind, { x: 212, z: -893, heading: -Math.PI / 2 });
      g.player.enterVehicle(true);
      g.setInput({ forward: 1, right: 0, run: false, jump: false, handbrake: false });
      g.advance(2);
      g.setInput({ forward: 0.7, right: 0.8, run: false, jump: false, handbrake: false });
      g.advance(1.1);
    }, c.kind);
    await picture(page, `${c.kind}-kurve`, 5 * big, 1.5 * big, 1.5 * big, 0.8 * big);
    if (c.kind === 'tipper') {
      await page.evaluate(() => {
        const g = (window as any).__game;
        g.setInput({ forward: 0, right: 0, run: false, jump: false, handbrake: true });
        g.advance(3);
        g.setInput({ forward: 0, right: 0, run: true, jump: false, handbrake: true });
        g.advance(5);
      });
      await picture(page, 'tipper-mulde', -5, 10, 3, 1.6);
    }
    expect(errors).toEqual([]);
  });
}

test('Hubschrauber: vom Platz aufs flache Dach und wieder herunter', async ({ page }) => {
  const errors: string[] = [];
  await begin(page, errors);
  const on = await getOn(page, { kind: 'helicopter', start: [225, -893, 90], points: [], cruise: 0 });
  console.log(JSON.stringify(on));
  expect(on.off).toBe(true);
  expect(on.mode).toBe('car');
  await picture(page, 'helicopter-stand', 8, 6, 2.4, 1.2);
  const fly = (to: [number, number], floor: number, high: number, shot?: string) =>
    page.evaluate(
      ({ to, floor, high, shot }) => {
        const g = (window as any).__game;
        const at = () => g.state().player.car;
        const inp = (o: object) => g.setInput({ forward: 0, right: 0, run: false, jump: false, handbrake: false, rise: 0, ...o });
        let t = 0;
        for (; t < 60 && at().y < high; t += 0.1) {
          inp({ rise: 1 });
          g.advance(0.1);
        }
        const inAir = g.player.exitVehicle();
        let far = 0;
        for (; t < 240; t += 0.1) {
          const s = at();
          const [dx, dz] = [to[0] - s.x, to[1] - s.z];
          far = Math.hypot(dx, dz);
          if (far < 1.5 && s.speed < 1) break;
          if (shot && far < 250) return { t, inAir, far, landed: false, car: s, steps: 0 };
          let err = Math.atan2(-dx, -dz) - s.heading;
          err = Math.atan2(Math.sin(err), Math.cos(err));
          const want = Math.min(30, far * 0.28);
          inp({ right: far > 3 ? -Math.max(-1, Math.min(1, err * 1.6)) : 0, forward: Math.abs(err) > 0.5 && far > 3 ? 0 : Math.max(-1, Math.min(1, (want - s.speed) * 0.35)) });
          g.advance(0.1);
        }
        let landed = false;
        for (let i = 0; i < 400 && !landed; i++) {
          inp({ rise: -1 });
          g.advance(0.1);
          landed = g.player.exitVehicle();
        }
        g.setInput(null);
        const a = g.state().player.walker;
        g.advance(2);
        return { t, inAir, far, landed, car: at(), a, b: g.state().player.walker, floor };
      },
      { to, floor, high, shot },
    );
  const mid = await fly([940, -782], 51.56, 85, 'x');
  await picture(page, 'helicopter-fliegt', 9, 8, 1.5, 1.2);
  const roof: any = await fly([940, -782], 51.56, 80);
  console.log(JSON.stringify({ mid, roof }));
  expect(roof.inAir).toBe(false);
  expect(roof.landed).toBe(true);
  expect(Math.abs(roof.a.y - 51.56), 'stands on the roof').toBeLessThan(0.5);
  expect(Math.abs(roof.b.y - roof.a.y)).toBeLessThan(0.3);
  await picture(page, 'helicopter-dach', 9, 7, 3, 1.2);
  const again = await page.evaluate(() => {
    const g = (window as any).__game;
    const reach = g.player.vehicleInReach();
    g.press('interact');
    g.advance(0.3);
    return { reach, mode: g.player.mode };
  });
  expect(again).toEqual({ reach: true, mode: 'car' });
  const back: any = await fly([232, -893], 0, 80);
  console.log(JSON.stringify(back));
  expect(back.landed).toBe(true);
  expect(Math.abs(back.b.y - back.a.y)).toBeLessThan(0.3);
  expect(errors).toEqual([]);
});
