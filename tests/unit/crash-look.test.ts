// What one sees of a crash (src/crash/look.ts, dents.ts): apart from the health it costs.
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import { Dents, hangOf, paneOf, pressAt, pushOf, skinOf, windowAt } from '../../src/crash/dents';
import { APART, SHARE, between, shareOf } from '../../src/game/street/races/contact';
import { Stored } from '../../src/crash/stored';
import { Wear } from '../../src/crash/wear';
import { Burst, FLYING_MOST, piecesOf, streamOf } from '../../src/crash/burst';
import { Leaning, askew, leanOf } from '../../src/crash/lean';
import { CrashNoise, NOISES, layersOf, scrapeOf } from '../../src/crash/noise';
import { Sense, type Blow } from '../../src/crash/sense';
import { Car } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { depthOf, lampOf, looksAfter, withMark } from '../../src/crash/look';
import { DENT, type Damage, MARKS_MOST, type Mark, deadLamp, noDamage, type What, type Zone, hurt, patched, readDamage, totalOf } from '../../src/crash/rules';

const ON = ['clearDents', 'rivalContact', 'crashFeel'] as const;
beforeEach(() => ON.forEach((s) => setSwitch(s, true)));
afterEach(() => ON.forEach((s) => setSwitch(s, false)));

const box = { min: { x: -0.9, y: 0.2, z: -2.25 }, max: { x: 0.9, y: 1.45, z: 2.25 } };
/** Centimetres the deepest point goes in. */
const deepest = (d: Damage | null): number => {
  let m = 0;
  if (d) for (let x = -0.9; x <= 0.9; x += 0.05) for (let y = 0.2; y < 1.45; y += 0.05) for (const z of [-2.25, 2.25]) {
    const p = pushOf(x, y, z, box, d);
    m = Math.max(m, 100 * Math.hypot(p.dx, p.dz));
  }
  return m;
};
const hit = (d: Damage | null, kmh: number, scale = 0.5, zone: Zone = 'front', what: What = 'house'): Damage => {
  const blow = { zone, strength: kmh / 3.6, what, mass: 1200 };
  return looksAfter(d, hurt(d, { ...blow, mortal: true, scale }), blow);
};

describe('dents one can see', () => {
  it('clear at 30 km/h, strong at 50 to 80, never past the limit', () => {
    const [a, b, c, e] = [10, 30, 50, 80].map((v) => deepest(hit(null, v)));
    expect(a).toBeLessThan(4);
    expect(b).toBeGreaterThan(6);
    expect(c).toBeGreaterThan(10);
    expect(e).toBeGreaterThan(14);
    let d: Damage | null = null;
    for (let i = 0; i < 30; i++) d = hit(d, 120);
    expect(d!.bent!.front).toBe(DENT.limit);
    expect(deepest(d)).toBeLessThan(35);
  });
  it('the same whatever the health costs; the health as without the switch', () => {
    expect(hit(null, 50, 0.5).bent).toEqual(hit(null, 50, 1).bent);
    const seen = hit(null, 50);
    setSwitch('clearDents', false);
    const plain = hit(null, 50);
    expect(plain.bent).toBeUndefined();
    expect(totalOf(seen)).toBe(totalOf(plain));
  });
  it('small knocks stay small, however many; a side gives less than an end, a bus less than a car', () => {
    let d: Damage | null = null;
    for (let i = 0; i < 200; i++) d = hit(d, 10);
    expect(deepest(d)).toBeLessThan(8);
    expect(hit(null, 80, 0.5, 'left').bent!.left).toBeLessThan(hit(null, 80).bent!.front! * 0.6);
    expect(depthOf(10, 'house', 12000)).toBeLessThan(depthOf(10, 'house', 1200));
    expect(depthOf(1, 'house', 1200)).toBe(0);
  });
  it('tape does not beat it out, and it comes back from a save', () => {
    const d = hit(null, 80);
    expect(patched({ ...d, front: 100, rear: 100 }).bent).toEqual(d.bent);
    expect(readDamage(JSON.parse(JSON.stringify(d)))!.bent).toEqual(d.bent);
    expect(readDamage({ front: 3, bent: { front: 9, left: 'x', rear: -1 } })!.bent).toEqual({ front: DENT.limit });
  });
});

