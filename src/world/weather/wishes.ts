// What the weather asks of others: how far one sees, what people do, which sounds belong to it.
// Pure maths; nobody is made to follow it.
import type { WeatherValues } from './sim';
import type { Season } from './states';

export interface PeopleHint {
  /** Share of people outdoors who open an umbrella, and who stand under a roof or stay in: 0..1. */
  umbrellas: number;
  shelter: number;
  /** Factor on walking speed. */
  hurry: number;
  /** Share of the usual cyclists and of people sitting outside. */
  cyclists: number;
  benches: number;
  /** Hats, scarves, visible breath. */
  cold: boolean;
}

export function peopleHint(v: WeatherValues): PeopleHint {
  const falls = Math.max(v.rain, v.snow * 0.5);
  const cl = (x: number): number => Math.min(1, Math.max(0, x));
  return {
    umbrellas: cl((v.rain - 0.12) * 1.1) * (v.wind > 9 ? 0.5 : 1), // a gale turns them inside out
    shelter: cl((falls - 0.3) * 0.95),
    hurry: 1 + 0.18 * cl(falls * 1.6) - 0.22 * cl(v.snowCover),
    cyclists: cl(1 - falls * 1.1 - v.snowCover * 0.6),
    benches: cl(1 - v.wet * 1.5 - v.snowCover * 2 - (v.temperature < 6 ? 0.7 : 0)),
    cold: v.temperature < 5,
  };
}

/** Share of a sight range that is left, `seen` = metres at which haze has taken 95 %. */
export function sightFactor(v: WeatherValues, seen: number, clear: number): number {
  // a person is lost long before the last trace of him: at about a third of that distance
  const haze = Math.min(1, (seen * 0.36) / Math.max(1, clear));
  const curtain = 1 - 0.3 * v.rain * v.rain - 0.3 * v.snow;
  return Math.max(0.12, Math.min(haze, 1) * curtain);
}

export interface SoundWish {
  /** Beds of the world sound pack (`/audio/world/manifest.json`) with a gain 0..1 on their own `volume`. */
  beds: { id: string; gain: number }[];
  /** All other beds: factor, and the frequency above which they are cut (0 = none). */
  others: { gain: number; lowpass: number; birds: number };
  /** Loops and steps that replace the ground's own; null = as the ground says. */
  tyres: { id: string; gain: number } | null;
  steps: string | null;
}

export function soundWish(v: WeatherValues, at: { roof: boolean; trees: boolean; inCar: boolean; season: Season }): SoundWish {
  const beds: SoundWish['beds'] = [];
  const add = (id: string, gain: number): void => {
    if (gain > 0.02) beds.push({ id, gain: Math.min(1, gain) });
  };
  const rain = Math.pow(v.rain, 0.6) * (at.roof ? 0.45 : 1);
  add(at.trees ? 'bed_rain_trees' : 'bed_rain_light', rain);
  const blow = Math.min(1, Math.max(0, (v.wind - 3.5) / 7)) * (at.roof || at.inCar ? 0.4 : 1);
  add(at.season === 'winter' ? 'bed_wind_bare' : 'bed_wind_leaves', blow);
  const quiet = Math.min(1, v.snowCover * 1.5);
  add('bed_snow_air', quiet);
  return {
    beds,
    others: { gain: 1 - 0.4 * quiet, lowpass: quiet > 0.3 ? 3000 : 0, birds: 1 - 0.7 * Math.min(1, v.rain * 3) },
    tyres: v.snowCover > 0.35 ? { id: 'tyre_grass', gain: 0.8 } : v.wet > 0.35 ? { id: 'tyre_wet_road', gain: v.wet } : null,
    steps: v.snowCover > 0.35 ? 'step_snow' : null,
  };
}
