// The plain list of every kind of vehicle the player can use, cars included: id, name, how to make it, how to draw
// it, doors, camera, sounds. `player.swapCar(id, spot)` puts one into the world; nothing else needs to know what kind it is.
import type { Models } from '../core/models';
import { vehicleName } from '../core/names';
import { isOn } from '../core/switches';
import type { PadContext } from '../core/controller';
import type { Bounds, GroundAt } from '../core/types';
import { Car } from '../player/car';
import type { Physics } from '../player/physics';
import { PROFILES, type CarProfile } from '../player/profiles';
import { Boat } from './boat';
import { CAMPER_PROFILE, camperView, solid } from './camper';
import { CAR_PROFILES } from './car-profiles';
import { Helicopter } from './helicopter';
import { Plane } from './air/plane';
import { planeView } from './models/plane';
import { gtTrackView, saloon80sView, saloonDieselView, suvTurboView } from './models/cars';
import { coupeBiturboView, coupeSixView, coupeV6View, hatchTurboView, miniRetroView, muscleV8View, rallyAwdView, roadsterView, saloonV8View, wedgeV10View, hatch2000View } from './models/cars-2005';
import { saloon1997View } from './models/saloon-1997';
import { flatTwelveView, gtSixtiesView, protoSilverView } from './models/racers';
import { AIR, Racer, type Air } from './racer';
import { helicopterView } from './models/helicopter';
import { motorboatView, rowboatView } from './models/boats';
import { busView, lorryView, soloBusView, tipperView } from './models/heavy';
import { policeView } from './models/police';
import { ambulanceView } from './models/ambulance';
import { bicycleView, bmxView, mopedView, motorbikeView } from './models/two-wheels';
import { MORE_PROFILES, RETTUNGSWAGEN } from './profiles';
import { STREET_PROFILES, SOLO_BUS, streetView } from './street';
import { ArticulatedBus, Tipper } from './truck';
import { TwoWheeler, type TwoWheelTraits } from './two-wheeler';
import type { HornId } from './horns';
import type { VehicleView } from './view';
import { Water } from './water';

/** What a new vehicle needs to know of the world. */
export interface VehicleWorld {
  physics: Physics;
  groundAt: GroundAt;
  water: () => Water;
  bounds: () => Bounds;
  /** Is there a square of the world at this place? Asked by what flies. */
  builtAt?: (x: number, z: number) => boolean;
}

/** Names of sounds in the world sound pack (public/audio/world/manifest.json); whoever plays them reads this. */
export interface VehicleSounds {
  /** Family: `{engine}_idle`, `_low`, `_mid`, `_high`, `_start`, `_stop` (some have no `_start`/`_stop`). */
  engine?: 'engine_small_petrol' | 'engine_large_petrol' | 'engine_diesel_van' | 'engine_moped' | 'engine_motorbike' | 'engine_bus';
  /** One loop instead of a family; its pace follows the work done. */
  loop?: 'helicopter_loop' | 'propeller_loop' | 'bicycle_chain' | 'boat_rowing';
  /** While rolling or gliding without work. */
  idle?: 'bicycle_freewheel' | 'boat_hull_water';
  /** By class: src/vehicles/horns.ts; the moped's buzzer and the bell are recordings. */
  horn?: HornId | 'horn_moped' | 'bicycle_bell_1';
  /** Faster and thinner than recorded: factor on the playback rate (the tuned moped). */
  pitch?: number;
  /** Level of a turbo's whistle over the engine; made by src/audio/world itself. */
  whistle?: number;
}

export type VehicleGroup = 'car' | 'cycle' | 'motorbike' | 'heavy' | 'boat' | 'air';

/** In the vehicle's frame, on the ground: x to the right, z to the back. */
export interface DoorPoint {
  x: number;
  z: number;
}

export interface VehicleKind {
  id: string;
  /** German, for menus and prompts; all names follow the names switch (src/core/names.ts). */
  readonly name: string;
  /** Invented. */
  maker: string;
  group: VehicleGroup;
  profile: CarProfile;
  scaleKmh: number;
  /** Where one gets on, and how near one must be. */
  enter: readonly DoorPoint[];
  reach: number;
  /** Where one gets off; the first free one counts. */
  exit: readonly DoorPoint[];
  /** Distances of the camera; 0 = the driver's view. `eye` = metres above the body's middle it looks at. */
  camera: { views: readonly number[]; eye: number };
  /** Part of the controller's layout that counts. */
  pad: PadContext;
  /** One line of help: {action} marks are drawn as keys or buttons. */
  help: string;
  /** Has a car radio. */
  radio: boolean;
  /** The real clear height it needs, metres. */
  height: number;
  sounds: VehicleSounds;
  make(w: VehicleWorld, x: number, z: number, heading: number): Car;
  view(models: Models): VehicleView;
}

