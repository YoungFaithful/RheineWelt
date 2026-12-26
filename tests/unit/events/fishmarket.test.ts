// The crier's auction at the fish market: in time with the right hand, and not fooled.
import { describe, expect, it } from 'vitest';
import { straightViews, wrongMoments } from '../../../src/game/events/shared/crowd/moves';
import { MOVES } from '../../../src/game/events/fishmarket/people';
import { Auction, COUNT, JUST, plan, rank, SAFE, type Call, type Throw } from '../../../src/game/events/fishmarket/rules';

const honest: Throw = { hand: 'left', calls: 1, flies: 1, feint: false };
function play(list: Throw[], press: (a: Auction) => 'left' | 'right' | null): { a: Auction; calls: Call[] } {
  const a = new Auction(list);
  const calls: Call[] = [];
  for (let i = 0; i < 20000 && !a.done; i++) {
    const h = press(a);
    const c = (h && a.press(h)) ?? a.step(0.01);
    if (c) calls.push(c);
  }
  return { a, calls };
}

describe('the auction', () => {
  it('rewards the right hand at the right moment', () => {
    const at = (off: number, hand: 'left' | 'right' = 'left') => play([honest], (a) => (a.phase === 'flies' && a.time >= 1 + off ? hand : null)).calls;
    expect(at(0)).toEqual(['caught']);
    expect(at(-SAFE - 0.05)).toEqual(['fumbled']);
    expect(at(-JUST - 0.05)).toEqual(['dropped']);
    expect(at(0, 'right')).toEqual(['dropped']);
  });

  it('lets a bag fall for whoever does nothing', () => expect(play([honest], () => null).calls).toEqual(['dropped']));

  it('fools who grabs at nothing, and praises who waits', () => {
    const trick = { ...honest, feint: true };
    expect(play([trick], (a) => (a.phase === 'flies' ? 'left' : null)).calls).toEqual(['fooled']);
    expect(play([trick], () => null).calls).toEqual(['wise']);
  });

  it('means nothing to press while he talks', () => {
    const { calls } = play([honest], (a) => (a.phase === 'calls' ? 'left' : a.phase === 'flies' && a.time >= 1 ? 'left' : null));
    expect(calls).toEqual(['caught']);
  });

  it('begins honest and slow, gets faster, and has at most three tricks', () => {
    for (let n = 0; n < 30; n++) {
      let k = n;
      const list = plan(() => ((Math.sin(++k * 12.9898) * 43758.5453) % 1 + 1) % 1);
      expect(list).toHaveLength(COUNT);
      expect(list.slice(0, 2).some((t) => t.feint)).toBe(false);
      expect(list.filter((t) => t.feint).length).toBeLessThanOrEqual(3);
      expect(list[COUNT - 1]!.flies).toBeLessThan(list[0]!.flies);
    }
  });

  it('gives the best rank only to a nearly faultless hand', () => {
    expect(rank(20)).toBe(0);
    expect(rank(0)).toBe(3);
  });
});

it.each(Object.entries(MOVES))('%s: no raised arm is straight', (_name, move) => {
  expect(wrongMoments(move)).toEqual([]);
  expect(straightViews(move)).toEqual([]);
});
