import { expect, it } from 'vitest';
import { apron, boxRound, clearOf, covered, grassEnds, lineAt, openCrossings, pavementEnds, placeOf, shownAgain, SLAB, taut, toConcrete, toWall, topAt, wallsAcross } from '../../src/world/brook-crossings/plan';
import { boxesOf, postsOf } from '../../src/world/brook-crossings/build';
import { smallBridge } from '../../src/world/brook-crossings/bridge';
import { sampleTile } from '../../src/world/heightgrid';

// a brook along x at z = 50 in a ditch 2 m deep, filled up between x = 46 and 54 where a path crosses
const n = 51;
const made = (dam = true) => {
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[j * n + i] = dam && i * 2 >= 46 && i * 2 <= 54 ? 40 : Math.min(40, 38 + Math.max(0, Math.abs(j * 2 - 50) - 2));
  return { x0: 0, z0: 0, size: 100, samples: n, heights };
};
const brook = { id: 'w', kind: 'stream', width: 2, line: [0, 50, 100, 50] };
const path = { id: 'p', line: [50, 44, 50, 56], width: 2, bridge: true, surface: 'asphalt' };
const dig = (t: ReturnType<typeof made>, way = path) => {
  const heights = t.heights.slice();
  return { ...openCrossings(t, heights, [way], [brook], [], () => false), now: { ...t, heights } };
};

it('lets the bed go on below the deck at one height', () => {
  const t = made();
  const { crossings: [c], now } = dig(t);
  expect(c).toBeDefined();
  for (let x = 30; x <= 70; x += 1) expect(sampleTile(now, x, 50)!).toBeCloseTo(38, 1);
  for (const s of c!.sides) {
    expect(s.open[1] - s.open[0]).toBeCloseTo(2, 1);
    expect(s.from).toBeLessThan(s.open[0]);
    expect(s.to).toBeGreaterThan(s.open[1]);
    expect(Math.min(...s.top) - SLAB - s.bed).toBeGreaterThan(1);
  }
  expect(toWall(c!, 50 + c!.sides[1].o, 50) + toWall(c!, 50 - c!.sides[1].o, 50)).toBeCloseTo(0, 1);
});

it('keeps the old ground between the edges as the deck, without a gap', () => {
  const t = made();
  const { deck, crossings: [c], now } = dig(t);
  const v = deck!.vertices;
  for (let i = 0; i < v.length; i += 3) {
    const between = Math.abs(v[i]! - 50) < c!.sides[1].o + 0.01;
    if (between) expect(v[i + 1]).toBeCloseTo(sampleTile(t, v[i]!, v[i + 2]!)!, 3);
    // the filled corners behind the wing walls lie below the slab
    else expect(v[i + 1]).toBeLessThan(40);
  }
  const covered = (x: number, z: number): boolean => Array.from({ length: deck!.indices.length / 3 }, (_, k) => [0, 1, 2].map((e) => deck!.indices[k * 3 + e]! * 3)).some((p) => {
    const side = p.map((a, e) => { const b = p[(e + 1) % 3]!; return (v[b]! - v[a]!) * (z - v[a + 2]!) - (v[b + 2]! - v[a + 2]!) * (x - v[a]!); });
    return side.every((s) => s >= -1e-4) || side.every((s) => s <= 1e-4);
  });
  for (let z = 40.3; z < 60; z += 0.7) if (sampleTile(t, 50.3, z)! - sampleTile(now, 50.3, z)! > 0.05) expect(covered(50.3, z)).toBe(true);
});

it('leaves bridges alone that have no dam, are too low or too near to the border', () => {
  expect(dig(made(false)).crossings).toEqual([]);
  const low = made();
  low.heights.forEach((h, k) => (low.heights[k] = 38 + (h - 38) * 0.3));
  expect(dig(low).crossings).toEqual([]);
  const t = { ...made(), x0: 47, z0: 0 }; // the way lies 3 m from the border
  expect(dig(t).crossings).toEqual([]);
});

it('leaves a bridge alone that already stands clear of the ground', () => {
  const t = made();
  const at = (y: number) => openCrossings(t, t.heights.slice(), [path], [brook], [], () => false, () => y).crossings.length;
  expect([at(40.1), at(41.4)]).toEqual([1, 0]);
});

