// What the world around the player sounds like, without any audio in it, so that it can be tested
// alone: which beds lie under everything, which single sounds fall into them and how often, for
// which weather, place, hour, season and speed. ambient.ts plays what these rules say.
import type { Season } from '../../world/weather/states';

/** Where the ears are: in the open, on something without a roof (bicycle, moped, boat), or inside a car. */
export type Seat = 'foot' | 'open' | 'closed';

/** The place, from places.ts. Distances in metres, `Infinity` = none near. */
export interface Place {
  /** 0 = open land, 1 = closed rows of houses. */
  built: number;
  /** 0..1: parks and gardens around; `forest` = under trees. */
  green: number;
  forest: number;
  river: number;
  pond: number;
  /** Nearest larger road, and motorway or trunk road. */
  road: number;
  motorway: number;
  tram: number;
  rail: number;
  church: number;
  school: number;
  playground: number;
}

export interface Scene extends Place {
  /** Hour the ears go by, 0..24 (`earHour`). */
  hour: number;
  season: Season;
  /** 0..1 as the weather has it; wind in m/s with gusts. */
  rain: number;
  snow: number;
  wet: number;
  puddles: number;
  snowCover: number;
  wind: number;
  /** Under a roof or a bridge. */
  roof: boolean;
  seat: Seat;
  /** m/s over ground. */
  speed: number;
}

export interface Bed {
  /** Family of the pack; one of its variants plays. */
  id: string;
  /** Gain on the recording as it lies in the pack (beds are stored at −30 LUFS). */
  gain: number;
  rate: number;
  /** Heard inside the car itself: not dulled by its doors. */
  inside: boolean;
}

