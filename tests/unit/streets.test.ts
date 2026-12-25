// Car and walker on the real streets: kerbs, pavements, grip.
// Needs a world baked with --roads; the committed fixture has none.
import { beforeAll, describe, expect, it } from 'vitest';
import { Car, CAR, yawQuat } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import type { GroundAt } from '../../src/core/types';
import { shoreGeometry } from '../../src/world/streets';
import { loadWorld, rng } from './helpers';

const world = loadWorld();
const { edges, standAt } = world;
const groundAt = world.field.groundAt;
let physics: Physics;
/** The same area without pavements, for comparison. */
let bareGround: Physics;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 50);
  physics.step();
  bareGround = new Physics();
  for (const { streetVertices: _v, streetIndices: _i, ...t } of world.tiles) bareGround.addTile(t);
  bareGround.step();
});

interface Place {
  x: number;
  z: number;
  /** Unit vector from the road onto the pavement, square to the kerb. */
  nx: number;
  nz: number;
  name: string;
}

/** Level ground and nothing solid for a car driving from `from` to `to` metres along a direction through the place. */
function clearWay(p: Place, dx: number, dz: number, from: number, to: number): boolean {
  const turn = yawQuat(Math.atan2(-dx, -dz));
  for (let d = from; d <= to; d += 1) {
    const [x, z] = [p.x + dx * d, p.z + dz * d];
    const g = groundAt(x, z);
    if (g === null || Math.abs(g - groundAt(p.x, p.z)!) > 0.5 || !physics.boxFits(x, g + 0.95, z, { x: 1.1, y: 0.45, z: 2.2 }, turn)) return false;
  }
  return true;
}

/** Full-height kerbs spread over the area, those that `fits` accepts. */
function kerbPlaces(count: number, onPavement = 2, fits: (p: Place, n: number) => boolean = () => true): Place[] {
  const all: Place[] = [];
  for (const k of edges.kerbs) {
    if (k.behind !== 'pavement') continue;
    for (let i = 0; i + 1 < k.top.length; i++) {
      const [ax, az, bx, bz] = k.line.slice(i * 2, i * 2 + 4) as [number, number, number, number];
      const len = Math.hypot(bx - ax, bz - az);
      if (k.top[i]! < 0.115 || k.top[i + 1]! < 0.115 || k.depth[i]! < onPavement || k.depth[i + 1]! < onPavement || len < 0.5) continue;
      const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
      const [nx, nz] = [-(bz - az) / len, (bx - ax) / len]; // right of the line
      all.push({ x, z, nx, nz, name: k.name ?? k.id });
    }
  }
  const r = rng(7);
  const out: Place[] = [];
  for (let tries = 0; out.length < count && tries < 5000; tries++) {
    const p = all[Math.floor(r() * all.length)]!;
    if (fits(p, out.length)) out.push(p);
  }
  expect(out.length).toBe(count);
  return out;
}

