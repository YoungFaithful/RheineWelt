// What makes one car different from another: size of the running gear, weight, pull, grip.
// Pure numbers; `Car` (car.ts) drives by them, Player draws and shows by them.

export type Point = { x: number; y: number; z: number };

/** Body box (half lengths) round the body's centre, its height above the ground at rest, centre of mass, inertia. */
export interface Frame {
  half: Point;
  rideHeight: number;
  comY: number;
  /** Centre of mass behind the middle of the body (engine in the rear); default 0. */
  comZ?: number;
  inertia: Point;
}

export interface CarProfile {
  id: string;
  /** Name on screen. No real make. */
  name: string;
  /** Id in public/models/manifest.json. */
  model: string;
  mass: number;
  /** Wheel connection points on the body: front left, front right, rear left, rear right. Front is −z. */
  wheels: readonly Point[];
  wheelRadius: number;
  suspension: { rest: number; stiffness: number; compression: number; relaxation: number; maxForce: number };
  /** How well the tyres hold on dry asphalt: about the share of its weight the car can corner with. */
  grip: number;
  /** Newtons at low speed, over all driven wheels. */
  pull: number;
  /** Watts at the wheels: above power ÷ pull the pull falls with speed, which is what makes top gear feel long. */
  power: number;
  driven: 'front' | 'rear' | 'all';
  /** m/s. Not a cap: `Car` works out the air drag that leaves the car at exactly this speed on the level. */
  maxSpeed: number;
  maxReverse: number;
  /** Impulse per wheel and step at full pedal (N·s); times 240 = Newtons for the whole car. */
  brake: number;
  /** Share of the rear grip that is left with the handbrake pulled. */
  handbrakeGrip: number;
  /** Share of the rear grip that full throttle takes away in a turn (0 = never slides under power). */
  powerSlide: number;
  /** Share of the rear grip lost with the foot off the gas in a fast bend: the tail steps out (engine in the rear). */
  liftSlide?: number;
  /** Radians the tail may come out without the handbrake; there the car holds it. */
  slideLimit: number;
  /** Steering lock in radians at walking pace. */
  steerLock: number;
  /** Radians the drawn body rolls and dips at 1 g. */
  lean: { roll: number; pitch: number };
  /** Full scale of the speed dial. */
  scaleKmh: number;
  /** Point on the floor below the driver's hips, in the model's frame (origin on the ground between the wheels). */
  seat: Point;
  /** The view over the bonnet, same frame. */
  bonnet: Point;
  /** For everything that is not the size of a car. */
  frame?: Frame;
  /** Impulses per wheel and step (N·s) of the handbrake, of rolling along and of the engine without gas; default: CAR's. */
  brakes?: { hand: number; rolling: number; engine: number };
  /** Handbrake and gas together are only a brake: no burn-out, no turning on the spot. */
  noDonut?: boolean;
}

const kmh = (v: number): number => v / 3.6;

const estate: CarProfile = {
  id: 'estate',
  name: 'Kombi',
  model: 'car_player',
  mass: 1200,
  wheels: [
    { x: -0.8, y: -0.2, z: -1.3 },
    { x: 0.8, y: -0.2, z: -1.3 },
    { x: -0.8, y: -0.2, z: 1.3 },
    { x: 0.8, y: -0.2, z: 1.3 },
  ],
  wheelRadius: 0.35,
  suspension: { rest: 0.35, stiffness: 24, compression: 2.9, relaxation: 4.9, maxForce: 15000 },
  grip: 1.2,
  pull: 7400,
  power: 58_700,
  driven: 'all',
  maxSpeed: kmh(195),
  maxReverse: 6,
  brake: 45,
  handbrakeGrip: 0.3,
  powerSlide: 0.55,
  slideLimit: 0.26,
  steerLock: 0.75,
  lean: { roll: 0.085, pitch: 0.05 },
  scaleKmh: 220,
  // from the steering wheel (-0.41, 0.92, -0.39) and the figures' driving pose (wheel 0.64 above
  // and 0.36 ahead of that point, times the player figure's scale 0.94)
  seat: { x: -0.408, y: 0.316, z: -0.048 },
  bonnet: { x: 0, y: 1.3, z: -1 },
};