type Base = Pick<VehicleKind, 'maker' | 'group' | 'help' | 'sounds' | 'height'> & Partial<VehicleKind>;

const plain = (profile: CarProfile) => (w: VehicleWorld, x: number, z: number, heading: number): Car => new Car(w.physics, w.groundAt, x, z, heading, profile);

/** Doors from the size: the driver's on the left, then round the vehicle. */
/** The real names, from a file that may be missing. Written out like this, a build with invented names does not contain them; the tests see them. */
const REAL_NAMES: Readonly<Record<string, string>> =
  import.meta.env.VITE_NAMES === 'real' || import.meta.env.MODE === 'test'
    ? (Object.values(import.meta.glob<Readonly<Record<string, string>>>('./real-names.private.ts', { eager: true, import: 'REAL_NAMES' }))[0] ?? {})
    : {};

function kind(profile: CarProfile, b: Base): VehicleKind {
  const half = profile.frame?.half ?? { x: 0.9, y: 0.4, z: 2 };
  const door = Math.max(-half.z + 0.7, Math.min(half.z - 0.7, profile.seat.z));
  const side = half.x + 1;
  const exit = [{ x: -side, z: door }, { x: side, z: door }, { x: -side, z: door + 1.5 }, { x: side, z: door + 1.5 }, { x: 0, z: half.z + 1.2 }, { x: 0, z: -half.z - 1.2 }, { x: -side - 1.1, z: door }, { x: side + 1.1, z: door }];
  const k: VehicleKind = {
    id: profile.id, name: profile.name, profile, scaleKmh: profile.scaleKmh, enter: [{ x: -side + 0.3, z: door }, { x: side - 0.3, z: door }], reach: 2, exit,
    camera: { views: [6, 8.5, 12.5, 0], eye: 0.9 }, pad: 'car', radio: b.group === 'car' || b.group === 'heavy',
    make: plain(profile), view: (models) => models.vehicle(profile.model, 0xc8402f, profile.wheelRadius), ...b,
  };
  return Object.defineProperty(k, 'name', { enumerable: true, get: () => vehicleName(profile.id, profile.name, REAL_NAMES[profile.id]) });
}

/** The cars: doors and reach as they always were. */
const car = (profile: CarProfile, maker: string, engine: VehicleSounds['engine'], height: number, more: Partial<VehicleKind> = {}): VehicleKind =>
  kind(profile, {
    maker, group: 'car', height, sounds: { engine, horn: 'horn_twin' }, enter: [{ x: 0, z: 0 }], reach: 3.6,
    exit: [{ x: -1.9, z: 0 }, { x: 1.9, z: 0 }, { x: 0, z: 3.2 }, { x: 0, z: -3.2 }, { x: -3, z: 0 }, { x: 3, z: 0 }], help: '{accelerate} Gas · {brake} Bremse · {handbrake} Handbremse', ...more,
  });
/** The cars made in code. */
const coach = (profile: CarProfile, maker: string, height: number, sounds: VehicleSounds, view: VehicleKind['view']): VehicleKind => car(profile, maker, sounds.engine, height, { sounds: { horn: 'horn_twin', ...sounds }, view });

/** A car the air presses onto the road. */
const racer = (profile: CarProfile, air: Air) => (w: VehicleWorld, x: number, z: number, heading: number): Car => {
  const c = new Racer(w.physics, w.groundAt, x, z, heading, profile);
  c.air = air;
  return c;
};

const cycle = (traits: TwoWheelTraits, profile: CarProfile) => (w: VehicleWorld, x: number, z: number, heading: number): Car => {
  const c = new TwoWheeler(w.physics, w.groundAt, x, z, heading, profile);
  c.traits = traits;
  return c;
};
const two = (profile: CarProfile, traits: TwoWheelTraits, b: Base): VehicleKind =>
  kind(profile, {
    enter: [{ x: 0, z: 0 }], reach: 2.2, exit: [{ x: -0.85, z: 0.1 }, { x: 0.85, z: 0.1 }, { x: 0, z: 1.7 }, { x: 0, z: -1.7 }, { x: -1.6, z: 0 }, { x: 1.6, z: 0 }],
    camera: { views: [3.8, 5.2, 8, 0], eye: 0.55 }, pad: 'cycle', radio: false, make: cycle(traits, profile), ...b,
  });
