import { readFileSync } from 'node:fs';
// The free-roam game's rules without a browser: prices, wear, the race line, rivals, the six kinds of race.
import { bendSpeed } from '../../../src/game/street/races/rival';
import { gripAtSpeed } from '../../../src/vehicles/racer';
import { describe, expect, it } from 'vitest';
import { Clock, ROUND, hourAt } from '../../../src/game/street/clock';
import { DARING, Daring, type DaringMe, type DaringOther } from '../../../src/game/street/daring';
import { nitroStep } from '../../../src/game/street/tuning';
import { gearAt } from '../../../src/ui/dial';
import { rushAt } from '../../../src/ui/speed';
import { DEALERS, heldBack, ownedId, priceOf, repairPrice, stockOf } from '../../../src/game/street/catalogue';
import { Health, impactLoss, powerAt, smokeAt } from '../../../src/game/street/damage';
import { COURSES, racesFrom } from '../../../src/game/street/races/courses';
import { RACES } from '../../../src/game/street/races/defs';
import { BAND, KEEN, levelMarks, levelOf, prizeFactor, recordKey } from '../../../src/game/street/races/levels';
import { overlap, Line, bendsOf } from '../../../src/game/street/races/line';
import { Rival, type Pace } from '../../../src/game/street/races/rival';
import { DUEL, Race, type Me, type RaceDef } from '../../../src/game/street/races/rules';
import { KINDS, kindOf } from '../../../src/vehicles/kinds';

const PACE: Pace = { top: 40, pull: 4, lateral: 6, brake: 6 };
const straight = (m = 1200): Line => new Line([{ x: 0, z: 0 }, { x: 0, z: -m }], false);
const square = (): Line => new Line([{ x: 0, z: 0 }, { x: 200, z: 0 }, { x: 200, z: 200 }, { x: 0, z: 200 }], true);
const def = (over: Partial<RaceDef>): RaceDef => ({ id: 't', type: 'sprint', name: 'T', tier: 1, via: [], prize: 100, ...over });
/** The player drives along the line at `speed`; returns the result and the race. */
function drive(race: Race, line: Line, speed: (t: number, race: Race) => number, extra: Partial<Me> | ((race: Race) => Partial<Me>) = {}, max = 600) {
  let s = race.s;
  const dt = 0.05;
  for (let t = 0; t < max; t += dt) {
    const v = speed(t, race);
    s += v * dt;
    const p = line.at(s);
    const over = race.update(dt, { x: p.x, z: p.z, speed: v, slip: 0, riding: true, crashed: false, ...(typeof extra === 'function' ? extra(race) : extra) }, []);
    if (race.legOver) return { over: null, s };
    if (over) return { over, s };
  }
  return { over: null, s };
}

describe('catalogue', () => {
  it('every car and two-wheeler has a price and a dealer; boats, buses and the helicopter are not sold', () => {
    for (const k of KINDS.values()) {
      const sold = DEALERS.some((d) => stockOf(d).some((s) => s.kind.id === k.id));
      if (k.group === 'car' || k.group === 'cycle' || k.group === 'motorbike') expect(sold, k.id).toBe(true);
      if (k.group === 'boat' || k.group === 'air') expect(sold, k.id).toBe(false);
    }
    expect(priceOf(kindOf('bicycle'))).toBeLessThan(priceOf(kindOf('moped'))!);
    expect(priceOf(kindOf('estate'))).toBeLessThan(priceOf(kindOf('sport'))!);
  });
  it('holds the racing cars back until level 4 and the finale, and says so; without a career nothing', () => {
    const says = (id: string, level: number, champion = false) => heldBack(kindOf(id), { level, champion });
    for (const id of ['gt_sixties', 'flat_twelve']) expect([says(id, 3), says(id, 4)]).toEqual(['erst ab Level 4', null]);
    expect([says('proto_silver', 4), says('proto_silver', 4, true)]).toEqual(['erst nach dem Finale', null]);
    expect([says('wedge_v10', 1), heldBack(kindOf('proto_silver'), null)]).toEqual([null, null]);
  });
  it('the garage at Schwarzer Weg sells cars, the bike shops sell two-wheelers', () => {
    const car = DEALERS.find((d) => d.sign === 'car')!;
    expect(stockOf(car).every((s) => s.kind.group === 'car' || s.kind.id === 'van')).toBe(true);
    expect(stockOf(DEALERS.find((d) => d.sign === 'bike')!).map((s) => s.kind.id)).toContain('bicycle');
    expect(stockOf(car).map((s) => s.euros)).toEqual([...stockOf(car).map((s) => s.euros)].sort((a, b) => a - b));
  });
  it('mending costs nothing for a sound vehicle and at most a tenth of the price', () => {
    const k = kindOf('sport');
    expect(repairPrice(k, 1)).toBe(0);
    expect(repairPrice(k, 0)).toBe(priceOf(k)! / 10);
    expect(repairPrice(kindOf('bicycle'), 0.9)).toBe(10);
    expect(ownedId('estate')).toBe('auto-1');
    expect(ownedId('sport')).toBe('own-sport');
  });
});

