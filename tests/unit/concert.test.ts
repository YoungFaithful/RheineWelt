// The concert in the arena without a picture: the hall one can walk in, its doors, the gates before it, the ticket, the queue.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import hall from '@region/content/concert/hall.json';
import { loadEvents, runAt } from '../../src/game/calendar/events';
import { numberOf } from '../../src/game/calendar/dates';
import { MESSAGES } from '../../src/game/street/career/story';
import { DOORS, WALK, CROWN, doorInto, doorNear, toStage } from '../../src/game/events/concert/doors';
import { asideOf, fromStage, guests, hides, onFloor, STAGE, TOWERS } from '../../src/game/events/concert/plan';
import { GATES, OUT, FRONT_LENGTH, gateNear, headingInHall, onFront, outAt, toHall, toWorld } from '../../src/game/events/concert/place';
import { GATE, Queue } from '../../src/game/events/concert/queue';
import { atGate } from '../../src/game/events/concert/ticket';
import { arrival, walls } from '../../src/game/events/concert/walls';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';

const everybody = guests(hall.seed);

describe('the hall', () => {
  it('has nobody on the stage, in the barriers\' lane or in the towers, and about 40,000 guests', () => {
    expect(everybody.length).toBeGreaterThan(35000);
    for (const g of everybody.filter((o) => o.where === 'floor')) {
      expect(fromStage(g.x, g.z)).toBeGreaterThan(1);
      expect(TOWERS.some((t) => Math.abs(g.x - t.x) < t.hx && Math.abs(g.z - t.z) < t.hz)).toBe(false);
    }
  });
  it('lies inside the arena\'s walls, with the floor over the sheets of the building model', () => {
    // plan of tools/bake/landmarks/arena.py: walls stand 9 m inside it, a sheet lies at 37, a visible one at 38
    const plan = [[-9164.6, -12202.1], [-9313.4, -12396.4], [-9153.1, -12519.2], [-9004.2, -12324.9]] as const;
    expect(hall.place.floor).toBeGreaterThan(38);
    const { vertices } = walls();
    let least = Infinity;
    let top = 0;
    for (let i = 0; i < vertices.length; i += 3) {
      const [x, y, z] = toWorld(vertices[i]!, vertices[i + 1]!, vertices[i + 2]!);
      top = Math.max(top, y);
      plan.forEach(([ax, az], k) => {
        const [bx, bz] = plan[(k + 1) % 4]!;
        least = Math.min(least, Math.abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) / Math.hypot(bx - ax, bz - az));
      });
    }
    expect(least).toBeGreaterThan(9);
    expect(top).toBeLessThan(74.7);
  });
  it('has doors on all three levels, found by who stands before them, with nobody of the crowd in the way', () => {
    for (const where of ['floor', 'lower', 'upper'] as const) expect(DOORS.filter((d) => d.where === where).length, where).toBeGreaterThanOrEqual(3);
    for (const d of DOORS) {
      expect(doorNear(d.x, d.y, d.z)).toBe(d);
      if (d.where === 'floor') expect(onFloor(d.x, d.z)).toBe(true);
      else expect(everybody.some((g) => Math.abs(g.y - d.y) < 1 && Math.hypot(g.x - d.x, g.z - d.z) < 0.4)).toBe(false);
    }
    expect(doorNear(0, 0, 0)).toBeNull();
  });
  it('lets the crowd make way', () => {
    const me = [10, 0, 10] as const;
    for (const [dx, dz] of [[0, 0], [0.2, 0.1], [-0.5, 0.6], [1, 0]] as const) {
      const to = asideOf({ x: 10 + dx, y: 0, z: 10 + dz, where: 'floor' }, me)!;
      expect(Math.hypot(to[0] - 10, to[1] - 10)).toBeGreaterThanOrEqual(0.79);
    }
    // one who stood at his feet and steps back towards the camera is in the way there
    const eye = { x: 10, y: 2.4, z: 15 };
    const to = asideOf({ x: 10.02, y: 0, z: 10.2, where: 'floor' }, me)!;
    expect(hides({ x: to[0], y: 0, z: to[1], where: 'floor' }, eye, me)).toBe(true);
    expect(hides({ x: 12, y: 0, z: 12, where: 'floor' }, eye, me)).toBe(false);
    expect(hides({ x: 10, y: 0, z: 8, where: 'floor' }, eye, me)).toBe(false);
    expect(asideOf({ x: 12, y: 0, z: 10, where: 'floor' }, me)).toBeNull();
    expect(asideOf({ x: 10, y: 5, z: 10, where: 'lower' }, me)).toBeNull();
  });
});

