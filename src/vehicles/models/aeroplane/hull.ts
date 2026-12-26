// The plane's hull: one skin from the engine's cowling over windscreen and cabin into the slim tail.
import * as THREE from 'three';
import { MAT, type Sketch } from '../../sketch';
import { curve, even, rounded, type Cut, type P2 } from '../../shell';
import { DARK, cut, gap, inset, loft, pane } from '../loft';

/** The stripe: a colour of its own that a new paint leaves alone. */
export const BLUE = new THREE.MeshStandardMaterial({ color: 0x1f4e8c, roughness: 0.4 });

const TIP = -2.6;
const END = 4.95;
export const { deg, skin, at, room, level, cutHull, onSkin, lining } = loft({
  tip: TIP, end: END, round: 0.72, rows: 44, rings: 60,
  wide: [[TIP, 0], [-2.585, 0.2], [-2.55, 0.32], [-2.48, 0.4], [-2.3, 0.455], [-1.8, 0.51], [-1.3, 0.54], [-0.7, 0.56], [0.4, 0.56], [1.1, 0.5], [2, 0.36], [3.2, 0.215], [END, 0.05]],
  middle: [[TIP, 1.1], [-1.4, 1.12], [-1, 1.2], [0.4, 1.22], [1.1, 1.24], [2.2, 1.3], [END, 1.42]],
  top: [[TIP, 1.1], [-2.585, 1.2], [-2.55, 1.265], [-2.48, 1.315], [-2.3, 1.355], [-1.8, 1.4], [-1.32, 1.435], [-1.24, 1.455], [-0.74, 2.02], [-0.55, 2.075], [0.5, 2.075], [0.75, 2.01], [1.35, 1.75], [2, 1.61], [3.2, 1.55], [END, 1.52]],
  under: [[TIP, 1.1], [-2.585, 0.96], [-2.55, 0.86], [-2.48, 0.79], [-2.3, 0.72], [-1.8, 0.6], [-1.3, 0.515], [-0.8, 0.49], [0.4, 0.5], [1.1, 0.63], [2.2, 0.94], [3.4, 1.17], [END, 1.35]],
  upper: [[TIP, 1], [-2.4, 0.85], [-1.4, 0.72], [-0.9, 0.62], [0.6, 0.62], [1.4, 0.78], [2.4, 1]],
  lower: [[TIP, 1], [-2.4, 0.8], [-1.4, 0.45], [-0.9, 0.36], [0.6, 0.38], [1.6, 0.8], [2.6, 1]],
});

/** The post between windscreen and door: front and rear edge, each from the foot to the roof. Slim: it stands right beside the pilot's view ahead. */
export const POST = { front: [at(-1.145, 1.43), at(-0.745, 1.925)], rear: [at(-1.06, 1.37), at(-0.68, 1.9)] } as const;
const DOOR: readonly P2[] = [[-1.11, 0.62], [-1.11, 1.42], [-0.72, 1.94], [0.1, 1.94], [0.1, 0.8], [-0.1, 0.62]];
/** The middle of the stripe over z. */
const line = curve([[-2.4, 1.0], [-1.3, 0.98], [0.4, 1.0], [2.2, 1.19], [4.5, 1.41]]);
const thick = curve([[-2.4, 0.012], [-1.6, 0.05], [0.4, 0.062], [2.2, 0.04], [4.5, 0.012]]);

function cuts(): Cut[] {
  const list: Cut[] = [];
  const steps = even(-2.4, 4.5, 26);
  for (let i = 0; i + 1 < steps.length; i++) {
    const [a, b] = [steps[i]!, steps[i + 1]!];
    const edge = (z: number, share: number): P2 => at(z, line(z) + share * thick(z));
    for (const [low, high] of [[-1, 1], [-1.93, -1.57]] as const) list.push(...cut(BLUE, [edge(a, low), edge(b, low), edge(b, high), edge(a, high)]));
  }
  // windscreen: one pane from post to post, and the small one behind the wing
  const across = (shape: readonly P2[], edge: number): void => {
    const whole = [...shape, ...[...shape].reverse().map(([q, z]) => [-q, z] as const)];
    const round = rounded(whole, 0.05, 2);
    list.push({ face: 'front', shape: round, mat: DARK }, { face: 'front', shape: inset(round, edge), mat: MAT.glass });
  };
  const foot = POST.front[0];
  across([[foot[0] * 0.5, -1.225], foot, POST.front[1], [deg(20), -0.7]], 0.018);
  across([[deg(34), 0.66], [deg(38), 1.2]], 0.018);
  // doors' windows and the ones behind
  list.push(...pane(rounded([POST.rear[0], POST.rear[1], at(0.05, 1.9), at(0.05, 1.32)], 0.06, 2)));
  list.push(...pane(rounded([at(0.18, 1.34), at(0.18, 1.9), at(0.52, 1.88), at(0.92, 1.42)], 0.07, 2)));
  // gaps: doors, cowling, hatch for luggage
  list.push(...gap(rounded(DOOR.map(([z, y]) => at(z, y)), 0.08, 2), 0.01, true));
  for (const z of [-1.38, 2.35]) list.push(...gap(even(0, 179, 9).map((d) => [deg(d), z] as const), 0.008));
  list.push(...gap(even(-2.42, -1.38, 5).map((z) => at(z, 1.21)), 0.008));
  list.push(...gap(rounded([at(0.28, 0.8), at(0.28, 1.22), at(0.82, 1.22), at(0.82, 0.86)], 0.05, 1), 0.008, true));
  list.push(...gap(rounded([[deg(22), -2.1], [deg(22), -1.8], [deg(40), -1.8], [deg(40), -2.1]], 0.03, 1), 0.007, true));
  return list;
}

let known: ReturnType<typeof cutHull> | null = null;
export function hull(s: Sketch, col: THREE.Material): void {
  for (const [mat, g] of (known ??= cutHull(cuts()))) s.add(mat ?? col, g.clone());
}
