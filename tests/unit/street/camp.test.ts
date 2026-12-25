// Camping without a picture: the alarm, the clock's jump, level ground, the refusals, the sausages, the pitches.
import { describe, expect, it } from 'vitest';
import { GOLD, Grill, hoursUntil, LEVEL, LAYOUT, nextWake, place, refusal, SIDES, SITES, tilt, WAKE, wakeHour } from '../../../src/game/street/camp/rules';
import { Clock } from '../../../src/game/street/clock';
import { isTrodden, onTrodden, setTrodden, squaresOf } from '../../../src/world/vegetation/trodden';

describe('the alarm', () => {
  it('offers the evening by day, and in the dark the first hour with the sun up', () => {
    expect(wakeHour(14, () => true)).toBe(20);
    expect(wakeHour(22, (h) => h >= 7)).toBe(7);
    expect(wakeHour(3, (h) => h >= 9)).toBe(9); // Christmas
    expect(wakeHour(23, () => false)).toBe(9);
  });
  it('goes round all hours', () => {
    let h = 9;
    const seen = new Set<number>();
    for (let i = 0; i < WAKE.length; i++) seen.add((h = nextWake(h)));
    expect(seen.size).toBe(WAKE.length);
  });
  it('always lies ahead', () => {
    expect(hoursUntil(22, 7)).toBe(9);
    expect(hoursUntil(24 + 6, 7)).toBe(1);
    expect(hoursUntil(7, 7)).toBe(24);
  });
});

describe('the clock is told an hour', () => {
  it('finds the second of play for it, over several days and parts of the round', () => {
    const clock = new Clock();
    for (let day = 0; day < 4; day++) {
      for (const h of [9, 20, 0, 16, 7]) {
        const want = clock.hours() + hoursUntil(clock.hours(), h);
        const before = clock.seconds;
        clock.seconds = clock.secondsFor(want);
        expect(clock.seconds).toBeGreaterThan(before);
        expect(clock.hours()).toBeCloseTo(want, 3);
        expect(clock.date().hour).toBe(h);
      }
    }
  });
  it('at Christmas the sun is up at nine and not at eight', () => {
    const clock = new Clock();
    expect(clock.sun(24 + 9).elevation).toBeGreaterThan(0);
    expect(clock.sun(24 + 8).elevation).toBeLessThan(0);
  });
});

describe('the pitch', () => {
  it('level ground carries a roof tent, a slope does not', () => {
    expect(tilt({ front: 0.2, back: 0, left: 0, right: 0.1 }, 3, 1.8)).toBeLessThan(LEVEL);
    expect(tilt({ front: 0.7, back: 0, left: 0, right: 0 }, 3, 1.8)).toBeGreaterThan(LEVEL);
  });
  it('puts the tent, the car and the seat apart from the fire and from each other', () => {
    const at = { x: 100, z: -50, heading: 1.1 };
    const [t, k, s] = [LAYOUT.tent, LAYOUT.car, LAYOUT.seat].map((l) => place(at, l));
    const d = (a: typeof at | typeof t, b: typeof t) => Math.hypot(a!.x - b!.x, a!.z - b!.z);
    expect(d(at, t)).toBeGreaterThan(3);
    expect(d(t, k)).toBeGreaterThan(5);
    expect(d(at, s)).toBeCloseTo(3.5, 0);
    // at heading 0 the frame is the world's
    expect(place({ x: 0, z: 0, heading: 0 }, { x: 2, z: -3 })).toEqual({ x: 2, z: -3 });
  });
  it('names every place once', () => {
    expect(new Set(SITES.map((s) => s.id)).size).toBe(SITES.length);
    expect(SITES.length).toBeGreaterThanOrEqual(5);
  });
  it('says no in a race, a job and a chase, else nothing', () => {
    const s = { racing: false, job: false, chased: false };
    expect(refusal(s)).toBeNull();
    for (const k of ['racing', 'job', 'chased'] as const) expect(refusal({ ...s, [k]: true })).toBeTruthy();
  });
});

describe('sausages', () => {
  const at = (heat: number) => {
    const g = new Grill(() => 0.5);
    g.heat = heat;
    return g.turn();
  };
  it('are pale, golden or charcoal by the moment of turning', () => {
    expect([at(GOLD[0] - 0.05), at((GOLD[0] + GOLD[1]) / 2), at(GOLD[1] + 0.05)]).toEqual(['pale', 'gold', 'burnt']);
  });
  it('burn by themselves, and six sides are enough', () => {
    const g = new Grill(() => 0.5);
    let t = 0;
    while (!g.over && t < 60) (g.step(0.05), (t += 0.05));
    expect(g.sides).toEqual(Array(SIDES).fill('burnt'));
    expect(g.turn()).toBeNull();
    expect(g.golden).toBe(0);
  });
  it('can all be golden for somebody who looks', () => {
    const g = new Grill();
    for (let t = 0; t < 60 && !g.over; t += 1 / 60) if ((g.step(1 / 60), g.heat > 0.68)) g.turn();
    expect(g.golden).toBe(SIDES);
  });
});

describe('trodden ground', () => {
  it('is bare inside the circle until it is taken away, and says which squares change', () => {
    const told: number[] = [];
    onTrodden((c) => told.push(c.length));
    setTrodden('t', [{ x: 10, z: 10, r: 2 }]);
    expect([isTrodden(11, 10), isTrodden(13, 10)]).toEqual([true, false]);
    setTrodden('t', []);
    expect(isTrodden(11, 10)).toBe(false);
    expect(told).toEqual([1, 1]);
    expect(squaresOf([{ x: 10, z: 10, r: 1 }], 5).sort()).toEqual(['1,1', '1,2', '2,1', '2,2']);
  });
});
