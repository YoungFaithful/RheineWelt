// What all cars made in code share: body and glasshouse as bent boxes (shell.ts), wheel arches, inside, wheels.
import * as THREE from 'three';
import type { CarProfile } from '../player/profiles';
import { deepCap, deepWheel, type Alloy } from './rims';
import { curve, even, oval, shell, type Bend, type Cut, type P2 } from './shell';
import { CarMetal, CarPaint, carPaint } from './paint';
import { MAT, Sketch, groundShadow, type V3 } from './sketch';
import { isOn } from '../core/switches';
import { buildCabin, type Trim } from './cabin';
import { drawn, type VehicleView } from './view';

const lining = new THREE.MeshStandardMaterial({ color: 0x0e0f10, roughness: 1, side: THREE.DoubleSide });
export const CHROME = new CarMetal({ color: 0xd6d9db, roughness: 0.08, metalness: 1 });
const DIAL = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.4 });
const PRINT = new THREE.MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.6 });
const NEEDLE = new THREE.MeshStandardMaterial({ color: 0xd0301c, roughness: 0.6 });
export const GAP = new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.9 });
export const ALLOY = new CarMetal({ color: 0xbfc3c6, roughness: 0.24, metalness: 0.9 });

/** Paint seen from both sides: through the windows one looks at the inside of the doors. */
export const lacquer = (color: number, metallic: boolean): CarPaint => carPaint(color, metallic);

export interface BodyShape {
  /** Bumper to bumper, z. */
  front: number;
  rear: number;
  /** Over z: half the width, lower edge, upper edge at the side, how much higher the middle is than that edge. */
  half: readonly P2[];
  sill: readonly P2[];
  belt: readonly P2[];
  crown: readonly P2[];
  crownPower?: number;
  /** Over the height 0..1: share of the half width. */
  section: readonly P2[];
  /** Over y: how far front and rear lean inwards. */
  nose: readonly P2[];
  tail: readonly P2[];
  /** How far the corners lie behind the middle: front, rear. */
  bow: readonly [number, number];
  arch: { radius: number; flare: number; lip: THREE.Material };
  /** The wings beside the bonnet, standing higher than what lies between: over z how much, and where across (0..1). */
  wings?: { high: readonly P2[]; at: number; wide: number; /** How far in the valley between them ends, 0..1, in a narrow slope that catches the light. */ valley?: number };
  /** An edge along the flank: at which height (0..1), and over z how far the metal above it steps in. */
  edge?: { at: number; deep: readonly P2[] };
}
/** Share of the height within which the edge steps in. */
const EDGE = 0.03;
/** Share of the half width over which the wing drops into the valley of the bonnet. */
const BEVEL = 0.07;

export interface CabinShape {
  /** Over the height 0..1: z of the windscreen's and the rear window's middle line. */
  screen: readonly P2[];
  back: readonly P2[];
  /** Over z: roof edge above the side windows. */
  roof: readonly P2[];
  crown: number;
  /** Over z: half width at the belt and at the roof. */
  low: readonly P2[];
  high: readonly P2[];
  bulge: number;
  bow: readonly [number, number];
}

export interface CarShape {
  profile: CarProfile;
  paint: THREE.Material;
  body: BodyShape;
  cabin: CabinShape;
  bodyCuts: readonly Cut[];
  cabinCuts: readonly Cut[];
  /** Middle of the steering wheel; the same as the seat of the profile is made from. */
  steering: V3;
  /** Metres the dashboard lies further forward: under a long flat windscreen one sits far from its foot. */
  dash?: number;
  seats: { mat: THREE.Material; rear: number | null; high: number };
  /** Kind and materials of the inside (cabin.ts). */
  trim?: Trim;
  wheel: (side: number, i: number) => THREE.Object3D;
  lamps: Record<string, THREE.MeshStandardMaterial>;
  /** Everything that stands out from the metal. */
  more: (s: Sketch, at: { side: (z: number, y: number) => number; body: Bend; cabin: Bend }) => void;
}

