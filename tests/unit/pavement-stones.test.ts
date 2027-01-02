import { describe, expect, it } from 'vitest';
import GOERRES from '../../regions/de-0211-duesseldorf/content/pavement-stones/goerres.json';
import BOULEVARD from '../../regions/de-0211-duesseldorf/content/boulevard/fronts.json';
import { corners } from '../../src/world/pavement-stones/plan';

describe('stones in the pavement before the Görres-Gymnasium', () => {
  const { stones, size } = GOERRES;

  it('each has an id and a picture of its own, and none lies on another', () => {
    expect(stones).toHaveLength(23);
    expect(new Set(stones.map((s) => s.id)).size).toBe(23);
    expect(new Set(stones.map((s) => s.cell)).size).toBe(23);
    for (const [i, a] of stones.entries()) for (const b of stones.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(size * 1.3);
  });

  it('lie in the order of the years from south to north, clear of the wall, heads towards it', () => {
    const years = stones.map((s) => s.id);
    expect(years).toEqual([...years].sort());
    for (const [i, s] of stones.entries()) if (i) expect(s.z).toBeLessThan(stones[i - 1]!.z);
    // the front of the boulevard, which stands half a metre before the wall, and the socles of its piers
    const front = BOULEVARD.fronts.find((f) => f.id === 'w18') ?? { a: [-6155.07, -7759.68], b: [-6153.87, -7786.68] };
    const [[ax, az], [bx, bz]] = [front.a, front.b] as [number[], number[]] as [[number, number], [number, number]];
    const wall = (z: number): number => ax + ((z - az) / (bz - az)) * (bx - ax);
    const all = corners(GOERRES);
    for (const c of all) expect(c.x - wall(c.z), `${c.x} ${c.z}`).toBeGreaterThan(0.2);
    for (let i = 0; i < all.length; i += 4) {
      const [headLeft, headRight, , footLeft] = all.slice(i, i + 4) as [typeof all[0], typeof all[0], typeof all[0], typeof all[0]];
      expect(headLeft!.x).toBeLessThan(footLeft!.x - 0.3);
      expect(headRight!.z).toBeLessThan(headLeft!.z - 0.3); // who reads them faces the wall, north is on the right
      expect(headLeft!.v).toBeLessThan(footLeft!.v);
    }
  });
});
