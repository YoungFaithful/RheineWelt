// The landing stages: a steel pontoon with pointed ends that floats on the river, bollards, a shelter, a board with the
// place's name, and where the map has none of its own a gangway to the quay. In the frame of a ship that lies there: bow
// upstream to −z, the water side is +x, the land −x. The gate is shut: nobody goes on board yet.
import * as THREE from 'three';
import { rgb, type Rect } from '../../world/market/shape';
import { PICTURE } from './look';
import { bar, bollards, type Built, C, flag, house, hull, outline, person, rail, type Rib, sign, slab, start } from './parts';

export interface StageSpec {
  id: string;
  sign: string;
  x: number;
  z: number;
  length: number;
  /** Where the gangway comes ashore (x, height, z); null = the map has its own. */
  shore: readonly [number, number, number] | null;
}

/** Half the breadth of a pontoon, and its deck over the water. */
export const HALF = 3.6;
export const DECK = 0.85;

export function pontoon(length: number, place: Rect, operator: Rect, seed: number): Built {
  const b = start();
  const { shape: s, fine } = b;
  const h = length / 2;
  const frame: Rib[] = [[0, 0.7], [1.6, 2.3], [3.4, HALF], [length - 3.4, HALF], [length - 1.6, 2.3], [length, 0.7]].map(([u, w]) => ({ z: -h + u!, foot: w! - 0.12, edge: w!, deck: DECK, above: 0.06 }));
  hull(s, frame, { under: C.antifouling, side: C.dark, above: C.dark, deck: C.steel, line: 0.08, deckRect: PICTURE.planks });
  for (const z of [-h + 5, 0, h - 5]) bollards(s, HALF - 0.6, DECK, z), bar(s, [HALF + 0.12, 0.7, z + 1.6], [HALF + 0.12, -0.3, z + 1.6], 0.28, C.black);
  for (const z of [-h + 2, h - 2]) bollards(s, 0, DECK, z);
  // the shelter: a roof on posts, glass behind the bench
  const z0 = -h + 9;
  for (const [x, z] of [[-3, z0 - 3], [-3, z0 + 3], [-0.6, z0 - 3], [-0.6, z0 + 3]] as const) bar(s, [x, DECK, z], [x, DECK + 2.5, z], 0.06, C.white);
  slab(s, -1.8, DECK + 2.5, z0, 3.3, 7, C.white, 0.16);
  house(s, -3, DECK + 0.4, z0, 0.06, 1.9, 5.8, C.full, PICTURE.saloon, undefined, 1.4);
  for (const y of [0.45, 0.85]) fine.box(-2.5 - (y > 0.5 ? 0.24 : 0), DECK + y, z0, y > 0.5 ? 0.06 : 0.45, 0.06, 4.6, C.wood);
  // ticket hut and boards
  house(s, -1.9, DECK, h - 8, 2.2, 2.4, 2.6, C.white, PICTURE.cabins, PICTURE.cabins, 0.7);
  slab(s, -1.9, DECK + 2.4, h - 8, 2.7, 3.1, C.blue, 0.14);
  for (const x of [HALF - 0.75, -HALF + 0.2]) {
    const up = DECK + 2.35;
    for (const z of [-2, 2]) bar(s, [x, DECK, z], [x, up + 1.3, z], 0.05, C.white);
    sign(s, 1, x + 0.05, up + 0.62, 0, 4.2, 0.62, place, 0, 1.5);
    sign(s, -1, -(x - 0.05), up + 0.62, 0, 4.2, 0.62, place, 0, 1.5);
    sign(s, 1, x + 0.05, up + 0.05, 0, 4.2, 0.5, operator, 0, 1.2);
    sign(s, -1, -(x - 0.05), up + 0.05, 0, 4.2, 0.5, operator, 0, 1.2);
  }
  rail(fine, [[-HALF + 0.1, DECK, -h + 3.4], [-HALF + 0.1, DECK, -1.4]]);
  rail(fine, [[-HALF + 0.1, DECK, 1.4], [-HALF + 0.1, DECK, h - 3.4]]);
  sign(s, -1, HALF - 0.05, DECK + 0.3, h - 4.6, 0.7, 0.7, PICTURE.lifebuoy);
  for (const z of [-h + 4.4, h - 4.4]) {
    bar(s, [-0.2, DECK, z], [-0.2, DECK + 4.2, z], 0.06, C.dark);
    s.box(0.2, DECK + 4.2, z, 0.9, 0.12, 0.28, C.dark);
    s.box(0.4, DECK + 4.12, z, 0.4, 0.05, 0.22, rgb(0xfff2d8), 8);
    b.lamps.push({ x: 0.4, y: DECK + 4.05, z, colour: [1.5, 1.2, 0.75] });
  }
  flag(s, 0, DECK + 0.1, h - 1.3, 1.1);
  // people who wait for the ship
  (['stands', 'cup', 'sits', 'stands', 'sits', 'leans'] as const).forEach((p, i) => person(fine, p === 'sits' ? -2.5 : 0.4 + (i % 3) * 0.7, p === 'sits' ? DECK + 0.46 : DECK, z0 - 2 + i * 1.1 + (p === 'sits' ? 0 : 3), p === 'sits' ? -Math.PI / 2 : i, p, seed * 9 + i));
  b.outlines.push(outline(frame));
  b.solids.push({ x0: -3, x1: -0.7, y1: DECK + 2.4, z0: h - 9.4, z1: h - 6.6 });
  return b;
}

