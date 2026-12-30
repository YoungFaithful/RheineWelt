import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { busShapes, FAR_FROM as CARS, farBuses } from '../../../src/traffic/stock/buses';
import { nearCars } from '../../../src/world/near-cars';
import type { Shape } from '../../../src/traffic/stock/maker';
import { part } from '../../../src/traffic/stock/parts';
import { StockView } from '../../../src/traffic/stock/view';

/** Metres; the band behind it is 8 % wide. */
const FAR_FROM = nearCars.metres * CARS;

const triangles = (s: Shape): number => Object.values(s).reduce((n, g) => n + g.getAttribute('position').count / 3, 0);
const box = (s: Shape): THREE.Box3 => Object.values(s).reduce((b, g) => b.union(new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute)), new THREE.Box3());

describe('buses in the street', () => {
  it('do not flicker at the border: in full they stay so for some metres more', () => {
    const view = new StockView(new THREE.Scene());
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 2000);
    const p = Object.assign(part('bus'), { x: 0, y: 0, z: 0, heading: 0 });
    const bus = { id: 1, parts: [p], braking: false, display: '730' };
    const full = (away: number): boolean => {
      p.z = -away;
      view.update([bus], camera);
      return view.group.children.reduce((n, o) => n + (o.visible ? ((o as THREE.InstancedMesh).geometry.getAttribute('position').count / 3) * (o as THREE.InstancedMesh).count : 0), 0) > 10_000;
    };
    for (let i = 0; i < 400 && !full(20); i++);
    expect([FAR_FROM - 1, FAR_FROM + 3, FAR_FROM + 9, FAR_FROM + 3, FAR_FROM - 1].map(full)).toEqual([true, true, false, false, true]);
  });

  it('have a simple shape for the distance, as long and as high as the full one', () => {
    expect(triangles(farBuses['bus']!())).toBeLessThan(3000);
    expect(triangles(farBuses['bus_front']!()) + triangles(farBuses['bus_rear']!())).toBeLessThan(3000);
    for (const [id, near] of Object.entries(busShapes)) {
      const [a, b] = [box(near()), box(farBuses[id]!())];
      expect(Math.abs(a.max.z - b.max.z), id).toBeLessThan(0.2);
      expect(Math.abs(a.min.z - b.min.z), id).toBeLessThan(0.3);
      expect(Math.abs(a.max.y - b.max.y), id).toBeLessThan(0.35);
    }
  });

  it('change to it with the distance from the eye', () => {
    const view = new StockView(new THREE.Scene());
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 2000);
    const drawn = (away: number): number => {
      const p = Object.assign(part('bus'), { x: 0, y: 0, z: -away, heading: 0 });
      view.update([{ id: 1, parts: [p], braking: false, display: '730' }], camera);
      return view.group.children.reduce((n, o) => n + (o.visible ? ((o as THREE.InstancedMesh).geometry.getAttribute('position').count / 3) * (o as THREE.InstancedMesh).count : 0), 0);
    };
    // the full shape is built over several pictures; until then the simple one stands there
    const first = drawn(FAR_FROM - 5);
    expect(first).toBeGreaterThan(500);
    expect(first).toBeLessThan(3000);
    for (let i = 0; i < 400 && drawn(FAR_FROM + 9) && drawn(FAR_FROM - 5) < 3000; i++);
    expect(drawn(FAR_FROM - 5)).toBeGreaterThan(10_000);
    expect(drawn(FAR_FROM + 9)).toBeLessThan(3000);
    expect(drawn(FAR_FROM - 5)).toBeGreaterThan(10_000);
  });
});
