// What the cars of cars.ts and cars-2005.ts are dressed with: lamps, panes, mirrors, plates, wipers, and whose turn a colour is.
import * as THREE from 'three';
import { CHROME, GAP, lacquer } from '../coachwork';
import { CarLens } from '../paint';
import { mirrored, oval, rect, rounded, type Cut, type Face, type P2 } from '../shell';
import { MAT, plateLook, type Sketch, type V3 } from '../sketch';

/** [colour, metallic] */
export type Colours = readonly (readonly [number, boolean])[];
const next = new Map<string, number>();
/** Every new car of a kind takes the next colour of its list. */
export function colourOf(id: string, list: Colours, wanted?: number): THREE.MeshStandardMaterial {
  const i = wanted ?? next.get(id) ?? 0;
  if (wanted === undefined) next.set(id, i + 1);
  return lacquer(...list[i % list.length]!);
}

export const amber = MAT.lampAmber;
export const lens = new CarLens({ color: 0xcfd6da, roughness: 0.05, metalness: 0.55 });
/** Dark red glass of a tail lamp; what is lit lies behind it in brighter pieces. */
export const redGlass = new CarLens({ color: 0x5c070a, roughness: 0.05, metalness: 0.3 });
/** The same darker and without metal, for a lamp that lies on its back and would mirror the sky. */
export const darkHousing = new CarLens({ color: 0x30373b, roughness: 0.12, metalness: 0 });
/** The grey inside of a front lamp around its round units: dark enough that they stand out. */
export const housing = new CarLens({ color: 0x4a5256, roughness: 0.05, metalness: 0.55 });
export const lampSet = () => {
  const [head, tail, brake] = [MAT.lampWhite.clone(), MAT.lampRed.clone(), MAT.lampRed.clone()];
  return { head, tail, brake };
};
export const both = (face: Face, shape: readonly P2[], mat: THREE.Material | null, share = false): Cut[] => [{ face, shape, mat, share }, { face, shape: mirrored(shape), mat, share }];
export const one = (face: Face, shape: readonly P2[], mat: THREE.Material | null, share = false): Cut => ({ face, shape, mat, share });
/** One round unit behind the glass of a front lamp, on both sides: bright ring, dark bezel, bright bowl, the light in the middle. */
export const lampEye = (u: number, v: number, r: number, light: THREE.Material): Cut[] =>
  ([[CHROME, 1], [GAP, 0.91], [CHROME, 0.82], [light, 0.6]] as const).flatMap(([m, k]) => both('front', oval(u, v, r * k), m));
export const grow = (s: readonly P2[], by: number): P2[] => {
  const [u, v] = [s.reduce((a, p) => a + p[0], 0) / s.length, s.reduce((a, p) => a + p[1], 0) / s.length];
  return s.map((p) => {
    const l = Math.hypot(p[0] - u, p[1] - v);
    return [p[0] + ((p[0] - u) / l) * by, p[1] + ((p[1] - v) / l) * by];
  });
};
/** Side window with its frame, outermost first. */
export const pane = (shape: readonly P2[], r: number, frames: [THREE.Material, number][]): Cut[] => [...frames.map(([m, by]) => one('side', rounded(grow(shape, by), r + by), m)), one('side', rounded(shape, r), MAT.glass)];
/** Windscreen and rear window, in shares: a black edge, then the glass. */
export const screens = (edge: THREE.Material, front: number, back: number, low = 0.05): Cut[] => [
  one('front', rect(-front, low * 0.4, front, 0.97, 0.05), edge, true), one('front', rect(-front + 0.025, low, front - 0.025, 0.95, 0.05), MAT.glass, true),
  one('rear', rect(-back, low * 0.6, back, 0.95, 0.06), edge, true), one('rear', rect(-back + 0.03, low + 0.03, back - 0.03, 0.92, 0.06), MAT.glass, true),
];
export const mirror = (s: Sketch, mat: THREE.Material, x: number, y: number, z: number, size: V3 = [0.17, 0.12, 0.1]): void => {
  for (const d of [-1, 1]) {
    // round in front, cut off flat behind, where the glass sits in its black frame
    const cup = new THREE.SphereGeometry(1, 20, 14);
    const at = cup.getAttribute('position');
    const soft = (v: number, k: number): number => Math.sign(v) * Math.abs(v) ** k;
    for (let i = 0; i < at.count; i++) {
      const [u, v, w] = [at.getX(i), at.getY(i), at.getZ(i)];
      at.setXYZ(i, soft(u, 0.72) * size[0] * 0.52 + d * w * size[0] * 0.1, soft(v, 0.76) * size[1] * 0.54 * (1 - 0.1 * d * u), w < 0 ? w * size[2] * 0.95 : Math.min(w, 0.3) * size[2] * 1.1);
    }
    cup.computeVertexNormals();
    const cx = d * (x + size[0] / 2 + 0.035);
    s.add(mat, cup, [cx, y, z + size[2] * 0.15]).tube(MAT.black, [d * (x - 0.03), y - size[1] * 0.42, z + 0.02], [cx - d * size[0] * 0.2, y - size[1] * 0.34, z + 0.01], 0.02, 10);
    const back = z + size[2] * 0.48;
    s.box(MAT.black, [size[0] * 0.92, size[1] * 0.86, 0.008], [cx, y, back], undefined, 0.003).box(MAT.darkGlass, [size[0] * 0.82, size[1] * 0.74, 0.006], [cx, y, back + 0.004]);
  }
};
/** Nobody's: the number on a real plate never begins with a nought. */
const SIGNS = ['D-QX 047', 'D-QX 0285', 'D-QX 096', 'ME-QX 073', 'D-QX 0125', 'NE-QX 081', 'D-QX 064', 'D-QX 0519'];
let turn = 0;
/** Both number plates; a place that is `null` has none. */
export const plates = (s: Sketch, front: V3 | null, rear: V3 | null): void => {
  const look = plateLook(SIGNS[turn++ % SIGNS.length]!);
  if (front) s.box(MAT.black, [0.53, 0.12, 0.014], front).print(look, 0.52, 0.11, [front[0], front[1], front[2] - 0.0085]);
  if (rear) s.box(MAT.black, [0.53, 0.12, 0.014], rear).print(look, 0.52, 0.11, [rear[0], rear[1], rear[2] + 0.0085], [0, Math.PI, 0]);
};
/** The same for plates that lie in the curve of the body. */
export const flushPlates = (s: Sketch): void => void s.letter(plateLook(SIGNS[turn++ % SIGNS.length]!), 0.52);
export const wipers = (s: Sketch, y: number, z: number, l: number, lean: number): void => {
  for (const x of [-0.42, 0.12]) s.tube(MAT.black, [x, y, z], [x + l, y + 0.035, z + 0.02 + lean], 0.007, 5);
};
