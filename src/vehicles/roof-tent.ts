// The tent on the roof of the big off-roader: what is drawn follows the car (its view asks `roofTentOf`), and so does what is solid.
import * as THREE from 'three';
import type { Car } from '../player/car';
import { MAT, Sketch } from './sketch';

export type RoofTent = 'off' | 'closed' | 'open';

const states = new WeakMap<Car, RoofTent>();
export const roofTentOf = (car: Car): RoofTent => states.get(car) ?? 'off';

/** Metres above the ground: where the box stands, top of the closed box, top of the unfolded tent. */
export const TENT = { floor: 1.835, closed: 2.09, open: 2.98, z: 0.55 };
/** Unfolded it hangs over the right side of the car as far as this. */
const REACH = 1.85;

/**
 * `player.car` of the kind `suv_turbo`: takes the tent off, puts the closed box on, or unfolds it. Unfolding only
 * works standing still; returns whether it was done. A new car (`swapCar`) comes without the tent.
 */
export function setRoofTent(car: Car, state: RoofTent): boolean {
  if (car.profile.id !== 'suv_turbo' || (state === 'open' && car.speed() > 0.5)) return false;
  states.set(car, state);
  const { floor, closed, open, z } = TENT;
  const box = (x0: number, x1: number, y0: number, y1: number) => ({ half: { x: (x1 - x0) / 2, y: (y1 - y0) / 2, z: 0.66 }, at: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - car.rideHeight, z } });
  car.setLoad(state === 'off' ? [] : state === 'closed' ? [box(-0.61, 0.61, 1.72, closed)] : [box(-0.61, REACH, floor, open)]);
  return true;
}

const shell = new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.55 });
const cover = new THREE.MeshStandardMaterial({ color: 0xc9cac4, roughness: 0.5, side: THREE.DoubleSide });
const cloth = new THREE.MeshStandardMaterial({ color: 0x8d8a68, roughness: 0.95, side: THREE.DoubleSide });
const flap = new THREE.MeshStandardMaterial({ color: 0x5c5b44, roughness: 0.95, side: THREE.DoubleSide });

const bars = (s: Sketch): Sketch => {
  for (const z of [TENT.z - 0.42, TENT.z + 0.42]) s.box(MAT.dullSteel, [1.4, 0.03, 0.055], [0, TENT.floor - 0.03, z], undefined, 0.01);
  return s;
};

/** Both states as groups in the car's frame, hidden. */
export function tentViews(): Record<'closed' | 'open', THREE.Group> {
  const { floor, z } = TENT;
  const box = bars(new Sketch())
    .box(shell, [1.2, 0.1, 1.3], [0, floor + 0.045, z], undefined, 0.03)
    .box(cover, [1.22, 0.15, 1.32], [0, floor + 0.175, z], undefined, 0.055)
    .box(MAT.black, [1.225, 0.014, 1.325], [0, floor + 0.098, z]);
  for (const x of [-0.35, 0.35]) box.box(MAT.black, [0.035, 0.17, 0.012], [x, floor + 0.12, z - 0.664]).box(MAT.black, [0.035, 0.17, 0.012], [x, floor + 0.12, z + 0.664]);

  // unfolded: the other half of the floor stands out to the right, the cloth over both like a house
  const [l, r, y0, wall, ridge] = [-0.6, REACH, floor + 0.08, floor + 0.62, TENT.open];
  const mid = (l + r) / 2;
  const half = 0.65;
  const t = bars(new Sketch())
    .box(shell, [1.2, 0.08, 1.3], [0, floor + 0.04, z], undefined, 0.02)
    .box(shell, [REACH - 0.62, 0.05, 1.3], [(REACH + 0.62) / 2, floor + 0.055, z], undefined, 0.02);
  const face = (m: THREE.Material, points: [number, number, number][]): void => {
    const g = new THREE.BufferGeometry();
    const p = points.slice(2).flatMap((_, i) => [points[0]!, points[i + 1]!, points[i + 2]!]).flat();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    t.add(m, g);
  };
  for (const d of [-1, 1]) {
    const e = z + d * half;
    face(cloth, [[l, y0, e], [r, y0, e], [r, wall, e], [mid, ridge - 0.02, e], [l, wall, e]]);
    face(flap, [[mid - 0.3, y0 + 0.25, e + d * 0.006], [mid + 0.3, y0 + 0.25, e + d * 0.006], [mid + 0.3, wall + 0.05, e + d * 0.006], [mid - 0.3, wall + 0.05, e + d * 0.006]]);
  }
  for (const [x, dir] of [[l, -1], [r, 1]] as const) {
    face(cloth, [[x, y0, z - half], [x, y0, z + half], [x, wall, z + half], [x, wall, z - half]]);
    // the roof comes out a hand's breadth over the wall
    face(cover, [[mid, ridge, z - half - 0.05], [mid, ridge, z + half + 0.05], [x + dir * 0.12, wall - 0.03, z + half + 0.05], [x + dir * 0.12, wall - 0.03, z - half - 0.05]]);
  }
  face(flap, [[r + 0.008, y0 + 0.03, z - 0.3], [r + 0.008, y0 + 0.03, z + 0.3], [r + 0.008, wall - 0.05, z + 0.3], [r + 0.008, wall - 0.05, z - 0.3]]);
  // the ladder also carries the outer half
  const [top, foot] = [[r + 0.02, floor + 0.06], [r + 0.5, 0.02]] as const;
  for (const d of [-0.2, 0.2]) t.tube(MAT.steel, [top[0], top[1], z + d], [foot[0], foot[1], z + d], 0.018, 8);
  for (let i = 1; i < 7; i++) {
    const k = i / 7;
    t.tube(MAT.steel, [top[0] + (foot[0] - top[0]) * k, top[1] + (foot[1] - top[1]) * k, z - 0.2], [top[0] + (foot[0] - top[0]) * k, top[1] + (foot[1] - top[1]) * k, z + 0.2], 0.014, 8);
  }
  const views = { closed: box.build('roof_tent_closed'), open: t.build('roof_tent_open') };
  views.closed.visible = views.open.visible = false;
  return views;
}
