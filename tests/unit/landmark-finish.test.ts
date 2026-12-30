import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { setSwitch } from '../../src/core/switches';
import { inUse, type BarrierFile, type BarrierRun } from '../../src/world/barriers/plan';
import { ownRailings, withoutTwins } from '../../src/world/barriers/own-railing';
import { cutOut, finishInUse, finishOf, recolour, turnSolid } from '../../src/world/landmark-finish';

/** One corner with a byte colour, as the model files store it. */
function corner(rgb: number[], up = 0): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array([...rgb, 90]), 4, true));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, up, 1 - up]), 3));
  return g;
}
const rules = finishOf('schloss')!.colours;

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
  it('has nothing to correct at other landmarks', () => expect(finishOf('rheinturm')).toBeNull());
  it('belongs to a switch of its own at every landmark', () => {
    setSwitch('janWellem', true);
    setSwitch('palaceLook', false);
    expect([finishInUse('rathaus')?.extra?.length, finishInUse('schloss')]).toEqual([1, null]);
    setSwitch('janWellem', false);
    expect(finishInUse('rathaus')).toBeNull();
  });
});

describe('the monument to Jan Wellem', () => {
  const finish = finishOf('rathaus')!;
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

describe('a newer model in the place of the published one', () => {
  const tower = finishOf('schlossturm')!;
  it('comes with both levels, behind its own switch (off in tests)', () => {
    for (const f of [...tower.files!.near, ...tower.files!.far]) expect(existsSync(`public/models/landmarks/${f}`), f).toBe(true);
    expect(tower.switch).toBe('castleTower');
    expect(finishInUse('schlossturm')).toBeNull();
  });
  it('turns the solid porch with the drawn one and leaves the round wall and the roof alone', () => {
    const { centre: [x, z] } = tower.solids!;
    // front of the porch due south, its roof, the wall behind it, the top of the tower, the terrace on the other side
    const v = new Float32Array([x, 35, z + 9.2, x, 41.4, z + 8.9, x, 35, z + 6.9, x, 64.7, z + 9, x, 35.49, z - 8.8]);
    expect(turnSolid(v, tower.solids!)).toBe(2);
    const angle = (i: number): number => (Math.atan2(v[i + 2]! - z, v[i]! - x) * 180) / Math.PI;
    expect(angle(0)).toBeCloseTo(70, 1);
    expect(angle(3)).toBeCloseTo(70, 1);
    expect(angle(6)).toBeCloseTo(90, 1);
    expect(angle(9)).toBeCloseTo(90, 1);
    expect(angle(12)).toBeCloseTo(-90, 1);
    expect(Math.hypot(v[0]! - x, v[2]! - z)).toBeCloseTo(9.2 * tower.solids!.reach!, 2);
  });
});
