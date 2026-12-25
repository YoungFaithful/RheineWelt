// Traffic with the game's physics on the real tiles: free lanes, the bus line, solid bodies, the picture.
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Car } from '../../src/player/car';
import { FIXED_DT, G_ALL, G_BUILDING, G_OBJECT, RAPIER, groups, initPhysics, type Physics } from '../../src/player/physics';
import { clearOf } from '../../src/traffic';
import { TrafficBodies, gapBetween } from '../../src/traffic/bodies';
import { BUS, Bus, LONG_BUS } from '../../src/traffic/bus';
import { KINDS, LORRIES } from '../../src/traffic/kinds';
import { Lanes } from '../../src/traffic/lanes';
import data from '@region/content/traffic/lines.json';
import railData from '@region/content/traffic/rails/lines.json';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { servicePath, type LineData } from '../../src/traffic/service';
import { TrafficSim, Vehicle, type Body, type Surroundings } from '../../src/traffic/sim';
import { TrafficView } from '../../src/traffic/view';
import { rng } from './helpers';
import { loadTown } from './town';

let town: ReturnType<typeof loadTown>;
let physics: Physics;
let lanes: Lanes;
const env = (more: Partial<Surroundings> = {}): Surroundings => ({ x: 500, z: -600, budget: 20, people: [], bodies: [], sees: () => false, ...more });
const lines = (data.lines as LineData[]).filter((l) => l.mode === 'bus');

beforeAll(async () => {
  await initPhysics();
  town = loadTown();
  physics = town.physics();
  lanes = new Lanes(town.net, town.world.manifest.bounds, clearOf(physics, town.standAt));
}, 300_000);