describe('wear', () => {
  it('braking and nudges cost nothing, a crash costs by its speed', () => {
    expect(impactLoss(1.2, 1 / 60)).toBe(0); // nudge
    expect(impactLoss(8, 1)).toBe(0); // hard braking over a second
    const slow = impactLoss(8, 1 / 60);
    const fast = impactLoss(25, 1 / 60);
    expect(slow).toBeGreaterThan(0.1);
    expect(fast).toBeGreaterThan(slow * 2);
    expect(fast).toBeLessThan(1); // no single crash below 100 km/h kills a sound car
  });
  it('health falls to dead, smokes on the way, and mends', () => {
    const h = new Health();
    expect(h.get('a')).toBe(1);
    expect(smokeAt(h.hit('a', 0.6))).toBe('white');
    expect(powerAt(h.get('a'))).toBe(1);
    expect(smokeAt(h.hit('a', 0.25))).toBe('black');
    expect(powerAt(h.get('a'))).toBeLessThan(1);
    expect(h.hit('a', 0.5)).toBe(0);
    expect(powerAt(0)).toBe(0);
    const again = new Health();
    again.restore(JSON.parse(JSON.stringify(h)));
    expect(again.get('a')).toBe(0);
    h.mend('a');
    expect(h.get('a')).toBe(1);
  });
});

describe('line', () => {
  it('measures a way and finds a place on it', () => {
    const l = straight(300);
    expect(l.length).toBeCloseTo(300, -1);
    const p = l.project(2, -120, 100);
    expect(Math.abs(p.s - 120)).toBeLessThan(1);
    expect(p.off).toBeLessThan(3);
    expect(l.at(150).z).toBeCloseTo(-150, 0);
  });
  it('a lap closes, counts on past its end, and knows its bends', () => {
    const l = square();
    expect(l.closed).toBe(true);
    expect(l.length).toBeGreaterThan(740);
    expect(l.length).toBeLessThan(800);
    expect(Math.hypot(l.at(l.length + 30).x - l.at(30).x, l.at(l.length + 30).z - l.at(30).z)).toBeLessThan(0.01);
    const tight = Math.min(...l.points.map((p) => p.radius));
    expect(tight).toBeGreaterThan(5);
    expect(tight).toBeLessThan(40);
    expect(l.point(100).radius).toBeGreaterThan(500);
    expect(l.project(l.at(l.length + 12).x, l.at(l.length + 12).z, l.length - 5).s - l.length - 12).toBeLessThan(1.5);
  });
});

describe('rival', () => {
  it('reaches its speed on a straight, brakes for bends and stops behind the finish', () => {
    const l = square();
    const r = new Rival('r', l, PACE, { s: 0, side: 0 });
    let fastest = 0;
    let slowestInBend = Infinity;
    for (let t = 0; t < 60; t += 0.05) {
      r.update(0.05, Infinity, []);
      fastest = Math.max(fastest, r.speed);
      if (r.s > 150 && l.point(r.s).radius < 30) slowestInBend = Math.min(slowestInBend, r.speed);
    }
    expect(fastest).toBeGreaterThan(22);
    expect(slowestInBend).toBeLessThan(16);
    expect(r.s).toBeGreaterThan(l.length); // laps go on
    const s = straight(400);
    const q = new Rival('q', s, PACE, { s: 0, side: 0 });
    for (let t = 0; t < 60; t += 0.05) q.update(0.05, 300, []);
    expect(q.s).toBeGreaterThan(300);
    expect(q.s).toBeLessThan(330);
    expect(q.speed).toBeLessThan(0.5);
  });
  it('a wet road slows it in the bends and lengthens its braking', () => {
    const lap = (grip: number): number => {
      const l = square();
      const r = new Rival('r', l, PACE, { s: 0, side: 0 });
      r.grip = grip;
      let t = 0;
      for (; r.s < l.length && t < 300; t += 0.05) r.update(0.05, Infinity, []);
      return t;
    };
    const [dry, rain, snow] = [lap(1), lap(0.7), lap(0.4)];
    expect(rain).toBeGreaterThan(dry * 1.08);
    expect(snow).toBeGreaterThan(rain * 1.15);
  });
  it('does not drive into what stands in its lane: passes where there is room, waits where there is none', () => {
    const wide = new Line([{ x: 0, z: 0 }, { x: 0, z: -600 }], false, () => 5);
    const a = new Rival('a', wide, PACE, { s: 0, side: 0 });
    const parked = { x: 0, z: -150, speed: 0, halfWidth: 0.95, halfLength: 2.2 };
    let closest = Infinity;
    for (let t = 0; t < 40; t += 0.05) {
      a.update(0.05, Infinity, [parked]);
      if (Math.abs(a.z - parked.z) < 4.4) closest = Math.min(closest, Math.abs(a.x - parked.x));
    }
    expect(a.s).toBeGreaterThan(300); // got past
    expect(closest).toBeGreaterThan(1.9); // without touching
    const narrow = new Line([{ x: 0, z: 0 }, { x: 0, z: -600 }], false, () => 1.2);
    const b = new Rival('b', narrow, PACE, { s: 0, side: 0 });
    let stood = 0;
    for (let t = 0; t < 60; t += 0.05) {
      b.update(0.05, Infinity, [parked]);
      if (b.speed < 0.6 && b.s > 120 && b.s < 150 - 4.4) stood += 0.05;
    }
    expect(stood).toBeGreaterThan(5); // waits behind it …
    expect(b.s).toBeGreaterThan(200); // … but not for ever: two who wait for each other would never move again
  });
});

