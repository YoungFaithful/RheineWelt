// The driver's place in one vehicle: the model's own inside stays (doors, posts, roof, seats, bonnet), and gets a steering
// wheel that turns, hands on it, and a hood with live instruments, put where the model leaves room for them. Made the
// first time somebody looks from this seat; hidden in every other view, so it costs nothing there.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MAT, Sketch } from '../../vehicles/sketch';
import type { VehicleView } from '../../vehicles/view';
import type { CarProfile } from '../profiles';
import { lampOn } from '../../world/night/dark';
import { gearAt } from '../../ui/dial';
import type { VehicleGauge } from '../../core/types';
import type { Car } from '../car';
import { isOn } from '../../core/switches';
import { LAMPS, Lamps, fineArm, fineHand, fineHood, fineWheel, type Sign } from './cabin-shapes';
import { Cabin } from './cabin';
import type { Place } from './place';
import { Field, Panel, angleAt, needle, speedStep, type Dial } from './dials';
import { STYLES, type Class, type Style } from './styles';

/** From the point on the floor under the hips to the middle of the wheel (`seatAt` in src/vehicles/profiles.ts). */
const HIP_TO_WHEEL = { y: 0.604, z: -0.342 };
/** Room between the eye and the roof. */
const HEADROOM = 0.13;
const LEATHER = MAT.black;
const DEEP = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.55 });
/** Tangent of the angle between the horizon and the upper edge of the screen that he has at least. */
const SKY = 0.17;
const [V, UP] = [new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
const PANEL = { wide: 0.3, high: 0.125 };

const cloth = new Map<number, THREE.MeshStandardMaterial>();
export const clothOf = (color: number): THREE.MeshStandardMaterial => {
  let m = cloth.get(color);
  if (!m) cloth.set(color, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.88 })));
  return m;
};

export class Cockpit implements Place {
  /** Child of the vehicle's body; everything made here. */
  readonly root = new THREE.Group();
  /** The eye at rest, in the body's frame. */
  readonly eye = new THREE.Vector3();
  /** The windscreen's corners in the body's frame: left below, right below, right above, left above. */
  readonly screen: readonly THREE.Vector3[] | null;
  /** The part of the model that was measured: another one there means the file has arrived since. */
  readonly of: THREE.Object3D | undefined;
  readonly style: Style;
  readonly down: number;
  readonly deep = false;
  private wheel = new THREE.Group();
  private hands: { group: THREE.Group; arm: THREE.Mesh; rest: number; elbow: THREE.Vector3 }[] = [];
  private speed: THREE.Group;
  private revs: THREE.Group;
  private panel: Panel;
  private field: Field;
  private cut: (out: boolean) => void;
  private at: THREE.Vector3;
  private scale: number;
  private now = { speed: 0, rev: 0 };
  private open = false;
  private readonly fine = isOn('cabinLook');
  private lamps: Lamps | null = null;
  /** Seconds since he sat down. */
  private since = 0;
  /** The dials' place, and the colour of their light. */
  readonly hood: THREE.Group;

