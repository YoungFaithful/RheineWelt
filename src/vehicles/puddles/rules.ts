// What a wheel throws out of a puddle, and who gets it (switches `puddleSpray`, `wetWalkers`). Plain sums, no three.js:
// the picture (index.ts) and the people (src/people/walkers.ts) go by the same numbers.

import { isOn } from '../../core/switches';

export const THROW = {
  /** Slower than this (m/s) a wheel only pushes the water away. */
  slowest: 2.5,
  /** Metres of water at which a wheel throws all it can: puddles alone are shallow, with the switch `streetWater` it stands deeper at the kerb. */
  full: 0.012,
  fullAtKerb: 0.026,
  /** m/s at which it does. */
  fast: 11,
  /** Less than this is a wet film. */
  least: 0.002,
  /** m/s upwards: at least, for each m/s of travel, at most. */
  up: [0.9, 0.28, 5.2],
  /** m/s outwards of the crown and of the whole, for each m/s of travel, and at most. */
  out: [0.14, 2.6],
  aside: [0.28, 4.5],
  /** The rear wheels run through what the front ones have left. */
  rear: 0.65,
  /** Metres, and seconds of travel, between two throws of one wheel. */
  gap: [0.8, 0.1],
} as const;

const G = 9.81;

export interface Throw {
  up: number;
  out: number;
  aside: number;
  /** 0..1: how much water. */
  much: number;
  /** Seconds in the air, and how far to the side it gets, metres. */
  seconds: number;
  reach: number;
}

/** A wheel that enters `depth` metres of water at `speed` m/s; null = nothing worth seeing. */
export function throwOf(depth: number, speed: number, share = 1): Throw | null {
  const v = Math.abs(speed);
  if (depth < THROW.least || v < THROW.slowest) return null;
  const much = Math.sqrt(Math.min(1, depth / (isOn('streetWater') ? THROW.fullAtKerb : THROW.full))) * Math.min(1, v / THROW.fast) * share;
  const strong = 0.45 + 0.55 * much;
  const up = Math.min(THROW.up[2], THROW.up[0] + THROW.up[1] * v) * strong;
  const out = Math.min(THROW.out[1], THROW.out[0] * v) * strong;
  const aside = Math.min(THROW.aside[1], THROW.aside[0] * v) * strong;
  const seconds = (2 * up) / G;
  return { up, out, aside, much, seconds, reach: seconds * (1.4 * out + 0.4 * aside) };
}

/** One throw in the world: `ox, oz` = to the side, `fx, fz` = where the vehicle goes. */
export interface Burst extends Throw {
  x: number;
  y: number;
  z: number;
  ox: number;
  oz: number;
  fx: number;
  fz: number;
  /** m/s of the vehicle. */
  speed: number;
}

/** Half the width of what comes at somebody, metres, and how far it drifts along with the vehicle for each m/s of it. */
const WIDE = 1.1;
const DRIFT = 0.12;

/** Does it reach somebody standing there? How wet he gets, 0..1, and after how many seconds; null = it does not. */
export function soaks(b: Burst, x: number, z: number, y = b.y): { much: number; after: number } | null {
  const [dx, dz] = [x - b.x, z - b.z];
  const side = dx * b.ox + dz * b.oz;
  if (side < 0.1 || side > b.reach || Math.abs(y - b.y) > 1.2) return null;
  const after = (side / b.reach) * b.seconds;
  const along = dx * b.fx + dz * b.fz - DRIFT * b.speed * after;
  if (Math.abs(along) > WIDE) return null;
  // what comes no higher than the ankles wets shoes only
  const high = (b.up * b.up) / (2 * G);
  const much = b.much * (1 - 0.6 * (side / b.reach)) * Math.min(1, high / 0.35);
  return much > 0.12 ? { much, after } : null;
}

/** What they call after the car: annoyed, and able to laugh about it. */
export const LINES = [
  'Ey! Ich hab heute schon geduscht!', 'Na super. Frisch gewaschen, die Hose.', 'Danke auch! Schirm hatte ich ja nur von oben.', 'Da vorne ist auch noch eine Pfütze, du Künstler!',
  'Seepferdchen hab ich schon, danke!', 'Jetzt quietschen die Schuhe. Alle beide.', 'Bei der nächsten Pfütze steig ich mit ein!', 'Der Rhein ist da hinten!', 'Und so steh ich gleich im Büro.', 'Einmal Vollwäsche, ohne Trockner. Toll.',
] as const;
