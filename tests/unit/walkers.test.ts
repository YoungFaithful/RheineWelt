// The walkers in the real town, without pictures: real map, houses, trees, kerbs, clips and car.
import { appendFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGET } from '../../src/people/mix';
import { onCarriageway, pointOnWay, reversed, trackFinder } from '../../src/people/ways';
import { Car, frameOf } from '../../src/player/car';
import { FIXED_DT } from '../../src/player/physics';
import { PROFILES } from '../../src/player/profiles';
import { MORE_PROFILES } from '../../src/vehicles/profiles';
import { rng } from './helpers';
import { makeTown, noTown, populate, type Town } from './people-helper';

let town: Town;
/** Within 1.5 m of the middle of a track: narrower than what ways keep away from, whose edge they may follow. */
let onRails: (x: number, z: number) => boolean;
const realNow = performance.now.bind(performance);
beforeEach((ctx) => ctx.skip(!!noTown, noTown || ''));
beforeAll(async () => {
  if (noTown) return;
  // the same people every time: chance from a seed, and a clock that only counts the questions, because
  // ways are planned for so many milliseconds per picture and a busy machine would get other ones
  let asked = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (asked += 0.05));
  vi.spyOn(Math, 'random').mockImplementation(rng(Number(process.env.WALKERS_SEED ?? 5)));
  town = await makeTown();
  onRails = trackFinder(town.data.flatMap((d) => d.rails ?? []), 1.5);
}, 60_000);

/** Numbers for the hand-over: WALKERS_LOG=<file> */
const note = (what: string, value: unknown): void => {
  if (process.env.WALKERS_LOG) appendFileSync(process.env.WALKERS_LOG, `${what}: ${JSON.stringify(value, (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v))}\n`);
};

const PLACES = [['Siedlung', 531, -560], ['Schule', 606, -480], ['Schlosspark', 150, -560], ['Bahnhof', 640, -940]] as const;
const STREET = { for: 'car', maxDistance: 9 } as const;

/** Short in the everyday suite; WALKERS_LOG makes it the full two minutes. */
const SECONDS = process.env.WALKERS_LOG ? 120 : 25;

