// The region's parade and opening fit the code, the calendar and each other.
import { describe, expect, it } from 'vitest';
import opening from '@region/content/carnival/opening.json';
import parade from '@region/content/carnival/parade.json';
import { lengthOf, type Unit } from '../../../src/game/events/carnival/column';
import { Route } from '../../../src/game/events/carnival/route';
import type { FloatDef } from '../../../src/game/events/carnival/wagon';
import { loadEvents } from '../../../src/game/calendar/events';

const floats = Object.values(import.meta.glob<FloatDef>('/regions/de-0211-duesseldorf/content/carnival/floats/*.json', { eager: true, import: 'default' }));
const events = loadEvents();
const route = new Route(parade.line);
const metres = (at: number[]): number => route.near(at[0]!, at[1]!).metres;

describe('carnival content', () => {
  it('has a day in the calendar for both', () => {
    expect(events.find((e) => e.id === opening.event)?.days).toEqual(['11-11']);
    expect(events.find((e) => e.id === parade.event)?.days).toEqual(['2006-02-27']);
  });

  it('the jester comes while the opening is on', () => {
    const [from, to] = events.find((e) => e.id === opening.event)!.hours;
    expect(opening.up).toBeGreaterThan(from);
    expect(opening.up).toBeLessThan(to);
  });

  it('the column has room before the square, passes it whole, and walks at a walking pace', () => {
    const long = lengthOf(parade.units as Unit[], floats);
    const [start, end] = [metres(parade.start), metres(parade.square.to)];
    expect(long).toBeLessThan(start + 5);
    expect(start + parade.metres - long).toBeGreaterThan(metres(parade.square.from) + 40);
    expect(end).toBeGreaterThan(start);
    const speed = parade.metres / (events.find((e) => e.id === parade.event)!.minutes * 60);
    expect(speed).toBeGreaterThan(0.7);
    expect(speed).toBeLessThan(1.3);
  });

  it('the prince comes last', () => {
    const wagons = (parade.units as Unit[]).filter((u) => 'tractor' in u);
    expect(wagons[wagons.length - 1]!.as).toBe('prince');
  });
});
