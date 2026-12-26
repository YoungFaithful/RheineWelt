// Who stands before the pubs as part of the shared crowd (src/world/market/people/): any number of them, posed by the
// graphics chip. The few who talk to the player or laugh at him, and the waiters, are figures of their own (figures.ts).
import type { GroundAt } from '../../../core/types';
import { KINDS, lathe, Sewing, type MarketPeople, type Person } from '../../../world/market/people';
import type { Frame } from './plan';

/** Along the front, out of it, and what they look at, the same way. */
export type Spot = readonly [number, number, number, number];
const ADULTS = KINDS.filter((k) => k !== 'teen_fips');
const TOPS = [0x2c2f36, 0x4a3b30, 0x6e5638, 0x34465c, 0x5a2a28, 0x7b7a76, 0x8f9aa6, 0x3c4a36, 0x9a8a70, 0x503a52, 0xb0aca2, 0x27414a];
const LEGS = [0x22252b, 0x2a3346, 0x39465c, 0x2b2724, 0x4a5568, 0x1c1d20];
export const GLASS = 'pub glass';

/** Hands the crowd what it lacks: a small glass of dark beer. */
export function dressCrowd(people: MarketPeople): void {
  people.bring(GLASS, new Sewing()
    .add('right', lathe([[0, -0.055], [0.027, -0.055], [0.029, 0.045]], 9), 'own', 0x6a2510)
    .add('right', lathe([[0.029, 0.045], [0.03, 0.068], [0, 0.07]], 9), 'own', 0xf4ead2)
    .done());
}

/** `salt`: another number, other people. The light comes from the wall and gets weaker outwards. */
export function drinkers(f: Frame, spots: readonly Spot[], salt: number, standAt: GroundAt, few = false): Person[] {
  // before a small pub only five kinds of figure: each kind is a drawing of its own
  const kinds = few ? [0, 3, 5, 8, 10].map((k) => ADULTS[(k + salt) % ADULTS.length]!) : ADULTS;
  return spots.map(([u, o, lu, lo], i) => {
    const r = (k: number): number => { const v = Math.sin((i + 1) * 12.9898 + k * 78.233 + salt * 3.17) * 43758.5453; return v - Math.floor(v); };
    const [p, l] = [f.at(u, o), f.at(lu, lo)];
    const move = (['cup', 'drink', 'cup', 'drink', 'listen'] as const)[Math.floor(r(1) * 5)]!; // not 'talk': its arms come out straight
    const light = 1.25 / (1 + 0.1 * o * o);
    return {
      ...p, y: standAt(p.x, p.z) ?? 0, heading: Math.atan2(-(l.x - p.x), -(l.z - p.z)) + (r(2) - 0.5) * 0.5,
      kind: kinds[Math.floor(r(3) * kinds.length)]!, move, size: 0.95 + r(4) * 0.08, pace: 0.85 + r(5) * 0.3, phase: r(6),
      top: r(7) < 0.35 ? 0 : TOPS[Math.floor(r(8) * TOPS.length)]!, legs: LEGS[Math.floor(r(9) * LEGS.length)]!, scarf: 0x2a2c30,
      wear: move === 'cup' || move === 'drink' ? [GLASS] : [],
      warm: [-f.nx * light, 0.3 * light, -f.nz * light, light],
    };
  });
}

/** People who stroll to and fro along the middle of a lane, one for every four metres. */
export function strollers(line: readonly number[], salt: number, standAt: GroundAt): Person[] {
  const points: { x: number; y: number; z: number; s: number }[] = [];
  for (let i = 0; i + 1 < line.length; i += 2) {
    const [x, z] = [line[i]!, line[i + 1]!];
    const last = points.at(-1);
    const l = last ? Math.hypot(x - last.x, z - last.z) : 0;
    // a point every two metres, so that the feet follow the ground
    const n = last ? Math.max(1, Math.round(l / 2)) : 1;
    for (let k = 1; k <= n; k++) {
      const [px, pz] = last ? [last.x + ((x - last.x) * k) / n, last.z + ((z - last.z) * k) / n] : [x, z];
      points.push({ x: px, z: pz, y: standAt(px, pz) ?? 0, s: (last?.s ?? 0) + (l * k) / n });
    }
  }
  const length = points.at(-1)!.s;
  const n = Math.round(length / 4);
  return Array.from({ length: n }, (_, i) => {
    const r = (k: number): number => { const v = Math.sin((i + 1) * 12.9898 + k * 78.233 + salt * 3.17) * 43758.5453; return v - Math.floor(v); };
    const back = i % 2 === 0;
    const from = ((i + r(1) * 0.8) / n) * length;
    const at = points.find((p) => p.s >= (back ? length - from : from)) ?? points[0]!;
    return {
      x: at.x, y: at.y, z: at.z, heading: 0, kind: ADULTS[[1, 4, 6, 9][Math.floor(r(2) * 4)]!]!, move: 'walk', size: 0.95 + r(3) * 0.08, pace: 0.6 + r(4) * 0.25, phase: r(5),
      top: TOPS[Math.floor(r(6) * TOPS.length)]!, legs: LEGS[Math.floor(r(7) * LEGS.length)]!, scarf: 0x2a2c30, wear: [], warm: [0, 0.5, 0, 0.35],
      path: { points, length, side: 0.15 + r(8) * 0.95, from, back },
    };
  });
}
