// Cycle paths beside pavements: the rules of a stretch, and the cut into the paving under it.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { clearCyclePaths, lanes, layCyclePaths, placeIn, stretches } from '../../src/world/cycle-paths/lay';
import { BORDER, cellsOf, greyPieces, laidIn, lengthOf, strokesOf, treeAt, type Stretch } from '../../src/world/cycle-paths/plan';

const stretch = (more: Partial<Stretch> = {}): Stretch => ({ way: 'w1', surface: 'paving', width: 1.6, alone: false, age: 0.6, line: [0, 0, 40, 0, 80, 6], trees: [], ...more });
const area = (g: THREE.BufferGeometry): number => {
  const [P, I] = [g.getAttribute('position'), g.index!];
  let sum = 0;
  for (let k = 0; k < I.count; k += 3) {
    const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
    sum += Math.abs((P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getZ(b) - P.getZ(a)) * (P.getX(c) - P.getX(a))) / 2;
  }
  return sum;
};

describe('a stretch', () => {
  it('is made of what the map says, and stones run through without a break', () => {
    expect(laidIn(stretch({ age: 0.2 }))).toBe('cycle_paving');
    expect(laidIn(stretch({ age: 0.9, surface: 'asphalt' }))).toBe('cycle_asphalt');
    for (const s of stretches.filter((q) => q.surface === 'paving')) expect(new Set(cellsOf(s).map((c) => c.kind))).toEqual(new Set(['cycle_paving']));
  });
  it('is covered by cells without gap or overlap', () => {
    const s = stretch();
    const cells = cellsOf(s);
    cells.slice(1).forEach((c, i) => {
      expect(c.from).toBeCloseTo(cells[i]!.to, 6);
      expect(c.outline[0]).toEqual(cells[i]!.outline[3]);
      expect(c.outline[1]).toEqual(cells[i]!.outline[2]);
    });
    expect(cells[cells.length - 1]!.to - cells[0]!.from).toBeCloseTo(lengthOf(s.line), 6);
  });
  it('has the walkers to the right of its line', () => {
    const c = cellsOf(stretch({ surface: 'asphalt', age: 0, line: [0, 0, 20, 0] }))[2]!;
    const [x] = c.outline[0];
    expect(placeIn(c, x + 0.1, c.outline[1][1])[0]).toBeCloseTo(-BORDER, 5); // south of a line to the east
    expect(c.outline[1][1]).toBeGreaterThan(0);
    expect(placeIn(c, x + 0.1, c.outline[0][1])[0]).toBeCloseTo(1.6, 5);
  });
  it('is the same at every load, and never mostly grey', () => {
    for (const s of stretches) {
      const long = lengthOf(s.line);
      const grey = greyPieces(s, long);
      expect(greyPieces(s, long)).toEqual(grey);
      expect(grey.reduce((sum, [a, b]) => sum + b - a, 0)).toBeLessThan(long * 0.65);
      for (const [a, b] of grey) expect(a >= 0 && b <= long + 1e-9 && b > a).toBe(true);
    }
  });
  it('feels a tree only near by', () => {
    expect(treeAt([[0, 0, 20]], 0.5, 0)).toBeGreaterThan(0.5);
    expect(treeAt([[0, 0, 20]], 9, 0)).toBe(0);
  });
});

describe('the mapped stretches', () => {
  it('have a width one can ride on, and lanes keep off the middle', () => {
    expect(stretches.length).toBeGreaterThan(20);
    for (const s of stretches) {
      expect(s.width).toBeGreaterThanOrEqual(1);
      expect(s.width).toBeLessThanOrEqual(2);
    }
    for (const l of lanes) expect(lengthOf(l.line)).toBeGreaterThan(4);
  });
});

describe('a lane on the carriageway', () => {
  it('goes on as one line where two ways of a street meet', () => {
    const ends = lanes.flatMap((l) => [[l, l.line.slice(0, 2)], [l, l.line.slice(-2)]] as const);
    for (const [a, [ax, az]] of ends) for (const [b, [bx, bz]] of ends) if (a !== b && a.broken === b.broken) expect(Math.hypot(ax! - bx!, az! - bz!), `${a.way} and ${b.way} at ${ax} ${az}`).toBeGreaterThan(3);
  });
  it('has a broad line, or strokes and gaps where cars may cross it', () => {
    const line = [0, 0, 20, 0];
    const sum = (broken: boolean): number => strokesOf({ way: 'w', broken, line }).reduce((s, c) => s + (c.to - c.from) * c.width, 0);
    expect(sum(false)).toBeCloseTo(5);
    expect(sum(true)).toBeCloseTo(1.2);
  });
});

describe('laid into the paving', () => {
  it('takes exactly its own ground, keeps its height and leaves the kerb alone', () => {
    // a sloping plate around a real stretch
    const s = stretches.find((q) => lengthOf(q.line) > 40 && q.line[0]! > 300 && q.line[1]! > -1000)!;
    const [x, z] = [s.line[0]!, s.line[1]!];
    const plate = (): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(30, 30, 7, 7).rotateX(-Math.PI / 2).translate(x, 0, z);
      const P = g.getAttribute('position');
      for (let k = 0; k < P.count; k++) P.setY(k, 40 + 0.02 * (P.getX(k) - x));
      g.setAttribute('uv1', new THREE.Float32BufferAttribute(new Float32Array(P.count * 2), 2));
      return g;
    };
    const [paving, kerb] = [plate(), plate()];
    const made = layCyclePaths([{ geometry: paving, kind: 'pave_slabs' }, { geometry: kerb, kind: 'kerb' }], { x0: x - 20, z0: z - 20, size: 40 });
    expect(area(kerb)).toBeCloseTo(900, 6);
    const laid = made.reduce((sum, m) => sum + area(m.geometry), 0);
    expect(laid).toBeGreaterThan(10);
    expect(laid + area(paving)).toBeCloseTo(900, 0);
    for (const { geometry, kind } of made) {
      expect(kind).toMatch(/^cycle_/);
      const P = geometry.getAttribute('position');
      for (let k = 0; k < P.count; k++) expect(P.getY(k)).toBeCloseTo(40 + 0.02 * (P.getX(k) - x), 3);
      expect(geometry.userData.tree).toHaveLength(P.count);
    }
  });
});

describe('the edging of the paving', () => {
  it('is cut away where a path runs, and stays beside it', () => {
    const s = stretches.find((q) => q.surface === 'asphalt' && lengthOf(q.line) > 30)!;
    const cell = cellsOf(s)[4]!;
    const [x, z] = [0, 1].map((q) => cell.outline.reduce((sum, p) => sum + p[q]!, 0) / 4) as [number, number];
    const strip = (at: number): { geometry: THREE.BufferGeometry; kind: string } => ({ geometry: new THREE.PlaneGeometry(0.1, 0.1).rotateX(-Math.PI / 2).translate(x + at, 40, z), kind: 'kerb' });
    const [on, off] = [strip(0), strip(400)];
    const tile = { x0: Math.floor(x / 500) * 500, z0: Math.floor(z / 500) * 500, size: 500 };
    clearCyclePaths([on, off], tile);
    expect(area(on.geometry)).toBeCloseTo(0, 6);
    expect(area(off.geometry)).toBeCloseTo(0.01, 4);
  });
});