describe('a rival touches the player', () => {
  /** The whole touch, step by step, until they close no more. */
  const push = (closing: number): number => {
    let [given, left] = [0, closing];
    for (let i = 0; i < 30 && left > 0.01; i++) {
      const give = shareOf(left, given);
      given += give;
      left -= give + Math.max(0, left - give); // the rival takes the rest
    }
    return given;
  };
  it('pushes him by 11 km/h at the most, and 22 without the switch', () => {
    expect(push(4)).toBeCloseTo(4 * SHARE.soft.part);
    expect(push(40) * 3.6).toBeCloseTo(11, 0);
    expect(shareOf(-2, 0)).toBe(0);
    setSwitch('rivalContact', false);
    expect(push(40) * 3.6).toBeCloseTo(21.6);
    expect(APART.most).toBeLessThan(1);
  });
  it('the place is between the two', () => {
    const car = (x: number, z: number) => ({ x, z, heading: 0, hw: 0.9, hl: 2.2 });
    const p = between(car(0, 0), car(1.7, -3));
    expect(p.x).toBeCloseTo(0.85);
    expect(p.z).toBeLessThan(-0.7);
    expect(p.z).toBeGreaterThan(-2.3);
  });
  it('leaves a dent on his side and costs him next to nothing, never the engine', () => {
    const car = { damage: null as Damage | null, body: { mass: () => 1200 } };
    const own = { id: 'a', kind: 'estate', car: car as never };
    const wear = new Wear(() => [own], () => true, new Stored());
    wear.touch(own, { zone: 'left', strength: 6 });
    expect(car.damage!.bent!.left).toBeGreaterThan(0.02);
    expect(wear.health('a')).toBeGreaterThanOrEqual(0.985);
    for (let i = 0; i < 1000; i++) wear.touch(own, { zone: i % 2 ? 'front' : 'left', strength: 12 });
    expect(wear.health('a')).toBeGreaterThanOrEqual(0.05);
  });
});

describe('what flies', () => {
  it('more with more strength, no sparks from hedges and wood', () => {
    expect(piecesOf(0.9, 'house')).toEqual({ sparks: 0, chips: 0, glass: 0, dust: 0 });
    expect(piecesOf(1.5, 'house').sparks).toBeGreaterThan(3);
    expect(piecesOf(14, 'house')).toEqual({ sparks: 26, chips: 16, glass: 12, dust: 7 });
    expect(piecesOf(14, 'tree')).toMatchObject({ sparks: 0, chips: 16 });
    expect(piecesOf(14, 'hedge')).toEqual({ sparks: 0, chips: 0, glass: 0, dust: 0 });
    expect([streamOf(2, 'wall'), streamOf(10, 'hedge')]).toEqual([0, 0]);
    expect(streamOf(60, 'wall')).toBe(70);
  });
  it('one pool with a hard cap, gone after their time', () => {
    const scene = new THREE.Scene();
    const b = new Burst(scene);
    const at = { x: 0, y: 0.5, z: 0 };
    for (let i = 0; i < 40; i++) b.blow(at, { x: 0, z: 1 }, { x: 3, z: 0 }, 20, 'wall', 0, new THREE.Color(1, 0, 0));
    expect(b.thrown).toBe(40 * 54);
    expect(b.mesh.geometry.instanceCount).toBe(FLYING_MOST);
    expect(scene.children.length, 'pieces and dust, nothing per blow').toBe(2);
    b.update(0.1);
    expect(b.flying).toBe(true);
    for (const a of ['born', 'way', 'look', 'tone']) for (const v of b.mesh.geometry.getAttribute(a).array) expect(Number.isFinite(v)).toBe(true);
    b.update(12);
    expect(b.flying).toBe(false);
  });
});

