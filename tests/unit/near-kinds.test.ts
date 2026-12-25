import { describe, expect, it } from 'vitest';
import { IDLE, MOST_KINDS, NearKinds, SPARE } from '../../src/people/near-kinds';

const full = (k: NearKinds): void => {
  for (let i = 0; i < MOST_KINDS; i++) expect(k.ask(`k${i}`, i, 12)).toBe(true), k.arrived(`k${i}`);
};

describe('kinds of people shown in detail', () => {
  it('has a ceiling, except for somebody right beside the camera', () => {
    const k = new NearKinds();
    full(k);
    expect(k.ask('late', 100, 12)).toBe(false);
    expect(k.ask('late', 100, 3)).toBe(true);
    expect(k.ask('k3', 100, 12)).toBe(true);
  });

  it('gives a place free when full: the one not seen for longest', () => {
    const k = new NearKinds();
    full(k);
    k.ask('k0', 5000, 12);
    expect(k.leave(SPARE + 500)).toEqual(['k1']);
    expect(k.ask('late', 5000, 12)).toBe(true);
  });

  it('lets a kind go that nobody has seen for a while, but not one still loading', () => {
    const k = new NearKinds();
    k.ask('a', 0, 10);
    k.ask('b', 0, 10);
    k.arrived('a');
    expect(k.leave(IDLE - 1)).toEqual([]);
    expect(k.leave(IDLE + 1)).toEqual(['a']);
    expect(k.size).toBe(1);
  });
});
