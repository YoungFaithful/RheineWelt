import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Perf, partOf, total } from '../../src/perf';

const wait = (ms: number): void => {
  const end = performance.now() + ms;
  while (performance.now() < end);
};

describe('perf', () => {
  it('gives every system its own time, without what it calls that is watched too', () => {
    const perf = new Perf();
    const inner = { step: () => wait(4) };
    const outer = { by: 3, update(n: number) { wait(2); inner.step(); return n + this.by; } };
    perf.watch('inner', inner, 'step');
    perf.watch('outer', outer, 'update', 'not there');
    perf.watch('outer', outer, 'update'); // twice counts once
    perf.watch('nothing', null, 'update');
    const from = performance.now();
    expect(outer.update(4)).toBe(7);
    const took = performance.now() - from;
    perf.picture(6);
    const { systems, ms } = perf.last;
    expect(ms).toBe(6);
    expect(systems.inner).toBeGreaterThanOrEqual(4);
    expect(systems.outer).toBeGreaterThanOrEqual(2);
    // nothing counted twice; no fixed limit, a busy machine stretches every wait
    expect(systems.outer! + systems.inner!).toBeLessThanOrEqual(took + 0.1);
    perf.picture(0);
    expect(perf.last.systems).toEqual({});
  });

  it('keeps its books when a watched call throws', () => {
    const perf = new Perf();
    const bad = { update: () => { throw new Error('no'); } };
    perf.watch('bad', bad, 'update');
    expect(() => bad.update()).toThrow('no');
    perf.begin('next');
    perf.end();
    perf.picture(1);
    expect(Object.keys(perf.last.systems)).toEqual(['bad', 'next']);
  });

  it('names the part of the scene an object belongs to', () => {
    const chain = (...names: string[]): THREE.Object3D => {
      let o: THREE.Object3D = new THREE.Scene();
      for (const name of names) {
        const next = new THREE.Object3D();
        next.name = name;
        o.add(next);
        o = next;
      }
      return o;
    };
    expect(partOf(chain('world', 'tile 0_-2', 'street solid 0_-2/14'))).toBe('streets');
    expect(partOf(chain('world', 'view driven', 'dressing', 'parked cars', 'car_a:1'))).toBe('parked cars');
    expect(partOf(chain('world', 'landmark Schloss', 'x'))).toBe('landmark');
    expect(partOf(chain(''))).toBe('without a name');
  });

  it('adds up picture and shadows', () => {
    const d = { calls: 1, triangles: 2, shadowCalls: 3, shadowTriangles: 4 };
    expect(total({ a: d, b: d })).toEqual({ calls: 2, triangles: 4, shadowCalls: 6, shadowTriangles: 8 });
  });
});