export interface Shot {
  /** Family of the pack. */
  id: string;
  /** Mean pause in seconds; each one is drawn between half and one and a half of it. */
  every: number;
  /** Metres from the player: placed anywhere between. */
  near: number;
  far: number;
  /** Gain at 20 m, on the sound's own level. */
  gain: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** 0 at `a`, 1 at `b`, smooth between (also downwards, a > b). */
export const ramp = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const db = (v: number): number => 10 ** (v / 20);

/**
 * The clock of the weather runs through day and night, but the picture has its own light (day unless a
 * cheat asks for dusk or night). Birds in black night and owls in sunshine would both be
 * wrong, so the ears believe the picture and take from the clock what fits to it.
 */
export function earHour(clock: number, light: 'day' | 'dusk' | 'night'): number {
  if (light === 'night') return clock >= 22 || clock < 4.5 ? clock : 23;
  if (light === 'dusk') return clock >= 18 && clock < 21.5 ? clock : 20;
  return clock >= 5 && clock < 20 ? clock : 11;
}

const night = (h: number): number => (h >= 12 ? ramp(20.5, 22, h) : 1 - ramp(4.5, 5.5, h));

/** 0..1: how much the birds sing at this hour: loudest at dawn, a pause at noon, again in the evening, nothing at night. */
export function birdsong(hour: number, season: Season): number {
  const dawn = Math.exp(-(((hour - 6.3) / 1.4) ** 2));
  const evening = 0.35 * Math.exp(-(((hour - 18.5) / 1.6) ** 2));
  const day = 0.62;
  const share = season === 'spring' ? 1 : season === 'summer' ? 0.9 : season === 'winter' ? 0.85 : 0.7;
  return clamp01((day + 0.5 * dawn + evening) * share) * (1 - night(hour));
}

/** What rain and wind leave of the birds: a drizzle hushes them, heavy rain ends it. */
export const birdsInWeather = (rain: number, wind: number, snowCover: number): number => (1 - ramp(0.05, 0.5, rain)) * (1 - 0.6 * ramp(7, 14, wind)) * (1 - 0.35 * snowCover);

/** Share of the outside that gets through, and the frequency above which it is cut (Hz). */
export function muffle(s: Pick<Scene, 'seat' | 'speed'>): { gain: number; lowpass: number } {
  return s.seat === 'closed' ? { gain: 0.5, lowpass: 1500 } : { gain: 1, lowpass: 20000 };
}

/** Beds that are at most heard at once; the loudest stay. */
export const MOST_BEDS = 6;
/** All beds together at most: 13 dB over one recording, −17 LUFS. */
const MOST_GAIN = db(13);
const LEAST = 0.03;
/** Stored as loops (−22 LUFS), 8 dB louder than a bed at the same gain. */
const LOOPS = new Set(['wipers', 'playground_far']);

export function bedsFor(s: Scene): Bed[] {
  const beds: Bed[] = [];
  const add = (id: string, gain: number, rate = 1, inside = false): void => {
    if (gain > LEAST) beds.push({ id, gain, rate, inside });
  };
  const dark = night(s.hour);
  const trees = Math.max(s.forest, 0.6 * s.green);
  const roof = s.roof ? 0.4 : 1;
  // whoever moves fast hears his own ride, and the engine and the wind cover the quiet things anyway
  const calm = 1 / (1 + (s.speed / 16) ** 2);
  const hushed = 1 - 0.45 * ramp(0.2, 0.8, s.snowCover);

  // ---- rain: three strengths that hand over to each other, on leaves or on stone
  const pour = s.rain ** 0.55;
  if (s.rain > 0.02) {
    const heavy = ramp(0.55, 0.95, s.rain);
    const light = 1 - ramp(0.15, 0.45, s.rain);
    const middle = Math.max(0, 1 - heavy - light);
    const stone = Math.sqrt(1 - 0.75 * trees);
    add('bed_rain_light', db(9) * pour * Math.sqrt(light) * stone * roof);
    add('bed_rain_street', db(10) * pour * Math.sqrt(middle) * stone * roof);
    add('bed_rain_heavy', db(12) * pour * Math.sqrt(heavy) * Math.sqrt(1 - 0.35 * trees) * roof);
    add('bed_rain_trees', db(10) * pour * Math.sqrt(trees) * roof);
    if (s.seat === 'closed' && !s.roof) {
      add('bed_rain_car', db(6) * s.rain ** 0.7, 1, true);
      if (s.rain > 0.08) add('wipers', db(-13), 0.9 + 0.35 * ramp(0.4, 0.9, s.rain), true);
    }
  }
  // it goes on dripping from trees and gutters after the rain
  add('bed_drips', db(6) * ramp(0.25, 0.7, s.wet) * (1 - ramp(0.05, 0.3, s.rain)) * (1 - ramp(0.1, 0.4, s.snowCover)) * Math.max(trees, 0.6 * s.built) * calm);

  // ---- wind: the air itself, and what it does in the trees
  const blow = ramp(0.5, 11, s.wind) ** 0.7;
  const leaves = s.season === 'winter' ? 0.6 : 1;
  add('bed_wind_bare', db(7) * blow * (1 - 0.6 * trees * leaves) * (s.roof ? 0.6 : 1));
  add('bed_wind_leaves', db(7) * ramp(0.5, 9, s.wind) ** 0.7 * trees * leaves * (s.season === 'autumn' ? 1.25 : 1) * calm);
  // the wind of one's own speed: in the face on two wheels, round the pillars of a car
  if (s.seat === 'open') add('wind_rush', db(10) * Math.min(1.2, (s.speed / 28) ** 0.85), 0.75 + Math.min(0.7, s.speed / 60), true);
  else if (s.seat === 'closed') add('wind_rush', db(8) * Math.min(1.15, (s.speed / 50) ** 1.6), 0.6 + Math.min(0.5, s.speed / 110), true);
  else add('wind_rush', db(-3) * Math.min(1, s.speed / 28) ** 1.25, 0.8, true);

  // ---- birds, as one chorus; single ones are shots
  const birds = birdsong(s.hour, s.season) * birdsInWeather(s.rain, s.wind, s.snowCover) * calm;
  const choir = s.season === 'spring' ? 'bed_birds_spring' : s.season === 'summer' ? 'bed_birds_summer' : 'bed_birds_winter';
  add(choir, db(9) * birds * (0.3 + 0.7 * trees));
  if (s.season === 'spring' || s.season === 'summer') add('bed_sparrows', db(2) * birds * s.built * (1 - trees) * (s.hour < 10 ? 1 : 0.6));

  // ---- the town: a hum by how built-up it is, roads near and far
  const awake = 1 - 0.6 * dark;
  add('bed_town', db(4) * (0.15 + 0.85 * s.built) * awake * calm * hushed);
  add('bed_street', db(5) * (1 - ramp(15, 130, s.road)) * (1 - 0.8 * dark) * calm * hushed);
  add('bed_motorway', db(6) * (1 - ramp(120, 700, s.motorway)) * (1 - 0.35 * dark) * hushed);

  // ---- water, night and snow
  add('bed_river', db(6) * (1 - ramp(12, 90, s.river)) * calm);
  add('bed_pond', db(2) * (1 - ramp(6, 35, s.pond)) * calm);
  const still = (1 - ramp(0.05, 0.4, s.rain)) * calm;
  add('bed_night', db(2) * dark * still);
  if (s.season === 'summer') add('bed_crickets', db(3) * Math.max(dark, 0.4 * ramp(19, 21, s.hour)) * still * (0.25 + 0.75 * Math.max(trees, 1 - s.built)));
  add('bed_snow_air', db(2) * ramp(0.2, 0.7, s.snowCover) * calm);
  if (s.hour >= 10 && s.hour < 19 && s.rain < 0.05 && s.snowCover < 0.3) add('playground_far', db(-5) * (1 - ramp(25, 140, s.playground)) * (s.season === 'winter' ? 0.6 : 1) * calm);

  // as the ear gets them: what is outside a car comes through its doors
  const doors = muffle(s).gain;
  const loud = (b: Bed): number => b.gain * (LOOPS.has(b.id) ? db(8) : 1) * (b.inside ? 1 : doors);
  beds.sort((a, b) => loud(b) - loud(a));
  if (beds.length > MOST_BEDS) beds.length = MOST_BEDS;
  // storm, river and a motorbike together: the bus must keep room for thunder, engine and a crash
  let sum = 0;
  for (const b of beds) sum += loud(b) ** 2;
  const over = Math.sqrt(sum) / MOST_GAIN;
  if (over > 1) for (const b of beds) b.gain /= over;
  return beds;
}

export function shotsFor(s: Scene): Shot[] {
  const shots: Shot[] = [];
  const add = (id: string, every: number, near: number, far: number, gain: number): void => {
    if (every < 1200) shots.push({ id, every, near, far, gain });
  };
  if (s.speed > 14) return shots; // too fast to hear any of it
  const day = s.hour >= 6 && s.hour < 21;
  const trees = Math.max(s.forest, 0.7 * s.green);
  const dark = night(s.hour);

  // ---- birds
  const sings = birdsong(s.hour, s.season) * birdsInWeather(s.rain, s.wind, s.snowCover);
  if (sings > 0.05) {
    const often = 1 / (sings * (0.35 + 0.65 * trees));
    const warm = s.season === 'spring' || s.season === 'summer';
    add('robin', 9 * often, 10, 45, 1.6);
    add('great_tit', (s.season === 'autumn' ? 24 : 11) * often, 10, 50, 1.5);
    add('wren', (warm ? 20 : 34) * often, 8, 35, 1.3);
    add('sparrow', (16 * often) / (0.4 + 0.6 * s.built), 6, 30, 1.3);
    if (warm) {
      add('blackbird', 10 * often, 12, 60, 1.8);
      add('chaffinch', 17 * often, 12, 50, 1.6);
    }
    if (s.forest > 0.3 || s.green > 0.6) add('woodpecker', (s.season === 'spring' ? 45 : 100) * often, 40, 110, 3);
    add('crow', (warm ? 60 : 30) / (0.5 + 0.5 * sings), 30, 110, 3);
    add('jackdaw', 60 / (0.3 + 0.7 * s.built), 25, 80, 2.5);
    add('pigeon_coo', (warm ? 35 : 65) / (0.4 + 0.6 * Math.max(s.built, trees)), 12, 45, 1.6);
    if (s.season === 'summer' && s.hour > 17) add('swift', 25 / (0.2 + 0.8 * s.built), 25, 70, 2);
    if (s.season !== 'summer') add('geese', s.river < 900 ? 140 : 420, 60, 160, 5);
    if (s.river < 250) add('gull', 22, 30, 120, 3);
  }
  if (dark > 0.8 && s.rain < 0.3 && trees > 0.25) add('owl', 70 / trees, 30, 90, 3);

  // ---- thaw and rain that run off
  if (s.wet > 0.35 && s.rain < 0.12 && s.snowCover < 0.3 && s.seat !== 'closed') add('drip', 3.2 / (0.4 + 0.6 * Math.max(trees, s.built)), 2, 9, 0.6);

  // ---- people and town
  if (s.built > 0.12) {
    add('dog_far', (dark > 0.5 ? 260 : 75) / (0.3 + s.built), 50, 140, 4);
    if (day) add('dog_near', 190 / (0.3 + s.built), 25, 60, 1.6);
  }
  add('siren_far', 420 / (0.25 + s.built), 200, 400, 8);
  if (s.hour >= 6 && s.hour < 23) add('plane_far', 170, 300, 600, 6);
  if (s.tram < 260 && (s.hour >= 5 || s.hour < 0.5)) {
    add('tram_far', dark > 0.5 ? 150 : 70, Math.max(60, s.tram), Math.max(90, s.tram + 30), 1.6);
    add('tram_bell', dark > 0.5 ? 400 : 95, Math.max(60, s.tram), Math.max(90, s.tram + 30), 2.5);
  }
  if (s.rail < 500) add('train_pass', dark > 0.5 ? 240 : 120, Math.max(80, s.rail), Math.max(110, s.rail + 30), 3);
  if (s.river < 300) add('ship_horn', 320, 200, 500, 6);
  return shots;
}

// ---------------------------------------------------------------- single rules

/** Strokes of the church clock: the hour on the full hour; none between ten at night and six in the morning. */
export function strokes(hour: number): number {
  const h = Math.floor(hour) % 24;
  return h < 6 || h >= 22 ? 0 : h % 12 || 12;
}
/** Metres within which a church is heard. */
export const CHURCH_REACH = 650;

/** Gain of a bell at 20 m: near the tower it must not burst, streets away it still carries. */
export const bellGain = (distance: number): number => Math.min(8, 1.2 + distance / 40);

/** School bell between two moments of the clock (before, now), Monday to Friday is not asked: the game knows no weekdays. */
export const SCHOOL_BELLS = [8, 9.6, 9.95, 11.5, 13.1];
export const schoolBell = (before: number, now: number): boolean => now > before && now - before < 0.5 && SCHOOL_BELLS.some((t) => before < t && now >= t);

/** How loud a sound `d` metres away is beside 20 m, and what the air takes off its top (Hz). */
export function byDistance(d: number): { gain: number; lowpass: number } {
  return { gain: Math.min(2, 20 / Math.max(10, d)), lowpass: Math.max(700, 16000 / (1 + d / 60)) };
}

/** No single sound is louder than this at the ear (LUFS), however near: some 5 dB over a quiet park. Behind the doors of a car it
 * loses another 6, which keeps it under the radio (measured at −26 to −31 dB on its bus). Thunder may be louder. */
export const LOUDEST_SHOT = -24;
/** The most gain (beside its own `volume`) for a recording of this loudness (LUFS). */
export const shotLimit = (loudness: number, volume: number): number => 10 ** ((LOUDEST_SHOT - loudness) / 20) / volume;

/** Family, gain and lowpass of a thunder `distance` metres away (the weather raises it when the sound arrives). */
export function thunderFor(distance: number): { id: string; gain: number; lowpass: number } {
  const id = distance < 1700 ? 'thunder_near' : distance < 3600 ? 'thunder_mid' : 'thunder_far';
  return { id, gain: db(-14 * clamp01((distance - 800) / 5200)), lowpass: 700 + 11000 * (1 - clamp01((distance - 800) / 4200)) ** 2 };
}

/** The hiss of wet tyres, beside the dry roll: from walking pace up to the motorway. 0 on a dry road. */
export const wetHiss = (wet: number, speed: number): number => ramp(0.15, 0.6, wet) * Math.min(1.5, (speed / 20) ** 1.1);

/** Metres until the next puddle a wheel or a foot goes through; Infinity when there are none. */
export const puddleWay = (puddles: number, wheels: boolean, random: number): number => (puddles < 0.25 ? Infinity : ((wheels ? 70 : 7) * (0.4 + 1.2 * random)) / puddles);

/** Next pause of a shot: never regular, never twice at once. */
export const pause = (every: number, random: number): number => Math.max(1.2, every * (0.5 + random));
