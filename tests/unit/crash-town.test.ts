// Crashes on the real tiles: every tree the car can drive into is felt, also where an invisible edge of
// the drivable world stands in front of the trunk.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PostCollision } from '../../src/core/types';
import { CRASH } from '../../src/crash/rules';
import { Sense, type Blow } from '../../src/crash/sense';
import { Car } from '../../src/player/car';
import { FIXED_DT, type Physics, initPhysics } from '../../src/player/physics';
import { loadWorld } from './helpers';
import { loadTown } from './town';

const real = !!loadWorld().edges.kerbs.length;

describe.skipIf(!real)('on the real tiles', () => {
  let town: ReturnType<typeof loadTown>;
  let physics: Physics;
  beforeAll(async () => {
    await initPhysics();
    town = loadTown();
    physics = town.physics();
  }, 120_000);

  /** Into a trunk at 30 km/h; `h` = heading. The speed it lost in one step at the worst, and the blows. */
  function into(p: PostCollision, h: number): { lost: number; blows: Blow[] } {
    const blows: Blow[] = [];
    const sense = new Sense(physics, (b) => blows.push(b));
    const car = new Car(physics, town.standAt, p.x + Math.sin(h) * 5.5, p.z + Math.cos(h) * 5.5, h);
    let lost = 0;
    const step = (drive: boolean): void => {
      car.fixedUpdate({ throttle: 0, steer: 0, handbrake: !drive }, FIXED_DT);
      sense.before(car, drive);
      const a = car.body.linvel();
      physics.step();
      const b = car.body.linvel();
      if (drive) lost = Math.max(lost, Math.hypot(b.x - a.x, b.z - a.z));
      sense.after(car);
      car.afterStep(FIXED_DT);
    };
    for (let i = 0; i < 50; i++) step(false);
    car.body.setLinvel({ x: -Math.sin(h) * 8.3, y: 0, z: -Math.cos(h) * 8.3 }, true);
    for (let i = 0; i < 60; i++) step(true);
    car.dispose();
    return { lost, blows };
  }

  it('the tree at (520, -690), behind the invisible edge of the garden, from the street', () => {
    const tree = town.world.tiles.flatMap((t) => t.posts ?? []).find((p) => Math.hypot(p.x - 519.8, p.z + 690.2) < 0.3)!;
    for (const h of [(225 * Math.PI) / 180, Math.PI * 1.35, Math.PI * 1.1, Math.PI, Math.PI * 0.75]) {
      const { lost, blows } = into(tree, h);
      expect(lost).toBeGreaterThan(CRASH.bands.crash);
      expect(blows[0]?.what, `${h}`).toBe('tree');
      // one of these brushes the edge first and hits hard a moment later: both count
      expect(Math.max(...blows.map((b) => b.strength)), `${h}`).toBeGreaterThan(CRASH.bands.crash);
    }
  });

  it('150 trees all over the town: a car that is stopped short is always felt', () => {
    const posts = town.world.tiles.flatMap((t) => t.posts ?? []).filter((p) => p.y1 - p.y0 > 3);
    let [stopped, trees] = [0, 0];
    const silent: string[] = [];
    for (let i = 0; i < 150; i++) {
      const p = posts[Math.floor((i * posts.length) / 150)]!;
      const h = i * 2.4;
      const { lost, blows } = into(p, h);
      if (lost < 5) continue;
      stopped++;
      if (blows.some((b) => b.what === 'tree')) trees++;
      if (!blows.length) silent.push(`${p.x.toFixed(1)},${p.z.toFixed(1)} h${h.toFixed(2)} lost ${lost.toFixed(1)}`);
    }
    expect(stopped).toBeGreaterThan(75);
    expect(trees / stopped).toBeGreaterThan(0.6);
    expect(silent).toEqual([]);
  });
});
