// The player at the lever of tram 701: from stop to stop, on its track whatever he does, and what the line job asks.
import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../../src/world/roads';
import { Lanes } from '../../src/traffic/lanes';
import { Cab } from '../../src/traffic/rails/cab';
import data from '@region/content/traffic/rails/lines.json';
import type { RailLine } from '../../src/traffic/rails/path';
import { RailRuns } from '../../src/traffic/rails/runs';
import { Train } from '../../src/traffic/rails/train';
import { TrafficSim, type Surroundings } from '../../src/traffic/sim';

const DT = 1 / 30;
/** Benrath S towards the depot, with one stop after it: the shortest whole turn. */
const LINES = (data.lines as unknown as RailLine[]).filter((l) => l.kind === 'tram');

/** The tram of a line at one of its stops, the player beside it. */
function standing(to: string, name: string) {
  const sim = new TrafficSim(new Lanes(new RoadNetwork([]), { x0: -9000, x1: 9000, z0: -9000, z1: 9000 }), [], () => 0, new Set(), () => 0.5);
  const line = LINES.find((l) => l.to === to)!;
  const runs = new RailRuns(sim, [line], () => true, () => 0.1);
  const track = runs.tracks[0]!;
  const at = { x: 0, z: 0, y: 0 as number | null };
  track.path.at(line.stops.find((s) => s.name === name)!.s + 20, at);
  const env: Surroundings = { x: at.x, z: at.z, budget: 0, people: [], bodies: [], sees: () => false };
  const sounds: string[] = [];
  const cab = new Cab({ trains: () => runs.trains, trackOf: (t) => runs.trackOf(t), sound: (id) => sounds.push(id) });
  const step = (drive = 0, hard = false): void => {
    if (cab.train) [env.x, env.z] = [cab.train.x, cab.train.z];
    runs.update(DT, env);
    cab.update(DT, drive, hard);
    sim.step(DT, env);
  };
  let train: Train | null = null;
  for (let i = 0; i < 400 / DT && !train; i++) {
    step();
    train = runs.trains.find((t) => t.staying > 0 && t.v === 0 && Math.hypot(t.x - at.x, t.z - at.z) < 30) ?? null;
  }
  return { sim, runs, cab, step, sounds, train: train!, env };
}
/** Drives as somebody careful would: to the mark, not faster than allowed. */
function lever(cab: Cab, mark: number): number {
  const g = cab.gauge()!;
  const left = mark - cab.way();
  const brakes = 0.7;
  const may = Math.min(g.limit / 3.6, Math.sqrt(2 * brakes * Math.max(0, left)), g.next ? Math.sqrt((g.next.kmh / 3.6) ** 2 + 2 * brakes * Math.max(0, g.next.metres - 5)) : Infinity);
  return Math.max(-1, Math.min(1, (may - cab.speed()) * 1.2));
}