describe('some time in the town', () => {
  it.each(PLACES)('%s: on pavements and paths, in budget, coming and going unseen', async (name, x, z) => {
    const t = populate(town, { x, z });
    const { walkers, camera, me } = t;
    const seen: unknown[] = [];
    const p = new THREE.Vector3();
    walkers.onChange = (what, wx, wy, wz, cut) => {
      if (cut) return;
      p.set(wx, wy + 0.9, wz);
      const d = p.distanceTo(camera.position);
      p.project(camera);
      if (d < walkers.reach && p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) seen.push([what, d, p.x, p.y]);
    };
    t.tick();
    await t.load();
    for (let i = 0; i < 300; i++) t.tick(); // on a busy machine the first moment does not suffice for all
    const kinds: Record<string, number> = {};
    const out = { least: 999, most: 0, wanted: walkers.wanted(), samples: 0, raised: 0, crossing: 0, path: 0, street: 0, track: 0, forbidden: 0, solid: 0, off: 0, gap: 9, leap: 0, went: 0, ms: 0, worst: 0 };
    const before = new Map<number, { x: number; z: number; mode: string }>();
    const trip = new Map<number, number>();
    for (let i = 0; i < SECONDS * 60; i++) {
      me.heading = i / 700; // looks slowly all round
      const from = realNow();
      t.tick();
      const ms = realNow() - from;
      if (i > 0) {
        out.ms += ms / (SECONDS * 60);
        out.worst = Math.max(out.worst, ms);
      }
      for (const w of walkers.list) {
        const b = before.get(w.id);
        if (b) {
          const d = Math.hypot(w.x - b.x, w.z - b.z);
          out.leap = Math.max(out.leap, d * 60);
          trip.set(w.id, (trip.get(w.id) ?? 0) + d);
          b.x = w.x;
          b.z = w.z;
        } else before.set(w.id, { x: w.x, z: w.z, mode: w.mode });
      }
      if (i % 20) continue;
      out.least = Math.min(out.least, walkers.list.length);
      out.most = Math.max(out.most, walkers.list.length);
      for (const w of walkers.list) {
        out.samples++;
        const kind = town.kindAt(w.x, w.z);
        kinds[kind] = (kinds[kind] ?? 0) + 1;
        if (town.forbidden(w.x, w.z)) out.forbidden++;
        if (!w.on.crossing && onRails(w.x, w.z)) out.track++;
        const stand = town.standAt(w.x, w.z)!;
        if (stand - town.field.groundAt(w.x, w.z)! > 0.03) out.raised++;
        else if (w.on.crossing) out.crossing++;
        else if (onCarriageway({ roadSpots: (a, b) => town.net.roadSpots(a, b, STREET) }, w.x, w.z)) out.street++;
        else out.path++;
        if (Math.abs(w.y - stand) > 0.12 && w.on.y - stand < 0.5) out.off++;
        if (!w.solid && w.on.y - stand < 0.5 && !town.free(w.x, w.z, stand)) out.solid++;
        for (const o of walkers.list) if (o.id > w.id && Math.max(o.knot, w.knot) < 6) out.gap = Math.min(out.gap, Math.hypot(o.x - w.x, o.z - w.z));
      }
    }
    out.went = [...trip.values()].filter((d) => d > 12).length;
    t.end();
    note(name, { ...out, ...walkers.counts, kinds, seen: seen.slice(0, 3) });
    expect(out.least).toBeGreaterThan(out.wanted * 0.6);
    expect(out.most).toBeLessThanOrEqual(BUDGET.medium);
    expect(out.forbidden, 'water, houses, railway').toBe(0);
    // a sleeve may brush a post between two points of the way
    expect(out.solid / out.samples, 'in a wall, hedge or post').toBeLessThan(0.002);
    expect(out.street / out.samples, 'on the carriageway').toBeLessThan(0.02);
    expect(out.track / out.samples, 'along the rails').toBeLessThan(0.005);
    expect(out.off / out.samples, 'feet off the ground').toBeLessThan(0.01);
    expect(out.gap, 'through each other').toBeGreaterThan(0.4);
    expect(out.leap, 'm/s').toBeLessThan(5);
    expect(out.went).toBeGreaterThan(out.wanted / 3);
    expect(seen, 'appears or vanishes in the picture').toEqual([]);
  }, 300_000);
});

describe('people who stand about', () => {
  it('at the given places, step aside for a car, come back and go when nobody is wanted', async () => {
    const t = populate(town, { x: 531, z: -560 });
    const { walkers } = t;
    // places on pavements near the player
    const spots: { x: number; z: number; heading: number }[] = [];
    for (let i = 0; spots.length < 6 && i < 4000; i++) {
      const [x, z] = [531 + Math.sin(i) * (6 + i / 100), -560 + Math.cos(i) * (6 + i / 100)];
      const y = town.standAt(x, z);
      if (y !== null && [0, 1, 2, 3, 4, 5, 6, 7].every((k) => town.free(x + Math.sin(k) * 1.8, z + Math.cos(k) * 1.8, y)) && !town.forbidden(x, z) && spots.every((q) => Math.hypot(q.x - x, q.z - z) > 0.9)) spots.push({ x, z, heading: i });
    }
    expect(spots.length).toBe(6);
    walkers.stand('market', spots);
    t.tick();
    await t.load();
    for (let i = 0; i < 300; i++) t.tick();
    const near = (p: { x: number; z: number }): number => Math.min(...walkers.list.map((w) => Math.hypot(w.x - p.x, w.z - p.z)));
    expect(spots.filter((p) => near(p) < 0.4).length).toBe(6);
    expect(walkers.list.length).toBeLessThanOrEqual(walkers.wanted() + 1);
    // a car comes straight at the first one, passes, and is gone
    const p = spots[0]!;
    let aside = 0;
    for (let i = 0; i < 240; i++) {
      walkers.setBoxes([{ x: p.x, z: p.z + 24 - i * 0.2, heading: 0, speed: 12, halfWidth: 0.9, halfLength: 2 }]);
      t.tick();
      aside = Math.max(aside, near(p));
    }
    expect(aside, 'metres aside').toBeGreaterThan(0.8);
    walkers.setBoxes([]);
    for (let i = 0; i < 60 * 12; i++) t.tick();
    expect(near(p), 'back at his place').toBeLessThan(0.4);
    // two of them get into a bus: from now on somebody else moves them, and nobody takes their places
    const gone = walkers.handOver('market', 2);
    expect(gone.map((g) => Math.min(...spots.map((q) => Math.hypot(q.x - g.x, q.z - g.z))) < 0.4)).toEqual([true, true]);
    expect(walkers.list.filter((w) => gone.some((g) => g.figure === w.figure)).length).toBe(0);
    for (let i = 0; i < 300; i++) t.tick();
    expect(walkers.list.filter((w) => w.post).length).toBe(4);
    walkers.standDown('market');
    for (let i = 0; i < 60 * 40; i++) {
      t.me.x += 0.04; // he walks away: nobody vanishes beside him
      t.tick();
    }
    expect(walkers.list.filter((w) => w.post).length).toBe(0);
    t.end();
  }, 300_000);
});

