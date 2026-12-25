import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bareOn } from '../../src/world/season';
import { DECIDUOUS, bareSpecies, fewerCards, longestBoughs } from '../../src/world/vegetation/bare';
import type { Species } from '../../src/world/vegetation/foliage';

/** So many loose cards of two triangles, each as high as its number. */
function cards(n: number): THREE.BufferGeometry {
  const at: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    at.push(i, 0, 0, i + 0.5, 0, 0, i + 0.5, i + 1, 0, i, i + 1, 0);
    index.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setIndex(index);
}

describe('winter trees', () => {
  it('are bare from 10 November to 31 March, over New Year', () => {
    const on = (month: number, day: number) => bareOn({ month, day });
    expect([on(11, 9), on(11, 10), on(12, 25), on(1, 1), on(3, 31), on(4, 1), on(7, 1)]).toEqual([false, true, true, true, true, false, false]);
  });

  it('keep whole cards, and the longest boughs first', () => {
    const some = fewerCards(cards(1000), 0.4).index!;
    expect(some.count / 6).toBeGreaterThan(330);
    expect(some.count / 6).toBeLessThan(470);
    for (let i = 0; i < some.count; i += 6) expect(new Set([0, 1, 2, 3, 4, 5].map((k) => some.getX(i + k) >> 2)).size).toBe(1);
    expect([...new Set([...longestBoughs(cards(50), 6).index!.array].map((i) => i >> 2))]).toEqual([49, 48, 47]);
  });

  it('leave evergreens alone', () => {
    for (const id of ['pine', 'spruce', 'hedge', 'shrub_laurel']) {
      const s = { id, variants: [] } as Species;
      expect(DECIDUOUS.has(id)).toBe(false);
      expect(bareSpecies(s)).toBe(s);
    }
  });
});