/** The gangway, lying along −x from 0 (the pontoon) to `length` (the quay): two solid sides as girders, a deck, a shut gate at the quay. */
export function gangway(length: number, operator: Rect): Built {
  const b = start();
  const { shape: s, fine } = b;
  const w = 1.15;
  s.box(-length / 2, -0.08, 0, length, 0.16, 2 * w, C.steel);
  for (const z of [-w, w]) {
    const n = Math.max(2, Math.round(length / 2));
    // a girder that is highest in the middle
    for (let i = 0; i < n; i++) {
      const [a, c] = [i / n, (i + 1) / n];
      const y = (t: number): number => 0.75 + 0.75 * Math.sin(Math.PI * t);
      const q = [[-length * c, -0.2, z], [-length * a, -0.2, z], [-length * a, y(a), z], [-length * c, y(c), z]] as const;
      s.quad(q[0], q[1], q[2], q[3], C.grey);
      s.quad(q[1], q[0], q[3], q[2], C.grey);
      bar(s, q[3], q[2], 0.07, C.white);
      s.box(-length * a, y(a) / 2, z + Math.sign(z) * 0.05, 0.08, y(a), 0.1, C.steel);
    }
    const k = Math.min(6, length * 0.6);
    const [m, y0, y1, o] = [-length / 2, 0.45, 1.15, z + Math.sign(z) * 0.13];
    if (z > 0) s.quad([m - k / 2, y0, o], [m + k / 2, y0, o], [m + k / 2, y1, o], [m - k / 2, y1, o], C.full, 0.6, operator);
    else s.quad([m + k / 2, y0, o], [m - k / 2, y0, o], [m - k / 2, y1, o], [m + k / 2, y1, o], C.full, 0.6, operator);
  }
  for (const z of [-w, w]) s.box(-length + 0.2, 1.1, z, 0.12, 2.3, 0.12, C.dark);
  for (let i = 0; i <= 8; i++) bar(fine, [-length + 0.2, 0.05, -w + (2 * w * i) / 8], [-length + 0.2, 2, -w + (2 * w * i) / 8], 0.025, C.dark);
  for (const y of [0.15, 1.05, 2]) bar(s, [-length + 0.2, y, -w], [-length + 0.2, y, w], 0.035, C.dark);
  return b;
}

/** Lays the gangway, built `length` metres long, from the pontoon's edge to the shore, whatever the river does. */
export function layGangway(mesh: THREE.Object3D, from: THREE.Vector3, shore: readonly [number, number, number], length: number): void {
  const [dx, dy, dz] = [shore[0] - from.x, shore[1] - from.y, shore[2] - from.z];
  mesh.position.copy(from);
  mesh.rotation.set(0, Math.atan2(dz, -dx), -Math.atan2(dy, Math.hypot(dx, dz)), 'YXZ');
  mesh.scale.x = Math.hypot(dx, dy, dz) / length;
}
