// Rowing boat and small motor boat, made here. y = 0 is the water.
import * as THREE from 'three';
import type { Car } from '../../player/car';
import type { Boat } from '../boat';
import { poseRider, type RiderPose } from '../rider';
import { MAT, Sketch, paint, type V3 } from '../sketch';
import { drawn, type VehicleView } from '../view';

interface Lines {
  length: number;
  beam: number;
  /** Height of the side at bow, middle and stern; depth below the water. */
  bow: number;
  side: number;
  stern: number;
  draught: number;
  /** Width of the stern as a share of the beam. */
  transom: number;
}

/** Half width and side height along the boat, t = 0 bow to 1 stern. */
function section(l: Lines, t: number): { half: number; top: number; keel: number; z: number } {
  const swell = Math.sin(Math.min(1, t / 0.62) * Math.PI * 0.5) ** 0.75;
  const half = Math.max(0.02, (l.beam / 2) * (t < 0.62 ? swell : 1 - (1 - l.transom) * ((t - 0.62) / 0.38) ** 1.6));
  const top = t < 0.5 ? l.bow + (l.side - l.bow) * Math.sin(t * Math.PI) : l.side + (l.stern - l.side) * ((t - 0.5) * 2) ** 2;
  return { half, top, keel: -l.draught * Math.min(1, t * 5), z: (t - 0.5) * l.length };
}

/** The shell as a skin with some thickness: outside, rim and inside with a floor just above the water. */
function shell(l: Lines, floor: number): { outside: THREE.BufferGeometry; inside: THREE.BufferGeometry } {
  const N = 22;
  const skin = (inner: boolean): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const idx: number[] = [];
    const d = inner ? 0.035 : 0;
    const rows = 7;
    for (let i = 0; i <= N; i++) {
      const s = section(l, Math.min(1, i / N + (inner && i === 0 ? 0.02 : 0)));
      const h = Math.max(0.005, s.half - d);
      const low = inner ? floor : s.keel;
      for (const [w, u] of [[-1, 1], [-0.93, 0.5], [-0.62, 0.1], [0, 0], [0.62, 0.1], [0.93, 0.5], [1, 1]] as const) pos.push(w * h, low + (s.top - low) * u, s.z + (inner && i === N ? -0.04 : 0));
    }
    for (let i = 0; i < N; i++)
      for (let k = 0; k < rows - 1; k++) {
        const [a, b, c, e] = [i * rows + k, i * rows + k + 1, (i + 1) * rows + k, (i + 1) * rows + k + 1];
        idx.push(...(inner ? [a, c, b, b, c, e] : [a, b, c, b, e, c])); // outside: seen from the water; inside: from above
      }
    const last = N * rows; // the stern board
    for (let k = 1; k < rows - 1; k++) idx.push(...(inner ? [last, last + k + 1, last + k] : [last, last + k, last + k + 1]));
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    return flat;
  };
  return { outside: skin(false), inside: skin(true) };
}

function rim(s: Sketch, l: Lines, mat: THREE.Material, r: number): void {
  for (const side of [-1, 1]) s.pipe(mat, Array.from({ length: 12 }, (_, i) => section(l, i / 11)).map((q): V3 => [side * (q.half - 0.01), q.top, q.z]), r, 6);
}

const v = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);

