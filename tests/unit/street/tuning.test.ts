// Tuning rules: what a stage costs and does, the nitro bottle, what is read back from a save.
import { describe, expect, it } from 'vitest';
import { NITRO, PAINTS, PARTS, PART_ORDER, STOCK, bottle, brakeFactor, engineFactor, figures, gripFactor, nitroStep, paintHex, readTunes, stagePrice, tunable } from '../../../src/game/street/tuning';
import { kindOf } from '../../../src/vehicles/kinds';

describe('tuning', () => {
  it('three stages per part, each dearer and stronger than the one before, dearer on a dear car', () => {
    for (const part of PART_ORDER) {
      const prices = [0, 1, 2].map((has) => stagePrice(kindOf('hatch'), part, has)!);
      expect(prices[0]).toBeGreaterThan(0);
      expect(prices[1]).toBeGreaterThan(prices[0]!);
      expect(prices[2]).toBeGreaterThan(prices[1]!);
      expect(stagePrice(kindOf('hatch'), part, 3)).toBeNull();
      expect(stagePrice(kindOf('gt_track'), part, 0)).toBeGreaterThan(prices[0]!);
      const values = PARTS[part].stages.map((s) => s.value);
      expect(values).toEqual([...values].sort((a, b) => a - b));
    }
    // the first engine stage is within reach after a few won races with the first car
    expect(stagePrice(kindOf('estate'), 'engine', 0)).toBeLessThan(1000);
  });
  it('a stock vehicle is as built; stages give pull, grip and a bottle', () => {
    expect([engineFactor(STOCK), gripFactor(STOCK), brakeFactor(STOCK), bottle(STOCK), paintHex(STOCK)]).toEqual([1, 1, 1, 0, null]);
    const stock = figures(kindOf('sport'), STOCK);
    const tuned = figures(kindOf('sport'), { ...STOCK, engine: 3 });
    expect(stock.top).toBe(250);
    expect(stock.sprint).toBeGreaterThan(3.5);
    expect(stock.sprint).toBeLessThan(8);
    expect(tuned.top).toBeGreaterThan(stock.top + 20);
    expect(tuned.sprint).toBeLessThan(stock.sprint! - 0.8);
    const full = { engine: 3, tyres: 3, brakes: 3, nitro: 3, paint: 'giftgruen' };
    expect(engineFactor(full)).toBeCloseTo(1.4);
    expect(gripFactor(full)).toBeCloseTo(1.22);
    expect(bottle(full)).toBe(8);
    expect(paintHex(full)).toBe('#6cc417');
    expect(tunable(kindOf('sport'))).toBe(true);
    expect(tunable(kindOf('bicycle'))).toBe(false);
    expect(new Set(PAINTS.map((p) => p.id)).size).toBe(PAINTS.length);
  });
  it('the bottle empties while it blows, fills by itself, and does not stutter at the bottom', () => {
    expect(nitroStep(0, 0, true, false, 0.1)).toEqual({ left: 0, on: false }); // none fitted
    let b = { left: 5, on: false };
    let blown = 0;
    for (let t = 0; t < 10; t += 0.05) {
      b = nitroStep(b.left, 5, true, b.on, 0.05);
      if (b.on) blown += 0.05;
    }
    expect(blown).toBeGreaterThan(4.9); // the whole bottle …
    expect(blown).toBeLessThan(6.5); // … and then only a puff now and then
    b = { left: 0, on: false };
    b = nitroStep(b.left, 5, true, false, 0.05);
    expect(b.on).toBe(false);
    for (let t = 0; t < NITRO.refill + 1; t += 0.05) b = nitroStep(b.left, 5, false, false, 0.05);
    expect(b.left).toBe(5);
  });
  it('reads back only what can be: known kinds, stages 0 to 3, known paints', () => {
    const got = readTunes({ sport: { engine: 2, tyres: 9, nitro: -1, paint: 'pink' }, tank: { engine: 3 }, hatch: { paint: 'neon' }, estate: null }, (k) => k !== 'tank');
    expect(Object.fromEntries(got)).toEqual({ sport: { engine: 2, tyres: 0, brakes: 0, nitro: 0, paint: 'pink' }, hatch: { engine: 0, tyres: 0, brakes: 0, nitro: 0, paint: null } });
    expect(readTunes('nonsense', () => true).size).toBe(0);
  });
});
