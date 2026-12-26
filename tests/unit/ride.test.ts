// Riding along as a passenger: in at a stop, on through the stops of the line, out at any of them.
import { describe, expect, it } from 'vitest';
import data from '@region/content/traffic/rails/lines.json';
import { RoadNetwork } from '../../src/world/roads';
import { Lanes } from '../../src/traffic/lanes';
import type { RailLine } from '../../src/traffic/rails/path';
import { words } from '../../src/traffic/rails/ride';
import { Seat } from '../../src/traffic/rails/ride/seat';
import { RailRuns } from '../../src/traffic/rails/runs';
import { samePlatform } from '../../src/world/stations/plan';
import { TrafficSim, type Surroundings } from '../../src/traffic/sim';

const DT = 1 / 30;
const LINES = data.lines as unknown as RailLine[];

/** A line alone in the world, the player beside the body `body` of its train at a stop. */
function waiting(ref: string, to: string, name: string, body: number) {
  const sim = new TrafficSim(new Lanes(new RoadNetwork([]), { x0: -9000, x1: 9000, z0: -9000, z1: 9000 }), [], () => 0, new Set(), () => 0.5);
  const line = LINES.find((l) => l.ref === ref && l.to === to)!;
  const world = { there: true };
  const runs = new RailRuns(sim, [line], () => world.there, () => 0.1);
  const at = runs.tracks[0]!.path.spot(line.stops.find((s) => s.name === name)!.s);
  const env: Surroundings = { x: at.x, z: at.z, budget: 0, people: [], bodies: [], sees: () => false };
  const seat = new Seat({ trains: () => runs.trains, ground: () => 40 });
  const step = (): void => {
    const p = seat.place();
    if (p) [env.x, env.z] = [p.x, p.z];
    runs.update(DT, env);
    sim.step(DT, env);
  };
  const here = () => runs.trains.find((t) => t.staying > 5 && t.v === 0 && Math.hypot(t.x - at.x, t.z - at.z) < 90);
  for (let i = 0; i < 700 / DT && !here(); i++) step();
  const train = here()!;
  const b = train.boxes()[body]!;
  const me = { x: b.x + Math.cos(b.heading) * (b.halfWidth + 2), y: b.y!, z: b.z - Math.sin(b.heading) * (b.halfWidth + 2) };
  return { seat, step, train, me, line, world };
}

describe('a passenger', () => {
  it('rides the S-Bahn through every stop and gets out at the one he wants', () => {
    const { seat, step, train, me, line } = waiting('S6', 'Köln', 'Düsseldorf-Benrath', 1);
    const offer = seat.offer(me)!;
    expect(offer).toMatchObject({ train, body: 1 });
    seat.board(offer.train, offer.body);
    expect(seat.halt()).toMatchObject({ name: 'Düsseldorf-Benrath', here: true, last: false });
    const names = line.stops.map((s) => s.name);
    const seen: string[] = [];
    for (let i = 0; i < 900 / DT && !seat.mustLeave(); i++) {
      step();
      const h = seat.halt()!;
      if (h.here && seen[seen.length - 1] !== h.name) seen.push(h.name);
      if (train.v > 1) expect(seat.mayLeave()).toBe(false);
    }
    expect(seen).toEqual(names.slice(names.indexOf('Düsseldorf-Benrath')));
    expect(names, 'the whole line in the built area').toHaveLength(11);
    const out = seat.leave()!;
    expect(train.away(out.x, out.z)).toBeLessThan(2);
    expect(seat.train).toBeNull();
  });

  it('is let in from a few metres away and below, until the train leaves', () => {
    const { seat, step, train } = waiting('S6', 'Essen', 'Düsseldorf-Reisholz', 0);
    const at = (body: number, off: number, down: number) => {
      const b = train.boxes()[body]!;
      const d = b.halfWidth + off;
      return { x: b.x + Math.cos(b.heading) * d, y: b.y! - down, z: b.z - Math.sin(b.heading) * d };
    };
    train.boxes().forEach((_, body) => expect(seat.offer(at(body, 5.5, 3.5)), `coach ${body}`).toMatchObject({ train }));
    expect(seat.offer(at(1, 7, 0)), 'too far').toBeNull();
    while (train.staying > 0.1) step();
    expect(seat.offer(at(1, 2, 0)), 'in the last moment').toMatchObject({ train });
  });

  it('is let in from anywhere on the platform beside the train, however wide it is', () => {
    for (const [to, name] of [['Köln', 'Düsseldorf-Derendorf'], ['Köln', 'Düsseldorf-Garath'], ['Köln', 'Düsseldorf-Reisholz'], ['Essen', 'Düsseldorf-Benrath'], ['Essen', 'Düsseldorf Wehrhahn'], ['Essen', 'Düsseldorf-Reisholz']] as const) {
      const { seat, train } = waiting('S6', to, name, 0);
      let far = 0;
      train.boxes().forEach((b) => {
        const [s, c] = [Math.sin(b.heading), Math.cos(b.heading)];
        for (const side of [-1, 1]) for (let off = 0.8; off < 13; off += 0.4) {
          const d = side * (b.halfWidth + off);
          const at = { x: b.x + c * d, y: b.y! + 0.9, z: b.z - s * d };
          const first = side * (b.halfWidth + 0.8);
          if (!samePlatform(at.x, at.z, b.x + c * first, b.z - s * first)) continue;
          expect(seat.offer(at), `${to} ${name}, ${off.toFixed(1)} m beside it`).toMatchObject({ train });
          far = Math.max(far, off);
        }
      });
      expect(far, `${to} ${name}: a platform beside the train`).toBeGreaterThan(3);
    }
  });

  it('gets out where the platform is', () => {
    for (const [name, side] of [['Düsseldorf-Benrath', -1], ['Düsseldorf-Reisholz', 1]] as const) {
      const { seat, train, me } = waiting('S6', 'Köln', name, 1);
      seat.board(train, seat.offer(me)!.body);
      const p = seat.place()!;
      const out = seat.leave()!;
      const right = (out.x - p.x) * Math.cos(p.heading) - (out.z - p.z) * Math.sin(p.heading);
      expect(Math.sign(right), name).toBe(side);
    }
  });

  it('stays in his train where the ground is not loaded yet', () => {
    const { seat, step, train, me, world } = waiting('S6', 'Köln', 'Düsseldorf-Benrath', 1);
    seat.board(train, seat.offer(me)!.body);
    world.there = false;
    for (let i = 0; i < 60 / DT; i++) step();
    expect(train.v).toBeGreaterThan(5);
    expect(seat.mustLeave()).toBe(false);
  });

  it('gets into a tram behind its front, where the cab is not', () => {
    const { seat, train, me } = waiting('701', 'Benrath Betriebshof', 'Schloss Benrath', 1);
    expect(seat.offer(me)).toMatchObject({ train });
    const b = train.boxes()[0]!;
    expect(seat.offer({ x: b.x + Math.cos(b.heading) * 2.4, y: b.y!, z: b.z - Math.sin(b.heading) * 2.4 })).toBeNull();
    expect(seat.offer({ ...me, y: me.y - 5 }), 'not from the street under the bridge').toBeNull();
  });

  it('reads the line and the next stop', () => {
    expect(words('S6', 'Köln', { name: 'Garath', metres: 1240, here: false, last: false })).toBe('S6 Köln · Nächster Halt: Garath · 1,2 km');
    expect(words('S6', 'Köln', { name: 'Hellerhof', metres: 0, here: true, last: true })).toBe('S6 Köln · Endstation Hellerhof');
  });
});
