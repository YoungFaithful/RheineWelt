// The vehicles of the street as the player drives them after taking one: the model stays the one he saw, only
// the driving values come from the player's nearest kind, a little different for each. Not for sale and not in the
// cheats' list (they are not in KINDS); `kindOf` knows them by their ids, and so does a saved game.
import * as THREE from 'three';
import type { Models } from '../core/models';
import { frameOf } from '../player/car';
import { PROFILES, type CarProfile } from '../player/profiles';
import { isPlain } from './palette';
import { MORE_PROFILES, frame, seatAt, wheels } from './profiles';
import type { VehicleView } from './view';

/** What one vehicle has of its own: kept with it in the save. */
export interface VehicleLook {
  /** Paint, sRGB hex. */
  colour?: string;
  /** Number of the plate in the picture (`PLATES` in src/player/parked.ts); without it the first. */
  plate?: number;
  /** The shell of the camping estate's roof tent (camper/); without it black. */
  tent?: 'black' | 'brown';
  /** What a bus shows. */
  line?: string;
  to?: string;
}

interface Row {
  id: string;
  name: string;
  /** File in the vehicle pack, when it is not called like the kind. */
  model?: string;
  base: CarProfile;
  mass: number;
  /** Against its base, per kilogramme. */
  pull: number;
  power: number;
  /** km/h. */
  top: number;
  radius: number;
  /** Half the track; the axles. */
  half: number;
  axles: [number, number];
  /** Wide and long. */
  size: [number, number];
  steeringWheel: [number, number, number];
  /** Metres the driver sits lower than his hands ask for, so that his head stays under the roof (tools/assets/vehicles/heads.mjs). */
  low?: number;
}

const { estate, hatch } = PROFILES;
const ROWS: readonly Row[] = [
  { id: 'car_small_a', name: 'Kleinwagen', base: hatch, mass: 950, pull: 0.92, power: 0.86, top: 145, radius: 0.285, half: 0.66, axles: [-1.172, 1.172], size: [1.59, 3.7], steeringWheel: [-0.32, 0.9, -0.45] },
  { id: 'car_small_b', name: 'Kleinwagen', base: hatch, mass: 850, pull: 0.88, power: 0.78, top: 140, radius: 0.285, half: 0.68, axles: [-1.151, 1.151], size: [1.63, 3.67], steeringWheel: [-0.322, 0.827, -0.323] },
  { id: 'car_hatch_b', name: 'Kompaktwagen', base: hatch, mass: 1200, pull: 1.05, power: 1.1, top: 170, radius: 0.316, half: 0.768, axles: [-1.298, 1.298], size: [1.84, 4.31], steeringWheel: [-0.338, 0.97, -0.3], low: 0.04 },
  { id: 'car_estate_a', name: 'Kombi', base: estate, mass: 1450, pull: 0.88, power: 0.88, top: 185, radius: 0.33, half: 0.79, axles: [-1.3, 1.3], size: [1.88, 4.46], steeringWheel: [-0.408, 0.898, -0.386] },
  { id: 'car_estate_box', name: 'Kombi mit Dachbox', base: estate, mass: 1500, pull: 0.85, power: 0.85, top: 175, radius: 0.33, half: 0.79, axles: [-1.3, 1.3], size: [1.88, 4.46], steeringWheel: [-0.408, 0.898, -0.386] },
  { id: 'car_estate_b', name: 'Langer Kombi', base: estate, mass: 1500, pull: 0.88, power: 0.92, top: 195, radius: 0.33, half: 0.775, axles: [-1.35, 1.35], size: [1.82, 4.79], steeringWheel: [-0.36, 0.97, -0.66], low: 0.085 },
  { id: 'taxi', name: 'Taxi', model: 'car_taxi', base: estate, mass: 1550, pull: 0.86, power: 0.84, top: 185, radius: 0.33, half: 0.775, axles: [-1.35, 1.35], size: [1.82, 4.79], steeringWheel: [-0.36, 0.97, -0.66], low: 0.085 },
  { id: 'streifenwagen', name: 'Streifenwagen', base: estate, mass: 1500, pull: 1.05, power: 1.15, top: 215, radius: 0.33, half: 0.79, axles: [-1.3, 1.3], size: [1.88, 4.46], steeringWheel: [-0.408, 0.898, -0.386] },
  { id: 'car_saloon_a', name: 'Limousine', base: estate, mass: 1450, pull: 0.95, power: 1.05, top: 210, radius: 0.325, half: 0.765, axles: [-1.41, 1.4], size: [1.84, 4.58], steeringWheel: [-0.329, 0.97, -0.25], low: 0.09 },
  { id: 'car_suv_b', name: 'Großer Geländewagen', base: PROFILES.offroad, mass: 2100, pull: 0.9, power: 0.85, top: 200, radius: 0.37, half: 0.743, axles: [-1.383, 1.383], size: [1.83, 4.69], steeringWheel: [-0.376, 1.19, -0.3] },
  { id: 'car_van_a', name: 'Kleinbus', base: MORE_PROFILES.van, mass: 1950, pull: 1.05, power: 1.05, top: 160, radius: 0.335, half: 0.796, axles: [-1.518, 1.518], size: [1.91, 4.93], steeringWheel: [-0.385, 1.17, -1] },
];

