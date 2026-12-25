// People and moving traffic together in the real town: nobody is ever run over. The game's own
// connection (createTraffic, stepStreet) with map, physics, posts and kerbs; no pictures.
import { appendFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Models } from '../../src/core/models';
import { onCarriageway, trackFinder, type Way } from '../../src/people/ways';
import { Walkers } from '../../src/people/walkers';
import type { Player } from '../../src/player/player';
import { createTraffic, type Traffic } from '../../src/traffic';
import { gapBetween } from '../../src/traffic/bodies';
import { KINDS } from '../../src/traffic/kinds';
import { CORNER, Path } from '../../src/traffic/lanes';
import railData from '@region/content/traffic/rails/lines.json';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { LOW, NEW, OLD, Train } from '../../src/traffic/rails/train';
import { Vehicle, boxDistance, type Body } from '../../src/traffic/sim';
import { Crew } from '../../src/game/blaulicht/crew';
import type { Patrol } from '../../src/traffic/taken';
import { stepStreet, type Street as Streets } from '../../src/traffic/street';
import { createCyclists, type Cyclists } from '../../src/cyclists';
import type { Events } from '../../src/core/events';
import { createSignals, type SignalLights } from '../../src/signals';
import type { World } from '../../src/world/world';
import { kindOfModel } from '../../src/player/parked';
import { isKind } from '../../src/vehicles/kinds';
import { rng } from './helpers';
import { makeTown, noTown, populate, type Town } from './people-helper';

let town: Town;
beforeEach((ctx) => ctx.skip(!!noTown, noTown || ''));
beforeAll(async () => {
  if (noTown) return;
  let asked = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (asked += 0.05));
  vi.spyOn(Math, 'random').mockImplementation(rng(Number(process.env.WALKERS_SEED ?? 5)));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  town = await makeTown();
}, 60_000);

const LOG = process.env.WALKERS_LOG;
const note = (what: string, value: unknown): void => {
  if (LOG) appendFileSync(LOG, `${what}: ${JSON.stringify(value, (_, v) => (typeof v === 'number' ? +v.toFixed(3) : v))}\n`);
};

/** Where cars drove through people on playable-26. */
const PLACES = [['Schule', 609, -285], ['Hauptstrasse', 370, -816], ['Allee', 612, -504]] as const;
/** Nearer to the middle of a person than this is an overlap (his body is 0.3 m, less a rounding error). */
const TOUCH = 0.28;

/** Metres from somebody to the nearest piece of a vehicle on his level. */
const apart = (v: Vehicle, w: { x: number; y: number; z: number }): number => Math.min(...v.boxes().filter((b) => Math.abs(w.y - b.y) <= 2.5).map((b) => boxDistance(b, w.x, w.z)));

function street(at: { x: number; z: number }, all = false, rails = false) {
  const t = populate(town, at);
  /** Cars taken out of the traffic, standing where they were. */
  const stolen: (Body & { y: number })[] = [];
  const player = { physics: town.physics, roadNetwork: town.net, mode: 'foot', car: null, flying: false, getPosition: () => t.me, cars: () => stolen.map((b) => ({ car: { position: () => b, heading: () => b.heading, forwardSpeed: () => b.speed, frame: { half: { x: b.halfWidth, z: b.halfLength } } } })), addObstacles: () => {} } as unknown as Player;
  const world = { bounds: town.manifest.bounds, standAt: town.standAt, roughStandAt: town.standAt, roadLiftAt: () => 0, mapTiles: town.data, isLoaded: (x: number, z: number) => town.standAt(x, z) !== null, surfaceAt: () => 0 } as unknown as World;
  const models = { vehicleLevels: async () => null } as unknown as Models;
  const signals: SignalLights | null = all ? createSignals({ scene: t.scene, world, player }) : null;
  const traffic = createTraffic({ scene: t.scene, camera: t.camera, world, player, models, quality: () => 'medium', rails, lights: signals?.plan ?? null });
  let cyclists: Cyclists | null = null;
  if (signals) {
    const { plan } = signals;
    t.walkers.setLights((x, z, dx, dz) => plan.walkAcross(x, z, dx, dz));
    cyclists = createCyclists({ scene: t.scene, camera: t.camera, world, player, models, events: { on: () => () => {}, emit: () => {} } as unknown as Events, traffic, quality: () => 'medium', sounds: () => null });
  }
  traffic.setPeople((x, z, r) => [...t.walkers.near(x, z, r), ...(cyclists?.near(x, z, r) ?? [])]);
  const taken: unknown[] = [];
  /** The police, if a test has some. */
  let police: Patrol | null = null;
  traffic.link({ events: { on: () => () => {}, emit: (type: string, e: unknown) => type === 'street.taken' && taken.push(e) } as unknown as Events, walkers: () => t.walkers, riders: () => cyclists, patrol: () => police });
  (t.walkers as unknown as { ctx: { cars(): Body[] } }).ctx.cars = () => stolen;
  const before = new Map<number, { x: number; z: number }>();
  const seen = { overlaps: [] as unknown[], nearest: 9, fastest: 0, leap: 0, hard: 0 };
  // who rolls backwards, by where he was: more than twice in two minutes is shuffling
  const place = new Map<Vehicle, { s: number; went: number; times: number[] }>();
  const reversing = { times: 0, again: 0, soon: 0, buses: 0 };
  let clock = 0;
  const watchBack = (dt: number): void => {
    clock += dt;
    for (const v of traffic.sim.vehicles) {
      const p = place.get(v) ?? { s: v.s, went: 0, times: [] };
      if (v.s < p.s - 1e-6 && v.s > p.s - 1) {
        if (!p.went) {
          reversing.times++;
          if (clock - (p.times.at(-1) ?? -Infinity) < 19) reversing.soon++;
          p.times = [...p.times.filter((t) => clock - t < 120), clock];
          if (p.times.length > 2) reversing.again++;
          if (v.service) reversing.buses++;
        }
        p.went = 1;
      } else if (v.s > p.s) p.went = 0;
      p.s = v.s;
      place.set(v, p);
    }
  };
  return {
    ...t, traffic, signals, cyclists, seen, stolen, taken, reversing,
    setPolice: (p: Patrol): void => void (police = p),
    step(dt = 1 / 60): void {
      t.look();
      const speeds = new Map(traffic.sim.vehicles.map((v) => [v.id, v.v]));
      stepStreet(dt, t.me, { walkers: t.walkers, signals, traffic, cyclists, patrol: police && 'setPeople' in police ? (police as unknown as Streets['patrol']) : null });
      watchBack(dt);
      for (const v of traffic.sim.vehicles) {
        seen.fastest = Math.max(seen.fastest, v.v);
        if ((speeds.get(v.id) ?? 0) - v.v > 12 * dt) seen.hard++;
        const far = v.kind.length + 6;
        for (const w of t.walkers.list) {
          if (Math.abs(w.x - v.x) > far || Math.abs(w.z - v.z) > far) continue;
          const d = apart(v, w);
          seen.nearest = Math.min(seen.nearest, d);
          if (d < TOUCH) seen.overlaps.push([v.kind.id, v.v, w.mode, w.x, w.z, d]);
        }
      }
      for (const w of t.walkers.list) {
        const b = before.get(w.id);
        const v = b ? Math.hypot(w.x - b.x, w.z - b.z) / dt : 0;
        // getting up ends with a third of a metre at once, as the clip has it
        if (w.mode !== 'startled') seen.leap = Math.max(seen.leap, v);
        before.set(w.id, { x: w.x, z: w.z });
      }
    },
    close(): void {
      note('reversing', reversing);
      expect([reversing.again, reversing.soon, reversing.buses], 'nobody shuffles to and fro').toEqual([0, 0, 0]);
      traffic.sim.clear();
      traffic.bodies.dispose();
      t.end();
    },
  };
}
type Street = ReturnType<typeof street>;

