// The colours of the rivals' dots on the small map.
import { describe, expect, it } from 'vitest';
import { dotColours } from '../../../src/game/street/races/colours';

describe('the dots of the rivals', () => {
  it('has the colour of the car where that can be told on the map', () => {
    expect(dotColours(['#d02020', '#20c040'])).toEqual(['#d02020', '#20c040']);
  });
  it('gives a colour of the list to a dark, pale or unknown paint and to a second car of the same colour, never one twice', () => {
    const dots = dotColours(['#d02020', '#d52525', '#111111', '#e8e8e8', null]);
    expect(dots[0]).toBe('#d02020');
    expect(new Set(dots).size).toBe(5);
    for (const d of dots) expect(d).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('keeps clear of the colours of the player and of the ways', () => {
    for (const taken of ['#ffffff', '#ff8a2a', '#ff3fa0']) expect(dotColours([taken])).not.toEqual([taken]);
  });
});