/** 0 to 1 without a kink even in the curvature: paint would show one as a step in the reflection. */
const soft = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export function bodyBend(o: BodyShape, p: CarProfile): Bend {
  const [half, sill, belt, crown, section, nose, tail] = [o.half, o.sill, o.belt, o.crown, o.section, o.nose, o.tail].map(curve) as ((t: number) => number)[];
  const [ridge, deep] = [o.wings?.high, o.edge?.deep].map((l) => (l ? curve(l) : null));
  const axles = [p.wheels[0]!.z, p.wheels[2]!.z];
  const long = o.rear - o.front;
  return (a, b, c) => {
    const z = o.front + long * c;
    const y = sill!(z) + (belt!(z) - sill!(z)) * b;
    // front and rear lean in ever less over 1.2 m: no edge where it ends, for paint shows every edge
    const [f, r] = [Math.max(0, 1 - (z - o.front) / 1.2) ** 2, Math.max(0, 1 - (o.rear - z) / 1.2) ** 2];
    const at = z + (nose!(y) + o.bow[0] * a * a) * f - (tail!(y) + o.bow[1] * a * a) * r;
    let x = half!(z) * section!(b);
    if (deep) x -= deep(z) * soft((b - o.edge!.at) / EDGE);
    let wing = 0;
    if (ridge && b === 1) {
      const { at: top, wide, valley } = o.wings!;
      const out = Math.abs(a);
      // towards the middle a narrow slope down into the valley, outwards a long round one
      wing = ridge(z) * (valley !== undefined && out < top ? soft((out - valley) / BEVEL) : Math.exp(-(((out - top) / wide) ** 2)));
    }
    for (const w of axles) {
      const d = Math.hypot(at - w, y - p.wheelRadius) - o.arch.radius;
      x += o.arch.flare * soft(1 - Math.max(0, d) / 0.46) * soft((1 - b) * 2.4);
    }
    return [a * x, y + (b === 1 ? crown!(z) * (1 - Math.abs(a) ** (o.crownPower ?? 2)) : 0) + wing, at];
  };
}

export function cabinBend(o: CabinShape, body: BodyShape): Bend {
  const [screen, back, roof, low, high, belt] = [o.screen, o.back, o.roof, o.low, o.high, body.belt].map(curve) as ((t: number) => number)[];
  return (a, b, c) => {
    const [f, r] = [screen!(b), back!(b)];
    const zc = f + (r - f) * c;
    const y0 = belt!(screen!(0) + (back!(0) - screen!(0)) * c) - 0.015;
    const y1 = roof!(screen!(1) + (back!(1) - screen!(1)) * c);
    const x = low!(zc) * (1 - b) + high!(zc) * b + o.bulge * 4 * b * (1 - b);
    const [df, dr] = [Math.max(0, 1 - (zc - f) / 0.5), Math.max(0, 1 - (r - zc) / 0.5)];
    return [a * x, y0 + (y1 - y0) * b + (b === 1 ? o.crown * (1 - a * a) : 0), zc + o.bow[0] * a * a * df - o.bow[1] * a * a * dr];
  };
}

/** Grid lines along the car, closer together at the ends where it curves in. */
const along = (n: number): number[] => even(0, 1, n).map((t) => t - Math.sin(t * Math.PI * 2) * 0.09);