const boat = (profile: CarProfile, oars: boolean, b: Base): VehicleKind =>
  kind(profile, {
    enter: [{ x: 0, z: 0 }], reach: 4.8, exit: [], camera: { views: [5.5, 8, 13, 0], eye: 0.9 }, radio: false, pad: 'cycle', ...b,
    make: (w, x, z, heading) => {
      const c = new Boat(w.physics, w.groundAt, x, z, heading, profile);
      c.traits = { oars };
      c.water = w.water();
      c.placeUpright(x, z, heading);
      const p = c.position();
      c.safe = { x: p.x, z: p.z, heading };
      c.recoveries = 0;
      return c;
    },
  });

const M = MORE_PROFILES;
const PEDAL_HELP = '{accelerate} treten · {sprint} halten: Sprint, tippen: Hüpfer · {handbrake} Rücktritt';
const ENGINE_HELP = '{accelerate} Gas · {brake} Bremse · {handbrake} Hinterrad blockieren';
const HEAVY_HELP = '{accelerate} Gas · {brake} Bremse · {handbrake} Handbremse';

/** The estate with the roof tent, its shut box solid from the start. */
function camper(): VehicleKind {
  return car(CAMPER_PROFILE, 'Karo', 'engine_large_petrol', 1.78, {
    view: camperView,
    make: (w, x, z, heading) => {
      const c = new Car(w.physics, w.groundAt, x, z, heading, CAMPER_PROFILE);
      solid(c, false);
      return c;
    },
  });
}