describe('walking in it', () => {
  let physics: Physics;
  beforeAll(async () => initPhysics());
  beforeEach(() => {
    physics = new Physics();
    const { vertices, indices } = walls();
    for (let i = 0; i < vertices.length; i += 3) vertices.set(toWorld(vertices[i]!, vertices[i + 1]!, vertices[i + 2]!), i);
    physics.openTile('hall');
    physics.addMesh('hall', { vertices, indices, kind: 'building' });
    physics.refreshQueries();
  });
  const bounds = () => ({ x0: -20000, x1: 0, z0: -20000, z1: 0 });
  /** Stands at a place of the hall's frame. */
  function stand(x: number, y: number, z: number): Walker {
    const [wx, wy, wz] = toWorld(x, y, z);
    const w = new Walker(physics, () => 33.5, bounds, wx, wz, 0);
    w.place(wx, wz, 0, wy);
    return w;
  }
  const where = (w: Walker): [number, number, number] => toHall(w.curr.x, w.curr.y, w.curr.z);
  /** Runs in a direction of the hall's frame, jumping all the time if asked to. */
  function run(w: Walker, dx: number, dz: number, seconds: number, jump = false): void {
    const [a, b] = [toWorld(0, 0, 0), toWorld(dx, 0, dz)];
    const long = Math.hypot(dx, dz) || 1;
    for (let i = 0; i < seconds / FIXED_DT; i++) {
      w.fixedUpdate({ x: dx || dz ? (b[0] - a[0]) / long : 0, z: dx || dz ? (b[2] - a[2]) / long : 0, run: true, jump }, FIXED_DT);
      physics.step();
    }
  }

  it('one stands on the floor before every door', () => {
    for (const d of DOORS) {
      const w = stand(d.x, d.y, d.z);
      run(w, 0, 0, 0.5);
      const [x, y, z] = where(w);
      expect(Math.abs(y - d.y), `${d.where} ${d.k}`).toBeLessThan(0.15);
      expect(Math.hypot(x - d.x, z - d.z), `${d.where} ${d.k}`).toBeLessThan(0.2);
      expect(w.grounded).toBe(true);
    }
  });
  it('one arrives with his feet on the rows', () => {
    for (const d of DOORS) {
      const a = arrival(d);
      const w = stand(a.x, a.y, a.z);
      run(w, 0, 0, 0.5);
      expect(Math.abs(where(w)[1] - a.y), `${d.where} ${d.k}`).toBeLessThan(0.3); // the round is made of flat pieces
    }
  });
  it('from the back of the floor to the barrier, not over it, and never onto the stage', () => {
    const w = stand(10, 0, 50);
    run(w, 0, -1, 25, true);
    expect(where(w)[2]).toBeGreaterThan(STAGE.front + 2);
    expect(where(w)[2]).toBeLessThan(STAGE.front + 4);
    expect(where(w)[1]).toBeLessThan(1.3);
  });
  it('down to the first row and up again on both tiers, without falling over the edge or through the wall', () => {
    for (const [d, y] of [[doorInto('lower'), WALK.y], [doorInto('upper'), CROWN.y]] as const) {
      const w = stand(d.x, d.y, d.z);
      const [ox, oz] = [Math.sign(d.x), 0];
      run(w, -ox, oz, 12, true);
      const low = where(w);
      expect(low[1], d.where).toBeLessThan(y - 8);
      expect(low[1], d.where).toBeGreaterThan(d.where === 'lower' ? 1 : 14.5);
      run(w, ox, oz, 20, true);
      run(w, ox, oz, 1);
      expect(Math.abs(where(w)[1] - y), d.where).toBeLessThan(0.2);
    }
  });
});

