// Puts the picture of a vehicle where its body is, between the last two physics steps. The same for the
// vehicle in use and for parked ones.
import * as THREE from 'three';
import type { Car } from '../player/car';
import type { VehicleView } from './view';

/** A car's body leans about a line this high above the ground. */
const LEAN_HEIGHT = 0.35;
const [q0, q1] = [new THREE.Quaternion(), new THREE.Quaternion()];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** `lift` = height of the drawn road above the physics there; `spin` = extra turn of the driven wheels, radians. */
export function drawVehicle(car: Car, view: VehicleView, alpha: number, dt: number, lift: number, spin = 0): void {
  const { prev, curr } = car.poses();
  q0.set(prev.qx, prev.qy, prev.qz, prev.qw);
  q1.set(curr.qx, curr.qy, curr.qz, curr.qw);
  const g = view.root;
  g.quaternion.slerpQuaternions(q0, q1, alpha);
  // model origin is on the ground between the wheels: ride height below the body centre
  g.position.set(0, -car.rideHeight, 0).applyQuaternion(g.quaternion);
  g.position.x += mix(prev.x, curr.x, alpha);
  g.position.y += mix(prev.y, curr.y, alpha) + lift - car.sunk;
  g.position.z += mix(prev.z, curr.z, alpha);
  // the body leans on its springs, the wheels stay on the road
  const { body } = view;
  const about = view.leanHeight ?? LEAN_HEIGHT;
  body.rotation.set(car.lean.pitch, 0, -car.lean.roll);
  body.position.set(0, -about, 0).applyQuaternion(body.quaternion);
  body.position.y += about;
  car.profile.wheels.forEach((w, i) => {
    const o = view.wheels[i];
    if (!o) return;
    const len = car.vehicle.wheelSuspensionLength(i) ?? car.profile.suspension.rest;
    o.position.set(w.x, car.rideHeight + w.y - len, w.z);
    o.rotation.set(-(car.vehicle.wheelRotation(i) ?? 0) - (car.isDriven(i) ? spin : 0), i < 2 ? car.steer : 0, 0, 'YXZ');
  });
  view.animate?.(car, dt, alpha);
}
