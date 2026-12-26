// What stands out from the helicopter's hull: rotor head and blades, mast housing, tail, skids, lamps, aerials.
import * as THREE from 'three';
import { CarLens } from '../../paint';
import { MAT, Sketch, type V3 } from '../../sketch';
import { curve, even, type P2 } from '../../shell';
import { DARK, GRILLE, at, deg, onSkin, skin } from './hull';

export const GREEN = new CarLens({ color: 0x0f8a3c, roughness: 0.06, emissive: 0x18ff60, emissiveIntensity: 0.12 });

/** Half of a wing's section: share of the chord, share of the thickness. */
const FOIL: readonly P2[] = [[0, 0], [0.025, 0.45], [0.1, 0.8], [0.3, 1], [0.65, 0.68], [1, 0.07]];
export interface Rib {
  /** Front edge. */
  at: V3;
  chord: number;
  thick: number;
}
/** Skin over rings of equal length, closed at both ends; turned right way out by itself. */
export function tubeOf(s: Sketch, mat: THREE.Material, rings: readonly THREE.Vector3[][]): void {
  const n = rings[0]!.length;
  const index: number[] = [];
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) {
    const [a, b] = [k * n + i, k * n + ((i + 1) % n)];
    index.push(a, b, b + n, a, b + n, a + n);
  }
  const caps: number[] = [];
  for (let i = 2; i < n; i++) caps.push(0, i, i - 1, n, n + i - 1, n + i);
  const all = rings.flat();
  const ends = [...rings[0]!, ...rings[rings.length - 1]!];
  const volume = (p: readonly THREE.Vector3[], list: readonly number[]): number => {
    let sum = 0;
    for (let i = 0; i < list.length; i += 3) sum += p[list[i]!]!.dot(new THREE.Vector3().crossVectors(p[list[i + 1]!]!, p[list[i + 2]!]!));
    return sum;
  };
  const wrong = volume(all, index) + volume(ends, caps) < 0;
  for (const [p, list] of [[all, index], [ends, caps]] as const) {
    if (wrong) list.reverse();
    const g = new THREE.BufferGeometry().setFromPoints(p as THREE.Vector3[]);
    g.setIndex(list);
    g.computeVertexNormals();
    s.add(mat, g);
  }
}
/** A wing through ribs whose chord runs along z; `thick` = the axis across it. */
export function wing(s: Sketch, mat: THREE.Material, ribs: readonly Rib[], thick: 'x' | 'y'): void {
  tubeOf(s, mat, ribs.map((r) => [...FOIL.map((p) => [...p, 1] as const), ...FOIL.slice(1).reverse().map((p) => [...p, -1] as const)].map(([c, t, side]) => {
    const p = new THREE.Vector3(r.at[0], r.at[1], r.at[2] + c * r.chord);
    p[thick] += (side * t * r.thick) / 2;
    return p;
  })));
}

