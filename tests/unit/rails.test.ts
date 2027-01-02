// Tram 701 and S-Bahn S6: the tracks they follow, their stops, what they brake for, and that nothing
// of them exists where the world is not loaded.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { FIXED_DT, initPhysics } from '../../src/player/physics';
import { createTraffic } from '../../src/traffic';
import { KINDS } from '../../src/traffic/kinds';
import { RIDERS } from '../../src/cyclists/kinds';
import { CycleWays } from '../../src/cyclists/ways';
import { SignalPlan, phaseAt, type SignalPost } from '../../src/signals/plan';
import { Lanes, Path, type RoadGraph } from '../../src/traffic/lanes';
import { Bus, LONG_BUS } from '../../src/traffic/bus';
import busData from '@region/content/traffic/lines.json';
import { trackLights, trackMouths } from '../../src/traffic/rails/lights';
import { servicePath, type LineData } from '../../src/traffic/service';
import data from '@region/content/traffic/rails/lines.json';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { RailRuns } from '../../src/traffic/rails/runs';
import { LOW, NEW, OLD, Train, formationsOf, type Formation } from '../../src/traffic/rails/train';
import { TrafficSim, Vehicle, boxDistance, type Surroundings } from '../../src/traffic/sim';
import { StockView } from '../../src/traffic/stock/view';
import { RoadNetwork } from '../../src/world/roads';
import { loadWorld, rng } from './helpers';
import { loadTown } from './town';

const LINES = data.lines as RailLine[];
const [NORTH, SOUTH, KOELN, ESSEN] = LINES as [RailLine, RailLine, RailLine, RailLine];
const env = (more: Partial<Surroundings> = {}): Surroundings => ({ x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => false, ...more });
const empty = { segments: [], nodes: [] } as unknown as ConstructorParameters<typeof Lanes>[0];
const newSim = (lanes = new Lanes(empty, { x0: -9e3, x1: 9e3, z0: -9e3, z1: 9e3 })): TrafficSim => new TrafficSim(lanes, [], () => 0, new Set(), rng(1));
const spot = (path: Path, s: number): { x: number; z: number; y: number } => {
  const p = { x: 0, z: 0, y: 0 as number | null };
  path.at(s, p);
  return p as { x: number; z: number; y: number };
};
const train = (line: RailLine, front: number, v = 0, formation: Formation = formationsOf(line)[0]!, stops: { s: number; stay: number }[] = []): Train => {
  const t = new Train(line, formation, new RailPath(line), front, { line: line.ref, to: line.to, stops });
  t.v = v;
  return t;
};
/** The regional express turns off to the north of it. */
const BENRATH = LINES.filter((l) => ['701', 'S6', 'S68', 'RE1', 'RE5'].includes(l.ref));
/** Metres between somebody and the nearest body. */
const gap = (t: Train, p: { x: number; z: number }): number => Math.min(...t.boxes().map((b) => boxDistance(b, p.x, p.z)));

describe('lines.json', () => {
  it('has both directions of every line, stops in order, smooth heights and gaps', () => {
    expect(LINES.map((l) => [l.ref, l.kind])).toEqual([['701', 'tram'], ['S6', 'sbahn'], ['RE1', 'sbahn'], ['RE5', 'sbahn'], ['S1', 'sbahn'], ['S28', 'sbahn'], ['S68', 'sbahn'], ['S8', 'sbahn'], ['RE10', 'sbahn'], ['RE3', 'sbahn']].flatMap((l) => [l, l]));
    expect(data.credit).toContain('OpenStreetMap');
    for (const l of LINES) {
      expect(l.line.length).toBe(l.speed.length * 3);
      const path = new RailPath(l);
      const at = l.stops.map((s) => s.s);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(at[0]).toBeGreaterThan(0);
      expect(at[at.length - 1]).toBeLessThan(path.length);
      for (let i = 1; i < path.points.length; i++) expect(path.points[i]!.s - path.points[i - 1]!.s).toBeGreaterThan(0.01);
      let steepest = 0;
      for (let s = 0; s < path.length - 10; s += 5) steepest = Math.max(steepest, Math.abs(spot(path, s + 10).y - spot(path, s).y) / 10);
      // east of the main station one branch climbs to a flyover as the built bridges have it
      expect(steepest, `${l.ref} ${l.to}`).toBeLessThan(l.kind === 'tram' ? 0.06 : 0.075);
      expect(Math.min(...l.speed)).toBeGreaterThan(5);
      expect(Math.max(...l.speed)).toBeLessThanOrEqual(l.kind === 'tram' ? 70 : 140);
    }
    for (const name of ['Reisholz', 'Benrath', 'Garath', 'Hellerhof']) for (const l of [KOELN, ESSEN]) expect(l.stops.some((s) => s.name.includes(name)), name).toBe(true);
  });
});

