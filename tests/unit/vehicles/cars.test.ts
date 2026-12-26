// The cars made in code: weight, pull, top speed, brakes, bends, the tail of the rear-engined one, names, shapes.
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { usePrivateNames, useRealNames } from '../../../src/core/names';
import { initPhysics } from '../../../src/player/physics';
import { kindOf } from '../../../src/vehicles/kinds';
import { TENT, roofTentOf, setRoofTent, type RoofTent } from '../../../src/vehicles/roof-tent';
import { rect, shell } from '../../../src/vehicles/shell';
import { MAT, Sketch } from '../../../src/vehicles/sketch';
import { Ground, circle, kmh, push, stopsIn } from './ground';

beforeAll(initPhysics);
afterEach(() => usePrivateNames(null));

/** kg, driven wheels, km/h, seconds to 100, metres to stop from 100, turning circle (middle of the body), drawn [wide without mirrors, high, long]. */
const REAL = {
  suv_turbo: { mass: 2400, driven: 'all', top: 265, to100: 5.6, stop: [36, 50], circle: [7, 13], size: [1.93, 1.75, 4.7] },
  gt_track: { mass: 1400, driven: 'rear', top: 305, to100: 4.5, stop: [29, 42], circle: [7, 12], size: [1.77, 1.28, 4.43] },
  saloon_80s: { mass: 1100, driven: 'rear', top: 200, to100: 9.8, stop: [38, 55], circle: [6, 12], size: [1.65, 1.38, 4.33] },
  saloon_diesel: { mass: 1400, driven: 'rear', top: 145, to100: 22, stop: [42, 62], circle: [6, 12], size: [1.79, 1.44, 4.73] },
  mini_retro: { mass: 1200, driven: 'front', top: 218, to100: 7.8, stop: [36, 50], circle: [6, 12], size: [1.68, 1.41, 3.7] },
  hatch_turbo: { mass: 1400, driven: 'front', top: 235, to100: 7.2, stop: [36, 50], circle: [6, 12], size: [1.76, 1.48, 4.25] },
  roadster: { mass: 1070, driven: 'rear', top: 205, to100: 8.6, stop: [35, 49], circle: [5, 11], size: [1.66, 1.19, 3.98] },
  rally_awd: { mass: 1420, driven: 'all', top: 250, to100: 5.4, stop: [31, 45], circle: [6, 12], size: [1.77, 1.45, 4.53] },
  coupe_v6: { mass: 1530, driven: 'rear', top: 250, to100: 6, stop: [32, 46], circle: [7, 12], size: [1.8, 1.32, 4.33] },
  muscle_v8: { mass: 1620, driven: 'rear', top: 240, to100: 6, stop: [38, 53], circle: [7, 13], size: [1.86, 1.39, 4.83] },
  coupe_six: { mass: 1570, driven: 'rear', top: 262, to100: 5.3, stop: [31, 45], circle: [7, 13], size: [1.77, 1.37, 4.52] },
  coupe_biturbo: { mass: 1570, driven: 'rear', top: 275, to100: 5.2, stop: [32, 46], circle: [7, 13], size: [1.8, 1.29, 4.53] },
  saloon_v8: { mass: 1840, driven: 'rear', top: 285, to100: 4.9, stop: [33, 47], circle: [7, 13], size: [1.82, 1.46, 4.88] },
  wedge_v10: { mass: 1530, driven: 'all', top: 312, to100: 4.3, stop: [28, 41], circle: [7, 13], size: [1.9, 1.17, 4.33] },
  hatch_2000: { mass: 1400, driven: 'front', top: 222, to100: 8.6, stop: [36, 50], circle: [6, 12], size: [1.7, 1.42, 4.15] }, // a step below hatch_turbo
  saloon_1997: { mass: 1500, driven: 'front', top: 220, to100: 9.2, stop: [36, 51], circle: [6, 13], size: [1.77, 1.43, 4.8] },
  proto_silver: { mass: 980, driven: 'rear', top: 330, to100: 3, stop: [16, 27], circle: [8, 14], size: [1.96, 1.14, 4.66] },
  flat_twelve: { mass: 880, driven: 'rear', top: 350, to100: 3.2, stop: [24, 38], circle: [6, 13], size: [1.94, 1.04, 4.14] },
  gt_sixties: { mass: 1080, driven: 'rear', top: 320, to100: 4.2, stop: [29, 43], circle: [7, 13], size: [1.76, 1.07, 4.12] },
} as const;
const ids = Object.keys(REAL) as (keyof typeof REAL)[];