const REACH = 4.625;
const BLADES = 3;
const swash = -0.36;
/** Turns about y; its middle is the hub. */
export function mainRotor(): THREE.Group {
  const s = new Sketch();
  const turned = (mat: THREE.Material, outline: readonly P2[], sides = 22): void => void s.add(mat, new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), sides));
  turned(MAT.frame, [[0.001, -0.075], [0.1, -0.07], [0.115, -0.045], [0.115, 0.03], [0.09, 0.045], [0.001, 0.05]]);
  turned(MAT.dullSteel, [[0.07, 0.045], [0.066, 0.07], [0.03, 0.085], [0.001, 0.087]], 20);
  // the turning half of the swash plate and the pair of links that takes it along
  turned(MAT.dullSteel, [[0.05, swash + 0.012], [0.15, swash + 0.012], [0.155, swash + 0.026], [0.15, swash + 0.04], [0.05, swash + 0.04]]);
  s.tube(MAT.frame, [0, swash + 0.04, 0.11], [0, -0.2, 0.17], 0.011, 6).tube(MAT.frame, [0, -0.2, 0.17], [0, -0.055, 0.09], 0.011, 6).drum(MAT.dullSteel, 0.015, 0.05, [0, -0.2, 0.17], 10);
  // a blade at rest hangs a little
  const drop = (r: number): number => -0.13 * Math.max(0, (r - 0.45) / (REACH - 0.45)) ** 2;
  const blade = (from: number, to: number, n: number): Rib[] => even(from, to, n).map((r) => ({ at: [r, drop(r), -0.068], chord: 0.24, thick: 0.026 }));
  for (let i = 0; i < BLADES; i++) {
    const one = new Sketch();
    one.box(MAT.frame, [0.16, 0.05, 0.11], [0.15, 0, 0], undefined, 0.012, 1).tube(MAT.dullSteel, [0.19, -0.052, 0], [0.19, 0.052, 0], 0.018, 10)
      .tube(MAT.dullSteel, [0.2, 0, 0], [0.34, 0, 0], 0.032, 14).tube(MAT.frame, [0.3, 0, 0], [0.42, 0, 0], 0.042, 14)
      // arm and link that tilt the blade
      .box(MAT.dullSteel, [0.045, 0.026, 0.15], [0.33, -0.004, -0.09], undefined, 0.008, 1)
      .tube(MAT.dullSteel, [0.145, swash + 0.026, -0.075], [0.33, -0.01, -0.155], 0.008, 8)
      .ball(MAT.frame, [0.016, 0.016, 0.016], [0.33, -0.01, -0.155], undefined, 8).ball(MAT.frame, [0.016, 0.016, 0.016], [0.145, swash + 0.026, -0.075], undefined, 8);
    // cuff, blade, weight at the root, light band and red tip
    wing(one, MAT.dullSteel, [{ at: [0.38, 0, -0.045], chord: 0.09, thick: 0.05 }, { at: [0.5, 0, -0.05], chord: 0.13, thick: 0.046 }, { at: [0.68, 0, -0.07], chord: 0.244, thick: 0.034 }, { at: [0.84, drop(0.84), -0.07], chord: 0.244, thick: 0.031 }], 'y');
    wing(one, MAT.black, blade(0.8, REACH - 0.34, 8), 'y');
    wing(one, MAT.white, blade(REACH - 0.34, REACH - 0.2, 1), 'y');
    wing(one, MAT.red, blade(REACH - 0.2, REACH, 2), 'y');
    for (const z of [-0.02, 0.05, 0.12]) one.tube(MAT.black, [0.6, 0, z * 0.6], [0.6, 0.026, z * 0.6], 0.009, 6);
    for (const m of one.build().children as THREE.Mesh[]) s.add(m.material as THREE.Material, m.geometry.clone().rotateY((i / BLADES) * Math.PI * 2));
  }
  return s.build('rotor');
}

/** Turns about x. */
export function tailRotor(): THREE.Group {
  const s = new Sketch().drum(MAT.frame, 0.05, 0.05, [0, 0, 0], 16).drum(MAT.dullSteel, 0.03, 0.09, [-0.01, 0, 0], 12).box(MAT.dullSteel, [0.02, 0.2, 0.05], [0, 0, 0], undefined, 0.006, 1).box(MAT.frame, [0.012, 0.14, 0.03], [-0.05, 0, 0]);
  for (const y of [-1, 1]) {
    const rib = (r: number, chord = 0.115): Rib => ({ at: [0, y * r, y * 0.035], chord: -y * chord, thick: 0.018 });
    wing(s, MAT.black, [rib(0.09, 0.06), rib(0.17), rib(0.5)], 'x');
    wing(s, MAT.white, [rib(0.5), rib(0.57)], 'x');
    wing(s, MAT.red, [rib(0.57), rib(0.65)], 'x');
    s.tube(MAT.dullSteel, [-0.05, y * 0.06, 0], [-0.004, y * 0.13, -y * 0.06], 0.006, 6);
  }
  return s.build('tail rotor');
}

export function outside(s: Sketch, col: THREE.Material): void {
  mast(s, col);
  engine(s);
  tail(s, col);
  skids(s);
  fittings(s);
}

