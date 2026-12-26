// Inside the helicopter: floor, lining, seats, pedals, levers, instruments.
// While somebody looks out of the pilot's seat, live instruments and a moving stick take the place of everything that lies
// wholly in the box z −1.6..−1.05, y 0.77..1.3, |x| < 0.5: so the still panel and the stick are in it, and nothing else.
import * as THREE from 'three';
import { MAT, type Sketch, type V3 } from '../../sketch';
import { even } from '../../shell';
import { at, deg, lining, room, skin } from './hull';
import { roomLight } from '../../room-light';

const stuff = (color: number, roughness: number): THREE.MeshStandardMaterial => roomLight(new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide }));
/** Colours of the cabin, light enough to be read under its roof. */
export const ROOM = { black: stuff(0x3a3c40, 0.7), dark: stuff(0x1c1d1f, 0.95), trim: stuff(0x8b8d8f, 0.9), seat: stuff(0x55514a, 0.85) } as const;

const FLOOR = 0.47;
/** Behind the pedals the floor ends: below them is glass. */
const EDGE = -1.2;
/** Wall to the engine. */
const WALL = 0.6;
/** Middle of the panel's face and how far it leans back. */
const PANEL: V3 = [-0.12, 1.07, -1.365];
const LEAN = -0.5;

export function cockpit(s: Sketch): void {
  shellInside(s);
  for (const x of [-1, 1]) seat(s, x * 0.33);
  bench(s);
  panel(s);
  controls(s);
  overhead(s);
}

function shellInside(s: Sketch): void {
  // floor from side to side along the skin; its other face shows from outside through the panes in the nose
  const zs = even(EDGE, WALL, 14);
  for (const up of [true, false]) {
    const p: number[] = [];
    const y = up ? FLOOR : FLOOR - 0.03;
    for (let i = 0; i + 1 < zs.length; i++) {
      const [a, b] = [zs[i]!, zs[i + 1]!];
      const [wa, wb] = [room(a, y) - 0.004, room(b, y) - 0.004];
      const q: V3[] = [[-wa, y, a], [-wb, y, b], [wb, y, b], [wa, y, a]];
      if (!up) q.reverse();
      for (const k of [0, 1, 2, 0, 2, 3]) p.push(...q[k]!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    s.add(MAT.frame, g);
  }
  s.box(MAT.dullSteel, [room(EDGE, FLOOR - 0.03) * 2 - 0.02, 0.034, 0.012], [0, FLOOR - 0.013, EDGE]);
  // mats with ribs under the feet
  for (const x of [-1, 1]) {
    s.box(ROOM.black, [0.3, 0.01, 0.28], [x * 0.29, FLOOR + 0.005, -0.99], undefined, 0.004, 1).box(ROOM.black, [0.4, 0.01, 0.34], [x * 0.3, FLOOR + 0.005, -0.12], undefined, 0.004, 1);
    for (let k = 0; k < 7; k++) s.box(ROOM.dark, [0.27, 0.004, 0.012], [x * 0.29, FLOOR + 0.012, -1.11 + k * 0.04]);
  }
  // wall to the engine: the hull's own section
  const rim = even(-180, 180, 36).map((d) => new THREE.Vector3(...skin(deg(d), WALL)));
  const p: number[] = [];
  for (let i = 0; i + 1 < rim.length; i++) for (const v of [new THREE.Vector3(0, 1.1, WALL), rim[i]!, rim[i + 1]!]) p.push(v.x * 0.995, v.y, v.z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 2 ? -1 : 0)), 3));
  s.add(ROOM.trim, g);
  // roof and sides
  lining(s, ROOM.trim, -0.25, WALL, () => -deg(38), () => deg(38), 0.014, [12, 10]);
  for (const x of [-1, 1]) {
    const line = (y: number) => (z: number): number => x * at(z, y)[0];
    lining(s, ROOM.trim, EDGE, WALL, line(0.955), line(FLOOR), 0.01, [8, 16]);
    // on into the nose, above the panes at the feet; one row, so that none of it lies wholly in the box
    lining(s, ROOM.trim, -1.69, EDGE + 0.04, line(0.955), () => x * deg(99), 0.016, [1, 8]);
    // door card: a raised field, pocket, arm rest, pull and lever
    lining(s, ROOM.seat, -0.94, -0.2, line(0.93), line(0.56), 0.026, [6, 8]);
    const side = (z: number, y: number, deep: number): V3 => [x * (room(z, y) - deep), y, z];
    s.box(ROOM.black, [0.06, 0.045, 0.36], side(-0.5, 0.86, 0.045), undefined, 0.018, 1)
      .box(ROOM.black, [0.03, 0.13, 0.32], side(-0.62, 0.64, 0.064), [0, 0, x * 0.2], 0.012, 1)
      .pipe(MAT.dullSteel, [side(-0.82, 0.88, 0.03), side(-0.81, 0.88, 0.055), side(-0.75, 0.88, 0.055), side(-0.74, 0.88, 0.03)], 0.006, 6);
    // rail along the post between door and bench
    lining(s, ROOM.trim, -0.16, -0.06, line(1.66), line(0.95), 0.012, [8, 1]);
  }
}

