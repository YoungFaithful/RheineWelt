// What stands out from the plane's hull: wing and struts, tail, wheels, engine openings, lamps, aerials, propeller.
import * as THREE from 'three';
import { PLANE } from '../../air/plane';
import { MAT, Sketch, type V3 } from '../../sketch';
import { even } from '../../shell';
import { GREEN, tubeOf, wing, type Rib } from '../heli/parts';
import { DARK } from '../loft';
import { BLUE, at, deg, onSkin } from './hull';

const FRONT = -0.88;
const CHORD = 1.36;
/** Height of the wing's middle, `x` metres out. */
const lift = (x: number): number => PLANE.wing + 0.12 + x * 0.025;
const RED = MAT.lampRed;

export function outside(s: Sketch, col: THREE.Material): void {
  mainWing(s, col);
  tail(s, col);
  wheels(s, col);
  nose(s);
  fittings(s);
}

/** A stay with a wing-like section from a to b. */
function stay(s: Sketch, mat: THREE.Material, a: V3, b: V3, chord: number, thick: number): void {
  const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const across = q.clone().sub(p).cross(new THREE.Vector3(0, 0, 1)).normalize();
  tubeOf(s, mat, [p, q].map((m) => Array.from({ length: 12 }, (_, i) => {
    const t = (i / 12) * Math.PI * 2;
    return m.clone().addScaledVector(across, (Math.sin(t) * thick * (1 + 0.4 * Math.cos(t))) / 2).add(new THREE.Vector3(0, 0, (-Math.cos(t) * chord) / 2));
  })));
}

function mainWing(s: Sketch, col: THREE.Material): void {
  const tip = PLANE.span;
  const rib = (x: number, side: number): Rib => {
    const t = Math.max(0, (x - 2.6) / (tip - 2.6));
    return { at: [side * x, lift(x), FRONT + 0.1 * t], chord: CHORD - 0.28 * t, thick: 0.17 - 0.05 * t };
  };
  const end = (side: number): Rib[] => [rib(tip - 0.16, side), { at: [side * (tip - 0.05), lift(tip) + 0.01, FRONT + 0.16], chord: 0.96, thick: 0.09 }, { at: [side * tip, lift(tip) + 0.02, FRONT + 0.28], chord: 0.72, thick: 0.03 }];
  wing(s, col, [rib(2.6, -1), rib(0, 1), rib(2.6, 1)], 'y');
  for (const x of [-1, 1]) {
    wing(s, col, [rib(2.6, x), rib(tip - 0.62, x)], 'y');
    wing(s, BLUE, [rib(tip - 0.62, x), rib(tip - 0.16, x)], 'y');
    wing(s, col, end(x), 'y');
    // gaps of flap and aileron, seen from above and below
    const seam = (from: number, to: number, share: number): void => {
      const [a, b] = [rib(from, x), rib(to, x)];
      const point = (r: Rib): V3 => [r.at[0], r.at[1], r.at[2] + r.chord * share];
      stay(s, DARK, point(a), point(b), 0.011, 0.7 * (1.27 - share) * a.thick * 1.06 * 1.4);
    };
    seam(0.6, 2.55, 0.74);
    seam(2.62, tip - 0.66, 0.77);
    for (const u of [0.9, 1.9, 3.1, 3.9]) s.box(col, [0.02, 0.05, 0.16], [x * u, lift(u) - 0.052, FRONT + CHORD * 0.76], undefined, 0.008, 1);
    // strut with a cuff at both ends
    const [low, high]: [V3, V3] = [[x * 0.53, 0.72, -0.2], [x * 2.45, lift(2.45) - 0.06, -0.38]];
    stay(s, col, low, high, 0.13, 0.05);
    s.ball(col, [0.05, 0.06, 0.1], [low[0], low[1], low[2]], undefined, 10).ball(col, [0.08, 0.04, 0.11], high, undefined, 10);
    // tank cap, lamp at the tip
    s.add(MAT.dullSteel, new THREE.CylinderGeometry(0.04, 0.045, 0.014, 16), [x * 1.1, lift(1.1) + 0.086, FRONT + 0.42]);
    s.ball(x < 0 ? RED : GREEN, [0.03, 0.028, 0.06], [x * (tip - 0.01), lift(tip) + 0.012, FRONT + 0.42], undefined, 10);
  }
}

