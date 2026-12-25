// The line job without a browser: doors, people, timetable, mood and pay on a made-up vehicle, and the bus
// of the road on the lines of 2005.
import { describe, expect, it } from 'vitest';
import { busTurns, pointAt, RAW_TURNS, RoadBus, type Wheel } from '../../../src/game/street/jobs/bus';
import type { Manifest } from '../../../src/core/types';
import type { Roads } from '../../../src/game/street/jobs/addresses';
import { carryOn, cityWays, pieces, poseAt, stopPlace, wayBack } from '../../../src/game/street/jobs/carry';
import { crowdAt } from '../../../src/game/street/jobs/crowd';
import { Duty } from '../../../src/game/street/jobs/duty';
import { dueAt, LineJob, lineName, moodFactor, stopPay, type LineTurn, type LineVehicle } from '../../../src/game/street/jobs/line';
import { keepOf, termini } from '../../../src/game/street/jobs/line-kind';
import type { Me } from '../../../src/game/street/jobs/work';

const DT = 1 / 20;
const turn: LineTurn = { ref: '1', to: 'Ende', mode: 'bus', length: 12, stops: [0, 300, 600].map((s, i) => ({ name: `Halt ${i}`, x: s, z: 0, s, side: 'right' as const })) };

/** A vehicle that is where one says. */
class Toy implements LineVehicle {
  s = 0;
  v = 0;
  side = 0;
  across = false;
  away = false;
  inside = true;
  held = false;
  red = false;
  door: 'closed' | 'open' = 'closed';
  turns = () => [turn];
  begin = () => {};
  driven = () => this.inside;
  speed = () => this.v;
  way = () => this.s;
  off = () => this.side;
  askew = () => this.across;
  lost = () => this.away;
  doors = (open: boolean) => ((this.door = open ? 'open' : 'closed'), true);
  doorState = () => this.door;
  hold = (on: boolean) => void (this.held = on);
  ranRed = () => this.red && !(this.red = false);
}

function start(length = 12, on = false) {
  const toy = new Toy();
  const paid: number[] = [];
  const said: string[] = [];
  if (on) toy.s = -200;
  const job = new LineJob({ ...turn, length, ...(on && { from: { s: -200 } }) }, toy, { pay: (c) => void paid.push(c), say: (t) => void said.push(t) }, () => 0.5, on);
  const me = (): Me => ({ x: toy.s, z: 0, riding: true, speed: toy.v, heading: 0, air: false, hit: 0 });
  const run = (seconds: number, over: Partial<Me> = {}) => {
    for (let t = 0; t < seconds; t += DT) job.update(DT, { ...me(), ...over });
  };
  /** Stands there and does nothing. */
  const serve = () => {
    toy.v = 0;
    run(7);
  };
  return { toy, paid, said, job, run, serve };
}