describe('where it was hit', () => {
  beforeAll(initPhysics);
  /** A car at 0,100 facing north; a wall across, or a post. */
  const drive = (things: { wall?: number; post?: { x: number; z: number } }, vx: number, vz: number, seconds = 1, heading = 0): { blows: Blow[]; rubs: number; car: Car } => {
    const physics = new Physics();
    physics.addTile({ id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null, objects: [] });
    physics.addObjects('t', things.post ? [{ ...things.post, y0: -0.5, y1: 4, radius: 0.15 }] : [], things.wall === undefined ? [] : [{ x: things.wall, z: 60, y0: -0.3, y1: 2, hx: 60, hz: 0.1, rotation: Math.PI / 2, sort: 'brick' }]);
    const blows: Blow[] = [];
    let rubs = 0;
    const sense = new Sense(physics, (b) => blows.push(b));
    const car = new Car(physics, () => 0, 0, 100, heading);
    const run = (s: number, steer = 0): void => {
      for (let i = 0; i < s / FIXED_DT; i++) {
        car.fixedUpdate({ throttle: 0, steer, handbrake: false }, FIXED_DT);
        sense.before(car, true);
        physics.step();
        sense.after(car);
        if (sense.rub) rubs++;
        car.afterStep(FIXED_DT);
      }
    };
    run(1);
    blows.length = 0;
    car.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    run(seconds);
    return { blows, rubs, car };
  };
  it('a post on the left corner is felt there, and pushes back', () => {
    const { blows } = drive({ post: { x: -0.6, z: 95 } }, 0, -12);
    const b = blows[0]!;
    expect(b).toMatchObject({ zone: 'front', what: 'tree' });
    expect(b.at.x).toBeLessThan(-0.4);
    expect(b.at.z).toBeLessThan(98.2);
    expect(b.way.z).toBeGreaterThan(0.9);
  });
  it('along a wall it scrapes, in the open it does not', () => {
    expect(drive({}, 0, -12).rubs).toBe(0);
    const along = drive({ wall: 1.9 }, 14 * Math.sin(0.2), -14 * Math.cos(0.2), 1.5, -0.2);
    expect(along.rubs).toBeGreaterThan(3);
    expect(along.blows[0]?.at.x ?? 1).toBeGreaterThan(0.6);
  });
});

describe('what one hears', () => {
  const ids = (what: What, strength: number): string[] => layersOf(what, strength, () => 0.5).map((l) => l.id);
  it('a thud always, metal from the middle on, glass and falling parts only when hard', () => {
    expect(ids('house', 1.2)).toEqual(['car_door_close', 'crash_light']);
    expect(ids('house', 5)).toContain('crash_medium');
    expect(ids('house', 5)).not.toContain('window_break');
    const hard = layersOf('house', 14, () => 0.5);
    expect(hard.map((l) => l.id)).toEqual(expect.arrayContaining(['car_door_close', 'crash_hard', 'window_break', 'pellet_metal']));
    const late = hard.filter((l) => l.after >= 0.5);
    expect(late.length).toBeGreaterThanOrEqual(3);
    for (const l of late) expect(l.after).toBeLessThanOrEqual(0.9);
    expect(ids('hedge', 14)).toEqual(['step_forest_floor_walk', 'step_grass_run']);
    for (const what of ['house', 'wood', 'sign', 'lamp', 'glass'] as const) for (const s of [1, 4, 9, 20]) for (const l of layersOf(what, s)) {
      expect(NOISES.some((n) => l.id.startsWith(n)), l.id).toBe(true);
      expect(l.gain).toBeLessThanOrEqual(1.5);
    }
  });
  it('scraping starts at once, louder with speed, and is gone 0.1 s after the touch', () => {
    expect(scrapeOf(20, 'wall').gain).toBeGreaterThan(scrapeOf(5, 'wall').gain);
    expect(scrapeOf(20, 'hedge').gain).toBe(0);
    let [on, stopped] = [0, 0];
    const bank = { pick: (f: string) => f, shot: () => true, loop: () => ({ set: (g: number) => void (on = g), stop: () => void stopped++ }) };
    const n = new CrashNoise(() => bank as never);
    n.update(1 / 60, null);
    expect(on).toBe(0);
    n.update(1 / 60, { what: 'wall', speed: 15 });
    expect(on).toBeGreaterThan(0.6);
    for (let i = 0; i < 6; i++) n.update(1 / 60, null);
    expect([n.state().scrape, stopped]).toEqual([0, 1]);
    n.blow('house', 14);
    expect(n.state().waiting).toBeGreaterThan(3);
    for (let i = 0; i < 60; i++) n.update(1 / 60, null);
    expect(n.state().waiting).toBe(0);
  });
});

