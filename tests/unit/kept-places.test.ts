import { expect, it, vi } from 'vitest';
import type { Outline } from '../../src/world/openings';
import { rng } from './helpers';

const r = rng(11);
const spot = (): number => (r() - 0.5) * 160;
/** A driveway of some metres, turned anyhow. */
function band(): Outline {
  const [x, z, a, wide, long] = [spot(), spot(), r() * 7, 2 + r() * 5, 2 + r() * 6];
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return ([[0, 0], [wide, 0], [wide, long], [0, long]] as const).map(([p, q]) => [x + p * c - q * s, z + p * s + q * c] as const);
}

it('tiles that come, change and go leave the same driveways as laying only the last ones', async () => {
  const [drives, stops] = [await import('../../src/world/drives/driven'), await import('../../src/world/stops')];
  const last = new Map<string, Outline[]>();
  for (let round = 0; round < 80; round++) {
    const id = `tile ${Math.floor(r() * 7)}`;
    // the same again, nothing, or others
    const bands = r() < 0.2 ? (last.get(id) ?? []) : r() < 0.3 ? [] : Array.from({ length: 1 + Math.floor(r() * 9) }, band);
    last.set(id, bands);
    drives.keepBands(id, bands);
    stops.keepStands(id, [], bands);
  }
  vi.resetModules();
  const [drivesNew, stopsNew] = [await import('../../src/world/drives/driven'), await import('../../src/world/stops')];
  for (const [id, bands] of last) {
    drivesNew.keepBands(id, bands);
    stopsNew.keepStands(id, [], bands);
  }
  const { inside } = await import('../../src/world/openings');
  let [onDrive, onStand] = [0, 0];
  for (let k = 0; k < 6000; k++) {
    const [x, z] = [spot(), spot()];
    expect(drives.isDriven(x, z)).toBe(drivesNew.isDriven(x, z));
    const there = [...last.values()].flat().some((o) => Math.abs(o[0]![0] - x) < 12 && Math.abs(o[0]![1] - z) < 12 && inside(o, x, z));
    expect([stops.isStand(x, z), stopsNew.isStand(x, z)]).toEqual([there, there]);
    onDrive += Number(drives.isDriven(x, z));
    onStand += Number(there);
  }
  expect(Math.min(onDrive, onStand)).toBeGreaterThan(30);
  for (const id of last.keys()) {
    drives.keepBands(id, []);
    stops.keepStands(id, []);
  }
  expect([...last.values()].flat().some((o) => drives.isDriven(...o[0]!) || stops.isStand(...o[0]!))).toBe(false);
});
