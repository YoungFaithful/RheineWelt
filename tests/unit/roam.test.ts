// The buses of the city's lines near the player: there soon, on a way that grows as roads are read, gone behind him.
// Runs on the small town; WORLD=<larger world> AT=x,z looks somewhere else.
import { describe, expect, it } from 'vitest';
import { BUS, Bus } from '../../src/traffic/bus';
import cityData from '@region/content/traffic/city-lines.json';
import { KINDS } from '../../src/traffic/kinds';
import { Lanes } from '../../src/traffic/lanes';
import { CityBuses } from '../../src/traffic/roam';
import { TrafficSim, type Surroundings } from '../../src/traffic/sim';
import { loadTown } from './town';

const town = loadTown();
const { bounds: b } = town.world.manifest;

function city(known: (x: number, z: number) => boolean, sees: Surroundings['sees'] = () => false) {
  const lanes = new Lanes(town.net, b);
  const sim = new TrafficSim(lanes, KINDS, town.standAt);
  const env: Surroundings = { x: 0, z: 0, budget: 0, people: [], bodies: [], sees };
  const buses = new CityBuses({
    lines: cityData.lines, lanes, tracks: [], known: (x, z) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && known(x, z), quiet: () => false,
    put: (way, from) => {
      const v = new Bus(BUS, way.path, way.service, from);
      v.place(0, town.standAt);
      if (sim.vehicles.some((k) => Math.hypot(k.x - v.x, k.z - v.z) < 30)) return null;
      sim.enter(v);
      return v;
    },
    onto: (bus, way) => {
      Object.assign(bus, { path: way.path, hint: 0 });
      const next = bus.s + bus.nose + 1;
      bus.service!.stops = way.service.stops.filter((q) => q.s > next);
    },
    has: (bus) => sim.vehicles.includes(bus),
    leave: (bus) => sim.leave(bus),
  });
  const run = (seconds: number, each: () => void = () => {}, fresh = false): void => {
    for (let i = 0; i < seconds * 30; i++) {
      buses.update(1 / 30, env, fresh && !i);
      sim.step(1 / 30, env);
      each();
    }
  };
  return { sim, env, buses, run };
}
const [x, z] = (process.env.AT ?? '480,-900').split(',').map(Number) as [number, number];

describe('buses of the city near the player', () => {
  it('at once after a jump, and within 20 s when nothing may appear in the picture', () => {
    for (const fresh of [true, false]) {
      const c = city(() => true, (px, pz) => Math.hypot(px - x, pz - z) < 120);
      Object.assign(c.env, { x, z });
      c.run(fresh ? 0.1 : 20, () => {}, fresh);
      const far = c.sim.vehicles.map((v) => Math.hypot(v.x - x, v.z - z));
      expect(far.length).toBeGreaterThan(0);
      expect(far.length).toBeLessThanOrEqual(6);
      expect(Math.min(...far)).toBeLessThan(400);
    }
  });

  it('its way grows as roads are read, and the bus does not jump', () => {
    let reach = 260;
    const c = city((px, pz) => Math.hypot(px - x, pz - z) < reach);
    Object.assign(c.env, { x, z });
    const last = new Map<number, { x: number; z: number; path: unknown }>();
    let [grown, leap, went] = [0, 0, 0];
    c.run(200, () => {
      reach = Math.min(2000, reach + 0.1);
      for (const v of c.sim.vehicles) {
        const p = last.get(v.id);
        if (p) {
          const d = Math.hypot(v.x - p.x, v.z - p.z);
          leap = Math.max(leap, d - v.v / 30);
          went += d;
          if (p.path !== v.path) grown++;
        }
        last.set(v.id, { x: v.x, z: v.z, path: v.path });
      }
    }, true);
    expect(grown).toBeGreaterThan(0);
    expect(leap, 'metres in one step beside its speed').toBeLessThan(0.15);
    expect(went).toBeGreaterThan(300);
  });

  it('is taken away when the player is far', () => {
    const c = city(() => true);
    Object.assign(c.env, { x, z });
    c.run(1, () => {}, true);
    expect(c.buses.runs.length).toBeGreaterThan(0);
    Object.assign(c.env, { x: x + 3000 });
    c.run(1);
    expect(c.buses.runs.length + c.sim.vehicles.length).toBe(0);
  });
});