  constructor(private view: VehicleView, profile: CarProfile, readonly kind: Class) {
    const style = (this.style = STYLES[kind]);
    this.down = style.down;
    const { body } = view;
    this.of = body.children[0];
    const own = steeringOf(body);
    const w = (this.at = own ?? new THREE.Vector3(profile.seat.x, profile.seat.y + HIP_TO_WHEEL.y, profile.seat.z + HIP_TO_WHEEL.z));
    const eye = this.eye.set(w.x, w.y + style.eye[0], w.z + style.eye[1]);
    const cabin = new Cabin(body, w.z - 2.2, eye.z + 0.3);
    const roof = cabin.ray(V.set(w.x, w.y + 0.1, eye.z), UP, ['body', 'inside'], 2);
    if (roof !== null) eye.y = Math.min(eye.y, w.y + 0.1 + roof - HEADROOM);
    this.screen = cabin.screen(w.z + 0.15);
    // under a low screen he sits a little lower: some sky belongs into the picture
    if (this.screen) {
      const top = this.screen[w.x < 0 ? 3 : 2]!;
      eye.y = Math.max(w.y + 0.2, Math.min(eye.y, top.y - SKY * (eye.z - top.z)));
    }

    // the hood with the instruments: seen through the upper half of the wheel
    const skipped = (m: THREE.Mesh): boolean => /steering/.test(m.name) || /steering/.test(m.parent?.name ?? '');
    const high = w.y + 0.065 - (w.y + style.eye[0] - eye.y) * 0.35;
    // the model's own dashboard stays; only a vehicle that has none gets one. Seen from the eye, down to the passenger's side
    const over = [-0.35, 0.1, 0.35].filter((x) => {
      const to = new THREE.Vector3(x * Math.sign(-w.x || 1), w.y - 0.12, w.z - 0.2).sub(eye);
      const d = cabin.ray(eye, to.clone().normalize(), ['inside'], to.length() + 0.5, skipped);
      return d !== null && d > to.length() * 0.35;
    });
    let keep = over.length >= 2;
    // in front of the dashboard that is there; of one that goes, only the painted metal stays
    const nearest = (points: readonly (readonly [number, number])[], from: number, sorts: readonly ('inside' | 'body')[]): number => {
      let z = from;
      for (const [dx, y] of points) {
        const to = new THREE.Vector3(w.x + dx, y, from).sub(eye);
        const far = to.length();
        const d = cabin.ray(eye, to.normalize(), sorts, far, skipped);
        if (d !== null) z = Math.max(z, eye.z + to.z * d);
      }
      return z;
    };
    const [half, low] = [PANEL.wide / 2, PANEL.high / 2];
    const behind = [-half, -0.07, 0, 0.07, half].flatMap((x) => [low, 0, -low].map((y) => [x, high + y] as const));
    let face = nearest(behind, w.z - (keep ? 0.3 : 0.17), keep ? ['inside', 'body'] : ['body']) + 0.012;
    const grip = style.wheel.r;
    const rim = nearest([[-grip, w.y], [grip, w.y], [-grip, w.y - 0.09], [grip, w.y - 0.09], [0, w.y - 0.05]], w.z - 0.1, ['inside', 'body']);
    if (keep && own && rim > w.z + 0.05) {
      // it swallows its own wheel: better a new one
      keep = false;
      face = nearest(behind, w.z - 0.17, ['body']) + 0.012;
    } else if (keep && !own) {
      // a wheel put there by rule of thumb: it comes towards him until it is clear of the dashboard
      const free = Math.max(w.z, Math.min(w.z + 0.2, Math.max(face + 0.125, rim + 0.07)));
      eye.z = Math.max(eye.z, free + 0.4);
      w.z = free;
    }
    face = Math.min(face, w.z - 0.1);
    const reach = style.wheel.r + 0.05;
    const before = (p: THREE.Vector3): boolean => p.z > face - 0.012 && p.z < eye.z - 0.12;
    const atWheel = (p: THREE.Vector3): boolean => before(p) && Math.abs(p.x - w.x) < reach && p.y > w.y - 0.32 && p.y < w.y + reach;
    const atHood = (p: THREE.Vector3): boolean => before(p) && Math.abs(p.x - w.x) < PANEL.wide / 2 && Math.abs(p.y - high) < PANEL.high / 2;
    const sides = (profile.frame?.half.x ?? 0.85) - 0.26; // what lies further out is a door
    this.cut = cabin.without((corners, mid, m) => {
      if (skipped(m) || corners.every(atWheel) || corners.some(atHood) || atHood(mid)) return true;
      return !keep && Math.abs(mid.x) < sides && mid.z > w.z - 1 && mid.z < eye.z - 0.05 && mid.y > w.y - 0.42 && mid.y < w.y + 0.2;
    });
    // where the model's own column and hood were one must not see the road
    if (keep) this.root.add(new Sketch().box(LEATHER, [reach * 2 + 0.14, 0.34, 0.03], [w.x, high - PANEL.high / 2 - 0.16, face - 0.1], [0.25, 0, 0], 0.01).build('foot'));
    if (!keep) this.root.add(this.dash(cabin, face, high, profile.frame?.half.x ?? 0.85));

    const hood = new THREE.Group();
    hood.position.set(w.x, high, face);
    hood.rotation.x = -Math.atan2(eye.y - high, eye.z - face) * 0.8; // it looks up at the driver
    this.scale = profile.scaleKmh;
    const [most, red] = style.revs;
    const speed = (x: number, r: number, y = 0): Dial => ({ x, y, r, most: Math.ceil(profile.scaleKmh / speedStep(profile.scaleKmh)) * speedStep(profile.scaleKmh), step: speedStep(profile.scaleKmh), fine: 2, unit: 'km/h' });
    const revs = (x: number, r: number, y = 0): Dial => ({ x, y, r, most, step: 1, fine: most < 5 ? 4 : 2, red, unit: '1/min x 1000' });
    const [s, r, f] = style.dials === 'pair' ? [speed(-0.079, 0.055), revs(0.079, 0.055), [0, -0.012, 0.034, 0.03]] as const
      : style.dials === 'speed' ? [speed(-0.02, 0.058), revs(0.1, 0.04, -0.008), [-0.108, -0.01, 0.044, 0.032]] as const
        : [speed(-0.108, 0.034, -0.008), revs(0, 0.058), [0.1, 0, 0.062, 0.05]] as const;
    this.scale = s.most;
    hood.add(this.fine ? fineHood(PANEL.wide, PANEL.high, [s, r], f, kind === 'lorry' || kind === 'bus') : hoodShape(kind));
    this.hood = hood;
    this.panel = new Panel(PANEL.wide, PANEL.high, [s, r], style.look);
    this.speed = needle(s.r, style.look.needle);
    this.speed.position.set(s.x, s.y, 0);
    this.revs = needle(r.r, style.look.needle);
    this.revs.position.set(r.x, r.y, 0);
    this.field = new Field(f[2], f[3], style.look.night);
    this.field.mesh.position.set(f[0], f[1], 0.002);
    if (this.fine) {
      this.lamps = new Lamps();
      this.lamps.mesh.position.set(f[0], f[1] + f[3] / 2 + LAMPS.high / 2 + 0.003, 0.002);
      hood.add(this.lamps.mesh);
    }
    hood.add(this.panel.mesh, this.speed, this.revs, this.field.mesh);

    // wheel, column and the two stalks behind it
    const lean = new THREE.Group();
    lean.position.copy(w);
    lean.rotation.x = -style.wheel.lean;
    this.wheel.add(this.fine ? fineWheel(style) : wheelShape(style));
    lean.add(this.wheel);
    const column = new Sketch()
      .add(MAT.black, new THREE.CylinderGeometry(0.036, 0.05, 0.3, 14).rotateX(Math.PI / 2), [0, 0, -0.18])
      .tube(MAT.black, [-0.03, 0.02, -0.055], [-0.15, 0.045, -0.05], 0.0065, 8, 0.009)
      .tube(MAT.black, [0.03, 0.02, -0.055], [0.15, 0.03, -0.05], 0.0065, 8, 0.009)
      .build('column');
    lean.add(column);
    this.root.add(hood, lean);
    this.addHands(lean);
    this.root.name = 'cockpit';
    this.root.traverse((o) => {
      o.userData['cockpit'] = true;
      o.userData['shadow'] ??= 'receive'; // the car around it throws the shadow already
    });
    this.root.visible = false;
    body.add(this.root);
  }