describe.skipIf(!edges.kerbs.length)('real streets', () => {
  it('the pavement lies to the right of a kerb line and is about 12 cm high', () => {
    for (const p of kerbPlaces(40)) {
      const rise = standAt(p.x + p.nx * 0.3, p.z + p.nz * 0.3)! - groundAt(p.x + p.nx * 0.3, p.z + p.nz * 0.3)!;
      expect(rise).toBeGreaterThan(0.05);
      expect(rise).toBeLessThan(0.2);
      expect(standAt(p.x - p.nx * 0.4, p.z - p.nz * 0.4)! - groundAt(p.x - p.nx * 0.4, p.z - p.nz * 0.4)!).toBeLessThan(0.03);
    }
  });

  /** Drives the car across a kerb; heights are measured from what it stands on in that physics world. */
  function cross(ph: Physics, stand: GroundAt, p: Place, [dx, dz]: [number, number], back: number, speed: number): { up: number; hop: number; turned: number; went: number; recoveries: number } {
    const heading = Math.atan2(-dx, -dz);
    const car = new Car(ph, stand, p.x - dx * back, p.z - dz * back, heading);
    const out = { up: 1, hop: 0, turned: 0, went: 0, recoveries: 0 };
    const run = (seconds: number, throttle: number, each?: () => void): void => {
      for (let f = 0; f < seconds / FIXED_DT; f++) {
        car.fixedUpdate({ throttle, steer: 0, handbrake: false }, FIXED_DT);
        ph.step();
        car.afterStep(FIXED_DT);
        each?.();
      }
    };
    run(0.6, 0);
    const from = { ...car.position() };
    car.body.setLinvel({ x: dx * speed, y: 0, z: dz * speed }, true);
    run(1.6, 0.6, () => {
      const c = car.position();
      out.up = Math.min(out.up, car.upY());
      out.hop = Math.max(out.hop, c.y - (stand(c.x, c.z) ?? c.y) - CAR.rideHeight);
    });
    const h = car.heading() - heading;
    out.turned = (Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) * 180) / Math.PI;
    out.went = Math.hypot(car.position().x - from.x, car.position().z - from.z);
    out.recoveries = car.recoveries;
    ph.world.removeVehicleController(car.vehicle);
    ph.world.removeRigidBody(car.body);
    return out;
  }

  for (const kmh of [30, 50]) {
    for (const angle of [15, 45, 90]) {
      it(`car crosses kerbs at ${kmh} km/h and ${angle} degrees without rolling over`, () => {
        const back = angle === 15 ? 6 : 4;
        const way = (p: Place, n: number): [number, number] => {
          const side = n % 2 === 0 ? 1 : -1; // onto the pavement, then off it
          const along = n % 4 < 2 ? 1 : -1;
          const a = (angle * Math.PI) / 180; // away from the kerb line
          return [p.nx * side * Math.sin(a) + p.nz * along * Math.cos(a), p.nz * side * Math.sin(a) - p.nx * along * Math.cos(a)];
        };
        const most = { tilt: 0, hop: 0, turned: 0 };
        for (const [n, p] of kerbPlaces(16, 1.6, (q, k) => clearWay(q, ...way(q, k), -back - 1, kmh * 0.5)).entries()) {
          const kerb = cross(physics, standAt, p, way(p, n), back, kmh / 3.6);
          const bare = cross(bareGround, groundAt, p, way(p, n), back, kmh / 3.6); // the same drive without the kerb
          const at = `${p.name} ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: ${JSON.stringify({ kerb, bare })}`;
          expect(kerb.recoveries, at).toBe(0);
          expect(kerb.up, at).toBeGreaterThan(0.85);
          expect(kerb.went, at).toBeGreaterThan(bare.went * 0.85);
          expect(kerb.hop, at).toBeLessThan(bare.hop + 0.35);
          expect(kerb.turned, at).toBeLessThan(bare.turned + 12);
          most.tilt = Math.max(most.tilt, (Math.acos(kerb.up) * 180) / Math.PI);
          most.hop = Math.max(most.hop, kerb.hop - bare.hop);
          most.turned = Math.max(most.turned, kerb.turned - bare.turned);
        }
        console.log(`kerb ${kmh} km/h, ${angle}°: tilts at most ${most.tilt.toFixed(0)}°, hops ${most.hop.toFixed(2)} m and turns ${most.turned.toFixed(0)}° more than without the kerb`);
      });
    }
  }

  it('car standing half on a kerb drives off, forwards and backwards', () => {
    let least = Infinity;
    for (const p of kerbPlaces(12, 1.6, (q) => clearWay(q, q.nx, q.nz, -8, 8))) {
      for (const throttle of [1, -1]) {
        for (const offset of [-1.3, -0.6, 0, 0.6, 1.3]) { // an axle, or neither, on the kerb
          const car = new Car(physics, standAt, p.x + p.nx * offset, p.z + p.nz * offset, Math.atan2(-p.nx, -p.nz));
          for (let f = 0; f < 200; f++) {
            car.fixedUpdate(f < 50 ? null : { throttle, steer: 0, handbrake: false }, FIXED_DT);
            physics.step();
            car.afterStep(FIXED_DT);
          }
          const went = ((car.position().x - p.x) * p.nx + (car.position().z - p.z) * p.nz - offset) * throttle;
          least = Math.min(least, went);
          expect(went, `${p.name} ${p.x.toFixed(0)}, ${p.z.toFixed(0)} offset ${offset} throttle ${throttle}`).toBeGreaterThan(2);
          physics.world.removeVehicleController(car.vehicle);
          physics.world.removeRigidBody(car.body);
        }
      }
    }
    console.log(`from a stand on a kerb: at least ${least.toFixed(1)} m in 2.5 s`);
  });

  it('walker steps up and down kerbs without snagging', () => {
    let slowest = Infinity;
    let sunk = 0;
    for (const p of kerbPlaces(60, 1.6, (q) => clearWay(q, q.nx, q.nz, -3, 3))) {
      for (const side of [1, -1]) {
        const start = -1.5 * side;
        const w = new Walker(physics, standAt, () => world.manifest.bounds, p.x + p.nx * start, p.z + p.nz * start, 0);
        const from = { ...w.curr };
        for (let f = 0; f < 0.8 / FIXED_DT; f++) {
          w.fixedUpdate({ x: p.nx * side, z: p.nz * side, run: false, jump: false }, FIXED_DT);
          physics.step();
          sunk = Math.max(sunk, Math.abs(w.curr.y - standAt(w.curr.x, w.curr.z)!));
        }
        slowest = Math.min(slowest, (w.curr.x - from.x) * p.nx * side + (w.curr.z - from.z) * p.nz * side);
        expect(w.grounded).toBe(true);
        physics.world.removeRigidBody(w.body);
      }
    }
    console.log(`walker over kerbs: at least ${slowest.toFixed(2)} m in 0.8 s, feet at most ${sunk.toFixed(3)} m off the surface`);
    expect(slowest).toBeGreaterThan(2.2); // 4 m/s less the start: nobody was held up
    expect(sunk).toBeLessThan(0.2); // the round foot of the capsule climbs the edge a little early
  });

  it('a slow walk along the gutter and along the kerb edge does not get stuck', () => {
    for (const p of kerbPlaces(12)) {
      for (const off of [-0.15, 0.1]) {
        const w = new Walker(physics, standAt, () => world.manifest.bounds, p.x + p.nx * off, p.z + p.nz * off, 0);
        const from = { ...w.curr };
        for (let f = 0; f < 1 / FIXED_DT; f++) {
          w.fixedUpdate({ x: p.nz * 0.5, z: -p.nx * 0.5, run: false, jump: false }, FIXED_DT);
          physics.step();
        }
        expect(Math.hypot(w.curr.x - from.x, w.curr.z - from.z)).toBeGreaterThan(1.4);
        physics.world.removeRigidBody(w.body);
      }
    }
  });
});