export function rowboatView(): VehicleView {
  const l: Lines = { length: 4.1, beam: 1.35, bow: 0.52, side: 0.36, stern: 0.42, draught: 0.14, transom: 0.72 };
  const { outside, inside } = shell(l, 0.045);
  const green = paint(0x2f5b46, 0);
  green.side = MAT.wood.side = THREE.DoubleSide;
  const s = new Sketch().add(green, outside).add(MAT.wood, inside);
  rim(s, l, MAT.darkWood, 0.028);
  for (const [z, w] of [[-0.95, 1.05], [0.3, 1.28], [1.35, 1.12]] as const) s.box(MAT.wood, [w, 0.035, 0.26], [0, 0.26, z]);
  s.box(MAT.darkWood, [0.9, 0.03, 0.05], [0, 0.1, 0.95]).box(MAT.darkWood, [0.07, 0.02, 3.2], [0, 0.055, 0.1]);
  const LOCK: V3 = [0.68, 0.42, 0.62]; // the rowlocks, astern of the rower, who looks aft
  for (const x of [-1, 1]) s.tube(MAT.steel, [x * LOCK[0], 0.34, LOCK[2]], [x * LOCK[0], 0.43, LOCK[2]], 0.012).ring(MAT.steel, 0.032, 0.007, [x * LOCK[0], 0.45, LOCK[2]]);
  const body = s.build('rowboat');
  const oar = (side: number): THREE.Group => {
    const g = new Sketch().tube(MAT.wood, [-side * 0.62, 0, 0], [side * 1.35, 0, 0], 0.019).tube(MAT.black, [-side * 0.64, 0, 0], [-side * 0.5, 0, 0], 0.021).box(MAT.wood, [0.5, 0.14, 0.016], [side * 1.5, 0, 0], undefined, 0.006).build('oar');
    g.position.set(side * LOCK[0], 0.45, LOCK[2]);
    g.rotation.order = 'YZX';
    return g;
  };
  const oars = [oar(-1), oar(1)] as const;
  body.add(...oars);
  const pose: RiderPose = { hip: v([0, 0.36, 0.3]), crouch: 0, feet: [v([0.13, 0.16, 0.9]), v([-0.13, 0.16, 0.9])], hands: [v([0, 0, 0]), v([0, 0, 0])], turn: Math.PI, toes: -0.5 };
  let sweep = 0;
  let lift = 0;
  return drawn(
    { body },
    {
      leanHeight: 0,
      animate(car: Car, dt: number) {
        const o = (car as Boat).oars();
        const at = (car as Boat).effort > 0;
        sweep += ((at ? o.sweep : 0.2) - sweep) * Math.min(1, dt * 14);
        lift += ((at ? (o.dipped ? -0.34 : 0.03) : -0.02) - lift) * Math.min(1, dt * 12);
        // sweep positive: the handles are towards the stern, the blades towards the bow (the catch)
        oars[0].rotation.set(0, -sweep, -lift);
        oars[1].rotation.set(0, sweep, lift);
      },
      rider(person) {
        // facing aft: the figure's left hand holds the oar on the boat's right side
        const hand = (o: THREE.Group, side: number): THREE.Vector3 => new THREE.Vector3(-side * 0.55, 0.0, 0).applyEuler(o.rotation).add(o.position);
        pose.hands = [hand(oars[1], 1), hand(oars[0], -1)];
        pose.crouch = 0.12 + sweep * 0.45;
        poseRider(person, body, pose);
      },
    },
  );
}

