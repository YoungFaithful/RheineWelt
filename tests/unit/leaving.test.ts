import { describe, expect, it } from 'vitest';
import { tooFastToLeave } from '../../src/player/leaving';

const kmh = (v: number): number => v / 3.6;

describe('getting out while driving', () => {
  it('is refused above 10 km/h, with a word on why', () => {
    for (const group of ['car', 'heavy', 'boat'] as const) {
      expect(tooFastToLeave(group, kmh(130))).toMatch(/Aussteigen/);
      expect(tooFastToLeave(group, kmh(11))).not.toBeNull();
    }
    expect(tooFastToLeave('cycle', kmh(25))).toMatch(/Absteigen/);
    expect(tooFastToLeave('motorbike', kmh(80))).toMatch(/Absteigen/);
  });

  it('is allowed standing and at walking pace', () => {
    for (const group of ['car', 'heavy', 'boat', 'cycle', 'motorbike'] as const) for (const v of [0, 5, 9.9]) expect(tooFastToLeave(group, kmh(v))).toBeNull();
  });

  it('leaves aircraft to their own rule', () => {
    expect(tooFastToLeave('air', kmh(150))).toBeNull();
  });
});
