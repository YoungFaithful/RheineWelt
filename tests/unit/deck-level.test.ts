import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import { liftAt, liftPart, liftSolids, type DeckLevel } from '../../src/world/deck-level';
import data from '../../regions/de-0211-duesseldorf/content/bridges/levels.json';

const decks = data.decks as DeckLevel[];

describe('decks laid too low', () => {
  beforeAll(() => setSwitch('deckLevels', true));
  afterAll(() => setSwitch('deckLevels', false));

  it('meet at one height in both corners of the footbridge at the harbour mouth, without a step or a steep piece', () => {
    for (const d of decks) {
      for (let i = 0; i + 1 < d.points.length; i++) {
        const [a, b] = [d.points[i]!, d.points[i + 1]!];
        expect(Math.abs(b[3]! - a[3]!)).toBeLessThan(0.08);
      }
    }
    const ends = decks.flatMap((d) => [d.points[0]!, d.points[d.points.length - 1]!]);
    for (const [x, z] of [[-7630.8, -7425.7], [-7695, -7506.7]] as const) {
      const here = ends.filter((p) => Math.hypot(p[0]! - x, p[1]! - z) < 0.7).map((p) => p[3]!);
      expect(here.length).toBe(3);
      expect(Math.max(...here) - Math.min(...here)).toBeLessThan(0.06);
    }
  });

  it('lift surface, underside and railing alike, and neither a pier\'s foot nor what stands beside', () => {
    const [x, z, was, is] = decks[1]!.points[6] as [number, number, number, number];
    const up = is - was;
    expect(up).toBeGreaterThan(2);
    for (const y of [was, was - 0.35, was + 1]) expect(liftAt(decks, x, y, z)).toBeCloseTo(up);
    expect(liftAt(decks, x, was - 6, z)).toBe(0);
    expect(liftAt(decks, x + 8, was, z)).toBe(0);
  });

  it('change the solid and the drawn deck by the same, and no other tile', () => {
    const [x, z, was, is] = decks[1]!.points[6] as [number, number, number, number];
    const solids = { vertices: new Float32Array([x, was, z, x + 30, was, z, x, was - 9, z]), indices: new Uint32Array([0, 1, 2]) };
    expect(liftSolids('0_0', solids)).toBe(solids);
    const lifted = liftSolids('-16_-15', solids)!;
    expect(lifted.vertices[1]).toBeCloseTo(is, 1);
    expect([lifted.vertices[4], lifted.vertices[7]]).toEqual([solids.vertices[4], solids.vertices[7]]);
    const at = new THREE.Matrix4().makeTranslation(-7750, 0, -7250);
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([x + 7750, was, z + 7250], 3));
    liftPart('-16_-15', g, at, 'path_concrete');
    expect(g.getAttribute('position').getY(0)).toBeCloseTo(is, 1);
  });
});