describe('on the tracks of the town', () => {
  let town: ReturnType<typeof loadTown>;
  beforeAll(() => void (town = loadTown()), 300_000);

  it('every body stays within 0.3 m of a mapped track, and trams on the ground', () => {
    const { x0, x1, z0, z1 } = town.world.manifest.bounds;
    const tracks = town.tiles.flatMap((t) => (t.rails ?? []).map((r) => r as { class: string; line: number[] }));
    expect(tracks.length).toBeGreaterThan(0);
    const off = (x: number, z: number, cls: string[]): number => {
      let best = Infinity;
      for (const { class: c, line } of tracks) {
        if (!cls.includes(c)) continue;
        for (let i = 0; i + 3 < line.length; i += 2) {
          const [ax, az, bx, bz] = line.slice(i, i + 4) as [number, number, number, number];
          const l = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l));
          best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
        }
      }
      return best;
    };
    for (const l of BENRATH) {
      const path = new RailPath(l);
      let [worst, high, seen, where] = [0, 0, 0, ''];
      for (let s = 0; s < path.length; s += 2) {
        const p = spot(path, s);
        if (p.x < x0 + 3 || p.x > x1 - 3 || p.z < z0 + 3 || p.z > z1 - 3) continue;
        seen++;
        const d = off(p.x, p.z, l.kind === 'tram' ? ['tram', 'light_rail'] : ['rail']);
        if (d > worst) [worst, where] = [d, `${p.x.toFixed(0)}, ${p.z.toFixed(0)}`];
        if (l.kind === 'tram') high = Math.max(high, Math.abs(p.y - town.standAt(p.x, p.z)!));
      }
      console.log(`${l.ref} to ${l.to}: ${seen * 2} m in the town, ${worst.toFixed(3)} m off at worst (${where}), ${l.kind === 'tram' ? `height off ${high.toFixed(2)} m` : 'height not compared'}`);
      expect(seen).toBeGreaterThan(50);
      expect(worst).toBeLessThan(0.3);
      expect(high).toBeLessThan(0.35);
    }
  });
});