export function buildCar(o: CarShape): VehicleView {
  const { profile: p, body, cabin } = o;
  const r = body.arch.radius;
  const b = bodyBend(body, p);
  const k = cabinBend(cabin, body);
  const s = new Sketch();
  const axles = [p.wheels[0]!.z, p.wheels[2]!.z];
  const arches: Cut[] = axles.map((z) => ({ face: 'side', shape: oval(z, p.wheelRadius, r, r, 40), mat: null }));
  const [z0, z1] = [cabin.screen[0]![1], cabin.back[0]![1]];
  const low = curve(cabin.low);
  const w = low((z0 + z1) / 2) - 0.03;
  const [w1, w2] = [Math.min(w, low(z1 - 0.4) - 0.03), Math.min(w, low(z1) - 0.03)]; // a falling roof gets narrower towards the tail
  // no metal under the glasshouse: one looks in at the seats
  const cowl = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((a): P2 => [a * (w - 0.06), z0 + (isOn('carInteriors') ? cabin.bow[0] * ((a * (w - 0.06)) / low(z0)) ** 2 + 0.02 : cabin.bow[0] + 0.05)]);
  const open: Cut = { face: 'top', shape: [...cowl, [w, z0 + 0.4], [w, (z0 + z1) / 2], [w1, z1 - 0.4], [w2 - 0.06, z1 - cabin.bow[1] - 0.05], [-w2 + 0.06, z1 - cabin.bow[1] - 0.05], [-w1, z1 - 0.4], [-w, (z0 + z1) / 2], [-w, z0 + 0.4]], mat: null };
  // two rows of the grid lie on either side of the edge, so that it is one
  const rows = even(0, 1, 12);
  if (body.edge) {
    const i = Math.min(10, Math.round(body.edge.at * 12)); // the last row is the upper edge itself
    rows.splice(i, 2, body.edge.at, body.edge.at + EDGE);
  }
  const across = even(-1, 1, 14);
  const valley = body.wings?.valley;
  if (valley !== undefined) {
    // the two lines nearest to the slope lie on its two ends
    const i = Math.round((valley + BEVEL / 2 + 1) * 7 - 0.5);
    across.splice(i, 2, valley, valley + BEVEL);
    across.splice(13 - i, 2, -valley - BEVEL, -valley);
  }
  shell(s, { bend: b, a: across, b: rows, c: along(64), mat: o.paint, cuts: [...o.bodyCuts, open, ...arches], crease: 42 });
  shell(s, { bend: k, a: even(-1, 1, 12), b: even(0, 1, 8), c: along(28), mat: o.paint, cuts: o.cabinCuts, crease: 48 });

  /** x of the body's side there. */
  const side = (z: number, y: number): number => {
    let [c, h] = [(z - body.front) / (body.rear - body.front), 0.5];
    for (let i = 0; i < 12; i++) {
      const [, y0] = b(1, 0, c);
      const y1 = curve(body.belt)(body.front + (body.rear - body.front) * c);
      h = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
      c = Math.max(0, Math.min(1, c + (z - b(1, Math.min(h, 0.999), c)[2]) / (body.rear - body.front)));
    }
    return b(1, Math.min(h, 0.999), c)[0];
  };
  // wheel houses and the edge of the arches
  const sill = curve(body.sill);
  for (const z of axles) {
    const from = Math.asin(Math.max(-0.9, Math.min(0.9, (sill(z) - p.wheelRadius) / r)));
    const inner = side(z, p.wheelRadius + r + 0.02) - 0.42;
    for (const x of [-1, 1]) {
      const span = Math.PI - 2 * from;
      const deep = side(z, p.wheelRadius + r + 0.02) - inner - 0.01;
      s.add(lining, new THREE.CylinderGeometry(r + 0.004, r + 0.004, deep, 28, 1, true, from, span).rotateZ(Math.PI / 2), [x * (inner + deep / 2), p.wheelRadius, z]);
      s.add(lining, new THREE.CircleGeometry(r, 28, from, span).rotateY(Math.PI / 2), [x * inner, p.wheelRadius, z]);
      const edge = Array.from({ length: 19 }, (_, i): V3 => {
        const t = from + (span * i) / 18;
        const [ez, ey] = [z + Math.cos(t) * r, p.wheelRadius + Math.sin(t) * r];
        return [x * (side(ez, ey) - 0.002), ey, ez];
      });
      s.pipe(body.arch.lip, edge, 0.009, 5);
    }
  }
  const steering = isOn('carInteriors') ? buildCabin(s, o, z0, z1, k, b) : null;
  if (!steering) inside(s, o, z0, z1, w);
  o.more(s, { side, body: b, cabin: k });
  const shape = s.build(p.id);
  if (steering) shape.add(steering);
  return drawn({ body: shape, wheels: p.wheels.map((q, i) => o.wheel(Math.sign(q.x), i)), shadow: groundShadow(w * 2 + 0.9, body.rear - body.front + 0.7, axles), lamps: o.lamps }, {});
}