it('lays the coping dead level over a dam that sags, and pulls the deck straight along its edge', () => {
  const t = made();
  t.heights.forEach((h, k) => { if (Math.floor(k / n) * 2 > 44 && Math.floor(k / n) * 2 < 56 && h === 40) t.heights[k] = 39.7; });
  const { crossings: [c] } = dig(t);
  for (const w of c!.sides) {
    expect(w.line[0]).toBe(w.line[1]);
    for (let s = w.from; s <= w.to; s += 0.5) expect(lineAt(w, s)).toBeGreaterThanOrEqual(topAt(w, s) - 1e-6);
    expect(Math.min(...w.top)).toBeGreaterThan(39.8);
    const p = postsOf(w);
    const steps = p.slice(1).map((s, i) => s - p[i]!);
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-6);
    for (const v of w.wings) expect(v.y).toBeLessThan(w.line[0]);
  }
  expect(boxesOf(c!).length).toBe(14);
  expect(taut([0, -1, 0, 2, 1])).toEqual([0, expect.closeTo(2 / 3), expect.closeTo(4 / 3), 2, 1]);
});

it('takes mapped railings away along the walls only, and plants from below the deck', () => {
  const { crossings: [c] } = dig(made());
  const w = c!.sides[1];
  const [a, b] = [placeOf(c!, w.from - 12, w.o), placeOf(c!, w.to + 12, w.o)];
  const left = clearOf([{ line: [...a, ...b], whole: [1, 1] }, { line: [0, 0, 9, 0] }], [c!]);
  expect(left.map((r) => r.whole)).toEqual([[1, 0], [0, 1], undefined]);
  expect(left[0]!.line.length).toBe(4);
  expect(covered(c!, 50, 50)).toBe(true);
  expect(covered(c!, 60, 50)).toBe(false);
});

it('fills the corners behind the wing walls with ground that faces up', () => {
  const { vertices: v, indices: t } = dig(made()).deck!;
  for (let k = 0; k < t.length; k += 3) {
    const [a, b, c] = [t[k]! * 3, t[k + 1]! * 3, t[k + 2]! * 3];
    expect((v[b + 2]! - v[a + 2]!) * (v[c]! - v[a]!) - (v[b]! - v[a]!) * (v[c + 2]! - v[a + 2]!)).toBeGreaterThan(-0.01);
  }
});

it('leaves the ground below a raised pavement beside the bridge', () => {
  const t = made();
  const heights = t.heights.slice();
  openCrossings(t, heights, [path], [brook], [], () => false, () => null, (x, z) => x > 53 && z > 53);
  const now = { ...t, heights };
  expect(sampleTile(now, 54, 54)).toBe(sampleTile(t, 54, 54));
  expect(sampleTile(now, 54, 50)!).toBeCloseTo(38, 1);
});

it('takes surveyed headwalls across the brook away, and only those', () => {
  const { crossings } = dig(made());
  const block = (x: number, z: number, h = 1.2, fn = '51009_1700') => ({ fn, h, ring: [x, z, x + 1, z, x + 1, z + 6, x, z + 6] });
  const gone = wallsAcross([block(57, 47), block(57, 47, 9), block(57, 47, 1.2, '31001_2000'), block(57, 55), block(90, 47)], crossings, [brook]);
  expect(gone).toEqual([block(57, 47).ring]);
});

it('ends drooping pavements of a wider street square before the bridge, and leaves level ones and the street of the bridge', () => {
  const t = made();
  const { crossings } = dig(t);
  const [c] = crossings;
  const end = placeOf(c!, c!.long, 0)[1];
  const far = end > 50 ? end + 20 : end - 20;
  const street = { id: 's', line: [50, end, 50, far], width: 7, bridge: false };
  // a pavement 2 m wide on either side, from the bridge on
  const paving = (low: number) => {
    const d = Math.sign(far - end);
    const strip = (x: number) => [[x, 0, low], [x + 2, 0, low], [x, 1.5, 40.1], [x + 2, 1.5, 40.1], [x, 20, 40.1], [x + 2, 20, 40.1]].flatMap(([a, b, y]) => [a!, y!, end + d * b!]);
    const two = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4];
    return { vertices: Float32Array.from([...strip(44), ...strip(54)]), indices: Uint32Array.from([...two, ...two.map((i) => i + 6)]) };
  };
  const [e, ...more] = pavementEnds(crossings, [street], paving(39.2));
  expect(more).toHaveLength(0);
  expect(e!.edges).toHaveLength(2);
  for (const p of e!.edges.flat()) {
    expect(Math.abs(p[2] - end)).toBeCloseTo(1.8, 3);
    expect(p[1]).toBeCloseTo(40.1, 2);
  }
  expect(pavementEnds(crossings, [street], paving(40.1))).toHaveLength(0);
  expect(pavementEnds(crossings, [{ ...street, width: 2 }], paving(39.2))).toHaveLength(0);
  // lawn goes down from the new edge, and the map's paving there is lawn
  const a = apron(e!, () => 39.8);
  for (let k = 0; k < a.indices.length; k += 3) {
    const [p, q, r] = [0, 1, 2].map((n) => Array.from(a.vertices.slice(a.indices[k + n]! * 3, a.indices[k + n]! * 3 + 3))) as [number[], number[], number[]];
    expect((q[2]! - p[2]!) * (r[0]! - p[0]!) - (q[0]! - p[0]!) * (r[2]! - p[2]!)).toBeGreaterThan(0);
    for (const v of [p, q, r]) expect(v[1]).toBeGreaterThan(39.7);
  }
  const map = new Uint8Array(200 * 200).fill(1);
  grassEnds([map], [e!], crossings, t);
  const kind = (x: number, z: number) => map[Math.floor(z * 2) * 200 + Math.floor(x * 2)];
  const d = Math.sign(far - end);
  expect(kind(45, end + d)).toBe(4);
  expect(kind(53, end - d)).toBe(4);
  expect(kind(50, end - d)).toBe(1); // the way over the bridge
  expect(kind(50, end + d * 2)).toBe(1); // the street
  expect(kind(46.6, end + d)).toBe(4); // behind its kerb, which lies further in than the map says
  expect(kind(45, end + d * 5)).toBe(1);
  const hide = shownAgain(new Uint8Array(625).fill(255), [e!.ring], t);
  const marked = (x: number, z: number) => (hide[((Math.floor(z / 2) * 50 + Math.floor(x / 2)) * 2) >> 3]! >> ((Math.floor(z / 2) * 50 + Math.floor(x / 2)) * 2 & 7)) & 1;
  expect(marked(45, end)).toBe(0);
  expect(marked(45, far)).toBe(1);
  expect(marked(20, end)).toBe(1);
});

