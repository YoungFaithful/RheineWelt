// The game's own walker and car follow routes on the real map with everything that stands there:
// what the route promises can really be walked and driven. No browser needed.
import { describe, expect, it } from 'vitest';
import { initPhysics } from '../../src/player/physics';
import { rng } from './helpers';
import { driveAlong, loadTown, walkAlong } from './town';

/** Pairs per kind; TRIPS=50 for the long run. */
const TRIPS = Number(process.env.TRIPS) || 8;

describe('following a route', async () => {
  await initPhysics();
  const town = loadTown();
  const physics = town.physics();
  it('walk: once led along the edge of the world', { timeout: 300_000 }, () => {
    const r = town.net.route({ x: 31, z: -921 }, { x: 958, z: -309 }, { for: 'walk' });
    const t = walkAlong(physics, town.standAt, town.world.manifest.bounds, r);
    expect(t.arrived, JSON.stringify(t)).toBe(true);
    expect(Math.hypot(t.x - 958, t.z + 309)).toBeLessThan(25);
  });
  for (const m of ['walk', 'car'] as const) {
    it(`${m}: seeded pairs, all the way`, { timeout: 1_800_000 }, () => {
      const random = rng(41);
      const failed: string[] = [];
      let metres = 0;
      for (let i = 0; i < TRIPS; i++) {
        const [a, b] = [town.place(random), town.place(random)];
        const r = town.net.route(a, b, { for: m });
        const t = m === 'walk' ? walkAlong(physics, town.standAt, town.world.manifest.bounds, r) : driveAlong(physics, town.standAt, r, town.net);
        metres += r.length;
        if (!t.arrived || t.recoveries) failed.push(`${a.x.toFixed(1)},${a.z.toFixed(1)} -> ${b.x.toFixed(1)},${b.z.toFixed(1)}: stands at ${t.x.toFixed(1)},${t.z.toFixed(1)}, ${t.left.toFixed(0)} m left, put back ${t.recoveries} times`);
      }
      console.log(`${m}: ${TRIPS - failed.length} of ${TRIPS} arrived, ${metres.toFixed(0)} m\n${failed.join('\n')}`);
      expect(failed).toEqual([]);
    });
  }
});