describe('the cars made in code', () => {
  it.each(ids)('%s: drives like the real one', (id) => {
    const r = REAL[id];
    const g = new Ground();
    const k = kindOf(id);
    const c = g.make(id, 0, 5900);
    expect(k.profile.mass).toBe(r.mass);
    expect(c.body.mass()).toBeCloseTo(r.mass, 0);
    expect(k.profile.driven).toBe(r.driven);
    expect(c.wheelsOnGround()).toBe(4);
    expect(Math.abs(c.position().y - c.rideHeight), 'stands at its ride height').toBeLessThan(0.04);
    expect(Math.abs(c.forward().y), 'stands level').toBeLessThan(0.012);
    let to100 = 0;
    g.run(c, 110, { throttle: 1 }, (t) => {
      if (kmh(c) >= 100 && !to100) to100 = t;
      return c.position().z < -5500;
    });
    const top = kmh(c);
    c.placeUpright(0, 3000, 0);
    g.run(c, 1.5, null);
    const stop = stopsIn(g, c, 100);
    let up = 1;
    for (const steer of [1, -1]) {
      c.placeUpright(0, 0, 0);
      push(c, 90);
      g.run(c, 4, { throttle: 0.4, steer }, () => void (up = Math.min(up, c.upY())));
    }
    c.placeUpright(0, 0, 0);
    g.run(c, 1.5, null);
    const round = circle(g, c);
    console.log(`${id}: top ${top.toFixed(0)}, 0-100 ${to100.toFixed(1)} s, stops from 100 in ${stop.toFixed(1)} m, circle ${round.toFixed(1)} m, upright ${up.toFixed(3)}`);
    expect(top).toBeGreaterThan(r.top * 0.96);
    expect(top).toBeLessThan(r.top * 1.02);
    expect(to100).toBeGreaterThan(r.to100 * 0.92);
    expect(to100).toBeLessThan(r.to100 * 1.08);
    expect(stop).toBeGreaterThan(r.stop[0]);
    expect(stop).toBeLessThan(r.stop[1]);
    expect(round).toBeGreaterThan(r.circle[0]);
    expect(round).toBeLessThan(r.circle[1]);
    expect(up).toBeGreaterThan(0.95);
  });

  it('foot off the gas in a fast bend: the tail of the rear-engined car steps out and comes back, the off-roader stays put', () => {
    const slide = (id: string): { most: number; after: number } => {
      const g = new Ground();
      const c = g.make(id);
      push(c, 95);
      g.run(c, 1.2, { throttle: 0.5, steer: 0.8 });
      let most = 0;
      g.run(c, 1.3, { throttle: 0, steer: 0.8 }, () => void (most = Math.max(most, Math.abs(c.slipAngle()))));
      g.run(c, 2, { throttle: 0.3, steer: 0 });
      return { most, after: Math.abs(c.slipAngle()) };
    };
    const [gt, suv] = [slide('gt_track'), slide('suv_turbo')];
    console.log(`lifting off: rear-engined ${(gt.most * 57.3).toFixed(0)}°, then ${(gt.after * 57.3).toFixed(0)}°; off-roader ${(suv.most * 57.3).toFixed(0)}°`);
    expect(gt.most).toBeGreaterThan(suv.most + 0.08);
    expect(gt.most).toBeLessThan(0.9);
    expect(gt.after).toBeLessThan(0.1);
  });

  it.each(ids)('%s: full throttle out of a bend: the tail may come out, but never round, and it catches itself', (id) => {
    const g = new Ground();
    const c = g.make(id);
    push(c, 55);
    let [most, up] = [0, 1];
    g.run(c, 3, { throttle: 1, steer: 0.7 }, () => {
      most = Math.max(most, Math.abs(c.slipAngle()));
      up = Math.min(up, c.upY());
    });
    g.run(c, 2.5, { throttle: 0.4, steer: 0 });
    const after = Math.abs(c.slipAngle());
    console.log(`${id}: slides ${(most * 57.3).toFixed(0)}°, then ${(after * 57.3).toFixed(1)}°`);
    expect(most).toBeLessThan(0.9);
    expect(after).toBeLessThan(0.1);
    expect(up).toBeGreaterThan(0.95);
  });

  it.each(ids)('%s: the clear height is real: under a beam a hand above it, stuck below its body', (id) => {
    const k = kindOf(id);
    const { rideHeight, half } = k.profile.frame!;
    expect(rideHeight + half.y).toBeLessThanOrEqual(k.height);
    // the slope of the windscreen presses the car down on its springs: a beam only just too low lets it duck under
    for (const [h, passes] of [[k.height + 0.1, true], [rideHeight + half.y - 0.2, false]] as const) {
      const g = new Ground();
      g.block(0, h + 1, 0, 8, 1, 3);
      const c = g.make(id, 0, 20);
      g.run(c, 14, { throttle: 0.4 }, () => c.position().z < -12);
      expect(c.position().z < -8, `${id} under ${h.toFixed(2)} m`).toBe(passes);
    }
  });

  it.each(ids)('%s: the drawn car has the real size and no lettering, all its lamps work', (id) => {
    const r = REAL[id];
    const v = kindOf(id).view(null as never);
    for (const n of ['closed', 'open']) v.root.getObjectByName(`roof_tent_${n}`)?.removeFromParent();
    const size = new THREE.Box3().setFromObject(v.body, true).getSize(new THREE.Vector3());
    let faces = 0;
    v.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      faces += (m.geometry.index ?? m.geometry.getAttribute('position')).count / 3; // body paint shares its points
      const p = m.geometry.getAttribute('position').array;
      expect(p.every(Number.isFinite)).toBe(true);
    });
    console.log(`${id}: drawn ${size.toArray().map((n) => n.toFixed(2)).join(' x ')}, ${Math.round(faces)} faces`);
    expect(size.x).toBeGreaterThan(r.size[0]);
    expect(size.x).toBeLessThan(r.size[0] + 0.42); // mirrors
    expect(Math.abs(size.z - r.size[2])).toBeLessThan(0.15);
    expect(faces).toBeLessThan(95_000);
    expect(v.wheels).toHaveLength(4);
    for (const lamp of ['head', 'tail', 'brake']) expect(() => v.setLamp(lamp, 1)).not.toThrow();
  });

  // the open two-seaters have no roof to hit
  it.each(ids.filter((id) => id !== 'roadster' && id !== 'proto_silver'))('%s: the driver has room for his head (the figure is 1.1 m from its seat point to its hair)', (id) => {
    const { profile, view } = kindOf(id);
    const v = view(null as never);
    v.root.updateMatrixWorld(true);
    const { x, y, z } = profile.seat;
    const hit = new THREE.Raycaster(new THREE.Vector3(x, 5, z + 0.08), new THREE.Vector3(0, -1, 0)).intersectObject(v.body, true).find((h) => !h.object.parent?.name.startsWith('roof_tent'))!;
    // in the two low racing coupes he leans back (`lyingDriver` in models/racers.ts)
    expect(hit.point.y - y).toBeGreaterThan(['flat_twelve', 'gt_sixties'].includes(id) ? 1.07 : 1.12);
  });

  it('roof tent: drawn as the car has it, solid as high as it is, no change to the driving', () => {
    const under = (state: RoofTent, h: number): boolean => {
      const g = new Ground();
      g.block(0, h + 1, 0, 8, 1, 3);
      const c = g.make('suv_turbo', 0, 20);
      expect(setRoofTent(c, state)).toBe(true);
      expect(c.body.mass()).toBeCloseTo(2400, 0);
      g.run(c, 14, { throttle: 0.4 }, () => c.position().z < -12);
      return c.position().z < -8;
    };
    expect([under('off', 1.95), under('closed', 1.95), under('closed', TENT.closed + 0.1), under('open', TENT.closed + 0.1), under('open', TENT.open + 0.12)]).toEqual([true, false, true, false, true]);

    const g = new Ground();
    const c = g.make('suv_turbo', 0, 500);
    const v = kindOf('suv_turbo').view(null as never);
    const seen = (): boolean[] => (v.animate!(c, 0, 1), ['closed', 'open'].map((n) => v.root.getObjectByName(`roof_tent_${n}`)!.visible));
    expect(seen()).toEqual([false, false]);
    setRoofTent(c, 'closed');
    expect(seen()).toEqual([true, false]);
    push(c, 30);
    expect(setRoofTent(c, 'open'), 'not while driving').toBe(false);
    expect(roofTentOf(c)).toBe('closed');
    g.run(c, 4, { handbrake: true });
    expect(setRoofTent(c, 'open')).toBe(true);
    expect(seen()).toEqual([false, true]);
    setRoofTent(c, 'off');
    expect(seen()).toEqual([false, false]);
    expect(setRoofTent(g.make('hatch', 9, 0), 'closed'), 'only this car').toBe(false);
  });

  it('invented names by default, real ones only when asked for, the private list first', () => {
    // the public repository does not have the file with the real names: then the invented ones stay
    const real = Object.values(import.meta.glob<Record<string, string>>('../../../src/vehicles/real-names.private.ts', { eager: true, import: 'REAL_NAMES' }))[0] ?? {};
    const invented = new Map(ids.map((id) => [id, kindOf(id).name]));
    for (const id of ids) expect(kindOf(id).name).toBe(kindOf(id).profile.name);
    for (const n of Object.values(real)) expect([...invented.values()]).not.toContain(n);
    expect(kindOf('gt_track').name).toBe('Falkner Ring');
    useRealNames(true);
    for (const id of ids) expect(kindOf(id).name).toBe(real[id] ?? invented.get(id));
    usePrivateNames({ 'vehicle:suv_turbo': 'Echter Name' });
    expect(kindOf('suv_turbo').name).toBe('Echter Name');
    usePrivateNames(null);
    useRealNames(false);
  });
});

it('shell: a hole takes away exactly its area, a window keeps it', () => {
  const measure = (mat: THREE.Material | null): number => {
    const s = new Sketch();
    shell(s, { bend: (a, b, c) => [a, b, c * 4], a: [-1, 0, 1], b: [0, 0.3, 1], c: [0, 0.4, 1], mat: MAT.black, cuts: [{ face: 'side', shape: rect(1, 0.2, 2, 0.7), mat }] });
    let sum = 0;
    s.build().traverse((o) => {
      const p = (o as THREE.Mesh).geometry?.getAttribute('position');
      if (!p) return;
      const v = [0, 1, 2].map(() => new THREE.Vector3());
      for (let i = 0; i < p.count; i += 3) {
        v.forEach((q, j) => q.fromBufferAttribute(p, i + j));
        sum += v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!)).length() / 2;
      }
    });
    return sum;
  };
  expect(measure(MAT.glass)).toBeCloseTo(2 * 4 + 2 * 2 + 8, 4);
  expect(measure(null)).toBeCloseTo(20 - 2 * 0.5, 4);
});