function tail(s: Sketch, col: THREE.Material): void {
  // fin with a long root, its upper end in blue, then the rudder's gap
  const fin = (y: number, front: number, chord: number, thick = 0.09): Rib => ({ at: [0, y, front], chord, thick });
  wing(s, col, [fin(1.5, 3.2, 1.85, 0.03), fin(1.66, 3.95, 1.13), fin(2.38, 4.42, 0.72)], 'x');
  wing(s, BLUE, [fin(2.38, 4.42, 0.72), fin(2.7, 4.63, 0.54, 0.07)], 'x');
  wing(s, col, [fin(2.7, 4.63, 0.54, 0.07), fin(2.75, 4.7, 0.44, 0.02)], 'x');
  stay(s, DARK, [0, 1.56, 4.76], [0, 2.69, 4.92], 0.011, 0.056);
  s.ball(MAT.frame, [0.03, 0.02, 0.05], [0, 2.75, 4.86], undefined, 8).ball(RED, [0.03, 0.045, 0.03], [0, 2.79, 4.86], undefined, 10).ball(MAT.lampWhite, [0.022, 0.022, 0.03], [0, 1.45, 4.96], undefined, 8);
  const rib = (x: number, front: number, chord: number, thick = 0.075): Rib => ({ at: [x, 1.46, front], chord, thick });
  wing(s, col, [rib(-1.6, 4.42, 0.5, 0.02), rib(-1.54, 4.36, 0.62), rib(0, 4.1, 0.98), rib(1.54, 4.36, 0.62), rib(1.6, 4.42, 0.5, 0.02)], 'y');
  for (const x of [-1, 1]) stay(s, DARK, [x * 0.09, 1.46, 4.72], [x * 1.55, 1.46, 4.72], 0.011, 0.058);
}

/** A drop-shaped cover round a wheel, open below. */
function spat(s: Sketch, col: THREE.Material, [x, y, z]: V3, long: number, wide: number, high: number): void {
  const shape: [number, number][] = [[0, 0], [0.03, 0.42], [0.12, 0.78], [0.3, 1], [0.5, 0.92], [0.75, 0.52], [0.93, 0.17], [1, 0]];
  s.add(col, new THREE.LatheGeometry(shape.map(([t, r]) => new THREE.Vector2(Math.max(1e-3, r), t)), 18).rotateX(Math.PI / 2).scale(wide, high, long), [x, y, z - long * 0.36]);
}

function wheels(s: Sketch, col: THREE.Material): void {
  const wheel = (x: number, y: number, z: number, r: number): void => {
    s.add(MAT.rubber, new THREE.TorusGeometry(r - 0.062, 0.062, 12, 26).rotateY(Math.PI / 2), [x, y, z]).drum(MAT.dullSteel, r * 0.5, 0.09, [x, y, z], 18);
  };
  for (const x of [-1, 1]) {
    stay(s, col, [x * 0.36, 0.56, 0.42], [x * 0.8, 0.36, 0.48], 0.13, 0.035);
    stay(s, col, [x * 0.8, 0.36, 0.48], [x * 1.04, 0.22, 0.5], 0.12, 0.035);
    wheel(x * 1.08, 0.21, 0.5, 0.21);
    spat(s, col, [x * 1.08, 0.29, 0.5], 0.86, 0.1, 0.155);
  }
  // nose leg: spring tube, fork, scissors
  s.tube(MAT.dullSteel, [0, 0.72, -1.84], [0, 0.4, -1.92], 0.034, 14).tube(MAT.steel, [0, 0.52, -1.89], [0, 0.4, -1.92], 0.026, 14)
    .pipe(MAT.dullSteel, [[0, 0.52, -1.87], [0, 0.46, -1.8], [0, 0.4, -1.89]], 0.011, 6);
  wheel(0, 0.19, -1.95, 0.19);
  spat(s, col, [0, 0.265, -1.95], 0.76, 0.095, 0.15);
}

