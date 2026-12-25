// Trailers for the tractor (lorries.ts), all on one frame: curtain sides, tank, container, flatbed, cars.
import * as THREE from 'three';
import { CARRIER, CONTAINER, CURTAIN, FLATBED, TANKER, type Unit } from '../../../traffic/haulage';
import { Maker, type P3 } from '../../../traffic/stock/maker';
import { MAT, Sketch, paint } from '../../sketch';
import { COL, SHADE, WHEEL, far, named, near, tailBoard } from './parts';

export function trailerFrame(s: Sketch, unit: Unit): void {
  const end = unit.length / 2;
  for (const x of [-0.5, 0.5]) s.box(MAT.frame, [0.1, 0.34, unit.length - 3.6], [x, 0.98, 1.7]).box(MAT.frame, [0.1, 0.12, 3.4], [x, 1.12, -end + 1.75]);
  s.drum(MAT.steel, 0.05, 0.02, [0, 1.1, unit.pin!], 8);
  for (const z of unit.axles) s.drum(MAT.frame, 0.075, 1.9, [0, WHEEL, z], 10).box(MAT.frame, [1.2, 0.14, 0.14], [0, 0.72, z]);
  const [first, last] = [unit.axles[0]!, unit.axles[unit.axles.length - 1]!];
  for (const x of [-1, 1]) {
    // rails that keep people from under it, legs, box for pallets, mudguards
    for (const y of [0.55, 0.88]) s.box(MAT.dullSteel, [0.03, 0.11, first - 0.75 + 2.6], [x * 1.2, y, (first - 0.75 - 2.6) / 2]);
    for (const z of [-2.4, -0.9, first - 0.95]) s.box(MAT.frame, [0.04, 0.7, 0.06], [x * 1.17, 0.85, z]);
    s.box(MAT.dullSteel, [0.12, 0.8, 0.14], [x * 0.8, 0.75, -3.1]).box(MAT.dullSteel, [0.28, 0.04, 0.28], [x * 0.8, 0.34, -3.1])
      .box(MAT.black, [0.42, 0.03, last - first + 1.1], [x * 1.04, 1.08, (first + last) / 2])
      .box(MAT.black, [0.42, 0.4, 0.02], [x * 1.04, 0.75, last + 0.66])
      .box(MAT.lampAmber, [0.02, 0.05, 0.1], [x * 1.22, 0.72, -1.8]).box(MAT.lampAmber, [0.02, 0.05, 0.1], [x * 1.22, 0.72, 0.1]);
  }
  tailBoard(s, end - 0.05, 0.8);
}
function farFrame(s: Sketch, m: Maker, unit: Unit): void {
  const end = unit.length / 2;
  m.box(-1.15, 0.5, unit.axles[0]! - 0.6, 1.15, 1.2, end - 0.04, '#26282b');
  m.box(-1.18, 0.5, -2.6, 1.18, 0.95, unit.axles[0]! - 0.6, '#55595c');
  tailBoard(s, end - 0.05, 0.8, true);
}

/** Cloth between floor and roof rail: it hangs in shallow folds. */
function curtain(side: number, x: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  const n = Math.round((z1 - z0) / 1.2) * 6;
  const g = new THREE.PlaneGeometry(z1 - z0, y1 - y0, n, 2).rotateY((side * Math.PI) / 2).translate(side * x, (y0 + y1) / 2, (z0 + z1) / 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const loose = Math.abs(p.getY(i) - (y0 + y1) / 2) < 0.1 ? 0.6 : 1;
    p.setX(i, p.getX(i) + side * 0.011 * loose * Math.sin((p.getZ(i) - z0) * 2 * Math.PI * (n / 6 / (z1 - z0))));
  }
  g.computeVertexNormals();
  return g;
}

const BOARD = new THREE.MeshStandardMaterial({ color: 0xe0b81a, roughness: 0.4 });
/** The reflecting boards long vehicles carry: yellow in a red frame. */
function boards(s: Sketch, z: number, y = 1.08): void {
  for (const x of [-1, 1]) s.box(MAT.red, [0.56, 0.2, 0.012], [x * 0.9, y, z]).box(BOARD, [0.5, 0.14, 0.012], [x * 0.9, y, z + 0.004]);
}