describe('a knot of people on a pavement without width', () => {
  it('five who meet there: each of them gets away', async () => {
    const t = populate(town, { x: 600, z: -960 });
    const { walkers } = t;
    t.tick();
    await t.load();
    for (let n = 0; n < 60 * 20; n++) t.tick();
    // a free way without a road, 20 m of it, and nobody else near
    const base = walkers.list.find((w) => w.mode === 'walk' && !w.post && !w.driver && w.way.length > 45 && !w.way.crossing.some((c) => c > 0));
    expect(base, 'a way to meet on').toBeDefined();
    const way = { ...base!.way, right: new Float32Array(base!.way.n), left: new Float32Array(base!.way.n) };
    const back = reversed(way);
    const five = walkers.list.filter((w) => !w.post && !w.driver).slice(0, 5);
    expect(five.length).toBe(5);
    five.forEach((w, i) => {
      const s = way.length / 2 + (i - 2) * 0.55;
      const mine = i % 2 ? back : way;
      const at = i % 2 ? way.length - s : s;
      const on = pointOnWay(mine, at, 0, { ...base!.on });
      Object.assign(w, { way: mine, s: at, on, lane: 0, d: 0, x: on.x, y: on.y, z: on.z, ax: on.x, az: on.z, idle: 0, knot: 0, stuck: 0, v: 0, mode: 'walk', pair: 0, rest: 999 });
    });
    const from = five.map((w) => ({ x: w.x, z: w.z }));
    const away = five.map(() => Infinity);
    for (let n = 0; n < 60 * 40; n++) {
      t.tick();
      five.forEach((w, i) => {
        if (away[i] === Infinity && (!walkers.list.includes(w) || Math.hypot(w.x - from[i]!.x, w.z - from[i]!.z) > 8)) away[i] = n / 60;
      });
    }
    t.end();
    note('out of the knot after', away);
    expect(Math.max(...away), 'seconds until the last one is 8 m away').toBeLessThan(30);
  }, 120_000);
});

describe('wedged in on the rails', () => {
  it('a bus waits before him and somebody stands behind him: he steps out of the way of both and lets it pass', async () => {
    const t = populate(town, { x: 600, z: -960 });
    const { walkers } = t;
    t.tick();
    await t.load();
    let met = 0;
    for (let n = 0; n < 60 * 240 && met < 6; n++) {
      t.tick();
      const w = walkers.list.find((q) => q.mode === 'walk' && q.v > 0.8 && !q.pair && town.onTrack(q.x, q.z) && town.onTrack(q.x + q.on.dx * 0.5, q.z + q.on.dz * 0.5));
      if (!w) continue;
      met++;
      // the bus looks at him, its front 1 m away
      const heading = Math.atan2(w.on.dx, w.on.dz);
      const bus = { x: w.x + w.on.dx * 7, z: w.z + w.on.dz * 7, heading, speed: 0, halfWidth: 1.27, halfLength: 6 };
      const other = { x: w.x - w.on.dx * 0.55, z: w.z - w.on.dz * 0.55, y: w.y, radius: 0.3 };
      walkers.setBoxes([bus]);
      walkers.setOthers([other]);
      let free = Infinity;
      for (let i = 0; i < 60 * 12 && free === Infinity; i++) {
        t.tick();
        const side = Math.abs((w.x - bus.x) * w.on.dz - (w.z - bus.z) * w.on.dx);
        if (side > 1.27 + 0.6) free = i / 60;
      }
      expect(free, `seconds at ${w.x.toFixed(1)}, ${w.z.toFixed(1)}`).toBeLessThan(10);
      for (let i = 0; i < 60 * 3; i++) t.tick();
      expect(Math.abs((w.x - bus.x) * w.on.dz - (w.z - bus.z) * w.on.dx), 'does not go straight back before the bus').toBeGreaterThan(1.27 + 0.3);
      walkers.setBoxes([]);
      walkers.setOthers([]);
      for (let i = 0; i < 600; i++) t.tick();
    }
    t.end();
    expect(met).toBeGreaterThan(2);
  }, 300_000);
});