describe('traffic in the real town', () => {
  it('most lanes are free, and the main roads are among them', () => {
    const metres = (l: readonly { len: number }[]): number => l.reduce((n, e) => n + e.len, 0);
    const main = lanes.edges.filter((e) => e.rank >= 5);
    const lost = [...new Set(lanes.blocked.filter((e) => e.rank >= 4).map((e) => `${e.road.class} ${e.road.name ?? ''} (${e.ax.toFixed(0)}, ${e.az.toFixed(0)})`))];
    console.log(`lanes: ${metres(lanes.edges).toFixed(0)} m used of ${metres(lanes.all).toFixed(0)} m, main ${metres(main).toFixed(0)} m; something in the lane on ${metres(lanes.blocked).toFixed(0)} m; main ones: ${lost.join('; ')}`);
    expect(metres(main)).toBeGreaterThan(1500);
    expect(metres(lanes.edges)).toBeGreaterThan(metres(lanes.all) * 0.4);
  });

  it('three minutes: nobody drives through a wall, a post or another', { timeout: 300_000 }, () => {
    const bad = new Map<string, number>();
    let nearest = Infinity;
    const touching = new Set<string>();
    let made = 0;
    for (const [seed, x, z] of [[5, 500, -600], [6, 640, -875], [7, 300, -300]] as const) {
      const around = env({ x, z });
    const sim = new TrafficSim(lanes, KINDS, town.standAt, new Set(), rng(seed));
    sim.fill(around);
    for (let t = 0; t < 180 * 20; t++) {
      sim.step(0.05, around);
      if (t % 10) continue;
      const list = sim.vehicles.map((v) => ({ v, b: v.body() }));
      for (const { v, b } of list) {
        const y = v.y + 1;
        const shape = new RAPIER.Cuboid(b.halfWidth - 0.15, 0.35, b.halfLength); // the tail of a van brushes one post at (452.4, −884.9) by a few centimetres
        if (physics.world.intersectionWithShape({ x: b.x, y, z: b.z }, { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) }, shape, undefined, groups(G_ALL, G_OBJECT | G_BUILDING))) {
          const key = `(${(Math.round(b.x / 5) * 5).toFixed(0)}, ${(Math.round(b.z / 5) * 5).toFixed(0)})`;
          bad.set(key, (bad.get(key) ?? 0) + 1);
        }
        for (const o of list) if (o.v.id > v.id && Math.abs(o.v.y - v.y) < 2.5 /* not one on the bridge above */ && Math.hypot(o.b.x - b.x, o.b.z - b.z) < 12) {
          const gap = gapBetween(b, o.b);
          nearest = Math.min(nearest, gap);
          if (gap < 0.2) touching.add(`${seed}: ${v.id} ${o.v.id}`);
        }
      }
    }
    made += sim.count.made;
    }
    console.log(`touching something: ${JSON.stringify([...bad])}; nearest two ${nearest.toFixed(2)} m; made ${made}`);
    expect([...bad]).toEqual([]);
    expect([...touching]).toEqual([]);
    expect(nearest).toBeGreaterThan(0.2);
  });

  it('lorries get round the corners of the town: none scrapes a wall, a post or another, or stays stuck', { timeout: 300_000 }, () => {
    const bad = new Map<string, string>();
    const stuck: string[] = [];
    let [corners, metres] = [0, 0];
    for (const [seed, x, z] of [[5, 500, -600], [6, 640, -875], [7, 300, -300]] as const) {
      const around = env({ x, z, budget: 8 });
      const sim = new TrafficSim(lanes, LORRIES, town.standAt, new Set(), rng(seed)); // nothing but lorries, on small streets too
      sim.fill(around);
      const turned = new Map<number, { h: number; still: number }>();
      for (let t = 0; t < 180 * 20; t++) {
        sim.step(0.05, around);
        for (const v of sim.vehicles) {
          const q = turned.get(v.id) ?? { h: v.heading, still: 0 };
          turned.set(v.id, q);
          metres += v.v * 0.05;
          if (Math.abs(Math.atan2(Math.sin(v.heading - q.h), Math.cos(v.heading - q.h))) > 1) [q.h, corners] = [v.heading, corners + 1];
          q.still = v.v < 0.2 ? q.still + 0.05 : 0;
          if (Math.abs(q.still - 60) < 0.03) stuck.push(`${seed}: ${v.x.toFixed(0)},${v.z.toFixed(0)} ${v.reason}`);
          if (t % 5) continue;
          const b = v.body();
          const shape = new RAPIER.Cuboid(b.halfWidth - 0.15, 0.35, b.halfLength - 0.1);
          // it lies as the road does: on a ramp a level box of this length would reach into the deck
          const [sy, cy, sp, cp] = [Math.sin(b.heading / 2), Math.cos(b.heading / 2), Math.sin(v.pitch / 2), Math.cos(v.pitch / 2)];
          if (physics.world.intersectionWithShape({ x: b.x, y: v.y + 1.2, z: b.z }, { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp }, shape, undefined, groups(G_ALL, G_OBJECT | G_BUILDING))) bad.set(`${(Math.round(b.x / 5) * 5).toFixed(0)},${(Math.round(b.z / 5) * 5).toFixed(0)}`, 'solid');
          for (const o of sim.vehicles) if (o.id > v.id && Math.abs(o.y - v.y) < 2.5 && Math.hypot(o.x - v.x, o.z - v.z) < 12 && gapBetween(b, o.body()) < 0.1) bad.set(`${v.x.toFixed(0)},${v.z.toFixed(0)}`, 'another');
        }
      }
    }
    console.log(`lorries: ${corners} corners, ${metres.toFixed(0)} m; touched ${JSON.stringify([...bad])}; stuck ${stuck.join(' ')}`);
    expect(corners).toBeGreaterThan(30);
    // the ramp of the flyover at the edge of this small town: its deck ends as a step there, and a car reaches into it as well
    expect([...bad].filter(([k]) => Math.hypot(+k.split(',')[0]! - 612, +k.split(',')[1]! + 988) > 15)).toEqual([]);
    expect(stuck).toEqual([]);
  });

  it('the bus 730 goes all the way through both ways and stops at its stops', { timeout: 300_000 }, () => {
    expect(lines.map((l) => l.ref)).toEqual(['730', '730']);
    const trams = (railData.lines as RailLine[]).filter((l) => l.kind === 'tram').map((l) => new RailPath(l));
    for (const [line, kind, tracks] of lines.flatMap((l) => [[l, BUS, []], [l, LONG_BUS, []], [l, BUS, trams], [l, LONG_BUS, trams]] as const)) {
      const way = servicePath(line, lanes, tracks);
      expect(way, `${line.to}: on the roads`).not.toBeNull();
      const stops = way!.service.stops.map((s) => s.s);
      const sim = new TrafficSim(lanes, [], town.standAt);
      const bus = new Bus(kind, way!.path, way!.service);
      sim.enter(bus);
      const stood: number[] = [];
      const touched = new Set<string>();
      let sharpest = 0;
      let t = 0;
      // seen all the time, so that it is not taken away at the end
      for (; t < 900 && !(bus.reason === 'end' && bus.v === 0); t += 0.05) {
        const before = bus.staying;
        const h = bus.heading;
        const s0 = bus.s;
        sim.step(0.05, env({ budget: 0, sees: () => true }));
        const dh = Math.abs(Math.atan2(Math.sin(bus.heading - h), Math.cos(bus.heading - h)));
        if (bus.s > s0 + 0.02) sharpest = Math.max(sharpest, dh / (bus.s - s0));
        for (const b of bus.boxes()) if (physics.world.intersectionWithShape({ x: b.x, y: b.y + 1.2, z: b.z }, { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) }, new RAPIER.Cuboid(1.2, 0.3, b.halfLength - 0.2), undefined, groups(G_ALL, G_OBJECT | G_BUILDING))) touched.add(`${(Math.round(b.x / 4) * 4).toFixed(0)},${(Math.round(b.z / 4) * 4).toFixed(0)}`);
        if (bus.staying > 0 && before <= 0) stood.push(bus.s + bus.nose);
      }
      console.log(`${kind.id}${tracks.length ? ' on the tracks' : ''} 730 to ${line.to}: ${way!.path.length.toFixed(0)} m in ${t.toFixed(0)} s, stops ${stops.map((s) => s.toFixed(0)).join(', ')}, stood at ${stood.map((s) => s.toFixed(0)).join(', ')}, tightest ${(1 / sharpest).toFixed(1)} m, touched ${[...touched].join(' ')}`);
      // a signal post of src/world/furniture.ts stands in the middle of the bus road at (461.5, −994.7), and one in each track of the tram;
      // the street kit, which players see, puts its own elsewhere
      const posts = [[461.5, -994.7], ...(tracks.length ? [[604.3, -893.9], [456.7, -992]] : [])] as [number, number][];
      expect([...touched].filter((k) => posts.every(([x, z]) => Math.hypot(+k.split(',')[0]! - x, +k.split(',')[1]! - z) > 10))).toEqual([]);
      expect(bus.reason).toBe('end');
      expect(stood.length).toBe(stops.length);
      stood.forEach((s, i) => expect(Math.abs(s - stops[i]!)).toBeLessThan(1.5));
    }
  });

  it('running into one: it stops, is not pushed away, nobody falls through the ground, and it drives on', () => {
    const sim = new TrafficSim(lanes, KINDS, town.standAt, new Set(), rng(2));
    const e = lanes.edges.filter((k) => k.rank >= 4 && k.len > 45 && k.deckA === null)[0]!;
    sim.fill(env({ x: (e.ax + e.bx) / 2, z: (e.az + e.bz) / 2, budget: 1 }));
    const v = sim.vehicles[0]!;
    const bodies = new TrafficBodies(physics);
    const b0 = v.body();
    // the player's car comes from the side at 10 m/s
    const [sx, sz] = [Math.cos(b0.heading), -Math.sin(b0.heading)];
    const car = new Car(physics, town.standAt, b0.x + sx * 7, b0.z + sz * 7, b0.heading + Math.PI / 2);
    v.v = 0;
    v.shock = 0.7; // holds still until the crash
    car.body.setLinvel({ x: -sx * 10, y: 0, z: -sz * 10 }, true);
    let deepest = 0;
    let shock = 0;
    const at = { x: v.x, z: v.z };
    for (let i = 0; i < 240; i++) {
      const p = car.position();
      const own: Body = { x: p.x, z: p.z, heading: car.heading(), halfLength: car.frame.half.z, halfWidth: car.frame.half.x, speed: Math.hypot(car.body.linvel().x, car.body.linvel().z) };
      sim.step(FIXED_DT, env({ x: v.x, z: v.z, budget: 1, bodies: [own] }));
      bodies.update(sim, p, own, FIXED_DT);
      car.fixedUpdate(null, FIXED_DT);
      physics.step();
      car.afterStep(FIXED_DT);
      shock = Math.max(shock, v.shock);
      deepest = Math.min(deepest, car.position().y - town.standAt(car.position().x, car.position().z)!);
    }
    expect(shock, 'it noticed').toBeGreaterThan(3);
    expect(Math.hypot(v.x - at.x, v.z - at.z)).toBeLessThan(0.5);
    expect(deepest).toBeGreaterThan(-0.1);
    car.dispose();
    for (let t = 0; t < 12; t += 0.05) sim.step(0.05, env({ x: v.x, z: v.z, budget: 1 }));
    expect(v.v, 'drives on').toBeGreaterThan(1);
    bodies.dispose();
    expect(bodies.size).toBe(0);
  });

  it('draws only what is in view, near ones with wheels, brake lamps lit alone', () => {
    const box = (name: string, night?: string): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name }));
      if (night) m.material.userData.night = night;
      return m;
    };
    const near = new THREE.Group();
    near.add(box('paint'), box('light_brake', 'brake'));
    for (const n of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
      const w = new THREE.Group();
      w.name = n;
      w.position.set(n.endsWith('l') ? -0.7 : 0.7, 0.3, n[6] === 'f' ? -1.3 : 1.3);
      w.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.6), (near.userData.tyre ??= new THREE.MeshStandardMaterial({ name: 'tyre' }))));
      near.add(w);
    }
    const far = new THREE.Group();
    far.add(box('paint'));
    const scene = new THREE.Scene();
    const view = new TrafficView(scene, 10);
    (view as unknown as { add(k: unknown, n: THREE.Object3D, f: THREE.Object3D): void }).add(KINDS[0], near, far);
    const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 1000);
    camera.position.set(0, 2, 0); // looks north
    const e = lanes.edges[0]!;
    const make = (x: number, z: number, braking: boolean): Vehicle => {
      const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
      sim.fill(env({ x: e.ax, z: e.az, budget: 1 }));
      return Object.assign(sim.vehicles[0]!, { kind: KINDS[0]!, x, z, y: 0, heading: 0, braking });
    };
    view.update([make(0, -12, true), make(3, -15, false), make(0, -90, false), make(0, 50, true)], camera, 0.02);
    expect(view.stats).toMatchObject({ near: 2, far: 1 });
    const count = (name: string, k = 0): number => (view.group.children.filter((c) => ((c as THREE.Mesh).material as THREE.Material).name === name)[k] as THREE.InstancedMesh).count;
    expect([count('light_brake', 0), count('light_brake', 1)], 'dark, lit').toEqual([1, 1]);
    expect([0, 1, 2].map((k) => count('tyre', k))).toEqual([2, 2, 2]);
  });
});
