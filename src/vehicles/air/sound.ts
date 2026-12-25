// The sound of the plane's engine and propeller, reckoned here: four cylinders that fire 80 times a second and two
// blades that slap the air as often. One second that joins onto itself; pace and level follow the lever (sounds.ts).

import type { SoundDef } from '../../audio/world/bank';

export const PROPELLER: SoundDef = { id: 'propeller_loop', group: 'vehicle', kind: 'loop', files: { ogg: '', m4a: '' }, loop: true, length: 1, volume: 0.55, loopStart: 0, loopEnd: 1 };

const RATE = 32000;
const FIRES = 80;

/** Samples −1..1 at `RATE` per second. */
export function propeller(): { rate: number; data: Float32Array<ArrayBuffer> } {
  const data = new Float32Array(RATE);
  let seed = 211;
  const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  // every cylinder has its own strength, so that it hums and does not buzz
  const cylinders = [1, 0.78, 0.92, 0.7];
  let hiss = 0;
  for (let i = 0; i < RATE; i++) {
    const t = i / RATE;
    const beat = t * FIRES;
    const [n, u] = [Math.floor(beat), beat % 1];
    const bang = cylinders[n % 4]! * Math.exp(-u * 5) * Math.sin(2 * Math.PI * u * 2.5);
    const slap = Math.exp(-(((u - 0.45) / 0.09) ** 2));
    hiss += (noise() - hiss) * 0.12;
    const hum = 0.35 * Math.sin(2 * Math.PI * FIRES * t) + 0.2 * Math.sin(2 * Math.PI * FIRES * 0.5 * t + 1) + 0.12 * Math.sin(2 * Math.PI * FIRES * 3 * t);
    data[i] = Math.tanh(0.9 * bang + 0.35 * slap + hum + hiss * (0.25 + 0.9 * slap)) * 0.7;
  }
  // the noise at the join: blend the last 20 ms into the first sample
  const n = RATE / 50;
  for (let i = 0; i < n; i++) data[RATE - n + i] = data[RATE - n + i]! * (1 - i / n) + data[0]! * (i / n);
  return { rate: RATE, data };
}

/** Beats per second of the recorded `helicopter_loop` (measured: 40 in its 3.63 s): the slap comes with them. */
const BEATS = 40 / 3.6282;
const SLAPS = 10;

/** The blades that hit their own wash: a hard clap on every beat, laid over the rotor's loop at the same rate. */
export const ROTOR_SLAP: SoundDef = { id: 'rotor_slap', group: 'vehicle', kind: 'loop', files: { ogg: '', m4a: '' }, loop: true, length: SLAPS / BEATS, volume: 0.7, loopStart: 0, loopEnd: SLAPS / BEATS };

/** Samples −1..1 at `RATE` per second. */
export function rotorSlap(): { rate: number; data: Float32Array<ArrayBuffer> } {
  const data = new Float32Array(Math.round((SLAPS / BEATS) * RATE));
  let seed = 977;
  const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let [soft, softer] = [0, 0];
  for (let i = 0; i < data.length; i++) {
    const beat = (i / data.length) * SLAPS;
    const n = Math.floor(beat);
    const t = (beat - n) / BEATS; // seconds since this blade came round
    soft += (noise() - soft) * 0.35;
    softer += (soft - softer) * 0.35;
    const edge = 1 - Math.exp(-t * 900);
    const clap = softer * 2.4 * Math.exp(-t * 95);
    const thump = Math.sin(2 * Math.PI * (62 * t + 1.1 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 48);
    data[i] = Math.tanh((n % 2 ? 0.86 : 1) * edge * (1.5 * thump + clap)) * 0.8; // no two blades are quite alike
  }
  return { rate: RATE, data };
}
