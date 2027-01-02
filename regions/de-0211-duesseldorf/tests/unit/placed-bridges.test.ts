import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { concreteOf, lawnAt, LEAST, lineAt, placeOf, SLAB } from '../../../../src/world/brook-crossings/plan';
import { opened, paint, place, placedIn } from '../../../../src/world/brook-crossings/placed';
import { sampleTile } from '../../../../src/world/heightgrid';
import { SURFACE_CLASSES } from '../../../../src/world/surfaces';
import { waterLevels } from '../../../../src/water/flat-water';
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
      const [from, to] = concreteOf(c, w);
      for (const s of [from, to]) expect(Math.abs(lineAt(w, s) - at(s, w.o))).toBeLessThan(0.5);
      if (!c.grass) return;
      // in the grass: no concrete beyond the head wall, and the lawn lies on the ground that was there, closed down to what was dug
      expect(to - from).toBeLessThan(p.span + 1);
      for (let s = w.from; s <= w.to; s += 0.1) expect(Math.abs(lawnAt(w, s, at(s, w.o)) - at(s, w.o)), `${s}`).toBeLessThan(0.15);
      for (const s of [w.from, w.to]) expect(at(s, w.o) - at(s, w.o, now)).toBeLessThan(0.05);
      for (const b of boxes) expect(Math.hypot(b.x - p.at[0], b.z - p.at[1])).toBeLessThan(p.width / 2 + 2.5);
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
  for (const { id, tile } of list.placed) it(`${id} has its water where it is dug and nowhere else`, () => {
    const p = placedIn(tile).find((o) => o.id === id)!;
    const file = readFileSync(`${WORLD}/${tile}/height.bin`);
    const [i, j] = tile.split('_').map(Number) as [number, number];
    const t = { x0: i * 500, z0: j * 500, size: 500, samples: 251, heights: new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + 252004)) };
    const now = { ...t, heights: t.heights.slice() };
    const { crossing: c } = place(p, t, now.heights);
    const d = JSON.parse(readFileSync(`${WORLD}/${tile}/data.json`, 'utf8'));
    const water = opened(d.water, [p]);
    const w = waterLevels(water, now, (x, z) => sampleTile(now, x, z), [], true, {}, true, true)!;
    const level = w.cuts.filter((k) => Math.hypot(k.x - p.at[0], k.z - p.at[1]) < 8).map((k) => k.level);
    if (process.env.SHOW) console.warn(id, 'bed', p.bed, 'level', Math.min(...level).toFixed(2), Math.max(...level).toFixed(2));
    expect(level.length).toBeGreaterThan(2);
    for (const y of level) {
      expect(y).toBeGreaterThan(p.bed);
      expect(y).toBeLessThan(Math.min(...c.sides[1].line) - SLAB - 0.2);
    }
    // the picture: all water before, with a way of class 2 across it
    const n = 2000;
    const [blue, lawn] = [SURFACE_CLASSES.indexOf('water'), SURFACE_CLASSES.indexOf('lawn')];
    const a = new Uint8Array(n * n).fill(lawn);
    const pixel = (x: number, z: number): number => Math.floor((z - t.z0) * 4) * n + Math.floor((x - t.x0) * 4);
    for (let s = -6; s < c.long + 6; s += 0.1) for (let o = -12; o < 12; o += 0.1) {
      const [x, z] = placeOf(c, s, o);
      const mid = Math.abs(s - c.long / 2) < 2;
      a[pixel(x, z)] = mid ? blue : Math.abs(o) < 0.9 ? 2 : lawn;
    }
    paint([a], [p], t);
    const seen = (s: number, o: number): number => a[pixel(...placeOf(c, s, o))]!;
    expect(seen(c.long / 2, 0)).toBe(2);
    expect(seen(c.long / 2, p.width / 2 - 0.6)).toBe(lawn);
    const out = c.sides[1];
    expect(seen((out.open[0] + out.open[1]) / 2, out.o + 1)).toBe(blue);
    for (const v of out.wings) expect(seen(v.s + Math.sign(v.end[0] - v.s) * 0.6, out.o + 0.4)).toBe(lawn);
  });
});
