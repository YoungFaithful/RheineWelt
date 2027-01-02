import { expect, it } from 'vitest';
import { isTrodden, setTrodden, type Trodden } from '../../src/world/vegetation/trodden';
import { rng } from './helpers';

it('knows every trodden place while others come, change and go', () => {
  const r = rng(5);
  const places = new Map<string, Trodden[]>();
  const spot = (): number => (r() - 0.5) * 120;
  for (let round = 0; round < 60; round++) {
    const id = `place ${Math.floor(r() * 8)}`;
    const circles = r() < 0.3 ? [] : Array.from({ length: 1 + Math.floor(r() * 12) }, () => ({ x: spot(), z: spot(), r: 0.5 + r() * 9 }));
    places.set(id, circles);
    setTrodden(id, circles);
    for (let k = 0; k < 200; k++) {
      const [x, z] = [spot(), spot()];
      expect(isTrodden(x, z)).toBe([...places.values()].flat().some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r));
    }
  }
  for (const id of places.keys()) setTrodden(id, []);
  expect(Array.from({ length: 200 }, () => isTrodden(spot(), spot())).some(Boolean)).toBe(false);
});
