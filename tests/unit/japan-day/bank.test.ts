// The Japan day on the river wall of the old town (src/world/riverside/): what stands and who stands where must fit to it.
import { describe, expect, it } from 'vitest';
import site from '@region/content/japan-day/site.json';
import type { Crowds, Reveller } from '../../../src/game/events/shared/crowd';
import { compassToHeading } from '../../../src/core/coords';
import { along, placed } from '../../../src/game/events/japan-day/site';
import { STAGE } from '../../../src/game/events/japan-day/build';
import { insideRing } from '../../../src/world/lines';
import { banks, type Bank } from '../../../src/world/riverside/bank';
import { items } from '../../../src/world/riverside/plan';
import { benches, strolls, things } from '../../../src/world/riverside/square';
import { Strollers } from '../../../src/world/riverside/strollers';

type XZ = [number, number];
const bank = (id: string): Bank => banks().find((b) => b.data.id === id)!;
const north = bank('promenade-north');
const steps = bank('castle-steps');
/** Trees, lamps and benches of the northern promenade, and the furniture of the square. */
const trees: XZ[] = north.data.trees.flatMap((d, row) => Array.from({ length: Math.ceil((north.length - 7 - row * 3.8) / 7.6) }, (_, n): XZ => {
  const p = north.at(5 + row * 3.8 + n * 7.6, d);
  return [p.x, p.z];
}));
const fixed: XZ[] = [...trees, ...items(north).items.map((o): XZ => [north.at(o.s, o.d).x, north.at(o.s, o.d).z]), ...benches.map((b): XZ => [b[0]!, b[1]!]), ...things.filter((t) => t[0] !== 'manhole').map((t): XZ => [t[1], t[2]])];
/** Into the frame of something at `at` that looks to `to`: x to the side, z behind it. */
const within = (at: { x: number; z: number; to: number }, [x, z]: XZ): XZ => {
  const h = compassToHeading(at.to);
  const [c, s] = [Math.cos(h), Math.sin(h)];
  return [(x - at.x) * c - (z - at.z) * s, (x - at.x) * s + (z - at.z) * c];
};

describe('the Japan day on the river wall', () => {
  it('turns into a frame and back', () => {
    const p = placed(site.stage, compassToHeading(site.stage.to), 2, 5);
    const [x, z] = within(site.stage, [p.x, p.z]);
    expect(x).toBeCloseTo(2);
    expect(z).toBeCloseTo(5);
  });
  it('has nothing of the bank in its stage and stalls', () => {
    const boxes = [{ ...site.stage, half: STAGE.wide / 2 + 1.2, deep: STAGE.deep + 1.2 }, ...site.stalls.map((s) => ({ ...s, half: 2.45, deep: 3 }))];
    for (const b of boxes) for (const p of fixed) {
      const [x, z] = within(b, p);
      expect(Math.abs(x) < b.half && z > -0.5 && z < b.deep, `${p} in the one at ${b.x}, ${b.z}`).toBe(false);
    }
  });
  it('has its stalls on the promenade, open to the river', () => {
    for (const s of site.stalls) {
      const q = north.find(s.x, s.z)!;
      expect(q.d - 3).toBeGreaterThan(-north.data.deck);
      const front = placed(s, compassToHeading(s.to), 0, -3);
      expect(north.find(front.x, front.z)!.d).toBeGreaterThan(q.d + 2.9);
    }
  });
  it('hangs its lanterns on poles that touch nothing', () => {
    for (const line of site.lanterns) for (const p of along(line as unknown as XZ[], 8)) for (const [x, z] of fixed) expect(Math.hypot(x - p.x, z - p.z)).toBeGreaterThan(0.4);
  });
  it('has the evening\'s crowd on dry stone', () => {
    const edge = (b: Bank, line: number[][]): void => {
      for (const [x, z] of line) {
        const q = b.find(x!, z!)!;
        expect(q.d).toBeLessThan(b.wide(q.s) - 0.5);
      }
    };
    edge(north, site.rails[3]!.line);
    edge(steps, site.rails[4]!.line);
    edge(north, site.blankets[0]!);
    for (const line of site.seats) for (const [x, z] of line) expect(steps.find(x!, z!)!.d).toBeLessThan(steps.data.steps!.depth);
  });
  it('keeps the bank\'s own people out of it', () => {
    const [day, night] = [site.apart.day, site.apart.night];
    const taken = (rings: number[][], [x, z]: number[]): boolean => rings.some((r) => insideRing(x!, z!, r));
    for (const s of site.stalls) for (const rings of [day, night]) expect(taken(rings, [s.x, s.z])).toBe(true);
    for (const line of [...site.rails.map((r) => r.line), ...site.seats, ...site.blankets]) for (const p of line) expect(taken(night, p), String(p)).toBe(true);
    for (const x of [-6, 0, 6]) for (const z of [-20, -3, 7]) {
      const p = placed(site.stage, compassToHeading(site.stage.to), x, z);
      expect(taken(day, [p.x, p.z]), `${x} ${z}`).toBe(true);
    }
    // whoever walks up and down there goes elsewhere, and comes back afterwards
    let list: Reveller[] = [];
    const crowds = { walk: () => 1.4, lot: (_: string, l: Reveller[]) => ((list = l), { root: {}, moved() {}, drop() {} }) } as unknown as Crowds;
    const s = new Strollers(crowds, strolls(), ['man_red'], () => 36);
    const eye = { x: site.stage.x, z: site.stage.z };
    s.update(0.1, 1, eye);
    const all = s.count;
    expect(list.some((p) => p.y > 0 && taken(day, [p.x, p.z]))).toBe(true);
    s.keepOff((x, z) => taken(day, [x, z]));
    s.update(0.1, 1, eye);
    expect(list.some((p) => p.y > 0 && taken(day, [p.x, p.z]))).toBe(false);
    expect(s.count).toBeGreaterThan(40);
    s.keepOff(null);
    s.update(0.1, 1, eye);
    expect(s.count).toBe(all);
  });
});