const sport: CarProfile = {
  id: 'sport',
  name: 'Sportwagen',
  model: 'car_sport',
  mass: 1350,
  wheels: [
    { x: -0.77, y: -0.2, z: -1.41 },
    { x: 0.77, y: -0.2, z: -1.41 },
    { x: -0.77, y: -0.2, z: 1.4 },
    { x: 0.77, y: -0.2, z: 1.4 },
  ],
  wheelRadius: 0.33,
  // short and stiff, tuned to stand at the same ride height as the estate's frame
  suspension: { rest: 0.342, stiffness: 34, compression: 4, relaxation: 5.8, maxForce: 20000 },
  grip: 1.55,
  pull: 10500,
  power: 103_000,
  driven: 'rear',
  maxSpeed: kmh(250),
  maxReverse: 7,
  brake: 66,
  handbrakeGrip: 0.36,
  powerSlide: 0.5,
  slideLimit: 0.45,
  steerLock: 0.6,
  lean: { roll: 0.04, pitch: 0.028 },
  scaleKmh: 280,
  seat: { x: -0.329, y: 0.25, z: 0.088 },
  bonnet: { x: 0, y: 1.2, z: -1 },
};

const hatch: CarProfile = {
  ...estate,
  id: 'hatch',
  name: 'Kleinwagen',
  model: 'car_hatch_a',
  mass: 900,
  wheels: [
    { x: -0.755, y: -0.2, z: -1.275 },
    { x: 0.755, y: -0.2, z: -1.275 },
    { x: -0.755, y: -0.2, z: 1.27 },
    { x: 0.755, y: -0.2, z: 1.27 },
  ],
  wheelRadius: 0.31,
  suspension: { rest: 0.384, stiffness: 26, compression: 3, relaxation: 5, maxForce: 12000 },
  grip: 1.1,
  pull: 3900,
  power: 33_500,
  driven: 'front',
  maxSpeed: kmh(155),
  brake: 30,
  handbrakeGrip: 0.22,
  powerSlide: 0,
  lean: { roll: 0.095, pitch: 0.055 },
  scaleKmh: 180,
  seat: { x: -0.367, y: 0.345, z: -0.179 },
  bonnet: { x: 0, y: 1.35, z: -1 },
};

const offroad: CarProfile = {
  ...estate,
  id: 'offroad',
  name: 'Geländewagen',
  model: 'car_suv_a',
  mass: 1900,
  wheels: [
    { x: -0.81, y: -0.2, z: -1.352 },
    { x: 0.81, y: -0.2, z: -1.352 },
    { x: -0.81, y: -0.2, z: 1.352 },
    { x: 0.81, y: -0.2, z: 1.352 },
  ],
  wheelRadius: 0.355,
  suspension: { rest: 0.368, stiffness: 20, compression: 2.7, relaxation: 4.6, maxForce: 24000 },
  grip: 1.15,
  pull: 9500,
  power: 121_500,
  maxSpeed: kmh(240),
  brake: 68,
  handbrakeGrip: 0.25,
  lean: { roll: 0.11, pitch: 0.065 },
  scaleKmh: 260,
  seat: { x: -0.357, y: 0.54, z: 0.038 },
  bonnet: { x: 0, y: 1.5, z: -1 },
};

/** Cars that can be driven. */
export const PROFILES = { estate, hatch, sport, offroad } as const;

export type ProfileId = keyof typeof PROFILES;

/** The profile by its id or by the id of its model; the ordinary car for anything unknown. */
export function profileFor(id: string | undefined | null): CarProfile {
  return Object.values(PROFILES).find((p) => p.id === id || p.model === id) ?? estate;
}
