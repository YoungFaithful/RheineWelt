import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { setSwitch } from '../../src/core/switches';
import { inUse, type BarrierFile, type BarrierRun } from '../../src/world/barriers/plan';
import { ownRailings, withoutTwins } from '../../src/world/barriers/own-railing';
import { cutOut, finishesOf, finishInUse, recolour, turnHand } from '../../src/world/landmark-finish';

/** One corner with a byte colour, as the model files store it. */
function corner(rgb: number[], up = 0): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array([...rgb, 90]), 4, true));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, up, 1 - up]), 3));
  return g;
}
const rules = finishesOf('schloss')[0]!.colours;

describe('landmark finish', () => {
  it('recolours every shade of the plaster and keeps the metres below the eaves', () => {
    for (const rgb of [[194, 99, 92], [107, 54, 51]]) {
      const g = corner(rgb);
      expect(recolour(g, 'corps', 'render', rules)).toBe(1);
      const c = g.getAttribute('color');
      expect(c.getY(0) / c.getX(0)).toBeCloseTo(0.5 / 0.8, 1);
      expect((c.array as Uint8Array)[3]).toBe(90);
    }
  });
  it('leaves the walls of the towers, the ashlar and other parts alone', () => {
    expect(recolour(corner([190, 97, 19]), 'towers', 'render', rules)).toBe(0);
    expect(recolour(corner([152, 144, 125]), 'terrace', 'stone', rules)).toBe(0);
    expect(recolour(corner([36, 35, 34]), 'corps', 'stone', rules)).toBe(0);
  });
  it('darkens a sculpture evenly, also where its highlight was cut off at full white', () => {
    const lit = corner([255, 253, 235]);
    const plain = corner([214, 210, 196]);
    expect(recolour(lit, 'terrace', 'stone', rules) + recolour(plain, 'terrace', 'stone', rules)).toBe(2);
    expect(lit.getAttribute('color').getX(0)).toBeLessThan(0.8);
  });
  it('makes risers lighter than treads', () => {
    const riser = corner([36, 35, 34], 0);
    const tread = corner([59, 57, 54], 1);
    recolour(riser, 'terrace', 'stone', rules);
    recolour(tread, 'terrace', 'stone', rules);
    expect(riser.getAttribute('color').getX(0)).toBeGreaterThan(tread.getAttribute('color').getX(0));
  });
  it('has nothing to correct at other landmarks', () => expect(finishesOf('rheinturm')).toEqual([]));
  it('belongs to a switch of its own at every landmark', () => {
    setSwitch('palaceLook', false);
    expect(finishInUse('schloss')).toBeNull();
    for (const [rider, hall] of [[true, true], [true, false], [false, true]] as const) {
      setSwitch('janWellem', rider);
      setSwitch('townHall', hall);
      const f = finishInUse('rathaus')!;
      const files = [...(rider ? ['jan-wellem'] : []), ...(hall ? ['town-hall'] : [])];
      expect(f.extra).toEqual(files.map((n) => `${n}.glb`));
      expect(f.extraNear).toEqual(files.map((n) => `${n}-near.glb`));
      expect(f.cut).toHaveLength(files.length);
    }
    setSwitch('townHall', false);
    expect(finishInUse('rathaus')).toBeNull();
  });
});

describe('the monument to Jan Wellem', () => {
  const finish = finishesOf('rathaus').find((f) => f.switch === 'janWellem')!;
  const anchor = [-6572, -8318];

  it('takes out the triangles inside the box and leaves those that reach out of it', () => {
    const g = new THREE.BufferGeometry();
    // stored small and moved by the mesh's own matrix, as in the files
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0, 5, 0, 0, 5.1, 0, 0]), 3));
    g.setIndex([0, 1, 2, 0, 3, 2, 3, 4, 2]);
    const place = new THREE.Matrix4().compose(new THREE.Vector3(2, 36, 18), new THREE.Quaternion(), new THREE.Vector3(10, 10, 10));
    expect(cutOut(g, place, finish.cut!)).toBe(1);
    expect([...g.index!.array]).toEqual([0, 3, 2, 3, 4, 2]);
  });
  it('cuts in front of the town hall only, and the railing stands inside the cut', () => {
    const [box] = finish.cut!;
    for (const [x, z] of finish.railing!) {
      expect(x - anchor[0]!).toBeGreaterThan(box!.min[0]);
      expect(x - anchor[0]!).toBeLessThan(box!.max[0]);
      expect(z - anchor[1]!).toBeGreaterThan(box!.min[2]);
      expect(z - anchor[1]!).toBeLessThan(box!.max[2]);
    }
    expect(box!.min[2] + anchor[1]!).toBeGreaterThan(-8320); // the front stands at z = -8325
  });
  it('comes as two files of one mesh each, the far one light', () => {
    const count = (name: string): number => {
      const b = readFileSync(`public/models/landmarks/${name}`);
      const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { meshes: { primitives: { indices: number }[] }[]; accessors: { count: number }[] };
      expect(doc.meshes).toHaveLength(1);
      return doc.accessors[doc.meshes[0]!.primitives[0]!.indices]!.count / 3;
    };
    expect(count(finish.extra![0]!)).toBeLessThan(6000);
    expect(count(finish.extraNear![0]!)).toBeLessThan(110000);
  });
  it('keeps the map from drawing its railing a second time, and nothing else', () => {
    const run = (line: number[], more: Partial<BarrierRun> = {}): BarrierRun => ({ t: 'chain', h: 1.4, from: 'map', why: 'map', line, ...more });
    const twin = run([-6576.66, -8298.63, -6576.2, -8294.3, -6564.9, -8295.5, -6565.9, -8304.9, -6577.2, -8303.7]);
    const past = run([-6577.2, -8303.7, -6590, -8303.7]);
    const rule = run(twin.line, { from: 'rule' });
    const file: BarrierFile = { version: 1, runs: [twin, past, rule], pieces: [], hedges: [] };
    expect(withoutTwins(file, [finish.railing!]).runs).toEqual([past, rule]);
    expect(withoutTwins(file, [])).toBe(file);
    setSwitch('janWellem', false);
    expect(ownRailings()).toHaveLength(0);
    setSwitch('janWellem', true);
    expect(inUse('x', file, false, false).runs).toEqual([past, rule]);
    setSwitch('janWellem', false);
  });
});