/** Belt over a bent line, 4 cm wide across x. */
function strap(s: Sketch, points: readonly V3[]): void {
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [new THREE.Vector3(...points[i]!), new THREE.Vector3(...points[i + 1]!)];
    const way = b.clone().sub(a);
    const g = new THREE.BoxGeometry(0.038, 0.005, way.length() + 0.006).applyMatrix4(new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 0.3, -1)));
    s.add(MAT.dullSteel, g, a.add(b).multiplyScalar(0.5).toArray() as [number, number, number]);
  }
}

export function seat(s: Sketch, x: number): void {
  const tilt = 0.14;
  /** On the front of the back rest: across, up along it, forwards from its middle. */
  const back = (u: number, v: number, w: number): V3 => [x + u, 1.1 + v * Math.cos(tilt) + w * Math.sin(tilt), -0.45 + v * Math.sin(tilt) - w * Math.cos(tilt)];
  // box it stands on, pan, two cushions with bolsters
  s.box(ROOM.trim, [0.36, 0.2, 0.36], [x, FLOOR + 0.1, -0.72], undefined, 0.02, 1).box(MAT.frame, [0.43, 0.05, 0.47], [x, 0.695, -0.745], [0.06, 0, 0], 0.02, 1)
    .box(ROOM.seat, [0.31, 0.1, 0.44], [x, 0.765, -0.765], [0.07, 0, 0], 0.04, 1)
    .box(MAT.frame, [0.42, 0.62, 0.05], back(0, -0.02, -0.055), [tilt, 0, 0], 0.024, 1)
    .box(ROOM.seat, [0.29, 0.27, 0.08], back(0, -0.15, 0.01), [tilt, 0, 0], 0.034, 1).box(ROOM.seat, [0.29, 0.27, 0.075], back(0, 0.135, 0.005), [tilt, 0, 0], 0.034, 1);
  for (const u of [-1, 1]) {
    s.box(ROOM.black, [0.075, 0.12, 0.45], [x + u * 0.18, 0.775, -0.765], [0.07, 0, u * 0.18], 0.032, 1).box(ROOM.black, [0.075, 0.54, 0.1], back(u * 0.172, -0.01, 0.018), [tilt, 0, 0], 0.034, 1);
    s.tube(MAT.dullSteel, back(u * 0.06, 0.27, -0.03), back(u * 0.06, 0.38, -0.03), 0.007, 8);
    // harness: over the shoulders and across the lap, to a buckle that lies on the cushion
    strap(s, [back(u * 0.075, 0.3, -0.085), back(u * 0.075, 0.298, 0.012), back(u * 0.07, 0.2, 0.05), back(u * 0.055, -0.12, 0.062), [x + u * 0.025, 0.835, -0.6], [x + u * 0.018, 0.832, -0.68]]);
    s.tube(MAT.dullSteel, [x + u * 0.215, 0.74, -0.55], [x + u * 0.03, 0.838, -0.69], 0.011, 6);
  }
  s.box(ROOM.black, [0.24, 0.15, 0.075], back(0, 0.415, -0.015), [tilt, 0, 0], 0.034, 1).add(MAT.frame, new THREE.CylinderGeometry(0.03, 0.03, 0.018, 16), [x, 0.842, -0.7]).add(MAT.red, new THREE.CylinderGeometry(0.014, 0.014, 0.022, 12), [x, 0.844, -0.7]);
}

function bench(s: Sketch): void {
  s.box(ROOM.trim, [0.8, 0.22, 0.24], [0, FLOOR + 0.12, 0.27], undefined, 0.02, 1);
  for (const x of [-1, 1]) {
    s.box(ROOM.seat, [0.48, 0.12, 0.42], [x * 0.245, 0.765, 0.33], [0.06, 0, 0], 0.045, 1).box(ROOM.seat, [0.46, 0.56, 0.1], [x * 0.235, 1.08, 0.5], [0.13, 0, 0], 0.045, 1).box(ROOM.black, [0.25, 0.14, 0.07], [x * 0.235, 1.43, 0.53], [0.1, 0, 0], 0.03, 1);
    strap(s, [[x * 0.4, 0.8, 0.46], [x * 0.33, 0.842, 0.3], [x * 0.24, 0.84, 0.24]]);
    strap(s, [[x * 0.38, 1.36, 0.47], [x * 0.3, 1.05, 0.425], [x * 0.2, 0.86, 0.38]]);
  }
}