describe('races', () => {
  const field = (l: Line, n: number, pace = PACE): Rival[] => Array.from({ length: n }, (_, i) => new Rival(`r${i}`, l, pace, { s: 8 + i * 8, side: i % 2 ? 1.7 : -1.7 }));

  it('sprint: first over the line wins, a slow drive comes last', () => {
    const l = straight();
    const win = drive(new Race(def({}), l, field(l, 3)), l, () => 55);
    expect(win.over).toMatchObject({ place: 1, of: 4, won: true, share: 1 });
    const lose = drive(new Race(def({}), l, field(l, 3)), l, () => 12);
    expect(lose.over).toMatchObject({ place: 4, won: false, share: 0 });
  });
  it('the field stays in reach: a rival that leads eases off, one that trails finds more', () => {
    const l = straight(3000);
    const rivals = field(l, 1);
    const race = new Race(def({}), l, rivals);
    drive(race, l, () => 30, {}, 40);
    expect(Math.abs(rivals[0]!.s - race.s)).toBeLessThan(160);
  });
  it('behind the finish the field stops one behind another with gaps, nobody on the finish itself', () => {
    const l = straight(400);
    const rivals = field(l, 3);
    const race = new Race(def({}), l, rivals);
    drive(race, l, () => 0.01, {}, 90); // the player dawdles at the start; the three arrive long before him
    expect(rivals.every((r) => r.finished !== null && r.speed < 0.5)).toBe(true);
    const past = rivals.map((r) => r.s - l.length).sort((a, b) => a - b);
    expect(past[0]).toBeGreaterThan(12);
    for (let i = 1; i < past.length; i++) expect(past[i]! - past[i - 1]!).toBeGreaterThan(6);
    // where they stand is where they are drawn: on along the road, at its right edge
    for (const r of rivals) expect(Math.hypot(r.x - l.at(l.length).x, r.z - l.at(l.length).z)).toBeGreaterThan(12);
    expect(new Set(rivals.map((r) => Math.round(r.z))).size).toBe(3);
  });
  it('racers are solid to each other: on a narrow road nobody ever drives into another, from the grid to the stop', () => {
    for (const half of [2.4, 3, 5]) {
      const l = new Line([{ x: 0, z: 0 }, { x: 0, z: -900 }], false, () => half);
      const rivals = [0, 1, 2, 3].map((i) => new Rival(`r${i}`, l, { ...PACE, top: PACE.top * (0.8 + 0.1 * i) }, { s: 32 - i * 8, side: i % 2 ? 1.7 : -1.7 })); // the fastest starts last
      const race = new Race(def({}), l, rivals);
      let worst = Infinity;
      const dt = 0.05;
      for (let t = 0; t < 120; t += dt) {
        race.update(dt, { x: 40, z: 0, speed: 0, slip: 0, riding: true, crashed: false }, []);
        for (const a of rivals) for (const b of rivals) if (a !== b && Math.abs(a.z - b.z) < 4.2) worst = Math.min(worst, Math.abs(a.x - b.x));
      }
      expect(rivals.every((r) => r.finished !== null)).toBe(true);
      expect(worst).toBeGreaterThan(1.9); // two bodies of 1.9 m never share a place
    }
  });
  it('the line stays on the carriageway: a corner is cut only as far as the tarmac goes', () => {
    const corners = [{ x: 0, z: 0 }, { x: 0, z: -300 }, { x: 300, z: -300 }];
    const far = (l: Line) => Math.max(...l.points.map((p) => Math.min(Math.abs(p.x) + (p.z > -300 ? 0 : 1e9), Math.abs(p.z + 300) + (p.x < 0 ? 1e9 : 0), Math.hypot(p.x, p.z + 300))));
    expect(far(new Line(corners, false, () => 3))).toBeLessThan(3 - 1.1);
    expect(far(new Line(corners, false, () => 6))).toBeLessThan(6 - 1.1);
    expect(far(new Line(corners, false, () => 6))).toBeGreaterThan(1.5); // a wide road is still cut
    // … but at the corner itself, where the kerb is rounded, the line keeps within a metre of the middle
    const apex = new Line(corners, false, () => 6).points.filter((p) => Math.hypot(p.x, p.z + 300) < 8);
    expect(apex.length).toBeGreaterThan(0);
    for (const p of apex) expect(Math.min(Math.abs(p.x) + (p.z > -300 ? 0 : 1e9), Math.abs(p.z + 300) + (p.x < 0 ? 1e9 : 0), Math.hypot(p.x, p.z + 300))).toBeLessThan(1.0);
  });
  it('bends get boards on their outside, a straight gets none', () => {
    expect(bendsOf(straight())).toEqual([]);
    // north, then a right-hand corner to the east
    const l = new Line([{ x: 0, z: 0 }, { x: 0, z: -300 }, { x: 300, z: -300 }], false, () => 4);
    const bends = bendsOf(l);
    expect(bends).toHaveLength(1);
    expect(bends[0]!.to).toBe('right');
    expect(Math.abs(bends[0]!.end - 300)).toBeLessThan(40);
    expect(bends[0]!.boards.length).toBeGreaterThanOrEqual(3);
    // the first one stands where one has to brake
    expect(bends[0]!.boards.map((b) => b.ahead === true)).toEqual([true, ...bends[0]!.boards.slice(1).map(() => false)]);
    expect(300 - bends[0]!.s).toBeGreaterThan(60);
    expect(300 - bends[0]!.s).toBeLessThan(200);
    // outside = beyond the corner: further north or west than the road, never on the carriageway
    for (const b of bends[0]!.boards.filter((o) => !o.inner)) {
      const near = l.points.reduce((best, p) => (Math.hypot(p.x - b.x, p.z - b.z) < Math.hypot(best.x - b.x, best.z - b.z) ? p : best));
      expect(Math.hypot(near.x - b.x, near.z - b.z)).toBeGreaterThan(4.5);
      expect((b.x - near.x) * -near.uz + (b.z - near.z) * near.ux).toBeLessThan(0); // to the left of the way: the outside of a right-hand bend
    }
    const left = bendsOf(new Line([{ x: 0, z: 0 }, { x: 0, z: -300 }, { x: -300, z: -300 }], false, () => 4));
    expect(left[0]!.to).toBe('left');
  });
  it('no board stands in the first stretch after the start, near the way, or hides the next one', () => {
    // the first corner comes 70 m after the start, the last one ends right before it
    const lap = new Line([{ x: 0, z: 0 }, { x: 0, z: -70 }, { x: 200, z: -70 }, { x: 200, z: 60 }, { x: 0, z: 60 }], true, () => 3);
    const all = bendsOf(lap);
    expect(all.length).toBeGreaterThanOrEqual(4);
    for (const b of all) {
      const outer = b.boards.filter((o) => !o.inner);
      outer.forEach((q, i) => {
        const far = lap.points.map((p) => Math.hypot(p.x - q.x, p.z - q.z));
        const k = far.indexOf(Math.min(...far));
        expect(far[k]).toBeGreaterThan(4.5);
        expect(k * 3).toBeGreaterThanOrEqual(42);
        const next = outer[i + 1];
        if (next) expect(Math.hypot(next.x - q.x, next.z - q.z)).toBeGreaterThan(4);
      });
    }
  });
  it('on the real courses no board stands on the way', () => {
    const ways = JSON.parse(readFileSync('regions/de-0211-duesseldorf/content/races/carriageway.json', 'utf8')) as Record<string, number[][]>;
    let boards = 0;
    for (const [id, way] of Object.entries(ways)) {
      const l = new Line(way.map(([x, z]) => ({ x: x!, z: z! })), id.startsWith('circuit'), () => 3.25);
      for (const q of bendsOf(l).flatMap((b) => b.boards.filter((o) => !o.ahead && !o.inner))) {
        boards++;
        expect(Math.min(...l.points.map((p) => Math.hypot(p.x - q.x, p.z - q.z))), id).toBeGreaterThan(4.4);
      }
    }
    expect(boards).toBeGreaterThan(100);
  });
  it('a low board marks the inside where a tight bend begins, off the carriageway', () => {
    const l = new Line([{ x: 0, z: 0 }, { x: 0, z: -300 }, { x: 300, z: -300 }], false, () => 4);
    const low = bendsOf(l)[0]!.boards.filter((b) => b.inner);
    expect(low).toHaveLength(1);
    expect(low[0]!.x).toBeGreaterThan(4); // the right-hand side: inside a right-hand bend
    expect(low[0]!.z).toBeGreaterThan(-300);
    expect(Math.min(...l.points.map((p) => Math.hypot(p.x - low[0]!.x, p.z - low[0]!.z)))).toBeGreaterThan(4);
  });
  it('a long bend gets boards only where it is too fast for the speed one arrives with', () => {
    // 1 km straight, then a quarter circle
    const curve = (r: number): Line => new Line([{ x: 0, z: 0 }, ...Array.from({ length: 31 }, (_, i) => ({ x: r * (1 - Math.cos((i * Math.PI) / 60)), z: -1000 - r * Math.sin((i * Math.PI) / 60) }))], false, () => 6);
    expect(bendsOf(curve(150), 65)).toHaveLength(1);
    expect(bendsOf(curve(150), 65)[0]!.boards[0]!.ahead).toBe(true);
    expect(bendsOf(curve(150), 65)[0]!.end - bendsOf(curve(150), 65)[0]!.s).toBeGreaterThan(200);
    expect(bendsOf(curve(800), 65)).toEqual([]);
    expect(bendsOf(curve(300), 40)).toEqual([]); // in town nobody gets there that fast
  });
  it('races from the checked list: a class, a prize and a name of its own each; beyond the Rhine only with a road there', () => {
    const c = (over: object) => ({ id: 'a', kind: 'sprint', district: 'Benrath', via: [[0, 0], [0, -900]], length: 900, streets: ['Tönisstraße'], ...over });
    const got = racesFrom([c({}), c({ id: 'b' }), c({ id: 'c', kind: 'duel', district: 'Itter', length: 1600 }), c({ id: 'd', district: 'Uedesheim' }), c({ id: 'e', district: 'Uedesheim', reach: true }), c({ id: 'f', kind: 'boat' }), c({ id: 'g', star: true })]);
    expect(got.map((r) => r.id)).toEqual(['kurs-g', 'kurs-a', 'kurs-b', 'kurs-c', 'kurs-e']);
    expect(got.map((r) => r.name)).toEqual(['Tönisstraße', 'Tönisstraße (Benrath)', 'Tönisstraße (Benrath 2)', 'Tönisstraße', 'Tönisstraße (Uedesheim 3)']);
    expect(got[0]).toMatchObject({ type: 'sprint', tier: 1, rivals: 3, star: true });
    expect(got[1]!.star).toBeUndefined();
    expect(got[3]).toMatchObject({ type: 'duel', tier: 3, rivals: 1 });
    expect(got[3]!.prize).toBeGreaterThan(got[0]!.prize * 5);
    expect(COURSES.length).toBeGreaterThan(30);
  });
  it('circuit: counts the laps', () => {
    const l = square();
    const race = new Race(def({ type: 'circuit', laps: 2 }), l, []);
    expect(race.total).toBeCloseTo(l.length * 2, 0);
    const r = drive(race, l, (_t, q) => (q.lap === 2 ? 20 : 20));
    expect(r.over?.won).toBe(true);
    expect(r.over!.score).toBeCloseTo((l.length * 2) / 20, -1);
  });
  it('a gate is not passed far off the line, and nobody wins on foot', () => {
    const l = straight(400);
    const race = new Race(def({}), l, []);
    for (let t = 0; t < 30; t += 0.05) race.update(0.05, { x: 80, z: -t * 20, speed: 20, slip: 0, riding: true, crashed: false }, []);
    expect(race.over).toBeNull();
    expect(race.next).toBe(0);
    const walk = new Race(def({}), l, []);
    let over = null;
    for (let t = 0; t < 20 && !over; t += 0.05) over = walk.update(0.05, { x: 0, z: 0, speed: 0, slip: 0, riding: false, crashed: false }, []);
    expect(over).toMatchObject({ won: false, place: null });
  });
  it('speed trap: the sum of the speeds at the traps decides, not who is first', () => {
    const l = straight(1400);
    const d = def({ type: 'speedtrap' });
    // crawls between the traps, flies through them
    const sly = new Race(d, l, field(l, 2, { ...PACE, top: 30 }));
    const fast = drive(sly, l, (_t, q) => ((q.gates[q.next] ?? 0) - q.s < 120 ? 60 : 25));
    expect(fast.over).toMatchObject({ place: 1, won: true });
    expect(fast.over!.score).toBe(sly.gates.length * 216);
    const slow = drive(new Race(d, l, field(l, 2)), l, () => 15);
    expect(slow.over!.place).toBe(3);
  });
  it('drift: sliding earns, longer series earn more, a knock loses the series, medals by points', () => {
    const l = square();
    const d = def({ type: 'drift', laps: 1, drift: { bronze: 2000, silver: 6000, gold: 12000 } });
    const none = drive(new Race(d, l, []), l, () => 15);
    expect(none.over).toMatchObject({ won: false, medal: null, score: 0 });
    const slide = drive(new Race(d, l, []), l, () => 15, { slip: 0.6 });
    expect(slide.over!.medal).toBe('gold');
    const clumsy = new Race(d, l, []);
    let n = 0;
    const knocked = drive(clumsy, l, () => 15, () => ({ slip: 0.6, crashed: ++n % 60 === 0 }));
    expect(knocked.over!.score).toBeLessThan(slide.over!.score / 4);
  });
  it('checkpoint: every point gives time, dawdling runs the clock out', () => {
    const l = straight(1400);
    const d = def({ type: 'checkpoint', clock: { pace: 14, spare: 6 } });
    const quick = drive(new Race(d, l, []), l, () => 20);
    expect(quick.over).toMatchObject({ won: true });
    expect(quick.over!.share).toBeGreaterThan(1);
    const late = drive(new Race(d, l, []), l, () => 8);
    expect(late.over).toMatchObject({ won: false, share: 0 });
  });
  it('duel: points for staying close while hunting, lost while hunted; over at once when shaken off', () => {
    const l = straight(1400);
    const d = def({ type: 'duel', rivals: 1 });
    const lead = (): Rival => new Rival('r', l, PACE, { s: 16, side: 0 });
    // run 1: glued to its bumper
    const race = new Race(d, l, [lead()]);
    drive(race, l, (_t, q) => Math.max(0, Math.min(60, (q.rivals[0]!.s - q.s - 14) * 2 + q.rivals[0]!.speed)));
    expect(race.legOver).toBe(true);
    expect(race.points).toBeGreaterThan(DUEL.start * 1.5);
    // run 2: the hunter sits right behind, points melt but last
    const hunter = new Rival('h', l, { ...PACE, top: 32, pull: 8 }, { s: 0, side: 0 });
    race.secondLeg(hunter);
    race.s = 16;
    const second = drive(race, l, () => 30);
    expect(second.over).toMatchObject({ won: true });
    expect(second.over!.score).toBeLessThan(race.points + 1);
    // run 1, dawdling: shaken off
    const lazy = drive(new Race(d, l, [lead()]), l, () => 4);
    expect(lazy.over).toMatchObject({ won: false });
    // run 2 against a slow hunter: shaken off, won early
    const run = new Race(d, l, [lead()]);
    run.secondLeg(new Rival('slow', l, { ...PACE, top: 8 }, { s: 0, side: 0 }));
    run.s = 16;
    const away = drive(run, l, () => 45);
    expect(away.over).toMatchObject({ won: true });
    expect(away.s).toBeLessThan(l.length);
  });
  it('giving up ends it without a place', () => {
    const l = straight();
    const race = new Race(def({}), l, field(l, 2));
    expect(race.abandon()).toMatchObject({ place: null, won: false, share: 0 });
    expect(race.update(0.05, { x: 0, z: 0, speed: 0, slip: 0, riding: true, crashed: false }, [])).toMatchObject({ won: false });
  });
  it('the list: every kind is there, ids are unique, laps and medals where they belong', () => {
    expect(new Set(RACES.map((r) => r.id)).size).toBe(RACES.length);
    for (const type of ['sprint', 'circuit', 'drift', 'speedtrap', 'checkpoint', 'duel']) expect(RACES.some((r) => r.type === type), type).toBe(true);
    for (const r of RACES) {
      expect(r.via.length, r.id).toBeGreaterThan(1);
      expect(r.prize, r.id).toBeGreaterThan(0);
      expect(r.name.length, r.id).toBeGreaterThan(2);
      if (r.type === 'circuit') expect(r.laps, r.id).toBeGreaterThan(1);
      if (r.type === 'drift') expect(r.drift!.gold, r.id).toBeGreaterThan(r.drift!.silver);
      if (r.type === 'duel') expect(r.rivals, r.id).toBe(1);
      if (r.type === 'sprint' || r.type === 'speedtrap') expect(r.laps, r.id).toBeUndefined();
    }
  });
});

