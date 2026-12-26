// The street above a tunnel is another storey: it neither lifts who is in the tunnel nor takes the height of who is on top.
import { beforeAll, expect, it } from 'vitest';
import type { GroundAt, RailLine, RoadLine } from '../../src/core/types';
import { Car, isLevelGround } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import { RaisedGround } from '../../src/world/raised';
import { railBarriers } from '../../src/world/roads';

// A flat floor at 0 and, over the northern half (z < 0), a street at 4 m, solid from both sides.
const LID = 4;
const slab = { vertices: new Float32Array([-60, LID, 0, 60, LID, 0, 60, LID, -90, -60, LID, -90]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
const raised = new RaisedGround();
raised.add(slab);
const standAt: GroundAt = (x, z, from = Infinity) => Math.max(0, raised.topAt(x, z, from + 2) ?? 0);
const bounds = { x0: -100, x1: 100, z0: -100, z1: 100 };
let physics: Physics;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  const samples = 101;
  physics.addTile({ id: 't', x0: -100, z0: -100, size: 200, samples, heights: new Float32Array(samples * samples), buildingVertices: null, buildingIndices: null, streetVertices: slab.vertices, streetIndices: slab.indices });
  physics.setBounds(bounds, 30, 50);
  physics.step();
});

it('answers with the topmost street, or with the one of the storey asked from', () => {
  expect([standAt(0, -20), standAt(0, -20, 0), standAt(0, -20, 4.1), standAt(0, 20)]).toEqual([LID, 0, LID, 0]);
  expect(isLevelGround(standAt, 0, -1)).toBe(false);
  expect(isLevelGround(standAt, 0, -1, 0)).toBe(true);
});

it('a walker goes through the mouth and stays on the floor', () => {
  const w = new Walker(physics, standAt, () => bounds, 10, 10, 0);
  let top = 0;
  for (let t = 0; t < 8; t += FIXED_DT) {
    w.fixedUpdate({ x: 0, z: -1, run: true, jump: false }, FIXED_DT);
    physics.step();
    top = Math.max(top, w.curr.y);
  }
  expect(w.curr.z).toBeLessThan(-15);
  expect(top).toBeLessThan(0.2);
  w.recover();
  expect(w.curr.y).toBeLessThan(0.2);
  w.place(10, -30);
  expect(w.curr.y).toBeCloseTo(LID, 1);
});

it('a car drives through the mouth without being set back', () => {
  const car = new Car(physics, standAt, 0, 20, 0);
  let top = 0;
  for (let t = 0; t < 7; t += FIXED_DT) {
    car.fixedUpdate({ throttle: 0.5, steer: 0, handbrake: false }, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    top = Math.max(top, car.position().y);
  }
  expect(car.position().z).toBeLessThan(-10);
  expect(car.recoveries).toBe(0);
  expect(top).toBeLessThan(1.5);
});

it('a track over a road tunnel gets no barrier there, the rest of it does', () => {
  const rail = { id: 'r', class: 'rail', line: [-100, 0, 100, 0] } as unknown as RailLine;
  const road = { id: 'w', class: 'primary', width: 8, line: [0, -80, 0, 80] };
  const reach = (roads: unknown[]): number[] => railBarriers([rail], roads as RoadLine[]).flat().map(([x]) => Math.abs(x));
  expect(Math.min(...reach([{ ...road, tunnel: true, layer: -1 }]))).toBeGreaterThan(6);
  expect(reach([{ ...road, tunnel: true, layer: -1 }]).filter((x) => x > 90).length).toBeGreaterThan(0);
  expect(railBarriers([rail], [{ ...road, layer: -1 }] as unknown as RoadLine[])).toHaveLength(1);
});