/** A point of the panel's face: to the right, up along it, out of it. */
const face = (u: number, v: number, out: number): V3 => [PANEL[0] + u, PANEL[1] + v * Math.cos(LEAN) - out * Math.sin(LEAN), PANEL[2] + v * Math.sin(LEAN) + out * Math.cos(LEAN)];
const onFace = (s: Sketch, mat: THREE.Material, g: THREE.BufferGeometry, u: number, v: number, out: number): void => void s.add(mat, g, face(u, v, out), [LEAN, 0, 0]);

/** Round dial: rim, dark ground, marks over three quarters of the circle, a hand at `value` 0..1. */
function dial(s: Sketch, u: number, v: number, r: number, value: number, marks = 11): void {
  const small = r < 0.03;
  const angle = (t: number): number => (1.25 - 1.5 * t) * Math.PI;
  onFace(s, MAT.dullSteel, new THREE.RingGeometry(r * 0.95, r * 1.1, small ? 14 : 24), u, v, 0.0045);
  onFace(s, ROOM.dark, new THREE.CircleGeometry(r, small ? 14 : 24), u, v, 0.0025);
  for (let i = 0; i < marks; i++) {
    const long = i % 2 ? 0.1 : 0.2;
    onFace(s, i >= marks - 2 ? MAT.red : MAT.white, new THREE.PlaneGeometry(r * long, r * 0.05).translate(r * (0.9 - long / 2), 0, 0).rotateZ(angle(i / (marks - 1))), u, v, 0.0035);
  }
  onFace(s, MAT.white, new THREE.BoxGeometry(r * 0.86, r * 0.075, 0.0012).translate(r * 0.3, 0, 0).rotateZ(angle(value)), u, v, 0.0055);
  if (!small) onFace(s, MAT.frame, new THREE.CircleGeometry(r * 0.12, 8), u, v, 0.0066);
}

