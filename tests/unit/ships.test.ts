// Ships on the Rhine: they keep to the river, to their side and off each other, sail at the right speeds, and the tours call at their stages.
import { describe, expect, it } from 'vitest';
import file from '@region/content/ships/fairway.json';
import fleet from '@region/content/ships/fleet.json';
import { type Cargo, beamOf, lengthOf } from '../../src/water/ships/barges';
import levels from '@region/content/water/levels.json';
import riverFile from '@region/content/water/river.json';
import { River, type RiverFile } from '../../src/water/level/river';
import { CLOSED } from '../../src/water/ships/level';
import { Fairway } from '../../src/water/ships/fairway';
import { ARMS } from '../../src/water/ships/parts';
import { PARTY, WHITE } from '../../src/water/ships/passenger';
import { aside } from '../../src/water/ships/solid';
import { level } from '../../src/water/ships/sound';
import { HALF } from '../../src/water/ships/stages';
import { type Dir, PACE, Ship, ShipTraffic, type Stop } from '../../src/water/ships/traffic';
import { begun, trail } from '../../src/water/ships/wake';

const way = new Fairway(file);

/** The fleet as the game sets it out (src/water/ships/index.ts), without pictures. */
function river(): ShipTraffic {
  const t = new ShipTraffic(way);
  let id = 0;
  for (const dir of [-1, 1] as Dir[]) {
    const list = (dir < 0 ? fleet.barges.up : fleet.barges.down) as Cargo[];
    list.forEach((cargo, i) => {
      const kind = cargo === 'convoy' ? 'convoy' : 'barge';
      const share = ((id * 7) % 10) / 9;
      const { up, down } = PACE[kind];
      t.add(new Ship(id, kind, cargo, cargo, lengthOf(cargo, id), beamOf(cargo), { up: up[0] + (up[1] - up[0]) * share, down: down[0] + (down[1] - down[0]) * share }), ((i + 0.5) / list.length) * way.length, dir);
      id++;
    });
  }
  for (const tour of fleet.tours) {
    const kind = tour.kind as 'white' | 'party';
    const size = kind === 'white' ? WHITE : PARTY;
    const stops: Stop[] = tour.stops.map((q) => {
      if ('turn' in q) return { turn: way.nearest(q.turn![0]!, q.turn![1]!).s };
      const g = fleet.stages.find((p) => p.id === q.stage)!;
      const at = way.nearest(g.x, g.z);
      return { stage: g.id, s: at.s, d: at.d - HALF - size.beam / 2 - 0.45, wait: q.minutes! * 60 };
    });
    const ship = t.add(new Ship(id++, kind, kind, tour.name, size.length, size.beam, { up: PACE[kind].up[0], down: PACE[kind].down[0] }, { stops, sails: tour.sails as 'day' | 'night' }), 25000 + id * 40, 1);
    const first = tour.from ?? 0;
    const q = stops[first]!;
    if ('turn' in q) t.put(ship, q.turn - 900, 1), (ship.stop = first);
    else t.moor(ship, first);
  }
  return t;
}

/** Points down the middle and along both sides of a ship. */
const points = (o: Ship): [number, number][] =>
  Array.from({ length: 11 }, (_, i) => (i / 10 - 0.5) * o.length).flatMap((a) => [-0.5, 0, 0.5].map((b): [number, number] => [o.x - Math.sin(o.heading) * a + Math.cos(o.heading) * b * o.beam, o.z - Math.cos(o.heading) * a - Math.sin(o.heading) * b * o.beam]));
function touches(a: Ship, b: Ship): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > (a.length + b.length) / 2 + 5) return false;
  return points(a).some(([x, z]) => {
    const [dx, dz] = [x - b.x, z - b.z];
    return Math.abs(-dx * Math.sin(b.heading) - dz * Math.cos(b.heading)) < b.length / 2 && Math.abs(dx * Math.cos(b.heading) - dz * Math.sin(b.heading)) < b.beam / 2;
  });
}