  /** A dashboard from door to door, its edge in the plane of the instruments, its top reaching forward to the screen. */
  private dash(cabin: Cabin, face: number, high: number, wide: number): THREE.Group {
    const { at: w, kind } = this;
    // both sides alike, a little into the trim of the doors: what hangs on one of them may stop a ray early
    const walls = [-1, 1].flatMap((dir) => [-0.12, -0.04, 0.02].map((y) => {
      const d = cabin.ray(V.set(w.x, w.y + y, face - 0.05), new THREE.Vector3(dir, 0, 0), ['body'], 2.5);
      return d === null ? 0 : Math.abs(w.x + dir * d);
    }));
    const half = Math.min(wide - 0.05, Math.max(0.5, ...walls) - 0.004);
    const foot = this.screen ? Math.min(this.screen[0]!.y, this.screen[1]!.y) : Infinity;
    const top = Math.min(high - PANEL.high / 2 + 0.035, Math.max(foot - 0.012, w.y - 0.12));
    const far = Math.min(1.5, cabin.ray(V.set(0, top - 0.03, face - 0.1), new THREE.Vector3(0, 0, -1), ['body'], 1.5) ?? 0.75);
    const z = face - 0.1 - far + 0.012;
    const s = new Sketch()
      .slab(LEATHER, [[z, top - 0.3], [z, top - 0.02], [z + 0.12, top], [face - 0.09, top + 0.004], [face - 0.012, top - 0.012], [face + 0.004, top - 0.04], [face - 0.004, top - 0.16], [face - 0.07, top - 0.34]], half * 2, 0, 0.004)
      .box(MAT.frame, [half * 2 - 0.02, 0.026, 0.01], [0, top - 0.085, face + 0.002], undefined, 0.004);
    // vents in the middle and at the doors, a radio, a few switches
    const mid = kind === 'race' ? null : 0;
    const vent = (x: number): void => {
      s.box(DEEP, [0.115, 0.05, 0.008], [x, top - 0.048, face + 0.003], undefined, 0.004);
      for (const y of [-0.012, 0, 0.012]) s.box(MAT.frame, [0.105, 0.003, 0.01], [x, top - 0.048 + y, face + 0.004]);
    };
    if (mid !== null) {
      vent(mid - 0.065);
      vent(mid + 0.065);
      vent(-Math.sign(w.x) * (half - 0.1));
      s.box(LEATHER, [0.27, 0.2, 0.05], [mid, top - 0.2, face - 0.015], [0.16, 0, 0], 0.012)
        .box(DEEP, [0.19, 0.052, 0.01], [mid, top - 0.152, face + 0.014], [0.16, 0, 0], 0.003);
      for (const x of [-0.08, 0, 0.08]) s.add(MAT.frame, new THREE.CylinderGeometry(0.019, 0.021, 0.018, 18).rotateX(Math.PI / 2 + 0.16), [mid + x, top - 0.225, face + 0.007]);
    }
    return s.build('dash');
  }

