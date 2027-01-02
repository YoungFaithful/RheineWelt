import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEAST, lineAt, placeOf, SLAB } from '../../../../src/world/brook-crossings/plan';
import { place, placedIn } from '../../../../src/world/brook-crossings/placed';
import { sampleTile } from '../../../../src/world/heightgrid';
import list from '../../content/bridges/small.json';

const WORLD = 'public/world-full/tiles';

describe.skipIf(!existsSync(WORLD))('the small bridges placed by hand', () => {
  for (const { id, tile } of list.placed) it(`${id} stands in the ground of its tile`, () => {
    const p = placedIn(tile).find((o) => o.id === id)!;
    const file = readFileSync(`${WORLD}/${tile}/height.bin`);
    const [i, j] = tile.split('_').map(Number) as [number, number];
    const t = { x0: i * 500, z0: j * 500, size: 500, samples: 251, heights: new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + 252004)) };
    const heights = t.heights.slice();
    const { crossing: c, boxes } = place(p, t, heights);
    const now = { ...t, heights };
    const at = (s: number, o: number, g = t): number => sampleTile(g, ...placeOf(c, s, o))!;
    c.sides.forEach((w, n) => {
      if (n === c.blind) return;
      const middle = (w.open[0] + w.open[1]) / 2;
      // room over the water, the bed dug before the opening, the slab not far over the ground that was there
      const room = lineAt(w, middle) - SLAB - (p.bed + 0.12);
      if (process.env.SHOW) console.warn(id, n, 'room', room.toFixed(2), 'slab', w.line.map((y) => y.toFixed(2)), 'long', c.long.toFixed(1), 'ground at it', [0, 0.25, 0.5, 0.75, 1].map((q) => at(w.from + (w.to - w.from) * q, w.o).toFixed(2)), 'dug before it', [0.3, 1, 2, 3].map((q) => at(middle, w.o + Math.sign(w.o) * q, now).toFixed(2)));
      expect(room).toBeGreaterThan(0.35);
      expect(Math.min(...w.top) - w.bed).toBeGreaterThanOrEqual(LEAST);
      expect(at(middle, w.o + Math.sign(w.o) * 0.3, now)).toBeLessThan(p.bed + 0.3);
      for (const s of [w.from, w.to]) expect(Math.abs(lineAt(w, s) - at(s, w.o))).toBeLessThan(0.5);
    });
    // no hole in the way: wherever it was dug between the walls, the part lies over it
    for (let o = -p.width / 2; o <= p.width / 2; o += 0.25) for (let s = -6; s <= c.long + 6; s += 0.25) {
      if (s < 0 || s > c.long) expect(at(s, o) - at(s, o, now), `${s} ${o}`).toBeLessThan(0.02);
    }
    // nor beside it on the side where the water stays in its pipe
    if (c.blind !== undefined) for (let o = p.width / 2; o < p.width / 2 + 5; o += 0.25) for (let s = -6; s <= c.long + 6; s += 0.25) {
      const way = c.blind ? o : -o;
      expect(at(s, way) - at(s, way, now), `${s} ${way}`).toBeLessThan(0.02);
    }
    expect(boxes.length).toBe(c.blind === undefined ? 14 : 7);
  });
});
