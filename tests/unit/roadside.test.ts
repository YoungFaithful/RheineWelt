import { describe, expect, it } from 'vitest';
import { lightThings, type RoadsideTile } from '../../src/world/motorway/roadside';

const tile: RoadsideTile = {
  v: 1,
  faces: ['a.webp'],
  rail: [],
  delin: [10, 40, 20, 0.5, 1, 1, 10, 40, 30, 0.5, 0, 0],
  signs: [
    { x: 1, y: 40, z: 2, r: 0, light: 1, posts: [[0, 1.6, 0.035]], face: [0, 1.3, 0.95, 0.72, 0, 0, 1, 1] },
    { x: 5, y: 40, z: 2, r: 0, posts: [[-1, 4, 0.07], [1, 4, 0.07]], face: [0, 3, 4, 3, 0, 0, 1, 1] },
  ],
};

describe('roadside of the motorways', () => {
  it('lets fall only what a car can reach and may push over', () => {
    const things = lightThings('0_0', tile);
    expect(things.map((t) => t.id)).toEqual(['mw 0_0 d0', 'mw 0_0 s0']);
    for (const t of things) expect([t.light, t.knock, t.mass < 15]).toEqual([true, 'loose', true]);
  });

  it('gives a board a body from its foot to its upper edge', () => {
    const board = lightThings('0_0', tile)[1]!;
    if (board.shape.kind !== 'box') throw new Error('no box');
    expect(board.shape.centre[1] - board.shape.half[1]).toBeCloseTo(0);
    expect(board.shape.centre[1] + board.shape.half[1]).toBeCloseTo(1.66);
  });
});
