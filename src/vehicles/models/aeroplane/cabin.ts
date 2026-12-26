// Inside the plane: lining, floor, two seats, dashboard, yokes, pedals, luggage behind.
// While somebody looks out of the pilot's seat, live instruments and a moving yoke take the place of everything that lies
// wholly in the box z −1.125..−0.8, y 1.15..1.53, |x| < 0.435 (src/player/inside/flight.ts): so the still ones are in it.
import * as THREE from 'three';
import { MAT, Sketch, type V3 } from '../../sketch';
import { even } from '../../shell';
import { ROOM, seat } from '../heli/cockpit';
import { POST, at, deg, lining, room, skin } from './hull';

const FLOOR = 0.6;
const FRONT = -1.27;
const REAR = 1.12;
const FACE = -1.07;

export function cabin(s: Sketch): void {
  lined(s);
  // the helicopter's seat, 30 cm further back
  for (const x of [-1, 1]) {
    const one = new Sketch();
    seat(one, x * 0.25);
    for (const m of one.build().children as THREE.Mesh[]) {
      const g = m.geometry.clone().translate(0, 0.02, 0.31);
      const p = g.getAttribute('position');
      // its foot ends on this floor, which is higher
      for (let i = 0; i < p.count; i++) p.setY(i, Math.max(FLOOR, p.getY(i)));
      s.add(m.material as THREE.Material, g);
    }
  }
  dashboard(s);
  controls(s);
  // shelf and a net for luggage
  s.box(ROOM.seat, [0.94, 0.05, 0.62], [0, 0.8, 0.74], undefined, 0.02, 1).box(ROOM.seat, [0.42, 0.22, 0.26], [-0.18, 0.93, 0.8], [0, 0.2, 0], 0.05, 2).tube(ROOM.black, [-0.26, 1.05, 0.79], [-0.1, 1.05, 0.83], 0.012, 6);
}

/** The hull's own section as a wall. */
function wall(s: Sketch, z: number, to: 1 | -1): void {
  const rim = even(-180, 180, 40).map((d) => new THREE.Vector3(...skin(deg(d), z)));
  const p: number[] = [];
  for (let i = 0; i + 1 < rim.length; i++) for (const v of [new THREE.Vector3(0, 1.1, z), rim[i]!, rim[i + 1]!]) p.push(v.x * 0.99, 1.1 + (v.y - 1.1) * 0.99, v.z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 2 ? to : 0)), 3));
  s.add(ROOM.seat, g);
}

