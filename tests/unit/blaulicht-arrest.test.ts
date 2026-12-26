// Flat tyres, shots at them, and the arrest: pure parts and the scene with a stand-in for the player.
import { beforeAll, describe, expect, it } from 'vitest';
import stations from '@region/content/police/stations.json';
import type { PlayerApi, Staged } from '../../src/core/types';
import { punctured, readDamage, repairEuros } from '../../src/crash/rules';
import { Arrest, besideCar, nearestStation } from '../../src/game/blaulicht/arrest';
import type { Unit } from '../../src/game/blaulicht/crew';
import { leanOf } from '../../src/game/blaulicht/motorbike';
import { SHOTS, Shooting, chance, wheelAt, type Target } from '../../src/game/blaulicht/shots';
import { Car, FLAT } from '../../src/player/car';
import * as THREE from 'three';
import { handsTo } from '../../src/vehicles/rider';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { loadWorld } from './helpers';

const unit = (more: Partial<Unit> = {}): Unit => ({ id: 'a', kind: 'car', x: 0, y: 0, z: 20, heading: 0, speed: 0, steer: 0, rolled: 0, sees: true, blue: true, look: 'young', ...more });
const wheels = [{ x: -0.8, z: -1.3 }, { x: 0.8, z: -1.3 }, { x: -0.8, z: 1.3 }, { x: 0.8, z: 1.3 }];
const target = (more: Partial<Target> = {}): Target => ({ x: 0, y: 0, z: 0, heading: 0, speed: 10, wheels, flat: [], ...more });

describe('shots at tyres', () => {
  const run = (s: Shooting, seconds: number, o: { stage?: 3 | 4 | 5; units?: Unit[]; t?: Target | null; people?: { x: number; z: number }[]; clear?: boolean } = {}) => {
    const out = [];
    for (let t = 0; t < seconds; t += 0.05) {
      const shot = s.update(0.05, o.stage ?? 4, true, o.t === undefined ? target() : o.t, o.units ?? [unit()], o.people ?? [], () => o.clear ?? true);
      if (shot) out.push(shot);
    }
    return out;
  };
  it('begin at four stars, after he has aimed, and with a pause between them', () => {
    expect(run(new Shooting(() => 0), 60, { stage: 3 })).toEqual([]);
    const shots = run(new Shooting(() => 0), 30);
    expect(shots.length).toBeGreaterThanOrEqual(3);
    expect(shots.length).toBeLessThanOrEqual(5);
    // from behind it is a rear wheel
    expect(shots[0]!.wheel).toBeGreaterThanOrEqual(2);
    expect(run(new Shooting(() => 0), SHOTS.first + SHOTS.aim - 0.3)).toEqual([]);
  });
  it('miss too, and then go into the road beside the wheel', () => {
    const shots = run(new Shooting(() => 0.99), 12);
    expect(shots[0]!.wheel).toBeNull();
    expect(shots[0]!.to.y).toBeLessThan(0.1);
    expect(chance(10, 5)).toBeGreaterThan(chance(40, 5));
    expect(chance(10, 5)).toBeGreaterThan(chance(10, 30));
  });
  it('never with somebody near the line, through a wall, out of reach, or at a car that stands on two flat tyres', () => {
    expect(run(new Shooting(() => 0), 30, { people: [{ x: 1.5, z: 8 }] })).toEqual([]);
    expect(run(new Shooting(() => 0), 30, { people: [{ x: 0.5, z: -7 }] })).toEqual([]); // behind the car, where a miss would go
    expect(run(new Shooting(() => 0), 30, { clear: false })).toEqual([]);
    expect(run(new Shooting(() => 0), 30, { units: [unit({ z: 80 })] })).toEqual([]);
    expect(run(new Shooting(() => 0), 30, { units: [unit({ heading: Math.PI })] })).toEqual([]); // he drives away from him
    expect(run(new Shooting(() => 0), 30, { units: [unit({ kind: 'bike' })] })).toEqual([]);
    expect(run(new Shooting(() => 0), 30, { t: target({ flat: [2, 3] }) })).toEqual([]);
    expect(run(new Shooting(() => 0), 30, { t: null })).toEqual([]);
  });
  it('finds the wheels of a turned car', () => {
    const w = wheelAt(target({ heading: Math.PI / 2 }), 0); // nose to the west: its front left wheel is west and south
    expect(w.x).toBeCloseTo(-1.3);
    expect(w.z).toBeCloseTo(0.8);
  });
});