it('places the same bridge anywhere, from a span or from two bank lines', () => {
  const groundAt = (x: number, z: number): number => 7 + Math.max(0, Math.min(2, Math.abs(x - 20) - 1)) * 1 + z * 0;
  const spec = { at: [20, 30], along: [2, 0], width: 4, water: 7.25, top: 9, groundAt } as const;
  const b = smallBridge({ ...spec, span: 2 });
  for (const w of b.crossing.sides) {
    expect(w.open[1] - w.open[0]).toBeCloseTo(2, 5);
    expect(w.line).toEqual([9, 9]);
    expect(w.bed).toBeCloseTo(7, 5);
  }
  expect(toWall(b.crossing, 20, 32)).toBeCloseTo(0, 5);
  expect(b.walls.triangles).toBeGreaterThan(1000);
  expect(b.boxes.length).toBe(14);
  // the way and the filled corners look up
  const { vertices: v, indices: t } = b.ground;
  for (let k = 0; k < t.length; k += 3) {
    const [p, q, r] = [0, 1, 2].map((e) => [v[t[k + e]! * 3]!, v[t[k + e]! * 3 + 2]!]) as [number[], number[], number[]];
    expect((q[1]! - p[1]!) * (r[0]! - p[0]!) - (q[0]! - p[0]!) * (r[1]! - p[1]!)).toBeGreaterThan(-0.01); // but for slivers
  }
  for (let k = 0; k < t.length; k++) expect(v[t[k]! * 3 + 1]).toBeLessThanOrEqual(9.001);
  // a brook at a slant: each side has its own opening
  const slant = smallBridge({ ...spec, banks: [[[18, 20], [20, 40]], [[20, 20], [22, 40]]] });
  const mid = (i: 0 | 1) => slant.crossing.a[0] + (slant.crossing.sides[i].open[0] + slant.crossing.sides[i].open[1]) / 2;
  expect(mid(0)).toBeCloseTo(19.8, 5);
  expect(mid(1)).toBeCloseTo(20.2, 5);
  expect(() => smallBridge({ ...spec, span: 9 })).toThrow('not for this part');
  expect(() => smallBridge({ ...spec, span: 2, top: 7.5 })).toThrow('over the bed');
});

it('keeps ferns out of headwalls and wing walls, and lets them grow a step away', () => {
  const { crossings: [c] } = dig(made());
  const w = c!.sides[1];
  const [v] = w.wings;
  const at = (s: number, o: number): number => toConcrete(c!, ...placeOf(c!, s, o));
  expect(at((v.s + v.end[0]) / 2, (w.o + v.end[1]) / 2)).toBeCloseTo(0, 5);
  expect(at(...v.end)).toBeCloseTo(0, 5);
  expect(at((w.from + w.to) / 2, w.o + 4)).toBeGreaterThan(1);
});

it('takes the whole headwall with its cap', () => {
  const box = boxRound([0, 0, 8, 1, 8, 1.4, 0, 0.4], 0.5);
  const [X, Z] = [box.filter((_, i) => i % 2 === 0), box.filter((_, i) => i % 2)];
  expect(Math.min(...X)).toBeLessThan(-0.4);
  expect(Math.max(...X)).toBeGreaterThan(8.4);
  expect(Math.max(...Z) - Math.min(...Z)).toBeGreaterThan(2.3);
});
