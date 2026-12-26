import { describe, expect, it } from 'vitest';
import rails from '@region/content/traffic/rails/lines.json';
import { onPlatform } from '../../src/world/stations/plan';
import { rustOf } from '../../src/world/streets';
import { buildSquare } from '../../src/world/trackside/build';
import { greenOf, squares } from '../../src/world/trackside/plan';

const LINES = (rails as unknown as { lines: { kind: string; line: number[] }[] }).lines.filter((l) => l.kind === 'sbahn').map((l) => l.line);
/** Metres to the middle of the nearest S-Bahn track. */
const toTrack = (x: number, z: number): number => {
  let best = Infinity;
  for (const l of LINES) for (let i = 0; i + 5 < l.length; i += 3) {
    const [ax, az, dx, dz] = [l[i]!, l[i + 2]!, l[i + 3]! - l[i]!, l[i + 5]! - l[i + 2]!];
    if (Math.min(ax, ax + dx) > x + 6 || Math.max(ax, ax + dx) < x - 6) continue;
    const f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * f - x, az + dz * f - z));
  }
  return best;
};

describe('beside the tracks', () => {
  const all = squares();

  it('nothing stands in the way of a train or on a platform', () => {
    const stands = all.flatMap((q) => [...q.signals, ...q.boards].map((s) => [s[0], s[1]] as const));
    expect(stands.length).toBeGreaterThan(300);
    expect(stands.filter(([x, z]) => toTrack(x, z) < 2.1 || onPlatform(x, z))).toEqual([]);
    const lids = all.flatMap((q) => q.lids.filter((_, i) => i % 9 === 0));
    expect(lids.filter((l) => toTrack(l.ax, l.az) < 2.1)).toEqual([]);
  });

  it('a square is few triangles', () => {
    for (const q of all) {
      const { signs, low } = buildSquare(q, 40, () => 40);
      const n = [signs, low].reduce((s, g) => s + (g ? g.getAttribute('position').count / 3 : 0), 0);
      expect(n, `${q.x0} ${q.z0}`).toBeLessThan(14000);
    }
  });

  it('every bush belongs to one tile, and birches keep farther away', () => {
    const { trees, shrubs } = greenOf(500, -1500, 500, () => 45, 3);
    expect(shrubs.length).toBeGreaterThan(20);
    expect([...trees, ...shrubs].every((p) => p.x >= 500 && p.x < 1000 && p.z >= -1500 && p.z < -1000)).toBe(true);
    expect(trees.every((t) => t.species === 3 && toTrack(t.x, t.z) > 4.5)).toBe(true);
  });

  it('the ballast is brown at the track and grey beside it', () => {
    const at = [0, 0.9, 1.6, 2.3, 9];
    const rust = rustOf({ count: at.length, getX: (i: number) => at[i]!, getZ: () => 20 }, [{ line: [0, 0, 0, 40] }]);
    expect([...rust]).toEqual([255, 255, 128, 0, 0]);
  });
});
