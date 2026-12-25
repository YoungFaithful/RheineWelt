// Rules of loading the world by distance: what comes, what goes, in which order.
import { describe, expect, it } from 'vitest';
import { SLOTS, slotOf } from '../../src/world/tiles/colours';
import { REACH, REACHES, atStart, flightOf, footing, gap, toDrop, toLoad, type Anchor, type TileSpot } from '../../src/world/tiles/rules';
import { solidPieces } from '../../src/world/tiles/solids';

const grid = (x0: number, x1: number, z0: number, z1: number): TileSpot[] => {
  const out: TileSpot[] = [];
  for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) out.push({ id: `${i}_${j}`, x0: i * 500, z0: j * 500 });
  return out;
};
const world = grid(-4, 7, -12, 5);
const at = (x: number, z: number, vx = 0, vz = 0): Anchor => ({ x, z, vx, vz });

describe('tiles by distance', () => {
  it('starts with the tile and its neighbours only', () => {
    expect(atStart(world, [at(250, -750)]).map((t) => t.id).sort()).toEqual(grid(-1, 1, -3, -1).map((t) => t.id).sort());
    expect(atStart(grid(0, 1, -2, -1), [at(250, -750)])).toHaveLength(4);
  });

  it('loads the nearest first and the way ahead before the way back', () => {
    const none = new Set<string>();
    expect(toLoad(world, [at(250, -750)], none, REACH)[0]!.id).toBe('0_-2');
    const north = toLoad(world, [at(250, -750, 0, -69)], new Set(['0_-2']), REACH).map((t) => t.id);
    expect(north.indexOf('0_-3')).toBeLessThan(north.indexOf('0_-1'));
  });

  it('has a tile on the way wanted at least 5 s before 250 km/h gets there', () => {
    const v = 250 / 3.6;
    const far = toLoad(world, [at(250, -500 + 5 * v, 0, -v)], new Set(), REACH).map((t) => t.id);
    expect(far).toContain('0_-2');
  });

  it('has the ground there in time at every picture quality', () => {
    const v = 250 / 3.6;
    for (const reach of Object.values(REACHES)) {
      expect(reach.drop).toBeGreaterThan(reach.load + 200); // no loading and dropping in turns
      expect(toLoad(world, [at(250, -500 + 5 * v, 0, -v)], new Set(), reach).map((t) => t.id)).toContain('0_-2');
    }
  });

  it('never drops what it would load again, also when walking to and fro', () => {
    for (let x = 0; x < 1000; x += 37) {
      for (const [vx, vz] of [[0, 0], [69, 0], [0, -69], [-40, 40]] as const) {
        const a = [at(x, -600, vx, vz)];
        const all = new Set(world.map((t) => t.id));
        const drop = new Set(toDrop(world, a, all, REACH).map((t) => t.id));
        for (const t of toLoad(world, a, new Set(), REACH)) expect(drop.has(t.id)).toBe(false);
        for (const id of drop) expect(gap(world.find((t) => t.id === id)!, x, -600, 500)).toBeGreaterThan(REACH.drop);
      }
    }
    expect(REACH.drop - REACH.load).toBeGreaterThan(300);
  });

  it('keeps a world of four tiles whole, wherever one stands', () => {
    const four = grid(0, 1, -2, -1);
    const all = new Set(four.map((t) => t.id));
    for (let x = 0; x <= 1000; x += 50) for (let z = -1000; z <= 0; z += 50) expect(toDrop(four, [at(x, z)], all, REACH)).toEqual([]);
  });

  it('keeps the tile of the parked car', () => {
    const all = new Set(world.map((t) => t.id));
    const drop = toDrop(world, [at(250, -5750), at(250, 250)], all, REACH).map((t) => t.id);
    expect(drop).not.toContain('0_0');
    expect(drop).toContain('0_-5');
  });

  it('in the air: high and fast nothing comes in, near the ground or sinking fast the solids do', () => {
    expect(flightOf(2, 0, 60)).toBe('ground');
    expect(flightOf(150, 0, 55)).toBe('high');
    expect(flightOf(160, 6, 55)).toBe('low'); // 88 m in 12 s: 13 s before it is lower than 80 m
    expect(flightOf(250, 25, 60)).toBe('low');
    expect(flightOf(79, 0, 60)).toBe('low');
    expect(flightOf(100, 0, 60, 'low')).toBe('low'); // no to and fro at the limit
    expect(flightOf(100, 0, 60, 'high')).toBe('high');
    expect(flightOf(120, 0, 60, 'low')).toBe('high');
    expect(flightOf(300, 0, 2)).toBe('low'); // it hovers, or somebody stands on a tower
  });

  it('in the air: the solids of every square within the next 5 s are asked for, the one below first', () => {
    for (const [vx, vz] of [[55, 0], [-40, 45], [20, -60]] as const) {
      const list = footing(world, at(250, -750, vx, vz));
      expect(list[0]!.id).toBe('0_-2');
      for (let s = 0; s <= 5; s += 0.25) {
        const [x, z] = [250 + vx * s, -750 + vz * s];
        expect(list.map((t) => t.id)).toContain(`${Math.floor(x / 500)}_${Math.floor(z / 500)}`);
      }
    }
  });

  it('gives neighbouring tiles different places in the colour picture', () => {
    for (let i = -3; i < 3; i++) for (let j = -3; j < 3; j++) {
      const near = new Set<number>();
      for (let a = 0; a < SLOTS; a++) for (let b = 0; b < SLOTS; b++) near.add(slotOf(i + a, j + b));
      expect(near.size).toBe(SLOTS * SLOTS);
    }
  });
});

describe('solids in pieces', () => {
  it('gives back every triangle once, in place', () => {
    const vertices = Float32Array.from({ length: 300 }, (_, i) => ((i * 7919) % 101) / 3);
    const indices = Uint32Array.from({ length: 180 }, (_, i) => (i * 37) % 100);
    const corners = (v: Float32Array, idx: Uint32Array): number[][] => Array.from({ length: idx.length / 3 }, (_, k) => [0, 1, 2].flatMap((c) => Array.from(v.subarray(idx[k * 3 + c]! * 3, idx[k * 3 + c]! * 3 + 3))));
    const pieces = solidPieces({ vertices, indices }, { vertices, indices }, 7).map((p) => p());
    const of = (kinds: string[]): number[][] => pieces.filter((p) => kinds.includes(p.kind)).flatMap((p) => corners(p.vertices, p.indices));
    expect(of(['building'])).toEqual(corners(vertices, indices));
    const text = (l: number[][]): string[] => l.map((t) => t.join()).sort();
    expect(text(of(['kerb', 'kerbFace']))).toEqual(text(corners(vertices, indices)));
    for (const p of pieces) expect(p.indices.length).toBeLessThanOrEqual(21);
  });
});
