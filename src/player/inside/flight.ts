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

interface Build {
  eye: readonly [number, number, number];
  down: number;
  panel: { at: readonly [number, number, number]; tilt: number };
  screen: readonly (readonly [number, number, number])[];
  /** What of the model makes way: its own panel and stick. */
  gone(p: THREE.Vector3): boolean;
}

const HELI: Build = {
  eye: [-0.33, 1.52, -0.66],
  down: 0.14,
  panel: { at: [-0.12, 1.07, -1.36], tilt: -0.5 },
  screen: [[-0.68, 0.92, -1.5], [0.68, 0.92, -1.5], [0.6, 1.75, -0.95], [-0.6, 1.75, -0.95]],
  gone: (p) => p.z < -1.05 && p.z > -1.6 && p.y > 0.77 && p.y < 1.3 && Math.abs(p.x) < 0.5,
};
const PLANE: Build = {
  eye: [-0.25, 1.67, -0.4],
  down: 0.1,
  panel: { at: [-0.13, 1.34, -1.04], tilt: -0.22 },
  screen: [[-0.5, 1.42, -1.28], [0.5, 1.42, -1.28], [0.47, 1.9, -0.74], [-0.47, 1.9, -0.74]],
  gone: (p) => p.z < -0.8 && p.z > -1.25 && p.x < 0.46 && p.x > -0.48 && p.y > 1.15 && p.y < 1.53,
};

export class FlightDeck implements Place {
  readonly root = new THREE.Group();
  readonly eye: THREE.Vector3;
  readonly down: number;
  readonly screen: readonly THREE.Vector3[];
  readonly deep = true;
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
      this.stick.position.set(-0.33, 0.75, -1.0);
      s.pipe(MAT.black, [[0, 0, 0], [0, 0.16, 0.02], [0, 0.3, -0.02], [0, 0.37, -0.01]], 0.013).tube(MAT.black, [0, 0.33, -0.015], [0, 0.45, 0], 0.019, 10)
        .ball(clothOf(0x1a1b1d), [0.036, 0.05, 0.042], [0.004, 0.39, 0.004]).tube(sleeve, [0.02, 0.38, 0.05], [0.12, 0.3, 0.34], 0.036, 12, 0.05);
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
    if (heli) {
      // the frame of the canopy: a post in the middle, a bow over the head, the edges of the doors
      const f = new Sketch().pipe(MAT.black, [[0.02, 0.98, -1.66], [0.02, 1.38, -1.5], [0.02, 1.66, -1.12], [0.02, 1.76, -0.6]], 0.01)
        .pipe(MAT.black, [[-0.62, 0.95, -1.06], [-0.55, 1.4, -0.98], [-0.32, 1.66, -0.9], [0, 1.73, -0.88], [0.32, 1.66, -0.9], [0.55, 1.4, -0.98], [0.62, 0.95, -1.06]], 0.0095);
      this.root.add(f.build('frame'));
    }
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
  if (heli) s.box(MAT.black, [0.2, 0.3, 0.1], [0.12, -0.24, -0.07], [0.45, 0, 0], 0.02);
  else s.box(MAT.black, [0.48, SIZE.high + 0.02, 0.09], [0.33, 0, -0.05], undefined, 0.018, 3).box(MAT.frame, [0.16, 0.05, 0.01], [0.33, 0.05, 0], undefined, 0.004).box(MAT.frame, [0.16, 0.05, 0.01], [0.33, -0.02, 0], undefined, 0.004);
  return s.build('desk');
}