describe('nitro by driving style', () => {
  const me = (over: Partial<DaringMe> = {}): DaringMe => ({ x: 0, z: 0, heading: 0, speed: 25, slip: 0, air: false, hit: false, ...over });
  const run = (seconds: number, at: (t: number) => { me: DaringMe; others?: DaringOther[] }): number => {
    const d = new Daring();
    let sum = 0;
    for (let t = 0; t < seconds; t += 0.05) {
      const s = at(t);
      sum += d.update(0.05, s.me, s.others ?? []).gain;
    }
    return sum;
  };
  it('by itself the bottle fills slowly: a full one takes over a minute', () => {
    expect(run(60, () => ({ me: me() }))).toBeLessThan(1);
    expect(run(DARING.idle, () => ({ me: me() }))).toBeCloseTo(1, 1);
  });
  it('a held slide fills it several times faster, a slide at walking pace does not', () => {
    const plain = run(4, () => ({ me: me() }));
    expect(run(4, () => ({ me: me({ slip: 0.4 }) }))).toBeGreaterThan(plain * 5);
    expect(run(4, () => ({ me: me({ slip: 0.4, speed: 4 }) }))).toBeCloseTo(plain, 5);
  });
  it('a close pass pays once per car, a wide one nothing, and a knock takes it away', () => {
    const plain = run(4, () => ({ me: me() }));
    // a slow car 2 m to the side, the player comes from 40 m behind it at 25 m/s
    const pass = (side: number, hit = false) => run(4, (t) => ({ me: me({ z: 40 - 25 * t, hit: hit && t < 0.1 }), others: [{ x: side, z: -8 * t, speed: 8 }] }));
    expect(pass(2) - plain).toBeCloseTo(DARING.pass.share, 2);
    expect(pass(5) - plain).toBeCloseTo(0, 5);
    expect(run(1.2, (t) => ({ me: me({ z: 12 - 25 * t, hit: t < 0.1 }), others: [{ x: 2, z: -8 * t, speed: 8 }] })) - run(1.2, () => ({ me: me() }))).toBeCloseTo(0, 5);
  });
  it('the slipstream and a jump fill it too', () => {
    const plain = run(5, () => ({ me: me() }));
    expect(run(5, (t) => ({ me: me({ z: -25 * t }), others: [{ x: 0, z: -15 - 25 * t, speed: 25 }] })) - plain).toBeCloseTo(DARING.draft.perSecond * 5, 1);
    expect(run(5, (t) => ({ me: me({ air: t > 1 && t < 2 }) })) - plain).toBeGreaterThan(0.25);
    expect(run(5, (t) => ({ me: me({ air: t > 1 && t < 1.2 }) })) - plain).toBeCloseTo(0, 5);
  });
  it('the bottle takes what was earned', () => {
    expect(nitroStep(2, 10, false, false, 0.05, 0.1).left).toBeCloseTo(3, 5);
    expect(nitroStep(2, 10, true, true, 0.05, 0.1)).toEqual({ left: 1.95, on: true });
  });
});