describe('the old town hall', () => {
  const [rider, hall] = finishesOf('rathaus');

  it('is cut without touching the monument in front of it, and the other way round', () => {
    const box = (f: typeof hall): THREE.Box3 => new THREE.Box3(new THREE.Vector3(...f!.cut![0]!.min), new THREE.Vector3(...f!.cut![0]!.max));
    expect(box(hall).intersectsBox(box(rider))).toBe(false);
  });
  it('stands inside its cut; far away it is light and has no flower boxes, near they are a summer part', () => {
    const [lo, hi] = [hall!.cut![0]!.min, hall!.cut![0]!.max];
    const read = (name: string): { names: string[]; triangles: number } => {
      const b = readFileSync(`public/models/landmarks/${name}`);
      const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as {
        nodes: { name: string; translation: number[]; scale: number[] }[];
        meshes: { primitives: { indices: number; attributes: { POSITION: number } }[] }[];
        accessors: { count: number; min: number[]; max: number[] }[];
      };
      let triangles = 0;
      doc.nodes.forEach((n, i) => {
        const p = doc.meshes[i]!.primitives[0]!;
        const at = doc.accessors[p.attributes.POSITION]!;
        triangles += doc.accessors[p.indices]!.count / 3;
        for (let k = 0; k < 3; k++) {
          expect(n.translation[k]! + (at.min[k]! / 32767) * n.scale[k]!).toBeGreaterThan(lo[k]!);
          expect(n.translation[k]! + (at.max[k]! / 32767) * n.scale[k]!).toBeLessThan(hi[k]!);
        }
      });
      return { names: doc.nodes.map((n) => n.name), triangles };
    };
    const [far, near] = [read(hall!.extra![0]!), read(hall!.extraNear![0]!)];
    expect(far.triangles).toBeLessThan(3000);
    expect(near.triangles).toBeLessThan(60000);
    expect(far.names.some((n) => n.startsWith('summer_'))).toBe(false);
    expect(near.names).toContain('summer_hall:trim');
  });
});

it('the hands of the town hall clock show the minute of the day', () => {
  const clock = finishesOf('rathaus').find((f) => f.clock)!.clock!;
  const at = new THREE.Vector3(...clock.at);
  const right = new THREE.Vector3(0, 1, 0).cross(new THREE.Vector3(...clock.out).normalize()); // of whoever stands before it
  const tip = (name: string, minute: number): [number, number] => {
    const hand = new THREE.Object3D();
    hand.name = name;
    turnHand(hand, new THREE.Matrix4(), clock, minute);
    const p = at.clone().add(new THREE.Vector3(0, 1, 0)).applyMatrix4(hand.matrix).sub(at);
    return [p.dot(right), p.y];
  };
  const near = (is: [number, number], x: number, y: number): void => {
    expect(is[0]).toBeCloseTo(x, 2);
    expect(is[1]).toBeCloseTo(y, 2);
  };
  near(tip('clock_hourtrim', 15 * 60), 1, 0); // three o'clock: to the right
  near(tip('clock_minutetrim', 15 * 60), 0, 1);
  near(tip('clock_minutetrim', 19 * 60 + 45), -1, 0); // a quarter to: to the left
  near(tip('clock_hourtrim', 6 * 60), 0, -1);
});

it('cuts out one lantern of the square at each place where a new one stands, and nothing else', () => {
  const [f] = finishesOf('marktplatz');
  expect(f!.cut).toHaveLength(4);
  for (const c of f!.cut!) expect(Math.max(c.max[0] - c.min[0], c.max[2] - c.min[2])).toBeLessThan(1.3);
  expect(f!.extra).toEqual(['marktplatz-lamps.glb']);
  expect(f!.keepSteps).toBeUndefined();
});
