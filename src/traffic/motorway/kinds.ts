// What drives on the motorway, and how: sizes in metres, shares per lane, speeds in km/h.

import { CARAVAN, CARRIER, COACH, CONTAINER, CURTAIN, DRAWBAR, FLATBED, RIGID, TANKER, TRACTOR, VAN, type Unit } from '../haulage';
import { KINDS, LORRIES } from '../kinds';
import type { Kind } from '../sim';

export interface MotorKind {
  id: string;
  /** What drives, and what hangs on it. */
  puller: Kind;
  trailer: Unit | null;
  /** Metres behind the middle of the puller where the trailer hangs. */
  hitch: number;
  /** Whole train, trailer included. */
  length: number;
  width: number;
  /** Metres from the middle of the whole to the front axle (forward), and to the rear one of the last part. */
  front: number;
  rear: number;
  /** Behaves as a lorry: keeps right, does not overtake where there are fewer than three lanes. */
  heavy: boolean;
  /** Among the lorries, or among the cars. */
  share: number;
  /** Slowest and fastest it likes to go. */
  from: number;
  to: number;
  /** Acceleration from low speed, m/s². */
  pull: number;
}

const TOWN: ReadonlyMap<string, Kind> = new Map([...KINDS, ...LORRIES].map((k) => [k.id, k]));

function motor(puller: Kind, share: number, from: number, to: number, pull: number, heavy = false, trailer: Unit | null = null): MotorKind {
  const hitch = (puller as Unit).hitch ?? puller.length / 2 + puller.back + 0.1;
  const length = trailer ? puller.length / 2 + hitch - trailer.pin! + trailer.length / 2 : puller.length;
  const lead = (length - puller.length) / 2;
  return {
    id: trailer ? `${puller.id} ${trailer.id}` : puller.id, puller, trailer, hitch, length, width: Math.max(puller.width, trailer?.width ?? 0), share, from, to, pull, heavy,
    front: lead + puller.front, rear: trailer ? hitch - lead - trailer.pin! + trailer.rear : puller.rear,
  };
}
const car = (id: string, share: number, from: number, to: number, pull = 1.7): MotorKind => motor(TOWN.get(id)!, share, from, to, pull);

export const MOTOR_KINDS: readonly MotorKind[] = [
  car('car_hatch_a', 0.17, 112, 140),
  car('car_hatch_b', 0.18, 115, 150),
  car('car_small_b', 0.1, 105, 130, 1.4),
  car('car_estate_a', 0.18, 118, 160),
  car('car_saloon_a', 0.2, 125, 200, 2.2),
  car('car_van_a', 0.07, 112, 145),
  car('van_delivery', 0.06, 105, 145, 1.4),
  motor(VAN, 0.05, 110, 130, 1.4),
  motor(TRACTOR, 0.4, 82, 89, 0.55, true, CURTAIN),
  motor(TRACTOR, 0.09, 82, 88, 0.5, true, TANKER),
  motor(TRACTOR, 0.1, 82, 89, 0.55, true, CONTAINER),
  motor(TRACTOR, 0.05, 82, 88, 0.55, true, FLATBED),
  motor(TRACTOR, 0.05, 82, 88, 0.55, true, CARRIER),
  motor(RIGID, 0.1, 83, 89, 0.6, true, DRAWBAR),
  motor(RIGID, 0.06, 84, 90, 0.8, true),
  motor(TOWN.get('lorry')!, 0.09, 84, 90, 0.9, true),
  motor(COACH, 0.045, 94, 100, 0.8, true),
  motor(TOWN.get('car_estate_a')!, 0.015, 82, 98, 0.9, true, CARAVAN),
];

/** Vehicles per kilometre on a full day: lorries and cars in the right lane, cars in the middle, cars in the left lane. */
export const DENSITY = { lorries: 7.5, right: 4, middle: 11, left: 6 };
/** By the hour, 0–23: how much of that there is. */
export const CARS_BY_HOUR = [0.14, 0.1, 0.09, 0.1, 0.18, 0.45, 0.85, 1.1, 1.05, 0.9, 0.85, 0.85, 0.9, 0.9, 0.95, 1.1, 1.2, 1.15, 0.9, 0.7, 0.5, 0.4, 0.32, 0.22];
export const LORRIES_BY_HOUR = [0.6, 0.6, 0.6, 0.65, 0.8, 0.95, 1, 1, 1.05, 1.1, 1.1, 1.1, 1.05, 1.1, 1.1, 1.05, 1, 0.9, 0.8, 0.75, 0.7, 0.7, 0.65, 0.6];