/** A level sheet from skin to skin. */
function deck(s: Sketch, mat: THREE.Material, y: number, zs: readonly number[], short = 0.008): void {
  const p: number[] = [];
  for (let i = 0; i + 1 < zs.length; i++) {
    const [a, b] = [zs[i]!, zs[i + 1]!];
    const [wa, wb] = [room(a, y) - short, room(b, y) - short];
    p.push(-wa, y, a, -wb, y, b, wb, y, b, -wa, y, a, wb, y, b, wa, y, a);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  s.add(mat, g);
}

function lined(s: Sketch): void {
  wall(s, FRONT, 1);
  wall(s, REAR + 0.1, -1);
  deck(s, ROOM.dark, FLOOR, even(FRONT, 0.9, 12));
  for (const x of [-1, 1]) s.box(ROOM.black, [0.34, 0.012, 0.4], [x * 0.26, FLOOR + 0.01, -0.85], undefined, 0.004, 1);
  // roof between windscreen and rear pane
  lining(s, ROOM.seat, -0.68, 0.64, () => -at(0, 1.92)[0], () => at(0, 1.92)[0], 0.014, [14, 12]);
  for (const x of [-1, 1]) {
    const height = (y: number) => (z: number): number => x * at(z, y)[0];
    lining(s, ROOM.seat, FRONT, REAR, height(1.3), height(FLOOR), 0.012, [10, 20]);
    // posts: beside the windscreen, behind the door, behind the last window
    const edge = ([a, b]: readonly [readonly [number, number], readonly [number, number]], in_: number) => (z: number): number => {
      const t = Math.max(0, Math.min(1, (z - a[1]) / (b[1] - a[1])));
      return x * (a[0] + (b[0] - a[0]) * t + in_);
    };
    lining(s, ROOM.seat, -1.12, -0.7, edge(POST.front, 0.005), edge(POST.rear, -0.005), 0.012, [2, 8]);
    lining(s, ROOM.seat, FRONT, -1.05, height(1.44), height(1.28), 0.014, [3, 3]);
    lining(s, ROOM.seat, 0.06, 0.17, height(1.94), height(1.29), 0.014, [8, 1]);
    lining(s, ROOM.seat, 0.93, REAR + 0.1, () => x * deg(39), height(1.29), 0.014, [8, 3]);
    // door card: field, arm rest, pocket, lever, window rail
    lining(s, ROOM.black, -0.96, 0.04, height(1.2), height(0.72), 0.024, [8, 8]);
    const side = (z: number, y: number, deep: number): V3 => [x * (room(z, y) - deep), y, z];
    s.box(ROOM.black, [0.05, 0.04, 0.4], side(-0.36, 1.03, 0.045), undefined, 0.016, 1).box(ROOM.black, [0.028, 0.14, 0.4], side(-0.5, 0.76, 0.045), undefined, 0.012, 1)
      .tube(MAT.dullSteel, side(-0.12, 1.12, 0.04), side(-0.24, 1.13, 0.05), 0.008, 8);
  }
  // sun shades and the lamp
  for (const x of [-1, 1]) s.box(ROOM.black, [0.3, 0.012, 0.13], [x * 0.24, 1.985, -0.62], [-0.35, 0, 0], 0.005, 1);
  s.ball(MAT.lampWhite, [0.04, 0.012, 0.04], [0, 2.045, -0.1], undefined, 10);
}

const HIGH = 1.335;
function dial(s: Sketch, x: number, y: number, r: number, value: number): void {
  const n = r < 0.03 ? 14 : 24;
  const turn = (t: number): number => (1.25 - 1.5 * t) * Math.PI;
  s.add(MAT.dullSteel, new THREE.RingGeometry(r * 0.95, r * 1.08, n), [x, y, FACE + 0.005]).add(ROOM.dark, new THREE.CircleGeometry(r, n), [x, y, FACE + 0.004]);
  const marks = r < 0.03 ? 5 : 11;
  for (let i = 0; i < marks; i++) s.add(i === marks - 1 ? MAT.red : MAT.white, new THREE.PlaneGeometry(r * 0.18, r * 0.06).translate(r * 0.8, 0, 0).rotateZ(turn(i / (marks - 1))), [x, y, FACE + 0.0055]);
  s.add(MAT.white, new THREE.PlaneGeometry(r * 0.8, r * 0.08).translate(r * 0.3, 0, 0).rotateZ(turn(value)), [x, y, FACE + 0.007]);
}

function dashboard(s: Sketch): void {
  // stays: a shelf under the windscreen and the lower edge; in the box: the board with its dials
  deck(s, ROOM.dark, 1.42, even(FRONT, -1.06, 5), 0.035);
  s.box(ROOM.black, [0.86, 0.28, 0.05], [0, HIGH, FACE - 0.025], undefined, 0.02, 1).box(ROOM.dark, [0.84, 0.014, 0.07], [0, HIGH + 0.143, FACE + 0.012], [0.06, 0, 0], 0.006, 1);
  for (const [i, x] of [-0.36, -0.26, -0.16].entries()) {
    dial(s, x, HIGH + 0.07, 0.041, [0.05, 0.5, 0.3][i]!);
    dial(s, x, HIGH - 0.03, 0.041, [0.45, 0.62, 0.5][i]!);
  }
  for (let k = 0; k < 4; k++) dial(s, -0.42 + 0.33 + (k % 2) * 0.055, HIGH + 0.085 - Math.floor(k / 2) * 0.055, 0.022, 0.3 + k * 0.13);
  // radios in the middle, a pocket on the right, switches and knobs along the lower edge
  for (let i = 0; i < 4; i++) {
    const y = HIGH + 0.1 - i * 0.052;
    s.box(ROOM.dark, [0.16, 0.044, 0.012], [0.1, y, FACE + 0.003], undefined, 0.003, 1).box(ROOM.trim, [0.07, 0.014, 0.002], [0.09, y + 0.007, FACE + 0.01]);
    for (const x of [0.032, 0.168]) s.add(MAT.dullSteel, new THREE.CylinderGeometry(0.008, 0.009, 0.014, 12).rotateX(Math.PI / 2), [x, y, FACE + 0.014]);
  }
  s.box(ROOM.dark, [0.2, 0.15, 0.008], [0.32, HIGH + 0.03, FACE + 0.002], undefined, 0.003, 1).box(MAT.dullSteel, [0.03, 0.01, 0.01], [0.32, HIGH + 0.085, FACE + 0.008]);
  for (let i = 0; i < 7; i++) s.box(i === 0 ? MAT.red : ROOM.trim, [0.014, 0.022, 0.014], [-0.4 + i * 0.03, HIGH - 0.118, FACE + 0.004], [0.3, 0, 0], 0.003, 1);
  for (const [x, mat] of [[0.02, ROOM.dark], [0.075, MAT.red]] as const) s.tube(MAT.dullSteel, [x, HIGH - 0.112, FACE], [x, HIGH - 0.112, FACE + 0.05], 0.006, 8).ball(mat, [0.017, 0.017, 0.012], [x, HIGH - 0.112, FACE + 0.056], undefined, 10);
  // compass on the windscreen
  s.box(ROOM.black, [0.06, 0.05, 0.05], [0, 1.56, -1.03], undefined, 0.016, 1).box(MAT.white, [0.036, 0.012, 0.002], [0, 1.562, -1.004]).tube(ROOM.black, [0, 1.58, -1.03], [0, 1.68, -1.0], 0.005, 6);
}

function controls(s: Sketch): void {
  for (const x of [-0.25, 0.25]) {
    s.tube(MAT.dullSteel, [x, 1.21, FACE], [x, 1.21, -0.9], 0.012, 10).box(ROOM.black, [0.18, 0.03, 0.026], [x, 1.21, -0.89], undefined, 0.01, 1);
    for (const u of [-1, 1]) s.tube(ROOM.black, [x + u * 0.092, 1.2, -0.89], [x + u * 0.115, 1.3, -0.885], 0.014, 10);
    // pedals
    for (const u of [-1, 1]) s.pipe(MAT.dullSteel, [[x + u * 0.08, 0.7, -1.25], [x + u * 0.08, 0.64, -1.13]], 0.009, 5).box(MAT.dullSteel, [0.09, 0.12, 0.012], [x + u * 0.08, 0.655, -1.11], [-0.35, 0, 0], 0.005, 1);
  }
  // between the seats: trim wheel and the lever of the flaps
  s.box(ROOM.black, [0.09, 0.56, 0.14], [0, 0.82, -1.16], [-0.1, 0, 0], 0.02, 1).drum(ROOM.dark, 0.07, 0.025, [0, 0.8, -1.08], 20)
    .tube(MAT.dullSteel, [0, FLOOR, -0.5], [0, 0.7, -0.68], 0.01, 8).tube(ROOM.dark, [0, 0.68, -0.66], [0, 0.75, -0.73], 0.015, 10);
}
