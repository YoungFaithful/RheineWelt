// When and where the white lady of the castle tower shows herself.
import { describe, expect, it } from 'vitest';
import lady from '@region/content/ghost/lady.json';
import { Apparition, facing, SHY, type Glimpse, type Opening } from '../../../src/game/events/ghost/rules';

/** Where the start place lies, degrees round the tower. */
const FROM = 165;
const all = lady.openings as Opening[];
function night(n: number, away: number, dark = true, seconds = 300): (Glimpse | null)[] {
  const a = new Apparition(all, n);
  return Array.from({ length: seconds * 10 }, () => a.step(0.1, FROM, away, dark));
}

describe('the white lady', () => {
  it('shows herself now and then, more often not than she does', () => {
    for (const n of [1, 77, 903]) {
      const seen = night(n, 34).filter((g) => g && g.strength > 0.5).length / 3000;
      expect(seen).toBeGreaterThan(0.12);
      expect(seen).toBeLessThan(0.5);
    }
  });

  it('comes soon for whoever has just arrived', () => {
    expect(night(5, 34).findIndex((g) => g && g.strength > 0.6)).toBeLessThan(120);
  });

  it('is only where he can see her, and never appears at once', () => {
    let last = 0;
    for (const g of night(12, 34)) {
      if (g) expect(facing(all, FROM)).toContain(g.opening);
      expect(Math.abs((g?.strength ?? 0) - last)).toBeLessThan(0.2);
      last = g?.strength ?? 0;
    }
  });

  it('shows herself to nobody close by, and not by day', () => {
    expect(night(3, SHY - 2).slice(10).every((g) => !g)).toBe(true);
    expect(night(3, 34, false).slice(10).every((g) => !g)).toBe(true);
  });

  it('is gone within a second when somebody comes close', () => {
    const a = new Apparition(all, 8);
    let g: Glimpse | null = null;
    for (let i = 0; i < 400 && !(g && g.strength > 0.9); i++) g = a.step(0.1, FROM, 34, true);
    expect(g).not.toBeNull();
    for (let i = 0; i < 8; i++) g = a.step(0.1, FROM, SHY - 1, true);
    expect(g).toBeNull();
  });
});