describe('the gates', () => {
  it('stand at doors of the front, with a hotel\'s column nowhere in the way', () => {
    // tools/bake/landmarks/arena.py: doors every 11 m from 7 on, every third left out, 4.4 m wide
    const doors = Array.from({ length: 18 }, (_, i) => i).filter((i) => i % 3 !== 2).map((i) => 7 + 11 * i);
    for (const g of GATES) expect(doors).toContain(g.t);
    expect(FRONT_LENGTH).toBeCloseTo(202, 0);
    expect(OUT.to).toBeCloseTo(142.6, 0);
    const columns = [74.8, 88.3, 113.7, 127.2].flatMap((t) => [0.7, 9.7, 18.7].map((n) => onFront(t, n)));
    for (const way of hall.front.ways)
      for (let i = 0; i + 1 < way.length; i++) {
        const [a, b] = [onFront(way[i]![0]!, way[i]![1]!), onFront(way[i + 1]![0]!, way[i + 1]![1]!)];
        for (const c of columns) {
          const t = Math.max(0, Math.min(1, ((c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z)) / ((b.x - a.x) ** 2 + (b.z - a.z) ** 2)));
          expect(Math.hypot(a.x + (b.x - a.x) * t - c.x, a.z + (b.z - a.z) * t - c.z)).toBeGreaterThan(1.1);
        }
      }
    // every way ends at a gate, every stall stands clear of the doors
    expect(hall.front.ways.map((w) => w[w.length - 1]![0]).sort()).toEqual(GATES.map((g) => g.t).sort());
    for (const s of hall.front.stalls) for (const t of doors) expect(Math.abs(s.t - t)).toBeGreaterThan(2.2 + s.w / 2);
  });
  it('are found by who stands before them, and he comes out beside them, looking away from the wall', () => {
    for (const g of GATES) {
      expect(gateNear(g.x, g.z)).toBe(g);
      const out = outAt(g);
      const [x, z] = [out.x - Math.sin(out.heading) * 5, out.z - Math.cos(out.heading) * 5];
      expect(Math.hypot(x - hall.place.x, z - hall.place.z)).toBeGreaterThan(Math.hypot(out.x - hall.place.x, out.z - hall.place.z) + 4);
    }
    const far = onFront(100, 40);
    expect(gateNear(far.x, far.z)).toBeNull();
  });
  it('and the hall agree about directions', () => {
    const back = toHall(...toWorld(12, 3, -7));
    [12, 3, -7].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 6));
    const h = headingInHall(...toStage({ x: 0, z: 50 })); // the stage's end looks to 322.6 degrees
    expect(((-h * 180) / Math.PI + 360) % 360).toBeCloseTo(hall.place.stageBearing, 3);
  });
});

describe('the ticket', () => {
  const ask = { phase: 'on', day: '2005-12-30', ticket: null, cents: 3800, wanted: false } as const;
  it('is bought once for the evening', () => {
    expect(atGate('E', ask)).toEqual({ hint: 'E – Karte kaufen und reingehen (38,00 €)', cents: 3800, no: null });
    expect(atGate('E', { ...ask, ticket: '2005-12-30' })).toEqual({ hint: 'E – reingehen', cents: 0, no: null });
    expect(atGate('E', { ...ask, ticket: '2005-09-10' })!.cents).toBe(3800);
  });
  it('is no use after the end or with the police behind him', () => {
    expect(atGate('E', { ...ask, phase: 'after' })).toBeNull();
    expect(atGate('E', { ...ask, wanted: true })!.no).toMatch(/Polizei/);
  });
});

describe('the queue', () => {
  it('lets one in every few seconds, never lets two stand in each other, and all come again', () => {
    const q = new Queue([{ x: 0, z: 0 }, { x: 60, z: 0 }, { x: 60, z: 30 }], 9, (i) => 1.2 + i * 0.04);
    const been = new Set<number>();
    let changes = 0;
    let first = q.who[0]!;
    for (let t = 0; t < 400; t += 1 / 30) {
      const before = [...q.at];
      q.step(1 / 30);
      for (let i = 1; i < q.at.length; i++) expect(q.at[i - 1]! - q.at[i]!).toBeGreaterThan(GATE.gap - 0.01);
      if (q.who[0] !== first) (been.add(first), changes++, (first = q.who[0]!));
      else q.at.forEach((s, i) => expect(s).toBeGreaterThanOrEqual(before[i]!));
    }
    expect(been.size).toBe(9);
    expect(changes).toBeGreaterThan(20);
    expect(changes).toBeLessThanOrEqual(400 / GATE.every + 1);
  });
});

describe('the date', () => {
  it('is a real evening of September and one invented for December, ahead when a new game begins', () => {
    const e = loadEvents().find((o) => o.id === hall.id)!;
    expect(e).toMatchObject({ part: 'concert', days: ['2005-09-10', '2005-12-30'] });
    expect(runAt(e, numberOf('2005-12-30')!, 19.5)!.phase).toBe('before');
    expect(runAt(e, numberOf('2005-12-30')!, 21)!.phase).toBe('on');
    // the mark lies before the gates, and the whole hall within the radius
    for (const g of GATES) expect(Math.hypot(g.x - e.place[0], g.z - e.place[1])).toBeLessThan(60);
    expect(Math.hypot(hall.place.x - e.place[0], hall.place.z - e.place[1])).toBeLessThan(e.radius - 100);
  });
  it('is told by a message that names the price', () => {
    expect(MESSAGES.find((m) => m.event === hall.id)?.text).toContain(`${hall.ticket} Euro`);
  });
});