function nose(s: Sketch): void {
  for (const x of [-1, 1]) {
    // openings for cooling air beside the spinner, with a lip
    s.box(MAT.frame, [0.2, 0.135, 0.09], [x * 0.235, 1.12, -2.535], [0, -x * 0.3, 0], 0.05, 2).box(DARK, [0.165, 0.1, 0.02], [x * 0.24, 1.12, -2.58], [0, -x * 0.3, 0], 0.009, 1);
    // exhaust
    s.pipe(MAT.dullSteel, [[x * 0.2, 0.78, -1.98], [x * 0.21, 0.62, -1.95], [x * 0.215, 0.555, -1.86]], 0.026, 10).ball(DARK, [0.021, 0.021, 0.012], [x * 0.2155, 0.552, -1.852], undefined, 8);
    for (const [z, y] of [[-2.2, 1.17], [-1.8, 1.17], [-1.46, 1.17]] as const) onSkin(s, MAT.dullSteel, new THREE.CylinderGeometry(0.011, 0.012, 0.005, 8), [x * at(z, y)[0], z], 0.001);
    // louvres behind the exhaust
    for (let i = 0; i < 4; i++) onSkin(s, DARK, new THREE.BoxGeometry(0.1, 0.006, 0.014), [x * deg(118), -1.72 + i * 0.045], 0.002);
  }
  s.box(MAT.frame, [0.2, 0.1, 0.08], [0, 0.875, -2.5], [0.25, 0, 0], 0.03, 1).ball(MAT.lampWhite, [0.07, 0.036, 0.02], [0, 0.88, -2.545], undefined, 14);
}

function fittings(s: Sketch): void {
  for (const x of [-1, 1]) {
    // handle, hinges, step
    onSkin(s, MAT.dullSteel, new THREE.BoxGeometry(0.02, 0.018, 0.13), [x * at(0, 1.22)[0], 0], 0.012);
    for (const y of [0.8, 1.3]) onSkin(s, MAT.white, new THREE.BoxGeometry(0.035, 0.014, 0.05), [x * at(-1.11, y)[0], -1.11], 0.002);
    s.tube(MAT.dullSteel, [x * 0.5, 0.56, -0.62], [x * 0.7, 0.47, -0.62], 0.012, 8).box(MAT.rubber, [0.12, 0.014, 0.1], [x * 0.72, 0.465, -0.62], undefined, 0.006, 1);
  }
  // aerials on the roof and under the tail, pitot tube under the left wing, a lamp that flashes below
  stay(s, MAT.white, [0, 2.24, 0.16], [0, 2.42, 0.24], 0.09, 0.014);
  s.ball(RED, [0.035, 0.03, 0.05], [0, 0.49, 0.1], undefined, 10)
    .pipe(MAT.dullSteel, [[-1.7, lift(1.7) - 0.05, -0.5], [-1.7, lift(1.7) - 0.17, -0.52], [-1.7, lift(1.7) - 0.18, -0.82]], 0.009, 6);
}

/** Turns about z; its middle is the hub. */
export function propeller(): THREE.Group {
  const s = new Sketch();
  const cone: [number, number][] = [[0.001, -0.25], [0.035, -0.235], [0.075, -0.18], [0.11, -0.09], [0.128, 0.01], [0.13, 0.06], [0.001, 0.06]];
  s.add(BLUE, new THREE.LatheGeometry(cone.map(([r, z]) => new THREE.Vector2(r, z)), 28).rotateX(Math.PI / 2)).drum(MAT.dullSteel, 0.03, 0.26, [0, 0, 0], 10);
  const blade = (from: number, to: number, n: number, mat: THREE.Material, side: number): void => tubeOf(s, mat, even(from, to, n).map((r) => {
    const chord = 0.075 + 0.075 * Math.sin(Math.min(1, r / 0.6) * Math.PI * 0.5) - 0.07 * Math.max(0, (r - 0.55) / 0.35) ** 2;
    const pitch = 1.05 - 0.75 * Math.min(1, r / 0.9) ** 0.7;
    return Array.from({ length: 10 }, (_, i) => {
      const t = (i / 10) * Math.PI * 2;
      const [u, v] = [(Math.cos(t) * chord) / 2, Math.sin(t) * (0.016 - 0.011 * (r / 0.9))];
      return new THREE.Vector3(side * (u * Math.cos(pitch) - v * Math.sin(pitch)), side * r, u * Math.sin(pitch) + v * Math.cos(pitch));
    });
  }));
  for (const side of [-1, 1]) {
    blade(0.08, 0.76, 8, MAT.black, side);
    blade(0.76, 0.84, 1, MAT.white, side);
    blade(0.84, 0.9, 2, MAT.red, side);
  }
  return s.build('propeller');
}
