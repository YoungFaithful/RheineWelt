// The downhill trail: what a ride is worth, the shape of the track, the strip without trees, and how the rider turns in the air.
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import spec from '@region/content/trail/gerresheim.json';
import { clearTrail } from '../../src/game/trail';
import { Course, extent, liftAt, type TrailSpec } from '../../src/game/trail/course';
import { clock, keep, landing, readOwn, RULES, table, Tally } from '../../src/game/trail/rules';
import { Rider } from '../../src/game/trail/rider';
import { setSwitch } from '../../src/core/switches';
import { FIXED_DT, G_ALL, G_GROUND, G_KERB, groups, initPhysics, Physics, RAPIER } from '../../src/player/physics';
import { kindOf } from '../../src/vehicles/kinds';
import type { TwoWheeler } from '../../src/vehicles/two-wheeler';
import { Water } from '../../src/vehicles/water';
import { HeightField } from '../../src/world/heightgrid';
import { BOUNDS } from './vehicles/ground';
import { clearStrip, forgetClearings, isCleared } from '../../src/world/clearings';
import { parseTrees } from '../../src/world/layers';

const TRAIL = spec as unknown as TrailSpec & typeof spec;
/** A slope that falls 1 in 10 to the west, with a wave in it. */
const slope = (x: number, z: number): number => 60 + x / 10 + Math.sin(z / 9) * 0.6;

describe('points', () => {
  it('counts air time, more when clean, and more in a chain', () => {
    const t = new Tally();
    expect(t.land(1, 'rough')!.points).toBe(100);
    expect(t.land(1, 'clean')!.points).toBe(Math.round(100 * 1.25 * RULES.clean));
    expect(t.factor).toBe(1.5);
    for (let i = 0; i < 20; i++) t.land(0.5, 'rough');
    expect(t.factor).toBe(RULES.most);
  });
  it('gives nothing for a fall or a hop; a fall or a stop ends the chain', () => {
    const t = new Tally();
    expect(t.land(0.1, 'clean')).toBeNull();
    t.land(1, 'clean');
    expect(t.land(2, 'fall')!.points).toBe(0);
    expect([t.chain, t.falls, t.points]).toEqual([0, 1, 150]);
    t.land(1, 'clean');
    t.step(1, 5);
    expect(t.chain).toBe(1);
    t.step(1, 0.5);
    expect(t.chain).toBe(0);
  });
  it('tells a crooked landing from a straight one', () => {
    expect([landing(0.1, 0), landing(-0.5, 0), landing(0, 0.4), landing(1, 0), landing(0, -1)]).toEqual(['clean', 'rough', 'rough', 'fall', 'fall']);
  });
  it('keeps the best rides and puts them among the locals', () => {
    let own: { points: number; time: number }[] = [];
    for (const points of [10, 5000, 700, 800, 900, 1000]) own = keep(own, { points, time: 80 });
    expect(own.map((o) => o.points)).toEqual([5000, 1000, 900, 800, 700]);
    expect(table(TRAIL.locals, own, 'Du')[0]).toMatchObject({ name: 'Du', mine: true, points: 5000 });
    expect(readOwn({ own: [{ points: 5, time: 1 }, { points: 'x', time: 1 }, null] })).toEqual([{ points: 5, time: 1 }]);
    expect(readOwn(null)).toEqual([]);
    expect(clock(61.24)).toBe('1:01,2');
  });
});

describe('the track', () => {
  const course = new Course(TRAIL, slope);
  it('is some hundreds of metres long and its parts do not run into each other', () => {
    expect(course.length).toBeGreaterThan(450);
    const parts = TRAIL.features.map(extent);
    for (let i = 1; i < parts.length; i++) expect(parts[i]![0], `part ${i}`).toBeGreaterThanOrEqual(parts[i - 1]![1]);
    expect(parts[parts.length - 1]![1]).toBeLessThan(course.length - 6);
  });
  it('lies above the ground everywhere: the terrain cannot be dug', () => {
    for (const t of course.stations) for (const u of [-1, -0.5, 0, 0.5, 1]) {
      const [x, y, z] = course.point(t, u);
      expect(y - slope(x, z), `at ${t.s}, ${u}`).toBeGreaterThan(0);
    }
  });
  it('can be rolled over slowly: nothing rises like a wall', () => {
    for (const f of TRAIL.features) {
      const [from, to] = extent(f);
      if (f.kind === 'tower') continue; // one starts on it
      for (let s = from; s < to; s += 0.1) expect(liftAt(f, s + 0.1) - liftAt(f, s), `${f.kind} at ${s.toFixed(1)}`).toBeLessThan(0.12);
    }
  });
  it('banks the outer side of a bend', () => {
    for (const t of course.stations) if (t.tilt > 0.1) expect(course.height(t, t.outer)).toBeGreaterThan(course.height(t, t.outer === 1 ? -1 : 1));
  });
  it('is solid in one piece, seen from above', () => {
    const { vertices: v, indices } = course.solid(slope);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
      const up = (v[b + 2]! - v[a + 2]!) * (v[c]! - v[a]!) - (v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!);
      expect(up).toBeGreaterThan(-0.02);
    }
  });
});

describe('clearings', () => {
  afterEach(forgetClearings);
  it('keeps trees off the line only', () => {
    expect(isCleared({ x: 5, z: 0 })).toBe(false);
    clearStrip([[0, 0], [10, 0], [10, 10]], 2);
    expect([isCleared({ x: 5, z: 1.5 }), isCleared({ x: 5, z: 2.5 }), isCleared({ x: 11, z: 9 }), isCleared({ x: 40, z: 0 })]).toEqual([true, false, true, false]);
  });
});