function inside(s: Sketch, o: CarShape, z0: number, z1: number, w: number): void {
  const [sx, sy, sz] = o.steering;
  const belt = curve(o.body.belt);
  const { mat, rear, high } = o.seats;
  const hip = sy - 0.42;
  const end = Math.min(z1 - 0.1, (rear ?? sz + 0.8) + 0.15); // the floor ends behind the last seats, so it never hangs below the tail
  const zd = z0 - (o.dash ?? 0);
  // floor from door to door and the wall to the engine: no road to be seen past the pedals
  const under = curve(o.body.sill)(0) + 0.05;
  s.box(MAT.black, [w * 2 + 0.1, 0.03, end - z0 - 0.02], [0, under, (z0 + 0.02 + end) / 2])
    .box(MAT.black, [w * 2 + 0.04, belt(z0) - 0.03 - under, 0.03], [0, (under + belt(z0) - 0.03) / 2, z0 + 0.03])
    .box(MAT.black, [w * 2 - 0.08, 0.24, 0.42], [0, belt(z0) - 0.13, zd + 0.42], undefined, 0.06)
    .box(MAT.black, [w * 2 - 0.1, 0.03, 0.4], [0, belt(z0) - 0.03, zd + 0.2])
    .box(MAT.black, [0.36, 0.1, 0.24], [sx, belt(z0) + 0.01, zd + 0.5], undefined, 0.04)
    .box(MAT.black, [0.2, 0.22, 0.9], [0, curve(o.body.sill)(0) + 0.19, sz + 0.25], undefined, 0.04);
  // dials under the hood of the dashboard, vents, radio, gear lever
  const [face, up] = [zd + 0.622, belt(z0)];
  for (const [x, r] of [[-0.075, 0.04], [0.075, 0.04], [0, 0.02]] as const) {
    s.add(DIAL, new THREE.CircleGeometry(r, 16), [sx + x, up + 0.012, face]).add(PRINT, new THREE.RingGeometry(r * 0.84, r, 16), [sx + x, up + 0.012, face + 0.001]);
    s.box(NEEDLE, [r * 0.75, 0.003, 0.002], [sx + x - r * 0.3, up + 0.012 - r * 0.2, face + 0.002], [0, 0, 0.6]);
  }
  for (const x of [-0.07, 0.07]) s.box(DIAL, [0.11, 0.05, 0.006], [x, up - 0.08, zd + 0.632]).box(MAT.frame, [0.1, 0.004, 0.008], [x, up - 0.08, zd + 0.634]);
  s.box(DIAL, [0.2, 0.055, 0.006], [0, up - 0.16, zd + 0.632]).box(PRINT, [0.08, 0.016, 0.008], [0, up - 0.152, zd + 0.633]);
  s.tube(MAT.black, [0, curve(o.body.sill)(0) + 0.28, sz + 0.02], [0, curve(o.body.sill)(0) + 0.4, sz + 0.05], 0.008, 6).box(MAT.black, [0.045, 0.05, 0.045], [0, curve(o.body.sill)(0) + 0.42, sz + 0.055], undefined, 0.02);
  // door panels with arm rests
  for (const x of [-1, 1]) {
    const [low, high, long] = [curve(o.body.sill)(0) + 0.06, belt(sz + 0.3) - 0.03, end - z0 - 0.35];
    s.box(MAT.interior, [0.02, high - low, long], [x * (w + 0.012), (low + high) / 2, z0 + 0.3 + long / 2]).box(MAT.black, [0.07, 0.05, 0.5], [x * (w - 0.03), high - 0.2, sz + 0.35], undefined, 0.02);
  }
  for (const x of [-1, 1]) {
    const at = Math.abs(sx) * x;
    s.box(mat, [0.5, 0.14, 0.5], [at, hip - 0.03, sz + 0.4], undefined, 0.05)
      .box(mat, [0.48, 0.6, 0.13], [at, hip + 0.28, sz + 0.68], [0.2, 0, 0], 0.05)
      .box(mat, [0.25, 0.17, 0.09], [at, hip + high, sz + 0.76], [0.12, 0, 0], 0.04);
  }
  if (rear !== null) {
    s.box(mat, [w * 1.75, 0.16, 0.5], [0, hip, rear - 0.35], undefined, 0.05).box(mat, [w * 1.75, 0.58, 0.14], [0, hip + 0.3, rear], [0.25, 0, 0], 0.05);
    s.box(MAT.black, [w * 1.9, 0.02, Math.max(0.1, z1 - rear - 0.2)], [0, belt(rear) - 0.03, (z1 + rear) / 2]);
  } else s.box(MAT.black, [w * 1.85, 0.4, 0.06], [0, hip + 0.1, sz + 0.95], [0.2, 0, 0]);
  const ring = new THREE.TorusGeometry(0.185, 0.014, 6, 28).rotateX(-0.35);
  s.add(MAT.black, ring, [sx, sy, sz]).box(MAT.black, [0.35, 0.05, 0.02], [sx, sy, sz], [-0.35, 0, 0], 0.008).tube(MAT.black, [sx, sy, sz], [sx, sy - 0.12, sz - 0.3], 0.03);
}

