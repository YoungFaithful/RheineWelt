import { describe, expect, it } from 'vitest';
import list from '../../regions/de-0211-duesseldorf/content/bridges.json';
import { archOf, buildBridge, Frame, KIT, LOW, pavedDeck, type BridgeData } from '../../src/world/bridge-kit/shape';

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
      const p = parts.by.get('old_stone')!;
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
});
