// The bodies of trams and trains: whole numbers of triangles, inside their measures, and light ones for far away.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LOW, OLD, PAIR } from '../../src/traffic/rails/train';
import { collectorArms, collectorAt } from '../../src/traffic/stock/lightrail';
import { LENGTH, LOWERED, RAISED, part, reachAt, type PartId } from '../../src/traffic/stock/parts';
import { RAIL_FAR, SHAPES, StockView, checked, numberOf } from '../../src/traffic/stock/view';
import { CONTACT } from '../../src/world/tram-wires/plan';

const RAIL = (Object.keys(LENGTH) as PartId[]).filter((id) => !id.startsWith('bus'));
const triangles = (shape: ReturnType<(typeof SHAPES)[PartId]>): number => Object.values(shape).reduce((n, g) => n + g!.getAttribute('position').count / 3, 0);

describe('bodies on rails', () => {
  it.each(RAIL)('%s has only sound numbers, keeps to its length and is light from afar', (id) => {
    const [near, far] = [SHAPES[id](), SHAPES[id](true)];
    for (const shape of [near, far]) for (const g of Object.values(shape)) for (const name of ['position', 'normal', 'color']) {
      const a = g!.getAttribute(name);
      expect(a.array.every(Number.isFinite), name).toBe(true);
      if (name === 'normal') for (let i = 0; i < a.count; i++) expect(Math.hypot(a.getX(i), a.getY(i), a.getZ(i))).toBeCloseTo(1, 3);
    }
    expect(triangles(near)).toBeLessThan(8000);
    expect(triangles(far)).toBeLessThan(2200);
    expect(triangles(far)).toBeLessThan(triangles(near) / 2);
    const size = (s: typeof near): THREE.Vector3 => { s.paint!.computeBoundingBox(); return s.paint!.boundingBox!.getSize(new THREE.Vector3()); };
    // a joint may reach over to the next body: its bogie
    expect(size(near).z).toBeLessThan(LENGTH[id] + 2.6);
    expect(Math.abs(size(near).y - size(far).y)).toBeLessThan(0.35);
    // whoever has lamps has them from afar too
    expect(!!far.lamp).toBe(!!near.lamp);
  });

  it('takes the light body far away and the full one near by', () => {
    const view = new StockView(new THREE.Scene());
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 2000);
    const drawn = (z: number): string[] => {
      view.update([{ id: 1, parts: [{ ...part('u_front'), z: -z }], braking: false, display: 'U78 Hbf' }], camera);
      return view.group.children.filter((m) => m.visible && (m as THREE.InstancedMesh).count && (m.name === '' || m.name === undefined)).map((m) => String((m as THREE.InstancedMesh).geometry.getAttribute('position').count));
    };
    const [near, far] = [drawn(RAIL_FAR - 20), drawn(RAIL_FAR + 20)];
    expect(Math.max(...near.map(Number))).toBeGreaterThan(2 * Math.max(...far.map(Number)));
  });

  it('gives every car a number of its own, the same at both its ends', () => {
    const of = (fleet: number, bodies: readonly { id: PartId }[]): string[] => bodies.map((_, i) => numberOf({ id: 1, parts: bodies.map((b) => part(b.id)), braking: false, display: '', fleet }, i));
    const [a, b, c, d] = of(7, PAIR.bodies);
    expect([a, c]).toEqual([b, d]);
    expect(a).not.toBe(c);
    expect(of(8, PAIR.bodies)[0]).not.toBe(a);
    expect(new Set(Array.from({ length: 8 }, (_, i) => of(i, OLD.bodies)[0])).size).toBe(8);
    for (let i = 0; i < 9; i++) { const n = of(i, LOW.bodies); expect(n[0]).toBe(n.at(-1)); }
    expect(checked('143039')).toBe('143 039-6'); // as on the photograph
  });

  it('a long lens keeps the full body', () => {
    const view = new StockView(new THREE.Scene());
    const most = (fov: number): number => {
      const camera = new THREE.PerspectiveCamera(fov, 1.6, 0.1, 2000);
      view.update([{ id: 1, parts: [{ ...part('u_front'), z: -200 }], braking: false, display: 'U78 Hbf' }], camera);
      return Math.max(...view.group.children.filter((m) => m.visible && m.name === '').map((m) => (m as THREE.InstancedMesh).geometry.getAttribute('position').count));
    };
    expect(most(20)).toBeGreaterThan(2 * most(60));
  });

  it('the U lines run two high-floor cars that fit between the platforms', () => {
    expect(PAIR.bodies.map((b) => b.id)).toEqual(['u_front', 'u_rear', 'u_front', 'u_rear']);
    const EDGE = 1.42; // from the middle of the track, tools/traffic/underground.py
    const TUBE = 4.4;
    for (const id of ['u_front', 'u_rear'] as const) {
      const p = SHAPES[id]().paint!.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) < 1) expect(Math.abs(p.getX(i))).toBeLessThan(EDGE);
        expect(p.getY(i)).toBeLessThan(TUBE);
      }
    }
  });

  it('every collector ends just under the wire of the trams, and that of the U cars comes down before a tunnel', () => {
    const top = (g: THREE.BufferGeometry): number => { g.computeBoundingBox(); return g.boundingBox!.max.y; };
    const tops = (['low_mid', 'new_long', 'old_front'] as const).map((id) => top(SHAPES[id]().paint!));
    const arms = collectorArms().paint!;
    tops.push(top(arms.clone().applyMatrix4(collectorAt(RAISED, new THREE.Matrix4()))));
    for (const y of tops) expect(CONTACT - y, tops.join(' ')).toBeGreaterThan(0);
    for (const y of tops) expect(CONTACT - y).toBeLessThan(0.03);
    expect(top(arms.clone().applyMatrix4(collectorAt(LOWERED, new THREE.Matrix4())))).toBeLessThan(4.4);
    const at = [0, 150, 163, 187, 188, 300, 400, 412, 424, 437, 600].map((s) => reachAt([200, 400], s));
    expect([at[0], at[1], at[10]]).toEqual([RAISED, RAISED, RAISED]);
    expect(at.slice(4, 8)).toEqual([LOWERED, LOWERED, LOWERED, LOWERED]);
    expect(at[8]).toBeGreaterThan(LOWERED);
  });
});