  private addHands(lean: THREE.Group): void {
    const { style } = this;
    const elbow = lean.worldToLocal(new THREE.Vector3()).set(0, 0, 0);
    lean.updateMatrix();
    const into = lean.matrix.clone().invert();
    for (const side of [-1, 1]) {
      const group = this.fine ? fineHand(style, side) : handShape(style, side);
      const arm = this.fine ? fineArm(style) : new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.05, 1, 14).translate(0, 0.5, 0).rotateX(Math.PI / 2), clothOf(style.sleeve));
      elbow.set(this.eye.x + side * 0.27, this.at.y - 0.2, this.eye.z - 0.1).applyMatrix4(into);
      lean.add(group, arm);
      this.hands.push({ group, arm, rest: side > 0 ? 0.2 : Math.PI - 0.2, elbow: elbow.clone() });
    }
  }

  /** The model has been swapped under it (its file arrived). */
  stale(): boolean {
    return this.view.body.children[0] !== this.of;
  }

  /** Somebody looks from this seat, or no longer does. */
  show(on: boolean): void {
    if (on === this.open) return;
    this.open = on;
    this.root.visible = on;
    this.cut(on);
    this.since = 0;
  }

  update(car: Pick<Car, 'steer'>, gauge: VehicleGauge, dt: number, atOnce = false): void {
    const { gear, rev } = gauge.heard ?? gearAt(gauge.kmh, gauge.scaleKmh);
    const k = atOnce ? 1 : 1 - Math.exp(-14 * dt);
    this.now.speed += (gauge.kmh - this.now.speed) * k;
    this.now.rev += (rev - this.now.rev) * k;
    this.speed.rotation.z = angleAt(this.now.speed / this.scale);
    this.revs.rotation.z = angleAt(0.1 + this.now.rev * 0.82);
    this.field.show(gauge.handbrake ? 'P' : gauge.reversing ? 'R' : gauge.kmh < 1 ? 'N' : String(gear), gauge.handbrake);
    this.panel.light();
    if (this.lamps) {
      this.since += dt;
      const lit: Sign[] = this.since < 1.6 ? ['brake', 'battery', 'oil', 'engine', 'beam', 'belt'] : [];
      if (!lit.length && gauge.handbrake) lit.push('brake');
      if (!lit.includes('beam') && lampOn(0.2) > 0.5) lit.push('beam');
      this.lamps.show(lit);
    }
    this.field.light();
    const at = car.steer * this.style.ratio;
    this.wheel.rotation.z = at;
    // the hands go along until the arms would cross, then the rim runs through them
    const go = Math.max(-0.62, Math.min(0.62, at));
    const { r: radius } = this.style.wheel;
    for (const h of this.hands) {
      const a = h.rest + go;
      h.group.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      h.group.rotation.z = a;
      // the wrist lies outside the rim, towards the elbow
      const wrist = WRIST.set(Math.cos(a) * (radius + 0.03), Math.sin(a) * (radius + 0.03) - 0.03, 0.075);
      h.arm.position.copy(wrist);
      h.arm.lookAt(TO.copy(h.elbow).applyMatrix4(h.arm.parent!.matrixWorld));
      h.arm.scale.z = wrist.distanceTo(h.elbow);
    }
  }
}
const [WRIST, TO] = [new THREE.Vector3(), new THREE.Vector3()];