describe('the line job', () => {
  it('serves every stop by standing there: doors by themselves, full mood, punctual, paid at each', () => {
    const { toy, paid, job, run, serve } = start();
    serve();
    expect(job.at).toBe(1);
    expect(job.load).toBeGreaterThan(0);
    for (const n of [1, 2]) {
      toy.s = n * 300 - 50;
      toy.v = 10;
      run(dueAt(turn, n) - job.time!);
      toy.s = n * 300;
      serve();
      expect(paid.length).toBe(n + 1);
    }
    expect(job.end).toMatchObject({ title: 'Endstation', won: true, points: 100 });
    expect(job.load).toBe(0);
    expect(paid.reduce((a, b) => a + b, 0)).toBe(job.earned);
  });
  it('counts within 12 m along the road and 4 m to the side, a long one within 15 m, after a second', () => {
    const served = (s: number, side: number, length = 12, v = 0) => {
      const { toy, job, run } = start(length);
      Object.assign(toy, { s, side, v });
      run(0.7);
      expect(toy.held).toBe(false);
      run(0.6);
      expect(job.at).toBe(0);
      return toy.held;
    };
    for (const s of [-11.5, 0, 11.5]) expect(served(s, 3.8)).toBe(true);
    expect(served(13, 0)).toBe(false);
    expect(served(-14, 0, 18)).toBe(true);
    expect(served(0, 4.5)).toBe(false);
    expect(served(0, 0, 12, 0.7)).toBe(true); // it still rolls a little
    expect(served(0, 0, 12, 1.2)).toBe(false);
  });
  it('says what is missing while it stands at a stop and that does not count', () => {
    const missing = (over: Partial<Toy>) => {
      const { toy, said, job, run } = start();
      said.length = 0;
      Object.assign(toy, over);
      run(1);
      expect(said.length).toBe(1);
      expect(job.board().note).toContain(said[0]!.replace(/^Halt 0: /, '').replace(/\.$/, ''));
      return said[0]!;
    };
    expect(missing({ s: -20 })).toContain('weiter vor, noch 20 m');
    expect(missing({ s: 18 })).toContain('zu weit, 18 m zurück');
    expect(missing({ side: 6 })).toContain('näher an den Bordstein');
    const { toy, job } = start();
    toy.v = 5;
    expect(job.board().note).toContain('erst anhalten');
  });
  it('at the first stop he may face the way he came; at a later one he stands in the direction of the line', () => {
    const { toy, said, job, run } = start();
    toy.across = true;
    run(1.2);
    expect(toy.held).toBe(true);
    toy.across = false;
    run(12);
    said.length = 0;
    toy.across = true;
    toy.s = job.turn.stops[1]!.s;
    run(3);
    expect(toy.held).toBe(false);
    expect(said.join()).toContain('gerade hinstellen');
  });
  it('holds the vehicle while the doors are open, about three seconds, and only then', () => {
    const { toy, run } = start();
    run(1.2);
    expect(toy.held).toBe(true);
    let open = 0;
    for (let t = 0; t < 8; t += DT) {
      run(DT / 2);
      if (toy.door === 'open') open += DT;
    }
    expect(open).toBeGreaterThan(2);
    expect(open).toBeLessThan(4.5);
    expect(toy.held).toBe(false);
  });
  it('a stop left out costs mood and money, and the line goes on', () => {
    const { toy, job, run, serve } = start();
    serve();
    const mood = job.mood.value;
    toy.s = 330;
    toy.v = 10;
    run(0.1);
    expect(job.at).toBe(2);
    expect(job.mood.value).toBeLessThan(mood);
    toy.s = 600;
    serve();
    expect(job.end!.lines[0]).toContain('2 / 3');
  });
  it('a red light, a blow and driving off with open doors spoil the mood', () => {
    const { toy, job, run } = start();
    toy.red = true;
    run(0.1);
    expect(job.mood.value).toBeCloseTo(0.9);
    run(DT / 2, { hit: 6 });
    expect(job.mood.value).toBeLessThan(0.8);
    toy.v = 0;
    run(1.3);
    const before = job.mood.value;
    toy.v = 3;
    run(0.4); // a nudge
    toy.v = 0;
    run(0.2);
    expect(toy.door).toBe('open');
    toy.v = 3;
    run(1);
    expect(toy.door).toBe('closed');
    expect(job.mood.value).toBeLessThan(before);
  });
  it('left alone it ends, and what the stops paid stays', () => {
    const { toy, paid, job, run, serve } = start();
    serve();
    toy.inside = false;
    run(31);
    expect(job.end).toMatchObject({ title: 'Abgestellt', won: false });
    expect(paid).toEqual([job.earned]);
    expect(job.earned).toBeGreaterThan(0);
  });
  it('driven on from the way: people on board, the first stop ahead pays, getting out ends it without a plate', () => {
    const { toy, paid, said, job, run, serve } = start(12, true);
    expect(said[0]).toContain('Linie 1 → Ende (bis Halt 2) · nächster Halt: Halt 0');
    expect(job.load).toBeGreaterThan(0);
    expect(job.time).toBe(0);
    toy.v = 8;
    run(5);
    toy.s = 0;
    serve();
    expect(job.at).toBe(1);
    expect(paid.length).toBe(1);
    toy.inside = false;
    run(2);
    expect(job.end).toMatchObject({ won: false, quiet: true });
    expect(said[said.length - 1]).toContain('1 Haltestelle');
  });
  it('driven on, it ends when the bus has left its line, and at the last stop with a plate but no best result', () => {
    const gone = start(12, true);
    gone.toy.away = true;
    gone.run(2);
    expect(gone.job.end).toMatchObject({ quiet: true });
    const { toy, job, serve } = start(12, true);
    for (const n of [0, 1, 2]) {
      toy.s = n * 300;
      serve();
    }
    expect(job.end).toMatchObject({ title: 'Endstation', won: true });
    expect(job.end!.points).toBeUndefined();
    expect(job.end!.quiet).toBeUndefined();
  });
  it('says one destination, and once where the line ends before it', () => {
    const name = (to: string, last: string) => lineName({ ref: '789', to, stops: [{ name: last, x: 0, z: 0, s: 0, side: 'right' }] });
    expect(name('Monheim', 'Kantstraße')).toBe('Linie 789 → Monheim (bis Kantstraße)');
    expect(name('Monheim', 'Monheim, Busbahnhof')).toBe('Linie 789 → Monheim');
    expect(name('Hbf', 'Hauptbahnhof')).toBe('Linie 789 → Hbf');
  });
  it('the way back: empty, and the clock starts at its first departure', () => {
    const toy = new Toy();
    const job = new LineJob({ ...turn, from: { s: 0 }, fresh: true }, toy, { pay: () => {}, say: () => {} }, () => 0.5, true);
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += DT) job.update(DT, { x: toy.s, z: 0, riding: true, speed: toy.v, heading: 0, air: false, hit: 0 });
    };
    toy.s = -100;
    run(60);
    expect([job.time, job.load, job.aboard()]).toEqual([null, 0, { load: 0, change: null }]);
    toy.s = 0;
    run(2);
    expect(job.aboard()).toEqual({ load: 4, change: { inward: 4, outward: 0 } });
    run(5);
    expect(job.at).toBe(1);
    expect(job.board().bars[0]!.text).toMatch(/^1:0/); // 300 m and a stay, not 0:00
  });
  it('an ordinary leg with firm braking, a bend and one bump leaves the mood near 90 %', () => {
    const { job } = start(12, true);
    let [v, heading] = [0, 0];
    const go = (seconds: number, a: number, turns = 0, hit = 0) => {
      for (let t = 0; t < seconds; t += DT) {
        v = Math.max(0, v + a * DT);
        heading += turns * DT;
        job.update(DT, { x: 0, z: 0, riding: true, air: false, speed: v, heading, hit: t < DT ? hit : 0 });
      }
    };
    go(8, 1.7);
    go(1.5, -5.5); // a hard stop at a light
    go(4, 1.7);
    go(3, 0, 0.42); // round a corner, a little too fast
    go(4, 1.7);
    go(5, 0, 0, 3); // the bump
    go(4, -4);
    expect(job.mood.value).toBeGreaterThan(0.85);
    expect(job.mood.value).toBeLessThan(0.98);
  });
  it('a line bus is no theft while its line is driven, standing about is none either, driving off with it is', () => {
    const duty = new Duty();
    const run = (seconds: number, seat: string | null, speed: number, serving: boolean): boolean => {
      let taken = false;
      for (let t = 0; t < seconds; t += DT) taken = duty.update(DT, seat, speed, serving) || taken;
      return taken;
    };
    expect(run(600, 'b', 12, false)).toBe(false); // no such bus
    duty.take('b');
    expect(run(600, 'b', 12, true)).toBe(false);
    expect(run(300, 'b', 0, true)).toBe(false); // a queue
    expect(run(40, null, 1, false)).toBe(false); // out at a stop, and in again
    expect(run(600, 'b', 12, true)).toBe(false);
    expect(run(24, 'b', 12, false)).toBe(false);
    expect(run(2, 'b', 12, false)).toBe(true); // 300 m
    expect(run(100, 'b', 12, false)).toBe(false); // once
    duty.take('b');
    expect(run(300, 'b', 0, false)).toBe(false); // it stands at the last stop
    expect(run(1, 'b', 5, false)).toBe(true);
  });
  it('those who wait stand beside the lane, never on it, and look at it', () => {
    // the road ends 1.6 m right of the mark; the bus drives towards -z
    const world = { standAt: () => 0, roadLiftAt: (x: number) => (x < 1.6 ? 0.1 : 0) };
    const spots = crowdAt(world, { room: (_x, z) => z < 6 }, { x: 0, z: 0, heading: 0 });
    expect(spots.length).toBe(4); // a wall behind the fifth
    for (const s of spots) {
      expect(s.x).toBeGreaterThan(2.1);
      expect(s.x).toBeLessThan(4);
      expect(-Math.sin(s.heading)).toBeLessThan(-0.8);
    }
    expect(crowdAt({ standAt: () => null, roadLiftAt: () => 0 }, { room: () => true }, { x: 0, z: 0, heading: 0 })).toEqual([]);
  });
  it('pays punctual before late, long before short, and a good mood', () => {
    expect(stopPay(400, 10, false)).toBeGreaterThan(stopPay(400, 25, false));
    expect(stopPay(400, -50, false)).toBeLessThan(stopPay(400, 25, false));
    expect(stopPay(400, 100, false)).toBeLessThan(stopPay(400, 50, false));
    expect(stopPay(400, 0, true)).toBeGreaterThan(stopPay(400, 0, false));
    expect(moodFactor(1)).toBe(1);
    expect(moodFactor(0)).toBeCloseTo(0.6);
  });
});

