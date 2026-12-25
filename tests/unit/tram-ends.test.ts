// What a tram does behind its last stop, at two real ones: at Am Steinberg the 705 goes round the loop and back,
// at Benrath Betriebshof the 701 leaves the map.
import { describe, expect, it } from 'vitest';
import { Lanes } from '../../src/traffic/lanes';
import { LineJob } from '../../src/game/street/jobs/line';
import { Cab } from '../../src/traffic/rails/cab';
import own from '@region/content/traffic/rails/lines.json';
import type { RailLine } from '../../src/traffic/rails/path';
import { RailRuns } from '../../src/traffic/rails/runs';
import type { Train } from '../../src/traffic/rails/train';
import { boxDistance, TrafficSim, type Surroundings } from '../../src/traffic/sim';
import city from '@region/content/traffic/tram-lines.json';

const lines = [...own.lines, ...city.lines] as RailLine[];
const empty = { segments: [], nodes: [] } as unknown as ConstructorParameters<typeof Lanes>[0];

/** Somebody stands 17 m from the last stop and looks around, for 15 minutes. */
function watch(ref: string, to: string): { runs: RailRuns; turned: { old: Train; now: Train; jump: number }[]; gone: { d: number; waited: number }[]; queue: number } {
  const pair = lines.filter((l) => l.kind === 'tram' && l.ref === ref);
  const sim = new TrafficSim(new Lanes(empty, { x0: -9e4, x1: 9e4, z0: -9e4, z1: 9e4 }), [], () => 0, new Set(), () => 0.5);
  const runs = new RailRuns(sim, pair, () => true, () => 0.5);
  const track = runs.tracks.find((k) => k.line.to === to)!;
  const p = { x: 0, z: 0, y: 0 as number | null };
  track.path.at(track.line.stops.at(-1)!.s, p);
  const [x, z] = [p.x + 12, p.z + 12];
  const env: Surroundings = { x, z, budget: 0, people: [], bodies: [], sees: (a, b) => Math.hypot(a - x, b - z) < 300 };
  const out: ReturnType<typeof watch> = { runs, turned: [], gone: [], queue: 0 };
  let last: Train[] = [];
  const stood = new Map<Train, number>();
  for (let i = 0; i < 15 * 60 * 20; i++) {
    runs.update(0.05, env, false, i === 0);
    sim.step(0.05, env);
    const now = [...runs.trains];
    for (const old of last) {
      if (now.includes(old)) continue;
      const next = now.find((t) => !last.includes(t) && Math.hypot(t.x - old.x, t.z - old.z) < 1);
      const d = Math.min(...old.boxes().map((b) => boxDistance(b, x, z)));
      if (next) out.turned.push({ old, now: next, jump: Math.max(...old.boxes().map((b, n) => Math.hypot(b.x - next.boxes()[n]!.x, b.z - next.boxes()[n]!.z))) });
      else if (d < 300) out.gone.push({ d, waited: old.waited });
    }
    for (const t of now) {
      stood.set(t, t.v === 0 && t.staying <= 0 ? (stood.get(t) ?? 0) + 0.05 : 0);
      out.queue = Math.max(out.queue, stood.get(t)!);
    }
    last = now;
  }
  return out;
}