export function motorboatView(): VehicleView {
  const l: Lines = { length: 4.9, beam: 1.75, bow: 0.72, side: 0.52, stern: 0.5, draught: 0.18, transom: 0.86 };
  const { outside, inside } = shell(l, 0.06);
  const white = paint(0xdfe1df, 0);
  white.side = MAT.interior.side = THREE.DoubleSide;
  const s = new Sketch().add(white, outside).add(MAT.interior, inside);
  rim(s, l, MAT.red, 0.032);
  // foredeck, windscreen, console, benches
  const deck = new THREE.BufferGeometry();
  const pts: number[] = [];
  for (let i = 0; i < 9; i++) {
    const [a, b] = [section(l, i * 0.045), section(l, (i + 1) * 0.045)];
    pts.push(-a.half, a.top, a.z, -b.half, b.top, b.z, b.half, b.top, b.z, -a.half, a.top, a.z, b.half, b.top, b.z, a.half, a.top, a.z);
  }
  deck.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  deck.computeVertexNormals();
  s.add(white, deck)
    .box(MAT.glass, [1.45, 0.34, 0.014], [0, 0.76, -0.55], [-0.55, 0, 0]).tube(MAT.steel, [-0.72, 0.9, -0.46], [0.72, 0.9, -0.46], 0.012)
    .box(white, [0.7, 0.45, 0.35], [-0.38, 0.4, -0.4], undefined, 0.05).box(MAT.seat, [0.55, 0.1, 0.45], [-0.38, 0.36, 0.42], undefined, 0.04).box(MAT.seat, [0.55, 0.45, 0.09], [-0.38, 0.6, 0.66], [-0.1, 0, 0], 0.03)
    .box(MAT.seat, [0.55, 0.1, 0.45], [0.38, 0.36, 0.42], undefined, 0.04).box(MAT.seat, [0.55, 0.45, 0.09], [0.38, 0.6, 0.66], [-0.1, 0, 0], 0.03).box(MAT.seat, [1.3, 0.1, 0.4], [0, 0.34, 1.65], undefined, 0.04);
  s.add(MAT.black, new THREE.TorusGeometry(0.17, 0.013, 6, 24).rotateX(-0.35), [-0.38, 0.72, -0.13]).tube(MAT.black, [-0.38, 0.72, -0.13], [-0.38, 0.66, -0.3], 0.018);
  const body = s.build('motorboat');
  const engine = new Sketch().box(MAT.black, [0.32, 0.36, 0.42], [0, 0.42, 0.16], undefined, 0.09).box(MAT.dullSteel, [0.13, 0.75, 0.18], [0, -0.05, 0.16], undefined, 0.03).box(MAT.red, [0.325, 0.04, 0.4], [0, 0.4, 0.16], undefined, 0.01).build('engine');
  engine.position.set(0, 0.3, 2.47);
  body.add(engine);
  // wake: two arms and the churned water between them, soft at their edges, that widen with the speed
  const foam = new THREE.MeshBasicMaterial({ color: 0xdfe8e6, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, vertexColors: true });
  const wake = new THREE.Mesh(new THREE.BufferGeometry(), foam);
  const [at, shade, faces]: [number[], number[], number[]] = [[], [], []];
  const STEPS = 10;
  for (const [x0, x1, w0, w1, long, strong] of [[-0.7, -2.6, 0.22, 0.7, 11, 0.8], [0.7, 2.6, 0.22, 0.7, 11, 0.8], [0, 0, 0.5, 0.9, 8, 0.6]] as const) {
    const first = at.length / 3;
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS;
      for (const side of [-1, 0, 1]) {
        at.push(x0 + (x1 - x0) * t + side * (w0 + (w1 - w0) * t), 0, long * t);
        shade.push(1, 1, 1, side ? 0 : strong * (1 - t) * Math.min(1, t * 6));
      }
      if (i) for (const k of [0, 1]) faces.push(...[-3, -2, 0, -2, 1, 0].map((o) => first + i * 3 + k + o));
    }
  }
  wake.geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  wake.geometry.setAttribute('color', new THREE.Float32BufferAttribute(shade, 4));
  wake.geometry.setIndex(faces);
  wake.position.set(0, 0.07, 2);
  wake.userData.shadow = 'none';
  return drawn(
    { body, shadow: wake },
    {
      leanHeight: 0,
      animate(car: Car) {
        engine.rotation.y = -car.steer;
        const v01 = THREE.MathUtils.clamp((car as Boat).wash / 7, 0, 1);
        foam.opacity = v01 * 0.6;
        wake.scale.set(1, 1, 0.5 + v01);
      },
      rider(person) {
        poseRider(person, body, { hip: v([-0.38, 0.5, 0.38]), crouch: 0.05, feet: [v([-0.5, 0.17, -0.12]), v([-0.26, 0.17, -0.12])], hands: [v([-0.53, 0.76, -0.1]), v([-0.23, 0.76, -0.1])], toes: -0.3 });
      },
    },
  );
}