describe('driving', () => {
  it.each([['tram low', NORTH, LOW], ['tram old', SOUTH, OLD], ['tram new', SOUTH, NEW], ['S6 pulled', KOELN, undefined], ['S6 pushed', ESSEN, undefined]] as const)('%s serves every stop in order, a few seconds each', (_, line, f) => {
    const formation = f ?? formationsOf(line)[0]!;
    const path = new RailPath(line);
    const stops = line.stops.map((p) => ({ s: Math.min(path.length - 2, p.s + formation.kind.length / 2), stay: formation.stay }));
    const wanted = stops.map((p) => p.s);
    const t = train(line, formation.kind.length + 1, 0, formation, stops);
    const sim = newSim();
    sim.enter(t);
    const stood: number[] = [];
    let [fastest, clock] = [0, 0];
    for (; clock < 2400 && t.path.length - t.end > 3 && stood.length < wanted.length; clock += 0.05) {
      const before = t.staying;
      sim.step(0.05, env());
      if (before <= 0 && t.staying > 0) stood.push(t.end);
      fastest = Math.max(fastest, t.v);
    }
    console.log(`${line.ref} ${formation.kind.id} to ${line.to}: ${stood.length} stops in ${(clock / 60).toFixed(1)} min, up to ${(fastest * 3.6).toFixed(0)} km/h`);
    expect(stood.length).toBe(wanted.length);
    stood.forEach((s, i) => expect(Math.abs(s - wanted[i]!)).toBeLessThan(1.5));
  });

  it('a tram brakes behind a stopped car and for a person, rings, and goes on afterwards', () => {
    for (const what of ['car', 'person'] as const) for (const formation of [LOW, OLD, NEW]) {
      const t = train(NORTH, 1500, 12, formation);
      const sim = newSim();
      sim.enter(t);
      const [p, q] = [spot(t.path, 1570), spot(t.path, 1571)];
      const car = { x: p.x, z: p.z, heading: Math.atan2(-(q.x - p.x), -(q.z - p.z)), halfLength: 2.2, halfWidth: 0.9, speed: 0 };
      const there = what === 'car' ? env({ bodies: [car] }) : env({ people: [{ x: p.x, z: p.z, y: p.y, radius: 0.35 }] });
      let [nearest, rang] = [Infinity, false];
      for (let i = 0; i < 600; i++) {
        sim.step(0.05, there);
        nearest = Math.min(nearest, gap(t, p) - (what === 'car' ? 2.2 : 0.35));
        rang ||= t.warns;
      }
      expect(t.v).toBe(0);
      expect(nearest, `${what} ${formation.kind.id}`).toBeGreaterThan(0.5);
      expect(nearest).toBeLessThan(8);
      expect(rang).toBe(true);
      for (let i = 0; i < 200; i++) sim.step(0.05, env());
      expect(t.v).toBeGreaterThan(4);
    }
  });

  it('nobody is ever rolled over, however late he is on the track: people and riders, in bends too; and on it goes', () => {
    const random = rng(8);
    for (const [line, formation] of [[NORTH, LOW], [SOUTH, OLD], [SOUTH, NEW], [KOELN, undefined], [ESSEN, undefined]] as const) {
      for (let k = 0; k < 40; k++) {
        const path = new RailPath(line);
        const t = train(line, 400 + random() * (path.length - 900), 0, formation);
        t.v = Math.min(5.5 + random() * (line.kind === 'tram' ? 8.4 : 22), path.points[path.index(t.s)]!.speed);
        const sim = newSim();
        sim.enter(t);
        const [p, q] = [spot(path, t.end + 0.5 + random() * 30), { x: 0, z: 0 }];
        const h = Math.atan2(-(spot(path, t.end + 1).x - p.x), 1); // some direction or other
        const side = (random() - 0.5) * (formation ? 2.6 : 3);
        Object.assign(q, { x: p.x + Math.cos(h) * side, z: p.z - Math.sin(h) * side });
        const who = { ...q, y: p.y, radius: random() < 0.3 ? 0.9 : 0.3 };
        if (gap(t, who) < who.radius) continue;
        let nearest = Infinity;
        for (let i = 0; i < 240; i++) {
          sim.step(0.05, env({ people: [who] }));
          nearest = Math.min(nearest, gap(t, who));
        }
        expect(nearest, `${formation?.kind.id ?? line.to} ${k}`).toBeGreaterThanOrEqual(who.radius - 1e-3);
        const at = t.end;
        for (let i = 0; i < 200; i++) sim.step(0.05, env());
        expect(t.end).toBeGreaterThan(at + 5);
      }
    }
  });

  it('the S-Bahn on its bridge does not brake for rivals of a race on the road below', () => {
    const run = (y?: number): number => {
      const t = train(KOELN, 3420, 100 / 3.6);
      const p = spot(t.path, 3600);
      const sim = newSim();
      sim.enter(t);
      for (let i = 0; i < 160; i++) sim.step(0.05, env({ bodies: [{ x: p.x, z: p.z, ...(y === undefined ? {} : { y: p.y + y }), heading: 0, halfLength: 2.2, halfWidth: 0.95, speed: 0 }] }));
      return t.v;
    };
    expect(run(0), 'the player, on the track').toBeLessThan(15);
    expect(run(-6)).toBeGreaterThan(20);
    expect(run(), 'a rival, height not known').toBeCloseTo(run(-6), 5);
  });

  it('the S-Bahn at line speed halts for the player on the track, and not for one beside it or under a bridge', () => {
    const run = (side: number, dy: number): { gap: number; v: number; warned: boolean } => {
      const s = 3600;
      const t = train(KOELN, s - 420, 100 / 3.6);
      const sim = newSim();
      sim.enter(t);
      const [p, q] = [spot(t.path, s), spot(t.path, s + 1)];
      const me = { x: p.x - (q.z - p.z) * side, z: p.z + (q.x - p.x) * side };
      let [near, slowest, warned] = [Infinity, Infinity, false];
      for (let i = 0; i < 900 && t.end < s + 60; i++) {
        sim.step(0.05, env({ x: me.x, z: me.z, people: [{ ...me, y: p.y + dy, radius: 0.35 }] }));
        near = Math.min(near, gap(t, me));
        slowest = Math.min(slowest, t.v);
        warned ||= t.warns;
      }
      return { gap: near, v: slowest, warned };
    };
    const on = run(0, 0);
    console.log(`S6 from 100 km/h: stands ${on.gap.toFixed(1)} m before the player`);
    expect(on).toMatchObject({ v: 0, warned: true });
    expect(on.gap).toBeGreaterThan(0.5);
    expect(run(2.6, 0)).toMatchObject({ warned: false });
    expect(run(0, -6)).toMatchObject({ warned: false });
  });

  // the small stand-in town ends at z = −500 and has half of the line's roads: without the baked world there is nothing to measure
  it.skipIf(!loadWorld().edges.kerbs.length)('the bus 730 has room beside a tram that comes towards it wherever it runs along the tracks', () => {
    const town = loadTown();
    const { bounds } = town.world.manifest;
    const trams = [NORTH, SOUTH].map((l) => new RailPath(l));
    const lanes = new Lanes(town.net, bounds);
    for (const line of (busData.lines as LineData[]).filter((l) => l.mode === 'bus')) {
      const { path } = servicePath(line, lanes, trams)!;
      const all = trams.map((track) => {
        const near: { s: number; d: number; along: number }[] = [];
        for (let s = 0; s < path.length - 1; s++) {
          const [p, q] = [spot(path, s), spot(path, s + 1)];
          let [d, along] = [4, 1];
          track.points.slice(0, -1).forEach((a, i) => {
            const b = track.points[i + 1]!;
            const len = b.s - a.s;
            const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
            const t = Math.max(0, Math.min(len, (p.x - a.x) * ux + (p.z - a.z) * uz));
            const away = Math.hypot(a.x + ux * t - p.x, a.z + uz * t - p.z);
            if (away < d) [d, along] = [away, ux * (q.x - p.x) + uz * (q.z - p.z)];
          });
          near.push({ s, d, along });
        }
        return near;
      });
      const tight = all.map((near) => near.filter((n) => n.along < -0.85 && n.d < (LONG_BUS.width + LOW.kind.width) / 2 + 0.2));
      expect(tight, line.to).toEqual([[], []]);
    }
  });

  it('a bus and a tram that stand in each other\'s way: the bus rolls back, the tram goes', () => {
    const line: RailLine = { ref: 't', kind: 'tram', to: 'x', stops: [], line: [-300, 0, 0, 300, 0, 0], speed: [40, 40] };
    const road: RoadLine = { id: 'r', class: 'residential', width: 7, line: [400, 145.6, -400, -145.6] };
    const lanes = new Lanes(new RoadNetwork([road]), { x0: -400, x1: 400, z0: -400, z1: 400 }, undefined);
    const path = new Path(lanes.edges.find((e) => e.ux < -0.5)!, 0, true, 6.5, lanes.junction, () => 0);
    path.finish();
    const bus = new Bus(LONG_BUS, path, { line: '730', to: 'x', stops: [] });
    for (; bus.s + bus.nose < 422.5; bus.s += 0.5) bus.place(0.5, () => 0);
    const t = train(line, 298, 0, LOW);
    const sim = newSim(lanes);
    sim.enter(bus);
    sim.enter(t);
    const from = bus.s;
    let [back, stood] = [0, 0];
    for (let i = 0; i < 60 * 20 && t.end < 420; i++) {
      sim.step(0.05, env());
      back = Math.max(back, from - bus.s);
      if (t.v < 0.1) stood += 0.05;
    }
    expect(back).toBeGreaterThan(3);
    expect(t.end, 'the tram is through').toBeGreaterThan(400);
    expect(stood).toBeLessThan(40);
  });

  it('where the bus swings out round a parked car, into the way of the oncoming tram: one after the other, nobody has to roll back', () => {
    const line: RailLine = { ref: 't', kind: 'tram', to: 'x', stops: [], line: [300, 0, 0, -300, 0, 0], speed: [40, 40] };
    const road: RoadLine = { id: 'r', class: 'residential', width: 7, line: [-400, 0, 400, 0] };
    const lanes = new Lanes(new RoadNetwork([road]), { x0: -400, x1: 400, z0: -400, z1: 400 }, undefined);
    const who = { bus: 0, tram: 0 };
    for (let away = 20; away <= 250; away += 10) {
      const path = new Path(lanes.edges.find((e) => e.ux > 0.5)!, 0, true, 6.5, lanes.junction, () => 0);
      path.finish();
      // beside the track as in the streets, and round something between x −10 and 10
      const points = Array.from({ length: 401 }, (_, i) => ({ ...path.points[0]!, x: -400 + 2 * i, z: 3.4 - 1.1 * Math.max(0, Math.min(1, (22 - Math.abs(-400 + 2 * i)) / 12)), s: 2 * i }));
      path.points.splice(0, path.points.length, ...points);
      const bus = new Bus(LONG_BUS, path, { line: '730', to: 'x', stops: [] });
      bus.narrow = [{ from: 378, to: 422, line: points.filter((p) => p.s >= 378 && p.s <= 422).map((p) => ({ x: p.x, z: 3.4, ux: 1, uz: 0 })) }];
      for (; bus.s + bus.nose < 340; bus.s += 0.5) bus.place(0.5, () => 0);
      const t = train(line, 300 - away, 9, LOW);
      const sim = newSim(lanes);
      sim.enter(bus);
      sim.enter(t);
      let [back, last, near] = [0, bus.s, Infinity];
      let first = '';
      for (let i = 0; i < 20 * 90 && !(bus.s - bus.tail > 425 && t.end - t.kind.length > 325); i++) {
        sim.step(0.05, env({ sees: () => true }));
        back = Math.max(back, last - bus.s);
        last = bus.s;
        for (const b of bus.boxes()) for (const c of t.boxes()) if (Math.abs(b.x - c.x) < b.halfLength + c.halfLength) near = Math.min(near, Math.abs(b.z - c.z) - b.halfWidth - c.halfWidth);
        if (!first && bus.s + bus.nose > 400) first = 'bus';
        if (!first && t.end > 300) first = 'tram';
      }
      expect(back, `tram ${away} m away`).toBeLessThan(0.01);
      expect(near, `tram ${away} m away: metres between them`).toBeGreaterThan(0.2);
      expect([bus.s - bus.tail > 425, t.end - t.kind.length > 325], `tram ${away} m away: both through`).toEqual([true, true]);
      who[first as 'bus' | 'tram']++;
    }
    expect(who.bus, 'the bus first where the tram is far').toBeGreaterThan(0);
    expect(who.tram, 'the tram first where it is near').toBeGreaterThan(0);
  });

  it('two buses that both swing out towards each other: one after the other, nobody has to roll back', () => {
    const road: RoadLine = { id: 'r', class: 'residential', width: 7, line: [-400, 0, 400, 0] };
    const lanes = new Lanes(new RoadNetwork([road]), { x0: -400, x1: 400, z0: -400, z1: 400 }, undefined);
    // `m` = which way it drives; both stand 3.4 m apart and need 1.1 m more to the left, each round a car of its own
    const make = (m: 1 | -1, front: number, shift: number): Bus => {
      const path = new Path(lanes.edges.find((e) => e.ux * m > 0.5)!, 0, true, 6.5, lanes.junction, () => 0);
      path.finish();
      const points = Array.from({ length: 401 }, (_, i) => ({ ...path.points[0]!, x: m * (-400 + 2 * i), z: m * (1.7 - 1.1 * Math.max(0, Math.min(1, (22 - Math.abs(-400 + 2 * i - shift)) / 12))), s: 2 * i }));
      path.points.splice(0, path.points.length, ...points);
      const bus = new Bus(LONG_BUS, path, { line: '730', to: 'x', stops: [] });
      const [from, to] = [378 + shift, 422 + shift];
      bus.narrow = [{ from, to, line: points.filter((p) => p.s >= from && p.s <= to).map((p) => ({ x: p.x, z: 1.7 * m, ux: m, uz: 0 })) }];
      for (; bus.s + bus.nose < front; bus.s += 0.5) bus.place(0.5, () => 0);
      return bus;
    };
    for (const shift of [0, 15]) {
      for (let away = 0; away <= 120; away += 10) {
        const two = [make(1, 340, shift), make(-1, 340 - away, shift)];
        const sim = newSim(lanes);
        two.forEach((b) => sim.enter(b));
        let [back, near] = [0, Infinity];
        const last = two.map((b) => b.s);
        const through = (): boolean => two.every((b) => b.s - b.tail > 440);
        for (let i = 0; i < 20 * 120 && !through(); i++) {
          sim.step(0.05, env({ sees: () => true }));
          two.forEach((b, k) => {
            back = Math.max(back, last[k]! - b.s);
            last[k] = b.s;
          });
          for (const b of two[0]!.boxes()) for (const c of two[1]!.boxes()) if (Math.abs(b.x - c.x) < b.halfLength + c.halfLength) near = Math.min(near, Math.abs(b.z - c.z) - b.halfWidth - c.halfWidth);
        }
        expect([back < 0.01, near > 0.2, through()], `${away} m, ${shift} m: rolled ${back.toFixed(2)}, between them ${near.toFixed(2)}`).toEqual([true, true, true]);
      }
    }
  });

  it('a tram waits before a road across its track while another one stands close behind that road', () => {
    const line: RailLine = { ref: 't', kind: 'tram', to: 'x', stops: [], line: [-300, 0, 1.75, 300, 0, 1.75], speed: [40, 40] };
    const roads = [{ id: 'ew', class: 'primary', width: 7, line: [-400, 0, 0, 0, 400, 0] }, { id: 'ns', class: 'residential', width: 7, line: [0, -400, 0, 0, 0, 400] }] as RoadLine[];
    const mouths = trackMouths(new RoadNetwork(roads) as unknown as RoadGraph, new RailPath(line));
    expect(mouths.map((m) => [m.from - 300, m.to - 300])).toEqual([[-6, 3.5]]);
    const [t, before] = [train(line, 200, 9, LOW), train(line, 345, 0, LOW)];
    t.mouths = mouths;
    before.staying = 25;
    const sim = newSim();
    sim.enter(before);
    sim.enter(t);
    let nearest = 0;
    for (let i = 0; i < 25 * 20; i++) {
      sim.step(0.05, env());
      nearest = Math.max(nearest, t.end);
    }
    expect(nearest).toBeGreaterThan(289);
    expect(nearest).toBeLessThan(294.5);
    for (let i = 0; i < 40 * 20; i++) sim.step(0.05, env());
    expect(t.end, 'and on it goes').toBeGreaterThan(345);
  });

  it('cars queue behind a tram in the street, and wait where the track crosses', () => {
    const line: RailLine = { ref: 't', kind: 'tram', to: 'x', stops: [], line: [-300, 0, 1.75, 300, 0, 1.75], speed: [40, 40] };
    const across: RailLine = { ...line, line: [0, 0, -300, 0, 0, 300] };
    const road: RoadLine = { id: 'r', class: 'residential', width: 7, line: [-400, 0, 400, 0] };
    const lanes = new Lanes(new RoadNetwork([road]), { x0: -400, x1: 400, z0: -400, z1: 400 });
    const drive = (l: RailLine, front: number, stay: number): { car: Vehicle; t: Train; nearest: number; waited: boolean } => {
      const path = new Path(lanes.edges.find((e) => e.ux > 0.5)!, 0, false, 6.5, lanes.junction);
      path.finish();
      const car = new Vehicle(KINDS[0]!, path, 330, null);
      car.v = 10;
      car.place(0, () => 0);
      const t = train(l, front, 9, LOW);
      t.staying = stay;
      const sim = newSim(lanes);
      sim.enter(car);
      sim.enter(t);
      let [nearest, waited] = [Infinity, false];
      for (let i = 0; i < 300; i++) {
        sim.step(0.05, env({ sees: () => true, budget: 1 }));
        nearest = Math.min(nearest, gap(t, car) - KINDS[0]!.length / 2);
        waited ||= car.reason === 'rail';
      }
      return { car, t, nearest, waited };
    };
    const queue = drive(line, 320, 60);
    expect(queue.car.v).toBe(0);
    expect(queue.car.behind).toBe(queue.t);
    expect(queue.nearest).toBeGreaterThan(0.3);
    const crossing = drive(across, 240, 0);
    expect(crossing.waited).toBe(true);
    expect(crossing.nearest).toBeGreaterThan(-1); // the side of the car, not its length, faces the track
    expect(crossing.car.x, 'and on it goes').toBeGreaterThan(5);
  });

  it('cars stop short of where a tram swings out of a side street through their lane, and nobody has to go back', () => {
    // from the south round to the west, through the lane of those who come from there
    const line: RailLine = { ref: 't', kind: 'tram', to: 'x', stops: [], line: [[20, 90], [20, 12], [18, 6], [13, 2.6], [6, 1], [-2, 0.2], [-10, -1], [-18, -1.9], [-300, -1.9]].flatMap(([x, z]) => [x!, 0, z!]), speed: [30, 20, 15, 15, 15, 15, 15, 30, 30] };
    const road: RoadLine = { id: 'r', class: 'residential', width: 7, line: [-400, 0, 400, 0] };
    const lanes = new Lanes(new RoadNetwork([road]), { x0: -400, x1: 400, z0: -400, z1: 400 });
    // under way, and just started off after a stop close to the bend
    for (const [front, v0] of [[40, 6], [50, 6], [60, 6], [70, 6], [60, 0], [66, 0], [72, 0]] as const) {
      const cars = [370, 358, 346].map((s) => {
        const path = new Path(lanes.edges.find((e) => e.ux > 0.5)!, 0, false, 6.5, lanes.junction);
        path.finish();
        const car = new Vehicle(KINDS[0]!, path, s, null);
        car.v = 8;
        car.place(0, () => 0);
        return car;
      });
      const t = train(line, front, v0, LOW);
      const sim = newSim(lanes);
      for (const v of [...cars, t]) sim.enter(v);
      let [back, stood] = [false, 0];
      for (let i = 0; i < 60 * 20; i++) {
        sim.step(0.05, env({ sees: () => true, budget: 3 }));
        back ||= cars.some((c) => c.backs > 0);
        if (t.s < 200) stood = Math.max(stood, t.waited); // not at the end of its line
      }
      expect(back, `from ${front} m: somebody goes back`).toBe(false);
      expect(stood, `from ${front} m: the tram waits`).toBeLessThan(5);
      expect(cars[2]!.x, `from ${front} m: the last car gets by`).toBeGreaterThan(20);
    }
  });
});