describe('the player on foot', () => {
  it('walks at people: they step aside, look at him, and never stand in him', async () => {
    const t = populate(town, { x: 606, z: -480 });
    const { walkers, me } = t;
    t.tick();
    await t.load();
    const out = { met: 0, close: 9, looks: 0 };
    const known = new Set<number>();
    for (let n = 0; n < 12; n++) {
      const w = walkers.list.find((q) => !known.has(q.id) && Math.hypot(q.x - me.x, q.z - me.z) < 45 && q.mode === 'walk' && !q.on.crossing && q.v > 0.8 && q.s < q.way.length - 15);
      if (!w) {
        for (let i = 0; i < 600; i++) t.tick(); // others will come along
        continue;
      }
      known.add(w.id);
      // comes towards him in the middle of his own line
      me.x = w.x + w.on.dx * 7 - w.on.dz * 0.1;
      me.z = w.z + w.on.dz * 7 + w.on.dx * 0.1;
      out.met++;
      let looked = false;
      for (let i = 0; i < 60 * 7; i++) {
        const d = Math.hypot(w.x - me.x, w.z - me.z);
        const ahead = (me.x - w.x) * w.on.dx + (me.z - w.z) * w.on.dz;
        if (i < 240 && ahead > -1) {
          me.x -= (w.on.dx * 1.3) / 60;
          me.z -= (w.on.dz * 1.3) / 60;
        }
        me.y = town.standAt(me.x, me.z) ?? me.y;
        t.tick();
        out.close = Math.min(out.close, d);
        if (w.looked !== 0) looked = true;
      }
      if (looked) out.looks++;
    }
    t.end();
    note('on foot', out);
    expect(out.met).toBeGreaterThan(2);
    expect(out.close).toBeGreaterThan(0.45);
    expect(out.looks / out.met).toBeGreaterThan(0.6);
  }, 120_000);
});

