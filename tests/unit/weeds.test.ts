import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { placeWeeds, Weed, WEED_CELL } from '../../src/world/dressing/place-weeds';
import { quarterOf } from '../../src/world/dressing/quarter';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';

/** A street along x with a pavement to the south, as if nothing else were drawn. */
function town(name: string): { site: Site; tiles: SiteTile[] } {
  const road = { class: 'residential', name, width: 6, line: [0, 0, 200, 0] } as RoadLine;
  const tiles: SiteTile[] = [{ id: 'a', points: [], invented: [], barriers: [], roads: [road], buildings: [{ ring: [20, 10, 180, 10, 180, 20, 20, 20] }], areas: [], water: [], trees: [], shrubs: [] } as unknown as SiteTile];
  const kerb = { line: [0, 3, 200, 3], up: 0.12, behind: 'pavement', depth: 3, drops: [] } as never;
  return { tiles, site: new Site(tiles, [kerb], new SurfaceMap({ x0: -50, z0: -50, x1: 250, z1: 50 } as never), () => 5) };
}
const own = { x0: 0, z0: -50, x1: 200, z1: 50 };
const kit = { models: {} } as never;
const grow = (name: string, most?: number) => {
  const { site, tiles } = town(name);
  return placeWeeds(site, tiles, [], kit, quarterOf(site, tiles), own, most);
};

describe('weeds', () => {
  it('grow at the kerb and the wall of a side street, the same on every visit', () => {
    const w = grow('Erich-Müller-Straße');
    expect(w.at.length / 4).toBeGreaterThan(100);
    expect(grow('Erich-Müller-Straße').at).toEqual(w.at);
    const kinds = new Set(Array.from({ length: w.look.length / 4 }, (_, i) => w.look[i * 4]));
    expect(kinds.has(Weed.strip)).toBe(true);
    for (let i = 0; i < w.at.length; i += 4) {
      const [x, z] = [w.at[i]!, w.at[i + 2]!];
      expect(x > 20 && x < 180 && z > 10 && z < 20, `in the house at ${x} ${z}`).toBe(false);
      expect(w.at[i + 3]).toBeGreaterThan(0);
    }
  });
  it('are nearly absent on the show streets', () => {
    expect(grow('Königsallee').at.length).toBeLessThan(grow('Erich-Müller-Straße').at.length / 5);
  });
  it('keep to the budget, and every cell lists its own', () => {
    const w = grow('Erich-Müller-Straße', 60);
    expect(w.at.length / 4).toBe(60);
    let n = 0;
    for (let c = 0; c < w.cells.length; c += 4) {
      expect(w.cells[c + 2]).toBe(n);
      for (let i = n; i < n + w.cells[c + 3]!; i++) expect(Math.floor(w.at[i * 4]! / WEED_CELL)).toBe(w.cells[c]);
      n += w.cells[c + 3]!;
    }
    expect(n).toBe(60);
  });
});