const LIST: readonly VehicleKind[] = [
  car(PROFILES.estate, 'Karo', 'engine_large_petrol', 1.5),
  car(PROFILES.hatch, 'Karo', 'engine_small_petrol', 1.45, { view: (models) => streetView(models, PROFILES.hatch, '#c8402f') }),
  ...(isOn('camperTent') ? [camper()] : []),
  car(PROFILES.sport, 'Falkner', 'engine_large_petrol', 1.4, { sounds: { engine: 'engine_large_petrol', horn: 'horn_sharp' } }),
  car(PROFILES.offroad, 'Grimbart', 'engine_large_petrol', 1.8, { sounds: { engine: 'engine_large_petrol', horn: 'horn_full' }, view: (models) => streetView(models, PROFILES.offroad, '#c8402f') }),
  coach(CAR_PROFILES.suv_turbo, 'Falkner', 1.82, { engine: 'engine_large_petrol', pitch: 0.86, horn: 'horn_deep' }, () => suvTurboView()),
  coach(CAR_PROFILES.gt_track, 'Falkner', 1.28, { engine: 'engine_large_petrol', pitch: 1.28, horn: 'horn_sharp' }, () => gtTrackView()),
  coach(CAR_PROFILES.saloon_80s, 'Ammer', 1.38, { engine: 'engine_small_petrol', pitch: 1.05 }, () => saloon80sView()),
  coach(CAR_PROFILES.saloon_diesel, 'Filder', 1.44, { engine: 'engine_diesel_van', pitch: 0.92, horn: 'horn_full' }, () => saloonDieselView()),
  coach(CAR_PROFILES.mini_retro, 'Winkel', 1.41, { engine: 'engine_small_petrol', pitch: 1.18, horn: 'horn_thin' }, () => miniRetroView()),
  coach(CAR_PROFILES.hatch_turbo, 'Karo', 1.48, { engine: 'engine_small_petrol', pitch: 1.08 }, () => hatchTurboView()),
  coach(CAR_PROFILES.roadster, 'Hoshiro', 1.19, { engine: 'engine_small_petrol', pitch: 1.24, horn: 'horn_thin' }, () => roadsterView()),
  coach(CAR_PROFILES.rally_awd, 'Kazemori', 1.45, { engine: 'engine_small_petrol', pitch: 0.86 }, () => rallyAwdView()),
  coach(CAR_PROFILES.coupe_v6, 'Tanuka', 1.32, { engine: 'engine_large_petrol', pitch: 1.1, horn: 'horn_sharp' }, () => coupeV6View()),
  coach(CAR_PROFILES.muscle_v8, 'Harlan', 1.39, { engine: 'engine_large_petrol', pitch: 0.76, horn: 'horn_chord' }, () => muscleV8View()),
  coach(CAR_PROFILES.coupe_six, 'Ammer', 1.37, { engine: 'engine_large_petrol', pitch: 1.18, horn: 'horn_sharp' }, () => coupeSixView()),
  coach(CAR_PROFILES.coupe_biturbo, 'Tanuka', 1.29, { engine: 'engine_large_petrol', pitch: 1.05, horn: 'horn_sharp' }, () => coupeBiturboView()),
  coach(CAR_PROFILES.saloon_v8, 'Filder', 1.46, { engine: 'engine_large_petrol', pitch: 0.84, horn: 'horn_full' }, () => saloonV8View()),
  coach(CAR_PROFILES.wedge_v10, 'Fulvani', 1.17, { engine: 'engine_large_petrol', pitch: 1.36, horn: 'horn_sharp' }, () => wedgeV10View()),
  coach(CAR_PROFILES.hatch_2000, 'Donau', 1.42, { engine: 'engine_small_petrol', pitch: 1 }, () => hatch2000View()),
  coach(CAR_PROFILES.saloon_1997, 'Donau', 1.43, { engine: 'engine_small_petrol', pitch: 0.92 }, () => saloon1997View()),
  Object.assign(coach(CAR_PROFILES.proto_silver, 'Donau', 1.12, { engine: 'engine_large_petrol', pitch: 1.62, whistle: 0.05, horn: 'horn_sharp' }, () => protoSilverView()), { make: racer(CAR_PROFILES.proto_silver, AIR.proto_silver) }),
  Object.assign(coach(CAR_PROFILES.flat_twelve, 'Falkner', 1.06, { engine: 'engine_large_petrol', pitch: 1.48, horn: 'horn_sharp' }, () => flatTwelveView()), { make: racer(CAR_PROFILES.flat_twelve, AIR.flat_twelve) }),
  Object.assign(coach(CAR_PROFILES.gt_sixties, 'Harlan', 1.1, { engine: 'engine_large_petrol', pitch: 0.68, horn: 'horn_chord' }, () => gtSixtiesView()), { make: racer(CAR_PROFILES.gt_sixties, AIR.gt_sixties) }),
  two(M.bicycle, { pedals: true, hop: 1.9, wheelie: 0 }, { maker: 'Rheinfalke', group: 'cycle', height: 1.8, help: PEDAL_HELP, sounds: { loop: 'bicycle_chain', idle: 'bicycle_freewheel', horn: 'bicycle_bell_1' }, view: bicycleView }),
  two(M.bmx, { pedals: true, hop: 3.3, wheelie: 0.5 }, { maker: 'Kröte', group: 'cycle', height: 1.7, help: PEDAL_HELP, sounds: { loop: 'bicycle_chain', idle: 'bicycle_freewheel', horn: 'bicycle_bell_1' }, view: bmxView }),
  two(M.moped, { pedals: false, hop: 0, wheelie: 0 }, { maker: 'Zwirbel', group: 'motorbike', height: 1.8, help: ENGINE_HELP, sounds: { engine: 'engine_moped', horn: 'horn_moped' }, view: () => mopedView(false) }),
  two(M.moped_tuned, { pedals: false, hop: 0, wheelie: 0.4 }, { maker: 'Zwirbel', group: 'motorbike', height: 1.8, help: ENGINE_HELP, sounds: { engine: 'engine_moped', horn: 'horn_moped', pitch: 1.25 }, view: () => mopedView(true) }),
  two(M.motorbike, { pedals: false, hop: 0, wheelie: 0.6 }, { maker: 'Donnerkeil', group: 'motorbike', height: 1.8, camera: { views: [4.4, 6.2, 9.5, 0], eye: 0.6 }, help: `${ENGINE_HELP} · {sprint} Vorderrad hoch`, sounds: { engine: 'engine_motorbike', horn: 'horn_single' }, view: motorbikeView }),
  kind(M.van, { maker: 'Karo', group: 'heavy', height: 2.08, help: HEAVY_HELP, camera: { views: [7, 9.5, 13.5, 0], eye: 1.3 }, sounds: { engine: 'engine_diesel_van', horn: 'horn_van' }, view: (models) => streetView(models, M.van, '#eeeeea') }),
  kind(M.lorry, { maker: 'Lademann', group: 'heavy', height: 3.35, help: HEAVY_HELP, camera: { views: [10, 13, 18, 0], eye: 1.4 }, sounds: { engine: 'engine_bus', horn: 'horn_air' }, view: lorryView }),
  kind(M.tipper, { maker: 'Lademann', group: 'heavy', pad: 'cycle', height: 2.78, help: `${HEAVY_HELP} · {sprint} im Stand halten: Mulde kippen`, camera: { views: [9.5, 12.5, 17, 0], eye: 1.4 }, sounds: { engine: 'engine_bus', horn: 'horn_air' }, make: (w, x, z, h) => new Tipper(w.physics, w.groundAt, x, z, h, M.tipper), view: tipperView }),
  kind(M.bus, { maker: 'Rheintakt', group: 'heavy', height: 3.1, help: HEAVY_HELP, camera: { views: [14, 19, 26, 0], eye: 1.6 }, sounds: { engine: 'engine_bus', horn: 'horn_coach' }, enter: [{ x: 1.7, z: -4.4 }, { x: -1.7, z: -4.4 }, { x: 1.7, z: 0.4 }], exit: [{ x: 2.2, z: -4.4 }, { x: 2.2, z: 0.4 }, { x: -2.2, z: -4.4 }, { x: -2.2, z: 0.4 }, { x: 0, z: -6.6 }], make: (w, x, z, h) => new ArticulatedBus(w.physics, w.groundAt, x, z, h, M.bus), view: busView }),
  boat(M.rowboat, true, { maker: 'Eigenbau', group: 'boat', height: 1.4, help: '{accelerate} rudern · {steer} drehen · {sprint} kräftig · {handbrake} bremsen', sounds: { loop: 'boat_rowing', idle: 'boat_hull_water' }, view: rowboatView }),
  boat(M.motorboat, false, { maker: 'Nixe', group: 'boat', height: 1.5, help: '{accelerate} Gas · {brake} zurück · {steer} lenken', sounds: { engine: 'engine_moped', idle: 'boat_hull_water', horn: 'horn_single', pitch: 0.7 }, view: motorboatView }),
  kind(M.helicopter, {
    maker: 'Quirl', group: 'air', height: 2.85, radio: false, pad: 'air', camera: { views: [11, 15, 22, 0], eye: 0.9 }, reach: 3.2,
    help: '{lift} steigen · {sink} sinken · {move} fliegen und drehen', sounds: { loop: 'helicopter_loop' },
    make: (w, x, z, h) => {
      const c = new Helicopter(w.physics, w.groundAt, x, z, h, M.helicopter);
      c.bounds = w.bounds;
      if (w.builtAt) c.builtAt = w.builtAt;
      c.addRotor();
      return c;
    },
    view: helicopterView,
  }),
  kind(M.plane, {
    maker: 'Lerche', group: 'air', height: 2.75, radio: false, pad: 'plane', camera: { views: [12, 16, 24, 0], eye: 1.1 }, reach: 3.2,
    help: '{accelerate} Gas, ab 90 km/h {lift} Nase hoch · {sink} Nase runter · {steer} Kurve · {brake} langsamer, am Boden bremsen', sounds: { loop: 'propeller_loop' },
    make: (w, x, z, h) => {
      const c = new Plane(w.physics, w.groundAt, x, z, h, M.plane);
      const inside = (px: number, pz: number): boolean => {
        const b = w.bounds();
        return px > b.x0 && px < b.x1 && pz > b.z0 && pz < b.z1;
      };
      c.builtAt = (px, pz) => inside(px, pz) && (w.builtAt?.(px, pz) ?? true);
      c.addWing();
      return c;
    },
    view: planeView,
  }),
];

