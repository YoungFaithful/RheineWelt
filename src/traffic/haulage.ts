// The long vehicles of the motorway: sizes, axles and couplings for whoever places them in a lane. Their shapes:
// src/vehicles/models/haulage/. An articulated lorry is two vehicles, tractor and trailer, that turn at the coupling.
import { STREET_COLOURS } from '../vehicles/palette';
import type { Kind } from './sim';

/** Who runs a lorry follows from its colour, so tractor and trailer of one colour belong together. All names are invented. */
export const LIVERIES = [
  { hex: '#e6e6e0', name: 'Quellmoor Transporte' },
  { hex: '#1f4f86', name: 'Haverlohn Spedition' },
  { hex: '#9c2420', name: 'Rotbachtaler Spedition' },
  { hex: '#6b7d6c', name: 'Osterfenn Logistik' },
] as const;
/** The same for travel coaches. */
export const COACHES = [
  { hex: '#e2d3a8', name: 'Morgenwind Reisen' },
  { hex: '#aab0b4', name: 'Silberbirke Reisen' },
  { hex: '#5c1826', name: 'Fernblick Reisen' },
] as const;

export interface Unit extends Kind {
  /** All axles, metres behind the middle of the model (minus = before it). */
  axles: readonly number[];
  /** Where a trailer hangs on it, metres behind the middle. */
  hitch?: number;
  /** Where it hangs itself: kingpin or eye of the drawbar, metres behind its middle (so minus). It turns about this point. */
  pin?: number;
  /** Radius of the wheels, 0.5 unless said. */
  wheel?: number;
  /** km/h. */
  top: number;
}

const middle = (axles: readonly number[]): number => axles.reduce((s, z) => s + z, 0) / axles.length;
const unit = (id: string, [length, width, height]: readonly [number, number, number], axles: readonly number[], more: Partial<Unit> = {}): Unit => ({
  id,
  share: 0, // not among the traffic of the town
  length,
  width,
  height,
  front: -(more.pin ?? axles[0]!),
  // several axles close together turn the vehicle like one in their middle
  rear: middle(more.pin === undefined ? axles.slice(1) : axles),
  back: 0,
  pull: 0.7,
  colours: LIVERIES.map((l) => l.hex),
  heavy: true,
  axles,
  top: 90,
  ...more,
});

/** 16.5 m with its trailer: the trailer's front stands 2.9 m behind the front of the cab. */
export const TRACTOR = unit('tractor', [5.9, 2.5, 3.8], [-1.55, 2.05], { hitch: 1.55 });
export const CURTAIN = unit('trailer_curtain', [13.6, 2.55, 4], [1.19, 2.5, 3.81], { pin: -5.2 });

/** For the same tractor. */
export const TANKER = unit('trailer_tank', [12, 2.52, 3.6], [0.89, 2.2, 3.51], { pin: -4.8 });
export const CONTAINER = unit('trailer_container', [12.19, 2.44, 3.85], [0.99, 2.3, 3.61], { pin: -4.9, colours: ['#7a2e22', '#23507a', '#4f6b3f', '#8b8f91', '#b0601f'] });
export const FLATBED = unit('trailer_flatbed', [13.6, 2.55, 2.35], [1.19, 2.5, 3.81], { pin: -5.2 });
export const CARRIER = unit('trailer_cars', [13.6, 2.55, 3.85], [2.0, 3.31], { pin: -5.2 });
/** Three axles, about 10 m; alone, or 18.75 m with its trailer on a drawbar. */
export const RIGID = unit('lorry_rigid', [10, 2.55, 3.9], [-3.55, 2.0, 3.35], { hitch: 4.6 });
export const DRAWBAR = unit('trailer_drawbar', [9.2, 2.55, 3.9], [0.65, 2.0], { pin: -4.55 });
export const COACH = unit('coach', [12, 2.55, 3.6], [-3.3, 2.9], { top: 100, pull: 1, colours: COACHES.map((c) => c.hex) });
const PRIVATE = STREET_COLOURS.map((c) => c.hex);
export const VAN = unit('van_tall', [5.9, 1.98, 2.62], [-1.95, 1.65], { top: 130, pull: 1.6, wheel: 0.34, heavy: undefined, colours: ['#e4e4de', '#e4e4de', '#e4e4de', ...PRIVATE] });
/** Hangs on any car: its `hitch` is then the rear of the car plus 0.1. A car with one may do 80, or 100. */
export const CARAVAN = unit('caravan', [6.3, 2.24, 2.55], [0.85], { pin: -3.1, top: 90, wheel: 0.32, heavy: undefined, colours: ['#7d8b94', '#8a2f2a', '#2f5578', '#b08a3a'] });

export const HAULAGE: readonly Unit[] = [TRACTOR, CURTAIN, RIGID, DRAWBAR, TANKER, COACH, CARRIER, CONTAINER, FLATBED, VAN, CARAVAN];

/** The middle of the trailer when its tractor stands at `t` and it points along its own `heading` itself. */
export function hangOn(t: { x: number; z: number; heading: number }, tractor: Unit, trailer: Unit, heading: number): { x: number; z: number } {
  const [a, b] = [tractor.hitch ?? 0, trailer.pin ?? 0];
  return { x: t.x + Math.sin(t.heading) * a - Math.sin(heading) * b, z: t.z + Math.cos(t.heading) * a - Math.cos(heading) * b };
}