describe('the picture at speed', () => {
  it('nothing in town traffic or on foot, full on the fast road, more with nitro', () => {
    expect(rushAt(14, 'car', false)).toBe(0);
    expect(rushAt(60, 'foot', false)).toBe(0);
    expect(rushAt(42, 'car', false)).toBeGreaterThan(0.3);
    expect(rushAt(60, 'car', false)).toBe(1);
    expect(rushAt(30, 'car', true)).toBeGreaterThan(rushAt(30, 'car', false) + 0.3);
  });
});

describe('the rev band, for show', () => {
  it('six gears up to full scale; the revs climb in a gear and drop on the shift', () => {
    expect(gearAt(0, 200)).toMatchObject({ gear: 1 });
    expect(gearAt(199, 200).gear).toBe(6);
    expect(gearAt(400, 200)).toEqual({ gear: 6, rev: 1 });
    let shifts = 0;
    let last = gearAt(0, 200);
    for (let k = 1; k <= 200; k++) {
      const now = gearAt(k, 200);
      if (now.gear === last.gear) expect(now.rev).toBeGreaterThan(last.rev);
      else {
        shifts++;
        expect(last.rev).toBeGreaterThan(0.9);
        expect(now.rev).toBeLessThan(0.55);
      }
      last = now;
    }
    expect(shifts).toBe(5);
  });
});