describe('the headlight on the side that was hit', () => {
  const at = (x: number, z: number, strength: number, what: What = 'lamp') => ({ zone: 'front' as const, strength, what, mass: 1200, at: { x, z }, half: { x: 0.9, z: 2.2 } });
  it('goes out near the corner from 6 m/s, by a blow in the middle from 11, and never by one behind', () => {
    expect([lampOf(at(-0.7, -2.2, 7)), lampOf(at(0.7, -2.2, 7)), lampOf(at(0.7, -2.2, 5)), lampOf(at(0.1, -2.2, 8)), lampOf(at(0.1, -2.2, 12)), lampOf(at(0.7, 2.2, 20))]).toEqual(['left', 'right', null, null, 'right', null]);
  });
  it('one stays, whatever comes; it is saved, tape does not mend it', () => {
    let d = looksAfter(null, noDamage(), at(-0.7, -2.2, 7));
    d = looksAfter(d, { ...d }, at(0.7, -2.2, 20));
    expect(deadLamp(d)).toBe('left');
    expect(deadLamp(readDamage(JSON.parse(JSON.stringify(d))))).toBe('left');
    expect(deadLamp(patched({ ...d, front: 100 }))).toBe('left');
  });
});

describe('the garage and a race begun again', () => {
  it('gets the engine going and leaves the dents; whole ones stay whole; a race starts with the car as it was', () => {
    const stored = new Stored();
    const car = { damage: null as Damage | null, body: { mass: () => 1200 } };
    const own = { id: 'a', kind: 'estate', car: car as never };
    const wear = new Wear(() => [own], () => true, stored);
    wear.revive('a', 0.25);
    expect([car.damage, wear.marred('a')]).toEqual([null, false]);
    wear.touch(own, { zone: 'left', strength: 6 });
    expect(wear.marred('a')).toBe(true);
    const start = car.damage;
    const back = wear.snapshot('a');
    car.damage = { ...hit(null, 80), front: 100 };
    expect(wear.health('a')).toBe(0);
    const { bent } = car.damage;
    wear.revive('a', 0.25);
    expect(wear.health('a')).toBeCloseTo(0.25);
    expect(car.damage!.bent).toEqual(bent);
    back();
    expect(car.damage).toEqual(start);
    // put away
    stored.put('b', { ...hit(null, 80), front: 100 });
    wear.revive('b', 0.25);
    expect(wear.health('b')).toBeCloseTo(0.25);
    expect(stored.get('b')!.bent).toEqual(bent);
  });
});