describe('a car driven at people', () => {
  it.each([['car', 30], ['car', 60], ['lorry', 40]] as const)('%s at %i km/h: nobody is run over, sunk or pushed into a wall', async (what, kmh) => {
    const profile = what === 'lorry' ? MORE_PROFILES.lorry : PROFILES.estate;
    const half = frameOf(profile).half;
    const v = kmh / 3.6;
    const out = { runs: 0, closest: 9, inside: 0, sunk: 0, wall: 0, up: 1, high: 0, jumps: 0, falls: 0, trapped: 0, shoved: 0, risen: 0 };
    for (const [, x, z] of process.env.WALKERS_LOG ? PLACES : PLACES.slice(0, 2)) {
      const t = populate(town, { x, z });
      const { walkers } = t;
      t.tick();
      await t.load();
      for (let n = 0; n < 6; n++) {
        const back = v * 2.4 + 4;
        const w = walkers.list.find((q) => {
          if (q.mode !== 'walk' || q.s < 3) return false;
          for (let m = 0; m <= back; m += 1.5) {
            const [cx, cz] = [q.x - q.on.dx * m, q.z - q.on.dz * m];
            const g = town.field.groundAt(cx, cz);
            if (g === null || Math.abs(g - town.field.groundAt(q.x, q.z)!) > 1.2 || !town.physics.boxFits(cx, g + 0.85, cz, { x: half.x + 0.2, y: 0.4, z: 1.2 }, { x: 0, y: Math.sin(Math.atan2(-q.on.dx, -q.on.dz) / 2), z: 0, w: Math.cos(Math.atan2(-q.on.dx, -q.on.dz) / 2) })) return false;
          }
          return true;
        });
        if (!w) {
          for (let i = 0; i < 300; i++) t.tick(); // others will come along
          continue;
        }
        const h = Math.atan2(-w.on.dx, -w.on.dz);
        const car = t.drive(w.x - w.on.dx * back, w.z - w.on.dz * back, h, profile);
        car.body.setLinvel({ x: w.on.dx * v, y: 0, z: w.on.dz * v }, true);
        out.runs++;
        const at = new Map<number, { x: number; z: number }>();
        for (let i = 0; i < 60 * 9; i++) {
          const c = car.position();
          const err = Math.atan2(-(w.x - c.x), -(w.z - c.z)) - car.heading();
          const e = Math.atan2(Math.sin(err), Math.cos(err));
          const chase = i < 60 * 5; // then the driver stops and everybody gets up
          for (let k = 0; k < 2; k++) {
            car.fixedUpdate(chase ? { throttle: car.speed() < v ? 1 : 0, steer: Math.abs(e) < 1 ? Math.max(-1, Math.min(1, e * 3)) : 0, handbrake: false } : { throttle: 0, steer: 0, handbrake: true }, FIXED_DT);
            town.physics.step();
            car.afterStep(FIXED_DT);
          }
          t.tick();
          const b = car.position();
          const hb = car.heading();
          // banks and ditches can tip a car; people must not
          if (walkers.list.some((q) => q.solid && Math.hypot(q.x - b.x, q.z - b.z) < 5)) {
            if (car.upY() < 0.6 && out.up >= 0.6) note('tips', { x: b.x, z: b.z, v: car.speed(), i, y: b.y - town.field.groundAt(b.x, b.z)!, who: walkers.list.filter((q) => q.solid).map((q) => [q.mode, Math.hypot(q.x - b.x, q.z - b.z)]) });
            out.up = Math.min(out.up, car.upY());
          }
          out.high = Math.max(out.high, b.y - (town.standAt(b.x, b.z) ?? b.y));
          for (const q of walkers.list) {
            const [ox, oz] = [q.x - b.x, q.z - b.z];
            if (Math.abs(ox) > 9 || Math.abs(oz) > 9) {
              at.delete(q.id);
              continue;
            }
            const gap = Math.max(Math.abs(ox * Math.sin(hb) + oz * Math.cos(hb)) - half.z, Math.abs(ox * Math.cos(hb) - oz * Math.sin(hb)) - half.x);
            out.closest = Math.min(out.closest, gap);
            if (gap < 0) out.inside++;
            if (q.y < town.standAt(q.x, q.z)! - 0.15) out.sunk++;
            // (the box round somebody lying beside him is no wall)
            const deck = q.on.y - (town.standAt(q.on.x, q.on.z) ?? q.on.y) > 0.5;
            if (!deck && !walkers.list.some((o) => o.solid && Math.hypot(o.x - q.x, o.z - q.z) < 2) && !town.free(q.x, q.z, town.standAt(q.x, q.z)!)) {
              out.wall++;
              note('wall', { id: q.id, mode: q.mode, x: q.x, z: q.z, d: q.d, gap, i, lying: walkers.list.filter((o) => o.solid).map((o) => Math.hypot(o.x - q.x, o.z - q.z)) });
            }
            const last = at.get(q.id);
            if (last) out.shoved = Math.max(out.shoved, Math.hypot(q.x - last.x, q.z - last.z)); // metres in one picture
            if (last) Object.assign(last, { x: q.x, z: q.z });
            else at.set(q.id, { x: q.x, z: q.z });
          }
        }
        for (const q of walkers.list) if (q.mode === 'down') out.risen++;
        t.leaveCar();
      }
      out.jumps += walkers.counts.jumps;
      out.falls += walkers.counts.falls;
      out.trapped += walkers.counts.trapped;
      t.end();
    }
    note(`${what} ${kmh} km/h`, out);
    expect(out.runs).toBeGreaterThan(what === 'lorry' ? 2 : 5);
    expect(out.jumps).toBeGreaterThan(what === 'lorry' ? 1 : 4);
    expect(out.inside, 'in the car').toBe(0);
    expect(out.sunk, 'in the ground').toBe(0);
    expect(out.wall, 'in a wall').toBe(0);
    // out.up is only noted: banks and ditches tip cars too; the box itself is tried on flat ground below
  }, 300_000);
});