describe('time of day', () => {
  it('a game begins with five minutes of day; most of a round is dark', () => {
    expect(hourAt(0).hour).toBe('day');
    expect(hourAt(299).hour).toBe('day');
    expect(hourAt(301).hour).toBe('dusk');
    const total = ROUND.reduce((s, r) => s + r.minutes, 0);
    const of = (h: string) => ROUND.filter((r) => r.hour === h).reduce((s, r) => s + r.minutes, 0) / total;
    expect(of('day')).toBeLessThan(0.35);
    expect(of('night')).toBeGreaterThan(0.4);
    expect(hourAt(total * 60 + 1).hour).toBe('day');
  });
  it('the clock tells each change once, and never in the middle of a race', () => {
    const c = new Clock();
    expect(c.update(0.1, false)).toBe('day');
    expect(c.update(0.1, false)).toBeNull();
    c.seconds = 5 * 60 - 0.05;
    expect(c.update(0.1, true)).toBeNull(); // a race runs: later
    expect(c.update(0.1, true)).toBeNull();
    expect(c.update(0.1, false)).toBe('dusk');
    expect(c.update(0.1, false)).toBeNull();
  });
  it('a game begins at Christmas in the early afternoon, and every round is one day', () => {
    const c = new Clock();
    expect(c.date()).toEqual({ day: 25, month: 12, year: 2005, hour: 14, minute: 0 });
    c.seconds = 5 * 60;
    expect(c.date()).toMatchObject({ day: 25, hour: 16 }); // the lamps go on
    c.seconds = 9 * 60;
    expect(c.date()).toMatchObject({ day: 25, hour: 17 }); // dark
    c.seconds = 22 * 60;
    expect(c.date()).toMatchObject({ day: 26, hour: 7 });
    c.seconds = 30 * 60;
    expect(c.date()).toEqual({ day: 26, month: 12, year: 2005, hour: 14, minute: 0 });
    c.seconds = 7 * 30 * 60;
    expect(c.date()).toMatchObject({ day: 1, month: 1, year: 2006 });
    let last = -1;
    for (c.seconds = 0; c.seconds < 400 * 1800; c.seconds += 97) {
      expect(c.hours()).toBeGreaterThan(last);
      last = c.hours();
    }
  });
  it('the sun runs on in a race, though day does not turn into dusk for people and traffic', () => {
    const c = new Clock();
    c.update(0.1, false);
    c.seconds = 5 * 60 - 1;
    c.update(0.1, true);
    c.seconds += 120;
    expect(c.update(0.1, true)).toBeNull();
    expect(c.sun().elevation).toBeLessThan(-3);
    expect(c.update(0.1, false)).toBe('dusk');
  });
});