const kmh = (v: number): number => v / 3.6;

function profileOf(r: Row): CarProfile {
  const { base } = r;
  const heavy = r.mass / base.mass;
  const f = base.frame ? frame(r.mass, [r.size[0], 1.62, r.size[1] - 0.05], 0.32, 0.52) : { ...frameOf({ ...base, mass: r.mass }), half: { x: r.size[0] / 2 - 0.03, y: 0.4, z: r.size[1] / 2 - 0.15 } };
  const [x, y, z] = r.steeringWheel;
  return {
    ...base,
    id: r.id, name: r.name, model: r.model ?? r.id, mass: r.mass, wheelRadius: r.radius, frame: f,
    wheels: wheels(f, base.suspension, r.radius, r.half, ...r.axles),
    suspension: { ...base.suspension, maxForce: base.suspension.maxForce * Math.max(1, heavy) },
    pull: base.pull * heavy * r.pull, power: base.power * heavy * r.power, maxSpeed: kmh(r.top), brake: base.brake * heavy,
    ...(base.brakes && { brakes: { hand: base.brakes.hand * heavy, rolling: base.brakes.rolling * heavy, engine: base.brakes.engine * heavy } }),
    seat: seatAt(x, y - (r.low ?? 0), z), bonnet: { x: 0, y: y + 0.4, z: z - 0.5 },
  };
}

export const STREET_PROFILES: Readonly<Record<string, CarProfile>> = Object.fromEntries(ROWS.map((r) => [r.id, profileOf(r)]));

/** The solo bus of 12 m: one stiff body on two axles. */
const longBus = MORE_PROFILES.bus;
const solo = frame(11_800, [2.5, 2.72, 11.9], 0.38, 0.85);
export const SOLO_BUS: CarProfile = {
  ...longBus, id: 'bus_12m', name: 'Linienbus', model: 'bus_12m', mass: 11_800, frame: solo,
  wheels: wheels(solo, longBus.suspension, longBus.wheelRadius, 1.06, -3.3, 2.6),
  seat: seatAt(-0.68, 1.36, -5.21), bonnet: { x: 0, y: 1.9, z: -6.1 },
};

const COLUMNS = 2;
const LINES = 8;

/** Paint and plate of this one vehicle; its shapes and the textures stay shared. */
export function wear(view: VehicleView, look: VehicleLook): void {
  view.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const was = mesh.material as THREE.MeshStandardMaterial;
    if (was.name === 'paint' && look.colour) {
      const m = was.clone();
      // the shades of the file stay, as on the street (src/traffic/view.ts); a paint shop may change it again
      m.userData = { ...was.userData, ownPaint: true };
      m.color.set(look.colour);
      if (isPlain(look.colour)) m.metalness = 0;
      mesh.material = m;
    } else if (was.name === 'plate' && was.map && look.plate !== undefined) {
      const m = was.clone();
      m.map = was.map.clone();
      // every file shows a number of its own: from that one to this one
      const uv = mesh.geometry.getAttribute('uv');
      let [u, v] = [0, 0];
      for (let i = 0; i < uv.count; i++) [u, v] = [u + uv.getX(i) / uv.count, v + uv.getY(i) / uv.count];
      m.map.offset.set(((look.plate % COLUMNS) - Math.floor(u * COLUMNS)) / COLUMNS, (Math.floor(look.plate / COLUMNS) - Math.floor(v * LINES)) / LINES);
      mesh.material = m;
    }
  });
}

/** A model from the vehicle pack that gets its own look as soon as it is there. */
export function streetView(models: Models, p: CarProfile, colour: string, dress?: (view: VehicleView) => ((car: { beacon: boolean }, dt: number) => void) | void): VehicleView {
  const view = models.vehicle(p.model, colour, p.wheelRadius) as VehicleView;
  const lamp = view.setLamp.bind(view);
  // the sign on the roof goes with the lights
  view.setLamp = (name, level) => {
    lamp(name, level);
    if (name === 'tail') lamp('roof', level > 0 ? 1 : 0);
  };
  let done = false;
  let each: ((car: { beacon: boolean }, dt: number) => void) | void;
  view.animate = (car, dt) => {
    if (!done && view.fromFile) {
      done = true;
      each = dress?.(view);
      wear(view, { colour, ...car.look });
    }
    each?.(car, dt);
  };
  return view;
}