function panel(s: Sketch): void {
  // case, face plate, shield against glare above it
  s.box(ROOM.black, [0.46, 0.272, 0.1], face(0, 0, -0.056), [LEAN, 0, 0], 0.03, 1);
  onFace(s, MAT.frame, new THREE.BoxGeometry(0.435, 0.246, 0.004), 0, 0, -0.003);
  s.box(ROOM.dark, [0.46, 0.014, 0.105], face(0, 0.14, 0.022), [LEAN + 0.38, 0, 0], 0.006, 1);
  for (const u of [-1, 1]) s.box(ROOM.dark, [0.012, 0.1, 0.075], face(u * 0.229, 0.09, 0.006), [LEAN + 0.2, 0, 0], 0.005, 1);
  // six for flying, the artificial horizon in the middle above; a column of small ones for the engine
  for (const [i, u] of [-0.165, -0.075, 0.015].entries()) {
    if (i !== 1) dial(s, u, 0.055, 0.037, [0.12, 0, 0.3][i]!);
    dial(s, u, -0.04, 0.037, [0.06, 0.62, 0.5][i]!, 13);
  }
  onFace(s, MAT.dullSteel, new THREE.RingGeometry(0.035, 0.0405, 24), -0.075, 0.055, 0.0045);
  onFace(s, ROOM.trim, new THREE.CircleGeometry(0.037, 20, 0, Math.PI), -0.075, 0.055, 0.003);
  onFace(s, ROOM.dark, new THREE.CircleGeometry(0.037, 20, Math.PI, Math.PI), -0.075, 0.055, 0.003);
  onFace(s, MAT.white, new THREE.PlaneGeometry(0.072, 0.0022), -0.075, 0.055, 0.004);
  for (const v of [-0.018, -0.01, 0.01, 0.018]) onFace(s, MAT.white, new THREE.PlaneGeometry(Math.abs(v), 0.0012), -0.075, 0.055 + v, 0.004);
  for (const u of [-0.017, 0.017]) onFace(s, MAT.red, new THREE.BoxGeometry(0.016, 0.003, 0.0014), -0.075 + u, 0.055, 0.0052);
  for (const [i, v] of [0.072, 0.024, -0.024, -0.072].entries()) for (const [k, u] of [0.092, 0.145, 0.194].entries()) if (k < 2 || i % 2 === 0) dial(s, u, v, 0.0195, [0.3, 0.55, 0.45, 0.7, 0.2, 0.62][(i + k * 2) % 6]!, 7);
  // warning lamps in a row, switches below
  for (let i = 0; i < 8; i++) onFace(s, i === 2 ? MAT.lampRed : i % 3 ? ROOM.dark : ROOM.trim, new THREE.BoxGeometry(0.02, 0.009, 0.003), -0.16 + i * 0.026, 0.108, 0.001);
  for (let i = 0; i < 9; i++) toggle(s, face(-0.18 + i * 0.03, -0.102, 0), LEAN, i % 4 === 1);
  for (const u of [0.194, 0.145]) onFace(s, ROOM.black, new THREE.CylinderGeometry(0.009, 0.011, 0.014, 14).rotateX(Math.PI / 2), u, -0.108, 0.006);
  // foot of the panel, from its case down into the pedestal
  s.box(ROOM.black, [0.2, 0.21, 0.13], [-0.06, 0.885, -1.36], [-0.12, 0, 0], 0.02, 1);
  // compass on the middle post
  s.box(ROOM.black, [0.06, 0.05, 0.05], [0, 1.42, -1.275], undefined, 0.016, 1).box(MAT.white, [0.036, 0.012, 0.002], [0, 1.422, -1.249]).tube(ROOM.black, [0, 1.44, -1.275], [0, 1.495, -1.265], 0.007, 6);

  // pedestal and the console between the seats with the radios
  s.box(ROOM.black, [0.21, 0.29, 0.16], [-0.02, 0.622, -1.32], [-0.08, 0, 0], 0.02, 1)
    .box(ROOM.black, [0.17, 0.2, 0.62], [0, FLOOR + 0.1, -0.98], undefined, 0.02, 1).box(MAT.frame, [0.17, 0.19, 0.012], [0, 0.695, -1.19], [-0.75, 0, 0], 0.004, 1);
  const slope = (u: number, v: number, out: number): V3 => [u, 0.695 + v * Math.cos(0.75) + out * Math.sin(0.75), -1.19 - v * Math.sin(0.75) + out * Math.cos(0.75)];
  for (const [i, v] of [0.055, 0.005, -0.05].entries()) {
    s.box(ROOM.dark, [0.152, i === 2 ? 0.05 : 0.042, 0.012], slope(0, v, 0.006), [-0.75, 0, 0], 0.003, 1).box(ROOM.trim, [0.07, 0.015, 0.002], slope(-0.012, v + 0.007, 0.013), [-0.75, 0, 0]);
    for (const u of [-0.062, 0.062]) s.add(MAT.dullSteel, new THREE.CylinderGeometry(0.008, 0.009, 0.014, 12).rotateX(Math.PI / 2), slope(u, v, 0.018), [-0.75, 0, 0]);
    for (let k = 0; k < 5; k++) s.box(MAT.white, [0.009, 0.005, 0.003], slope(-0.036 + k * 0.016, v - 0.012, 0.013), [-0.75, 0, 0]);
  }
  for (let i = 0; i < 4; i++) toggle(s, [-0.045 + i * 0.03, FLOOR + 0.2, -0.98], -Math.PI / 2, false);
  s.add(MAT.red, new THREE.CylinderGeometry(0.016, 0.018, 0.024, 14), [0.03, FLOOR + 0.212, -0.88]).add(MAT.dullSteel, new THREE.CylinderGeometry(0.014, 0.014, 0.03, 12), [-0.035, FLOOR + 0.213, -0.88]);
}

/** Small switch standing out of a face that leans by `lean`. */
function toggle(s: Sketch, p: V3, lean: number, red: boolean): void {
  const out = (d: number, up = 0): V3 => [p[0], p[1] - d * Math.sin(lean) + up, p[2] + d * Math.cos(lean)];
  s.add(MAT.dullSteel, new THREE.CylinderGeometry(0.0055, 0.0055, 0.004, 6).rotateX(Math.PI / 2), out(0.002), [lean, 0, 0]).tube(red ? MAT.red : MAT.white, out(0.002), out(0.017, 0.005), 0.0022, 5, 0.0032);
}