/** Middle of the steering wheel of a model from a file, in the body's frame. */
function steeringOf(body: THREE.Object3D): THREE.Vector3 | null {
  let found: THREE.Object3D | null = null;
  body.traverse((o) => {
    if (!found && o.name === 'steering_wheel') found = o;
  });
  if (!found) return null;
  body.updateWorldMatrix(true, true);
  return body.worldToLocal((found as THREE.Object3D).getWorldPosition(new THREE.Vector3()));
}

/** Metres; the face of the instruments is the plane z = 0, seen from +z. */
function hoodShape(kind: Class): THREE.Group {
  const { wide, high } = PANEL;
  const s = new Sketch()
    .box(LEATHER, [wide + 0.03, high + 0.01, 0.1], [0, -0.004, -0.053], undefined, 0.02, 3)
    // the roof over the dials and its cheeks
    .box(LEATHER, [wide + 0.05, 0.016, 0.15], [0, high / 2 + 0.006, -0.03], [0.06, 0, 0], 0.008, 3)
    .box(LEATHER, [0.016, high + 0.012, 0.12], [-wide / 2 - 0.014, 0, -0.026], [0, 0.12, 0], 0.008, 3)
    .box(LEATHER, [0.016, high + 0.012, 0.12], [wide / 2 + 0.014, 0, -0.026], [0, -0.12, 0], 0.008, 3)
    .box(LEATHER, [wide + 0.04, 0.014, 0.1], [0, -high / 2 - 0.004, -0.04], undefined, 0.006, 3);
  if (kind === 'lorry' || kind === 'bus') {
    // a row of switches beside it
    for (let i = 0; i < 4; i++) s.box(MAT.frame, [0.026, 0.034, 0.014], [wide / 2 + 0.05 + (i % 2) * 0.034, 0.02 - Math.floor(i / 2) * 0.045, -0.002], undefined, 0.004);
    s.box(LEATHER, [0.1, high, 0.06], [wide / 2 + 0.066, -0.004, -0.034], undefined, 0.012);
  }
  return s.build('hood');
}

function wheelShape({ wheel: { r, rim, spokes, pad, flat } }: Style): THREE.Group {
  const s = new Sketch();
  const ring = new THREE.TorusGeometry(r, rim, 14, 56);
  if (flat) {
    const at = ring.getAttribute('position');
    for (let i = 0; i < at.count; i++) if (at.getY(i) < -r * 0.72) at.setY(i, -r * 0.72 + (at.getY(i) + r * 0.72) * 0.3);
    ring.computeVertexNormals();
  }
  s.add(LEATHER, ring);
  for (const a of spokes) {
    const [inner, outer] = [Math.min(...pad) * 0.35, r - rim * 0.4];
    s.add(MAT.frame, new RoundedBoxGeometry(outer - inner, 0.03, 0.012, 2, 0.005).translate((inner + outer) / 2, 0, -0.012).rotateZ(a));
  }
  s.box(LEATHER, [pad[0], pad[1], 0.036], [0, 0, -0.006], undefined, 0.016, 4);
  return s.build('steering wheel');
}

/** A hand round the rim: origin on the rim, +x outwards from the wheel's middle, +z towards the driver. */
function handShape({ gloves, wheel: { rim } }: Style, side: number): THREE.Group {
  const skin = clothOf(gloves);
  const s = new Sketch();
  // back of the hand and four fingers that go over the rim and round behind it
  s.ball(skin, [0.034, 0.045, 0.021], [0.021, -side * 0.004, rim + 0.012], [0, 0.5, 0], 14);
  for (let i = 0; i < 4; i++) {
    const y = -0.031 + i * 0.0205;
    const q = rim + 0.009;
    s.pipe(skin, [[0.028, y, q * 0.9], [0.004, y, q + 0.009], [-q - 0.002, y, 0.006], [-q * 0.6, y, -q * 0.95]], 0.0098, 8).ball(skin, [0.0098, 0.0098, 0.0098], [-q * 0.6, y, -q * 0.95], undefined, 8);
  }
  // thumb along the inside of the rim, upwards; wrist
  s.pipe(skin, [[0.02, side * 0.02, rim + 0.012], [-0.006, side * 0.046, rim + 0.012], [-0.012, side * 0.07, rim * 0.7]], 0.0112, 8);
  s.ball(skin, [0.03, 0.03, 0.036], [0.034, -side * 0.024, rim + 0.036], undefined, 12);
  return s.build('hand');
}
