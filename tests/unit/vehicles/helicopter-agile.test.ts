// The helicopter with `heliAgile`: figures side by side with the plain one, and the things the higher speed could break.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import { FLIGHT, type Helicopter } from '../../../src/vehicles/helicopter';
import { Ground, kmh } from './ground';

beforeAll(initPhysics);

const make = (g: Ground, agile: boolean, to = 60, x = 0, z = 0): Helicopter => {
  const c = g.make<Helicopter>('helicopter', x, z);
  c.agile = agile;
  g.run(c, 60, { rise: 1 }, () => c.position().y > to);
  g.run(c, 2, {});
  return c;
};
const flat = (c: Helicopter): number => Math.hypot(c.body.linvel().x, c.body.linvel().z);
const slide = (c: Helicopter): number => {
  const f = c.forward();
  const v = c.body.linvel();
  return (Math.acos(Math.min(1, (f.x * v.x + f.z * v.z) / (Math.hypot(f.x, f.z) * (flat(c) || 1)))) * 180) / Math.PI;
};

function figures(agile: boolean): Record<string, number> {
  const g = new Ground();
  const c = make(g, agile, 60, 0, 5000);
  const to100 = g.run(c, 25, { throttle: 1 }, () => flat(c) * 3.6 >= 100);
  g.run(c, 25 - to100, { throttle: 1 });
  const top = kmh(c);
  let [side, slowest] = [0, 999];
  const y = c.position().y;
  g.run(c, 3, { throttle: 1, steer: 1 }, () => {
    side = Math.max(side, slide(c));
    slowest = Math.min(slowest, flat(c) * 3.6);
  });
  g.run(c, 20, { throttle: 1 });
  const height = Math.abs(c.position().y - y);
  const p = { ...c.position() };
  const stop = g.run(c, 30, {}, () => flat(c) < 1);
  const metres = Math.hypot(c.position().x - p.x, c.position().z - p.z);
  const o = { to100, top, side, slowest, stop, metres, height };
  console.log(agile ? 'agile' : 'plain', Object.entries(o).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', '));
  return o;
}

describe('helicopter, agile', () => {
  it('pulls away, follows its nose, stops sooner, keeps its height', () => {
    figures(false);
    const o = figures(true);
    expect(o.to100).toBeLessThan(4.8);
    expect(o.top).toBeGreaterThan(180);
    expect(o.top).toBeLessThan(200);
    expect(o.side).toBeLessThan(12);
    expect(o.metres).toBeLessThan(155);
    expect(o.height).toBeLessThan(2);
  });

  it('hovers on the spot, and flies backwards slower than forwards', () => {
    const g = new Ground();
    const c = make(g, true);
    const p = { ...c.position() };
    g.run(c, 10, {});
    expect(Math.hypot(c.position().x - p.x, c.position().z - p.z)).toBeLessThan(0.5);
    g.run(c, 15, { throttle: -1 });
    expect(kmh(c)).toBeLessThan(-55);
    expect(kmh(c)).toBeGreaterThan(-80);
    let up = 1;
    g.run(c, 6, { throttle: 1 }, () => void (up = Math.min(up, c.upY())));
    expect(up).toBeGreaterThan(0.8);
  });

  it('stops at the edge of the area and before missing squares, straight on', () => {
    const g = new Ground([], { x0: -700, x1: 700, z0: -700, z1: 700 });
    const c = make(g, true);
    let out = 0;
    g.run(c, 40, { throttle: 1 }, () => void (out = Math.max(out, -c.position().z)));
    const h = new Ground();
    const d = make(h, true);
    d.builtAt = (_x, z) => z > -1500;
    let least = 9999;
    h.run(d, 60, { throttle: 1 }, () => void (least = Math.min(least, d.position().z + 1500)));
    console.log(`edge: farthest out ${out.toFixed(0)} of 700, nearest to a missing square ${least.toFixed(0)} m`);
    expect(out).toBeGreaterThan(600);
    expect(out).toBeLessThan(700);
    expect(least).toBeGreaterThan(20);
  });

  it('flies along the edge at full speed and turns into it', () => {
    for (const beside of [120, 200, 300]) {
      const g = new Ground([], { x0: -5000, x1: 1000, z0: -6000, z1: 6000 });
      const h = new Ground();
      const c = make(g, true, 60, 1000 - beside, 4000);
      const d = make(h, true, 60, 1000 - beside, 4000);
      d.builtAt = (x) => x < 1000;
      const nearest = [0, 0];
      for (const [i, [w, q]] of ([[g, c], [h, d]] as const).entries()) {
        w.run(q, 15, { throttle: 1 });
        expect(kmh(q), `beside ${beside}, ${i}`).toBeGreaterThan(150);
        w.run(q, 40, () => ({ throttle: 1, steer: q.heading() > -Math.PI / 2 ? -1 : 0 }), () => void (nearest[i] = Math.max(nearest[i]!, q.position().x)));
      }
      console.log(`edge turning in from ${beside} m: area ${(1000 - nearest[0]!).toFixed(0)} m left, missing square ${(1000 - nearest[1]!).toFixed(0)} m left`);
      expect(nearest[0]).toBeLessThan(1000);
      expect(nearest[1]).toBeLessThan(1000);
    }
  });

  it('comes down on a roof out of full speed, bounces off a wall in one piece, and lands with a dead engine', () => {
    const g = new Ground();
    g.block(0, 10, -900, 12, 10, 12);
    const c = make(g, true, 40);
    g.run(c, 60, { throttle: 1 }, () => c.position().z < -900 + 150);
    g.run(c, 20, () => ({ throttle: Math.max(-1, Math.min(1, (900 + c.position().z) / 120)) }), () => Math.abs(c.position().z + 900) < 4 && flat(c) < 1);
    g.run(c, 40, { rise: -1 }, () => c.landed());
    expect(c.landed()).toBe(true);
    expect(c.position().y).toBeGreaterThan(20);
    expect(c.hardLandings).toBe(0);

    const w = new Ground();
    w.block(0, 30, -500, 60, 30, 2);
    const d = make(w, true, 25);
    let far = 0;
    w.run(d, 15, { throttle: 1 }, () => void (far = Math.min(far, d.position().z)));
    expect(far).toBeGreaterThan(-500);
    expect(d.damage?.front ?? 0).toBeGreaterThan(30);
    d.damage = { front: 100, rear: 0, left: 0, right: 0 };
    w.run(d, 60, {}, () => d.landed());
    expect(d.landed()).toBe(true);
  });

  it('off, or in the hard mode, it flies as before', () => {
    const track = (set: (c: Helicopter) => void): number[] => {
      const g = new Ground();
      const c = make(g, false);
      set(c);
      g.run(c, 6, { throttle: 1, steer: 0.3 });
      const p = c.position();
      return [p.x, p.y, p.z];
    };
    const hard = track((c) => (c.hard = true));
    expect(track((c) => ((c.hard = true), (c.agile = true)))).toEqual(hard);
    expect(FLIGHT.ceiling).toBe(400);
  });
});
