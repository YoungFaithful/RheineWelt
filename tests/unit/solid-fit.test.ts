// The solid bodies of other people's vehicles against what is drawn: nobody may crash into the air.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PushedCars, carBody } from '../../src/crash/pushed';
import { Sense, type Blow } from '../../src/crash/sense';
import { createBody } from '../../src/player/body';
import { Car } from '../../src/player/car';
import { Knocks } from '../../src/player/knock';
import { FIXED_DT, G_OBJECT, Physics, RAPIER, initPhysics, objectCollider, prism } from '../../src/player/physics';
import { yields } from '../../src/crash/gives';
import type { ObjectCollision, TileCollision } from '../../src/core/types';
import { TrafficBodies } from '../../src/traffic/bodies';
import { BUS } from '../../src/traffic/bus';
import { KINDS } from '../../src/traffic/kinds';
import { outlineOf } from '../../src/traffic/outline';
import { Vehicle, type Kind, type TrafficSim } from '../../src/traffic/sim';
import type { PartId } from '../../src/traffic/stock/parts';
import { busShapes } from '../../src/traffic/stock/buses';
import { tramShapes } from '../../src/traffic/stock/trams';
import type { SHAPES } from '../../src/traffic/stock/view';
import { carShape, type CarCatalogue } from '../../src/world/dressing/catalogue';
import { BAND, ROUND, pointsOf, reach } from '../../tools/assets/street/outlines';

const DIR = 'public/models/vehicles';
const cars = JSON.parse(readFileSync(`${DIR}/parked.json`, 'utf8')) as CarCatalogue;
/** Metres a solid may stand out over the drawn body, on any side and round the corners. */
const OUT = 0.05;

type P2 = [number, number];
/** The body between sill and mirrors, from above. */
const plan = (points: readonly number[][], band: readonly number[] = BAND): P2[] => points.filter((p) => p[1]! > band[0]! && p[1]! < band[1]!).map((p) => [p[0]!, p[2]!]);
const pairs = (v: readonly number[]): P2[] => Array.from({ length: v.length / 2 }, (_, i) => [v[2 * i]!, v[2 * i + 1]!]);
/** Outline of a solid as the physics has it, from its pivot. */
function solidPlan(c: RAPIER.Collider, x = 0, z = 0): P2[] {
  const at = c.translation();
  const box = c.halfExtents();
  if (box) return [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => [at.x - x + a! * box.x, at.z - z + b! * box.z]);
  const v = c.vertices();
  return Array.from({ length: v.length / 3 }, (_, i) => [at.x - x + v[3 * i]!, at.z - z + v[3 * i + 2]!]);
}
const out = (solid: P2[], drawn: P2[]): number => Math.max(...ROUND.map((d) => reach(solid, d) - reach(drawn, d)));

beforeAll(initPhysics);

const still = (kind: Kind, x: number, z: number, heading = 0, id = 1): Vehicle & { v: number } =>
  Object.assign(Object.create(Vehicle.prototype) as Vehicle, { id, kind, x, y: 0, z, heading, v: 0, pitch: 0, colour: '#808080', loose: false, fallen: false, hidden: false, shock: 0 });

