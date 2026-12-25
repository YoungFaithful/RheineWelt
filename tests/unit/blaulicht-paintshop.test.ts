// "Zweiter Anstrich": when the gate is open, what a coat costs, what comes out.
import { describe, expect, it } from 'vitest';
import { gateOpen, mixed, newPlate, paintPrice, PAINTS } from '../../src/game/blaulicht/paintshop';

describe('paint shop', () => {
  it('the gate is shut while they are right behind him', () => {
    expect(gateOpen(false, 0, 5), 'nobody is after him').toBe(true);
    expect(gateOpen(true, 0, 100)).toBe(false);
    expect(gateOpen(true, 4.9, 100)).toBe(false);
    expect(gateOpen(true, 6, 39)).toBe(false);
    expect(gateOpen(true, 6, 41)).toBe(true);
  });
  it('60 €, the second coat of the day double, no third', () => {
    expect([0, 1, 2].map(paintPrice)).toEqual([6000, 12000, null]);
  });
  it('eight colours; Tannengrün sometimes comes out as Petrol, the others never change', () => {
    expect(new Set(PAINTS.map((p) => p.hex)).size).toBe(8);
    expect(mixed('tannengruen', 0.1).id).toBe('petrol');
    expect(mixed('tannengruen', 0.5).id).toBe('tannengruen');
    for (const p of PAINTS) if (p.id !== 'tannengruen') expect(mixed(p.id, 0).id).toBe(p.id);
    expect(() => mixed('pink', 0)).toThrow();
  });
  it('a new plate differs and keeps its form', () => {
    expect(newPlate(0)).toMatch(/^D-QX \d{4}$/);
    expect(newPlate(0.999)).toMatch(/^D-QX \d{4}$/);
    expect(newPlate(0.1)).not.toBe(newPlate(0.7));
  });
});