describe('the cab of tram 701', () => {
  it('is offered only for a tram that stands at a stop, beside its front', () => {
    const { cab, train, step } = standing('Benrath Betriebshof', 'Urdenbacher Allee');
    const b = train.boxes()[0]!;
    const beside = { x: b.x + Math.cos(b.heading) * 3, z: b.z - Math.sin(b.heading) * 3 };
    expect(cab.offer(beside.x, beside.z)).toBe(train);
    expect(cab.offer(b.x + 15, b.z + 15)).toBeNull();
    for (let i = 0; i < 20 / DT && train.v < 1; i++) step();
    expect(train.v).toBeGreaterThan(0.5);
    expect(cab.offer(train.x, train.z)).toBeNull();
  });

  it('is offered along its whole length at a stop, and waits less long for whoever is beside its rear', () => {
    const { cab, train, step } = standing('Benrath Betriebshof', 'Urdenbacher Allee');
    const boxes = train.boxes();
    const beside = (b: (typeof boxes)[number], out: number): [number, number] => [b.x + Math.cos(b.heading) * (b.halfWidth + out), b.z - Math.sin(b.heading) * (b.halfWidth + out)];
    expect(boxes.length).toBeGreaterThan(1);
    for (const b of boxes) expect(cab.offer(...beside(b, 3.5))).toBe(train);
    let t = 0;
    for (; train.v < 0.1 && t < 120; t += DT) {
      cab.wait(DT, ...beside(boxes[boxes.length - 1]!, 1));
      step();
    }
    expect(t).toBeLessThan(36);
  });

  it('waits at its stop for somebody at its front, 40 s at most', () => {
    const stood = (away: number): number => {
      const { cab, train, step } = standing('Benrath Betriebshof', 'Urdenbacher Allee');
      const b = train.boxes()[0]!;
      const side = b.halfWidth + away;
      let t = 0;
      for (; train.v < 0.1 && t < 120; t += DT) {
        cab.wait(DT, b.x + Math.cos(b.heading) * side, b.z - Math.sin(b.heading) * side);
        step();
      }
      return t;
    };
    const usual = stood(6);
    expect(usual).toBeLessThan(20);
    expect(stood(4) - usual).toBeGreaterThan(38);
    expect(stood(4) - usual).toBeLessThan(42);
  });

  it('is offered at a red light and behind another tram too, with its doors shut, but not while it stands for a car', () => {
    const { cab, train, step, env, sim, runs } = standing('Benrath Betriebshof', 'Urdenbacher Allee');
    const beside = (): [number, number] => {
      const b = train.boxes()[0]!;
      return [b.x + Math.cos(b.heading) * 2.5, b.z - Math.sin(b.heading) * 2.5];
    };
    let light: 'red' | 'green' = 'red';
    train.trackLights = [{ s: train.end + 60, light: () => light }];
    const run = (until: () => boolean): void => {
      for (let i = 0; i < 120 / DT && !until(); i++) {
        [env.x, env.z] = [train.x, train.z];
        step();
      }
    };
    run(() => train.v > 2);
    run(() => train.v < 0.01);
    expect(train.reason).toBe('signal');
    expect(train.staying).toBeLessThanOrEqual(0);
    expect(cab.offer(...beside())).toBe(train);
    // a car on the track: nothing to get into
    light = 'green';
    const at = { x: 0, z: 0, y: null as number | null };
    train.path.at(train.end + 30, at);
    env.bodies = [{ ...at, y: at.y ?? 0, heading: 0, halfWidth: 1, halfLength: 2.2, speed: 0 }];
    run(() => train.v > 1);
    run(() => train.v < 0.01);
    expect(train.reason).toBe('ahead');
    expect(cab.offer(...beside())).toBeNull();
    // another tram at its stop
    env.bodies = [];
    const other = new Train(train.line, train.formation, runs.trackOf(train)!.path, train.end + 45 + train.kind.length, { line: '701', stops: [] });
    other.staying = 300;
    sim.enter(other);
    run(() => train.v > 1);
    run(() => train.v < 0.01);
    expect([train.reason, train.behind]).toEqual(['ahead', other]);
    expect(cab.offer(...beside())).toBe(train);
    cab.enter(train);
    expect(cab.doorState()).toBe('closed');
  });

  it('from stop to stop to the end of the line, each time within the mark and near the timetable', () => {
    const { cab, train, step, sounds, runs } = standing('Benrath Betriebshof', 'Schloss Benrath');
    cab.enter(train);
    const [turn] = cab.turns();
    expect(turn!.stops.map((s) => s.name)).toEqual(['Schloss Benrath', 'Urdenbacher Allee', 'Benrath S', 'Benrath Betriebshof']);
    expect([turn!.ref, turn!.mode, turn!.length, turn!.stops[0]!.s, turn!.stops[0]!.due]).toEqual(['701', 'tram', train.kind.length, 0, 0]);
    cab.begin(turn!);
    // with open doors it does not pull away
    for (let i = 0; i < 3 / DT; i++) step(1);
    expect(cab.speed()).toBe(0);
    expect(cab.doorState()).toBe('open');
    let t = 0;
    for (const [i, stop] of turn!.stops.entries()) {
      if (i) {
        const off = { most: 0 };
        for (; t < 900 && !(cab.speed() < 0.1 && Math.abs(cab.way() - stop.s) < 3); t += DT) {
          step(lever(cab, stop.s));
          const p = { x: 0, z: 0, y: 0 as number | null };
          train.path.at(train.end - train.boxes()[0]!.halfLength, p);
          off.most = Math.max(off.most, Math.hypot(p.x - train.x, p.z - train.z));
        }
        const front = { x: 0, z: 0, y: 0 as number | null };
        train.path.at(train.end, front);
        expect(Math.hypot(front.x - stop.x, front.z - stop.z), stop.name).toBeLessThan(3);
        expect(off.most, 'on its track').toBeLessThan(1);
        expect(Math.abs(t - stop.due!), `${stop.name}: ${t.toFixed(0)} s, planned ${stop.due!.toFixed(0)} s`).toBeLessThan(30);
        expect(cab.doors(true)).toBe(true);
        for (let k = 0; k < 12 / DT; k++, t += DT) step();
      }
      if (i < turn!.stops.length - 1) {
        expect(cab.doorState()).toBe('open');
        expect(cab.doors(false)).toBe(true);
        for (let k = 0; k < 2 / DT; k++, t += DT) step();
        expect(cab.doorState()).toBe('closed');
      }
    }
    expect(sounds, 'the job makes the sound of the doors').toEqual([]);
    expect(runs.trains).toContain(train);
  });

  it('full power all the way: it neither leaves the track nor runs over its end, and the doors stay shut', () => {
    const { cab, train, step } = standing('Benrath Betriebshof', 'Urdenbacher Allee');
    cab.enter(train);
    cab.doors(false);
    let fastest = 0;
    for (let i = 0; i < 200 / DT; i++) {
      step(1);
      fastest = Math.max(fastest, cab.speed());
      if (cab.speed() > 1) expect(cab.doors(true)).toBe(false);
    }
    expect(fastest).toBeGreaterThan(12);
    expect(fastest).toBeLessThan(21.1);
    expect(train.end).toBeLessThanOrEqual(train.path.length);
    expect(cab.speed()).toBe(0);
  });

  it('picks up slowly, brakes over a long way, and in an emergency over a shorter one', () => {
    const run = (hard: boolean): { up: number; way: number } => {
      const { cab, train, step } = standing('Benrath Betriebshof', 'Schloss Benrath');
      cab.enter(train);
      cab.doors(false);
      let up = 0;
      for (; cab.speed() < 10 && up < 60; up += DT) step(1);
      const from = train.end;
      for (let i = 0; i < 30 / DT && cab.speed() > 0; i++) step(-1, hard);
      return { up, way: train.end - from };
    };
    const [soft, hard] = [run(false), run(true)];
    expect(soft.up).toBeGreaterThan(9);
    expect(soft.up).toBeLessThan(20);
    expect(soft.way).toBeGreaterThan(35);
    expect(hard.way).toBeLessThan(soft.way * 0.65);
  });

  it('a red light is reported once and does not stop it; a car on the track and somebody on foot do', () => {
    const { cab, train, step, env } = standing('Benrath Betriebshof', 'Schloss Benrath');
    cab.enter(train);
    cab.doors(false);
    train.trackLights = [{ s: train.end + 60, light: () => 'red' }];
    let red = 0;
    for (let i = 0; i < 25 / DT && train.end < train.trackLights[0]!.s + 10; i++) {
      step(1);
      if (cab.ranRed()) red++;
    }
    expect(red).toBe(1);
    const at = { x: 0, z: 0, y: 0 as number | null };
    train.path.at(train.end + 70, at);
    env.bodies = [{ x: at.x, z: at.z, y: at.y ?? 0, heading: 0, halfLength: 2.2, halfWidth: 0.9, speed: 0 }];
    for (let i = 0; i < 25 / DT; i++) step(1);
    expect(cab.speed()).toBe(0);
    const before = train.end;
    env.bodies = [];
    train.path.at(train.end + 40, at);
    env.people = [{ x: at.x, z: at.z, y: at.y ?? 0, radius: 0.35 }];
    for (let i = 0; i < 25 / DT; i++) step(1);
    expect(cab.speed()).toBe(0);
    expect(train.end - before).toBeGreaterThan(30);
    expect(train.end - before).toBeLessThan(40);
  });

  it('he gets out on the right, but never beyond the edge of the world', () => {
    const { train } = standing('Benrath Betriebshof', 'Urdenbacher Allee');
    const b = train.boxes()[0]!;
    /** Metres to the right of the tram's middle, with ground only where `ends` says. */
    const out = (ends: (side: number) => boolean): number => {
      const right = (x: number, z: number): number => (x - b.x) * Math.cos(b.heading) - (z - b.z) * Math.sin(b.heading);
      const cab = new Cab({ trains: () => [train], trackOf: () => null, ground: (x, z) => (ends(right(x, z)) ? 0 : null) });
      cab.enter(train);
      const spot = cab.leave()!;
      return right(spot.x, spot.z);
    };
    expect(out(() => true)).toBeGreaterThan(b.halfWidth);
    expect(out((side) => side < 0)).toBeLessThan(-b.halfWidth);
  });

  it('given back, the tram goes on by itself to its next stop', () => {
    const { cab, train, step } = standing('Benrath Betriebshof', 'Schloss Benrath');
    cab.enter(train);
    cab.doors(false);
    for (let i = 0; i < 12 / DT; i++) step(1);
    expect(cab.leave()).toBeNull();
    for (let i = 0; i < 30 / DT && cab.speed() > 0; i++) step(-1);
    expect(cab.leave()).not.toBeNull();
    expect(cab.driven()).toBe(false);
    let stood = false;
    for (let i = 0; i < 200 / DT && !stood; i++) {
      step();
      stood = train.staying > 5;
    }
    expect(stood).toBe(true);
    expect(Math.abs(train.service!.stops[0]!.s - train.end)).toBeLessThan(0.8);
  });

  it('taken over between two stops it drives its line on: the next stop is the next of its line, its front belongs there', () => {
    const { cab, train, step, runs } = standing('Benrath Betriebshof', 'Urdenbacher Allee');
    cab.enter(train);
    const at = cab.onward()!;
    expect(at.ref).toBe('701');
    const line = train.line.stops.map((s) => s.name);
    expect(at.stops[0]!.name).toBe(line[line.indexOf('Urdenbacher Allee') + 1]);
    for (let i = 0; i < 8 / DT; i++) step(1);
    expect(train.v).toBeGreaterThan(1);
    const turn = cab.onward()!;
    expect(turn.stops.map((s) => s.name)).toEqual(at.stops.map((s) => s.name));
    cab.begin(turn);
    expect(cab.way()).toBeCloseTo(0, 5);
    // the marks are where the front of this tram stands in its timetable
    const mark = turn.stops[0]!;
    const plan = runs.trackOf(train)!.plans.find((p) => p.formation === train.formation)!;
    expect(plan.stops.some((p) => Math.abs(p.s - (train.end + mark.s)) < 0.01)).toBe(true);
    expect(mark.due).toBeGreaterThan(15);
  });
});