describe('the box that keeps a car off somebody', () => {
  it('stops cars and lorries from every side without throwing or tipping them', () => {
    // the long gravel square east of the palace: flat and empty
    const at = { x: 260, z: -893 };
    const y = town.field.groundAt(at.x, at.z)!;
    const out = { up: 1, high: 0, runs: 0 };
    for (const profile of [PROFILES.estate, MORE_PROFILES.lorry]) {
      const { rideHeight } = frameOf(profile);
      for (const [hx, hz] of [[0.28, 0.28], [0.4, 1]] as const) {
        for (const kmh of [30, 60, 100]) {
          for (const aside of [0, 0.6, 1.1]) {
            for (const turn of [0, 0.8, Math.PI / 2]) {
              town.physics.addObstacles('trial', [{ x: at.x, z: at.z + aside, y0: y - 0.3, y1: y + 1.6, hx, hz, rotation: turn }]);
              const car = new Car(town.physics, town.field.groundAt, at.x - 14, at.z, -Math.PI / 2, profile);
              car.body.setLinvel({ x: kmh / 3.6, y: 0, z: 0 }, true);
              for (let i = 0; i < 240; i++) {
                car.fixedUpdate({ throttle: 1, steer: 0, handbrake: false }, FIXED_DT);
                town.physics.step();
                car.afterStep(FIXED_DT);
                const p = car.position();
                const tips = car.upY() < out.up - 0.05;
                out.up = Math.min(out.up, car.upY());
                out.high = Math.max(out.high, p.y - rideHeight - town.field.groundAt(p.x, p.z)!);
                if (tips) note('box tips', { car: profile.id, hx, kmh, aside, turn, up: car.upY(), i });
              }
              out.runs++;
              town.physics.world.removeVehicleController(car.vehicle);
              town.physics.world.removeRigidBody(car.body);
            }
          }
        }
      }
    }
    town.physics.addObstacles('trial', []);
    note('box', out);
    expect(out.up).toBeGreaterThan(0.75);
    expect(out.high).toBeLessThan(0.8);
  }, 120_000);
});

describe('in the rain', () => {
  it('everybody walks faster by the factor of the weather, nobody runs, and a driver who flees is no faster for it', async () => {
    const t = populate(town, { x: 531, z: -560 });
    const { walkers } = t;
    t.tick();
    await t.load();
    /** Fastest speed of each on his way, as a share of his own dry pace. */
    const pace = (hurry: number): { mean: number; ran: number } => {
      walkers.setDay(15.5, hurry);
      for (let i = 0; i < 120; i++) t.tick();
      const best = new Map<number, number>();
      let ran = 0;
      for (let i = 0; i < 600; i++) {
        t.tick();
        for (const w of walkers.list) {
          if (w.mode !== 'walk' || w.driver) continue;
          best.set(w.id, Math.max(best.get(w.id) ?? 0, w.v / w.pace));
          if (w.figure.gait === 'run') ran++;
        }
      }
      return { mean: [...best.values()].reduce((a, b) => a + b, 0) / best.size, ran };
    };
    const [dry, wet] = [pace(1), pace(1.18)];
    expect(wet.mean / dry.mean).toBeGreaterThan(1.1);
    expect(wet.mean / dry.mean).toBeLessThan(1.3);
    expect(wet.ran).toBe(0);

    const w = walkers.list.find((q) => q.mode === 'walk' && !q.driver)!;
    w.driver = { phase: 'going', runs: true, walks: false, pace: w.pace, left: 40, plan: null, tries: 0, side: 1 };
    w.pace = w.figure.natural.run;
    let most = 0;
    for (let i = 0; i < 180 && w.driver?.phase === 'going'; i++) {
      t.tick();
      if (w.mode === 'walk' || w.mode === 'back') most = Math.max(most, w.v);
    }
    expect(most).toBeGreaterThan(w.figure.natural.walk * 1.3);
    expect(most).toBeLessThanOrEqual(w.figure.natural.run * 1.001);
    t.end();
  }, 300_000);
});
