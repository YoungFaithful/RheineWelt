// The numbers of everything that is not a car: size, weight, pull, top speed. Same meaning as in
// src/player/profiles.ts, because all of it drives (floats, flies) by the same `Car`.
import type { CarProfile, Frame, Point } from '../player/profiles';

const kmh = (v: number): number => v / 3.6;
const G = 9.81;

/** Body box `size` [wide, high, long] standing `clear` metres above the ground, centre of mass `com` above it. */
export function frame(mass: number, size: readonly [number, number, number], clear: number, com: number, spin = 1): Frame {
  const [w, h, l] = size;
  const rideHeight = clear + h / 2;
  const k = (mass / 12) * spin;
  return { half: { x: w / 2, y: h / 2, z: l / 2 }, rideHeight, comY: com - rideHeight, inertia: { x: k * (h * h + l * l), y: k * (w * w + l * l), z: k * (w * w + h * h) } };
}

type Suspension = CarProfile['suspension'];
/** Wheel connection points so that the wheels of radius `r` just touch the ground when the body stands level at its ride height. */
export function wheels(f: Frame, s: Suspension, r: number, half: number, front: number, rear: number): Point[] {
  const onFront = f.comZ === undefined ? 0.5 : (rear - f.comZ) / (rear - front);
  return [front, front, rear, rear].map((z, i) => ({ x: i % 2 ? half : -half, y: r + s.rest - (G * (i < 2 ? onFront : 1 - onFront)) / (2 * s.stiffness) - f.rideHeight, z }));
}

const HIP_TO_WHEEL = { y: 0.604, z: 0.342 };
/** Seat of a driver whose steering wheel is there (the figures' driving pose). */
export const seatAt = (x: number, y: number, z: number): Point => ({ x, y: y - HIP_TO_WHEEL.y, z: z + HIP_TO_WHEEL.z });

// ------------------------------------------------------------------ two wheels
// Four rays in a narrow strip carry a two-wheeler; `TwoWheeler` keeps it upright and leans what is drawn.
const STRIP = 0.17;

interface TwoWheelNumbers {
  id: string;
  name: string;
  /** With the rider. */
  mass: number;
  radius: number;
  axles: [number, number];
  height: number;
  grip: number;
  pull: number;
  power: number;
  top: number;
  brake: number;
  brakes: { hand: number; rolling: number; engine: number };
  scaleKmh: number;
  rear: number;
  stiffness?: number;
}

function twoWheeler(n: TwoWheelNumbers): CarProfile {
  const suspension = { rest: 0.22, stiffness: n.stiffness ?? 45, compression: 5, relaxation: 7, maxForce: n.mass * 60 };
  const long = n.axles[1] - n.axles[0];
  const f = frame(n.mass, [0.4, n.height - 0.32, long + n.radius], 0.32, 0.3, 1.6);
  return {
    id: n.id,
    name: n.name,
    model: n.id,
    mass: n.mass,
    wheels: wheels(f, suspension, n.radius, STRIP, n.axles[0], n.axles[1]),
    wheelRadius: n.radius,
    suspension,
    grip: n.grip,
    pull: n.pull,
    power: n.power,
    driven: 'rear',
    maxSpeed: kmh(n.top),
    maxReverse: 0.9,
    brake: n.brake,
    handbrakeGrip: n.rear,
    powerSlide: 0,
    slideLimit: 0.3,
    steerLock: 0.6,
    lean: { roll: 0, pitch: 0 },
    scaleKmh: n.scaleKmh,
    seat: { x: 0, y: 0, z: 0 },
    bonnet: { x: 0, y: 1.5, z: -0.35 },
    frame: f,
    brakes: n.brakes,
    noDonut: true,
  };
}

/** What a rider gives, in watts at the wheel; the profile's `power` is the sprint. */
export const LEGS = { cruise: 145, sprint: 480, secondsOfSprint: 14, secondsToRecover: 28 };

const bicycle = twoWheeler({ id: 'bicycle', name: 'Fahrrad', mass: 88, radius: 0.31, axles: [-0.504, 0.477], height: 1.5, grip: 0.95, pull: 215, power: LEGS.sprint, top: 38, brake: 1.9, brakes: { hand: 3, rolling: 0.012, engine: 0.02 }, scaleKmh: 60, rear: 0.4 });
const bmx = twoWheeler({ id: 'bmx', name: 'BMX', mass: 82, radius: 0.255, axles: [-0.47, 0.48], height: 1.35, grip: 1, pull: 240, power: LEGS.sprint, top: 33, brake: 1.9, brakes: { hand: 3, rolling: 0.014, engine: 0.02 }, scaleKmh: 60, rear: 0.35 });
const moped = twoWheeler({ id: 'moped', name: 'Moped', mass: 150, radius: 0.28, axles: [-0.6, 0.57], height: 1.5, grip: 1, pull: 330, power: 2_600, top: 45, brake: 3.6, brakes: { hand: 5, rolling: 0.08, engine: 0.45 }, scaleKmh: 80, rear: 0.4 });
const mopedTuned: CarProfile = { ...moped, id: 'moped_tuned', name: 'Moped, frisiert', pull: 430, power: 6_000, maxSpeed: kmh(70) };
const motorbike = twoWheeler({ id: 'motorbike', name: 'Motorrad', mass: 265, radius: 0.31, axles: [-0.72, 0.7], height: 1.55, grip: 1.15, pull: 2_150, power: 27_000, top: 165, brake: 9, brakes: { hand: 11, rolling: 0.15, engine: 1.1 }, scaleKmh: 200, rear: 0.35 });

