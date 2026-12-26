import { describe, expect, it } from 'vitest';
import { HALF, LANE, ranking, Rival, Wheel, type Key } from '../../../src/game/events/cartwheel/rules';
import { limbsAt } from '../../../src/people/cartwheel';

const seeded = (seed: number) => (): number => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);
/** Plays with every key so far off its touch, in half turns. */
function play(off: number, wrong = false, length = 20): { wheel: Wheel; falls: number } {
  const w = new Wheel(length);
  let falls = 0;
  let next = 1;
  for (let i = 0; i < 20000 && !w.done; i++) {
    if (w.step(1 / 120) === 'fell') falls++;
    if (w.down > 0) next = w.halves + 1;
    else if (w.halves >= next + off) {
      const key: Key = (next % 2 === 1) !== wrong ? 'left' : 'right';
      if (w.press(key) === 'fell') falls++;
      next++;
    }
  }
  return { wheel: w, falls };
}

describe('cartwheels', () => {
  it('in time one gets faster and stays on the line', () => {
    const { wheel, falls } = play(0);
    expect(wheel.done).toBe(true);
    expect(falls).toBe(0);
    expect(Math.abs(wheel.side)).toBeLessThan(0.1);
    expect(wheel.flow).toBeGreaterThan(0.95);
    expect(wheel.time).toBeGreaterThan(7);
    expect(wheel.time).toBeLessThan(9.5);
  });
  it('always early or always late leads out of the lane', () => {
    expect(play(-0.4).falls).toBeGreaterThan(0);
    expect(play(0.2).falls).toBeGreaterThan(0);
  });
  it('without keys or with the wrong ones it takes long, but one arrives', () => {
    const w = new Wheel(20);
    for (let i = 0; i < 20000 && !w.done; i++) w.step(1 / 60);
    expect(w.done).toBe(true);
    expect(w.time).toBeGreaterThan(play(0).wheel.time * 1.6);
    expect(play(0, true).wheel.time).toBeGreaterThan(play(0).wheel.time * 1.6);
  });
  it('hammering both keys does not help', () => {
    const w = new Wheel(20);
    for (let i = 0; i < 20000 && !w.done; i++) (w.step(1 / 60), w.press(i % 2 ? 'left' : 'right'));
    expect(w.time).toBeGreaterThan(play(0).wheel.time * 1.4);
  });
  it('the children arrive between a good and a poor player', () => {
    const times = [0.45, 0.55, 0.62, 0.7, 0.78].flatMap((skill, i) => [1, 2, 3].map((n) => {
      const r = new Rival(20, skill, seeded(100 * i + n));
      for (let k = 0; k < 20000 && !r.wheel.done; k++) r.step(1 / 60);
      return r.wheel.time;
    }));
    expect(Math.min(...times)).toBeGreaterThan(play(0).wheel.time);
    expect(Math.max(...times)).toBeLessThan(26);
  });
  it('ranks by time, then by metres', () => {
    const make = (done: boolean, time: number, at: number): Wheel => Object.assign(new Wheel(20), { done, time, at });
    expect(ranking([make(false, 9, 12), make(true, 11, 20), make(true, 10, 20), make(false, 9, 15)])).toEqual([4, 2, 1, 3]);
    expect(LANE).toBeLessThan(1);
  });
});

describe('the body in a cartwheel', () => {
  const turn = 2 * HALF;
  const world = (a: number, p: readonly number[], hip: number): [number, number] => [p[0]! * Math.cos(a) + p[1]! * Math.sin(a), hip - p[0]! * Math.sin(a) + p[1]! * Math.cos(a)];
  it('always stands on something, and nothing goes into the ground', () => {
    for (let d = 0; d < 360; d += 3) {
      const a = (d * Math.PI) / 180;
      const l = limbsAt(a, turn);
      const low = [...l.hands, ...l.feet].map((p) => world(a, p, l.hip)[1]);
      expect(Math.min(...low), `${d}`).toBeGreaterThan(0.05);
      expect(Math.min(...low), `${d}`).toBeLessThan(0.22);
      expect(l.hip).toBeLessThan(1.25);
    }
  });
  it('never raises a straight arm', () => {
    for (let d = 0; d < 360; d += 2) {
      const a = (d * Math.PI) / 180;
      const l = limbsAt(a, turn);
      l.hands.forEach((h, i) => {
        const s = [0.18 * (i ? 1 : -1), 0.47];
        const long = Math.hypot(h[0] - s[0]!, h[1] - s[1]!);
        const drop = world(a, h, 0)[1] - world(a, s, 0)[1];
        // stretched by more than nine tenths: then it points at the ground
        if (long > 0.45) expect(drop / long, `${d} ${i}`).toBeLessThan(-0.5);
      });
    }
  });
  it('goes on without a jump', () => {
    for (let d = 0; d < 360; d++) {
      const [p, q] = [limbsAt((d * Math.PI) / 180, turn), limbsAt(((d + 1) * Math.PI) / 180, turn)];
      expect(Math.abs(p.hip - q.hip), `${d}`).toBeLessThan(0.04);
      for (const i of [0, 1]) for (const k of ['hands', 'feet'] as const) expect(Math.hypot(p[k][i]![0] - q[k][i]![0], p[k][i]![1] - q[k][i]![1]), `${k} ${i} ${d}`).toBeLessThan(0.1);
    }
  });
});