describe('at traffic lights', () => {
  const BOUNDS = { x0: -500, x1: 500, z0: -500, z1: 500 };
  const roads = [{ id: 'ew', class: 'primary', width: 7, line: [-500, 0, 0, 0, 500, 0] }, { id: 'ns', class: 'residential', width: 7, line: [0, -500, 0, 0, 0, 500] }] as RoadLine[];
  const posts: SignalPost[] = [{ id: 'w', x: -12, z: 0, side: 'forward' }, { id: 'e', x: 12, z: 0, side: 'backward' }, { id: 'n', x: 0, z: -10, side: 'forward' }, { id: 's', x: 0, z: 10, side: 'backward' }];
  const line: RailLine = { ref: 't', kind: 'tram', to: 'x', stops: [], line: [-300, 0, 1.75, 300, 0, 1.75], speed: [40, 40] };

  it('the tram stops before the road at red, leaves at green, and never passes a red light', () => {
    const graph = new RoadNetwork(roads) as unknown as RoadGraph;
    const plan = new SignalPlan(graph, posts);
    const path = new RailPath(line);
    const lights = trackLights(plan, graph, path);
    expect(lights.length).toBe(1);
    const stop = lights[0]!.s;
    expect(stop - 300).toBeGreaterThan(-9);
    expect(stop - 300).toBeLessThan(-3.5);
    const arm = plan.armAt(-5, 1.75, 1, 0)!;
    let waited = 0;
    for (let start = 0; start < arm.junction.cycle; start += 4) {
      const t = train(line, 120, 10, LOW);
      t.trackLights = lights;
      const sim = newSim();
      sim.enter(t);
      let [stood, over] = [false, false];
      for (let i = 0; i < 150 * 20 && t.end < 320; i++) {
        plan.now = start + i * 0.05;
        const front = t.s + t.nose;
        sim.step(0.05, env());
        if (front <= stop + 0.3 && t.s + t.nose > stop + 0.3) {
          over = true;
          expect(phaseAt(arm, plan.now), `from ${start}`).not.toBe('red');
        }
        if (t.v === 0 && t.reason === 'signal') {
          stood = true;
          expect(stop - t.s - t.nose).toBeGreaterThan(-0.3);
          expect(stop - t.s - t.nose).toBeLessThan(4);
        }
      }
      expect(over, 'and on it goes').toBe(true);
      waited += Number(stood);
    }
    expect(waited).toBeGreaterThan(2);
  });

  it('two lights 30 m apart: it runs neither at red, and never stands long on the road between them', () => {
    const second = roads[1]!.line.map((v, i) => (i % 2 ? v : v + 30));
    const graph = new RoadNetwork([{ ...roads[0]!, line: [-500, 0, 0, 0, 30, 0, 500, 0] }, roads[1]!, { ...roads[1]!, id: 'ns2', line: second }]) as unknown as RoadGraph;
    const plan = new SignalPlan(graph, [...posts.filter((p) => p.id !== 'e'), { id: 'e', x: 42, z: 0, side: 'backward' }, { id: 'n2', x: 30, z: -10, side: 'forward' }, { id: 's2', x: 30, z: 10, side: 'backward' }] as SignalPost[]);
    const pair = trackLights(plan, graph, new RailPath(line));
    expect(pair.map((l) => Math.round(l.s - 300))).toEqual([-6, 24]);
    let longest = 0;
    for (let start = 0; start < 240; start += 5) {
      const t = train(line, 200, 9, LOW);
      t.trackLights = pair;
      const sim = newSim();
      sim.enter(t);
      let stood = 0;
      for (let k = 0; k < 250 * 20 && t.end < pair[1]!.s + 20; k++) {
        plan.now = start + k * 0.05;
        const front = t.end;
        sim.step(0.05, env());
        for (const l of pair) if (front <= l.s + 0.3 && t.end > l.s + 0.3) expect(l.light(), `from ${start}`).not.toBe('red');
        if (t.v === 0 && t.end > pair[0]!.s + 0.5) longest = Math.max(longest, (stood += 0.05));
      }
      expect(t.end, `from ${start}: through`).toBeGreaterThan(pair[1]!.s + 19);
    }
    expect(longest).toBeLessThan(38);
  });

  it('cyclists wait for a tram that crosses, as cars do', () => {
    const graph = new RoadNetwork([{ id: 'r', class: 'residential', width: 7, line: [-500, 0, 500, 0] } as RoadLine]) as unknown as RoadGraph;
    const lanes = new Lanes(graph, BOUNDS);
    const ways = new CycleWays(graph, BOUNDS, undefined, lanes.junction);
    let waits = 0;
    for (let head = 0; head < 60; head += 6) {
      const path = ways.path(ways.edges.find((e) => e.ux > 0.5)!, 470);
      path.finish();
      const rider = new Vehicle(RIDERS[0]!, path, 0.98, '#fff');
      rider.v = rider.cruise = 5;
      rider.place(0, () => 0);
      const t = train({ ...line, line: [0, 0, -300, 0, 0, 300] }, 210 + head, 9, LOW);
      const sim = newSim(lanes);
      sim.enter(rider);
      sim.enter(t);
      let [nearest, waited] = [Infinity, false];
      for (let i = 0; i < 700; i++) {
        sim.step(0.05, env({ sees: () => true }));
        nearest = Math.min(nearest, gap(t, rider));
        waited ||= rider.reason === 'rail';
      }
      expect(nearest, `tram ${head} m on`).toBeGreaterThan(0.5);
      expect(rider.x, 'and on he goes').toBeGreaterThan(5);
      expect(rider.fallen).toBe(false);
      waits += Number(waited);
    }
    expect(waits).toBeGreaterThan(2);
  });
});

