// What a dashboard looks like, by class of vehicle: the wheel, the instruments, their light. Shapes in cockpit.ts.
import type { CarProfile } from '../profiles';
import type { VehicleGroup } from '../../vehicles/kinds';
import type { DialLook } from './dials';

export type Class = 'small' | 'saloon' | 'sport' | 'race' | 'van' | 'lorry' | 'bus';

export interface Style {
  look: DialLook;
  /** The steering wheel: radius, thickness of the rim, spokes (radians, 0 = right, up positive), pad in the middle, lean of its top forwards. */
  wheel: { r: number; rim: number; spokes: readonly number[]; pad: readonly [number, number]; lean: number; /** Flat below. */ flat?: boolean };
  /** 'pair' = speed and revs side by side, 'speed' = one large speed dial and small revs, 'revs' = one large rev dial and the speed in figures. */
  dials: 'pair' | 'speed' | 'revs';
  /** Full scale of the rev dial, thousands, and where the red begins. */
  revs: readonly [number, number];
  /** Turns of the drawn wheel against the wheels on the road. */
  ratio: number;
  /** Where the eye is, from the middle of the steering wheel: up, back. */
  eye: readonly [number, number];
  /** Radians he looks down when he looks ahead. */
  down: number;
  gloves: number;
  sleeve: number;
}

const GREEN: DialLook = { ink: '#eef0ea', night: '#a9e88a', needle: 0xe8542a, face: '#0c0e0f' };
const AMBER: DialLook = { ink: '#f2efe6', night: '#ffa04a', needle: 0xff5a1f, face: '#0b0c0e' };
const WHITE: DialLook = { ink: '#ffffff', night: '#dfe8ff', needle: 0xff2d1a, face: '#090a0c' };
const BLUE: DialLook = { ink: '#e8f1ff', night: '#8fc0ff', needle: 0xff3a22, face: '#08090c' };
const DOWN = -Math.PI / 2;

const SKIN = 0xb98262;
export const STYLES: Readonly<Record<Class, Style>> = {
  small: { look: GREEN, wheel: { r: 0.18, rim: 0.0125, spokes: [0.12, Math.PI - 0.12, DOWN], pad: [0.13, 0.1], lean: 0.42 }, dials: 'speed', revs: [7, 6], ratio: 3.4, eye: [0.31, 0.5], down: 0.06, gloves: SKIN, sleeve: 0x33475e },
  saloon: { look: AMBER, wheel: { r: 0.186, rim: 0.0145, spokes: [0.1, Math.PI - 0.1, DOWN - 0.35, DOWN + 0.35], pad: [0.15, 0.11], lean: 0.38 }, dials: 'pair', revs: [7, 6], ratio: 3.3, eye: [0.31, 0.53], down: 0.06, gloves: SKIN, sleeve: 0x26282c },
  sport: { look: WHITE, wheel: { r: 0.175, rim: 0.0165, spokes: [0.05, Math.PI - 0.05, DOWN], pad: [0.1, 0.1], lean: 0.34 }, dials: 'pair', revs: [9, 7.5], ratio: 3, eye: [0.29, 0.49], down: 0.05, gloves: 0x1a1b1d, sleeve: 0x2b2d31 },
  race: { look: BLUE, wheel: { r: 0.155, rim: 0.017, spokes: [0, Math.PI], pad: [0.16, 0.085], lean: 0.28, flat: true }, dials: 'revs', revs: [10, 8.5], ratio: 2.6, eye: [0.25, 0.5], down: 0.05, gloves: 0x1a1b1d, sleeve: 0x7a1d18 },
  van: { look: GREEN, wheel: { r: 0.2, rim: 0.0145, spokes: [-0.15, Math.PI + 0.15, DOWN], pad: [0.13, 0.1], lean: 0.66 }, dials: 'pair', revs: [6, 4.5], ratio: 3.6, eye: [0.36, 0.5], down: 0.09, gloves: SKIN, sleeve: 0x2f4a3a },
  lorry: { look: GREEN, wheel: { r: 0.225, rim: 0.0155, spokes: [-0.2, Math.PI + 0.2], pad: [0.14, 0.12], lean: 0.95 }, dials: 'pair', revs: [3, 2.4], ratio: 3.8, eye: [0.42, 0.5], down: 0.17, gloves: SKIN, sleeve: 0x3a4654 },
  bus: { look: GREEN, wheel: { r: 0.235, rim: 0.0155, spokes: [0.3, Math.PI - 0.3, DOWN], pad: [0.13, 0.13], lean: 1.05 }, dials: 'pair', revs: [3, 2.4], ratio: 3.8, eye: [0.44, 0.52], down: 0.17, gloves: SKIN, sleeve: 0x28344e },
};

const RACE = ['proto_silver', 'flat_twelve', 'gt_sixties'];
const SMALL = ['hatch', 'mini_retro', 'car_small_a', 'car_small_b', 'car_hatch_b', 'hatch_2000'];
const VANS = ['van', 'car_van_a', 'rettungswagen'];

/** null = no seat of this kind to look from. */
export function classOf(p: CarProfile, group: VehicleGroup): Class | null {
  if (p.id === 'bus' || p.id === 'bus_12m') return 'bus';
  if (p.id === 'lorry' || p.id === 'tipper') return 'lorry';
  if (VANS.includes(p.id)) return 'van';
  if (group !== 'car') return null;
  if (RACE.includes(p.id)) return 'race';
  if (SMALL.includes(p.id)) return 'small';
  // by what it can do: pull and top speed of the fast ones
  return p.power / p.mass > 75 && p.maxSpeed > 62 ? 'sport' : 'saloon';
}
/** One sees nothing through the back of these: "look behind" stays outside. */
export const blindBehind = (c: Class): boolean => c === 'van' || c === 'lorry' || c === 'bus' || c === 'race';
