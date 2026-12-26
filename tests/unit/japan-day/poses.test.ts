import { describe, expect, it } from 'vitest';
import { BY_DAY, BY_NIGHT, KINDS, LEARNT, MOVES } from '../../../src/game/events/japan-day/folk';
import { MOST_ROWS, MOVES as SHARED, RATE, wrongMoments, type Move } from '../../../src/game/events/shared/crowd/moves';

type V = [number, number, number];
const unit = (v: V): V => v.map((x) => x / Math.hypot(...v)) as V;
/** Metres of the upper arm and of the forearm, near enough for every figure. */
const [UPPER, FORE] = [0.29, 0.26];

/** Of one arm at one moment: degrees by which the elbow is bent, and how high the hand is over the shoulder. */
function arms(move: string, t: number): { side: string; bent: number; high: number }[] {
  const at = new Map<string, V>();
  MOVES[move]!.arms!((joint, x, y, z) => void at.set(joint, unit([x, y, z])), t);
  return ['L', 'R'].filter((k) => at.has(`${k}_UpperArm`)).map((side) => {
    const [u, f] = [at.get(`${side}_UpperArm`)!, at.get(`${side}_Forearm`)!];
    const dot = u[0] * f[0] + u[1] * f[1] + u[2] * f[2];
    return { side, bent: (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI, high: UPPER * u[1] + FORE * f[1] };
  });
}

/**
 * How an arm looks in a picture: seen from every side, from eye level up to 35 degrees above, the smallest bend at the elbow while the
 * hand is over the shoulder and the arm is not much foreshortened. A right angle in space can be a straight line in a picture.
 */
function seenBent([u, f]: readonly [V, V]): number {
  let least = 180;
  for (let pitch = 0; pitch <= 35; pitch += 5) for (let turn = 0; turn < 360; turn += 5) {
    const [a, p] = [(turn * Math.PI) / 180, (pitch * Math.PI) / 180];
    const flat = ([x, y, z]: V, long: number): [number, number] => [long * (x * Math.cos(a) + z * Math.sin(a)), long * (y * Math.cos(p) - (z * Math.cos(a) - x * Math.sin(a)) * Math.sin(p))];
    const [q, r] = [flat(unit(u), UPPER), flat(unit(f), FORE)];
    if (q[1] + r[1] < 0.05 || Math.hypot(q[0] + r[0], q[1] + r[1]) < 0.3) continue;
    const cos = (q[0] * r[0] + q[1] * r[1]) / (Math.hypot(...q) * Math.hypot(...r));
    least = Math.min(least, (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
  }
  return least;
}
/** Of both arms of a movement at one moment; an arm that is not posed hangs down. */
function pairs(move: Move, t: number): [V, V][] {
  const at = new Map<string, V>();
  move.arms?.((joint, x, y, z) => void at.set(joint, [x, y, z]), t);
  return ['L', 'R'].filter((k) => at.has(`${k}_UpperArm`)).map((k) => [at.get(`${k}_UpperArm`)!, at.get(`${k}_Forearm`)!]);
}

const VISITORS = Object.keys(MOVES).filter((m) => !MOVES[m]!.stage);

describe('no visitor lifts a straight arm', () => {
  for (const move of VISITORS) it(`${move}: at every moment, also between two frames`, () => {
    for (let i = 0; i < 600; i++) for (const a of arms(move, i / 600)) {
      if (a.high > -0.12) expect(a.bent, `${move} ${a.side} at ${i / 600}`).toBeGreaterThan(70);
    }
  });
  it.each([...VISITORS, 'clap', 'sitClap', 'guard'])('%s: no arm looks straight in a picture, from wherever it is taken', (name) => {
    const move = MOVES[name] ?? SHARED[name as keyof typeof SHARED];
    for (let i = 0; i < 60; i++) for (const arm of pairs(move, i / 60)) expect(seenBent(arm), `at ${i / 60}`).toBeGreaterThan(60);
  });
  it('the poses of before, with the elbow as high as the shoulder, would fail', () => {
    const before: Record<string, [V, V]> = { phone: [[0.5, 0.02, -0.8], [-0.5, 0.95, -0.05]], camera: [[0.42, -0.28, -0.82], [-0.62, 0.78, -0.4]], joy: [[0.85, -0.12, -0.3], [-0.12, 1, -0.05]] };
    for (const [name, arm] of Object.entries(before)) expect(seenBent(arm), name).toBeLessThan(10);
  });
  it.each(VISITORS)('%s keeps the rule of the shared crowd', (move) => expect(wrongMoments(MOVES[move]!, 600)).toEqual([]));
  it('and one hand over the shoulder is never there with the other one hanging down', () => {
    for (const move of VISITORS) for (let i = 0; i < 600; i++) {
      const high = arms(move, i / 600).map((a) => a.high);
      // an arm that is not posed hangs down
      const [top, other] = [Math.max(...high), high.length < 2 ? -1 : Math.min(...high)];
      if (top > 0) expect(other, `${move} at ${i / 600}`).toBeGreaterThan(-0.29);
    }
  });
  it('the people of the day only do what is listed here or keeps the hands low', () => {
    const low = ['idle', 'clap', 'sitClap', 'sit', 'guard'];
    for (const [, who, moves] of [...BY_DAY, ...BY_NIGHT]) for (const m of moves) expect([...Object.keys(MOVES), ...low], who).toContain(m);
    for (const [, who, moves] of [...BY_DAY, ...BY_NIGHT]) for (const m of moves) expect(MOVES[m]?.stage, `${who} ${m}`).toBeFalsy();
  });
});

it('the table of movements is not higher than a graphics chip takes', () => {
  // the clip of a walk is shorter than two seconds
  const moments = Object.values({ ...SHARED, ...LEARNT }).reduce((n, m) => n + (m.seconds === 'clip' ? 2 : m.seconds) * (m.there ? 2 : 1) * RATE, 0);
  expect(moments * KINDS.length).toBeLessThan(MOST_ROWS);
});
