// What a car is for the physics against what one sees of it: nothing solid stands in the air.
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import { KINDS, STREET_KINDS, kindOf } from '../../../src/vehicles/kinds';
import { cornersOf, SOLIDS } from '../../../src/vehicles/solids';
import { drawnOf } from './drawn';
import { Ground } from './ground';

const road = [...KINDS.values(), ...STREET_KINDS.values()].filter((k) => k.group === 'car' || k.group === 'heavy');
/** Points all over the hull, seven centimetres apart. */
function surface(corners: number[]): THREE.Vector3[] {
  const points = Array.from({ length: corners.length / 3 }, (_, i) => new THREE.Vector3().fromArray(corners, i * 3));
  return new ConvexHull().setFromPoints(points).faces.flatMap((f) => {
    const [a, b, c] = [f.getEdge(0).head().point, f.getEdge(1).head().point, f.getEdge(2).head().point];
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.07));
    const out: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) out.push(a.clone().addScaledVector(b.clone().sub(a), i / n).addScaledVector(c.clone().sub(a), j / n));
    return out;
  });
}

describe('the solid car', () => {
  beforeAll(initPhysics);

  it.each(road.map((k) => k.id))('%s: stands nowhere more than 5 cm outside the drawn body, mirrors left out', (id) => {
    const drawn = drawnOf(kindOf(id));
    const parts = SOLIDS[id];
    expect(parts, 'measured').toBeDefined();
    let most = 0;
    for (const part of parts!) for (const p of surface(cornersOf(part))) most = Math.max(most, drawn.outside(p));
    expect(most).toBeLessThan(0.05);
  }, 60_000);

  it.each(road.map((k) => k.id))('%s: is long, wide and high enough that nothing drives into it unnoticed, and weighs what it did', (id) => {
    const k = kindOf(id);
    const c = new Ground().make(id);
    const { half, rideHeight } = c.frame;
    const at = SOLIDS[id]!.flat();
    // the metal itself may be shorter or lower than the old block was
    const seen = new THREE.Box3().setFromPoints(drawnOf(k).points);
    expect(Math.min(...at.map((s) => s[0]))).toBeLessThan(Math.max(-half.z, seen.min.z) + 0.2);
    expect(Math.max(...at.map((s) => s[0]))).toBeGreaterThan(Math.min(half.z, seen.max.z) - 0.2);
    expect(Math.max(...at.flatMap((s) => [s[2], s[4]]))).toBeGreaterThan(half.x - 0.1);
    expect(Math.max(...at.map((s) => s[3]))).toBeGreaterThan(Math.min(rideHeight + half.y, seen.max.y) - 0.12);
    expect(c.body.mass()).toBeCloseTo(k.profile.mass, 0);
    expect(c.body.numColliders()).toBe(SOLIDS[id]!.length);
  });

  it.each(road.filter((k) => k.group === 'car').map((k) => k.id))('%s: is solid nearly up to its roof, so that it does not lie in the ground overturned', (id) => {
    const drawn = drawnOf(kindOf(id));
    let roof = 0;
    // on both sides of the middle: an aerial is no roof
    for (let z = -1.5; z < 2.5; z += 0.05) roof = Math.max(roof, Math.min(drawn.top(-0.3, z), drawn.top(0.3, z)));
    expect(Math.max(...SOLIDS[id]!.flat().map((s) => s[3]))).toBeGreaterThan(roof - 0.18);
  }, 60_000);

  it('slides along a straight wall in pieces without stopping dead', () => {
    let dead = 0;
    let runs = 0;
    for (const id of ['estate', 'saloon_80s', 'coupe_v6', 'hatch']) for (const kmh of [50, 120]) for (const angle of [4, 10, 16]) {
      const g = new Ground();
      for (let k = -6; k < 8; k++) g.block(k * 30, 0.6, -5, 15, 0.9, 0.1);
      const turn = ((90 - angle) * Math.PI) / 180;
      const c = g.make(id, 0, 0, -turn);
      g.run(c, 1, {});
      c.body.setLinvel({ x: (Math.sin(turn) * kmh) / 3.6, y: 0, z: (-Math.cos(turn) * kmh) / 3.6 }, true);
      let [was, stopped] = [kmh / 3.6, false];
      g.run(c, 3, {}, () => {
        const v = c.body.linvel();
        const now = Math.hypot(v.x, v.z);
        stopped ||= was - now > was * 0.2 + 1;
        was = now;
        return false;
      });
      runs++;
      if (stopped) dead++;
    }
    // the physics library is not perfect there; the old block stopped in four of ten
    expect(dead, `of ${runs}`).toBeLessThanOrEqual(2);
  });
});