/** Floor, bulkhead, curtains with their straps, roof and doors from z0 to z1; the name `long` metres. */
export function curtainBody(s: Sketch, z0: number, z1: number, top: number, long: number): void {
  const [mid, len, high] = [(z0 + z1) / 2, z1 - z0, top - 1.18];
  const y = 1.18 + high / 2;
  s.box(MAT.dullSteel, [2.5, 0.13, len - 0.04], [0, 1.24, mid])
    .box(SHADE, [2.52, high - 0.1, 0.06], [0, y, z0 + 0.03], undefined, 0.02)
    .box(SHADE, [2.5, 0.05, len - 0.1], [0, top - 0.03, mid], undefined, 0.02);
  const straps = Math.floor((len - 0.6) / 0.66);
  for (const x of [-1, 1]) {
    s.add(COL, curtain(x, 1.245, 1.33, top - 0.16, z0 + 0.1, z1 - 0.12))
      .box(MAT.dullSteel, [0.05, 0.16, len - 0.04], [x * 1.245, top - 0.1, mid], undefined, 0.015)
      .box(MAT.dullSteel, [0.06, high - 0.07, 0.12], [x * 1.24, y, z0 + 0.06], undefined, 0.02)
      .box(MAT.dullSteel, [0.06, high - 0.07, 0.12], [x * 1.24, y, z1 - 0.06], undefined, 0.02);
    for (let i = 0; i <= straps; i++) {
      const z = mid + (i - straps / 2) * 0.66;
      s.box(MAT.black, [0.012, 0.3, 0.045], [x * 1.262, 1.42, z]).box(MAT.steel, [0.02, 0.09, 0.055], [x * 1.27, 1.36, z]);
    }
    s.box(SHADE, [1.2, high - 0.2, 0.05], [x * 0.61, y, z1 - 0.025], undefined, 0.015);
    for (const at of [0.22, 0.85]) {
      s.tube(MAT.steel, [x * at, 1.22, z1 + 0.025], [x * at, top - 0.08, z1 + 0.025], 0.016, 8).box(MAT.dullSteel, [0.05, 0.05, 0.3], [x * at, 1.6, z1 + 0.03], [0, Math.PI / 2, 0]);
      for (const h of [1.35, top - 0.2]) s.box(MAT.dullSteel, [0.1, 0.08, 0.05], [x * at, h, z1 + 0.015]);
    }
    for (const h of [0.15, 0.42, 0.68, 0.9]) s.box(MAT.dullSteel, [0.16, 0.07, 0.04], [x * 1.13, 1.18 + high * h, z1 + 0.01]);
  }
  boards(s, z1);
  named(s, 1.275, 1.33 + (top - 1.49) * 0.55, mid, long);
}

export function farCurtainBody(s: Sketch, m: Maker, z0: number, z1: number, top: number, long: number): void {
  const mid = (z0 + z1) / 2;
  const inside: P3 = [0, 2.6, mid];
  for (const x of [-1, 1]) {
    s.add(COL, new THREE.PlaneGeometry(z1 - z0 - 0.2, top - 1.48), [x * 1.25, (1.32 + top - 0.16) / 2, mid], [0, (x * Math.PI) / 2, 0]);
    m.face([[x * 1.25, top - 0.16, z0], [x * 1.25, top - 0.16, z1], [x * 1.25, top, z1], [x * 1.25, top, z0]], '#8a8e90', inside);
    m.face([[x * 1.25, 1.18, z0], [x * 1.25, 1.18, z1], [x * 1.25, 1.33, z1], [x * 1.25, 1.33, z0]], '#777b7e', inside);
  }
  for (const z of [z0, z1]) m.face([[-1.25, 1.18, z], [1.25, 1.18, z], [1.25, top, z], [-1.25, top, z]], '#dcdedb', inside);
  m.face([[-0.02, 1.25, z1 + 0.01], [0.02, 1.25, z1 + 0.01], [0.02, top - 0.1, z1 + 0.01], [-0.02, top - 0.1, z1 + 0.01]], '#4a4d4f', inside);
  m.face([[-1.25, top, z0], [1.25, top, z0], [1.25, top, z1], [-1.25, top, z1]], '#cfd1ce', inside);
  m.face([[-1.25, 1.18, z0], [1.25, 1.18, z0], [1.25, 1.18, z1], [-1.25, 1.18, z1]], '#26282b', inside);
  named(s, 1.27, 1.33 + (top - 1.49) * 0.55, mid, long);
}