/** A road everywhere, 8 m wide, right under one's feet. */
const everywhere = (x1 = 4000): Roads => ({
  bounds: { x0: -11000, x1, z0: -9000, z1: 4000 },
  nearestRoad: (x: number, z: number) => ({ x, z, heading: 0, class: 'tertiary', name: 'Straße', width: 8, distance: 0 }),
  roadSpots: () => [],
  route: (a: { x: number; z: number }, b: { x: number; z: number }) => ({ points: [a, b] }),
}) as unknown as Roads;

describe('the bus lines of 2005', () => {
  it('has the southern lines, with stops in order on their way', () => {
    const turns = busTurns(everywhere());
    expect(new Set(turns.map((t) => t.ref))).toEqual(new Set(RAW_TURNS.map((t) => t.ref)));
    for (const t of turns) {
      t.stops.forEach((s, i) => {
        if (i) expect(s.s).toBeGreaterThan(t.stops[i - 1]!.s);
        const p = pointAt(t.line, s.s);
        expect(Math.hypot(p.x - s.x, p.z - s.z), `${t.ref} ${s.name}`).toBeLessThan(14);
        // the mark is to the right of the way
        expect((s.x - p.x) * Math.cos(s.heading) - (s.z - p.z) * Math.sin(s.heading)).toBeGreaterThan(-5);
      });
    }
    expect(new Set(turns.map(keepOf)).size).toBe(turns.length);
    const places = termini(turns);
    expect(new Set(places.map((p) => p.id)).size).toBe(places.length);
  });
  it('a line that leaves the world keeps the piece inside', () => {
    const [all, cut] = [busTurns(everywhere()), busTurns(everywhere(500))];
    const n = (list: typeof all, ref: string) => Math.max(0, ...list.filter((t) => t.ref === ref).map((t) => t.stops.length));
    expect(n(cut, '730')).toBeLessThan(n(all, '730'));
    for (const t of cut) for (const s of t.stops) expect(s.x).toBeLessThan(500);
  });
  it('stands at a stop with its nose, in the right direction, and passes a red lamp once', () => {
    const line = busTurns(everywhere())[0]!;
    const first = line.stops[0]!;
    const at = { x: 0, z: 0, heading: first.heading, kind: 'bus' };
    let lamp: ReturnType<NonNullable<Wheel['lamp']>> = null;
    let speed = 0;
    const bus = new RoadBus(everywhere(), { bus: () => at, speed: () => speed, still: () => {}, lamp: () => lamp }, [line]);
    bus.begin(line);
    bus.next(0);
    at.x = first.x + Math.sin(first.heading) * 5.2;
    at.z = first.z + Math.cos(first.heading) * 5.2;
    expect(bus.way()).toBeCloseTo(first.s, 1);
    expect(bus.off()).toBeLessThan(0.1);
    expect(bus.turns()[0]!.stops[0]!.name).toBe(first.name);
    expect(bus.doors(true)).toBe(true);
    bus.step(1.1);
    expect(bus.doorState()).toBe('open');
    expect(bus.askew()).toBe(false);
    at.heading += Math.PI;
    expect(bus.askew()).toBe(true);
    speed = 8;
    const id = {};
    for (const before of [4, 1, -1, -4, -7]) {
      lamp = { id, before, red: true };
      bus.step(0.1);
    }
    expect(bus.ranRed()).toBe(true);
    expect(bus.ranRed()).toBe(false);
  });
});

