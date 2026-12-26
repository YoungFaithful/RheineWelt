// The view from the driver's seat (switch `insideViews`): keeps the place made for each vehicle, feels what the driver
// feels, and puts the camera to his eyes. `Player` asks it once per physics step and once per picture.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { bakeLight } from '../../vehicles/cabin-look/light';
import { dialGlow, dialsAt, roomIn } from '../../vehicles/cabin-look/surface';
import { lampOn } from '../../world/night/dark';
import type { VehicleGauge } from '../../core/types';
import type { VehicleKind } from '../../vehicles/kinds';
import type { VehicleView } from '../../vehicles/view';
import type { Car } from '../car';
import { Cockpit } from './cockpit';
import { FlightDeck } from './flight';
import { Head, type LookInput } from './head';
import type { Place } from './place';
import { blindBehind, classOf } from './styles';

export const hasSeat = (k: VehicleKind): boolean => (k.group === 'air' && isOn('airCockpits')) || classOf(k.profile, k.group) !== null;

export class Inside {
  readonly head: Head;
  private made = new WeakMap<VehicleView, Place>();
  private now: Place | null = null;
  private last: { x: number; y: number; z: number } | null = null;
  private turn = new THREE.Quaternion();
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  /** The light of this cabin, being worked out. */
  private light: Generator<void, number> | null = null;
  private lit = new WeakSet<Place>();
  private glass = [0, 1, 2, 3].map(() => new THREE.Vector3());

  constructor(still: boolean) {
    this.head = new Head(still);
  }

  /** The place in this vehicle, made when it is first looked at from there. */
  open(view: VehicleView, kind: VehicleKind): Place | null {
    if (!hasSeat(kind)) return null;
    let c = this.made.get(view);
    if (c?.stale()) {
      c.show(false);
      c.root.removeFromParent();
      c = undefined;
    }
    if (!c) {
      const { profile, group } = kind;
      c = group === 'air' ? new FlightDeck(view, profile.id === 'helicopter', profile.scaleKmh) : new Cockpit(view, profile, classOf(profile, group)!);
      this.made.set(view, c);
    }
    if (this.now !== c) {
      this.close();
      this.now = c;
      this.light = null;
      if (c instanceof Cockpit && isOn('cabinLook')) {
        roomIn.value = this.lit.has(c) ? 1 : 0;
        if (!this.lit.has(c)) this.light = bakeLight(view.body, c.eye.z - 2.2, c.eye.z + 2.6);
      }
    }
    c.show(true);
    return c;
  }

  /** Any other view, on foot, a fixed camera: the vehicle is as it was. */
  close(): void {
    if (!this.now) return;
    this.now.show(false);
    this.now = null;
    this.light = null;
    dialGlow.value.setScalar(0);
    this.head.reset();
    this.last = null;
  }

  get active(): boolean {
    return this.now !== null;
  }

  /** "Look behind" shows nothing from this seat: a van's wall, a bus full of people. */
  blind(kind: VehicleKind): boolean {
    const cls = classOf(kind.profile, kind.group);
    return kind.group === 'air' || (cls !== null && blindBehind(cls));
  }

  /** Every physics step. `moved` = it was put somewhere else. */
  feel(car: Car, dt: number, moved: boolean): void {
    const v = car.body.linvel();
    const { last } = this;
    this.last = { x: v.x, y: v.y, z: v.z };
    if (!this.now || !last || moved) return this.head.feel(0, 0, 0, dt);
    const f = car.forward();
    const [ax, ay, az] = [(v.x - last.x) / dt, (v.y - last.y) / dt, (v.z - last.z) / dt];
    this.head.feel(ax * f.x + az * f.z, az * f.x - ax * f.z, ay, dt);
  }

  /** Every picture, after the vehicle was placed. Puts the camera to the eyes; returns the heading he looks along, against the nose. */
  look(camera: THREE.PerspectiveCamera, view: VehicleView, car: Car, input: LookInput, gauge: VehicleGauge, dt: number, atOnce: boolean): number {
    const c = this.now!;
    const { head } = this;
    head.deep = c.deep;
    head.update(dt, input, { speed: car.forwardSpeed(), steer: car.steer / Math.max(0.2, car.profile.steerLock), slip: car.slipAngle() }, atOnce);
    c.update(car, gauge, dt, atOnce);
    const fine = c instanceof Cockpit && isOn('cabinLook') ? c : null;
    if (fine) this.work(fine, dt);

    view.root.updateMatrixWorld(true);
    // turned round he leans to the middle and sees out between the seats
    const under = c.deep ? THREE.MathUtils.clamp((-head.pitch - 0.45) / 0.7, 0, 1) : 0; // looking down he leans out over the edge
    const round = THREE.MathUtils.clamp((Math.abs(head.yaw) - 1.7) / 1, 0, 1);
    const over = Math.max(0, Math.cos(head.yaw)) * (1 - under); // only as far as he looks ahead
    camera.position.set(c.eye.x * (1 - 0.8 * round) + head.x - Math.sin(head.yaw) * 0.36 * under, c.eye.y + head.y + 0.03 * round + (c.over?.up ?? 0) * over, c.eye.z + head.z - 0.05 * round - Math.max(0, Math.cos(head.yaw)) * 0.24 * under);
    view.body.localToWorld(camera.position);
    camera.quaternion.copy(view.root.quaternion).multiply(view.body.quaternion).multiply(this.turn.setFromEuler(this.euler.set(head.pitch - c.down * (1 - Math.max(round, under)) - (c.over?.down ?? 0) * over, head.yaw, head.roll)));
    if (fine) {
      dialGlow.value.set(fine.style.look.night).multiplyScalar(0.0026 * lampOn(0.2));
      camera.updateMatrixWorld();
      fine.hood.localToWorld(dialsAt.value.set(0, 0, 0.05)).applyMatrix4(camera.matrixWorldInverse);
    }
    return head.yaw;
  }

  /** The light of the cabin: up to two thousandths of a second in each picture, then it comes in softly. */
  private work(c: Cockpit, dt: number): void {
    if (this.light) {
      const end = performance.now() + 2;
      while (performance.now() < end) if (this.light.next().done) {
        this.light = null;
        this.lit.add(c);
        break;
      }
    } else if (this.lit.has(c)) roomIn.value = Math.min(1, roomIn.value + dt / 0.6);
  }

  /** The windscreen's corners in the world, for the drops on it: left below, right below, right above, left above. */
  windscreen(view: VehicleView): readonly THREE.Vector3[] | null {
    const s = this.now?.screen;
    if (!s) return null;
    s.forEach((p, i) => view.body.localToWorld(this.glass[i]!.copy(p)));
    return this.glass;
  }
}