const on = (unit: Unit, body: (s: Sketch) => void): THREE.Group => {
  const s = new Sketch();
  trailerFrame(s, unit);
  body(s);
  return near(s, unit, { width: 0.36, twin: () => false });
};
const farOn = (unit: Unit, body: (s: Sketch, m: Maker) => void): THREE.Group => {
  const [s, m] = [new Sketch(), new Maker()];
  farFrame(s, m, unit);
  body(s, m);
  return far(s, m, unit);
};
/** A box from z0 to z1 without its underside. */
function crate(s: Sketch, mat: THREE.Material, w: number, y0: number, y1: number, z0: number, z1: number): void {
  for (const x of [-1, 1]) s.add(mat, new THREE.PlaneGeometry(z1 - z0, y1 - y0), [(x * w) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [0, (x * Math.PI) / 2, 0]);
  s.add(mat, new THREE.PlaneGeometry(w, z1 - z0), [0, y1, (z0 + z1) / 2], [-Math.PI / 2, 0, 0])
    .add(mat, new THREE.PlaneGeometry(w, y1 - y0), [0, (y0 + y1) / 2, z0], [0, Math.PI, 0]).add(mat, new THREE.PlaneGeometry(w, y1 - y0), [0, (y0 + y1) / 2, z1]);
}

// ------------------------------------------------------------------ tank: bare steel, the orange plate for dangerous goods left blank
const ORANGE = new THREE.MeshStandardMaterial({ color: 0xe8720c, roughness: 0.45 });
const TANK = { y: 2.36, w: 1.24, h: 1.05, half: TANKER.length / 2 - 0.35 };
function tank(s: Sketch): void {
  const { y, w, h, half } = TANK;
  const round = (r: number, len: number): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, len, 40, 1, true).rotateX(Math.PI / 2).scale(w, h, 1);
  s.add(MAT.steel, round(1, half * 2), [0, y, 0]);
  for (const end of [-1, 1]) s.add(MAT.steel, new THREE.SphereGeometry(1, 40, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX((end * Math.PI) / 2).scale(w, h, 0.3), [0, y, end * half]);
  for (let i = 0; i < 7; i++) s.add(MAT.dullSteel, round(1.006, 0.05), [0, y, (i - 3) * (half / 3.1)]);
  // walkway, lids, rail and ladder
  s.box(MAT.dullSteel, [0.55, 0.04, half * 1.8], [0, y + h + 0.06, 0]);
  for (const z of [-3, 0, 3]) s.add(MAT.dullSteel, new THREE.CylinderGeometry(0.26, 0.26, 0.14, 20), [0, y + h + 0.12, z]);
  for (const x of [-0.2, 0.2]) s.tube(MAT.steel, [x + 0.5, 0.75, half + 0.32], [x + 0.5, y + h + 0.1, half - 0.02], 0.018, 6);
  for (let i = 0; i < 8; i++) s.tube(MAT.steel, [0.3, 0.9 + i * 0.32, half + 0.31 - i * 0.036], [0.7, 0.9 + i * 0.32, half + 0.31 - i * 0.036], 0.013, 5);
  for (const x of [-1, 1]) {
    s.box(COL, [0.04, 0.5, 6.4], [x * 1.21, 1.27, -1.9], undefined, 0.015).box(ORANGE, [0.02, 0.3, 0.4], [x * 1.235, 1.27, 1.65]);
    for (const z of [-3.4, -0.6, 2.2, 4.4]) s.box(MAT.frame, [0.14, 0.7, 0.24], [x * 0.62, 1.32, z]);
  }
  s.box(ORANGE, [0.4, 0.3, 0.015], [-0.55, 1.15, TANKER.length / 2 - 0.03]).box(MAT.frame, [2.2, 0.32, 0.05], [0, 1.12, TANKER.length / 2 - 0.07]);
  named(s, 1.235, 1.28, -1.9, 3.6);
}
function farTank(s: Sketch, m: Maker): void {
  const { y, w, h, half } = TANK;
  const n = 10;
  const p = (i: number, z: number, k = 1): P3 => [Math.cos(((i + 0.5) / n) * 2 * Math.PI) * w * k, y + Math.sin(((i + 0.5) / n) * 2 * Math.PI) * h * k, z];
  for (let i = 0; i < n; i++) m.face([p(i, -half), p(i + 1, -half), p(i + 1, half), p(i, half)], ['#a9adaf', '#c6cacc'][i % 5 === 2 ? 1 : 0]!, [0, y, 0]);
  for (const end of [-1, 1]) for (let i = 1; i + 2 < n; i += 2) m.face([p(0, end * (half + 0.25)), p(i, end * (half + 0.25)), p(i + 1, end * (half + 0.25)), p(i + 2, end * (half + 0.25))], '#b4b8ba', [0, y, 0]);
  m.box(-0.28, y + h - 0.05, -half * 0.9, 0.28, y + h + 0.17, half * 0.9, '#74787a');
  for (const x of [-1, 1]) s.add(COL, new THREE.PlaneGeometry(6.4, 0.5), [x * 1.22, 1.27, -1.9], [0, (x * Math.PI) / 2, 0]);
  m.face([[-0.75, 1, half + 0.37], [-0.35, 1, half + 0.37], [-0.35, 1.3, half + 0.37], [-0.75, 1.3, half + 0.37]], '#e8720c', [0, 1, 0]);
  named(s, 1.235, 1.28, -1.9, 3.6);
}

// ------------------------------------------------------------------ container, 40 feet
const BOX = CONTAINER.length / 2;
function container(s: Sketch): void {
  const [y0, y1, w] = [1.24, CONTAINER.height, 1.2];
  // folded sheet: a step out, a step in
  const sheet = (len: number): THREE.BufferGeometry => {
    const at: [number, number][] = [];
    const n = Math.round(len / 0.28);
    for (let i = 0; i < n; i++) for (const [k, d] of [[0, 0], [0.34, 0], [0.5, 0.035], [0.84, 0.035]] as const) at.push([((i + k) / n - 0.5) * len, d]);
    at.push([len / 2, 0]);
    const pos: number[] = [];
    for (let i = 0; i + 1 < at.length; i++) {
      const [[a, p], [b, q]] = [at[i]!, at[i + 1]!];
      const [u, v] = [y1 - y0 - 0.2, 0];
      pos.push(a, v, p, b, v, q, b, u, q, a, v, p, b, u, q, a, u, p);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };
  s.box(COL, [2.36, 0.05, BOX * 2 - 0.1], [0, y1 - 0.04, 0]).box(COL, [2.36, y1 - y0 - 0.1, 0.05], [0, (y0 + y1) / 2, -BOX + 0.06]);
  for (const x of [-1, 1]) {
    s.add(COL, sheet(BOX * 2 - 0.2), [x * (w - 0.03), y0 + 0.1, 0], [0, (x * Math.PI) / 2, 0]);
    for (const y of [y0 + 0.07, y1 - 0.06]) s.box(COL, [0.07, 0.13, BOX * 2], [x * (w - 0.015), y, 0]);
    for (const z of [-BOX + 0.07, BOX - 0.07]) {
      s.box(COL, [0.14, y1 - y0, 0.14], [x * (w - 0.05), (y0 + y1) / 2, z]);
      for (const y of [y0 + 0.07, y1 - 0.06]) s.box(MAT.frame, [0.17, 0.12, 0.17], [x * (w - 0.05), y, z]);
    }
    s.box(COL, [1.08, y1 - y0 - 0.26, 0.05], [x * 0.55, (y0 + y1) / 2, BOX - 0.05]);
    for (const at of [0.25, 0.8]) s.tube(MAT.steel, [x * at, y0 + 0.1, BOX], [x * at, y1 - 0.1, BOX], 0.018, 8).box(MAT.dullSteel, [0.32, 0.04, 0.03], [x * at, y0 + 0.95, BOX + 0.01]);
  }
  for (const z of [-BOX + 0.3, -1.5, 1.5, BOX - 0.3]) s.box(MAT.frame, [2.3, 0.14, 0.2], [0, 1.17, z]);
  boards(s, BOX - 0.01, 1.05);
}

// ------------------------------------------------------------------ flatbed with sawn timber
const BED = FLATBED.length / 2;
const TIMBER = new THREE.MeshStandardMaterial({ color: 0xb59a6c, roughness: 0.8 });
const STACKS = [-4.35, 0, 4.35];
function flatbed(s: Sketch): void {
  s.box(MAT.wood, [2.44, 0.05, BED * 2 - 0.1], [0, 1.28, 0]).box(COL, [2.5, 1.1, 0.07], [0, 1.8, -BED + 0.05], undefined, 0.02);
  for (const x of [-1, 1]) {
    s.box(COL, [0.05, 0.17, BED * 2], [x * 1.245, 1.24, 0], undefined, 0.015);
    for (const z of STACKS) for (const dz of [-1.3, 1.3]) s.box(MAT.dullSteel, [0.05, 1.05, 0.09], [x * 1.23, 1.78, z + dz]);
  }
  for (const z of STACKS) {
    for (const x of [-0.6, 0.6]) for (const y of [0, 1]) {
      s.box(TIMBER, [1.1, 0.4, 3.9], [x, 1.58 + y * 0.5, z]);
      for (let k = 1; k < 4; k++) s.box(MAT.wood, [1.106, 0.012, 3.906], [x, 1.38 + y * 0.5 + k * 0.1, z]);
      for (let k = 1; k < 6; k++) s.box(MAT.wood, [0.012, 0.402, 3.908], [x - 0.55 + (k * 1.1) / 6, 1.58 + y * 0.5, z]);
    }
    for (const dz of [-1.2, 1.2]) for (const y of [1.34, 1.83]) s.box(MAT.darkWood, [2.3, 0.08, 0.1], [0, y, z + dz]);
    for (const dz of [-0.9, 0.9]) s.box(BOARD, [2.32, 0.012, 0.05], [0, 2.292, z + dz]).box(BOARD, [0.012, 0.98, 0.05], [1.16, 1.8, z + dz]).box(BOARD, [0.012, 0.98, 0.05], [-1.16, 1.8, z + dz]);
  }
  boards(s, BED);
}
function farFlatbed(s: Sketch, m: Maker): void {
  crate(s, COL, 2.5, 1.18, 1.32, -BED, BED);
  s.add(COL, new THREE.PlaneGeometry(2.5, 1.05), [0, 1.82, -BED + 0.02], [0, Math.PI, 0]).add(COL, new THREE.PlaneGeometry(2.5, 1.05), [0, 1.82, -BED + 0.04]);
  for (const z of STACKS) m.box(-1.15, 1.3, z - 1.95, 1.15, 2.29, z + 1.95, '#b59a6c');
}

// ------------------------------------------------------------------ new cars on two decks
const CAR_COLOURS = ['#a9adb0', '#18294a', '#a3171b', '#111214', '#dddeda', '#1b3a2d'] as const;
const carPaints = CAR_COLOURS.map((c) => {
  const p = paint(new THREE.Color(c).getHex(), 0.1);
  p.name = 'trim'; // it keeps its own colour whatever the lorry has
  return p;
});
/** Two below, for the front of the trailer lies on the tractor. Where each stands: middle, height of its wheels, tilt (front up). */
const PLACES = [[-4.35, 2.42, 0.02], [0, 2.42, 0], [4.45, 2.42, -0.03], [-1.35, 1.0, 0], [3.2, 1.05, -0.02]] as const;
const SIDE: readonly (readonly [number, number])[] = [[-2.02, 0.3], [2.0, 0.3], [2.04, 0.62], [1.95, 0.92], [1.0, 0.98], [-0.95, 0.94], [-1.85, 0.78], [-2.04, 0.58]];
const TOP: readonly (readonly [number, number])[] = [[-0.95, 0.92], [1.72, 0.94], [1.2, 1.36], [-0.2, 1.38]];
function carrier(s: Sketch): void {
  const half = CARRIER.length / 2;
  for (const x of [-1, 1]) {
    s.box(COL, [0.09, 0.2, half * 2], [x * 1.22, 2.36, 0], undefined, 0.02).box(COL, [0.09, 0.24, half + 3.5], [x * 1.22, 0.98, (half - 3.5) / 2], undefined, 0.02)
      .box(MAT.dullSteel, [0.45, 0.05, half * 2 - 0.1], [x * 0.75, 2.4, 0]).box(MAT.dullSteel, [0.45, 0.05, half + 3.5], [x * 0.75, 1.0, (half - 3.5) / 2]);
    for (const z of [-half + 0.12, -3.4, 2.55, half - 0.12]) s.box(COL, [0.1, z < -4 ? 1.2 : 1.5, 0.14], [x * 1.22, z < -4 ? 1.85 : 1.7, z], undefined, 0.02);
    s.tube(COL, [x * 1.22, 1.05, -3.4], [x * 1.22, 2.3, -5.4], 0.045, 8).tube(COL, [x * 1.22, 1.05, 2.55], [x * 1.22, 2.3, 0.3], 0.045, 8);
  }
  for (const z of [-half + 0.1, 0, half - 0.1]) s.box(MAT.frame, [2.4, 0.12, 0.14], [0, 2.33, z]);
  PLACES.forEach(([z, y, tilt], i) => {
    const c = new Sketch().slab(carPaints[i]!, SIDE, 1.7, 0, 0.06).slab(MAT.darkGlass, TOP, 1.44, 0, 0.03).box(carPaints[i]!, [1.36, 0.05, 1.35], [0, 1.4, 0.5], undefined, 0.02)
      .box(MAT.lampWhite, [1.5, 0.12, 0.05], [0, 0.66, -2.08]).box(MAT.lampRed, [1.6, 0.13, 0.05], [0, 0.76, 2.06]);
    for (const w of [-1.25, 1.27]) for (const x of [-0.78, 0.78]) c.drum(MAT.rubber, 0.3, 0.19, [x, 0.3, w], 18).drum(MAT.steel, 0.19, 0.2, [x, 0.3, w], 12);
    c.build().traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) s.add(mesh.material as THREE.Material, mesh.geometry, [0, y, z], [tilt, 0, 0]);
    });
  });
  boards(s, half - 0.02, 1.12);
}
function farCarrier(s: Sketch, m: Maker): void {
  const half = CARRIER.length / 2;
  for (const x of [-1, 1]) {
    const flat = (z0: number, z1: number, y: number, high: number): void => void s.add(COL, new THREE.PlaneGeometry(z1 - z0, high), [x * 1.25, y, (z0 + z1) / 2], [0, (x * Math.PI) / 2, 0]);
    flat(-half, half, 2.36, 0.22);
    flat(-3.5, half, 1, 0.22);
    for (const z of [-3.4, 2.55, half - 0.12]) flat(z - 0.08, z + 0.08, 1.7, 1.3);
  }
  m.face([[-1.2, 2.44, -half], [1.2, 2.44, -half], [1.2, 2.44, half], [-1.2, 2.44, half]], '#4c4f52', [0, 0, 0]);
  PLACES.forEach(([z, y], i) => {
    const at: P3 = [0, y + 0.6, z];
    const [a, b, c, d] = [z - 2.03, z + 2.03, z - 0.95, z + 1.7];
    for (const x of [-0.85, 0.85]) m.face([[x, y + 0.2, a], [x, y + 0.2, b], [x, y + 0.92, b], [x, y + 0.82, a]], CAR_COLOURS[i]!, at);
    for (const e of [a, b]) m.face([[-0.85, y + 0.2, e], [0.85, y + 0.2, e], [0.85, y + 0.85, e], [-0.85, y + 0.85, e]], CAR_COLOURS[i]!, at);
    for (const x of [-0.72, 0.72]) m.face([[x, y + 0.86, c], [x, y + 0.92, d], [x, y + 1.38, d - 0.5], [x, y + 1.38, c + 0.7]], '#15181a', at);
    if (i < 3) {
      m.face([[-0.72, y + 1.4, c + 0.7], [0.72, y + 1.4, c + 0.7], [0.72, y + 1.4, d - 0.5], [-0.72, y + 1.4, d - 0.5]], CAR_COLOURS[i]!, at);
      m.face([[-0.72, y + 0.86, c], [0.72, y + 0.86, c], [0.72, y + 1.38, c + 0.7], [-0.72, y + 1.38, c + 0.7]], '#15181a', at);
    }
  });
}

const HALF = CURTAIN.length / 2;
export const TRAILER_SHAPES = {
  [CURTAIN.id]: () => ({ near: on(CURTAIN, (s) => curtainBody(s, -HALF, HALF, CURTAIN.height, 10.4)), far: farOn(CURTAIN, (s, m) => farCurtainBody(s, m, -HALF, HALF, CURTAIN.height, 10.4)) }),
  [TANKER.id]: () => ({ near: on(TANKER, tank), far: farOn(TANKER, farTank) }),
  [CONTAINER.id]: () => ({ near: on(CONTAINER, container), far: farOn(CONTAINER, (s) => crate(s, COL, 2.42, 1.2, CONTAINER.height, -BOX, BOX)) }),
  [FLATBED.id]: () => ({ near: on(FLATBED, flatbed), far: farOn(FLATBED, farFlatbed) }),
  [CARRIER.id]: () => ({ near: on(CARRIER, carrier), far: farOn(CARRIER, farCarrier) }),
};
