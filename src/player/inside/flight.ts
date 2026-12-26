// The pilot's place in the helicopter and in the small plane: a panel with live instruments (speed, horizon, height, rotor
// or engine, heading, climb), and a stick or yoke that follows the flight. Glass, frame and seats are the model's own.
import * as THREE from 'three';
import type { VehicleGauge } from '../../core/types';
import type { Aircraft } from '../../vehicles/air/aircraft';
import { Helicopter } from '../../vehicles/helicopter';
import type { Plane } from '../../vehicles/air/plane';
import { MAT, Sketch } from '../../vehicles/sketch';
import type { VehicleView } from '../../vehicles/view';
import type { Car } from '../car';
import { Cabin } from './cabin';
import { Field, Horizon, Panel, angleAt, needle, type Dial, type DialLook } from './dials';
import { clothOf } from './cockpit';
import type { Place } from './place';

const LOOK: DialLook = { ink: '#f3f4ee', night: '#ffb46a', needle: 0xf4f4ee, face: '#141618' };
const SIZE = { wide: 0.44, high: 0.24 };
const R = 0.046;
const [LEFT, MID, RIGHT, UPPER, LOWER] = [-0.125, 0, 0.125, 0.056, -0.05];
const CLIMB = 10;
/** Radians the plane's nose goes up at most (`PLANE.up` in src/vehicles/air/plane.ts). */
const STEEP = 0.4;

interface Build {
  eye: readonly [number, number, number];
  down: number;
  /** Nose up, the pilot looks over it: the share of the climb his eyes take back, and metres he sits up at full climb. */
  over: { share: number; up: number };
  panel: { at: readonly [number, number, number]; tilt: number; size: number };
  screen: readonly (readonly [number, number, number])[];
  /** What of the model makes way: its own panel and stick. */
  gone(p: THREE.Vector3): boolean;
}

const HELI: Build = {
  eye: [-0.33, 1.52, -0.66],
  down: 0.14,
  over: { share: 0, up: 0 },
  // higher and smaller than the model's own, so that all six dials are in the picture
  panel: { at: [-0.09, 1.18, -1.42], tilt: -0.36, size: 0.85 },
  screen: [[-0.68, 0.92, -1.5], [0.68, 0.92, -1.5], [0.6, 1.75, -0.95], [-0.6, 1.75, -0.95]],
  gone: (p) => p.z < -1.05 && p.z > -1.6 && p.y > 0.77 && p.y < 1.3 && Math.abs(p.x) < 0.5,
};
const PLANE: Build = {
  eye: [-0.2, 1.71, -0.44],
  down: 0.16,
  over: { share: 0.5, up: 0.08 },
  panel: { at: [-0.13, 1.37, -1.04], tilt: -0.22, size: 0.78 },
  screen: [[-0.5, 1.42, -1.28], [0.5, 1.42, -1.28], [0.47, 1.9, -0.74], [-0.47, 1.9, -0.74]],
  // not farther out or ahead: there the windscreen's rubber edge begins
  gone: (p) => p.z < -0.8 && p.z > -1.125 && Math.abs(p.x) < 0.435 && p.y > 1.15 && p.y < 1.53,
};

export class FlightDeck implements Place {
  readonly root = new THREE.Group();
  readonly eye: THREE.Vector3;
  readonly down: number;
  readonly screen: readonly THREE.Vector3[];
  readonly deep = true;
  readonly over = { down: 0, up: 0 };
  private of: THREE.Object3D | undefined;
  private panel: Panel;
  private horizon = new Horizon(R);
  private needles: Record<'speed' | 'height' | 'climb' | 'power' | 'compass', THREE.Group>;
  private exact: Field;
  private stick = new THREE.Group();
  private cut: (out: boolean) => void;
  private open = false;
  private now = { speed: 0, height: 0, climb: 0, power: 0, roll: 0, pitch: 0 };
  private tilt = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(private view: VehicleView, private heli: boolean, private scale: number) {
    const b = heli ? HELI : PLANE;
    this.eye = new THREE.Vector3(...b.eye);
    this.down = b.down;
    this.screen = b.screen.map((p) => new THREE.Vector3(...p));
    this.of = view.body.children[0];
    this.cut = new Cabin(view.body, -2, 0).without((corners) => corners.every((p) => b.gone(p)));

    const dial = (x: number, y: number, d: Partial<Dial>): Dial => ({ x, y, r: R, most: 10, step: 1, fine: 2, unit: '', ...d });
    const dials = {
      speed: dial(LEFT, UPPER, { most: scale, step: 40, fine: 4, unit: 'km/h' }),
      height: dial(RIGHT, UPPER, { most: 500, step: 100, fine: 5, unit: 'm' }),
      power: dial(LEFT, LOWER, { most: 120, step: 20, unit: heli ? '% Rotor' : '% Gas', red: 105 }),
      compass: dial(MID, LOWER, { words: ['N', 'O', 'S', 'W'], fine: 3 }),
      climb: dial(RIGHT, LOWER, { least: -CLIMB, most: CLIMB, step: 5, fine: 5, unit: 'm/s' }),
    };
    const face = new THREE.Group();
    face.position.set(...b.panel.at);
    face.rotation.x = b.panel.tilt;
    face.scale.setScalar(b.panel.size);
    this.panel = new Panel(SIZE.wide, SIZE.high, Object.values(dials), LOOK);
    this.needles = Object.fromEntries(Object.entries(dials).map(([k, d]) => {
      const n = needle(d.r, LOOK.needle);
      n.position.set(d.x, d.y, 0);
      return [k, n];
    })) as typeof this.needles;
    this.horizon.mesh.position.set(MID, UPPER, 0.002);
    this.exact = new Field(0.05, 0.02, LOOK.night);
    this.exact.mesh.position.set(RIGHT, UPPER - 0.034, 0.003);
    face.add(this.panel.mesh, this.horizon.mesh, this.exact.mesh, ...Object.values(this.needles), deskShape(heli));

    // the stick stands on the floor between his knees, or the yoke comes out of the panel
    const sleeve = clothOf(0x3a4433);
    const s = new Sketch();
    if (heli) {
      this.stick.position.set(-0.33, 0.77, -1.14); // on the foot that the model leaves standing
      s.pipe(MAT.black, [[0, 0, 0], [0, 0.1, 0.01], [0, 0.22, -0.015], [0, 0.29, -0.01]], 0.013).tube(MAT.black, [0, 0.25, -0.015], [0, 0.37, 0], 0.019, 10)
        .ball(clothOf(0x1a1b1d), [0.036, 0.05, 0.042], [0.004, 0.31, 0.004]).tube(sleeve, [0.012, 0.295, 0.045], [0.09, 0.08, 0.34], 0.034, 12, 0.05); // the arm rests on his leg, clear of the dials
    } else {
      this.stick.position.set(-0.25, 1.21, -1.0);
      s.tube(MAT.black, [0, 0, -0.1], [0, 0, 0.14], 0.013).box(MAT.black, [0.2, 0.026, 0.024], [0, 0, 0.14], undefined, 0.01);
      for (const x of [-1, 1]) {
        s.tube(MAT.black, [x * 0.1, -0.01, 0.14], [x * 0.125, 0.1, 0.14], 0.014, 10)
          .ball(clothOf(0xb98262), [0.034, 0.044, 0.036], [x * 0.12, 0.055, 0.15]).tube(sleeve, [x * 0.13, 0.03, 0.19], [x * 0.2, -0.09, 0.46], 0.034, 12, 0.048);
      }
    }
    this.stick.add(s.build('stick'));
    this.root.add(face, this.stick);
    this.root.name = 'flight deck';
    this.root.traverse((o) => {
      o.userData['cockpit'] = true;
      o.userData['shadow'] ??= 'receive';
    });
    this.root.visible = false;
    view.body.add(this.root);
  }