describe('dents where the blow landed', () => {
  beforeEach(() => setSwitch('dentPlace', true));
  afterEach(() => setSwitch('dentPlace', false));
  const half = { x: 0.9, z: 2.25 };
  const blow = (d: Damage | null, x: number, z: number, way: { x: number; z: number }, what: What, kmh = 50): Damage => {
    const b = { zone: 'front' as const, strength: kmh / 3.6, what, mass: 1200, at: { x, z }, way, half };
    return looksAfter(d, hurt(d, { ...b, mortal: true, scale: 0.5 }), b);
  };
  const corners: number[] = [];
  for (let x = -0.9; x <= 0.91; x += 0.1) for (let y = 0.2; y <= 1.46; y += 0.1) for (let z = -2.25; z <= 2.26; z += 0.1) corners.push(x, y, z);
  const body = [new Float32Array(corners)];
  const at = (d: Damage, x: number, y: number, z: number): { dx: number; dz: number } => {
    const out = { dx: 0, dy: 0, dz: 0, scratch: 0 };
    for (const m of d.marks ?? []) pressAt(x, y, z, box, m, skinOf(m, box, body), out);
    return out;
  };
  it('a post on the left corner makes a hollow there and leaves the right one alone', () => {
    const d = blow(null, -0.6, -2.25, { x: 0, z: 1 }, 'lamp');
    expect(d.bent, 'not the whole nose').toBeUndefined();
    expect(at(d, -0.6, 0.5, -2.25).dz).toBeGreaterThan(0.1);
    expect(at(d, 0.6, 0.5, -2.25).dz).toBeLessThan(0.005);
    expect(at(d, -0.6, 0.5, 0).dz).toBe(0);
    expect(at(d, -0.6, 1.45, -2.25).dz, 'the roof stays').toBe(0);
  });
  it('the corner of a house makes a hollow, not a flat nose', () => {
    const b = { zone: 'front' as const, strength: 14, what: 'house' as const, mass: 1200, at: { x: -0.7, z: -2.25 }, way: { x: 0, z: 1 }, half };
    expect(looksAfter(null, noDamage(), { ...b, spread: 0.1 }).marks![0]!.wide).toBeGreaterThan(0);
    expect(looksAfter(null, noDamage(), { ...b, spread: 1.7 }).marks![0]!.wide).toBe(0);
    expect(looksAfter(null, noDamage(), { ...b, way: { x: Math.SQRT1_2, z: Math.SQRT1_2 }, spread: 0 }).marks![0]!.wide, 'at an angle a wall meets a corner of the car').toBe(0);
  });
  it('a wall presses the whole nose, at an angle the corner, along it', () => {
    const flat = blow(null, 0, -2.25, { x: 0, z: 1 }, 'house');
    expect(at(flat, -0.8, 0.5, -2.25).dz).toBeGreaterThan(0.07);
    expect(at(flat, 0.8, 0.5, -2.25).dz).toBeGreaterThan(0.07);
    const angle = blow(null, 0.9, -2.25, { x: -Math.SQRT1_2, z: Math.SQRT1_2 }, 'house');
    const hit = at(angle, 0.9, 0.5, -2.25);
    expect(hit.dx).toBeLessThan(-0.05);
    expect(hit.dz).toBeCloseTo(-hit.dx);
    expect(at(angle, -0.9, 0.5, -2.25).dz).toBeLessThan(0.005);
  });
  it('blows in one place go deeper to a limit; the list and the way of a point stay bounded', () => {
    let d: Damage | null = null;
    for (let i = 0; i < 40; i++) d = blow(d, 0, -2.25, { x: 0, z: 1 }, 'house', 100);
    expect(d!.marks).toHaveLength(1);
    expect(d!.marks![0]!.deep).toBe(DENT.limit);
    let list: Mark[] = [];
    for (let i = 0; i < 100; i++) list = withMark(list, { x: Math.sin(i) * 0.9, z: Math.cos(i) * 2.2, nx: Math.cos(i * 1.7), nz: Math.sin(i * 1.7), deep: 0.1 + (i % 7) * 0.03, wide: 0.25 }, 0.3);
    expect(list).toHaveLength(MARKS_MOST);
    const group = new THREE.Group();
    const shape = new THREE.BoxGeometry(1.8, 1.25, 4.5, 8, 6, 16).translate(0, 0.825, 0);
    const mesh = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ name: 'paint' }));
    group.add(mesh);
    const dents = new Dents();
    dents.show(group, { ...noDamage(), front: 10, marks: list });
    const [a, b] = [shape.getAttribute('position'), mesh.geometry.getAttribute('position')];
    let most = 0;
    for (let i = 0; i < a.count; i++) most = Math.max(most, Math.hypot(a.getX(i) - b.getX(i), a.getZ(i) - b.getZ(i)));
    expect(most).toBeGreaterThan(0.1);
    expect(most).toBeLessThan(0.33);
    dents.show(group, null);
    expect(mesh.geometry).toBe(shape);
  });
  it('comes back from a save, without what is nonsense', () => {
    const d = blow(null, -0.6, -2.25, { x: 0, z: 1 }, 'lamp');
    expect(readDamage(JSON.parse(JSON.stringify(d)))!.marks).toEqual(d.marks);
    expect(readDamage({ front: 1, marks: [null, { x: 1 }, { x: 0, z: 0, nx: 0, nz: 0, deep: 1, wide: 1 }] })!.marks).toBeUndefined();
  });
});

