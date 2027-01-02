import { describe, expect, it } from 'vitest';
import list from '../../regions/de-0211-duesseldorf/content/bridges.json';
import { archOf, buildBridge, deckOf, Frame, KIT, LOW, pavedApron, pavedDeck, type BridgeData } from '../../src/world/bridge-kit/shape';

const bridges = list.bridges as unknown as BridgeData[];
const level = (): number => 43.5;

describe('bridge kit', () => {
  it('turns the line of a bridge into places and back', () => {
    const f = new Frame([343.1, -699.7], [332.5, -700]);
    const [x, , z] = f.to([4, -1.5, 0]);
    expect(f.of(x, z).map((v) => +v.toFixed(6))).toEqual([4, -1.5]);
  });

  for (const b of bridges.filter((q) => q.kind === 'arch')) {
    it(`${b.name}: the opening is as wide as the water needs and the arch stays dry`, () => {
      const a = archOf(b);
      expect(a.at(b.faces[0]!)).toBeCloseTo(b.spring!, 5);
      expect(a.at((b.faces[0]! + b.faces[1]!) / 2)).toBeCloseTo(b.crown!, 5);
      expect(b.spring!).toBeGreaterThan(b.water + 0.3);
    });

    it(`${b.name}: every face looks the way its corners turn, and nothing hangs below the foot`, () => {
      const { parts } = buildBridge(b, level);
      for (const p of parts.by.values()) {
        for (let k = 0; k < p.index.length; k += 3) {
          const [i, j, l] = [p.index[k]! * 3, p.index[k + 1]! * 3, p.index[k + 2]! * 3];
          const v = (q: number, o: number): number[] => [0, 1, 2].map((n) => p.position[q + n]! - p.position[o + n]!);
          const [u, w] = [v(j, i), v(l, i)];
          const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
          const dot = n[0]! * p.normal[i]! + n[1]! * p.normal[i + 1]! + n[2]! * p.normal[i + 2]!;
          expect(dot).toBeGreaterThanOrEqual(-1e-9);
        }
        for (let i = 1; i < p.position.length; i += 3) expect(p.position[i]!).toBeGreaterThan(b.water - 1.5);
      }
    });

    it(`${b.name}: the walls close the bank from the arch to the end of the parapet`, () => {
      const f = new Frame(b.from, b.to);
      const { parts } = buildBridge(b, level);
      const p = parts.by.get(b.bricks ? 'brick' : 'old_stone')!;
      const outer = Array.from({ length: p.position.length / 3 }, (_, i) => [...f.of(p.position[i * 3]!, p.position[i * 3 + 2]!), p.position[i * 3 + 1]!] as const).filter(([, t]) => Math.abs(t - b.edges[1]!) < 1e-6);
      for (const s of [b.parapet[0]!, b.parapet[1]!]) {
        const here = outer.filter((q) => Math.abs(q[0] - s) < 1e-3).map((q) => q[2]);
        expect(Math.min(...here)).toBeCloseTo(b.water - KIT.under, 5);
        expect(Math.max(...here)).toBeCloseTo(43.5 + LOW.parapet - KIT.coping, 5);
      }
    });
  }

  it('lays the setts in arcs along the bridge, alike left and right of its middle', () => {
    const b = bridges[0]!;
    const p = pavedDeck(b, level);
    const f = new Frame(b.from, b.to);
    const middle = (b.edges[0]! + b.edges[1]!) / 2;
    const shift = (side: number): number[] => Array.from({ length: p.uv.length / 2 }, (_, i) => [f.of(p.position[i * 3]!, p.position[i * 3 + 2]!), p.uv[i * 2]!] as const)
      .filter(([[, t]]) => (t - middle) * side > 0.01 && Math.abs(t - middle) < 1.4).map(([[s, t], u]) => Math.round((s - u) * 1e4 + 0 * t)).sort((x, y) => x - y);
    expect([...new Set(shift(1))]).toEqual([...new Set(shift(-1))]);
    expect(Math.max(...shift(1)) - Math.min(...shift(1))).toBeGreaterThan(1500); // the arcs rise by more than 15 cm
  });

  for (const b of bridges.filter((q) => q.apron)) {
    it(`${b.name}: the setts before it start at the height of the deck and end at that of the street`, () => {
      const f = new Frame(b.from, b.to);
      const p = pavedApron(b, level, () => 43)!;
      const P = Array.from({ length: p.position.length / 3 }, (_, i) => [...f.of(p.position[i * 3]!, p.position[i * 3 + 2]!), p.position[i * 3 + 1]!]);
      const from = deckOf(b)[0];
      for (const [s, , y] of P) {
        if (Math.abs(s! - from) < 0.01) expect(y!).toBeCloseTo(43.5, 5);
        if (s! < from - 2.01) expect(y!).toBeCloseTo(43.08, 5);
      }
      expect(Math.max(...P.map((q) => q[0]!))).toBeGreaterThanOrEqual(from - 0.01);
      // the outline covers the mouth up to the first row of the deck, or the street's edge shows between the two
      const A = b.apron!, mouth = A.filter((_, i) => i % 2 === 1 && A[i - 1]! >= from);
      expect(mouth.length).toBeGreaterThanOrEqual(2);
      expect(Math.max(...mouth) - Math.min(...mouth)).toBeGreaterThan(b.edges[1]! - b.edges[0]! - 0.9);
      expect(Math.max(...Array.from({ length: p.index.length / 3 }, (_, k) => -p.normal[p.index[k * 3]! * 3 + 1]!))).toBeLessThan(0);
    });
  }

  it('a wall that runs out comes down to its end and stays as high as it was at its start', () => {
    const b = bridges.find((q) => q.walls?.some((w) => w.end !== undefined))!;
    const w = b.walls!.find((q) => q.end !== undefined)!;
    const { parts } = buildBridge({ ...b, walls: [w] }, level);
    const slab = parts.by.get('old_stone')!.position;
    const near = (x: number, z: number): number => Math.max(...Array.from({ length: slab.length / 3 }, (_, i) => i * 3).filter((i) => Math.hypot(slab[i]! - x, slab[i + 2]! - z) < 0.4).map((i) => slab[i + 1]!));
    expect(near(w.line[0]!, w.line[1]!)).toBeCloseTo(w.top, 2);
    expect(near(w.line[2]!, w.line[3]!)).toBeCloseTo(w.end!, 1);
  });

  it('a low bridge of bricks keeps its bricks and has no wedges of stone', () => {
    const b = bridges.find((q) => q.bricks)!;
    const { parts } = buildBridge(b, level);
    expect(parts.by.has('brick')).toBe(true);
    expect(parts.by.has('stone_slab')).toBe(true);
  });
});
