// Single sounds of trains, made in code: the engine's horn, the tone before the doors shut, the chime before the next stop is
// called, and the rooms they ring in. The chime is the game's own, not that of any operator. Pure numbers.
import type { SoundDef } from '../../../audio/world/bank';

const RATE = 32000;
const TAU = Math.PI * 2;

/** Hertz, seconds from its beginning, and strength of each stroke. */
type Stroke = readonly [hz: number, at: number, loud: number];
const CHIME: readonly Stroke[] = [[587.3, 0, 1], [740, 0.36, 0.85], [880, 0.72, 0.9], [740, 1.08, 0.7]];

function make(seconds: number, at: (t: number, i: number) => number): Float32Array<ArrayBuffer> {
  const data = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < data.length; i++) data[i] = at(i / RATE, i) * Math.min(1, (seconds - i / RATE) / 0.03);
  return data;
}

/** Compressed air through one trumpet, 370 hertz: swells, slides up to its note, and has air in it. */
const horn = (): Float32Array<ArrayBuffer> => {
  let turn = 0;
  let air = 0;
  return make(1.15, (t) => {
    const on = Math.min(1, t / 0.07) * Math.min(1, Math.max(0, 1.05 - t) / 0.12);
    turn += (370 * (1 - 0.05 * Math.exp(-t / 0.04)) * (1 + 0.002 * Math.sin(TAU * 5.3 * t))) / RATE;
    let s = 0;
    for (let k = 1; k <= 14; k++) s += Math.sin(TAU * k * turn + k * k * 0.4) * k ** -0.8 * (1 + 1.6 * Math.exp(-(((k * 370 - 1500) / 700) ** 2)));
    air += (Math.random() * 2 - 1 - air) * 0.35;
    return on * (0.11 * s + 0.05 * air);
  });
};

/** Three short tones, not hard at their edges. */
const warning = (): Float32Array<ArrayBuffer> => make(1.15, (t) => {
  const p = t % 0.38;
  const on = Math.min(1, p / 0.008) * Math.min(1, Math.max(0, 0.2 - p) / 0.015);
  return on * 0.3 * (Math.sin(TAU * 1180 * t) + 0.25 * Math.sin(TAU * 2360 * t) + 0.12 * Math.sin(TAU * 3540 * t));
});

/** Struck bars through a small loudspeaker under the ceiling. */
const chime = (): Float32Array<ArrayBuffer> => make(2.6, (t) => {
  let s = 0;
  for (const [hz, at, loud] of CHIME) {
    const q = t - at;
    if (q < 0) continue;
    const on = Math.min(1, q / 0.004) * loud;
    s += on * (Math.sin(TAU * hz * q) * Math.exp(-q / 0.5) + 0.35 * Math.sin(TAU * hz * 2 * q) * Math.exp(-q / 0.22) + 0.12 * Math.sin(TAU * hz * 4.02 * q) * Math.exp(-q / 0.07));
  }
  return 0.24 * s;
});

/** Current that jumps a gap in the wet: single dry clicks, close together at first, with a little hiss between them. */
/** By chance few and weak clicks come together: so loud (mean power) is every one at least, else nobody hears it. */
const HEARD = 0.022;
const crackle = (): Float32Array<ArrayBuffer> => {
  const clicks: number[] = [];
  for (let t = 0.002; t < 0.3; t += 0.004 + 0.05 * Math.random() ** 2 * (1 + 6 * t)) clicks.push(t);
  let [low, k] = [0, 0];
  let on = 0;
  const d = make(0.36, (t) => {
    while (k < clicks.length && clicks[k]! <= t) on = (0.4 + 0.6 * Math.random()) * Math.exp(-clicks[k++]! / 0.16);
    on *= 0.985;
    const noise = Math.random() * 2 - 1;
    low += (noise - low) * 0.3;
    // the deep half of the noise taken out: thin, not a bang
    return (noise - low) * (0.55 * on + 0.035 * Math.exp(-t / 0.1));
  });
  const loud = Math.sqrt(d.reduce((sum, x) => sum + x * x, 0) / d.length);
  return loud < HEARD ? d.map((x) => (x * HEARD) / loud) : d;
};

const MADE: Record<string, { seconds: number; volume: number; make: () => Float32Array<ArrayBuffer> }> = {
  rail_horn: { seconds: 1.15, volume: 0.55, make: horn },
  rail_warning: { seconds: 1.15, volume: 0.3, make: warning },
  rail_crackle: { seconds: 0.36, volume: 0.35, make: crackle },
  rail_chime: { seconds: 2.6, volume: 0.4, make: chime },
};
export const RAIL_SOUNDS: readonly SoundDef[] = Object.entries(MADE).map(([id, m]) => ({ id, group: 'vehicle', kind: 'shot', files: { ogg: '', m4a: '' }, loop: false, length: m.seconds, volume: m.volume }));
export const isRailSound = (id: string): boolean => Object.hasOwn(MADE, id);
export const railSound = (id: string): { rate: number; data: Float32Array<ArrayBuffer> } => ({ rate: RATE, data: MADE[id]!.make() });

/** How a room answers a clap, one side of it: `seconds` until it is quiet, first walls after `gap` seconds, `dull` = 0..1 how fast the treble goes. */
export function roomOf(rate: number, seconds: number, gap: number, dull: number, side: 0 | 1): Float32Array<ArrayBuffer> {
  const n = Math.floor(rate * seconds);
  const d = new Float32Array(n);
  let seed = side ? 7331 : 1337;
  let low = 0;
  for (let i = 0; i < n; i++) {
    seed = (seed * 16807) % 2147483647;
    const t = i / n;
    const k = Math.max(0.04, 1 - dull * (0.5 + t));
    low += ((seed / 2147483647) * 2 - 1 - low) * k;
    d[i] = low * Math.exp(-6.9 * t) * Math.min(1, i / (gap * rate));
  }
  // the first walls one can tell apart: tube and platform are a few metres wide
  for (const [k, g] of [[1, 5], [1.7, 3.6], [2.6, 2.6], [4.1, 1.8]] as const) {
    const at = Math.floor(gap * (k + (side ? 0.23 : 0)) * rate);
    if (at < n) d[at]! += g * (side ? -1 : 1);
  }
  const power = Math.sqrt(d.reduce((s, x) => s + x * x, 0));
  for (let i = 0; i < n; i++) d[i]! /= power;
  return d;
}