describe('no solid stands out over what is drawn', () => {
  const parked = pointsOf(`${DIR}/parked.glb`);
  const world = (): Physics => new Physics();

  it('parked cars, fast and come loose', () => {
    const { world: w } = world();
    for (const [id, m] of Object.entries(cars.models)) {
      const drawn = plan([...parked].filter(([n]) => n.startsWith(`${id}.near.`)).flatMap(([, p]) => p));
      const o: ObjectCollision = { id, model: id, x: 0, y: 0, z: 0, rotation: 0, shape: carShape(m, id), knock: 'solid', mass: 1 };
      for (const q of [o, carBody(o)]) {
        const solid = solidPlan(w.createCollider(objectCollider(q, q)));
        expect(out(solid, drawn), id).toBeLessThan(OUT);
        expect(out(drawn, solid), `${id}: no hole either`).toBeLessThan(OUT);
      }
    }
  });

  it('cars and buses of the traffic', () => {
    for (const kind of [...KINDS, BUS]) {
      const physics = world();
      const v = still(kind, 0, 0);
      const boxes = kind === BUS ? [{ ...v.body(), x: 0, z: 0, y: 0, height: kind.height, solid: true, model: 'bus' }] : null;
      if (boxes) v.boxes = () => boxes;
      const bodies = new TrafficBodies(physics);
      bodies.update({ vehicles: [v] } as unknown as TrafficSim, { x: 0, z: 0 }, null, FIXED_DT);
      const drawn = kind === BUS ? partPlan('bus') : plan([...pointsOf(`${DIR}/${kind.id}.near.glb`).values()].flat());
      const solid = solidPlan(bodies.solid(v)!);
      expect(out(solid, drawn), kind.id).toBeLessThan(OUT);
      expect(out(drawn, solid), `${kind.id}: no hole either`).toBeLessThan(OUT);
    }
  });

  it('every piece of the long bus and of the trams', () => {
    const { world: w } = world();
    for (const id of Object.keys({ ...busShapes, ...tramShapes }) as PartId[]) {
      const outline = outlineOf(id);
      // the middle of the old tram reaches into its neighbours in the picture; between them it is a box
      if (id === 'old_middle') expect(outline).toBeNull();
      else {
        expect(out(solidPlan(w.createCollider(prism(outline!, 1, 0, 0))), partPlan(id)), id).toBeLessThan(OUT);
        expect(out(partPlan(id), pairs(outline!)), `${id}: no hole either`).toBeLessThan(OUT);
      }
    }
  });

  function partPlan(id: PartId): P2[] {
    return plan(Object.values(({ ...busShapes, ...tramShapes } as Partial<typeof SHAPES>)[id]!()).flatMap((g) => {
      const a = g!.getAttribute('position');
      return Array.from({ length: a.count }, (_, i) => [a.getX(i), a.getY(i), a.getZ(i)]);
    }), [0.2, 1.2]);
  }
});