/** Straight over the lane, looking neither left nor right. */
function straightOver(x: number, z: number, dx: number, dz: number, half: number): Way {
  const n = Math.round(half * 2) + 1;
  const f = (get: (k: number) => number): Float32Array => Float32Array.from({ length: n }, (_, i) => get(i - half));
  return { n, x: f((k) => x + dx * k), z: f((k) => z + dz * k), y: f((k) => town.standAt(x + dx * k, z + dz * k) ?? 0), s: f((k) => k + half), right: f(() => 0.3), left: f(() => 0.3), crossing: new Uint8Array(n).fill(1), length: n - 1 };
}

/** Tram 701 somewhere on its real track in the town, both ways, all three types. */
let inTown: { line: RailLine; inside: RailPath['points'] }[] | null = null;
function someTram(random: () => number): Train {
  inTown ??= (railData.lines as RailLine[]).slice(0, 2).map((line) => ({ line, inside: new RailPath(line).points.filter((p) => town.standAt(p.x, p.z) !== null) }));
  const { line, inside } = inTown[random() < 0.5 ? 0 : 1]!;
  const path = new RailPath(line);
  const from = inside[Math.floor(random() * inside.length)]!;
  return new Train(line, [LOW, OLD, NEW][Math.floor(random() * 3)]!, path, from.s, { line: '701', stops: [] });
}