describe('a bus out of the traffic', () => {
  const world: Roads = { ...everywhere(), bounds: { x0: -20000, x1: 20000, z0: -20000, z1: 20000 } };
  const nose = (way: (typeof ways)[number], s: number) => poseAt(way, s);
  const ways = cityWays();
  it('drives its own line on, from everywhere on all 77 of them: the next stop is the next of that line', () => {
    expect(ways.length).toBe(77);
    let asked = 0;
    for (const way of ways) {
      for (let n = 0; n + 1 < way.stops.length; n++) {
        const [a, b] = [way.stops[n]!, way.stops[n + 1]!];
        if (b.s - a.s < 60) continue;
        const s = (a.s + b.s) / 2;
        const turn = carryOn(world, { line: way.ref, to: way.to, kind: 'bus' }, nose(way, s))!;
        asked++;
        expect(turn, `${way.ref} ${way.to} ${b.name}`).toBeTruthy();
        expect(turn.ref).toBe(way.ref);
        expect(turn.stops.every((q, i) => !i || q.s > turn.stops[i - 1]!.s)).toBe(true);
        // where a line comes by twice the earlier pass is meant
        expect(turn.stops.some((q) => q.name === b.name), `${way.ref} ${way.to} ${b.name}`).toBe(true);
        if (turn.to === way.to && Math.abs(turn.from!.s - s) < 5) expect(turn.stops[0]!.name).toBe(b.name);
      }
    }
    expect(asked).toBeGreaterThan(1200);
  });
  it('a stop on a bus lane or a bridge stays there, and is not put on the road beside it', () => {
    const straight = { points: [{ x: 0, z: 0, s: 0 }, { x: 0, z: -200, s: 200 }] }; // north
    const beside = (far: number): Roads => ({ ...world, roadSpots: (_x, _z, o) => [{ x: far, z: -100, heading: 0, class: 'tertiary', name: null, width: 8, distance: far }].filter((r) => r.distance <= (o?.maxDistance ?? 0)) });
    expect(stopPlace(beside(11), straight, { name: 'B', s: 100 }).x).toBeCloseTo(0.8);
    expect(stopPlace(beside(0), straight, { name: 'B', s: 100 }).x).toBeCloseTo(2.4);
    expect(stopPlace(beside(8), straight, { name: 'B', s: 100 }).x).toBeCloseTo(10.4); // the line is drawn beside its road
  });
  it('every stop has a name; those without one in the data are at the main station', () => {
    const station = ways.flatMap((w) => w.stops.filter((s) => s.name === 'Hauptbahnhof').map((s) => poseAt(w, s.s)));
    expect(station.length).toBeGreaterThan(20);
    for (const p of station) expect(Math.hypot(p.x + 5200, p.z + 7720)).toBeLessThan(200);
    expect(ways.flatMap((w) => w.stops).filter((s) => !s.name || s.name.startsWith('('))).toEqual([]);
  });
  it('ends before the part of the town that is not built', () => {
    const way = ways.find((w) => w.ref === '730' && w.to === 'Freiligrathplatz')!;
    const edge = poseAt(way, way.stops[5]!.s);
    const small: Roads = { ...world, nearestRoad: (x, z, o) => (Math.hypot(x - edge.x, z - edge.z) < 5 ? null : world.nearestRoad(x, z, o)) };
    const turn = carryOn(small, { line: way.ref, to: way.to, kind: 'bus' }, nose(way, way.stops[1]!.s + 20))!;
    expect(turn.stops.map((s) => s.name)).toEqual(way.stops.slice(2, 5).map((s) => s.name));
  });
  it('a line with a hole in the middle is only the piece one is on: never into a square that does not exist', () => {
    // the squares under the 730 and the 829 that the world of 25 December 2026 does not have
    const missing = new Set('-27_-25 -26_-25 -26_-24 -25_-24 -25_-22 -25_-21 -24_-22 -24_-16 -15_-27 -14_-27 -13_-27 -12_-28 -12_-27 -11_-28 -10_-28 -10_-27 -10_-26 -9_-26 -9_-25 -8_-25 -7_-25 -7_-24 -7_-23'.split(' '));
    const tiles = Array.from({ length: 60 * 60 }, (_, i) => [(i % 60) - 40, Math.floor(i / 60) - 40] as const).filter(([a, b]) => !missing.has(`${a}_${b}`)).map(([a, b]) => ({ x0: a * 500, z0: b * 500 }));
    const holed: Roads = { ...world, manifest: { tileSize: 500, tiles: tiles as Manifest['tiles'] } };
    const find = (ref: string, to: string) => ways.find((w) => w.ref === ref && w.to === to)!;
    const ends = (w: (typeof ways)[number]) => pieces(holed, w).map((p) => [p.stops.length, p.stops[0]!.name, p.stops[p.stops.length - 1]!.name]);
    const [south, north] = [find('730', 'Südallee'), find('730', 'Freiligrathplatz')];
    expect(ends(south)).toEqual([[3, 'Freiligrathplatz', 'Falkenweg'], [41, 'Rather Broich', 'Südallee']]);
    expect(ends(north)).toEqual([[40, 'Südallee', 'Rather Broich'], [3, 'Falkenweg', 'Freiligrathplatz']]);
    expect(ends(find('829', 'Meerbusch Haus Meer'))).toEqual([[5, 'Vogesenstraße', 'Am Wildpfad']]);
    expect(ends(find('829', 'Neuss Am Kaiser'))).toEqual([[5, 'Am Wildpfad', 'Vogesenstraße']]);
    const from = (w: (typeof ways)[number], name: string) => carryOn(holed, { line: w.ref, to: w.to, kind: 'bus' }, nose(w, w.stops.find((s) => s.name === name)!.s + 5));
    // Stevie's bus gets to its last stop; the other way it ends before the hole, and goes back from there
    expect(from(south, 'Benrather Marktplatz')!.stops.at(-1)!.name).toBe('Südallee');
    const turn = from(north, 'Benrather Marktplatz')!;
    expect(turn.stops.at(-1)!.name).toBe('Rather Broich');
    expect(lineName(turn)).toBe('Linie 730 → Freiligrathplatz (bis Rather Broich)');
    expect(wayBack(holed, { ref: '730', to: north.to, kind: 'bus' }, turn.stops.at(-1)!)!.stops.map((s) => s.name)).toEqual(pieces(holed, south)[1]!.stops.map((s) => s.name));
    // a piece of two stops is no line: Brühler Weg and Poststraße
    expect(from(find('829', 'Meerbusch Haus Meer'), 'Poststraße')).toBeNull();
  });
  it('one that stands at a stop makes for the one after it', () => {
    const way = ways.find((w) => w.ref === '834')!;
    const turn = carryOn(world, { line: '834', to: way.to, kind: 'bus' }, nose(way, way.stops[3]!.s - 1))!;
    expect(turn.stops[0]!.name).toBe(way.stops[4]!.name);
  });
  it('one that has been turned round is on the other direction; one of no line is on none', () => {
    const [there, back] = ways.filter((w) => w.ref === '834');
    const at = nose(back!, back!.stops[2]!.s + 40);
    expect(carryOn(world, { line: '834', to: there!.to, kind: 'bus' }, at)!.to).toBe(back!.to);
    expect(carryOn(world, { line: '999', kind: 'bus' }, at)).toBeNull();
    expect(carryOn(world, { line: '834', kind: 'bus' }, { x: 9000, z: 9000, heading: 0 })).toBeNull();
  });
  it('goes back from the last stop where the other direction begins near it', () => {
    let back = 0;
    for (const way of ways) {
      const end = poseAt(way, way.stops[way.stops.length - 1]!.s);
      const turn = wayBack(world, { ref: way.ref, to: way.to, kind: 'bus' }, end);
      if (!turn) continue;
      back++;
      expect(Math.hypot(turn.stops[0]!.x - end.x, turn.stops[0]!.z - end.z)).toBeLessThan(310);
    }
    console.log(`way back at ${back} of ${ways.length} last stops`);
    expect(back).toBeGreaterThan(20);
  });
  it('RoadBus reads the line from the display, and is lost far from it', () => {
    const way = ways.find((w) => w.ref === '721')!;
    const at = { ...poseAt(way, way.stops[5]!.s + 60), kind: 'bus', line: '721', to: way.to };
    const bus = new RoadBus(world, { bus: () => at, speed: () => -1, still: () => {} }, []);
    const turn = bus.onward()!;
    expect(turn.stops[0]!.name).toBe(way.stops[6]!.name);
    bus.begin(turn);
    bus.next(0);
    expect(bus.speed()).toBe(1);
    expect(bus.way()).toBeLessThan(turn.stops[0]!.s);
    expect(bus.lost()).toBe(false);
    at.x += 5000;
    expect(bus.lost()).toBe(true);
  });
});
