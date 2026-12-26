// The horns, made in code: every class of vehicle has its own notes, colour and strength (issue 43). An electric horn is a
// steel plate that rings richly over its note, and most cars carry two of them tuned a third apart; lorries and buses blow air,
// which swells and slides up to its note. Bells and the moped's buzzer stay recordings. Pure numbers in here, no audio.
import type { SoundDef } from '../audio/world/bank';

interface HornTune {
  /** Hz, one for each horn that sounds. */
  notes: readonly number[];
  /** How fast the overtones fall off: small = sharp, large = round. */
  fall: number;
  /** Hz at which the horn's plate or trumpet rings loudest, and how much. */
  ring: readonly [number, number];
  /** Share of a hum an octave below: the body of a big car. */
  deep: number;
  /** Seconds until it stands, and how far below its note it starts (share). */
  swell: number;
  slide: number;
  seconds: number;
  /** Strength (mean level), 0 to 1. */
  level: number;
}

export const HORN_TUNES = {
  /** Small cars: one thin high note. */
  horn_thin: { notes: [560], fall: 0.75, ring: [2900, 2.6], deep: 0, swell: 0.012, slide: 0.02, seconds: 0.5, level: 0.1 },
  /** Hatchbacks, estates, the taxi. */
  horn_twin: { notes: [420, 512], fall: 0.95, ring: [2300, 1.6], deep: 0, swell: 0.014, slide: 0.015, seconds: 0.55, level: 0.13 },
  /** Vans and the ambulance. */
  horn_van: { notes: [356, 440], fall: 1.05, ring: [1900, 1.4], deep: 0.05, swell: 0.016, slide: 0.015, seconds: 0.6, level: 0.14 },
  /** Big saloons and off-roaders: full and low. */
  horn_full: { notes: [308, 392], fall: 1.25, ring: [1250, 1.5], deep: 0.22, swell: 0.02, slide: 0.012, seconds: 0.7, level: 0.17 },
  /** The heaviest road cars: the lowest car horn, and the strongest. */
  horn_deep: { notes: [247, 311], fall: 1.35, ring: [900, 1.7], deep: 0.34, swell: 0.024, slide: 0.012, seconds: 0.8, level: 0.2 },
  /** Sports cars: two bright trumpets close together. */
  horn_sharp: { notes: [494, 622], fall: 0.6, ring: [3300, 1.9], deep: 0, swell: 0.008, slide: 0.01, seconds: 0.5, level: 0.15 },
  /** American: a chord of three. */
  horn_chord: { notes: [294, 370, 440], fall: 1.1, ring: [1500, 1.5], deep: 0.16, swell: 0.02, slide: 0.012, seconds: 0.75, level: 0.18 },
  /** Motorbikes and motorboats: one note, short. */
  horn_single: { notes: [466], fall: 0.85, ring: [2500, 1.8], deep: 0, swell: 0.01, slide: 0.02, seconds: 0.42, level: 0.11 },
  /** Buses: air, two notes. */
  horn_coach: { notes: [220, 277], fall: 1.2, ring: [1000, 1.3], deep: 0.2, swell: 0.07, slide: 0.05, seconds: 1, level: 0.17 },
  /** Lorries: air, three low trumpets. */
  horn_air: { notes: [147, 185, 233], fall: 1, ring: [780, 1.9], deep: 0.25, swell: 0.1, slide: 0.07, seconds: 1.15, level: 0.21 },
} as const satisfies Record<string, HornTune>;
export type HornId = keyof typeof HORN_TUNES;
export const isMadeHorn = (id: string): id is HornId => Object.hasOwn(HORN_TUNES, id);

const RATE = 32000;
/** Seconds in which it dies away at the end. */
const FADE = 0.06;
/** Samples of one wave, so that a horn is ready within one picture. */
const TABLE = 4096;

export const HORN_SOUNDS: readonly SoundDef[] = (Object.keys(HORN_TUNES) as HornId[]).map((id) => ({
  id, group: 'vehicle', kind: 'shot', files: { ogg: '', m4a: '' }, loop: false, length: HORN_TUNES[id].seconds + FADE, volume: 0.6,
}));

/** Samples −1..1 at `rate` per second. */
export function horn(id: HornId): { rate: number; data: Float32Array<ArrayBuffer> } {
  const t: HornTune = HORN_TUNES[id];
  const n = Math.round((t.seconds + FADE) * RATE);
  const data = new Float32Array(n);
  t.notes.forEach((note, voice) => {
    const hz = note * (1 + 0.0015 * voice); // no two are tuned quite alike: it beats a little
    const partials: { k: number; gain: number; at: number }[] = t.deep ? [{ k: 0.5, gain: t.deep, at: 0.4 * voice }] : [];
    for (let k = 1; k * hz < RATE * 0.36; k++) {
      const near = Math.exp(-(((k * hz - t.ring[0]) / (t.ring[0] * 0.45)) ** 2));
      partials.push({ k, gain: k ** -t.fall * (1 + t.ring[1] * near), at: (k * k * 0.7 + voice * 1.3) % (2 * Math.PI) });
    }
    // one round of the wave, over two turns because of the hum: the note itself, and what rings over it
    const [low, high] = [new Float32Array(TABLE), new Float32Array(TABLE)];
    for (const p of partials) {
      const into = p.k > 2 ? high : low;
      for (let i = 0; i < TABLE; i++) into[i]! += p.gain * Math.sin((p.k * 4 * Math.PI * i) / TABLE + p.at);
    }
    let turn = 0;
    for (let i = 0; i < n; i++) {
      const s = i / RATE;
      const start = Math.exp((-3 * s) / t.swell);
      const end = Math.max(0, s - t.seconds) / FADE;
      turn += ((hz * (1 - t.slide * start - 0.03 * end)) / RATE) * (TABLE / 2);
      const at = Math.floor(turn) % TABLE;
      const next = (at + 1) % TABLE;
      const part = turn % 1;
      const wave = (w: Float32Array): number => w[at]! + (w[next]! - w[at]!) * part;
      // the overtones come in a moment after the note
      data[i]! += (wave(low) + wave(high) * (1 - start)) * (1 - start) * (1 - Math.min(1, end)) ** 2;
    }
  });
  let sum = 0;
  const [from, to] = [Math.round(n * 0.3), Math.round(n * 0.7)];
  for (let i = from; i < to; i++) sum += data[i]! ** 2;
  const gain = t.level / Math.sqrt(sum / (to - from) || 1);
  for (let i = 0; i < n; i++) data[i] = Math.tanh(data[i]! * gain * 1.15) / 1.15; // rare peaks are rounded, not cut
  return { rate: RATE, data };
}