/** The housing round the mast: drop-shaped sections one above the other. */
function mast(s: Sketch, col: THREE.Material): void {
  const [front, back, half] = [curve([[1.72, -0.5], [1.9, -0.3], [2.1, -0.09], [2.33, 0.0]]), curve([[1.72, 1.15], [1.85, 0.95], [2.05, 0.52], [2.33, 0.27]]), curve([[1.72, 0.27], [1.88, 0.2], [2.1, 0.135], [2.33, 0.1]])];
  const ring = (y: number, k = 1): THREE.Vector3[] => Array.from({ length: 30 }, (_, i) => {
    const t = (i / 30) * Math.PI * 2;
    const [f, b] = [front(y), back(y)];
    const c = (1 - Math.cos(t)) / 2;
    return new THREE.Vector3(Math.sin(t) * half(y) * k * (1 - 0.45 * c * c) * 1.12, y, (f + b) / 2 + ((f + (b - f) * c ** 1.25) - (f + b) / 2) * k);
  });
  tubeOf(s, col, [...even(1.72, 2.33, 11).map((y) => ring(y)), ring(2.352, 0.93), ring(2.36, 0.8)]);
  tubeOf(s, DARK, [ring(2.055, 1.006), ring(2.063, 1.006)]);
  // air intakes on both sides
  for (const x of [-1, 1]) {
    s.box(MAT.frame, [0.07, 0.14, 0.24], [x * 0.17, 1.955, 0.0], [0, x * 0.2, -x * 0.25], 0.03, 1).box(DARK, [0.05, 0.105, 0.02], [x * 0.146, 1.955, -0.118], [0, x * 0.2, -x * 0.25], 0.009, 1);
    for (const y of [-0.026, 0, 0.026]) s.box(MAT.dullSteel, [0.052, 0.005, 0.012], [x * 0.146, 1.955 + y, -0.13], [0, x * 0.2, -x * 0.25]);
  }
  s.tube(MAT.dullSteel, [0, 2.3, 0.1], [0, 2.72, 0.1], 0.042, 18)
    .add(MAT.frame, new THREE.CylinderGeometry(0.075, 0.1, 0.05, 20), [0, 2.38, 0.1])
    .add(MAT.frame, new THREE.CylinderGeometry(0.135, 0.125, 0.024, 26), [0, 2.388, 0.1]);
  for (const t of [0.4, 2.5, 4.6]) s.tube(MAT.dullSteel, [Math.cos(t) * 0.09, 2.3, 0.1 + Math.sin(t) * 0.09], [Math.cos(t) * 0.12, 2.385, 0.1 + Math.sin(t) * 0.12], 0.01, 8);
}

function engine(s: Sketch): void {
  const g = GRILLE;
  for (const x of [-1, 1]) {
    // slats that stand open to the back
    for (let y = g.y0 + 0.035; y < g.y1; y += 0.04) {
      const start = g.z0 + 0.03;
      const long = g.z1 - 0.03 - start - Math.max(0, g.y0 + 0.06 - y);
      for (let k = 0; k < 2; k++) {
        const [q, z] = at(start + (long * (k + 0.5)) / 2, y);
        // level, although the hull narrows here
        const rise = Math.atan((at(z + 0.05, y)[0] - at(z - 0.05, y)[0]) / 0.1);
        onSkin(s, MAT.dullSteel, new THREE.BoxGeometry(0.022, 0.004, long / 2 + 0.004).rotateZ(x * 0.5).rotateY(x * rise), [x * q, z], 0.004);
      }
    }
    // quick fasteners round the covers
    for (const [z, y] of [[0.66, 1.12], [0.66, 1.35], [0.66, 1.56], [0.94, 1.56], [1.31, 1.3], [1.31, 1.42], [1.31, 1.56], [0.94, 1.09]] as const) {
      const [q] = at(z, y);
      onSkin(s, MAT.dullSteel, new THREE.CylinderGeometry(0.009, 0.01, 0.004, 6), [x * q, z], 0.001);
    }
  }
  // exhaust: a pipe out of a collar, dark inside
  const [a, b] = [new THREE.Vector3(0.13, 1.66, 1.12), new THREE.Vector3(0.2, 1.84, 1.5)];
  s.pipe(MAT.dullSteel, [[a.x, a.y, a.z], [0.17, 1.79, 1.27], [b.x, b.y, b.z]], 0.066, 12);
  const way = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.03, 0.05, 0.23).normalize());
  s.add(MAT.dullSteel, new THREE.TorusGeometry(0.064, 0.006, 5, 18).applyQuaternion(way), [b.x, b.y, b.z]).add(DARK, new THREE.CircleGeometry(0.063, 20).applyQuaternion(way), [b.x, b.y, b.z - 0.004]);
  onSkin(s, MAT.frame, new THREE.CylinderGeometry(0.09, 0.105, 0.03, 22), [at(1.2, 1.735)[0] * 0.9, 1.2], 0.004);
  // filler cap on the left
  const cap: P2 = [-at(0.35, 1.12)[0], 0.56];
  onSkin(s, MAT.frame, new THREE.CylinderGeometry(0.047, 0.05, 0.008, 22), cap, 0.002);
  onSkin(s, MAT.red, new THREE.CylinderGeometry(0.034, 0.036, 0.018, 20), cap, 0.008);
  onSkin(s, MAT.dullSteel, new THREE.BoxGeometry(0.012, 0.01, 0.05), cap, 0.02);
}

