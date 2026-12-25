// Trams of different lines on one track: stretches of the lines 704, 705 and 708 as they lie in the north of the city.
import { describe, expect, it } from 'vitest';
import { gapBetween } from '../../src/traffic/bodies';
import { Lanes } from '../../src/traffic/lanes';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { SharedTracks } from '../../src/traffic/rails/shared';
import { formationsOf, Train } from '../../src/traffic/rails/train';
import { TrafficSim, type Surroundings } from '../../src/traffic/sim';
import data from './data/tram-tracks.json';

const places = data.places as unknown as Record<'merge' | 'crossing' | 'single', [RailLine, RailLine]>;
const env: Surroundings = { x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => true };
const empty = { segments: [], nodes: [] } as unknown as ConstructorParameters<typeof Lanes>[0];

function set(name: keyof typeof places): { paths: [RailPath, RailPath]; tracks: SharedTracks; sim: TrafficSim; tram(n: 0 | 1, front: number, v?: number): Train } {
  const lines = places[name];
  const paths = lines.map((l) => new RailPath(l)) as [RailPath, RailPath];
  const tracks = new SharedTracks(paths);
  const sim = new TrafficSim(new Lanes(empty, { x0: -9e4, x1: 9e4, z0: -9e4, z1: 9e4 }), [], () => 0, new Set(), () => 0.5);
  const tram = (n: 0 | 1, front: number, v = 7): Train => {
    const t = new Train(lines[n], formationsOf(lines[n])[0]!, paths[n], front, { line: lines[n].ref, to: lines[n].to, stops: [] });
    t.v = v;
    t.gate = tracks.gate.bind(tracks);
    sim.enter(t);
    return t;
  };
  return { paths, tracks, sim, tram };
}
const between = (a: Train, b: Train): number => Math.min(...a.boxes().flatMap((p) => b.boxes().map((q) => gapBetween(p, q))));

/** Both start so many metres before the place; who is through first, and how near they came to each other. */
function meet(name: keyof typeof places, before: [number, number]): { first: number; nearest: number; seconds: number; stood: number } {
  const { paths, tracks, sim, tram } = set(name);
  const sides = paths.map((p) => tracks.sides.get(p)!);
  const ends = sides.map((s) => Math.max(...s.map((q) => q.to)));
  const trams = ([0, 1] as const).map((n) => tram(n, sides[n]![0]!.from - before[n]));
  let [first, nearest, stood, t] = [-1, Infinity, 0, 0];
  const through = [false, false];
  for (; t < 180 && !through.every(Boolean); t += 0.05) {
    sim.step(0.05, env);
    nearest = Math.min(nearest, between(trams[0]!, trams[1]!));
    if (trams.some((v) => v.v === 0)) stood += 0.05;
    trams.forEach((v, n) => {
      if (v.end > ends[n]! + 45) through[n] = true;
      if (first < 0 && v.end > ends[n]! + 1) first = n;
    });
  }
  return { first, nearest, seconds: t, stood };
}

describe('trams of different lines on one track', () => {
  it('finds the places where only one can be', () => {
    const spans = (name: keyof typeof places): number[] => {
      const { paths, tracks } = set(name);
      return tracks.sides.get(paths[0])!.map((s) => Math.round(s.to - s.from));
    };
    // a point: only until both are on the one track
    expect(Math.max(...spans('merge'))).toBeLessThan(25);
    expect(Math.max(...spans('crossing'))).toBeLessThan(30);
    expect(Math.max(...spans('single'))).toBeGreaterThan(140);
  });

  for (const name of ['merge', 'crossing', 'single'] as const) {
    it(`${name}: they never touch, both get through, and who comes first goes first`, () => {
      for (const a of [20, 50, 80, 110]) {
        for (const b of [20, 50, 80, 110]) {
          const run = meet(name, [a, b]);
          expect(run.nearest, `${a}/${b} m before it`).toBeGreaterThan(0.1);
          expect(run.seconds, `${a}/${b} m before it: both through`).toBeLessThan(179);
          if (Math.abs(a - b) >= 60) expect(run.first, `${a}/${b} m before it`).toBe(a < b ? 0 : 1);
        }
      }
    });
  }

  it('at points the one on the branch waits when both come together', () => {
    const { paths, tracks } = set('merge');
    const [branch, main] = paths.map((p) => tracks.sides.get(p)![0]!);
    expect(branch!.bend).toBeGreaterThan(main!.bend + 0.1);
    for (const d of [40, 60, 80]) expect(meet('merge', [d, d]).first).toBe(1);
  });

  it('none appears close to one of another line on the same track, nor in a place that is taken', () => {
    const { paths, tracks, sim, tram } = set('merge');
    const [a, b] = paths.map((p) => tracks.sides.get(p)![0]!);
    const there = tram(1, b!.to + 60, 0);
    const place = (n: 0 | 1, front: number): Train => {
      const t = tram(n, front, 0);
      sim.vehicles.splice(sim.vehicles.indexOf(t), 1);
      return t;
    };
    expect(tracks.appears(place(0, a!.to + 60), 0, sim.vehicles)).toBe(false); // in it
    expect(tracks.appears(place(0, a!.to + 5), 0, sim.vehicles)).toBe(false); // close behind it
    expect(tracks.appears(place(0, a!.from - 30), 0, sim.vehicles)).toBe(true);
    there.s = b!.from + 5 - there.nose;
    there.place(0);
    expect(tracks.appears(place(0, a!.from + 5), 0, sim.vehicles)).toBe(false);
    expect(tracks.appears(place(0, a!.from - 4), 9, sim.vehicles)).toBe(false); // it could not stop before it
  });

  it('a tram that stands beyond the single track keeps the next one out of it', () => {
    const { paths, tracks, sim, tram } = set('single');
    const side = tracks.sides.get(paths[0])![0]!;
    const stands = tram(0, side.to + 20, 0);
    stands.staying = 60;
    const next = tram(0, side.from - 60);
    const other = tram(1, tracks.sides.get(paths[1])![0]!.from - 60);
    for (let t = 0; t < 40; t += 0.05) sim.step(0.05, env);
    expect(next.v).toBe(0);
    expect(next.end).toBeLessThan(side.from + 0.5);
    expect(other.v).toBe(0); // the one that stands still has its rear in there
    for (let t = 0; t < 150; t += 0.05) sim.step(0.05, env);
    expect(next.end).toBeGreaterThan(side.from + 5);
    expect(between(next, other)).toBeGreaterThan(0.1);
  });
});
