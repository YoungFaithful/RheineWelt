import { describe, expect, it } from 'vitest';
import { sculpt, type Sculpture } from '../../../src/game/events/shared/sculpt';

const ball: Sculpture = { palette: { red: '#ff0000', white: '#ffffff' }, lumps: [{ as: 'ball', at: [0, 1, 0], r: [0.5, 0.5, 0.5], paint: 'red' }] };

/** Volume inside the skin: right only when it is closed and every face looks outwards. */
function volume(s: ReturnType<typeof sculpt>): number {
  let v = 0;
  const p = (i: number): number[] => [...s.position.subarray(s.index[i]! * 3, s.index[i]! * 3 + 3)];
  for (let i = 0; i < s.index.length; i += 3) {
    const [a, b, c] = [p(i), p(i + 1), p(i + 2)] as [number[], number[], number[]];
    v += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
  }
  return v;
}

describe('papier-mâché', () => {
  it('draws a closed skin that looks outwards', () => {
    expect(volume(sculpt(ball, 0.05))).toBeCloseTo((4 / 3) * Math.PI * 0.125, 1);
  });

  it('a cut takes away, a part keeps its size when it is scaled and turned', () => {
    const cut = sculpt({ ...ball, lumps: [...ball.lumps, { as: 'ball', at: [0, 1.5, 0], r: [0.4], paint: 'white', how: 'cut' }] }, 0.05);
    expect(volume(cut)).toBeLessThan(volume(sculpt(ball, 0.05)) - 0.05);
    const twice = sculpt({ palette: ball.palette, parts: { b: ball.lumps }, lumps: [{ use: 'b', size: 2, turn: [20, 40, 10], at: [3, 0, 0] }] }, 0.1);
    expect(volume(twice)).toBeCloseTo((4 / 3) * Math.PI, 0);
  });

  it('stripes and mirrored pairs', () => {
    const s = sculpt({ palette: ball.palette, lumps: [{ as: 'ball', at: [1, 0, 0], r: [0.4], paint: ['red', 'white', 0.1, 'y'], twice: true }] }, 0.05);
    expect(volume(s)).toBeCloseTo(2 * (4 / 3) * Math.PI * 0.064, 1);
    const greens = [...s.color].filter((_, i) => i % 3 === 1);
    expect(greens.some((g) => g > 0.3) && greens.some((g) => g < 0.05)).toBe(true);
  });
});