/** A flat lens lying on the body's upper face at (`a`, `c`), `size` = half its width, length and thickness; `out` lifts it. */
export function onSkin(s: Sketch, mat: THREE.Material, body: Bend, a: number, c: number, size: V3, out = 0): void {
  const at = (u: number, v: number): THREE.Vector3 => new THREE.Vector3(...body(u, 1, v));
  const p = at(a, c);
  const back = at(a, c + 0.012).sub(at(a, c - 0.012)).normalize();
  const n = back.clone().cross(at(a + 0.02, c).sub(at(a - 0.02, c))).normalize();
  const g = new THREE.SphereGeometry(1, 24, 16).scale(size[0], size[2], size[1]);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(n.clone().cross(back), n, back).setPosition(p.addScaledVector(n, out)));
  s.add(mat, g);
}

/** A bar round the front (`dir` −1) or the rear (1): `reach` = z of its middle, `wrap` = how far it goes back along the side. */
export function bumper(s: Sketch, mat: THREE.Material, o: { reach: number; dir: 1 | -1; half: number; y: number; high: number; wrap: number; bow: number; round?: number }): void {
  const round = o.round ?? 0.14;
  shell(s, {
    bend: (a, b, c) => {
      const back = c * o.wrap;
      const x = o.half - round * Math.max(0, 1 - back / round) ** 2;
      const swell = 0.03 * (1 - (2 * b - 1) ** 2);
      return [a * (x + swell * 0.6) * -o.dir, o.y + (b - 0.5) * o.high, o.reach - o.dir * (back + o.bow * a * a * (1 - c) - swell * (1 - c))];
    },
    a: even(-1, 1, 16), b: even(0, 1, 5), c: even(0, 1, 10), mat, cuts: [], crease: 60,
  });
}

/** Tyre with a rounded shoulder, axle along x; `rim` = radius where the metal starts. */
export function tyre(s: Sketch, r: number, rim: number, width: number): void {
  const h = width / 2;
  const outline = [[rim, -h * 0.86], [rim + (r - rim) * 0.5, -h], [r - 0.018, -h * 0.88], [r, -h * 0.68], [r, h * 0.68], [r - 0.018, h * 0.88], [rim + (r - rim) * 0.5, h], [rim, h * 0.86]] as const;
  s.add(MAT.rubber, new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), 36).rotateZ(Math.PI / 2));
  s.add(lining, new THREE.CylinderGeometry(rim, rim, width * 0.8, 28, 1, true).rotateZ(Math.PI / 2));
}

