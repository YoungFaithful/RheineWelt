// The world's recorded sounds in the running game (switch `worldSounds`): steps follow the ground
// and the pace, the engine revs through its gears, tyres and handbrake are heard, the horn is that
// of the vehicle's class — and with the switch off nothing of it exists.
import { expect, test, type Page } from '@playwright/test';

const sounds = (page: Page) => page.evaluate(() => (window as any).__game.sounds());
const advance = (page: Page, s: number) => page.evaluate((s) => (window as any).__game.advance(s), s);

async function open(page: Page, address: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(address);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.start(true);
    g.holdTime(true);
    g.advance(0.5);
  });
  return errors;
}

test('world sounds: steps by ground and pace, engine through the gears, tyres, handbrake, horn', async ({ page }) => {
  const errors = await open(page, '/'); // on by default
  // the pack opens with the mixing desk and decodes in the background
  await expect
    .poll(async () => (await advance(page, 0.1), (await sounds(page)).decoded), { timeout: 90_000, message: 'the first set is decoded' })
    .toBeGreaterThan(110);
  let s = await sounds(page);
  console.log(`sounds: ${s.decoded} decoded, output latency ${s.latency}`);
  expect(s.failed).toEqual([]);
  expect(s.latency, 'interactive, not playback latency').toBeLessThan(0.05);

  // ---- on foot: walk and run on a hard surface and on grass
  const walk = (class_: string[], run: boolean) =>
    page.evaluate(
      ({ class_, run }) => {
        const g = (window as any).__game;
        const CLASSES = ['unknown', 'asphalt', 'paved', 'gravel', 'lawn', 'meadow', 'forest_floor', 'soil', 'water', 'sports', 'ballast', 'building'];
        const name = (x: number, z: number): string => CLASSES[g.world.surfaceAt(x, z)] ?? 'unknown';
        // a spot whose surroundings (7 m) are all of the wanted ground
        const from = g.player.getPosition();
        let spot: { x: number; z: number } | null = null;
        search: for (let r = 0; r < 500; r += 5) {
          for (let a = 0; a < 24; a++) {
            const x = from.x + Math.cos((a / 24) * 6.283) * r;
            const z = from.z + Math.sin((a / 24) * 6.283) * r;
            let ok = g.world.standAt(x, z) !== null;
            for (let dx = -7; ok && dx <= 7; dx += 3.5) for (let dz = -7; ok && dz <= 7; dz += 3.5) ok = class_.includes(name(x + dx, z + dz));
            if (ok) {
              spot = { x, z };
              break search;
            }
          }
        }
        if (!spot) return null;
        if (g.player.mode === 'car') g.player.exitVehicle();
        g.teleport(spot.x, spot.z, 0);
        g.advance(0.3);
        const before = { ...g.sounds().counts };
        const seen = new Set<string>();
        let way = 0;
        let last = g.player.getPosition();
        for (let i = 0; i < 40; i++) {
          // to and fro, so that the ground stays the same
          g.setCamera({ compassDeg: Math.floor(i / (run ? 8 : 10)) % 2 ? 180 : 0 });
          g.setInput({ forward: 1, right: 0, run });
          g.advance(0.1);
          const at = g.player.getPosition();
          way += Math.hypot(at.x - last.x, at.z - last.z);
          last = at;
          seen.add(name(at.x, at.z));
        }
        g.setInput(null);
        const after = g.sounds().counts;
        const delta: Record<string, number> = {};
        for (const k of Object.keys(after)) if (after[k] !== (before[k] ?? 0)) delta[k] = after[k] - (before[k] ?? 0);
        return { delta, ground: [...seen], way: Math.round(way) };
      },
      { class_, run },
    );
  const sum = (d: Record<string, number>, prefix: string): number => Object.entries(d).reduce((n, [k, v]) => n + (k.startsWith(prefix) ? v : 0), 0);

  const hard = await walk(['asphalt', 'paved'], false);
  console.log('walk on hard ground', JSON.stringify(hard));
  expect(hard, 'a paved or asphalt spot').not.toBeNull();
  // without Shift the figure jogs at 4 m/s: mostly running steps (one per 1.1 m), walking ones while it turns
  const hardSteps = sum(hard!.delta, 'step_asphalt') + sum(hard!.delta, 'step_paving');
  expect(hardSteps, 'a step every 0.75 to 1.1 m').toBeGreaterThanOrEqual(Math.floor(hard!.way / 1.1) - 3);
  expect(hardSteps).toBeLessThanOrEqual(Math.ceil(hard!.way / 0.75) + 2);
  expect(sum(hard!.delta, 'step_grass') + sum(hard!.delta, 'step_gravel'), 'no other ground heard').toBe(0);
  expect(hard!.delta.cloth ?? 0, 'cloth with every third step').toBeGreaterThan(0);

  const fast = await walk(['asphalt', 'paved'], true);
  console.log('run on hard ground', JSON.stringify(fast));
  const runSteps = sum(fast!.delta, 'step_asphalt_run') + sum(fast!.delta, 'step_paving_run');
  expect(runSteps, 'running steps, one every 1.1 m').toBeGreaterThanOrEqual(Math.floor(fast!.way / 1.1) - 8);
  expect(runSteps).toBeLessThanOrEqual(Math.ceil(fast!.way / 1.1) + 2);

  const grass = await walk(['lawn', 'meadow'], false);
  console.log('walk on grass', JSON.stringify(grass));
  expect(grass, 'a lawn').not.toBeNull();
  expect(sum(grass!.delta, 'step_grass')).toBeGreaterThanOrEqual(Math.floor(grass!.way / 1.1) - 3);
  expect(sum(grass!.delta, 'step_asphalt') + sum(grass!.delta, 'step_paving')).toBe(0);

  // ---- a jump and its landing
  let before = (await sounds(page)).counts;
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.setInput({ forward: 0, right: 0, jump: true });
    g.advance(0.1);
    g.setInput({ forward: 0, right: 0, jump: false });
    g.advance(1.5);
    g.setInput(null);
  });
  s = await sounds(page);
  expect((s.counts.jump ?? 0) - (before.jump ?? 0), 'the jump').toBe(1);
  expect((s.counts.landing ?? 0) - (before.landing ?? 0), 'the landing').toBe(1);

  // ---- in the car on the long straight: starter, idle, revs through the gears, tyres
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.swapCar('estate');
    g.player.enterVehicle(true);
    g.placeCar(555.1, -23.1, 314);
    g.setInput({ forward: 0, right: 0 });
  });
  await expect.poll(async () => (await advance(page, 0.2), (await sounds(page)).engine?.levels.length ?? 0), { timeout: 30_000, message: 'the engine loops play' }).toBe(4);
  await advance(page, 1.5);
  s = await sounds(page);
  console.log('idle', JSON.stringify(s.engine), JSON.stringify(s.tyres));
  expect(s.played, 'the starter').toContain('engine_large_petrol_start');
  expect(s.engine.rpm).toBeGreaterThan(950);
  expect(s.engine.rpm).toBeLessThan(1150);
  expect(s.engine.gear).toBe(1);
  expect(s.engine.levels[0], 'only the idle loop is heard').toBeGreaterThan(0.4);
  expect(s.engine.levels[3]).toBe(0);
  expect(s.tyres.tyre_asphalt ?? 0, 'no tyre noise standing').toBeLessThan(0.02);
  expect(s.skid).toBe(0);

  const run = await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.player;
    const target = (d: number): [number, number] => [555.1 - Math.sin(0.797) * d, -23.1 - Math.cos(0.797) * d];
    const out = { gears: [] as number[], topRpm: 0, tyre: 0, kmh: 0, skid: 0, skidWhileRolling: 0, handbrake: 0, shifts: [] as number[] };
    let pulled = false;
    const start = g.sounds().counts.handbrake ?? 0;
    for (let i = 0; i < 160; i++) {
      const at = p.car.position();
      const along = (555.1 - at.x) * Math.sin(0.797) + (-23.1 - at.z) * Math.cos(0.797);
      const [tx, tz] = target(along + 40);
      let err = Math.atan2(-(tx - at.x), -(tz - at.z)) - p.car.heading();
      err = Math.atan2(Math.sin(err), Math.cos(err));
      pulled = along > 230;
      g.setInput({ forward: pulled ? 0 : 1, right: pulled ? 0 : -Math.max(-1, Math.min(1, err * 4)), handbrake: pulled });
      g.advance(0.1);
      const s = g.sounds();
      if (!pulled) {
        if (out.gears[out.gears.length - 1] !== s.engine.gear) out.gears.push(s.engine.gear);
        out.topRpm = Math.max(out.topRpm, s.engine.rpm);
        out.tyre = Math.max(out.tyre, s.tyres.tyre_asphalt ?? 0);
        out.kmh = Math.max(out.kmh, p.car.forwardSpeed() * 3.6);
        out.skidWhileRolling = Math.max(out.skidWhileRolling, i > 30 ? s.skid : 0);
      } else out.skid = Math.max(out.skid, s.skid);
      if (pulled && p.car.forwardSpeed() < 0.5) break;
    }
    g.setInput({ forward: 0, right: 0 });
    g.advance(0.5);
    out.handbrake = (g.sounds().counts.handbrake ?? 0) - start;
    return out;
  });
  console.log('flat out', JSON.stringify(run));
  expect(run.kmh).toBeGreaterThan(90);
  expect(run.gears.slice(0, 3), 'up through the gears, one after another').toEqual([1, 2, 3]);
  expect(run.topRpm).toBeGreaterThan(3200);
  expect(run.topRpm).toBeLessThanOrEqual(4500);
  expect(run.tyre, 'tyres on asphalt at speed').toBeGreaterThan(0.8);
  expect(run.skidWhileRolling, 'no squeal driving straight').toBeLessThan(0.05);
  expect(run.skid, 'the handbrake at speed squeals').toBeGreaterThan(0.6);
  expect(run.handbrake, 'the lever is heard').toBe(1);
  s = await sounds(page);
  expect(s.skid, 'and is quiet again at rest').toBe(0);

  // ---- the horn is that of the car's class
  before = s.counts;
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.press('horn');
    g.advance(0.2);
  });
  s = await sounds(page);
  expect((s.counts.horn ?? 0) - (before.horn ?? 0)).toBe(1);
  expect(s.played).toContain('horn_twin'); // the estate's

  // ---- getting out: the engine stops
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.exitVehicle();
    g.advance(0.5);
  });
  s = await sounds(page);
  expect(s.engine).toBeNull();
  expect(s.tyres).toEqual({});
  expect(s.played).toContain('engine_large_petrol_stop');
  expect(s.failed).toEqual([]);
  expect(errors).toEqual([]);
});