describe('timetable and loading', () => {
  it('half an hour around Benrath: they come and go both ways, never into each other, all three trams appear', { timeout: 300_000 }, () => {
    const sim = newSim();
    const loaded = (x: number, z: number): boolean => x >= 0 && x < 1000 && z >= -1000 && z < 0;
    const runs = new RailRuns(sim, LINES, loaded, rng(4));
    const seen = new Map<string, Set<number>>();
    let [nearest, longest] = [Infinity, 0];
    for (let i = 0; i < 1800 * 20; i++) {
      const at = env({ x: 500 + 300 * Math.sin(i / 9000), z: -600 });
      runs.update(0.05, at, false, i === 0);
      sim.step(0.05, at);
      if (i % 20) continue;
      for (const t of runs.trains) {
        const key = `${t.line.ref} ${t.line.to}`;
        seen.set(key, (seen.get(key) ?? new Set()).add(t.id));
        longest = Math.max(longest, t.waited);
        for (const p of t.parts) expect(p.shown).toBe(loaded(p.x, p.z));
        // the S-Bahn passes over the tram on its bridge at Hildener Straße
        for (const o of runs.trains) if (o.id > t.id && Math.abs(o.y - t.y) < 3) for (const b of t.boxes()) nearest = Math.min(nearest, gap(o, b) - b.halfWidth);
      }
      expect(sim.vehicles.length).toBe(runs.trains.length);
    }
    console.log(`half an hour: ${[...seen].map(([k, v]) => `${k} ${v.size}`).join(', ')}; nearest two ${nearest.toFixed(2)} m; longest wait ${longest.toFixed(0)} s`);
    expect([...seen.keys()].sort()).toEqual(BENRATH.map((l) => `${l.ref} ${l.to}`).sort());
    expect(nearest).toBeGreaterThan(0.1);
    expect(longest).toBeLessThan(60);
    const kinds = new Set(runs.tracks.filter((k) => k.line.kind === 'tram').flatMap((k) => Array.from({ length: 60 }, () => (runs as unknown as { pick(t: unknown): { formation: Formation } }).pick(k).formation.kind.id)));
    expect(kinds.size).toBe(3);
  });

  it('where its lane closes in on the track a bus lets the tram beside it by, and neither stands for good or backs up', () => {
    const net = new RoadNetwork([{ id: 'r', class: 'residential', width: 7, line: [-400, 0, 400, 0] }]);
    const lanes = new Lanes(net, { x0: -400, x1: 400, z0: -400, z1: 400 });
    const way = (): Path => {
      const path = new Path(lanes.edges.find((e) => e.ux > 0)!, 0, false, 9, lanes.junction);
      path.finish();
      return path;
    };
    const lane = spot(way(), 200).z;
    let met = 0;
    // most of these pass each other without the rule too; the freeze needs both noses at that place at once
    for (const last of [2.5, 2.55]) for (let behind = 40; behind <= 64; behind += 1) {
      // 3.4 m beside the lane as far as x = -20, at x = 30 only `last`: room enough to stand there, not to pass
      const line: RailLine = { ref: '701', kind: 'tram', to: 'x', stops: [], line: [-400, 0, lane - 3.4, -20, 0, lane - 3.4, 30, 0, lane - last, 400, 0, lane - last], speed: [45, 45, 45, 45] };
      const sim = newSim(lanes);
      const bus = new Bus(LONG_BUS, way(), { line: '788', to: 'x', stops: [] }, 320);
      bus.v = 6;
      const t = train(line, 323 - behind, 11, OLD);
      for (const v of [bus, t]) sim.enter(v);
      const which = `${last} m, tram ${behind} m behind`;
      let stood = 0;
      for (let i = 0; i < 40 * 20 && (bus.x < 150 || t.x < 150); i++) {
        const was = bus.s;
        sim.step(0.05, env());
        if (bus.reason === 'zip') met++;
        expect(bus.s, `${which}: backs up`).toBeGreaterThan(was - 1e-6);
        stood = bus.v < 0.1 && t.v < 0.1 ? stood + 0.05 : 0;
        expect(stood, `${which}: both stand`).toBeLessThan(3);
      }
      expect(Math.min(bus.x, t.x), `${which}: both get on`).toBeGreaterThan(100);
    }
    expect(met).toBeGreaterThan(0);
  });

  it('a train far away is not looked at again until it could be near, and comes in as if it were', () => {
    const at = env();
    const [kept, asked] = [0, 1].map(() => {
      const sim = newSim();
      return { sim, runs: new RailRuns(sim, LINES, () => true, rng(4)) };
    }) as [{ sim: TrafficSim; runs: RailRuns }, { sim: TrafficSim; runs: RailRuns }];
    const state = (r: RailRuns): string => r.tracks.map((k) => k.runs.map((q) => `${q.t} ${q.train?.end}`).join()).join(';');
    let most = 0;
    for (let i = 0; i < 6000; i++) {
      // along one line, then with a jump along the next
      const { path } = kept.runs.tracks[Math.floor(i / 1000) % kept.runs.tracks.length]!;
      Object.assign(at, spot(path, 500 + (i % 1000) * 0.7));
      for (const k of asked.runs.tracks) for (const q of k.runs) delete q.off;
      for (const { sim, runs } of [kept, asked]) {
        runs.update(0.05, at, false, i % 1000 === 0);
        sim.step(0.05, at);
      }
      expect(state(kept.runs)).toBe(state(asked.runs));
      most = Math.max(most, kept.runs.trains.length);
    }
    expect(most).toBeGreaterThan(0);
  });

  it('nothing is made, drawn or solid where no tile is loaded', () => {
    const sim = newSim();
    const runs = new RailRuns(sim, LINES, () => false, rng(1));
    const at = env({ x: 500, z: -600 });
    for (let i = 0; i < 12000; i++) {
      runs.update(0.05, at, false, i === 0);
      sim.step(0.05, at);
      expect(sim.vehicles.length).toBe(0);
    }
    // a train half on loaded ground
    const path = new RailPath(KOELN);
    const edge = spot(path, 4600);
    const t = new Train(KOELN, formationsOf(KOELN)[0]!, path, 4640, { line: 'S6', stops: [] }, (_, z) => z < edge.z);
    const shown = t.parts.filter((p) => p.shown).length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(t.parts.length);
    expect(t.boxes().filter((b) => b.solid).length).toBe(shown);
    const view = new StockView(new THREE.Scene());
    const camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 2000);
    camera.position.set(edge.x + 160, edge.y + 60, edge.z);
    camera.lookAt(edge.x, edge.y, edge.z);
    view.update([t], camera);
    expect(view.stats.bodies).toBe(shown);
  });

  it('after a jump they are back on the timetable, at the same place', () => {
    const sim = newSim();
    const runs = new RailRuns(sim, LINES, () => true, rng(3));
    const at = env({ x: 500, z: -600 });
    for (let i = 0; i < 6000 && !runs.trains.some((t) => t.v > 5); i++) {
      runs.update(0.05, at, false, i === 0);
      sim.step(0.05, at);
    }
    const where = runs.tracks.map((k) => k.runs.map((r) => r.train?.end ?? r.plan.table.placeAt(r.t)));
    expect(runs.trains.length).toBeGreaterThan(0);
    runs.release();
    expect(sim.vehicles.length).toBe(0);
    runs.tracks.forEach((k, i) => k.runs.forEach((r, j) => expect(Math.abs(r.plan.table.placeAt(r.t) - where[i]![j]!)).toBeLessThan(6)));
  });
});