describe('a flat tyre', () => {
  let physics: Physics;
  const world = loadWorld();
  beforeAll(async () => {
    await initPhysics();
    physics = new Physics();
    for (const t of world.tiles) physics.addTile(t);
    physics.setBounds(world.manifest.bounds, 30, 50);
    physics.step();
  });
  const drive = (flat: number[], seconds: number): { turned: number; speed: number; up: number } => {
    const car = new Car(physics, world.field.groundAt, 454, -760, 0);
    if (flat.length) car.damage = flat.reduce((d, i) => punctured(d, i), null as ReturnType<typeof readDamage>);
    let turned = 0;
    let before = car.heading();
    for (let f = 0; f < seconds / FIXED_DT; f++) {
      car.fixedUpdate({ throttle: 0.6, steer: 0, handbrake: false }, FIXED_DT);
      physics.step();
      car.afterStep(FIXED_DT);
      const h = car.heading();
      turned += Math.atan2(Math.sin(h - before), Math.cos(h - before));
      before = h;
    }
    const out = { turned, speed: car.speed(), up: car.upY() };
    car.dispose();
    return out;
  };
  it('pulls the car to its side, and it still drives', () => {
    const [sound, left, right] = [drive([], 2.5), drive([0], 2.5), drive([1], 2.5)];
    console.log('flat tyres', { sound, left, right, two: drive([0, 2], 2.5) });
    expect(left.turned - sound.turned).toBeGreaterThan(0.05);
    expect(right.turned - sound.turned).toBeLessThan(-0.05);
    for (const d of [left, right]) {
      expect(d.speed).toBeGreaterThan(4);
      expect(d.speed).toBeLessThan(FLAT.tops[1] + 1);
      expect(d.up).toBeGreaterThan(0.95);
    }
  });
  it('is saved, costs money, and goes with the repair', () => {
    const d = punctured(punctured(null, 2), 0);
    expect(readDamage(JSON.parse(JSON.stringify(d)))?.flat).toEqual([0, 2]);
    expect(readDamage({ flat: ['x', 9] })).toBeNull();
    const prices = { repairBase: 15, repairPerPoint: 0.85, towing: 25, fine: 15, tyre: 20 };
    expect(repairEuros(d, prices)).toBe(40);
  });
});

describe('the arrest', () => {
  it('stations: ids that stay, and the nearest is taken', () => {
    expect(stations.map((s) => s.id)).toEqual(['wersten', 'oberbilk', 'mitte', 'oberkassel', 'eller', 'gerresheim']);
    expect(nearestStation(stations, { x: -6000, z: -8500 }).id).toBe('mitte');
  });
  it('he stands beside the car, looking at it', () => {
    const p = besideCar({ x: 0, z: 0, heading: 0 }, 0.9, -1);
    expect(p.x).toBeCloseTo(-1.32);
    expect(-Math.sin(p.heading)).toBeCloseTo(1); // looks east, at the car
  });
  it('out of the car, hands on the roof, a talk, black, and everything is given back', () => {
    const seen: string[] = [];
    let staged: Staged | null = null;
    const me = { mode: 'car', x: 0, z: 0 };
    const player = {
      get mode() { return me.mode; },
      getPosition: () => ({ x: me.x, y: 0, z: me.z }), getHeading: () => 0, drawn: () => ({ kind: 'estate' }),
      exitVehicle: () => (Object.assign(me, { mode: 'foot', x: -1.6 }), true),
      setInputMode: (m: string) => seen.push(m), setCamera: (p: unknown) => seen.push(p ? 'camera' : 'camera back'),
      stage: (s: Staged | null) => (staged = s), body: { sees: () => true, walks: () => true },
    } as unknown as PlayerApi;
    const a = new Arrest({
      player, world: { standAt: () => 0 }, units: [unit({ x: 3, z: 9 })],
      say: () => {}, talk: (done) => (seen.push('talk'), done()), black: (on) => seen.push(on ? 'black' : 'light'), settle: () => seen.push('settle'),
    });
    let t = 0;
    let closest = Infinity;
    for (; a.phase !== 'over' && t < 40; t += 1 / 30) {
      a.update(1 / 30);
      const s = staged as Staged | null;
      if (s && a.phase === 'talk') closest = Math.hypot(a.officer.x - s.x, a.officer.z - s.z);
    }
    expect(seen).toEqual(['arcade', 'camera', 'talk', 'black', 'camera back', 'settle', 'normal', 'light']);
    expect(t).toBeLessThan(20);
    expect(staged).toBeNull();
    expect(closest === Infinity || closest < 1).toBe(true);
  });
});

it('the police motorbike leans into the bend, and not over', () => {
  expect(leanOf(14, 0.1)).toBeGreaterThan(0.3); // steering to the left: over to the left
  expect(leanOf(14, -0.1)).toBeCloseTo(-leanOf(14, 0.1));
  expect(leanOf(0, 0.4)).toBe(0);
  expect(Math.abs(leanOf(40, 0.5))).toBeLessThan(0.75);
});

it('arms are posed also when the pistol was put on the figure before its body', () => {
  const chain = (names: string[]): THREE.Object3D => names.reduceRight<THREE.Object3D | null>((child, name) => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.y = -0.3;
    if (child) o.add(child);
    return o;
  }, null)!;
  const body = new THREE.Group();
  for (const s of ['L', 'R']) body.add(chain([`${s}_Thigh`, `${s}_Calf`, `${s}_Foot`, `${s}_Toe0`]), chain([`${s}_UpperArm`, `${s}_Forearm`, `${s}_Hand`, `${s}_Finger1`, `${s}_Finger2`, `${s}_Finger4`]));
  body.add(chain(['Pelvis', 'Spine', 'Head']));
  body.position.y = 1.7;
  const root = new THREE.Group();
  root.add(new THREE.Mesh(), body);
  const goal = new THREE.Vector3(0.1, 1.4, -0.45);
  expect(handsTo(root, null, goal)).toBe(true);
  expect(root.getObjectByName('R_Hand')!.getWorldPosition(new THREE.Vector3()).distanceTo(goal)).toBeLessThan(0.02);
});