describe('ships on the Rhine', () => {
  for (const night of [false, true]) {
    it(`sail for three hours by ${night ? 'night' : 'day'} without touching each other, the banks or going astray`, () => {
      const t = river();
      const seen: string[] = [];
      t.onCall = (o, what) => void seen.push(`${o.name} ${what}`);
      const touching = new Set<string>();
      let [ashore, jumps] = [0, 0];
      const spins = new Set<string>();
      const dt = 0.25;
      for (let i = 0; i < (3 * 3600) / dt; i++) {
        const before = t.ships.map((o) => [o.x, o.z, o.heading, o.s] as const);
        t.step(dt, night);
        t.ships.forEach((o, k) => {
          const [x, z, h, s] = before[k]!;
          if (Math.abs(o.s - s) > way.length / 2) return; // a barge that leaves the world comes in at the other end
          const m = Math.hypot(o.x - x, o.z - z);
          if (m > 8 * dt) jumps++;
          const spin = Math.abs(Math.atan2(Math.sin(o.heading - h), Math.cos(o.heading - h)));
          if (spin > 0.03) spins.add(`${o.name} ${o.doing} ${spin.toFixed(2)}`);
        });
        if (i % 40) continue;
        for (const a of t.ships) {
          if (a.s > 200 && a.s < way.length - 200) for (const [x, z] of points(a)) {
            const n = way.nearest(x, z);
            if (Math.abs(n.d) > way.room(n.s, n.d > 0 ? 1 : -1) - 4) ashore++;
          }
          for (const b of t.ships) if (a.id < b.id && touches(a, b)) touching.add(`${a.name}/${b.name} ${a.doing}/${b.doing}`);
        }
      }
      expect([...touching]).toEqual([]);
      expect({ ashore, jumps }).toEqual({ ashore: 0, jumps: 0 });
      expect([...spins]).toEqual([]);
      const mine = fleet.tours.filter((q) => (q.sails === 'night') === night);
      for (const q of mine) for (const what of q.stops.some((p) => 'stage' in p) ? ['leaves', 'arrives', 'turns'] : ['turns']) expect(seen).toContain(`${q.name} ${what}`);
      for (const q of fleet.tours) if (!mine.includes(q) && q.stops.every((p) => 'stage' in p)) expect(seen.filter((l) => l.startsWith(q.name))).toEqual([]);
    }, 120_000);
  }

  it('have water under them at low water, on their lanes and at the stages, and lie in harbour at the highest', () => {
    const river = new River(riverFile as unknown as RiverFile);
    const low = (levels.levels.low - levels.gauge.normal) / 100;
    const deep = (s: number, d: number): number => { const p = way.at(s, d); return river.surface(p.x, p.z) + low - river.bed(p.x, p.z); };
    const dry: string[] = [];
    for (let s = 200; s < way.length - 200; s += 20) for (const dir of [-1, 1] as Dir[]) for (const side of [-6, 0, 6]) {
      const m = deep(s, way.lane(s, dir) + side);
      if (m < 2) dry.push(`${s} ${dir} ${m.toFixed(1)}`);
    }
    expect(dry).toEqual([]);
    for (const g of fleet.stages) {
      const at = way.nearest(g.x, g.z);
      for (const a of [-WHITE.length / 2, 0, WHITE.length / 2]) expect(deep(at.s + a, at.d - HALF - WHITE.beam), `${g.id} ${a}`).toBeGreaterThan(1.3);
    }
    expect((levels.levels.high - levels.gauge.normal) / 100).toBeGreaterThan(CLOSED.all);
  });

  it('barges make 8 to 10 km/h upstream and 18 to 20 downstream', () => {
    const t = river();
    for (const o of t.ships.filter((q) => q.kind === 'barge')) {
      const kmh = o.cruise * 3.6;
      expect(kmh).toBeGreaterThanOrEqual(o.dir < 0 ? 8 : 18);
      expect(kmh).toBeLessThanOrEqual(o.dir < 0 ? 10 : 20);
    }
  });

  it('a wake lies behind the ship and the same whether it came or was put there', () => {
    const a = begun((m) => ({ x: -m, z: 0 }));
    for (let i = 0; i < 400; i++) trail(a, i * 0.1, 0, 0.1, { x: 0, z: 0 });
    for (let i = 1; i < a.points.length; i++) expect(a.points[i - 1]!.x - a.points[i]!.x).toBeCloseTo(7, 0);
  });

  it('a swimmer in the way is taken aside to the nearer side, one beside the ship is left alone', () => {
    const ship = { x: 0, z: 0, heading: 0, length: 100, beam: 11 };
    expect(aside(ship, { x: 2, z: -55 }, 0.1)!.x).toBeGreaterThan(2);
    expect(aside(ship, { x: -5, z: 0 }, 0.1)!.x).toBeLessThan(-5);
    expect(aside(ship, { x: 9, z: 0 }, 0.1)).toBeNull();
    expect(aside(ship, { x: 0, z: -80 }, 0.1)).toBeNull();
    let p = { x: 0.1, z: -60 };
    for (let i = 0; i < 1200; i++) (p = aside({ ...ship, z: -i / 12 }, p, 1 / 60) ?? p); // a barge at 5 m/s
    expect(p.x).toBeGreaterThan(6);
  });

  it('music fades with the distance', () => {
    expect(level(30, 40, 700)).toBe(1);
    expect(level(300, 40, 700)).toBeLessThan(level(150, 40, 700));
    expect(level(700, 40, 700)).toBe(0);
  });

  it('nobody in the crowd holds up one arm alone', () => {
    for (const [pose, arms] of Object.entries(ARMS)) {
      const up = arms.filter(([, hand]) => hand![1]! > 0);
      expect([0, 2], pose).toContain(up.length);
      // and a raised one is bent: elbow well out of the line from shoulder to hand
      for (const [e, h] of up) expect(Math.abs(e![0]! * h![1]! - e![1]! * h![0]!) / Math.hypot(h![0]!, h![1]!), pose).toBeGreaterThan(0.1);
    }
  });
});
