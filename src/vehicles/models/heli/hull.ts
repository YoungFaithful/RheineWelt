// The helicopter's hull: one skin lofted through cross sections from the nose over cabin and engine into the tail boom.
import * as THREE from 'three';
import { MAT, type Sketch } from '../../sketch';
import { curve, even, rounded, type Cut, type P2 } from '../../shell';
import { DARK, cut, gap, loft, pane } from '../loft';

export { DARK };
const TIP = -1.77;
const END = 4.78;

const boom = (z: number): number => 1.42 + (z - 0.95) * 0.0474;
export const { deg, skin, at, beside, room, level, cutHull, onSkin, lining } = loft({
  tip: TIP, end: END, round: 0.72, rows: 40, rings: 44,
  wide: [[TIP, 0], [-1.7, 0.205], [-1.6, 0.35], [-1.45, 0.49], [-1.2, 0.62], [-0.9, 0.695], [-0.5, 0.725], [0, 0.71], [0.5, 0.635], [1, 0.47], [1.4, 0.315], [1.8, 0.215], [2.3, 0.168], [END, 0.085]],
  middle: [[TIP, 0.8], [-1.2, 0.84], [-0.5, 0.9], [0, 0.97], [0.6, 1.1], [1.2, 1.32], [1.8, 1.445], [2.3, boom(2.3)], [END, boom(END)]],
  top: [[TIP, 0.8], [-1.7, 1.04], [-1.6, 1.21], [-1.45, 1.375], [-1.25, 1.52], [-1, 1.655], [-0.7, 1.765], [-0.3, 1.845], [0.1, 1.88], [0.5, 1.865], [0.9, 1.8], [1.4, 1.705], [1.8, 1.67], [2.3, 1.655], [END, 1.695]],
  under: [[TIP, 0.8], [-1.7, 0.625], [-1.6, 0.53], [-1.45, 0.445], [-1.2, 0.365], [-0.8, 0.31], [-0.3, 0.3], [0.2, 0.33], [0.6, 0.45], [1, 0.72], [1.4, 1.03], [1.8, 1.24], [2.3, 1.315], [END, 1.505]],
  upper: [[TIP, 1], [-1.4, 0.95], [-0.8, 0.84], [0.4, 0.82], [1.6, 0.95], [2.3, 1]],
  lower: [[TIP, 1], [-1.4, 0.92], [-0.8, 0.76], [0.4, 0.78], [1.6, 0.95], [2.3, 1]],
});

/** The door, its foremost lower corner first; z and height. */
const DOOR: readonly P2[] = [[-1.0, 0.54], [-1.06, 0.98], [-0.9, 1.38], [-0.73, 1.61], [-0.16, 1.7], [-0.12, 1.1], [-0.18, 0.54]];
export const GRILLE = { z0: 0.76, z1: 1.14, y0: 1.14, y1: 1.46 };

function cuts(): Cut[] {
  const list: Cut[] = [];
  // a light line that starts thin at the nose and runs up into the boom
  const mid = curve([[-1.6, 0.86], [-1, 0.79], [0, 0.8], [0.7, 0.94], [1.4, 1.27], [2.2, 1.45], [4.3, 1.585]]);
  const half = curve([[-1.6, 0.004], [-1, 0.026], [0.4, 0.05], [1.6, 0.042], [4.3, 0.022]]);
  const steps = even(-1.6, 4.3, 18);
  for (let i = 0; i + 1 < steps.length; i++) {
    const [a, b] = [steps[i]!, steps[i + 1]!];
    list.push(...cut(MAT.white, [at(a, mid(a) - half(a)), at(b, mid(b) - half(b)), at(b, mid(b) + half(b)), at(a, mid(a) + half(a))]));
  }
  // windscreen: along the middle post, over the nose at one height, up the door post, across the roof
  const edge = at(-1.13, 0.98);
  const post = even(-1.725, -0.9, 6).map((z) => beside(z, 0.02)).reverse();
  const from = post[post.length - 1]!;
  const sill = even(from[0], edge[0], 9).slice(1, -1).map((q) => level(q, 0.98));
  list.push(...pane(rounded([...post, ...sill, edge, at(-0.99, 1.36), at(-0.86, 1.585)], 0.04, 2), 0.022));
  // below the feet
  list.push(...pane(rounded([[deg(103), -1.6], [deg(100), -1.25], [deg(150), -1.25], [deg(156), -1.53]], 0.07, 2), 0.02));
  // door window, window beside the bench, two in the roof
  list.push(...pane(rounded([at(-0.985, 0.98), at(-0.84, 1.36), at(-0.7, 1.555), at(-0.215, 1.635), at(-0.185, 1.0)], 0.07, 2)));
  list.push(...pane(rounded([at(-0.03, 1.04), at(-0.05, 1.63), at(0.28, 1.6), at(0.5, 1.2), at(0.46, 1.06)], 0.08, 2)));
  list.push(...pane(rounded([[deg(11), -0.77], [deg(11), -0.28], [deg(33), -0.28], [deg(33), -0.74]], 0.05, 2), 0.016));
  // gaps: door, engine covers, joints of the boom, cover in the nose
  list.push(...gap(rounded(DOOR.map(([z, y]) => at(z, y)), 0.09, 2), 0.011, true));
  const ring = (z: number, from: number, to: number, n = 7): Cut[] => gap(even(from, to, n).map((d) => [deg(d), z] as const), 0.008);
  list.push(...ring(0.62, 0, 179), ...ring(1.36, 0, 179), ...ring(1.95, 0, 179, 5), ...ring(3.1, 0, 179, 5), ...ring(4.25, 0, 179, 5));
  list.push(...gap(even(0.62, 1.36, 3).map((z) => at(z, 1.02 + (z - 0.62) * 0.3)), 0.008), ...gap(even(0.62, 1.95, 4).map((z) => at(z, 1.62)), 0.008));
  const flap = rounded([at(0.2, 0.52), at(0.2, 0.68), at(0.5, 0.7), at(0.5, 0.58)], 0.03, 1);
  list.push(...gap(flap, 0.007, true));
  const g = GRILLE;
  list.push(...cut(DARK, rounded([at(g.z0, g.y0), at(g.z0, g.y1), at(g.z1, g.y1), at(g.z1, g.y0 + 0.06)], 0.04, 1)));
  return list;
}

/** Cut once for all helicopters, for it takes the longest by far; null stands for the paint, which each has of its own. */
let known: readonly (readonly [THREE.Material | null, THREE.BufferGeometry])[] | null = null;
/** Cuts it now, so that nobody waits for it while playing. */
export const cutAhead = (): typeof known => (known ??= cutHull(cuts()));
export function hull(s: Sketch, col: THREE.Material): void {
  for (const [mat, g] of cutAhead()!) {
    if (mat === MAT.white) lineBehind(s, g);
    s.add(mat ?? col, g.clone());
  }
}

/** Everything else in the skin shows both faces, the stripe only one: in the nose, before the lining begins, it gets a dark back. */
function lineBehind(s: Sketch, g: THREE.BufferGeometry): void {
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const [pos, nor]: [number[], number[]] = [[], []];
  for (let k = 0; k < p.count; k += 3) {
    if (p.getZ(k) > -1.1) continue;
    for (const i of [k, k + 2, k + 1]) {
      pos.push(p.getX(i) - n.getX(i) * 0.002, p.getY(i) - n.getY(i) * 0.002, p.getZ(i) - n.getZ(i) * 0.002);
      nor.push(-n.getX(i), -n.getY(i), -n.getZ(i));
    }
  }
  const back = new THREE.BufferGeometry();
  back.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  back.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  s.add(DARK, back);
}

