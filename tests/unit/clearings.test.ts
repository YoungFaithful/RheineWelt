import { afterEach, describe, expect, it } from 'vitest';
import { nobodyStands } from '../../src/people/street';
import { clearStrip, closeToWalkers, forgetClearings, isCleared, isClosedToWalkers } from '../../src/world/clearings';
import { SURFACE_CLASSES } from '../../src/world/surfaces';

const forbidden = nobodyStands({ surfaceAt: () => SURFACE_CLASSES.indexOf('asphalt') });

describe('a strip closed to walkers', () => {
  afterEach(forgetClearings);

  it('keeps people off until it is opened again, and leaves the plants', () => {
    const p = { x: 5, z: 1.5 };
    expect([isClosedToWalkers(p), forbidden(5, 1.5)]).toEqual([false, false]);
    const open = closeToWalkers([[0, 0], [10, 0], [10, 10]], 2);
    expect([isClosedToWalkers(p), forbidden(5, 1.5), isCleared(p)]).toEqual([true, true, false]);
    expect([isClosedToWalkers({ x: 5, z: 2.5 }), isClosedToWalkers({ x: 11, z: 9 })]).toEqual([false, true]);
    open();
    expect([isClosedToWalkers(p), forbidden(5, 1.5)]).toEqual([false, false]);
  });

  it('is one of several: opening one, even twice, leaves the other and a cleared strip alone', () => {
    clearStrip([[0, 50], [10, 50]], 2);
    const line = [[0, 0], [10, 0]];
    const [first, second] = [closeToWalkers(line, 2), closeToWalkers(line, 2)];
    first();
    first();
    expect(isClosedToWalkers({ x: 5, z: 0 })).toBe(true);
    second();
    expect(isClosedToWalkers({ x: 5, z: 0 })).toBe(false);
    expect([isCleared({ x: 5, z: 50 }), forbidden(5, 50), isClosedToWalkers({ x: 5, z: 50 })]).toEqual([true, true, false]);
  });
});