/** One car at up to 50 km/h (or a tram at 20 to 50), one person who steps out before it. False: no fit place found. */
function stepOut(s: Street, traffic: Traffic, near: { x: number; z: number }, random: () => number, tram = false): boolean {
  const { sim } = traffic;
  const v = tram ? someTram(random) : someCar(traffic, near, random);
  if (!v) return false;
  const { path } = v;
  const least = tram ? 20 / 3.6 : 5;
  const speed = least + random() * (50 / 3.6 - least);
  const gap = 1 + random() * (random() < 0.5 ? 9 : 34); // half of them too near for any brakes
  const [p, q] = [{ x: 0, z: 0, y: null as number | null }, { x: 0, z: 0, y: null as number | null }];
  const at = v.s + v.nose + gap;
  if (at + 3 > path.length) return false;
  path.at(at, p);
  path.at(at + 0.5, q);
  const len = Math.hypot(q.x - p.x, q.z - p.z);
  if (len < 0.1) return false;
  const side = random() < 0.5 ? 1 : -1;
  const way = straightOver(p.x, p.z, (-(q.z - p.z) / len) * side, ((q.x - p.x) / len) * side, 6);
  for (let i = 0; i < way.n; i++) {
    const y = town.standAt(way.x[i]!, way.z[i]!);
    if (y === null || !town.free(way.x[i]!, way.z[i]!, y) || Math.abs(y - way.y[Math.max(0, i - 1)]!) > 0.4) return false;
  }
  sim.clear();
  const { walkers, me } = s;
  // so that both are at the same place at the same time if nobody does anything, give or take a metre
  const from = way.length / 2 - Math.max(0.5, Math.min(5.5, (1.5 * gap) / speed + random() * 2 - 1));
  // every fourth far from the player, where cars once were blind; every third does not jump, so that the car alone must see to it
  const far = random() < 0.25 ? 130 : 25;
  [me.x, me.z] = [p.x + ((q.x - p.x) / len) * far, p.z + ((q.z - p.z) / len) * far];
  me.y = town.standAt(me.x, me.z) ?? me.y;
  walkers.wanted = () => 0;
  s.look();
  while (walkers.list.length) (walkers as unknown as { leave(i: number, cut: boolean): void }).leave(0, true);
  walkers.update(1 / 60);
  traffic.update(1 / 60); // after a jump of the player it clears the streets: before the car comes, not after
  walkers.wanted = () => 1;
  const w = (walkers as unknown as { add(way: Way, s: number, lane: number, look: string, pace: number, cut: boolean): { figure: unknown } | null }).add(way, from, 0, LOOK, 1 + random() * 0.5, true);
  if (!w) return false;
  (walkers as unknown as { escape(...a: unknown[]): void }).escape = random() < 1 / 3 ? () => {} : ESCAPE;
  v.place(0, town.standAt);
  if ([v, ...sim.vehicles].some((k) => apart(k, walkers.list[0]!) < 0.6)) return false; // nor put into a bus that stands there
  v.v = speed;
  sim.enter(v);
  for (let i = 0; i < 6 * 60; i++) {
    for (const k of path.points) k.speed = speed;
    s.step(i % 50 === 49 ? 0.1 : 1 / 60); // now and then a picture that took long
  }
  if (!sim.vehicles.includes(v)) throw new Error('the car is gone');
  return true;
}
function someCar({ sim, lanes }: Traffic, near: { x: number; z: number }, random: () => number): Vehicle | null {
  const edges = lanes.edges.filter((e) => !e.exit && Math.hypot((e.ax + e.bx) / 2 - near.x, (e.az + e.bz) / 2 - near.z) < 60);
  const e = edges[Math.floor(random() * edges.length)];
  if (!e) return null;
  const kind = KINDS[Math.floor(random() * KINDS.length)]!;
  const path = new Path(e, random() * e.len * 0.8, false, CORNER, lanes.junction);
  sim.plan({ path, s: 0, service: null }, { x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => false });
  return new Vehicle(kind, path, kind.front + kind.rear, null);
}
let LOOK = '';
const ESCAPE = (Walkers.prototype as unknown as { escape(...a: unknown[]): void }).escape;