describe('posts that were hit too slowly to fall', () => {
  it('lean away from the car, a lamp less than a sign, and settle', () => {
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(askew(1.2, { x: 0, z: -1 }, 0.2)).z).toBeCloseTo(-Math.sin(0.2));
    expect([leanOf('lamp', 2), leanOf('house', 12)]).toEqual([0, 0]);
    expect(leanOf('sign', 8)).toBeGreaterThan(leanOf('lamp', 8));
    let turn = new THREE.Quaternion();
    let moves = 0;
    const l = new Leaning((_id, _at, q) => ((turn = q), moves++));
    const o = { id: 'l', x: 0, y: 0, z: 0, rotation: 0 } as never;
    for (let i = 0; i < 6; i++) l.hit(o, 'lamp', 9, { x: 1, z: 0 });
    for (let i = 0; i < 300; i++) l.update(1 / 60);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(turn).x).toBeCloseTo(Math.sin(0.07), 3);
    const still = moves;
    l.update(1 / 60);
    expect(moves, 'at rest it costs nothing').toBe(still);
  });
});

describe('windows and bumpers', () => {
  const blow = (o: Partial<Mark>): Mark => ({ x: -0.9, z: 0.5, nx: 1, nz: 0, deep: 0.1, wide: 0.75, ...o });
  // two windows on the left, one on the right: each two triangles
  const quad = (x: number, z0: number, z1: number): number[] => [x, 1, z0, x, 1, z1, x, 1.4, z0, x, 1.4, z0, x, 1, z1, x, 1.4, z1];
  const at = new Float32Array([...quad(-0.85, -0.6, 0.2), ...quad(-0.85, 0.3, 1.1), ...quad(0.85, 0.3, 1.1)]);
  const index = Array.from({ length: at.length / 3 }, (_, i) => i);
  it('the window beside the blow breaks, no other', () => {
    expect(windowAt(at, index, blow({}), box)).toEqual([2, 3]);
    expect(windowAt(at, index, blow({ z: -0.4 }), box)).toEqual([0, 1]);
    expect(windowAt(at, index, blow({ x: 0.9, nx: -1 }), box)).toEqual([4, 5]);
    expect(windowAt(at, index, blow({ z: -2.2 }), box), 'the wing is far from any window').toEqual([]);
  });
  it('a light blow breaks none, and the windscreen never falls out', () => {
    expect(paneOf(blow({ deep: 0.05 }))).toBeNull();
    expect(paneOf(blow({ nx: 0, nz: 1, deep: 0.27 }))).toBeNull();
    expect(paneOf(blow({ nx: 0, nz: -1, deep: 0.2 }))).toBe('rear');
  });
  it('the bumper hangs on the side that was hit, and not down to the road', () => {
    const m = [blow({ x: -0.7, z: -2.25, nx: 0, nz: 1, deep: 0.27 })];
    const [left, right, roof, tail] = [hangOf(-0.9, 0.3, -2.25, box, m), hangOf(0.9, 0.3, -2.25, box, m), hangOf(-0.9, 1.4, -2.25, box, m), hangOf(-0.9, 0.3, 2.25, box, m)];
    expect(left).toBeGreaterThan(0.08);
    expect(left).toBeLessThanOrEqual(0.14);
    expect([right, roof, tail]).toEqual([0, 0, 0]);
  });
  it('shown on a vehicle, and whole again after a repair', () => {
    setSwitch('crashGlass', true);
    try {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(at, 3));
      const pane = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'glass' }));
      const body = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.25, 4.5).translate(0, 0.825, 0), new THREE.MeshStandardMaterial({ name: 'paint' })), pane);
      const dents = new Dents();
      dents.show(body, { ...noDamage(), marks: [blow({})] });
      expect(pane.geometry.index!.count).toBe(12);
      dents.show(body, null);
      expect(pane.geometry).toBe(g);
    } finally {
      setSwitch('crashGlass', false);
    }
  });
});