function controls(s: Sketch): void {
  // stick: its boot and foot stay, everything from 0.775 up lies in the box
  s.add(ROOM.dark, new THREE.CylinderGeometry(0.02, 0.062, 0.1, 18), [-0.33, FLOOR + 0.05, -1.12]).tube(MAT.frame, [-0.33, 0.5, -1.12], [-0.33, 0.766, -1.14], 0.013, 12);
  for (const y of [0.5, 0.525, 0.55]) s.add(ROOM.black, new THREE.TorusGeometry(0.062 - (y - 0.47) * 0.42, 0.005, 4, 12).rotateX(Math.PI / 2), [-0.33, y, -1.12]);
  s.pipe(MAT.frame, [[-0.33, 0.776, -1.14], [-0.33, 0.86, -1.145], [-0.33, 0.93, -1.125], [-0.33, 0.965, -1.105]], 0.013, 8)
    .tube(ROOM.black, [-0.33, 0.955, -1.11], [-0.33, 1.075, -1.085], 0.019, 14, 0.022).ball(ROOM.black, [0.027, 0.022, 0.024], [-0.33, 1.082, -1.085], undefined, 14)
    .add(ROOM.black, new THREE.CylinderGeometry(0.03, 0.026, 0.01, 16), [-0.33, 0.957, -1.11]).ball(MAT.red, [0.007, 0.007, 0.006], [-0.341, 1.097, -1.075], undefined, 8).box(MAT.dullSteel, [0.01, 0.01, 0.01], [-0.32, 1.1, -1.078], undefined, 0.003, 1).box(MAT.dullSteel, [0.01, 0.03, 0.014], [-0.33, 1.045, -1.112], [0.2, 0, 0], 0.004, 1);
  // cover where the second stick can be put in
  s.add(MAT.frame, new THREE.CylinderGeometry(0.05, 0.055, 0.014, 18), [0.33, FLOOR + 0.008, -1.12]);
  // pedals: two pairs on arms from a cross tube
  for (const x of [-1, 1]) {
    s.tube(MAT.dullSteel, [x * 0.33 - 0.15, 0.55, -1.23], [x * 0.33 + 0.15, 0.55, -1.23], 0.01, 10);
    for (const u of [-1, 1]) {
      const [px, pz] = [x * 0.33 + u * 0.085, -1.33 - u * 0.012];
      s.pipe(MAT.dullSteel, [[px, 0.55, -1.23], [px, 0.57, pz + 0.03], [px, 0.62, pz - 0.012]], 0.009, 5).box(MAT.dullSteel, [0.092, 0.12, 0.012], [px, 0.655, pz], [-0.35, 0, 0], 0.005, 1);
      for (let k = 0; k < 4; k++) s.box(ROOM.black, [0.084, 0.014, 0.008], [px, 0.62 + k * 0.024, pz + 0.021 - k * 0.0088], [-0.35, 0, 0]);
    }
  }
  // lever left of the pilot: pitch of all blades, throttle in the grip
  s.box(ROOM.dark, [0.05, 0.1, 0.16], [-0.592, 0.55, -0.46], undefined, 0.02, 1).pipe(MAT.frame, [[-0.592, 0.57, -0.44], [-0.592, 0.65, -0.6], [-0.592, 0.735, -0.8]], 0.012, 10)
    .tube(ROOM.black, [-0.592, 0.73, -0.79], [-0.592, 0.79, -0.93], 0.02, 14).tube(MAT.dullSteel, [-0.592, 0.755, -0.848], [-0.592, 0.76, -0.86], 0.0215, 14).box(ROOM.black, [0.055, 0.045, 0.05], [-0.592, 0.8, -0.95], [0.4, 0, 0], 0.012, 1).box(MAT.red, [0.012, 0.01, 0.012], [-0.605, 0.826, -0.94], [0.4, 0, 0]);
}

function overhead(s: Sketch): void {
  // follows the roof forward and down
  const lean = Math.PI / 2 - 0.24;
  const [y, z] = [1.725, -0.53];
  const on = (u: number, v: number, out: number): V3 => [u, y + v * Math.cos(lean) - out * Math.sin(lean), z + v * Math.sin(lean) + out * Math.cos(lean)];
  s.box(ROOM.black, [0.15, 0.36, 0.04], on(0, 0, -0.021), [lean, 0, 0], 0.016, 1).box(MAT.frame, [0.13, 0.33, 0.004], on(0, 0, 0), [lean, 0, 0]);
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) toggle(s, on(-0.045 + i * 0.03, -0.13 + r * 0.055, 0.002), lean, r === 0 && i === 3);
  for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) s.add(ROOM.dark, new THREE.CylinderGeometry(0.007, 0.007, 0.006, 10).rotateX(Math.PI / 2), on(-0.048 + i * 0.024, 0.035 + r * 0.032, 0.004), [lean, 0, 0]);
  s.box(MAT.red, [0.03, 0.05, 0.02], on(0.03, 0.145, 0.01), [lean, 0, 0], 0.006, 1).ball(MAT.lampWhite, [0.014, 0.014, 0.014], on(-0.035, 0.145, 0.006), undefined, 10);
}
