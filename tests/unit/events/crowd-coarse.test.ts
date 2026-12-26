// Simpler bodies: no triangle may run across the skin's picture from one piece to another, and no gap may open.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { coarse } from '../../../src/game/events/shared/crowd/coarse';

/** A ball whose left and right half lie on different pieces of the picture, corners doubled along the seam. */
function head(): THREE.BufferGeometry {
  const [p, n, uv, joint, index]: number[][] = [[], [], [], [], []];
  for (const half of [0, 1]) {
    const g = new THREE.SphereGeometry(0.1, 24, 24, half * Math.PI, Math.PI);
    const base = p!.length / 3;
    p!.push(...g.getAttribute('position').array);
    n!.push(...g.getAttribute('normal').array);
    const t = g.getAttribute('uv');
    for (let i = 0; i < t.count; i++) uv!.push(half * 0.7 + t.getX(i) * 0.2, t.getY(i) * 0.2), joint!.push(4, 4, 1, 0);
    index!.push(...Array.from(g.index!.array, (i) => i + base));
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['aJoint', joint, 4]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list!, size));
  g.setIndex(index!);
  return g;
}

it.each([0.022, 0.045, 0.1])('boxes of %s m: fewer triangles, none across a seam', (cell) => {
  const fine = head();
  const g = coarse(fine, cell);
  const [uv, index] = [g.getAttribute('uv'), g.index!];
  expect(index.count).toBeGreaterThan(0);
  expect(index.count).toBeLessThan(fine.index!.count);
  for (let i = 0; i < index.count; i += 3) {
    const u = [0, 1, 2].map((k) => uv.getX(index.getX(i + k)));
    expect(Math.max(...u) - Math.min(...u)).toBeLessThan(0.35);
  }
});

it('both sides of a seam stay in one place', () => {
  const g = coarse(head(), 0.045);
  const [p, uv] = [g.getAttribute('position'), g.getAttribute('uv')];
  const at = new Map<string, Set<number>>();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(5)).join();
    at.set(key, (at.get(key) ?? new Set()).add(uv.getX(i) > 0.5 ? 1 : 0));
  }
  expect([...at.values()].filter((s) => s.size === 2).length).toBeGreaterThan(5);
});

it('takes a size for each corner', () => {
  const g = head();
  expect(coarse(g, (i) => (g.getAttribute('position').getY(i) > 0 ? 0.02 : 0.1)).index!.count).toBeGreaterThan(coarse(g, 0.1).index!.count);
});

/** A leg: a tube 80 cm long, 15 cm thick, fastened to one joint. */
function leg(x: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.075, 0.075, 0.8, 12, 8, true).translate(x, 0.4, 0.02);
  g.setAttribute('aJoint', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 4), 4));
  return g;
}

it.each([0.1, 0.22])('legs stay about as thick as they were in boxes of %f m', (cell) => {
  for (const x of [0.05, 0.11, 0.17, 0.2]) {
    const g = coarse(leg(x), cell);
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(0.07);
    expect(size.z).toBeGreaterThan(0.07);
    expect(g.index!.count).toBeLessThan(leg(x).index!.count);
  }
});
