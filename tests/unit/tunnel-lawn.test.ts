import { describe, expect, it } from 'vitest';
import data from '../../regions/de-0211-duesseldorf/content/ground/laid.json';
import { layPatches, patchesIn, PATCHES } from '../../src/world/laid-patches';
import { lawnOverTunnels } from '../../src/world/tunnel-lawn';

const N = 100;
/** 50 m of ground, half a metre a pixel: lawn, across it at z = 25 a band of asphalt 16 m wide. */
const ground = (beside = 4): { classes: Uint8Array; drawn: Uint8Array } => {
  const classes = Uint8Array.from({ length: N * N }, (_, k) => (Math.abs(Math.floor(k / N) - 50) < 16 ? 1 : beside));
  return { classes, drawn: classes.slice() };
};
const at = (g: { classes: Uint8Array }, x: number, z: number): number => g.classes[Math.floor(z * 2) * N + Math.floor(x * 2)]!;
const tunnel = { line: [0, 25, 50, 25], width: 8, class: 'primary', name: data.lawnOver[0]!, tunnel: true };

describe('grass over a road tunnel', () => {
  it('goes on over it, from edge to edge', () => {
    const g = ground();
    expect(lawnOverTunnels(g, [tunnel], [], 0, 0, 0.5)).toBe(31 * N);
    expect(new Set(g.classes)).toEqual(new Set([4]));
    expect(g.drawn).toEqual(g.classes);
  });

  it('leaves an open road, a way through a house, a square and a street between paving alone', () => {
    const g = ground();
    lawnOverTunnels(g, [tunnel, { line: [20, 0, 20, 50], width: 6, class: 'residential' }], [], 0, 0, 0.5);
    expect([at(g, 20, 25), at(g, 24.5, 25), at(g, 27, 25)]).toEqual([1, 1, 4]);
    for (const way of [{ ...tunnel, tunnel: undefined }, { ...tunnel, passage: true }, { ...tunnel, class: 'footway' }, { ...tunnel, name: 'Another' }]) expect(lawnOverTunnels(ground(), [way], [], 0, 0, 0.5)).toBe(0);
    expect(lawnOverTunnels(ground(2), [tunnel], [], 0, 0, 0.5)).toBe(0);
    // a footpath across stays, a thin line of tracks is no paving
    const path = ground();
    lawnOverTunnels(path, [tunnel, { line: [20, 0, 20, 50], width: 2, class: 'footway' }], [], 0, 0, 0.5);
    expect([at(path, 20, 25), at(path, 23, 25)]).toEqual([1, 4]);
    const square = ground();
    lawnOverTunnels(square, [tunnel], [{ kind: 'square', rings: [[10, 10, 30, 10, 30, 40, 10, 40]] }], 0, 0, 0.5);
    expect([at(square, 20, 25), at(square, 45, 25)]).toEqual([1, 4]);
  });
});

describe('paving drawn by hand', () => {
  it('turns grown ground into paving within its outline, and nothing else', () => {
    const g = ground();
    const n = layPatches(g, [{ name: 'a', ring: [10, 5, 30, 5, 30, 25, 10, 25] }], 0, 0, 0.5);
    expect([at(g, 20, 10), at(g, 20, 20), at(g, 35, 10), at(g, 5, 10)]).toEqual([2, 1, 4, 4]);
    expect(n).toBeGreaterThan(900);
  });

  it('asks only the tiles its outlines reach into', () => {
    expect(patchesIn(-7500, -7500, 500).length).toBeGreaterThan(3);
    expect(patchesIn(0, 0, 500)).toEqual([]);
    for (const p of PATCHES) expect(p.ring.length % 2).toBe(0);
  });
});