// ------------------------------------------------------------------ van, lorries, bus
interface HeavyNumbers {
  id: string;
  name: string;
  model?: string;
  mass: number;
  /** Wide, high (without the gap below), long. */
  size: [number, number, number];
  clear: number;
  com: number;
  radius: number;
  track: number;
  axles: [number, number];
  suspension: Suspension;
  grip: number;
  pull: number;
  power: number;
  top: number;
  /** m/s² at full pedal. */
  stops: number;
  lock: number;
  lean: { roll: number; pitch: number };
  scaleKmh: number;
  steeringWheel: [number, number, number];
  bonnet: Point;
  driven?: 'front' | 'rear';
}

function heavy(n: HeavyNumbers): CarProfile {
  const f = frame(n.mass, n.size, n.clear, n.com);
  const k = n.mass / 1200;
  return {
    id: n.id,
    name: n.name,
    model: n.model ?? n.id,
    mass: n.mass,
    wheels: wheels(f, n.suspension, n.radius, n.track / 2, n.axles[0], n.axles[1]),
    wheelRadius: n.radius,
    suspension: n.suspension,
    grip: n.grip,
    pull: n.pull,
    power: n.power,
    driven: n.driven ?? 'rear',
    maxSpeed: kmh(n.top),
    maxReverse: 4,
    brake: (n.mass * n.stops) / 240,
    handbrakeGrip: 0.45,
    powerSlide: 0,
    slideLimit: 0.2,
    steerLock: n.lock,
    lean: n.lean,
    scaleKmh: n.scaleKmh,
    seat: seatAt(...n.steeringWheel),
    bonnet: n.bonnet,
    frame: f,
    brakes: { hand: 70 * k, rolling: 1.1 * k, engine: 2 * k },
    noDonut: true,
  };
}

const van = heavy({
  id: 'van', name: 'Lieferwagen', model: 'van_delivery', mass: 2300, size: [1.92, 1.75, 5.05], clear: 0.32, com: 0.55, radius: 0.34, track: 1.61, axles: [-1.566, 1.566],
  suspension: { rest: 0.36, stiffness: 22, compression: 2.8, relaxation: 4.7, maxForce: 30_000 },
  grip: 1, pull: 7_600, power: 74_000, top: 150, stops: 8, lock: 0.66, lean: { roll: 0.12, pitch: 0.06 }, scaleKmh: 180, steeringWheel: [-0.385, 1.26, -1.0], bonnet: { x: 0, y: 1.65, z: -1.5 }, driven: 'front',
});
/** 3.9 t with its box: soft, heavy in the nose, no racer. In no list (src/vehicles/kinds.ts, STREET_KINDS). */
export const RETTUNGSWAGEN = heavy({
  id: 'rettungswagen', name: 'Rettungswagen', mass: 3900, size: [2.16, 2.4, 6.3], clear: 0.42, com: 0.78, radius: 0.34, track: 1.66, axles: [-2.3, 1.3],
  suspension: { rest: 0.38, stiffness: 18, compression: 2.3, relaxation: 3.9, maxForce: 50_000 },
  grip: 0.95, pull: 11_500, power: 122_000, top: 140, stops: 7.5, lock: 0.7, lean: { roll: 0.15, pitch: 0.07 }, scaleKmh: 160, steeringWheel: [-0.42, 1.44, -1.78], bonnet: { x: 0, y: 1.85, z: -2.35 },
});
const TRUCK_SPRINGS: Suspension = { rest: 0.42, stiffness: 20, compression: 2.8, relaxation: 4.4, maxForce: 110_000 };
const lorry = heavy({
  id: 'lorry', name: 'Laster 7,5 t', mass: 7000, size: [2.4, 2.85, 7.5], clear: 0.5, com: 0.85, radius: 0.42, track: 1.95, axles: [-2.35, 1.75],
  suspension: TRUCK_SPRINGS, grip: 0.85, pull: 17_500, power: 118_000, top: 100, stops: 5.4, lock: 0.72, lean: { roll: 0.13, pitch: 0.05 }, scaleKmh: 120, steeringWheel: [-0.6, 1.88, -3.02], bonnet: { x: 0, y: 2.15, z: -3.85 },
});
const tipper = heavy({
  id: 'tipper', name: 'Kipper', mass: 11_000, size: [2.45, 2.4, 6.6], clear: 0.55, com: 0.85, radius: 0.48, track: 2, axles: [-1.95, 1.65],
  suspension: TRUCK_SPRINGS, grip: 0.82, pull: 28_000, power: 165_000, top: 90, stops: 5, lock: 0.7, lean: { roll: 0.1, pitch: 0.045 }, scaleKmh: 120, steeringWheel: [-0.6, 1.98, -2.52], bonnet: { x: 0, y: 2.25, z: -3.4 },
});
/** Only the front part; the rear part hangs on it (bus.ts). */
const bus = heavy({
  id: 'bus', name: 'Gelenkbus', mass: 11_500, size: [2.5, 2.72, 10.4], clear: 0.38, com: 0.85, radius: 0.478, track: 2.12, axles: [-2.55, 3.35],
  suspension: { ...TRUCK_SPRINGS, rest: 0.4 }, grip: 0.85, pull: 30_000, power: 190_000, top: 85, stops: 4.6, lock: 0.85, lean: { roll: 0.09, pitch: 0.03 }, scaleKmh: 120, steeringWheel: [-0.68, 1.36, -4.42], bonnet: { x: 0, y: 1.9, z: -5.3 },
});