test('every class of vehicle sounds its own horn', async ({ page }) => {
  const errors = await open(page, '/');
  await expect.poll(async () => (await advance(page, 0.1), (await sounds(page)).decoded), { timeout: 90_000 }).toBeGreaterThan(110);
  const heard = await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.enterVehicle(true);
    g.placeCar(555.1, -23.1, 314);
    const out: Record<string, string[]> = {};
    for (const kind of ['mini_retro', 'estate', 'saloon_v8', 'suv_turbo', 'gt_track', 'muscle_v8', 'motorbike', 'van', 'bus', 'lorry']) {
      g.player.swapCar(kind);
      g.advance(1);
      const before = g.sounds().counts.horn ?? 0;
      g.press('horn');
      g.advance(0.1);
      const s = g.sounds();
      const last = s.played.filter((id: string) => id.startsWith('horn_')).pop();
      out[kind] = [`${(s.counts.horn ?? 0) - before}`, last];
    }
    return out;
  });
  console.log('horns', JSON.stringify(heard));
  expect(heard).toEqual({
    mini_retro: ['1', 'horn_thin'], estate: ['1', 'horn_twin'], saloon_v8: ['1', 'horn_full'], suv_turbo: ['1', 'horn_deep'], gt_track: ['1', 'horn_sharp'],
    muscle_v8: ['1', 'horn_chord'], motorbike: ['1', 'horn_single'], van: ['1', 'horn_van'], bus: ['1', 'horn_coach'], lorry: ['1', 'horn_air'],
  });
  expect((await sounds(page)).failed).toEqual([]);
  expect(errors).toEqual([]);
});

test('world sounds are off with the switch off', async ({ page }) => {
  const errors = await open(page, '/?off=worldSounds');
  expect(await sounds(page)).toBeNull();
  await page.evaluate(() => {
    const g = (window as any).__game;
    g.player.enterVehicle(true);
    g.advance(0.5);
    g.press('horn'); // the old two-tone horn
    g.advance(0.5);
  });
  expect(errors).toEqual([]);
});