export const KINDS: ReadonlyMap<string, VehicleKind> = new Map(LIST.map((k) => [k.id, k]));

const S = STREET_PROFILES;
const street = (id: string, maker: string, engine: VehicleSounds['engine'], height: number, colour: string, sounds: Partial<VehicleSounds> = {}): VehicleKind =>
  car(S[id]!, maker, engine, height, { sounds: { engine, horn: 'horn_twin', ...sounds }, view: (models) => (id === 'streifenwagen' ? policeView(models, S[id]!) : streetView(models, S[id]!, colour)) });
/** What only stands and drives in the street until somebody takes it (src/vehicles/street.ts): no menu, shop or cheat lists these. */
export const STREET_KINDS: ReadonlyMap<string, VehicleKind> = new Map([
  street('car_small_a', 'Winkel', 'engine_small_petrol', 1.5, '#8e9296', { pitch: 1.12, horn: 'horn_thin' }),
  street('car_small_b', 'Winkel', 'engine_small_petrol', 1.42, '#8e9296', { pitch: 1.16, horn: 'horn_thin' }),
  street('car_hatch_b', 'Karo', 'engine_small_petrol', 1.5, '#8e9296'),
  street('car_estate_a', 'Donau', 'engine_diesel_van', 1.75, '#8e9296', { pitch: 1.05 }),
  street('car_estate_box', 'Donau', 'engine_diesel_van', 1.76, '#8e9296', { pitch: 1.05 }),
  street('car_estate_b', 'Karo', 'engine_diesel_van', 1.52, '#8e9296', { pitch: 1.02 }),
  street('taxi', 'Karo', 'engine_diesel_van', 1.62, '#e6dbb9', { pitch: 0.96 }),
  street('streifenwagen', 'Donau', 'engine_large_petrol', 1.95, '#ffffff'),
  street('car_saloon_a', 'Ammer', 'engine_large_petrol', 1.46, '#8e9296', { horn: 'horn_full' }),
  street('car_suv_b', 'Grimbart', 'engine_diesel_van', 1.8, '#101113', { pitch: 0.9, horn: 'horn_full' }),
  kind(S['car_van_a']!, { maker: 'Karo', group: 'heavy', height: 1.98, help: HEAVY_HELP, camera: { views: [7, 9.5, 13.5, 0], eye: 1.3 }, sounds: { engine: 'engine_diesel_van', horn: 'horn_van' }, view: (models) => streetView(models, S['car_van_a']!, '#8e9296') }),
  kind(RETTUNGSWAGEN, { maker: 'Karo', group: 'heavy', height: 2.98, help: HEAVY_HELP, camera: { views: [8.5, 11, 15.5, 0], eye: 1.35 }, sounds: { engine: 'engine_diesel_van', horn: 'horn_van', pitch: 0.92 }, view: ambulanceView }),
  kind(SOLO_BUS, { maker: 'Rheintakt', group: 'heavy', height: 3.1, help: HEAVY_HELP, camera: { views: [13, 17, 24, 0], eye: 1.6 }, sounds: { engine: 'engine_bus', horn: 'horn_coach' }, enter: [{ x: 1.7, z: -4.5 }, { x: -1.7, z: -4.5 }, { x: 1.7, z: 0 }], exit: [{ x: 2.2, z: -4.5 }, { x: 2.2, z: 0 }, { x: -2.2, z: -4.5 }, { x: -2.2, z: 0 }, { x: 0, z: -7.4 }], view: soloBusView }),
].map((k) => [k.id, k]));

