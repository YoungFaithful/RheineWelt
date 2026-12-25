import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { CELLS, placeGraffiti } from '../../src/world/dressing/place-graffiti';
import { quarterOf } from '../../src/world/dressing/quarter';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';

const own = { x0: 0, z0: -50, x1: 200, z1: 50 };
/** An abutment 60 m long and 3 m high at z = 10, looking south at the street. */
const wall = Float32Array.from([20, 5, 10, 80, 5, 10, 80, 8, 10, 20, 5, 10, 80, 8, 10, 20, 8, 10]);
function spray(name: string, quiet: { x: number; z: number }[] = []) {
  const road = { class: 'residential', name, width: 6, line: [0, 14, 200, 14] } as RoadLine;
  const tiles = [{ id: 'a', points: [], invented: [], barriers: [], roads: [road], buildings: [], areas: [], water: [], trees: [], shrubs: [] } as unknown as SiteTile];
  const site = new Site(tiles, [], new SurfaceMap({ x0: -50, z0: -50, x1: 250, z1: 50 } as never), () => 5);
  return placeGraffiti(site, tiles, [], { models: {} } as never, quarterOf(site, tiles), own, [wall], quiet);
}

describe('graffiti', () => {
  it('stays on the wall and does not cover itself', () => {
    const list = spray('Am Bahndamm');
    expect(list.length).toBeGreaterThan(5);
    expect(spray('Am Bahndamm')).toEqual(list);
    const paint = list.filter((g) => !g.id.endsWith('grey'));
    for (const g of paint) {
      expect(CELLS[g.cell]).toBeDefined();
      expect(g.x - g.w / 2 >= 19.9 && g.x + g.w / 2 <= 80.1, `${g.x} ${g.w}`).toBe(true);
      expect(g.y - g.h / 2 >= 5 && g.y + g.h / 2 <= 8).toBe(true);
      expect(Math.cos(g.r)).toBeGreaterThan(0.99);
      for (const o of paint) if (o !== g) expect(Math.abs(o.x - g.x)).toBeGreaterThanOrEqual((o.w + g.w) / 2 - 1e-6);
    }
  });
  it('is not found on show streets or at landmarks', () => {
    expect(spray('Königsallee')).toEqual([]);
    expect(spray('Am Bahndamm', [{ x: 50, z: 10 }])).toEqual([]);
  });
});