/** One arm of an alloy wheel along +y, its face to +x: bevelled, narrower outwards, dished towards the hub. */
function spoke(from: number, to: number, wide: number, face: number, dish: number): THREE.BufferGeometry {
  const rings = even(0, 1, 3).map((t) => {
    const [y, w] = [from + (to - from) * t, wide * (1.12 - 0.3 * t) * 0.5];
    const x = face - dish * (1 - t) ** 2;
    return ([[-1, -0.045], [-1, -0.011], [-0.62, 0], [0.62, 0], [1, -0.011], [1, -0.045]] as const).map(([z, d]) => new THREE.Vector3(x + d, y, z * w));
  });
  const p: number[] = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    for (let q = 0; q + 1 < rings[k]!.length; q++) {
      const [a, b, c, d] = [rings[k]![q]!, rings[k]![q + 1]!, rings[k + 1]![q + 1]!, rings[k + 1]![q]!];
      for (const v of [a, c, b, a, d, c]) p.push(v.x, v.y, v.z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

const DISC = new CarMetal({ color: 0x8d9093, roughness: 0.3, metalness: 0.9 });
const BARREL = new THREE.MeshStandardMaterial({ color: 0x55585b, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide });
const CALLIPER = new THREE.MeshStandardMaterial({ color: 0x6a6d70, roughness: 0.5, metalness: 0.4 });

/** Alloy wheel: `spokes` arms, `pairs` = two thin arms each; behind them the well of the rim, brake disc and calliper. */
export function alloyWheel(o: Alloy): THREE.Group {
  if (isOn('carRims')) return deepWheel(o);
  const s = new Sketch();
  const mat = o.mat ?? ALLOY;
  const turn: V3 = [0, o.side > 0 ? 0 : Math.PI, 0];
  const lathe = (m: THREE.Material, outline: readonly P2[], sides = 34): void => void s.add(m, new THREE.LatheGeometry(outline.map(([r, x]) => new THREE.Vector2(r, x)), sides).rotateZ(-Math.PI / 2), undefined, turn);
  const [h, { rim }] = [o.width / 2, o];
  tyre(s, o.r, rim, o.width);
  // lip with a step, then the well behind it
  lathe(mat, [[rim + 0.004, h * 0.7], [rim + 0.004, h * 0.86], [rim * 0.985, h * 0.88], [rim * 0.945, h * 0.8], [rim * 0.93, h * 0.62]]);
  lathe(BARREL, [[rim * 0.93, h * 0.62], [rim * 0.9, h * 0.2], [rim * 0.88, -h * 0.8]], 24);
  const face = h * 0.7;
  const ends = o.pairs ? [-0.62, 0.62] : [0];
  for (let i = 0; i < o.spokes; i++) {
    const t = (i / o.spokes) * Math.PI * 2;
    for (const d of ends) s.add(mat, spoke(0.03, rim * 0.95, o.arm, face, 0.022).rotateX(t + (d * o.arm * 2.4) / rim), undefined, turn);
  }
  // hub with its cap and bolts
  lathe(mat, [[0.066, face - 0.05], [0.064, face - 0.02], [0.05, face - 0.012], [0.034, face - 0.014]], 28);
  lathe(GAP, [[0.034, face - 0.016], [0.001, face - 0.009]], 20);
  for (let i = 0; i < 5; i++) {
    const t = ((i + 0.5) / 5) * Math.PI * 2;
    s.drum(GAP, 0.0085, 0.006, [o.side * (face - 0.0125), Math.cos(t) * 0.05, Math.sin(t) * 0.05], 8);
  }
  lathe(DISC, [[rim * 0.8, h * 0.1], [rim * 0.8, h * 0.2], [rim * 0.44, h * 0.2]], 26);
  lathe(MAT.engine, [[rim * 0.44, h * 0.2], [rim * 0.42, h * 0.42], [0.001, h * 0.44]], 24);
  lathe(lining, [[rim * 0.9, -h * 0.35], [0.001, -h * 0.35]], 24);
  s.box(o.calliper ?? CALLIPER, [0.05, rim * 0.62, rim * 0.26], [o.side * (h * 0.2 + 0.006), 0, rim * 0.62], undefined, 0.018);
  return s.build('wheel');
}

/** Steel wheel with a hub cap: `plate` = its colour, `outer` = colour of the ring round it. */
export function cappedWheel(o: { r: number; rim: number; width: number; plate: THREE.Material; ring: THREE.Material; holes: number; side: number }): THREE.Group {
  if (isOn('carRims')) return deepCap({ ...o, bright: CHROME });
  const s = new Sketch();
  tyre(s, o.r, o.rim, o.width);
  const face = o.side * o.width * 0.34;
  s.ring(o.ring, o.rim - 0.006, 0.011, [face + o.side * 0.012, 0, 0], Math.PI * 2, 0, 36)
    .drum(o.ring, o.rim - 0.006, 0.02, [face - o.side * 0.012, 0, 0], 28)
    .ball(o.plate, [0.035, o.rim * 0.7, o.rim * 0.7], [face, 0, 0], undefined, 20)
    .drum(CHROME, o.rim * 0.2, 0.012, [face + o.side * 0.033, 0, 0], 16);
  for (let i = 0; i < o.holes; i++) {
    const t = (i / o.holes) * Math.PI * 2;
    s.drum(GAP, 0.016, 0.022, [face - o.side * 0.01, Math.cos(t) * o.rim * 0.83, Math.sin(t) * o.rim * 0.83], 10);
  }
  return s.build('wheel');
}