  stale(): boolean {
    return this.view.body.children[0] !== this.of;
  }

  show(on: boolean): void {
    if (on === this.open) return;
    this.open = on;
    this.root.visible = on;
    this.cut(on);
  }

  update(car: Car, gauge: VehicleGauge, dt: number, atOnce: boolean): void {
    const c = car as Aircraft;
    const { now, needles } = this;
    const k = atOnce ? 1 : 1 - Math.exp(-7 * dt);
    const to = (key: keyof typeof now, v: number): number => (now[key] += (v - now[key]) * k);
    const t = this.tilt.setFromQuaternion(this.view.root.quaternion);
    to('roll', t.z);
    to('pitch', t.x);
    const { share, up } = (this.heli ? HELI : PLANE).over;
    this.over.down = Math.max(0, now.pitch) * share;
    this.over.up = Math.min(1, Math.max(0, now.pitch) / STEEP) * up;
    needles.speed.rotation.z = angleAt(to('speed', gauge.kmh) / this.scale);
    needles.height.rotation.z = angleAt(to('height', c.height) / 500);
    needles.climb.rotation.z = angleAt(0.5 + Math.max(-1, Math.min(1, to('climb', c.airborne() ? c.body.linvel().y : 0) / CLIMB)) / 2);
    needles.power.rotation.z = angleAt(to('power', c instanceof Helicopter ? c.rotor : (c as Plane).lever) / 1.2);
    needles.compass.rotation.z = Math.PI / 2 + t.y;
    this.horizon.set(now.pitch, now.roll);
    this.exact.show(`${Math.round(c.height)}`);
    if (this.heli) this.stick.rotation.set(now.pitch * 0.6, 0, now.roll * 0.6);
    else {
      this.stick.rotation.z = now.roll * 0.9;
      this.stick.position.z = -1.0 + Math.max(-0.05, Math.min(0.05, now.pitch * 0.2));
    }
    const light = this.panel.light();
    this.horizon.light(light);
    this.exact.light();
  }
}

/** The box behind the panel; the panel's face is z = 0. */
function deskShape(heli: boolean): THREE.Group {
  const s = new Sketch()
    .box(MAT.black, [SIZE.wide + 0.03, SIZE.high + 0.02, 0.09], [0, 0, -0.048], undefined, 0.018, 3)
    .box(MAT.black, [SIZE.wide + 0.05, 0.014, 0.1], [0, SIZE.high / 2 + 0.012, 0], [0.05, 0, 0], 0.006);
  for (let i = 0; i < 7; i++) s.box(MAT.frame, [0.011, 0.02, 0.018], [-0.14 + i * 0.046, -SIZE.high / 2 + 0.004, 0.006], [0.3, 0, 0], 0.003);
  if (heli) s.box(MAT.black, [0.2, 0.44, 0.1], [0.08, -0.35, -0.055], [0.36, 0, 0], 0.02);
  // on to the right-hand door, and a lower edge that the yoke comes out of
  else s.box(MAT.black, [1.06, 0.16, 0.08], [0.2, -0.2, -0.06], undefined, 0.018, 3).box(MAT.black, [0.6, SIZE.high + 0.02, 0.09], [0.44, 0, -0.05], undefined, 0.018, 3).box(MAT.frame, [0.16, 0.05, 0.01], [0.33, 0.05, 0], undefined, 0.004).box(MAT.frame, [0.16, 0.05, 0.01], [0.33, -0.02, 0], undefined, 0.004);
  return s.build('desk');
}
