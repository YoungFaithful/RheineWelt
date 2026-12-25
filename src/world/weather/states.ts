// The kinds of weather, as one table of targets. A state is a row here, not code: the
// simulation (sim.ts) lets every value run to its target at its own pace.
// Pure data and maths: used by the game and by headless tests.
import type { SurfaceClass } from '../surfaces';

export const WEATHER_STATES = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'storm', 'fog', 'snow', 'clearing'] as const;
export type WeatherState = (typeof WEATHER_STATES)[number];
export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

export interface StateTargets {
  /** For the player: newspaper, radio, debug key. */
  label: string;
  /** Broken cloud in the blue sky, 0..1 (cover of the sky's own clouds). */
  cloud: number;
  /** Closed grey ceiling, 0..1. */
  grey: number;
  /** How thick and dark that ceiling is, 0..1. */
  dense: number;
  /** Share of the sun that reaches the ground. */
  sun: number;
  /** Metres at which haze has taken 95 % of a thing. */
  visibility: number;
  /** Ground fog on top of the haze: 0..1 of the thickest (95 % gone at 130 m). */
  mist: number;
  /** Strength of rain and of snowfall, 0..1. */
  rain: number;
  snow: number;
  /** Mean wind in m/s, and how much of it comes in gusts (0..1). */
  wind: number;
  gusts: number;
  thunder: boolean;
}

export const STATES: Record<WeatherState, StateTargets> = {
  // exactly the light the game had before there was weather
  clear: { label: 'Klar', cloud: 0.3, grey: 0, dense: 0, sun: 1, visibility: 13600, mist: 0, rain: 0, snow: 0, wind: 3, gusts: 0.1, thunder: false },
  fair: { label: 'Heiter bis wolkig', cloud: 0.52, grey: 0.06, dense: 0, sun: 0.92, visibility: 11000, mist: 0, rain: 0, snow: 0, wind: 4, gusts: 0.2, thunder: false },
  overcast: { label: 'Bedeckt', cloud: 0.9, grey: 0.92, dense: 0.25, sun: 0.07, visibility: 5000, mist: 0, rain: 0, snow: 0, wind: 4, gusts: 0.2, thunder: false },
  drizzle: { label: 'Nieselregen', cloud: 0.95, grey: 1, dense: 0.42, sun: 0.02, visibility: 1900, mist: 0, rain: 0.22, snow: 0, wind: 3, gusts: 0.15, thunder: false },
  rain: { label: 'Regen', cloud: 1, grey: 1, dense: 0.6, sun: 0, visibility: 1200, mist: 0, rain: 0.6, snow: 0, wind: 6, gusts: 0.35, thunder: false },
  storm: { label: 'Gewitter', cloud: 1, grey: 1, dense: 1, sun: 0, visibility: 520, mist: 0, rain: 1, snow: 0, wind: 10, gusts: 0.7, thunder: true },
  fog: { label: 'Nebel', cloud: 0.6, grey: 0.8, dense: 0.08, sun: 0.12, visibility: 1500, mist: 1, rain: 0, snow: 0, wind: 0.8, gusts: 0, thunder: false },
  snow: { label: 'Schneefall', cloud: 1, grey: 1, dense: 0.32, sun: 0, visibility: 480, mist: 0, rain: 0, snow: 0.7, wind: 3, gusts: 0.3, thunder: false },
  clearing: { label: 'Es klart auf', cloud: 0.62, grey: 0.12, dense: 0.1, sun: 0.85, visibility: 8000, mist: 0, rain: 0, snow: 0, wind: 5, gusts: 0.3, thunder: false },
};

/** 95 % haze: density of exponential fog for a visibility in metres. */
export const hazeDensity = (visibility: number): number => 3 / visibility;
/** The thickest ground fog, and the height in which it thins out to a third. */
export const MIST_DENSITY = 3 / 130;
export const MIST_HEIGHT = 11;

/**
 * Tyre grip on each ground as a share of its dry grip: `wet` with a film of water, `flooded` what
 * standing water takes on top, `snow` on closed snow. Hard, smooth ground loses most.
 */
const GRIP: Record<'hard' | 'sett' | 'loose' | 'soft', { wet: number; flooded: number; snow: number }> = {
  hard: { wet: 0.83, flooded: 0.18, snow: 0.45 },
  sett: { wet: 0.74, flooded: 0.16, snow: 0.42 },
  loose: { wet: 0.92, flooded: 0.08, snow: 0.6 },
  soft: { wet: 0.78, flooded: 0.12, snow: 0.7 },
};
const GRIP_OF: Record<SurfaceClass, keyof typeof GRIP> = {
  unknown: 'hard', asphalt: 'hard', paved: 'sett', gravel: 'loose', lawn: 'soft', meadow: 'soft', forest_floor: 'soft', soil: 'soft',
  water: 'loose', sports: 'hard', ballast: 'loose', building: 'hard',
};

export interface GroundState {
  /** Film of water, standing water, lying snow, falling rain: 0..1. */
  wet: number;
  puddles: number;
  snowCover: number;
  rain: number;
}

/** Factor on the dry grip of a ground class; 1 = dry. */
export function gripFactor(surface: SurfaceClass, g: GroundState): number {
  const t = GRIP[GRIP_OF[surface]];
  const wet = 1 - (1 - t.wet) * g.wet - t.flooded * (0.5 * g.puddles + 0.5 * g.rain * g.rain) * g.wet;
  // the first thin snow is the slippery one: most of the loss comes early
  const snow = Math.min(1, g.snowCover * 1.8);
  return wet + (t.snow - wet) * snow;
}
