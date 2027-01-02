import { describe, expect, it } from 'vitest';
import { WATER, wetUnder } from '../../src/world/water-under-bridges';

const N = 100;
/** 50 m of ground, half a metre a pixel: land to x = 10 and from x = 40, water between; a strip of paving 5 m wide across at z = 25. */
const ground = (strip = 2): { classes: Uint8Array; drawn: Uint8Array } => {
  const classes = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) classes[j * N + i] = i < 20 || i >= 80 ? 4 : Math.abs(j - 50) < 5 ? strip : WATER;
  return { classes, drawn: classes.slice() };
};
const flat = (h = (_x: number, _z: number): number => 28.8): { at: Float32Array; samples: number } => ({ at: Float32Array.from({ length: 26 * 26 }, (_, k) => h((k % 26) * 2, Math.floor(k / 26) * 2)), samples: 26 });
const bridge = { line: [0, 25, 50, 25], width: 3, bridge: true };
const at = (g: { classes: Uint8Array }, x: number, z: number): number => g.classes[Math.floor(z * 2) * N + Math.floor(x * 2)]!;

describe('water under bridges', () => {
  it('goes on under the deck, to the banks and no further', () => {
    const g = ground();
    expect(wetUnder(g, [bridge], flat(), 0, 0, 0.5)).toBeGreaterThan(450);
    for (const x of [11, 25, 39]) expect(at(g, x, 25)).toBe(WATER);
    expect([at(g, 5, 25), at(g, 45, 25)]).toEqual([4, 4]);
    expect(g.drawn).toEqual(g.classes);
  });

  it('also takes a thin strip beside the middle line, and a small low island, but none that stands out of the water', () => {
    const open = (): { classes: Uint8Array } => {
      const g = ground();
      for (let k = 0; k < N * N; k++) if (k % N >= 20 && k % N < 80) g.classes[k] = WATER;
      return g;
    };
    const thin = open();
    for (let i = 20; i < 80; i++) thin.classes[54 * N + i] = 2;
    wetUnder(thin, [bridge], flat(), 0, 0, 0.5);
    for (let x = 11; x < 39; x++) expect(at(thin, x, 27)).toBe(WATER);
    const bush = (): { classes: Uint8Array } => {
      const g = open();
      for (let j = 60; j < 74; j++) for (let i = 40; i < 50; i++) g.classes[j * N + i] = 4;
      return g;
    };
    const [low, high] = [bush(), bush()];
    wetUnder(low, [bridge], flat(), 0, 0, 0.5);
    wetUnder(high, [bridge], flat((x, z) => (z > 29 && z < 38 && x > 19 && x < 26 ? 30 : 28.8)), 0, 0, 0.5);
    expect([at(low, 22, 32), at(high, 22, 32)]).toEqual([WATER, 4]);
  });

  it('needs a bridge: a pier or a dam stays what it is', () => {
    expect(wetUnder(ground(), [{ ...bridge, bridge: undefined }], flat(), 0, 0, 0.5)).toBe(0);
    expect(wetUnder(ground(4), [bridge], flat(), 0, 0, 0.5)).toBe(0);
    const dam = ground();
    wetUnder(dam, [bridge], flat((_, z) => (Math.abs(z - 25) < 2.4 ? 31 : 28.8)), 0, 0, 0.5);
    for (const x of [11, 25, 39]) expect(at(dam, x, 25)).toBe(2);
  });
});