/** A flat field, the player's car at 0,100 going north, and one vehicle of the traffic. */
function meeting(v: Vehicle | null, objects: ObjectCollision[] = []) {
  const tile: TileCollision = { id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null, objects };
  const physics = new Physics();
  physics.addTile(tile);
  const blows: Blow[] = [];
  const sense = new Sense(physics, (b) => blows.push(b));
  const knocks = new Knocks(physics, () => {});
  knocks.heavy = (o, c, speed) => yields(o, c.mass(), speed);
  knocks.shaped = (o) => (o.model?.startsWith('car_') ? carBody(o) : null);
  knocks.fell = (o, body, speed) => sense.note('car', o.mass, speed, body.mass());
  physics.onStep = knocks;
  const car = new Car(physics, () => 0, 0, 100, 0);
  const bodies = new TrafficBodies(physics);
  const hit = vi.fn();
  const sim = { vehicles: v ? [v] : [], hit } as unknown as TrafficSim;
  const pushed = new PushedCars({ scene: { add() {} }, models: { vehicleLevels: async () => null }, world: { dressing: null, roadLiftAt: () => 0 }, dents: { show() {} }, knocks, traffic: () => ({ sim, bodies }), note: sense.note.bind(sense), sound() {} } as unknown as ConstructorParameters<typeof PushedCars>[0]);
  /** One picture of `steps` physics steps, in the order of src/main.ts. */
  const picture = (steps: number): void => {
    for (let i = 0; i < steps; i++) {
      car.fixedUpdate({ throttle: 0, steer: 0, handbrake: false }, FIXED_DT);
      sense.before(car, true);
      pushed.before(car);
      physics.step();
      sense.after(car);
      car.afterStep(FIXED_DT);
    }
    if (v && !v.loose) {
      v.x -= Math.sin(v.heading) * v.v * steps * FIXED_DT;
      v.z -= Math.cos(v.heading) * v.v * steps * FIXED_DT;
    }
    const p = car.position();
    bodies.update(sim, p, { x: p.x, z: p.z, heading: car.heading(), halfLength: car.frame.half.z, halfWidth: car.frame.half.x, speed: car.forwardSpeed() }, steps * FIXED_DT);
  };
  for (let i = 0; i < 60; i++) {
    car.fixedUpdate({ throttle: 0, steer: 0, handbrake: false }, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
  }
  blows.length = 0;
  return { physics, car, bodies, blows, hit, picture, go: (speed: number) => car.body.setLinvel({ x: 0, y: 0, z: -speed }, true) };
}

describe('passing close by', () => {
  it.each(KINDS.map((k) => [k.id, k] as const))('%s: coming the other way with 15 cm between is no crash, 15 cm too near is one', (_, kind) => {
    const half = Math.max(...pairs(outlineOf(kind.id)!).map(([x]) => x));
    for (const [gap, crash] of [[0.15, false], [-0.15, true]] as const) {
      const v = still(kind, 0.9 + half + gap, 60, Math.PI);
      const g = meeting(v);
      v.v = 14;
      g.go(14);
      for (let i = 0; i < 150; i++) g.picture(1);
      expect([g.blows.length > 0, v.loose || g.hit.mock.calls.length > 0], `${gap}`).toEqual([crash, crash]);
    }
  });

  it('a parked car: 5 cm beside it is no crash, 10 cm into it is one', () => {
    for (const [gap, crash] of [[0.05, false], [-0.1, true]] as const) {
      const shape = carShape(cars.models.car_estate_a!, 'car_estate_a');
      const g = meeting(null, [{ id: 'p', model: 'car_estate_a', x: 0.9 + 0.944 + gap, y: 0, z: 80, rotation: 0, shape, knock: 'solid', mass: 1400 }]);
      g.go(14);
      for (let i = 0; i < 150; i++) g.picture(1);
      expect(g.blows.length > 0, `${gap}`).toBe(crash);
    }
  });
});

describe('the solid is where the vehicle is drawn', () => {
  it.each([1, 2, 4])('%i physics steps to a picture: never more than a few centimetres off at 14 m/s, and nothing is left behind', (steps) => {
    const v = still(KINDS[0]!, 5, 120, 0);
    const g = meeting(v);
    v.v = 14;
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      g.picture(steps);
      const c = g.bodies.solid(v)!.translation();
      if (i > 3) worst = Math.max(worst, Math.abs(c.z - v.body().z));
    }
    expect(worst).toBeLessThan(0.05);
    const count = (): number => {
      let n = 0;
      g.physics.world.forEachCollider((c) => void (n += (c.collisionGroups() >>> 16) & G_OBJECT ? 1 : 0));
      return n;
    };
    expect(count()).toBe(1);
    g.bodies.update({ vehicles: [], hit: vi.fn() } as unknown as TrafficSim, { x: 0, z: 100 }, null, FIXED_DT);
    expect(count()).toBe(0);
  });

  it('the boxes of rivals and patrol cars as well, at 30 m/s', () => {
    const physics = new Physics();
    const body = createBody(physics);
    let [z, worst] = [100, 0];
    for (let i = 0; i < 60; i++) {
      physics.step();
      z -= 30 * FIXED_DT;
      const at = [...bodiesOf(physics)][0];
      if (at && i > 3) worst = Math.max(worst, Math.abs(at.z - z));
      body.moveBox('street-1', { x: 0, y: 0.8, z, heading: 0, hx: 0.9, hy: 0.6, hz: 2.2 }, FIXED_DT);
    }
    expect(worst).toBeLessThan(0.05);
  });
});

function bodiesOf(physics: Physics): RAPIER.Vector[] {
  const out: RAPIER.Vector[] = [];
  physics.world.forEachRigidBody((b) => void out.push(b.translation()));
  return out;
}
