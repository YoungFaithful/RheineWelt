// What a place to sit and look from gives to `Inside`: a car's in cockpit.ts, an aircraft's in flight.ts.
import type * as THREE from 'three';
import type { VehicleGauge } from '../../core/types';
import type { Car } from '../car';

export interface Place {
  /** Child of the vehicle's body; everything made for this view. */
  readonly root: THREE.Group;
  /** The eye at rest, in the body's frame. */
  readonly eye: THREE.Vector3;
  /** Radians he looks down when he looks ahead. */
  readonly down: number;
  /** The windscreen's corners in the body's frame: left below, right below, right above, left above; null = none found. */
  readonly screen: readonly THREE.Vector3[] | null;
  /** He can look almost straight down and leans out for it: aircraft. */
  readonly deep: boolean;
  /** With the nose up he looks over it: radians further down, and metres he sits up, as they are now. */
  readonly over?: { readonly down: number; readonly up: number };
  /** The model has been swapped under it (its file arrived). */
  stale(): boolean;
  /** Somebody looks from this seat, or no longer does. */
  show(on: boolean): void;
  /** Every picture: wheel, stick, needles. */
  update(car: Car, gauge: VehicleGauge, dt: number, atOnce: boolean): void;
}