describe('behind the last stop', () => {
  it('Am Steinberg: the 705 goes round the loop and drives back as a tram to Unterrath', () => {
    const { runs, turned, gone, queue } = watch('705', 'Am Steinberg');
    expect(runs.tracks.find((k) => k.line.to === 'Am Steinberg')!.back).not.toBeNull();
    expect(turned.length).toBeGreaterThan(3);
    for (const t of turned) {
      expect(t.jump).toBeLessThan(0.4);
      expect(t.now.kind).toBe(t.old.kind);
      expect(t.now.display).toBe('705 Unterrath S');
      expect(t.now.service!.stops.length).toBeGreaterThan(15);
    }
    expect(gone).toEqual([]);
    expect(queue).toBeLessThan(60);
  });

  it('Am Steinberg: the player drives through the loop too, and on along the way back to its first two stops', () => {
    const sim = new TrafficSim(new Lanes(empty, { x0: -9e4, x1: 9e4, z0: -9e4, z1: 9e4 }), [], () => 0, new Set(), () => 0.5);
    const runs = new RailRuns(sim, lines.filter((l) => l.kind === 'tram' && l.ref === '705'), () => true, () => 0.5);
    const track = runs.tracks.find((k) => k.line.to === 'Am Steinberg')!;
    const p = { x: 0, z: 0, y: 0 as number | null };
    track.path.at(track.line.stops.at(-1)!.s, p);
    const env: Surroundings = { x: p.x, z: p.z, budget: 0, people: [], bodies: [], sees: () => false };
    const cab = new Cab({ trains: () => runs.trains, trackOf: (t) => runs.trackOf(t), turn: (t) => runs.turn(t) });
    const step = (drive = 0): void => {
      if (cab.train) [env.x, env.z] = [cab.train.x, cab.train.z];
      runs.update(0.05, env);
      cab.update(0.05, drive, false);
      sim.step(0.05, env);
    };
    let there: Train | undefined;
    for (let i = 0; i < 9000 && !there; i++) {
      step();
      there = runs.trains.find((t) => runs.trackOf(t) === track && t.v === 0 && t.staying > 0 && t.end > track.line.stops.at(-1)!.s);
    }
    cab.enter(there!);
    const turn = cab.back()!;
    expect([turn.ref, turn.to]).toEqual(['705', 'Unterrath S']);
    const paid: number[] = [];
    const job = new LineJob(turn, cab, { pay: (c) => void paid.push(c), say: () => {} }, () => 0.5, true);
    const way = cab.path(0)!;
    expect(Math.hypot(way.at(-1)!.x - turn.stops[0]!.x, way.at(-1)!.z - turn.stops[0]!.z)).toBeLessThan(0.1);
    for (let i = 1; i < way.length; i++) expect(Math.hypot(way[i]!.x - way[i - 1]!.x, way[i]!.z - way[i - 1]!.z)).toBeLessThan(60);
    let [was, jump, turned] = [cab.seat()!, 0, false];
    let before = cab.way();
    for (let i = 0; i < 20 * 600 && job.at < 2; i++) {
      const left = turn.stops[job.at]!.s - cab.way();
      const may = Math.min(cab.gauge()!.limit / 3.6, Math.sqrt(1.2 * Math.max(0, left)));
      step(Math.max(-1, Math.min(1, (may - cab.speed()) * 1.2)));
      job.update(0.05, { x: env.x, z: env.z, riding: true, speed: cab.speed(), heading: 0, air: false, hit: 0 });
      const now = cab.seat()!;
      jump = Math.max(jump, Math.hypot(now.x - was.x, now.z - was.z), Math.abs(cab.way() - before));
      [was, before] = [now, cab.way()];
      turned ||= cab.train !== there;
    }
    expect(turned).toBe(true);
    expect(cab.train!.display).toBe('705 Unterrath S');
    expect(jump).toBeLessThan(1.2);
    expect([job.at, paid.length]).toEqual([2, 2]);
    expect(runs.trains.filter((t) => t.hand)).toHaveLength(1);
  });

  it('Benrath Betriebshof: the 701 drives on out of the map, and none disappears close by or at once', () => {
    const { turned, gone, queue } = watch('701', 'Benrath Betriebshof');
    expect(turned).toEqual([]);
    expect(gone.length).toBeGreaterThan(3);
    for (const g of gone) {
      expect(g.d).toBeGreaterThanOrEqual(60);
      expect(g.waited).toBeGreaterThanOrEqual(39.9);
    }
    expect(queue).toBeLessThan(60);
  });
});