describe('shore strip', () => {
  it('lies along the shore, faces up and leaves out the cut at the tile border', () => {
    for (const ring of [[2, 2, 2, 12, 12, 12, 12, 2], [2, 2, 12, 2, 12, 12, 2, 12], [0, 2, 0, 12, 12, 12, 12, 2]]) {
      const g = shoreGeometry([{ id: 'w', kind: 'water', rings: [ring] }], () => 0, { x0: 0, z0: 0, size: 500 })!;
      const p = g.getAttribute('position');
      const m = g.getAttribute('uv1');
      let area = 0;
      for (let k = 0; k < g.index!.count; k += 3) {
        const [a, b, c] = [g.index!.getX(k), g.index!.getX(k + 1), g.index!.getX(k + 2)];
        const y = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
        area += y / 2;
      }
      expect(area).toBeGreaterThan(ring[0] === 0 ? 45 : 60); // 1.75 m wide, three or four sides of 10 m
      // the wet, dark side is the water side: the corners farthest out are dry
      for (let i = 0; i < p.count; i++) if (p.getX(i) > 12.5) expect(m.getX(i)).toBeLessThan(0.2);
    }
  });
});

describe('grip', () => {
  /** Full lock at 50 km/h without the handbrake (with it the tail comes round on any ground): how far the car's nose turns away from its path. */
  function slide(grip: number): { slip: number; stop: number } {
    const car = new Car(physics, groundAt, 215, -893, -Math.PI / 2);
    car.gripAt = () => grip;
    const run = (seconds: number, c: Parameters<Car['fixedUpdate']>[0], each?: () => void): void => {
      for (let f = 0; f < seconds / FIXED_DT; f++) {
        car.fixedUpdate(c, FIXED_DT);
        physics.step();
        car.afterStep(FIXED_DT);
        each?.();
      }
    };
    run(0.5, null);
    car.body.setLinvel({ x: 13.9, y: 0, z: 0 }, true);
    let slip = 0;
    run(1.5, { throttle: 0, steer: 1, handbrake: false }, () => {
      const v = car.body.linvel();
      const f = car.forward();
      if (car.speed() > 2) slip = Math.max(slip, Math.abs(Math.atan2(v.x * f.z - v.z * f.x, v.x * f.x + v.z * f.z)));
    });
    physics.world.removeVehicleController(car.vehicle);
    physics.world.removeRigidBody(car.body);

    const b = new Car(physics, groundAt, 215, -893, -Math.PI / 2);
    b.gripAt = () => grip;
    for (let f = 0; f < 30; f++) { b.fixedUpdate(null, FIXED_DT); physics.step(); b.afterStep(FIXED_DT); }
    b.body.setLinvel({ x: 13.9, y: 0, z: 0 }, true);
    const x0 = b.position().x;
    for (let f = 0; f < 600 && b.speed() > 0.3; f++) { b.fixedUpdate({ throttle: 0, steer: 0, handbrake: true }, FIXED_DT); physics.step(); b.afterStep(FIXED_DT); }
    const stop = b.position().x - x0;
    physics.world.removeVehicleController(b.vehicle);
    physics.world.removeRigidBody(b.body);
    return { slip: (slip * 180) / Math.PI, stop };
  }

  it('gravel and grass are clearly more slippery than asphalt', () => {
    const [asphalt, gravel, grass] = [slide(1), slide(0.7), slide(0.6)];
    console.log('grip', JSON.stringify({ asphalt, gravel, grass }));
    expect(gravel.slip).toBeGreaterThan(asphalt.slip + 15); // degrees the tail swings out
    expect(grass.slip).toBeGreaterThan(gravel.slip);
    expect(gravel.stop).toBeGreaterThan(asphalt.stop * 1.2); // metres to stop with the handbrake
  });
});
