// The tent on the roof of the camping estate: whether it is up, how far it has come, and what of it is solid. It goes up
// only while the car stands and has air above it, and shuts by itself, faster, as soon as the car moves.
import { PROFILES, type CarProfile } from '../../player/profiles';
import type { Car } from '../../player/car';
import { TENT, bend } from './shape';

export const CAMPER = 'estate_camper';
/** The player's estate with sixty kilogrammes on its roof. */
export const CAMPER_PROFILE: CarProfile = { ...PROFILES.estate, id: CAMPER, name: 'Kombi mit Dachzelt', mass: 1265, maxSpeed: 180 / 3.6, lean: { roll: 0.1, pitch: 0.055 } };

/** Seconds from shut to open; when the car drives off with it. */
const TAKES = 2;
const HURRY = 0.7;
/** m/s: below the first it counts as standing, above the second the tent shuts by itself, if it lasts: a car that is put
 * down drops a little and settles, and that is no driving off. */
const STANDS = 0.4;
const MOVES = 1;
const LASTS = 0.15;

interface State {
  open: boolean;
  k: number;
  /** Seconds it has been moving. */
  rolls: number;
}
const states = new WeakMap<Car, State>();
const stateOf = (car: Car): State => {
  let s = states.get(car);
  if (!s) states.set(car, (s = { open: false, k: 0, rolls: 0 }));
  return s;
};

export const isCamper = (car: Car): boolean => car.profile.id === CAMPER;
export const tentUp = (car: Car): boolean => states.get(car)?.open ?? false;
/** 0 shut … 1 open. */
export const tentShare = (car: Car): number => states.get(car)?.k ?? 0;
export const stands = (car: Car): boolean => car.speed() < STANDS;

/** Solid as it is drawn: the flat box, or the tray and two steps under the raised lid. */
export function solid(car: Car, open: boolean): void {
  const box = (z0: number, z1: number, y0: number, y1: number) => ({ half: { x: TENT.wide / 2 - 0.02, y: (y1 - y0) / 2, z: (z1 - z0) / 2 }, at: { x: 0, y: (y0 + y1) / 2 - car.rideHeight, z: (z0 + z1) / 2 } });
  const { front, long, floor, hinge, closed } = TENT;
  const lid = (part: number): { y: number; z: number } => ({ y: hinge + Math.sin(bend(1)) * long * part, z: front + Math.cos(bend(1)) * long * part });
  const [low, high] = [lid(0.45), lid(1)];
  car.setLoad(open ? [box(front, front + long, floor, hinge), box(low.z, high.z, hinge, low.y + 0.25), box(high.z - 0.4, high.z, low.y + 0.25, high.y)] : [box(front, front + long, floor, closed)]);
}

/** Puts it up or shuts it; null = done, else why not. */
export function popTent(car: Car, open: boolean): 'moving' | 'low' | null {
  if (open && !stands(car)) return 'moving';
  const top = TENT.hinge + TENT.rise + 0.15;
  if (open && [0.3, 1.2].some((z) => car.headroom({ x: 0, y: TENT.closed + 0.05 - car.rideHeight, z }, top - TENT.closed) !== null)) return 'low';
  const s = stateOf(car);
  if (s.open !== open) solid(car, open);
  s.open = open;
  return null;
}

/** Once a picture; returns how far it is open. */
export function stepTent(car: Car, dt: number): number {
  const s = stateOf(car);
  const v = car.body.linvel();
  s.rolls = Math.hypot(v.x, v.z) > MOVES ? s.rolls + dt : 0;
  const moving = s.rolls > LASTS;
  if (s.open && moving) popTent(car, false);
  s.k = s.open ? Math.min(1, s.k + dt / TAKES) : Math.max(0, s.k - dt / (moving ? HURRY : TAKES));
  return s.k;
}