describe('in the game, without a picture', () => {
  it.each([[['rails']], [['rails', 'traffic']], [['rails', 'traffic', 'signals']], [['traffic']]])('switches %j', { timeout: 300_000 }, async (names) => {
    await initPhysics();
    const town = loadTown();
    const physics = town.physics();
    const camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 2000);
    let me = { x: 640, y: town.standAt(640, -875)!, z: -875 };
    const { bounds } = town.world.manifest;
    const world = { bounds, standAt: town.standAt, roughStandAt: town.standAt, laneGroundAt: town.standAt, roadLiftAt: () => 0, mapTiles: town.tiles, isLoaded: (x: number, z: number) => x > bounds.x0 && x < bounds.x1 && z > bounds.z0 && z < bounds.z1 };
    const player = { physics, roadNetwork: town.net, mode: 'foot', flying: false, car: null, cars: () => [], getPosition: () => ({ ...me }) };
    const plan = names.includes('signals') ? new SignalPlan(town.net, town.tiles.flatMap((t) => t.points ?? []).filter((p) => p.kind === 'traffic_signal')) : null;
    if (plan) for (const l of [NORTH, SOUTH]) console.log(`701 to ${l.to}: red lights at ${trackLights(plan, town.net as unknown as RoadGraph, new RailPath(l)).map((k) => k.s.toFixed(0)).join(', ') || '-'} m`);
    if (plan) for (const l of [NORTH, SOUTH]) {
      const at = trackLights(plan, town.net as unknown as RoadGraph, new RailPath(l));
      for (const k of at) {
        let [red, longest] = [0, 0];
        for (plan.now = 0; plan.now < 1800; plan.now++) longest = Math.max(longest, (red = k.light() === 'green' ? 0 : red + 1));
        expect(longest, `seconds without green at ${k.s.toFixed(0)}`).toBeLessThan(76);
      }
    }
    const shots: string[] = [];
    const bank = { preload: async () => {}, shot: (id: string) => void shots.push(id), loop: () => ({ set: () => {} }) };
    const models = { vehicleLevels: async () => null };
    const traffic = createTraffic({ scene: new THREE.Scene(), camera, world, player, models, quality: () => 'medium', cars: names.includes('traffic'), rails: names.includes('rails'), lights: plan, sounds: () => bank } as unknown as Parameters<typeof createTraffic>[0]);
    const seen = new Set<string>();
    let [drawn, red] = [0, 0];
    const go = (seconds: number): void => {
      for (let i = 0; i < seconds / (FIXED_DT * 2); i++) {
        camera.position.set(me.x, me.y + 1.7, me.z);
        if (plan) plan.now += FIXED_DT * 2;
        traffic.update(FIXED_DT * 2);
        physics.step();
        if (i % 30) continue;
        camera.rotation.y += 0.5;
        traffic.draw(FIXED_DT);
        drawn = Math.max(drawn, traffic.state().stock.bodies);
        red += traffic.sim.vehicles.filter((v) => v.kind.rail && v.reason === 'signal').length;
        for (const v of traffic.state().list) seen.add(v.kind.replace(/_.*/, ''));
      }
    };
    go(330);
    me = { x: 300, y: town.standAt(300, -300)!, z: -300 }; // a jump
    go(20);
    expect([...seen].filter((k) => k === 'tram' || k === 'sbahn').sort()).toEqual(names.includes('rails') ? ['sbahn', 'tram'] : []);
    expect([...seen].includes('car')).toBe(names.includes('traffic'));
    expect(seen.has('bus')).toBe(names.includes('traffic'));
    expect(drawn).toBeGreaterThan(0);
    if (!plan) expect(red).toBe(0);
    console.log(`${names.join('+')}: ${[...seen].join(', ')}; most bodies in view ${drawn}; trams seen at red ${red} times; sounds ${[...new Set(shots)].join(', ') || 'none'}`);
  });
});