function tail(s: Sketch, col: THREE.Material): void {
  s.ball(col, [0.085, 0.095, 0.14], [0, 1.6, 4.78], undefined, 18);
  wing(s, col, [{ at: [0, 1.0, 4.84], chord: 0.17, thick: 0.02 }, { at: [0, 1.06, 4.79], chord: 0.24, thick: 0.03 }, { at: [0, 1.5, 4.6], chord: 0.4, thick: 0.055 }, { at: [0, 1.72, 4.58], chord: 0.43, thick: 0.055 }, { at: [0, 2.2, 4.8], chord: 0.3, thick: 0.04 }], 'x');
  wing(s, MAT.white, [{ at: [0, 2.2, 4.8], chord: 0.3, thick: 0.04 }, { at: [0, 2.32, 4.855], chord: 0.262, thick: 0.034 }, { at: [0, 2.36, 4.9], chord: 0.2, thick: 0.02 }], 'x');
  // stabiliser with end plates, the position lamps on them: red left, green right
  const rib = (x: number): Rib => ({ at: [x, 1.575, 3.96], chord: 0.29, thick: 0.04 });
  wing(s, col, [rib(-0.64), rib(0.64)], 'y');
  for (const x of [-1, 1]) {
    wing(s, MAT.white, [{ at: [x * 0.645, 1.44, 4.02], chord: 0.24, thick: 0.014 }, { at: [x * 0.645, 1.58, 3.95], chord: 0.32, thick: 0.016 }, { at: [x * 0.645, 1.74, 4.06], chord: 0.22, thick: 0.014 }], 'x');
    s.ball(x < 0 ? MAT.lampRed : GREEN, [0.018, 0.022, 0.045], [x * 0.658, 1.58, 4.02], undefined, 10);
  }
  // gear box and shaft of the tail rotor
  s.tube(MAT.dullSteel, [0, 1.58, 4.75], [-0.235, 1.58, 4.75], 0.026, 12).ball(MAT.frame, [0.075, 0.07, 0.085], [-0.09, 1.58, 4.75], undefined, 14).drum(MAT.frame, 0.045, 0.03, [-0.19, 1.58, 4.75], 14);
  // the bow that keeps the tail rotor off the ground
  s.pipe(MAT.dullSteel, [[0, 1.47, 4.2], [0, 1.2, 4.36], [0, 0.95, 4.62], [0, 0.87, 4.85], [0, 0.9, 5.0], [0, 1.03, 4.97]], 0.014, 6);
  s.ball(MAT.lampRed, [0.03, 0.04, 0.03], [0, 2.375, 5.0], undefined, 10).tube(MAT.frame, [0, 2.33, 5.0], [0, 2.352, 5.0], 0.026, 12).ball(MAT.lampWhite, [0.016, 0.022, 0.022], [0, 1.82, 5.02], undefined, 10);
}

/** Leg in a streamlined sleeve: elliptic sections along a bent line. */
function strut(s: Sketch, mat: THREE.Material, points: readonly V3[], long: number, thick: number): void {
  const way = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.4);
  tubeOf(s, mat, even(0, 1, 7).map((t) => {
    const p = way.getPoint(t);
    const n = way.getTangent(t).cross(new THREE.Vector3(0, 0, 1)).normalize();
    return Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return p.clone().addScaledVector(n, Math.sin(a) * thick).add(new THREE.Vector3(0, 0, Math.cos(a) * long + (Math.cos(a) > 0 ? Math.cos(a) * long * 0.6 : 0)));
    });
  }));
}

