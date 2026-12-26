// A car leans on a guard rail at 200 km/h: it slides along and loses little.
import { beforeAll, describe, expect, it } from 'vitest';
import { Car } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { guardMesh } from '../../src/world/motorway/guard';
import { Ground } from './vehicles/ground';

beforeAll(initPhysics);

const SIZE = 1000;
const R = 1200;
/** A wide bend that starts at the foot of the square's middle and runs north; `side` 1 = the rail on the right of the car. */
const middle = (s: number, off: number): [number, number, number, number] => {
  const a = s / R;
  const [dx, dz] = [Math.sin(a), -Math.cos(a)];
  return [200 + R * (1 - Math.cos(a)) - dz * off, 950 - R * Math.sin(a) + dx * off, dx, dz];
};

function slide(side: 1 | -1, kind: 'rail' | 'building'): { slowest: number; kick: number; hop: number; through: number; held: number } {
  const physics = new Physics();
  physics.addTile({ id: 't', x0: 0, z0: 0, size: SIZE, samples: 5, heights: new Float32Array(25) } as Parameters<Physics['addTile']>[0]);
  const [line, next]: number[][] = [[1, 0], [0, 1]]; // cut in two, as at the border of a square
  let last: number[] = [];
  for (let s = 0, k = 0; s < 800; s += [5, 21, 9, 14][k++ % 4]!) {
    const [x, z, dx, dz] = middle(s, 6 * side);
    const point = [x, 0, z, dz * side, -dx * side];
    if (s <= 330) line!.push(...point);
    if (s >= 330 || line!.length === 0) next!.push(...point);
    if (s < 330) last = point;
    else if (next!.length === 7) next!.splice(2, 0, ...last);
  }
  for (const l of [line!, next!]) physics.addMesh('t', { ...guardMesh([l])!, kind });
  const [x, z] = middle(5, 4 * side);
  const car = new Car(physics, () => 0, x, z, 0);
  for (let i = 0; i < 60; i++) (car.fixedUpdate(null, FIXED_DT), physics.step(), car.afterStep(FIXED_DT));
  car.body.setLinvel({ x: 0, y: 0, z: -55.6 }, true);
  const out = { slowest: 999, kick: 0, hop: 0, through: 0, held: 0 };
  let steps = 0;
  const y0 = car.position().y;
  for (;;) {
    const p = car.position();
    const s = R * Math.atan2(950 - p.z, 200 + R - p.x);
    if (s > 640 || steps > 900) break;
    const off = R - Math.hypot(950 - p.z, 200 + R - p.x);
    const [ax, az] = middle(s + 40, 7 * side);
    const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    const err = wrap(Math.atan2(-(ax - p.x), -(az - p.z)) - car.heading());
    car.fixedUpdate({ throttle: 1, steer: Math.max(-0.3, Math.min(0.3, err * 5)), handbrake: false }, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    steps++;
    if (steps > 60) {
      out.slowest = Math.min(out.slowest, car.speed() * 3.6);
      out.kick = Math.max(out.kick, Math.abs(wrap(car.heading() + s / R)) * 57.3);
      out.hop = Math.max(out.hop, Math.abs(p.y - y0));
      out.through = Math.max(out.through, Math.abs(off));
      if (Math.abs(off) > 4.6) out.held++;
    }
  }
  out.held /= Math.max(1, steps - 60);
  return out;
}

describe('sliding along a guard rail at 200 km/h', () => {
  for (const side of [1, -1] as const) {
    it(`does not catch on its joints (rail on the ${side > 0 ? 'right' : 'left'})`, () => {
      const r = slide(side, 'rail');
      console.log(side, JSON.stringify(r), 'as an ordinary mesh:', JSON.stringify(slide(side, 'building')));
      expect(r.held).toBeGreaterThan(0.5);
      expect(r.kick).toBeLessThan(8);
      expect(r.hop).toBeLessThan(0.3);
      expect(r.through).toBeLessThan(6);
      expect(r.slowest).toBeGreaterThan(140);
    });
  }
});

describe('a car that hangs on a rail', () => {
  /** A straight rail along z, on the motorway (a mesh) or in town (a box). */
  const rail = (town: boolean): Ground => {
    const g = new Ground();
    g.physics.openTile('t');
    if (town) g.physics.addObjects('t', [], [{ x: 0, z: 0, y0: -0.3, y1: 0.75, hx: 60, hz: 0.16, rotation: Math.PI / 2, sort: 'guard', step: 4 }]);
    else g.physics.addMesh('t', { ...guardMesh([[1, 1, 0, 0, -60, 1, 0, 0, 0, 60, 1, 0]])!, kind: 'rail' });
    g.physics.step();
    return g;
  };
  for (const town of [true, false]) for (const id of ['estate', 'offroad']) {
    it(`${id}: comes off the top of a rail ${town ? 'in town' : 'on the motorway'} when he gives gas, on its wheels and without being set back`, () => {
      for (const heading of [0, Math.PI / 3, Math.PI / 2]) {
        const g = rail(town);
        const c = g.make(id, 20, 0, heading);
        c.body.setTranslation({ x: 0, y: c.body.translation().y + 1.1, z: 0 }, true);
        g.run(c, 2, null);
        let free = Infinity;
        g.run(c, 8, { throttle: 0.6 }, (t) => {
          if (c.wheelsOnGround() < 4 || Math.abs(c.position().x) < c.frame.half.x) return;
          free = t;
          return true;
        });
        expect(free, `seconds, heading ${heading.toFixed(1)}`).toBeLessThan(5);
        g.run(c, 1.5, null); // it settles
        expect(c.wheelsOnGround()).toBe(4);
        expect(c.upY()).toBeGreaterThan(0.95);
        expect(c.recoveries).toBe(0);
      }
    }, 30_000);
  }
  it('lies still as long as nobody gives gas', () => {
    const g = rail(true);
    const c = g.make('estate', 20, 0, 0);
    c.body.setTranslation({ x: 0, y: c.body.translation().y + 1.1, z: 0 }, true);
    g.run(c, 2, null);
    const a = { ...c.position() };
    g.run(c, 4, null);
    expect(Math.hypot(c.position().x - a.x, c.position().z - a.z)).toBeLessThan(0.2);
  });
});
