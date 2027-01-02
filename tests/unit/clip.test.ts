import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Sheet, partInside } from '../../src/world/clip';
import { cutGeometry, type Outline } from '../../src/world/openings';

/** An uneven ground of `n` × `n` squares of `step` metres from (x0, z0), two triangles each. */
function ground(n: number, step: number, x0 = -30, z0 = -20): THREE.BufferGeometry {
  const [pos, uv, idx]: number[][] = [[], [], []];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      pos!.push(x0 + i * step, Math.sin(i * 1.3) + Math.cos(j), z0 + j * step);
      uv!.push(i, j);
      const k = j * (n + 1) + i;
      if (i < n && j < n) idx!.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos!, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv!, 2));
  return g.setIndex(idx!);
}
/** An oblong turned by `turn`. */
const oblong = (x: number, z: number, a: number, b: number, turn: number): Outline => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return ([[-a, -b], [a, -b], [a, b], [-a, b]] as const).map(([p, q]) => [x + p * c - q * s, z + p * s + q * c] as const);
};
const numbers = (g: THREE.BufferGeometry | null): unknown => g && { index: [...g.index!.array], ...Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, [...a.array]])) };
const many = Array.from({ length: 60 }, (_, i) => oblong(-35 + ((i * 37) % 75), -25 + ((i * 53) % 70), 1 + (i % 5), 0.4 + (i % 3), i));

describe('the triangles of a mesh by squares', () => {
  it('give the same parts as going through all of them, also at the edges and outside', () => {
    const g = ground(40, 1.5);
    // one triangle cut away before
    g.index!.setX(1, g.index!.getX(0));
    const sheet = new Sheet(g);
    let found = 0;
    for (const o of [...many, oblong(-30, -20, 9, 9, 0), oblong(500, 500, 3, 3, 0)]) {
      const part = partInside(sheet, o);
      expect(numbers(part)).toEqual(numbers(partInside(g, o)));
      if (part) found++;
    }
    expect(found).toBeGreaterThan(40);
  });

  it('hold nothing of an empty mesh', () => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3)).setIndex([]);
    expect(partInside(new Sheet(g), many[0]!)).toBeNull();
  });
});

describe('cutting a mesh', () => {
  it('with many outlines at once gives what cutting it with one after another leaves', () => {
    const area = (g: THREE.BufferGeometry): number => {
      const [P, I] = [g.getAttribute('position'), g.index!];
      let sum = 0;
      for (let k = 0; k < I.count; k += 3) {
        const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
        sum += Math.abs((P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getX(c) - P.getX(a)) * (P.getZ(b) - P.getZ(a))) / 2;
      }
      return sum;
    };
    const [once, singly] = [ground(40, 1.5), ground(40, 1.5)];
    cutGeometry(once, [...many, oblong(0, 0, 900, 0.2, 0.3)]);
    for (const o of [...many, oblong(0, 0, 900, 0.2, 0.3)]) cutGeometry(singly, [o]);
    expect(area(once)).toBeLessThan(3100);
    expect(area(once)).toBeCloseTo(area(singly), 1);
  });

  it('overlooks no opening, wherever it lies and however large the triangles are', () => {
    const area = (g: THREE.BufferGeometry): number => {
      const [P, ix] = [g.getAttribute('position'), g.index!];
      let sum = 0;
      for (let k = 0; k < ix.count; k += 3) {
        const [a, b, c] = [ix.getX(k), ix.getX(k + 1), ix.getX(k + 2)];
        sum += Math.abs((P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getZ(b) - P.getZ(a)) * (P.getX(c) - P.getX(a))) / 2;
      }
      return sum;
    };
    const square = (x: number, z: number, side: number): Outline => [[x, z], [x + side, z], [x + side, z + side], [x, z + side]];
    // at the corners and the edge of the ground, across the zero line, and edges on whole squares of the sheet
    const holes = [square(-200, -200, 1), square(199, 199, 1), square(-2, -3, 5), square(-200, 100, 4), square(40, -80, 8), square(120.3, 7.7, 0.5)];
    const taken = 1 + 1 + 25 + 16 + 64 + 0.25;
    for (const [n, step] of [[200, 2], [20, 20], [1, 400]] as const) {
      const g = ground(n, step, -200, -200);
      const before = area(g);
      cutGeometry(g, holes);
      expect(before - area(g)).toBeCloseTo(taken, 1);
    }
  });

  it('takes attributes that lie in one list as well', () => {
    const plain = ground(6, 1.5);
    const mixed = ground(6, 1.5);
    const [P, U] = [plain.getAttribute('position'), plain.getAttribute('uv')];
    const list = new THREE.InterleavedBuffer(new Float32Array(P.count * 5), 5);
    mixed.setAttribute('position', new THREE.InterleavedBufferAttribute(list, 3, 0)).setAttribute('uv', new THREE.InterleavedBufferAttribute(list, 2, 3));
    for (let k = 0; k < P.count; k++) list.array.set([P.getX(k), P.getY(k), P.getZ(k), U.getX(k), U.getY(k)], k * 5);
    const holes = [oblong(-25, -15, 1, 1, 0.4)];
    cutGeometry(plain, holes);
    cutGeometry(mixed, holes);
    expect(numbers(mixed)).toEqual(numbers(plain));
    expect(plain.getAttribute('position').count).toBeGreaterThan(P.count);
  });
});
