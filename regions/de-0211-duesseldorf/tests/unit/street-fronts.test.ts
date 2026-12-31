import { describe, expect, it } from 'vitest';
import { Form } from '../../../../src/world/boulevard/form';
import { buildStreetFront } from '../../../../src/world/street-fronts/build';
import { covered, FRONTS, SKYBRIDGES, skybridgeCarves } from '../../../../src/world/street-fronts/plan';

describe('the house fronts designed for a street', () => {
  it('has one id per front, a look that exists and a wall that faces somewhere', () => {
    expect(new Set(FRONTS.map((f) => f.id)).size).toBe(FRONTS.length);
    for (const f of FRONTS) {
      expect(f.style, f.id).toBeDefined();
      expect(f.frame.long, f.id).toBeGreaterThan(3);
      expect(f.high, f.id).toBeGreaterThan(f.ground.high + f.storeys * 2.6);
    }
  });

  it('turns every front to the street, between its two sides', () => {
    // the Kasernenstraße runs north and south: ids with w stand on its west side and look east, those with e the other way
    for (const f of FRONTS) if (!f.id.startsWith('koe')) expect(Math.sign(f.frame.n[0]), f.id).toBe(f.id.startsWith('w') ? 1 : -1);
    // Königsallee 63-65 stands on a corner: one side looks east, the cut corner south-east, the Adersstraße south
    const n = (id: string): readonly [number, number] => FRONTS.find((f) => f.id === id)!.frame.n;
    expect(n('koe63')[0]).toBeGreaterThan(0.9);
    for (const i of [0, 1] as const) expect(n('koe63-corner')[i]).toBeGreaterThan(0.5);
    for (const id of ['koe63-aders-e', 'koe63-aders-m', 'koe63-aders-w']) expect(n(id)[1], id).toBeGreaterThan(0.9);
  });

  it('builds every front, above its pavement and close before its wall', () => {
    let triangles = 0;
    for (const front of FRONTS) {
      const f = new Form();
      buildStreetFront(f, front);
      const g = f.geometry();
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.min.y, front.id).toBeGreaterThan(-0.7);
      expect(box.max.z, front.id).toBeLessThan(2);
      expect(box.max.x - box.min.x, front.id).toBeLessThan(front.frame.long + 1);
      triangles += f.triangles;
    }
    expect(triangles).toBeLessThan(200_000);
    console.log('fronts', FRONTS.length, 'triangles', triangles);
  });

  it('cuts the baked wall of a bridge out down to the street, between its two houses only', () => {
    for (const [n, carve] of skybridgeCarves().entries()) {
      const s = SKYBRIDGES[n]!;
      expect(carve.half[0], s.id).toBeCloseTo(s.frame.long / 2 - 0.5);
      expect(carve.y[0], s.id).toBeLessThan(30);
      expect(carve.half[1], s.id).toBeLessThan(2);
      expect(covered(carve.centre[0], carve.centre[1]), s.id).toBe(true);
    }
  });

  it('knows which fittings of the baked houses are behind a front', () => {
    const f = FRONTS[0]!;
    const before = f.frame.at(f.frame.long / 2, 0.2);
    const street = f.frame.at(f.frame.long / 2, 6);
    expect(covered(before.x, before.z)).toBe(true);
    expect(covered(street.x, street.z)).toBe(false);
    expect(covered(before.x, before.z, 40)).toBe(true);
    expect(covered(before.x, before.z, 36.5 + f.high + 2)).toBe(false);
  });
});
