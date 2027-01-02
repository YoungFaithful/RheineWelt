import { describe, expect, it } from 'vitest';
import { covered as behindFront, FRONTS as STREET, SKYBRIDGES } from '../../src/world/street-fronts/plan';
import { covered as behindShop, ROWS } from '../../src/world/shop-rows/plan';
import { FRONTS as ARCADE, hiddenByArcade, HOUSE } from '../../src/world/arcade-house/plan';

describe('fittings behind a front', () => {
  it('are found up to the ends and edges of each one', () => {
    for (const { frame: f } of STREET) for (const t of [-0.1, f.long / 2, f.long + 0.1]) for (const out of [-0.7, 1.1]) { const p = f.at(t, out); expect(behindFront(p.x, p.z)).toBe(true); }
    for (const { frame: f, half } of SKYBRIDGES) for (const t of [0.4, f.long - 0.4]) for (const out of [-half - 0.4, half + 0.4]) { const p = f.at(t, out); expect(behindFront(p.x, p.z)).toBe(true); }
    for (const { frame: f, ground } of ROWS) for (const t of [0, f.long]) for (const out of [-0.5, 1.3]) { const p = f.at(t, out); expect(behindShop(p.x, p.z, ground + 1)).toBe(true); }
    for (const { frame: f } of ARCADE) for (const t of [-0.2, f.long + 0.2]) for (const out of [-0.7, 2.3]) { const p = f.at(t, out); expect(hiddenByArcade(p.x, p.z)).toBe(true); }
    for (let a = 0; a < 6.28; a += 0.1) expect(hiddenByArcade(HOUSE.tower[0] + Math.cos(a) * (HOUSE.entrance.r + 1.1), HOUSE.tower[1] + Math.sin(a) * (HOUSE.entrance.r + 1.1))).toBe(true);
  });
});
