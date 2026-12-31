// The pieces that close a bridge between two bakes: whole, right way up, and in the real world a floor without a hole.
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import { closeDecks, deckMeshes, PIECES, sheetsOf } from '../../src/world/deck-gaps';
import { parseBuildingCollision } from '../../src/world/heightgrid';
import { RaisedGround } from '../../src/world/raised';
import type { Triangles } from '../../src/world/tiles/solids';
import { worldDir } from './helpers';

afterEach(() => setSwitch('deckGaps', false));

describe.each(PIECES.map((p) => [p.at, p] as const))('%s', (_, p) => {
  it('has rows of equal length', () => {
    expect(new Set(p.rows.map((r) => r.length)).size).toBe(1);
  });
  it('shows its surface upwards and its underside downwards', () => {
    const up = (s: Triangles): number[] => {
      const at = (i: number): number[] => Array.from(s.vertices.slice(i * 3, i * 3 + 3));
      return Array.from({ length: s.indices.length / 3 }, (_v, k) => {
        const [a, b, c] = [0, 1, 2].map((q) => at(s.indices[k * 3 + q]!)) as [number[], number[], number[]];
        return (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!);
      });
    };
    const s = sheetsOf(p);
    expect(Math.min(...up(s.get(p.top)!))).toBeGreaterThan(0);
    expect(Math.max(...up(s.get('soffit')!))).toBeLessThan(0);
  });
  it('is no steeper than a street', () => {
    for (let r = 0; r + 1 < p.rows.length; r++) p.rows[r]!.forEach((a, c) => {
      const b = p.rows[r + 1]![c]!;
      expect(Math.abs(b[1] - a[1]) / Math.hypot(b[0] - a[0], b[2] - a[2])).toBeLessThan(0.06);
    });
  });
});

it('changes nothing while the switch is off, nor in another tile', () => {
  const f = { walls: null };
  closeDecks(PIECES[0]!.tile, f);
  expect(f.walls).toBeNull();
  expect(deckMeshes(PIECES[0]!.tile)).toEqual([]);
  setSwitch('deckGaps', true);
  closeDecks('999_999', f);
  expect(f.walls).toBeNull();
});

const W = [`${worldDir()}/../world-full`, worldDir()].find((w) => existsSync(`${w}/tiles/5_4/buildings_col.bin`));
describe.skipIf(!W)(`Dresdener Straße in the real files${W ? '' : ' (needs a world with tile 5_4)'}`, () => {
  /** Lowest floor and greatest step from half a metre to the next, along the carriageway or the footpath beside it. */
  const ride = (from: [number, number], to: [number, number]): { low: number; step: number } => {
    const ground = new RaisedGround();
    for (const t of ['5_4', '6_4']) {
      const f: { walls: Triangles | null } = { walls: parseBuildingCollision(new Uint8Array(readFileSync(`${W}/tiles/${t}/buildings_col.bin`)).buffer) };
      closeDecks(t, f);
      ground.add(f.walls!, t);
    }
    const n = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.5);
    const y = Array.from({ length: n + 1 }, (_, i) => ground.topAt(from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n, 44.8) ?? 0);
    return { low: Math.min(...y), step: Math.max(...y.slice(1).map((v, i) => Math.abs(v - y[i]!))) };
  };
  const ways: [string, [number, number], [number, number]][] = [
    ['middle of the road', [2994.8, 2315.4], [3000.6, 2327.1]],
    ['right lane', [2992.5, 2316.6], [2998.3, 2328.2]],
    ['left lane', [2997.0, 2314.3], [3002.8, 2325.9]],
    ['footpath', [2995.9, 2307.3], [3003.5, 2322.5]],
  ];
  it.each(ways)('%s: open without the piece, whole with it', (_, from, to) => {
    expect(ride(from, to).low).toBeLessThan(43);
    setSwitch('deckGaps', true);
    const r = ride(from, to);
    expect(r.low).toBeGreaterThan(44);
    expect(r.step).toBeLessThan(0.1);
  });
});
