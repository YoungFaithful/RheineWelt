import { describe, expect, it } from 'vitest';
import type { Sheet } from '../../src/world/mend/glb';
import { fillHoles } from '../../src/world/mend/holes';

type Box = [x0: number, x1: number, z0: number, z1: number];
const tile = { x0: 0, z0: 0, size: 40 };

function sheet(kind: string, y: number, ...boxes: Box[]): Sheet {
  const s = { position: [] as number[], normal: [] as number[], uv: [] as number[], uv1: [] as number[], index: [] as number[] };
  for (const [x0, x1, z0, z1] of boxes) {
    const n = s.position.length / 3;
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const) {
      s.position.push(x, y, z);
      s.normal.push(0, 1, 0);
      s.uv.push(x / 2, z / 2);
      s.uv1.push(0, 1);
    }
    s.index.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }
  return { kind, position: Float32Array.from(s.position), normal: Float32Array.from(s.normal), uv: Float32Array.from(s.uv), uv1: Float32Array.from(s.uv1), index: Uint32Array.from(s.index) };
}
/** Boxes that leave a hole in a larger one. */
const around = ([x0, x1, z0, z1]: Box, [a, b, c, d]: Box): Box[] => [[x0, x1, z0, c], [x0, x1, d, z1], [x0, a, c, d], [b, x1, c, d]];

describe('holes between the surfaces of a street', () => {
  it('in the carriageway become carriageway, at its height and with its picture going on', () => {
    const { holes, sheets } = fillHoles([sheet('road_asphalt', 2, ...around([0, 40, 0, 20], [10, 13, 8, 10]))], tile);
    expect(holes).toEqual([{ x: 11.5, z: 9, area: 6, wide: expect.closeTo(1.2, 5), kind: 'road_asphalt' }]);
    const s = sheets[0]!;
    for (let k = 0; k < s.position.length / 3; k++) {
      expect(s.position[k * 3 + 1]).toBeCloseTo(1.997, 3);
      expect(s.uv[k * 2]).toBeCloseTo(s.position[k * 3]! / 2, 4);
    }
    // seen from above
    const p = [0, 1, 2].map((c) => [s.position[s.index[c]! * 3]!, s.position[s.index[c]! * 3 + 2]!]);
    expect((p[1]![0]! - p[0]![0]!) * (p[2]![1]! - p[0]![1]!) - (p[2]![0]! - p[0]![0]!) * (p[1]![1]! - p[0]![1]!)).toBeLessThan(0);
  });

  it('a thin gap between slabs and their kerb is paved, never with the asphalt behind the kerb', () => {
    const { holes } = fillHoles([sheet('road_asphalt', 0, [0, 40, 0, 10]), sheet('kerb', 0.12, [0, 40, 10, 10.25]), sheet('pave_slabs', 0.12, ...around([0, 40, 10.25, 13], [5, 15, 10.25, 10.5]))], tile);
    expect(holes.map((h) => h.kind)).toEqual(['pave_slabs']);
  });

  it('a green island with a kerb round it, a front garden and open ground stay', () => {
    const island = [sheet('road_asphalt', 0, ...around([0, 40, 0, 12], [4.75, 8.25, 3.75, 7.25])), sheet('kerb', 0.12, ...around([4.75, 8.25, 3.75, 7.25], [5, 8, 4, 7]))];
    expect(fillHoles(island, tile).holes).toEqual([]);
    const garden = [sheet('pave_slabs', 0, [0, 10, 0, 2], [0, 2, 2, 5], [6, 10, 2, 5])];
    expect(fillHoles(garden, tile, [{ ring: [0, 5, 10, 5, 10, 12, 0, 12] }]).holes).toEqual([]);
  });

  it('only what really lies there counts as covered: beside a path that ends within a cell the ground goes on', () => {
    const { covered } = fillHoles([sheet('path_paving', 0, [10, 12.15, 0, 20])], tile);
    expect(covered(12.1, 5)).toBe(true);
    expect(covered(12.2, 5)).toBe(false);
    const hole = fillHoles([sheet('road_asphalt', 2, ...around([0, 40, 0, 20], [10, 13, 8, 10]))], tile);
    expect(hole.covered(10.01, 8.01)).toBe(true);
  });

  it('scraps of paving join their neighbour with the longest border, the way to a door stays', () => {
    const [slabs, scrap, alone, door] = [sheet('pave_slabs', 0.1, ...around([0, 40, 10, 14], [20, 22, 10, 11])), sheet('pave_drive', 0.1, [20, 22, 10, 11]), sheet('pave_blocks', 0.1, [30, 31.5, 20, 21.5]), sheet('path_paving', 0, [5, 6, 14, 16])];
    const { holes, moved } = fillHoles([slabs, scrap, alone, door], tile, [{ ring: [0, 16, 12, 16, 12, 25, 0, 25] }]);
    expect(holes.map((h) => [h.was, h.kind])).toEqual([['pave_drive', 'pave_slabs'], ['pave_blocks', 'verge_grass']]);
    expect([...moved.get(scrap)!.values()]).toEqual(['pave_slabs', 'pave_slabs']);
    expect(moved.has(door)).toBe(false);
  });
});
