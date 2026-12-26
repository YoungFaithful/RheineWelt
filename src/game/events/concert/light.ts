// The light in the hall, worked out once for every corner of the building and every guest. No lamps: only look.ts makes those.
// What moves is a tint of whole groups (crowd.ts) and the beams (glow.ts).
import { FLARES } from './plan';

export type Rgb = [number, number, number];

interface Source {
  at: Rgb;
  colour: Rgb;
  /** Metres at which half of it is left. */
  half: number;
}

const RED: Rgb = [1, 0.045, 0.02];
const WARM: Rgb = [1, 0.62, 0.36];
const times = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

const SOURCES: readonly Source[] = [
  { at: [-17, 13, -40], colour: times(RED, 1.25), half: 21 },
  { at: [17, 13, -40], colour: times(RED, 1.25), half: 21 },
  { at: [0, 15, -42], colour: times(WARM, 1.0), half: 17 },
  // the white spot on the singer also falls on those round him
  { at: [0, 7, -8], colour: [0.6, 0.66, 0.78], half: 4.5 },
  // the lamps that sweep the crowd leave paler and bluer places
  { at: [-20, 13, 22], colour: [0.2, 0.3, 0.5], half: 7 },
  { at: [22, 14, 8], colour: [0.4, 0.34, 0.3], half: 7 },
  { at: [2, 12, 40], colour: [0.2, 0.05, 0.05], half: 9 },
  { at: [-50, 24, 0], colour: [0.1, 0.13, 0.24], half: 8 },
  { at: [55, 28, 20], colour: [0.16, 0.06, 0.06], half: 9 },
  ...FLARES.map(([x, z]): Source => ({ at: [x, 3.2, z], colour: [3.4, 0.24, 0.12], half: 2.3 })),
];
const AMBIENT: Rgb = [0.006, 0.006, 0.011];

/** Light that falls on a surface looking to (nx, ny, nz); without a direction, on somebody who faces the stage. */
export function lightAt(x: number, y: number, z: number, n?: readonly [number, number, number]): Rgb {
  const out: Rgb = [...AMBIENT];
  for (const s of SOURCES) {
    const [dx, dy, dz] = [s.at[0] - x, s.at[1] - y, s.at[2] - z];
    const d = Math.hypot(dx, dy, dz) || 1;
    // a little of the light also comes round: the air is full of haze
    const falls = n ? Math.max(0, (dx * n[0] + dy * n[1] + dz * n[2]) / d) * 0.85 + 0.15 : 1;
    const k = falls / (1 + (d / s.half) ** 2);
    for (let i = 0; i < 3; i++) out[i]! += s.colour[i]! * k;
  }
  return out;
}