describe('people and moving cars', () => {
  it.each([...PLACES, ['anywhere', 0, 0], ['Tram 701', 640, -875]] as const)('%s: a hundred people step out before a car at up to 50 km/h (a tram at 20 to 50), none is touched', { timeout: 300_000 }, async (name, x, z) => {
    const s = street(name === 'anywhere' ? { x: 531, z: -560 } : { x, z });
    s.step();
    await s.load();
    LOOK = s.walkers.list[0]!.key.split('/')[0]!;
    // no other traffic in this one
    vi.spyOn(s.traffic.sim, 'fill').mockImplementation(() => {});
    (s.traffic.sim as unknown as { add(): boolean }).add = () => false;
    s.seen.overlaps.length = s.seen.hard = s.seen.leap = 0;
    s.seen.nearest = 9;
    s.seen.fastest = 0;
    const random = rng(11);
    let done = 0;
    /** Nearest approach, trial by trial. */
    const each: number[] = [];
    for (let tries = 0; done < 100 && tries < 4000; tries++) {
      const near = name === 'anywhere' ? { x: town.manifest.bounds.x0 + random() * 1200, z: town.manifest.bounds.z0 + random() * 1200 } : { x, z };
      const all = s.seen.nearest;
      s.seen.nearest = 9;
      if (stepOut(s, s.traffic, near, random, name === 'Tram 701')) {
        done++;
        each.push(s.seen.nearest);
      }
      s.seen.nearest = Math.min(all, s.seen.nearest);
    }
    const close = [0.5, 1, 2, 5].map((m) => each.filter((d) => d < m).length);
    note(`step out, ${name}`, { done, close, overlaps: s.seen.overlaps.length, first: s.seen.overlaps.slice(0, 3), nearest: s.seen.nearest, fastest: s.seen.fastest, leap: s.seen.leap, hard: s.seen.hard, stopped: s.traffic.sim.count.stopped, jumps: s.walkers.counts.jumps, trapped: s.walkers.counts.trapped });
    s.close();
    expect(done).toBe(100);
    expect(close[3], 'trials in which the car got near him; it likes to stand 4 m before somebody').toBeGreaterThan(80);
    expect(s.seen.overlaps.slice(0, 5)).toEqual([]);
  });

  it.each(PLACES)('%s: ordinary life with cars and people, none is touched', { timeout: 300_000 }, async (name, x, z) => {
    const s = street({ x, z });
    s.step();
    await s.load();
    const over = new Map<number, boolean>();
    let crossed = 0;
    let waits = 0;
    for (let i = 0; i < (LOG ? 180 : 40) * 60; i++) {
      s.me.heading = i / 700;
      s.step();
      if (i % 10) continue;
      for (const w of s.walkers.list) {
        const on = onCarriageway(town.net, w.x, w.z);
        if (over.get(w.id) && !on) crossed++;
        over.set(w.id, on);
      }
      for (const v of s.traffic.sim.vehicles) if (v.reason === 'person') waits++;
    }
    note(`ordinary, ${name}`, { crossed, waits, vehicles: s.traffic.sim.vehicles.length, people: s.walkers.list.length, overlaps: s.seen.overlaps.length, first: s.seen.overlaps.slice(0, 3), nearest: s.seen.nearest, fastest: s.seen.fastest, leap: s.seen.leap, hard: s.seen.hard, stopped: s.traffic.sim.count.stopped, ...s.walkers.counts });
    s.close();
    expect(s.traffic.sim.count.made).toBeGreaterThan(5);
    expect(s.seen.overlaps.slice(0, 5)).toEqual([]);
  });

  it('beside the tram track with everything on: none is touched, nobody steps before a tram or stands on the rails', { timeout: 300_000 }, async () => {
    const s = street({ x: 520, z: -960 }, true, true);
    s.step();
    await s.load();
    const { list } = s.walkers;
    const was = new Map<number, boolean>();
    const inTheWay = trackFinder(town.data.flatMap((d) => d.rails ?? []), 1.5);
    const stands = new Map<number, number>();
    const held = new Map<number, number>();
    const out = { trams: new Set<number>(), trains: new Set<number>(), slow: 0, takeable: 0, across: 0, before: [] as unknown[], stood: 0, held: 0, waits: 0, moved: 0 };
    // on until enough people have come to the rails: who goes where is chance
    for (let i = 0; i < (LOG ? 600 : 150) * 60 || (out.across <= 3 && i < 600 * 60); i++) {
      s.me.heading = i / 700;
      s.step();
      const rails = s.traffic.sim.vehicles.filter((v) => v.kind.rail);
      for (const v of rails) {
        (v.kind.rail === 'tram' ? out.trams : out.trains).add(v.id);
        out.moved += v.v / 60;
        if (v.reason === 'person') out.waits++;
        // also where it stands at a stop, everything else about it as with a bus
        if (i % 60 === 0 && v.v < 2) {
          out.slow++;
          if (s.traffic.takeable(v.x, v.z, 60).some((t) => t.id === `traffic ${v.id}`) || s.traffic.take(`traffic ${v.id}`)) out.takeable++;
        }
        held.set(v.id, v.v < 0.1 && v.staying <= 0 && v.reason !== 'signal' ? (held.get(v.id) ?? 0) + 1 / 60 : 0);
        out.held = Math.max(out.held, held.get(v.id)!);
      }
      for (const w of list) {
        const on = town.onTrack(w.x, w.z);
        if (on && was.get(w.id) === false) {
          out.across++;
          // seconds until the front of a tram is where he is
          for (const v of rails) {
            const [f] = v.boxes();
            const [dx, dz] = [w.x - f!.x, w.z - f!.z];
            const ahead = -dx * Math.sin(f!.heading) - dz * Math.cos(f!.heading) - f!.halfLength;
            const side = Math.abs(dx * Math.cos(f!.heading) - dz * Math.sin(f!.heading));
            if (w.mode === 'walk' && Math.abs(f!.y - w.y) < 2.5 && side < 1.6 && ahead > 0 && v.v > 2 && ahead < v.v * 2) out.before.push([v.kind.id, v.v, ahead, w.x, w.z]);
          }
        }
        was.set(w.id, on);
        stands.set(w.id, inTheWay(w.x, w.z) && Math.hypot(w.vx, w.vz) < 0.1 ? (stands.get(w.id) ?? 0) + 1 / 60 : 0);
        out.stood = Math.max(out.stood, stands.get(w.id)!);
      }
    }
    note('beside the track', { ...out, trams: out.trams.size, trains: out.trains.size, overlaps: s.seen.overlaps.length, first: s.seen.overlaps.slice(0, 3), nearest: s.seen.nearest, stopped: s.traffic.sim.count.stopped, ...s.walkers.counts });
    s.close();
    expect(out.trams.size).toBeGreaterThan(1);
    expect(out.moved).toBeGreaterThan(500);
    expect(out.slow, 'looks at a standing tram or train').toBeGreaterThan(10);
    expect(out.takeable, 'trams and trains are never taken').toBe(0);
    expect(s.seen.overlaps.slice(0, 5)).toEqual([]);
    expect(out.across, 'people who crossed the rails').toBeGreaterThan(3);
    expect(out.before).toEqual([]);
    expect(out.stood, 'seconds somebody stood on the rails').toBeLessThan(5);
    expect(out.held, 'seconds a tram stood in the street, but for red lights').toBeLessThan(60);
  });

  it('with cyclists and traffic lights: none is touched, nobody steps out at red, and they do cross at green', { timeout: 300_000 }, async () => {
    const x = 640;
    const z = -875;
    const s = street({ x, z }, true);
    s.step();
    await s.load();
    const { plan } = s.signals!;
    const was = new Map<number, boolean>();
    const out = { atGreen: 0, atRed: 0, without: 0, riders: 0 };
    for (let i = 0; i < (LOG ? 240 : 90) * 60 || (!out.atGreen && i < 600 * 60); i++) {
      s.me.heading = i / 700;
      s.step();
      out.riders = Math.max(out.riders, s.cyclists!.crowd.riders.length);
      for (const w of s.walkers.list) {
        if (was.get(w.id) === false && w.on.crossing && w.mode === 'walk') {
          // the stretch of his way that lies on the road, kerb to kerb
          const on = [...w.way.crossing.keys()].filter((k) => w.way.crossing[k]);
          const first = on.find((k) => w.way.s[k]! >= w.s - 0.05)!;
          let last = first;
          while (w.way.crossing[last + 1]) last++;
          const [a, b] = [Math.max(0, first - 1), Math.min(w.way.n - 1, last + 1)].map((k) => ({ x: w.way.x[k]!, z: w.way.z[k]! })) as [{ x: number; z: number }, { x: number; z: number }];
          const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const ask = (ago: number): boolean | null => {
            plan.now -= ago;
            const may = plan.walkAcross((a.x + b.x) / 2, (a.z + b.z) / 2, (b.x - a.x) / d, (b.z - a.z) / d);
            plan.now += ago;
            return may;
          };
          // it may change while he sets his foot on the road
          const may = ask(0) === false ? ask(1) : ask(0);
          out[may === null ? 'without' : may ? 'atGreen' : 'atRed']++;
        }
        was.set(w.id, w.on.crossing);
      }
    }
    note('with everything', { ...out, overlaps: s.seen.overlaps.length, first: s.seen.overlaps.slice(0, 3), nearest: s.seen.nearest, leap: s.seen.leap, hard: s.seen.hard, stopped: s.traffic.sim.count.stopped, ...s.walkers.counts });
    s.close();
    expect(out.riders).toBeGreaterThan(3);
    expect(s.seen.overlaps.slice(0, 5)).toEqual([]);
    expect(out.atGreen).toBeGreaterThan(0);
    expect(out.atRed).toBe(0);
  });

  it('cars taken out of the traffic: the driver gets out untouched, the queue waits and moves on, no car is lost', { timeout: 600_000 }, async () => {
    const [x, z] = [531, -560];
    const s = street({ x, z }, true);
    s.step();
    await s.load();
    for (let i = 0; i < 600; i++) s.step();
    const { sim } = s.traffic;
    const random = rng(Number(process.env.WALKERS_SEED ?? 5));
    const wanted = LOG ? 200 : 40;
    const DT = 1 / 60;
    interface Theft { box: Body & { y: number }; left: number; after: number; behind: Vehicle | null; from: number }
    let thefts: Theft[] = [];
    const sorts: Record<string, number> = {};
    /** Waits behind a stolen car: we want to see it move on. */
    const watched = (id: number): boolean => thefts.some((t) => t.behind?.id === id);
    const out = { taken: 0, moving: 0, notThere: 0, right: 0, followers: 0, held: 0, stuck: 0, queues: 0, away: 0, bumps: 0, nearest: 9, leftRoad: 0, lost: 0 };
    const states = new Map<number, unknown>();
    const slow = new Map<Vehicle, { s: number; i: number }>();
    const drivers = new Map<number, { x: number; z: number }>();
    for (let i = 0; i < 60 * 60 * 40 && (out.taken < wanted || thefts.length); i++) {
      s.me.heading = i / 700;
      if (out.taken < wanted && i % 90 === 0) {
        // somebody has to stop somewhere for whatever reason, and others come up behind him; then his car is taken
        const free = sim.vehicles.filter((v) => !watched(v.id) && !v.service && !v.kind.bicycle && v.shock <= 0 && v.s > 8 && !v.path.last.exit);
        const others = sim.vehicles.filter((v) => !watched(v.id) && (v.service || v.kind.bicycle) && v.shock <= 0 && v.staying <= 0);
        const v = others.length && random() < 0.35 ? others[Math.floor(random() * others.length)] : free[Math.floor(random() * free.length)];
        const fast = sim.vehicles.find((k) => !k.kind.bicycle && k.v > 4);
        if (fast) {
          expect(s.traffic.take(`traffic ${fast.id}`)).toBeNull();
          out.moving++;
        }
        if (v) {
          v.shock = 12;
          // the streets are not full: one more comes up from behind where there is room
          const start = v.s - 16;
          if (start - 3 > v.path.points[0]!.s) {
            const next = new Vehicle(KINDS[0]!, v.path, start, null); // the same way, sixteen metres back
            next.v = 4;
            next.place(0, town.standAt);
            const [b, near] = [next.body(), [...sim.vehicles.filter((k) => k !== v).map((k) => k.body()), ...s.stolen]];
            if (near.every((k) => gapBetween(b, k) > 6) && s.walkers.list.every((w) => boxDistance(b, w.x, w.z) > 5)) sim.enter(next);
          }
        }
      }
      if (out.taken < wanted && i % 90 === 80) {
        const all = s.traffic.takeable(x, z, 230).filter((t) => !watched(Number(t.id.slice(8))));
        const queued = all.filter((t) => sim.vehicles.some((k) => k.behind && `traffic ${k.behind.id}` === t.id && k.v < 2));
        const rare = all.filter((t) => t.type === 'bus' || t.type === 'bicycle');
        const from = rare.length && random() < 0.4 ? rare : queued.length && random() < 0.7 ? queued : all;
        const one = from[Math.floor(random() * from.length)];
        if (!one) out.notThere++;
        else {
          const v = sim.vehicles.find((k) => `traffic ${k.id}` === one.id)!;
          const box = { ...v.body(), y: v.y, speed: 0 };
          const [n, people] = [sim.vehicles.length, new Set(s.walkers.list.map((w) => w.id))];
          const t = s.traffic.take(one.id)!;
          sorts[one.type] = (sorts[one.type] ?? 0) + 1;
          expect(t.kind).toBe(kindOfModel(v.kind.bicycle ? 'bicycle_city' : v.kind.id));
          expect(isKind(t.kind), t.kind).toBe(true);
          expect([t.x, t.z, t.heading]).toEqual([one.x, one.z, one.heading]);
          expect([sim.vehicles.length, s.taken.length]).toEqual([n - 1, ++out.taken]);
          expect(s.traffic.take(one.id), 'only once').toBeNull();
          const d = s.walkers.list.filter((w) => !people.has(w.id));
          expect(d.length).toBe(1);
          drivers.set(d[0]!.id, { x: d[0]!.x, z: d[0]!.z });
          if (one.doorSide === 'right') out.right++;
          const behind = sim.vehicles.filter((k) => k.behind === v && Math.hypot(k.x - v.x, k.z - v.z) < 25)[0] ?? null;
          if (behind) out.queues++;
          thefts.push({ box, left: 3 + random() * 6, after: 10, behind, from: 0 });
          s.stolen.push(box);
        }
      }
      s.step(DT);
      expect(sim.count.made - sim.count.gone, 'no car lost, none too many').toBe(sim.vehicles.length);
      for (const t of thefts) {
        if (t.left > 0) {
          for (const v of sim.vehicles) if (Math.hypot(v.x - t.box.x, v.z - t.box.z) < 9 && Math.abs(v.y - t.box.y) < 2 && gapBetween(v.body(), t.box) <= 0) {
            if (out.bumps++ % 200 === 0) note('bump', { t: i / 60, since: t.left, id: v.id, kind: v.kind.id, v: v.v, reason: v.reason, back: v.backs, lets: v.lets, at: [v.x, v.z, v.heading], box: t.box });
          }
          for (const w of s.walkers.list) if (Math.abs(w.y - t.box.y) < 2) out.nearest = Math.min(out.nearest, boxDistance(t.box, w.x, w.z));
          if ((t.left -= DT) <= 0) {
            s.stolen.splice(s.stolen.indexOf(t.box), 1); // somebody drives off with it
            t.from = t.behind?.s ?? 0;
          }
          continue;
        }
        t.after -= DT;
        const b = t.behind;
        if (!b || !sim.vehicles.includes(b)) {
          if (b) out.away++; // taken away unseen, as there were too many
          t.after = -1;
        } else if (b.s > t.from + 1) {
          out.followers++;
          t.after = -1;
        } else if (t.after <= 0) note('held', { kind: b.kind.id, reason: b.reason, gap: b.ahead.gap, hold: b.hold, v: b.v, s: b.s - t.from, x: b.x, z: b.z, waited: b.waited, for: b.behind && [b.behind.id, b.behind.kind.id, b.behind.reason, b.behind.waited, b.behind.x, b.behind.z], first: b.waitsFor && [b.waitsFor.id, b.waitsFor.reason] });
        if (t.after <= 0 && t.after > -1) {
          out.held++;
          slow.set(b!, { s: b!.s, i }); // it gives way to somebody: a minute at most
        }
      }
      for (const [b, w] of slow) {
        if (!sim.vehicles.includes(b) || b.s < w.s - 1 || b.s > w.s + 1) slow.delete(b);
        else if (i > w.i + 60 * 50) {
          out.stuck++;
          slow.delete(b);
        }
      }
      thefts = thefts.filter((t) => t.left > 0 || t.after > 0);
      for (const [id, d] of drivers) {
        const w = s.walkers.list.find((k) => k.id === id);
        if (w) states.set(id, [w.mode, w.driver?.phase, w.driver?.tries, w.stuck, w.x, w.z, w.hx, w.hz, i / 60]);
        if (!w) {
          if (Math.hypot(d.x - x, d.z - z) < 130) {
            out.lost++;
            note('lost', { ...d, last: states.get(id) });
          }
        } else if (Math.hypot(w.x - d.x, w.z - d.z) < 4 && w.driver || w.driver?.phase === 'out' || w.driver?.phase === 'going') continue;
        else out.leftRoad++;
        drivers.delete(id);
      }
    }
    note('taken', { ...out, ...sorts, riders: s.cyclists!.crowd.riders.length, still: drivers.size, overlaps: s.seen.overlaps.length, first: s.seen.overlaps.slice(0, 3), least: s.seen.nearest, leap: s.seen.leap, ...s.walkers.counts });
    s.close();
    expect(out.taken).toBe(wanted);
    expect(out.lost, 'drivers near the player who never got off the road').toBeLessThanOrEqual(wanted / 50);
    expect(s.seen.overlaps.slice(0, 5)).toEqual([]);
    expect(out.nearest, 'nobody in a stolen car either').toBeGreaterThan(TOUCH);
    expect([out.bumps, out.stuck]).toEqual([0, 0]);
    expect(out.followers).toBeGreaterThan(wanted / 8);
    expect(s.taken[0]).toMatchObject({ by: 'driver' });
  });

  it('patrol cars and traffic keep off each other', { timeout: 600_000 }, async () => {
    const [x, z] = [531, -560];
    const s = street({ x, z }, true);
    s.step();
    await s.load();
    const crew = new Crew({ roads: town.net, bounds: town.manifest.bounds, standAt: town.standAt, random: rng(3), body: { sees: () => false, walks: () => true, floorAt: town.standAt, underRoof: () => false } }, [{ x: 359, z: -998, seconds: 5 }, { x: 462, z: -998, seconds: 8 }]);
    const blind = process.env.BLIND === '1';
    const police = { units: crew.units(), take: () => false, setPeople: (p: Crew['people']) => void (crew.people = blind ? p.filter((q) => (q as { radius?: number }).radius !== 0) : p) };
    s.setPolice(police);
    const q = { x: 0, y: 0, z: 0, heading: 0, speed: 0, inVehicle: false, lit: false, parked: false, hidden: true };
    const out = { minutes: 0, touched: 0, pairs: 0, longest: 0, metres: 0, over60: 0 };
    const together = new Set<string>();
    const stood = new Map<string, number>();
    for (let i = 0; i < 60 * 60 * (LOG ? 20 : 4); i++) {
      crew.update(1 / 60, q, { mode: i % 14400 < 7200 ? 'patrol' : 'search', at: { x, z }, radius: 200, cars: Number(process.env.PATROLS ?? 1), blocks: false, bike: false, sky: false });
      police.units = crew.units();
      s.step();
      out.minutes = i / 3600;
      for (const u of police.units) {
        if (u.kind !== 'car') continue;
        out.metres += Math.abs(u.speed) / 60;
        const t = Math.abs(u.speed) < 0.1 && !police.units.some((o) => o.id === `${u.id}-zu-fuss`) ? (stood.get(u.id) ?? 0) + 1 / 60 : 0;
        stood.set(u.id, t);
        out.longest = Math.max(out.longest, t);
        if (t >= 60 && t < 60 + 1 / 60) note('stands', { t: i / 60, u: [u.id, u.x, u.z, u.heading], mates: police.units.filter((o) => o !== u && Math.hypot(o.x - u.x, o.z - u.z) < 12).map((o) => [o.id, o.x, o.z, o.heading]), cars: s.traffic.sim.vehicles.filter((v) => Math.hypot(v.x - u.x, v.z - u.z) < 9).map((v) => [v.kind.id, v.x, v.z, v.reason]), walkers: s.walkers.list.filter((w) => Math.hypot(w.x - u.x, w.z - u.z) < 6).map((w) => [w.x, w.z, w.mode]) });
        for (const v of s.traffic.sim.vehicles) {
          const key = `${u.id} ${v.id}`;
          if (v.kind.bicycle || Math.hypot(v.x - u.x, v.z - u.z) > 10 || Math.abs(v.y - u.y) > 2.5) continue;
          if (gapBetween(v.body(), { ...u, halfLength: 2.35, halfWidth: 0.95 }) > 0) together.delete(key);
          else {
            out.touched++;
            if (!together.has(key)) {
              out.pairs++;
              if (out.pairs < 12) note('overlap', { t: i / 60, u: [u.x, u.z, u.heading, u.speed], v: [v.kind.id, v.x, v.z, v.heading, v.v, v.reason], hard: stood.get(u.id) });
            }
            together.add(key);
          }
        }
      }
    }
    note('patrol', { blind, ...out });
    s.close();
    // about two a minute (seeds 5, 7, 23) before the police saw the traffic; what is left is their patience running out after 45 s
    if (!blind) expect(out.pairs / out.minutes).toBeLessThan(1.6);
    expect(out.metres / out.minutes, 'and the police still get about').toBeGreaterThan(200);
  });

  it('the police: a standing patrol car can be taken, a driving one not, and an officer has seen it; the bus line gets a new bus', { timeout: 300_000 }, async () => {
    const s = street({ x: 300, z: -700 }, true);
    s.step();
    await s.load();
    const { sim } = s.traffic;
    const at = town.net.nearestRoad(531, -560, { for: 'car', maxDistance: 60 })!;
    const u = { id: 'streife-1', kind: 'car', x: at.x, y: town.standAt(at.x, at.z)!, z: at.z, heading: at.heading, speed: 9 };
    const out: { x: number; z: number }[] = [];
    const police = { units: [u], take: (id: string, p: { x: number; z: number }) => id === u.id && out.push(p) > 0 && !!police.units.splice(0) };
    s.setPolice(police);
    sim.clear();
    expect(s.traffic.takeable(u.x, u.z, 3)).toEqual([]);
    expect(s.traffic.take('patrol streife-1')).toBeNull();
    u.speed = 0;
    expect(s.traffic.takeable(u.x, u.z, 3)).toMatchObject([{ id: 'patrol streife-1', type: 'patrol' }]);
    expect(s.traffic.take('patrol streife-1')).toMatchObject({ kind: 'streifenwagen', x: u.x, z: u.z });
    expect(s.taken).toMatchObject([{ by: 'officer' }]);
    expect(boxDistance({ ...u, halfLength: 2.35, halfWidth: 0.95 }, out[0]!.x, out[0]!.z)).toBeGreaterThan(0.35);
    expect(s.traffic.takeable(u.x, u.z, 3)).toEqual([]);

    const buses = () => sim.vehicles.filter((v) => v.service);
    for (let i = 0; i < 60 * 200 && !buses().length; i++) s.step();
    const bus = buses()[0]!;
    bus.shock = 9;
    for (let i = 0; i < 60; i++) s.step();
    const t = s.traffic.takeable(bus.x, bus.z, 1).find((k) => k.id === `traffic ${bus.id}`)!;
    expect(t).toMatchObject({ type: 'bus' });
    expect(s.traffic.take(t.id)).toMatchObject({ kind: expect.stringMatching(/^bus/), look: { line: '730' } });
    const line = bus.service!.line;
    let seconds = 0;
    for (; seconds < 90 && !buses().some((v) => v.service!.line === line && v.id > bus.id); seconds += 1 / 60) s.step();
    note('new bus after', seconds);
    expect(seconds).toBeLessThan(90);
    expect(sim.count.made - sim.count.gone).toBe(sim.vehicles.length);
    s.close();
  });

  it('buses: on their lines from the start and after a jump, and both lengths are offered wherever they stand', { timeout: 600_000 }, async () => {
    const s = street({ x: 531, z: -560 }, true);
    s.step();
    await s.load();
    const buses = () => s.traffic.sim.vehicles.filter((v) => v.service);
    for (const [x, z] of [[531, -560], [440, -985], [640, -875]] as const) {
      Object.assign(s.me, { x, z, y: town.standAt(x, z)! });
      s.step();
      s.step();
      note('buses after a jump', buses().map((v) => [v.kind.id, v.s, v.x, v.z]));
      expect(buses().length).toBeGreaterThanOrEqual(4);
      for (const v of buses()) for (const o of s.traffic.sim.vehicles) if (o !== v && Math.abs(o.y - v.y) < 2.5) for (const a of v.boxes()) for (const b of o.boxes()) expect(gapBetween(a, b)).toBeGreaterThan(0.5);
    }
    const seen: Record<string, [number, number]> = {};
    for (let i = 0; i < 60 * 240; i++) {
      s.step();
      if (i % 30) continue;
      for (const v of buses()) {
        if (v.v > 0 || !['stop', 'signal', 'ahead'].includes(v.reason)) continue;
        const [sn, c] = [Math.sin(v.heading), Math.cos(v.heading)];
        const n = (seen[`${v.kind.id} ${v.reason}`] ??= [0, 0]);
        n[0]++;
        // at its front door
        const list = s.traffic.takeable(v.x + c * 2.4 - sn * 4, v.z - sn * 2.4 - c * 4, 3.4);
        if (list[0]?.id === `traffic ${v.id}`) n[1]++;
      }
    }
    note('buses offered', seen);
    // which of them comes to a stop in these minutes is chance; both stand somewhere, and at least one at a stop
    const offered = (what: RegExp): number => Object.entries(seen).reduce((n, [k, [, got]]) => n + (what.test(k) ? got : 0), 0);
    for (const what of [/^bus_12m/, /^bus_18m/, /stop$/]) expect(offered(what), `${what}`).toBeGreaterThan(0);
    for (const [asked, got] of Object.values(seen)) expect(got / asked).toBeGreaterThan(0.9);
    const long = buses().find((v) => v.kind.id === 'bus_18m')!;
    long.shock = 9;
    for (let i = 0; i < 60; i++) s.step();
    expect(s.traffic.take(`traffic ${long.id}`)).toMatchObject({ kind: 'bus' });
    s.close();
  });

  it('patrol cars get the rivals of a race as something to brake for, rivals get the traffic and the patrol cars', () => {
    const s = street({ x: 531, z: -560 });
    const y = town.standAt(531, -560)!;
    const got: { x: number; z: number }[][] = [];
    const unit = { id: 'p1', kind: 'car', blue: true, x: 531, y, z: -560, heading: 0, speed: 10 };
    s.setPolice({ units: [unit], take: () => false, setPeople: (q: { x: number; z: number }[]) => got.push(q) } as unknown as Patrol);
    const rival = { x: 531, y, z: -580, heading: 0, speed: 0, halfLength: 2.2, halfWidth: 0.95 };
    const on = (): boolean => got.at(-1)!.some((q) => Math.abs(q.x - rival.x) < 1 && Math.abs(q.z - (rival.z + 2.2)) < 0.01);
    s.step();
    expect(on(), 'no race, nothing there').toBe(false);
    s.traffic.setRivals(() => [rival]);
    s.step();
    expect(on(), 'its rear end').toBe(true);
    rival.y += 6;
    s.step();
    expect(got.at(-1)!.filter((q) => Math.hypot(q.x - rival.x, q.z - rival.z) < 2.5).every((q) => (q as { y?: number }).y === rival.y), 'on the bridge it says so').toBe(true);
    const near = s.traffic.obstacles(531, -560, 30);
    expect(near.some((b) => b.police && b.x === 531 && b.z === -560)).toBe(true);
    expect(near.length).toBe(s.traffic.near(531, -560, 30).length + 1);
    expect(s.traffic.obstacles(531, -400, 30).some((b) => b.police)).toBe(false);
    s.close();
  });

  it('who sees it: somebody near who looks that way, not one with his back to it, far off or behind a house', async () => {
    const s = street({ x: 531, z: -560 });
    const { list } = s.walkers;
    const only = (o: { x: number; z: number; heading: number }): string | null => {
      list.length = 0;
      list.push({ y: town.standAt(o.x, o.z)!, mode: 'walk', ...o } as never);
      return s.traffic.seenBy(at.x, at.z);
    };
    const at = town.net.nearestRoad(531, -560, { for: 'car', maxDistance: 60 })!;
    const h = at.heading;
    const back = { x: at.x + Math.sin(h) * 15, z: at.z + Math.cos(h) * 15 };
    s.traffic.sim.clear();
    expect(only({ ...back, heading: h })).toBe('walker');
    expect(s.traffic.seen(at.x, at.z)).toBe(true);
    expect(only({ ...back, heading: h + Math.PI })).toBeNull();
    expect(only({ x: at.x + Math.sin(h) * 45, z: at.z + Math.cos(h) * 45, heading: h })).toBeNull();
    let hidden = 0;
    for (let a = 0; a < 40; a++) {
      const p = { x: at.x + Math.cos(a) * 32, z: at.z + Math.sin(a) * 32 };
      if (town.standAt(p.x, p.z) !== null && only({ ...p, heading: Math.atan2(-(at.x - p.x), -(at.z - p.z)) }) === null) hidden++;
    }
    expect(hidden, 'houses hide it').toBeGreaterThan(3);
    list.length = 0;
    s.close();
  });
});