// the real slope: only where the larger world is linked in
const HEIGHTS = ['0_-20', '0_-21'].map((t) => new URL(`../../public/world-full/tiles/${t}/height.bin`, import.meta.url));
const TREES = HEIGHTS.map((f) => new URL('trees.bin', f));

describe.skipIf(!TREES.every((f) => existsSync(f)))('the trees of the real wood', () => {
  afterEach(() => {
    forgetClearings();
    setSwitch('trail', false);
  });
  it('hang no crown over the line where he flies', () => {
    setSwitch('trail', true);
    clearTrail();
    const course = new Course(TRAIL, slope);
    const flights = TRAIL.features.filter((f) => f.kind === 'table' || f.kind === 'double').map(extent);
    const over: string[] = [];
    TREES.forEach((f, i) => {
      const b = readFileSync(f);
      for (const t of parseTrees(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 0, -10000 - i * 500)) {
        if (isCleared(t)) continue;
        for (const p of course.stations) {
          if (flights.some(([from, to]) => p.s >= from && p.s <= to) && Math.hypot(p.x - t.x, p.z - t.z) < t.r) over.push(`${p.s.toFixed(0)} m: ${t.x}, ${t.z}`);
        }
      }
    });
    expect(over).toEqual([]);
  });
});

describe.skipIf(!HEIGHTS.every((f) => existsSync(f)))('a ride on the real slope', () => {
  beforeAll(initPhysics);

  /** Pedals all the way; `air` = what he does with the weight and the bars in the air. */
  function ride(o: { nose?: number; bars?: number; grip?: number; stick?: number }): { tally: Tally; done: boolean; at: number } {
    const field = new HeightField();
    const physics = new Physics();
    HEIGHTS.forEach((f, i) => {
      const b = readFileSync(f);
      const t = { id: `t${i}`, x0: 0, z0: -10000 - i * 500, size: 500, samples: 251, heights: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), buildingVertices: null, buildingIndices: null };
      field.add(t);
      physics.addTile(t);
    });
    const course = new Course(TRAIL, field.groundAt);
    physics.openTile('trail');
    physics.addMesh('trail', { ...course.solid(field.groundAt), kind: 'kerb' });
    physics.refreshQueries();
    const standAt = (x: number, z: number, from = 200): number | null => {
      const hit = physics.world.castRay(new RAPIER.Ray({ x, y: from, z }, { x: 0, y: -1, z: 0 }), 300, true, undefined, groups(G_ALL, G_GROUND | G_KERB));
      return hit ? from - hit.timeOfImpact : null;
    };
    const water = new Water([]);
    const s = course.at(3);
    const bike = kindOf('bmx').make({ physics, groundAt: standAt, water: () => water, bounds: () => BOUNDS }, s.x, s.z, Math.atan2(-s.dx, -s.dz)) as TwoWheeler;
    bike.gripAt = () => o.grip ?? 1;
    const rider = new Rider(bike, course, standAt, 3);
    if (o.stick !== undefined) rider.stick = () => o.stick!;
    const tally = new Tally();
    for (let t = 0; t < 90; t += FIXED_DT) {
      const up = rider.aloft > 0.1;
      if (t > 1) bike.skill = rider;
      bike.fixedUpdate(t < 1 ? null : { throttle: up ? (o.nose ?? 0) : 1, steer: up ? (o.bars ?? 0) : 0, handbrake: false }, FIXED_DT);
      physics.step();
      bike.afterStep(FIXED_DT);
      if (t < 1) continue;
      tally.step(FIXED_DT, up ? 9 : bike.forwardSpeed());
      const touch = rider.step(FIXED_DT);
      if (touch) tally.land(touch.seconds, touch.verdict);
      if (bike.lying || tally.falls) return { tally, done: false, at: rider.s };
      if (rider.s >= course.length - 6) return { tally, done: true, at: rider.s };
    }
    return { tally, done: false, at: rider.s };
  }

  it('comes down without a fall, dry and in the mud, and gets among the locals', () => {
    for (const grip of [1, 0.72]) {
      const r = ride({ grip });
      console.log(`grip ${grip}: ${r.tally.time.toFixed(1)} s, ${r.tally.jumps} jumps, ${r.tally.air.toFixed(1)} s in the air, ${r.tally.total} points`);
      expect(r.done, `came to ${r.at.toFixed(0)} m, ${r.tally.falls} falls`).toBe(true);
      expect(r.tally.jumps).toBeGreaterThanOrEqual(6);
      expect(r.tally.total).toBeGreaterThan(TRAIL.locals[TRAIL.locals.length - 1]!.points);
      expect(r.tally.total).toBeLessThan(TRAIL.locals[0]!.points);
    }
  }, 60_000);

  it('goes by the stick of a controller in the air, not by the trigger that is still held', () => {
    const [stick, trigger] = [ride({ nose: 1, stick: 0 }), ride({ nose: 1 })];
    expect(stick.done).toBe(true);
    expect(stick.tally.clean).toBeGreaterThanOrEqual(ride({}).tally.clean);
    expect(stick.tally.clean).toBeGreaterThan(trigger.tally.clean);
    expect(ride({ nose: 1, stick: -1 }).done).toBe(false);
  }, 60_000);

  it('forgives who only keeps pedalling, and throws who hangs back or stands across', () => {
    const [on, back, across] = [ride({ nose: 1 }), ride({ nose: -1 }), ride({ bars: 1 })];
    expect(on.done, `came to ${on.at.toFixed(0)} m, ${on.tally.falls} falls`).toBe(true);
    expect(on.tally.clean).toBeLessThan(ride({}).tally.clean);
    expect([back.done, across.done]).toEqual([false, false]);
  }, 60_000);
});