describe('the first race', () => {
  it('the courses marked first are easy sprints with one rival; the Rhine run is a starred solo run for the first car', () => {
    const first = COURSES.filter((r) => r.first);
    expect(first.map((r) => r.id).sort()).toEqual(['kurs-sprint-erstes-rennen', 'kurs-sprint-maximilian-weyhe-allee']); // one for each start
    for (const r of first) expect(r).toMatchObject({ type: 'sprint', tier: 1, rivals: 1, prize: 300 });
    expect(COURSES.some((r) => r.id === 'kurs-checkpoint-floesserstrasse')).toBe(true);
    expect(COURSES.find((r) => r.id === 'kurs-checkpoint-rheinlauf')).toMatchObject({ type: 'checkpoint', tier: 1, star: true });
  });
});

describe('two cars touch', () => {
  it('boxes seen from above: apart, nose to tail, side by side, at an angle', () => {
    const car = (x: number, z: number, heading = 0) => ({ x, z, heading, hw: 0.9, hl: 2.2 });
    expect(overlap(car(0, 0), car(0, -5))).toBeNull();
    expect(overlap(car(0, 0), car(2, 0))).toBeNull();
    const tail = overlap(car(0, 0), car(0, -4.2))!; // b ahead of a (heading 0 looks along −z)
    expect(tail.depth).toBeCloseTo(0.2, 5);
    expect(tail.nz).toBeCloseTo(-1, 5);
    const side = overlap(car(0, 0), car(1.7, 0))!;
    expect(side.depth).toBeCloseTo(0.1, 5);
    expect(side.nx).toBeCloseTo(1, 5);
    expect(overlap(car(0, 0), car(1.0, -3.0, Math.PI / 6))).not.toBeNull();
    expect(overlap(car(0, 0), car(3.2, -3.0, Math.PI / 6))).toBeNull();
  });
  it('a rival that touched somebody loses speed, is shoved aside and does not push on', () => {
    const r = new Rival('r', straight(), PACE, { s: 0, side: 0 });
    for (let i = 0; i < 300; i++) r.update(1 / 60, Infinity, []);
    const was = r.speed;
    r.bumped(3, 1.5);
    expect(r.speed).toBeCloseTo(was - 3, 5);
    r.update(1 / 60, Infinity, []);
    expect(r.speed).toBeLessThanOrEqual(was - 3 + 1e-6); // off the gas
    for (let i = 0; i < 30; i++) r.update(1 / 60, Infinity, []);
    expect(r.side).toBeGreaterThan(0.2); // to its right
  });
  it('a rival somebody leans on from behind goes on gaining speed', () => {
    const r = new Rival('r', straight(), PACE, { s: 0, side: 0 });
    for (let i = 0; i < 300; i++) { r.update(1 / 60, Infinity, []); r.bumped(0, 0, false); }
    expect(r.speed).toBeGreaterThan(12);
  });
});