// ------------------------------------------------------------------ on water: four frictionless supports carry the hull
function hull(id: string, name: string, mass: number, size: [number, number, number], sits: number, pull: number, power: number, top: number, scaleKmh: number, eye: Point): CarProfile {
  const f = frame(mass, size, 0.08, 0.2, 1.5);
  const suspension = { rest: 0.45, stiffness: 14, compression: 2.2, relaxation: 2.6, maxForce: mass * 40 };
  return {
    id, name, model: id, mass, wheels: wheels(f, suspension, 0.05, size[0] * 0.4, -size[2] * 0.38, size[2] * 0.38), wheelRadius: 0.05, suspension,
    grip: 0, pull, power, driven: 'all', maxSpeed: kmh(top), maxReverse: 1.2, brake: 0, handbrakeGrip: 1, powerSlide: 0, slideLimit: 1, steerLock: 0.5,
    lean: { roll: 0, pitch: 0 }, scaleKmh, seat: { x: 0, y: sits, z: 0 }, bonnet: eye, frame: f, noDonut: true,
  };
}
const rowboat = hull('rowboat', 'Ruderboot', 170, [1.35, 0.42, 4.1], 0.1, 95, 200, 6.5, 20, { x: 0, y: 1.1, z: 0.2 });
const motorboat = hull('motorboat', 'Motorboot', 430, [1.75, 0.6, 4.9], 0.1, 1_000, 9_500, 34, 60, { x: 0, y: 1.35, z: 0.2 });

// ------------------------------------------------------------------ in the air
const heliFrame = frame(1050, [1.4, 1.5, 3.6], 0.42, 0.75, 1.3);
const heliSkids = { rest: 0.4, stiffness: 26, compression: 5, relaxation: 6, maxForce: 60_000 };
const helicopter: CarProfile = {
  id: 'helicopter', name: 'Hubschrauber', model: 'helicopter', mass: 1050, wheels: wheels(heliFrame, heliSkids, 0.06, 1.0, -1.15, 1.35), wheelRadius: 0.06, suspension: heliSkids,
  grip: 1.1, pull: 0, power: 1, driven: 'all', maxSpeed: kmh(190), maxReverse: 10, brake: 40, handbrakeGrip: 1, powerSlide: 0, slideLimit: 1, steerLock: 0,
  lean: { roll: 0, pitch: 0 }, scaleKmh: 240, seat: seatAt(-0.33, 1.2, -1.18), bonnet: { x: 0, y: 1.5, z: -1.35 }, frame: heliFrame, noDonut: true,
};

const planeFrame = frame(900, [1.1, 0.95, 5.2], 0.6, 0.8, 1.2);
const planeLegs = { rest: 0.4, stiffness: 24, compression: 4, relaxation: 5, maxForce: 60_000 };
const plane: CarProfile = {
  id: 'plane', name: 'Flugzeug', model: 'plane', mass: 900, wheels: wheels(planeFrame, planeLegs, 0.2, 1.08, -1.75, 0.95), wheelRadius: 0.2, suspension: planeLegs,
  grip: 1, pull: 0, power: 1, driven: 'all', maxSpeed: kmh(230), maxReverse: 2, brake: 40, handbrakeGrip: 1, powerSlide: 0, slideLimit: 1, steerLock: 0.55,
  lean: { roll: 0, pitch: 0 }, scaleKmh: 280, seat: seatAt(-0.25, 1.2, -0.88), bonnet: { x: 0, y: 1.72, z: -0.75 }, frame: planeFrame, noDonut: true,
};

export const MORE_PROFILES = { bicycle, bmx, moped, moped_tuned: mopedTuned, motorbike, van, lorry, tipper, bus, rowboat, motorboat, helicopter, plane } as const;
export type MoreId = keyof typeof MORE_PROFILES;