export const isKind = (id: string): boolean => KINDS.has(id) || STREET_KINDS.has(id);

/** By the kind's id or its model's; the ordinary car for anything unknown (an old save, a typing error). */
export function kindOf(id: string | null | undefined): VehicleKind {
  return KINDS.get(id ?? '') ?? STREET_KINDS.get(id ?? '') ?? LIST.find((k) => k.profile.model === id) ?? LIST[0]!;
}

/** For menus: every kind with its name, in the order of the list. */
export const vehicleList = (): { id: string; name: string; maker: string; group: VehicleGroup }[] => LIST.map(({ id, name, maker, group }) => ({ id, name, maker, group }));

/** A point of the vehicle's frame in the world. */
export function worldPoint(c: Car, d: DoorPoint): { x: number; z: number } {
  const p = c.position();
  const h = c.heading();
  return { x: p.x + Math.cos(h) * d.x + Math.sin(h) * d.z, z: p.z - Math.sin(h) * d.x + Math.cos(h) * d.z };
}

/** Metres from a person to the nearest door, less the reach: 0 or below = can get in. */
export function doorDistance(k: VehicleKind, c: Car, at: { x: number; y: number; z: number }): number {
  if (Math.abs(c.position().y - at.y) > 3) return Infinity;
  return Math.min(...k.enter.map((d) => {
    const p = worldPoint(c, d);
    return Math.hypot(p.x - at.x, p.z - at.z) - k.reach;
  }));
}

/** Where one can get off, best first. */
export function waysOut(k: VehicleKind, c: Car): { x: number; z: number }[] {
  return c instanceof Boat ? c.shore() : k.exit.map((d) => worldPoint(c, d));
}
