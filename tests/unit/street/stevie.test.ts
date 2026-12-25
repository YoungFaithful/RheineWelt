// Stevie's bus: when a shift counts, what it brings on top, and which of his messages comes when.
import { describe, expect, it, vi } from 'vitest';
import { contactName, useRealNames } from '../../../src/core/names';
import { cityWays } from '../../../src/game/street/jobs/carry';
import { STEVIE, StevieShifts } from '../../../src/game/street/career/stevie';
import { MESSAGES, PACE, Story, type Facts } from '../../../src/game/street/career/story';

const ride = () => ({ earned: 0, served: 0, mood: { value: 1, rough: null as string | null }, end: null as { won: boolean } | null });
type Any = Parameters<StevieShifts['step']>[0];
const step = (s: StevieShifts, r: ReturnType<typeof ride> | null, day = 5) => s.step(r as unknown as Any, day);

describe('his line', () => {
  it('stops at the Marktplatz and goes on from there', () => {
    const way = cityWays().find((w) => w.ref === STEVIE.ref && w.to === STEVIE.to)!;
    const i = way.stops.findIndex((s) => s.name === STEVIE.stop);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(way.stops.length - i - 1).toBeGreaterThanOrEqual(STEVIE.stops);
  });
});

describe('a shift', () => {
  it('brings 15 % on top in whole euros, once a day, and closes the offer for that day', () => {
    const s = new StevieShifts();
    const r = ride();
    expect(step(s, r)).toBe(0);
    expect(s.is('in', 5)).toBe(true);
    [r.served, r.earned] = [3, 100_000];
    step(s, r);
    expect(s.is('gentle', 5)).toBe(true);
    expect(step(s, null)).toBe(15_000);
    expect([s.open(5), s.open(6), s.is('done', 5)]).toEqual([false, true, true]);
    const two = { ...ride(), served: 4, earned: 100_000 };
    step(s, two);
    expect(step(s, null)).toBe(0);
  });
  it('is none after two stops, unless the line was over', () => {
    const s = new StevieShifts();
    step(s, { ...ride(), served: 2, earned: 50_000 });
    expect(step(s, null)).toBe(0);
    expect(s.open(5)).toBe(true);
    step(s, { ...ride(), served: 2, earned: 50_000, end: { won: true } });
    expect(step(s, null)).toBe(7_500);
  });
  it('is rough when driving costs mood, not when waiting does', () => {
    const s = new StevieShifts();
    const r = { ...ride(), served: 3 };
    step(s, r);
    r.mood = { value: 0.8, rough: null };
    step(s, r);
    expect(s.is('rough', 5)).toBe(false);
    r.mood = { value: 0.7, rough: 'brake' };
    step(s, r);
    expect([s.is('rough', 5), s.is('gentle', 5)]).toEqual([true, false]);
  });
  it('is asked for again after some days, and once a day at most', () => {
    const s = new StevieShifts();
    expect(s.is('again', 50)).toBe(false);
    s.restore({ last: 5, asked: 'x' });
    expect([s.is('again', 5), s.is('again', 5 + STEVIE.days)]).toEqual([false, true]);
    s.asked = 7;
    expect([s.is('again', 7), s.is('again', 8), s.is('again', 9)]).toEqual([false, false, true]);
    const t = new StevieShifts();
    t.restore(s.save());
    expect(t.save()).toEqual({ last: 5, asked: 7 });
  });
});

describe('his messages', () => {
  const facts = (f: Partial<Facts>): Facts => ({ level: 1, wins: [0, 0, 0, 0], lost: 0, minutes: 0, chased: 0, tuned: 0, euros: 0, owns: () => false, price: () => null, job: () => true, ready: false, champion: false, stevie: () => false, ...f });
  const his = MESSAGES.filter((m) => m.from === 'stevie');
  const run = (s: Story, seconds: number, f: Facts, shift = false) => Array.from({ length: seconds }, () => s.step(1, () => f, () => null, shift)?.id).filter(Boolean);
  it('begin after the first race or the first hour', () => {
    expect(run(new Story(his), 200, facts({ minutes: 59 }))).toEqual([]);
    expect(run(new Story(his), PACE.gap, facts({ lost: 1 }))).toEqual(['stevie']);
    expect(run(new Story(his), PACE.gap, facts({ minutes: 60 }))).toEqual(['stevie']);
    expect(run(new Story(his), 200, facts({ minutes: 60, job: () => false }))).toEqual([]);
  });
  it('come in his bus only when they belong there, and the offer comes again', () => {
    const s = new Story(his);
    run(s, PACE.gap, facts({ lost: 1 }));
    expect(run(s, 200, facts({ lost: 1 }), true)).toEqual([]);
    expect(run(s, 200, facts({ lost: 1, stevie: (w) => w === 'in' }), true)).toEqual(['stevie-drin']);
    expect(run(s, 10, facts({ stevie: (w) => w === 'done' }))).toEqual(['stevie-feierabend']);
    const again = facts({ stevie: (w) => w === 'again' });
    expect(run(s, PACE.gap * 3, again).filter((id) => id === 'stevie-wieder').length).toBeGreaterThan(1); // stevie.ts keeps the days
    expect(s.inbox().filter((m) => m.id === 'stevie-wieder')).toHaveLength(1);
  });
  it('carry the nickname only in a build with real names; any other does not even contain it', async () => {
    expect(contactName('stevie', 'Bus-Stevie')).toBe('Bus-Stevie');
    useRealNames(true);
    expect(contactName('stevie', 'Bus-Stevie')).toBe('Bus-Stevie');
    useRealNames(false);
    vi.stubEnv('VITE_NAMES', 'real');
    vi.resetModules();
    const names = await import('../../../src/core/names');
    vi.unstubAllEnvs();
    expect(names.contactName('stevie', 'Bus-Stevie')).toBe('Stevie Wonder');
    expect(JSON.stringify(MESSAGES)).not.toContain('Wonder');
  });
});