function skids(s: Sketch): void {
  for (const x of [-1, 1]) {
    s.pipe(MAT.dullSteel, [[x, 0.23, -1.7], [x, 0.17, -1.6], [x, 0.065, -1.42], [x, 0.045, -1.25], [x, 0.045, 1.42]], 0.035, 10)
      .ball(MAT.black, [0.037, 0.037, 0.03], [x, 0.045, 1.42], undefined, 10).ball(MAT.black, [0.037, 0.037, 0.035], [x, 0.23, -1.7], undefined, 10);
    for (const [z, y] of [[-0.95, 0.56], [0.75, 0.72]] as const) {
      strut(s, MAT.white, [[x * 0.985, 0.075, z], [x * 0.9, 0.2, z], [x * 0.72, 0.36, z], [x * 0.35, y, z]], 0.04, 0.02);
      // clamp on the skid
      s.box(MAT.frame, [0.095, 0.075, 0.17], [x, 0.055, z + 0.01], undefined, 0.02, 1);
      for (const d of [-0.05, 0.07]) s.tube(MAT.dullSteel, [x * 1.02, 0.08, z + d], [x * 1.02, 0.1, z + d], 0.008, 6);
    }
    // shoes that wear instead of the tube
    for (const [z0, z1] of [[-1.2, -1.05], [-0.7, 0.5], [1.0, 1.36]] as const) s.box(MAT.black, [0.05, 0.022, z1 - z0], [x, 0.021, (z0 + z1) / 2], undefined, 0.006, 1);
    // step below the door
    s.pipe(MAT.dullSteel, [[x * 0.54, 0.46, -0.72], [x * 0.8, 0.345, -0.72], [x * 0.87, 0.335, -0.68], [x * 0.87, 0.335, -0.32], [x * 0.8, 0.345, -0.28], [x * 0.54, 0.46, -0.28]], 0.012, 5)
      .box(MAT.black, [0.1, 0.014, 0.36], [x * 0.84, 0.35, -0.5], undefined, 0.005, 1);
    for (const z of [-0.62, -0.54, -0.46, -0.38]) s.box(MAT.dullSteel, [0.085, 0.005, 0.01], [x * 0.84, 0.359, z]);
  }
}

function fittings(s: Sketch): void {
  for (const x of [-1, 1]) {
    // hinges at the front of the door, its handle at the back
    for (const y of [0.68, 1.16]) {
      const [q, z] = at(-1.035 + (y > 1 ? 0.045 : -0.005), y);
      onSkin(s, MAT.frame, new THREE.BoxGeometry(0.05, 0.014, 0.075), [x * q, z], 0.009);
      onSkin(s, MAT.dullSteel, new THREE.CylinderGeometry(0.008, 0.008, 0.056, 8).rotateZ(Math.PI / 2), [x * q, z], 0.013);
    }
    const [q, z] = at(-0.25, 0.9);
    onSkin(s, DARK, new THREE.BoxGeometry(0.052, 0.006, 0.13), [x * q, z], 0.004);
    onSkin(s, MAT.dullSteel, new THREE.CapsuleGeometry(0.009, 0.09, 2, 6).rotateX(Math.PI / 2), [x * q, z], 0.018);
    for (const d of [-0.04, 0.04]) onSkin(s, MAT.dullSteel, new THREE.CylinderGeometry(0.006, 0.006, 0.018, 6), [x * q, z + d], 0.009);
    // speed probe
    s.tube(MAT.dullSteel, [x * 0.12, 0.549, -1.6], [x * 0.12, 0.54, -1.79], 0.007, 8);
  }
  // landing lamp in its bowl under the nose, a smaller one behind it
  const lamp = (d: number, z: number, r: number): void => {
    const p = skin(deg(d), z);
    const way = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -0.55, -1).normalize());
    s.add(MAT.frame, new THREE.CylinderGeometry(r * 1.12, r * 0.8, r * 1.1, 24).applyQuaternion(way), [p[0], p[1] - r * 0.25, z]);
    s.add(MAT.lampWhite, new THREE.SphereGeometry(r, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1).applyQuaternion(way), [p[0], p[1] - r * 0.55, z - r * 0.45]);
  };
  lamp(180, -1.36, 0.07);
  // flashing lamp under the belly, blade aerial, two whips
  s.tube(MAT.frame, [0, 0.31, 0.1], [0, 0.29, 0.1], 0.045, 16).ball(MAT.lampRed, [0.036, 0.04, 0.036], [0, 0.285, 0.1], undefined, 10);
  wing(s, MAT.black, [{ at: [0, 0.31, -0.4], chord: 0.16, thick: 0.02 }, { at: [0, 0.19, -0.33], chord: 0.09, thick: 0.012 }], 'x');
  wing(s, MAT.white, [{ at: [0, 1.64, 2.3], chord: 0.2, thick: 0.022 }, { at: [0, 1.86, 2.42], chord: 0.1, thick: 0.012 }], 'x');
  s.tube(MAT.black, [0, 1.65, 3.4], [0, 2.02, 3.62], 0.006, 6, 0.003).tube(MAT.frame, [0, 1.65, 3.4], [0, 1.69, 3.424], 0.014, 8);
}
