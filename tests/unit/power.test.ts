// Power lines along the motorways (src/world/power.ts).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DESIGNS, Power, cablesOf, solidOf, towerBars, type PowerFile } from '../../src/world/power';

type T = PowerFile['towers'][number];
const a: T = [0, 0, 40, 0, 50, 0];
const b: T = [0, -300, 42, 3, 58, Math.PI]; // turned round and of another design
const box = (v: Float32Array): THREE.Box3 => new THREE.Box3().setFromArray(v as unknown as number[]);

describe('power lines', () => {
  it('stand across the line: arms east and west of one that runs north', () => {
    const s = box(solidOf(a, 'a').vertices);
    expect(s.max.x - s.min.x).toBeCloseTo(28, 0);
    expect(s.max.z - s.min.z).toBeCloseTo(6.5, 0);
    expect(s.max.y).toBeCloseTo(90, 3);
  });
  it('hang their cables from arm to arm on the same side, also between towers that are turned round', () => {
    const lines = cablesOf(a, b);
    expect(lines).toHaveLength(7); // the earth wire and three on each side
    for (const l of lines.slice(1)) {
      expect(Math.sign(l[0]!.x)).toBe(Math.sign(l.at(-1)!.x));
      const low = Math.min(...l.map((v) => v.y));
      expect(low).toBeLessThan((l[0]!.y + l.at(-1)!.y) / 2 - 5);
      expect(low).toBeGreaterThan(42 + 12); // over a road
    }
  });
  it('stay light, and only what is near is drawn', () => {
    for (const d of DESIGNS) {
      expect(towerBars(d, true).length).toBeLessThan(240);
      expect(towerBars(d, false).length).toBeLessThan(75);
    }
    const p = new Power({ credit: '', towers: [a, b, [9000, 0, 40, 1, 30, 0]], spans: [[0, 1]], turbines: [[500, 0, 40, 70, 30]] });
    const camera = new THREE.PerspectiveCamera();
    const count = (): number => p.group.children.reduce((n, o) => n + (o instanceof THREE.InstancedMesh ? o.count : 0), 0);
    const cables = (): boolean => p.group.children.some((o) => o.name === 'cables');
    expect(p.tooFar(0, 0)).toBe(true); // before the first picture nothing is
    camera.position.set(0, 50, 100);
    p.update(camera, 0);
    expect([count(), cables(), p.tooFar(0, 0), p.tooFar(9000, 0)]).toEqual([2, true, false, true]);
    camera.position.x = 9000;
    p.update(camera, 0);
    expect([count(), cables()]).toEqual([1, false]);
  });
});
