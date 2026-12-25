// Fishing and skipping stones without a picture.
import { describe, expect, it } from 'vitest';
import { bites, CAST, enter, Fishing, KINDS, readAlbum, weight, type Album } from '../../../src/game/street/waterside/fishing';
import { hopsOf, MEDALS, medalOf, THROWS, Titschen, touches } from '../../../src/game/street/waterside/stones';

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const DT = 1 / 60;
/** Casts far and waits for the bite. */
function toBite(seed: number): Fishing {
  const g = new Fishing('river', () => true, rng(seed));
  g.step(DT, true, true);
  while (g.power < 0.9) g.step(DT, false, true);
  g.step(DT, false, false);
  for (let t = 0; t < 30 && g.phase !== 'bite'; t += DT) g.step(DT, false, false);
  return g;
}
/** Plays the fight: pulls while the fish rests, lets go when it pulls. */
function fight(g: Fishing, holds: (g: Fishing) => boolean): Fishing {
  g.step(DT, true, true);
  for (let t = 0; t < 120 && g.phase === 'fight'; t += DT) g.step(DT, false, holds(g));
  return g;
}

describe('fishing', () => {
  it('casts as far as the arm was wound up', () => {
    const g = toBite(5);
    expect(g.metres).toBeGreaterThan(CAST.least + 0.8 * (CAST.most - CAST.least));
    expect(g.fish).not.toBeNull();
  });
  it('lands nearly every fish for somebody who lets go when it pulls', () => {
    let landed = 0;
    for (let s = 1; s <= 60; s++) if (fight(toBite(s * 77), (g) => !g.pulls && g.tension < 0.85).phase === 'landed') landed++;
    expect(landed).toBeGreaterThan(54);
  });
  it('breaks the line of a strong one when one only pulls, and loses it when one does nothing', () => {
    const results = Array.from({ length: 40 }, (_, s) => fight(toBite(s * 31 + 3), () => true));
    for (const g of results.filter((o) => o.fish!.kind.pull >= 1.3)) expect(g.lost).toBe('broke');
    expect(fight(toBite(9), () => false).lost).toBe('slack');
  });
  it('is gone when nobody strikes, and scared by striking at a nibble', () => {
    const late = toBite(12);
    for (let t = 0; t < 3; t += DT) late.step(DT, false, false);
    expect(late.lost).toBe('late');
    for (let s = 1; s < 40; s++) {
      const g = new Fishing('lake', () => false, rng(s * 7654321));
      g.step(DT, true, true);
      g.step(DT, false, false);
      for (let t = 0; t < 12 && g.phase !== 'bite' && g.twitch < 0.5; t += DT) g.step(DT, false, false);
      if (g.phase !== 'wait') continue;
      g.step(DT, true, true);
      return expect(g.lost).toBe('early');
    }
    throw new Error('nothing nibbled');
  });
  it('gives each water its own fish, within their weights, every kind some time', () => {
    const r = rng(4);
    const seen = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      const water = i % 2 ? 'river' : 'lake';
      const { kind, kg } = bites(water, i % 3 === 0, 5 + 19 * r(), r);
      expect(kind.in).toContain(water);
      expect(kg).toBeGreaterThanOrEqual(kind.kg[0]);
      expect(kg).toBeLessThanOrEqual(kind.kg[1]);
      seen.add(kind.id);
    }
    expect(seen.size).toBe(KINDS.length);
  });
  it('keeps the heaviest in the album and drops nonsense from a save', () => {
    const a: Album = {};
    expect(enter(a, 'aal', 1)).toEqual({ fresh: true, best: true });
    expect(enter(a, 'aal', 0.5)).toEqual({ fresh: false, best: false });
    expect(a).toEqual({ aal: { n: 2, kg: 1 } });
    expect(readAlbum({ ...a, hai: { n: 1, kg: 900 }, wels: 'x' })).toEqual(a);
    expect([weight(0.35), weight(12.34)]).toEqual(['350 g', '12,3 kg']);
  });
});

describe('Titschen', () => {
  /** Lets go when the arm is `off` beside the sweet spot. */
  const play = (off: number): Titschen => {
    const g = new Titschen(rng(3));
    for (let t = 0; t < 120 && g.phase !== 'over'; t += DT) {
      if (g.phase === 'ready') g.step(DT, true, true);
      else g.step(DT, false, g.phase === 'wind' && g.power < g.stone.sweet + off);
    }
    return g;
  };
  it('gold for the right moment, nothing for the wrong one', () => {
    const good = play(0);
    expect(good.thrown).toBe(THROWS);
    expect(medalOf(good.best)).toBe('Gold');
    expect(play(-0.4).best).toBe(0);
  });
  it('counts every hop it was given', () => {
    const g = new Titschen(() => 0.5);
    g.step(DT, true, true);
    while (g.power < g.stone.sweet) g.step(DT, false, true);
    let n = 0;
    for (let i = 0; i < 2000 && g.phase !== 'sunk'; i++) if (g.step(DT, false, false) === 'hop') n++;
    expect(n).toBe(g.hops);
    expect(n).toBeGreaterThan(6);
  });
  it('hops shorter and shorter, and stays in sight', () => {
    const way = touches(12);
    for (let i = 2; i < way.length; i++) expect(way[i]! - way[i - 1]!).toBeLessThanOrEqual(way[i - 1]! - way[i - 2]!);
    expect(way[way.length - 1]).toBeLessThan(45);
    expect(MEDALS.map((m) => m.hops)).toEqual([10, 7, 4]);
    expect(hopsOf(new Titschen().stone, 0, 1)).toBe(0);
  });
});
