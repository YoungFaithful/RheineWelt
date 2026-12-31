import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import { bareIn, coveredIn, mendHeights, showBare, stripPaths } from '../../src/world/mend/ground';

const bare = [{ rings: [[0, 0, 4, 0, 4, 4, 0, 4]], of: ['path_paving'] }];
/** Two triangles: one round (1, 1), one round (9, 9). */
const strips = (): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 3, 0, 0, 0, 0, 3, 8, 0, 8, 11, 0, 8, 8, 0, 11]), 3));
  return g.setIndex([0, 1, 2, 3, 4, 5]);
};

describe('mended ground', () => {
  it('writes single points of the grid and nothing else', () => {
    const h = { x0: 0, z0: -4, size: 4, samples: 3, heights: new Float32Array(9) };
    mendHeights('none', h, [[2, -2, 42.5]]);
    expect(Array.from(h.heights)).toEqual([0, 0, 0, 0, 42.5, 0, 0, 0, 0]);
  });
  it('takes paths of the named kind off a bare place, their edges too, and leaves roads', () => {
    for (const [kind, left] of [['path_paving', 3], ['path_paving_edge', 3], ['path_gravel', 6], ['asphalt', 6]] as const) {
      const g = strips();
      stripPaths(g, kind, bare);
      expect(g.index!.count).toBe(left);
    }
  });
  it('shows the ground again where the paths went', () => {
    const all = new Uint8Array(9).fill(255);
    const left = showBare(all, { x0: 0, z0: 0, size: 12 }, bare);
    const shown = Array.from({ length: 72 }, (_, k) => k).filter((k) => !((left[k >> 3]! >> (k & 7)) & 1));
    expect(shown).toEqual([0, 1, 2, 3, 12, 13, 14, 15]);
    expect(all.every((b) => b === 255)).toBe(true);
  });
  it('knows both flights and both side yards of the palace, and nothing with the switch off', () => {
    setSwitch('palaceGround', true);
    expect(bareIn('0_-2', []).length).toBe(4);
    // a yard that the border of the tile cut into two pieces
    const yard = [{ id: 'r12707632', rings: [[0, 0, 1, 0, 1, 1]] }, { id: 'r12707632', rings: [[5, 5, 6, 5, 6, 6]] }];
    expect(bareIn('0_-2', yard)[2]!.rings.length).toBe(2);
    expect(coveredIn('-1_-2').length).toBe(1);
    setSwitch('palaceGround', false);
    expect(bareIn('0_-2', [])).toEqual([]);
  });
});