describe('how hard a race is', () => {
  it('the first race is easy; the list has all three levels, the ★ races too', () => {
    expect(levelOf(COURSES.find((r) => r.first)!)).toBe(1);
    expect(new Set(COURSES.map(levelOf)).size).toBe(3);
    expect(new Set(COURSES.filter((r) => r.star).map(levelOf)).size).toBe(3);
    expect(levelMarks(2)).toBe('●●○');
  });
  it('easier pays less, harder more; a record of another level has its own place', () => {
    expect(prizeFactor(1, 2)).toBe(0.6);
    expect(prizeFactor(2, 2)).toBe(1);
    expect(prizeFactor(3, 2)).toBe(1.6);
    expect(recordKey('a', 2, 2)).toBe('a');
    expect(recordKey('a', 3, 2)).toBe('a@3');
    expect(KEEN[1]).toBeLessThan(KEEN[2]);
    expect(KEEN[2]).toBeLessThan(KEEN[3]);
    expect(BAND[3]).toBeLessThan(BAND[1]);
  });
});

describe('a rival in a racing car', () => {
  const pace = { top: 90, pull: 8, lateral: 10, brake: 6 };
  const air = { more: 0.85, full: 75 };
  it('gets the grip of its present speed in bends, as the player does', () => {
    for (const radius of [13, 60, 200, 400, 600]) {
      const v = bendSpeed({ ...pace, top: 1e3, air }, radius);
      expect(v * v).toBeCloseTo(gripAtSpeed(10, air, v) * radius, 3);
    }
    expect(bendSpeed({ ...pace, air }, 15)).toBeLessThan(bendSpeed(pace, 15) * 1.02);
    expect(bendSpeed({ ...pace, air }, 300)).toBeGreaterThan(bendSpeed(pace, 300) * 1.2);
  });
  it('leaves an ordinary car as it was', () => expect(bendSpeed(pace, 90)).toBeCloseTo(30));
});
