// The heights of all lines (tools/traffic/rail_heights.py): no train climbs what no train can, and none floats above its bridge.
import { describe, expect, it } from 'vitest';
import trams from '@region/content/traffic/tram-lines.json';
import railways from '@region/content/traffic/rails/lines.json';
import light from '@region/content/underground/lines.json';
import fixture from '../fixtures/rail-decks.json';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';

/**
 * Steepest climb over 20 m. Railway: 4 % is the most the German railway rules (EBO § 7) allow a branch line; half a percent more because
 * the ground is known every 2 m only. Trams: 7 %, the steepest ramps here have 6 %. The same as in the tool.
 */
const STEEP = { tram: 0.07, sbahn: 0.045 } as const;
const OVER = 20;
/** The rail lies so far over the solid top of a bridge, metres; so much more or less is let pass, as some decks have a dent of half a metre. */
const RAIL = { tram: 0.03, sbahn: 0.17 } as const;
const LET = 0.65;
const paths = [trams, railways, light].flatMap((f) => (f.lines as unknown as RailLine[]).map((l) => new RailPath(l)));

describe('the heights of the lines', () => {
  it('climb no steeper than a train of their kind does', () => {
    for (const p of paths) {
      let [worst, where] = [0, ''];
      for (let s = 0; s + OVER < p.length; s += 5) {
        const [a, b] = [p.spot(s), p.spot(s + OVER)];
        const climb = Math.abs(b.y! - a.y!) / OVER;
        if (climb > worst) [worst, where] = [climb, `${a.x.toFixed(0)}, ${a.z.toFixed(0)}`];
      }
      expect(worst, `${p.line.ref} ${p.line.to} at ${where}`).toBeLessThan(STEEP[p.line.kind]);
    }
  });

  it('lie on the deck where a line runs over a bridge', () => {
    for (const p of paths) for (const [x, z, y] of (fixture.decks as unknown as Record<string, [number, number, number][]>)[`${p.line.ref} ${p.line.to}`] ?? []) {
      const met: number[] = [];
      for (const [i, a] of p.points.slice(0, -1).entries()) {
        const b = p.points[i + 1]!;
        const near = b.s - a.s + 1;
        if (near <= 1 || Math.abs(a.x - x) > near || Math.abs(a.z - z) > near) continue;
        const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (b.s - a.s) ** 2));
        const d = Math.hypot(a.x + (b.x - a.x) * t - x, a.z + (b.z - a.z) * t - z);
        if (d < 0.6) met.push(a.y! + (b.y! - a.y!) * t);
      }
      // where a line crosses itself, the level that is meant
      const h = met.sort((v, w) => Math.abs(v - y) - Math.abs(w - y))[0] ?? NaN;
      expect(Math.abs(h - y - RAIL[p.line.kind]), `${p.line.ref} ${p.line.to} at ${x}, ${z}: rail ${h.toFixed(2)}, deck ${y}`).toBeLessThan(LET);
    }
  });

  it('take the U79 over its own bridge at Danziger Straße, not over that of the road', () => {
    for (const p of paths.filter((k) => k.line.ref === 'U79')) {
      let least = { d: Infinity, y: 0 };
      for (let s = 0; s < p.length; s += 2) {
        const q = p.spot(s);
        const d = Math.hypot(q.x + 7955, q.z + 13380);
        if (d < least.d) least = { d, y: q.y! };
      }
      expect(least.d).toBeLessThan(10);
      expect(least.y).toBeLessThan(32.2);
      expect(least.y).toBeGreaterThan(31.4);
    }
  });
});
