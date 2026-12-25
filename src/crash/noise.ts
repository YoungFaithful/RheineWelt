// What a crash sounds like: a dull thud always, sheet metal from a middling blow on, glass and falling parts only
// after a hard one, and a late clatter after a heavy one; and the scraping while metal slides along something.
// All of it from recordings of the pack (src/audio/world/bank.ts). The rules are plain functions.
import type { LoopVoice, SoundBank } from '../audio/world/bank';
import { strikes } from './burst';
import type { What } from './rules';

export interface Layer {
  /** Sound or family of the pack. */
  id: string;
  gain: number;
  rate: number;
  /** Seconds after the blow. */
  after: number;
}

const ramp = (v: number, from: number, to: number): number => Math.max(0, Math.min(1, (v - from) / (to - from)));
/** Everything that is asked for here, to be fetched before the first crash. */
export const NOISES = ['crash', 'kerb_bump', 'car_door_close', 'pellet_metal', 'pellet_glass', 'pellet_wood', 'window_break', 'lamp_break', 'step_forest_floor_walk', 'step_grass_run', 'scrape_loop'];

/** The layers of a blow of `strength` m/s; `random` 0..1 varies the pitch a little, so that no two are alike. */
export function layersOf(what: What, strength: number, random: () => number = Math.random): Layer[] {
  const out: Layer[] = [];
  const loud = Math.min(1, 0.35 + strength / 14);
  const add = (id: string, gain: number, after = 0, rate = 1, spread = 0.07): void => {
    if (gain > 0.03) out.push({ id, gain, after, rate: rate * (1 + (random() * 2 - 1) * spread) });
  };
  if (what === 'hedge') {
    add('step_forest_floor_walk', 1.4 * loud, 0, 1, 0.1);
    add('step_grass_run', 1.4 * loud, 0.05, 1, 0.1);
    return out;
  }
  const thin = what === 'bin' || what === 'sign' || what === 'bicycle' || what === 'fence';
  const metal = thin || what === 'wood' ? 0.55 : 1;
  add('car_door_close', 0.95 * loud, 0, 0.62); // the body of the car, dull
  add('kerb_bump', 0.7 * ramp(strength, 3, 9), 0, 0.7);
  add('crash_light', metal * loud * (1 - 0.7 * ramp(strength, 4, 9)));
  add('crash_medium', metal * 0.9 * ramp(strength, 2, 6) * (1 - 0.6 * ramp(strength, 9, 14)));
  add('crash_hard', metal * ramp(strength, 6, 12));
  if (what === 'wood') add('pellet_wood', 1.5 * loud, 0, 0.8, 0.1);
  if (thin) add('pellet_metal', 1.3 * loud, 0, 1, 0.08);
  if (what === 'glass') add('window_break', loud, 0, 1, 0.05);
  else add('window_break', 0.55 * ramp(strength, 8, 14), 0.06);
  if (what === 'lamp' || what === 'signal') add('lamp_break', loud, 0.1, 1, 0.05);
  // what came off falls and comes to rest
  if (strength >= 8) {
    const n = 2 + Math.round(2 * ramp(strength, 8, 16));
    for (let i = 0; i < n; i++) add('pellet_metal', (0.55 - 0.1 * i) * ramp(strength, 4, 12), 0.5 + 0.4 * ((i + random()) / n), 0.75, 0.18);
    add('pellet_glass', 0.4 * ramp(strength, 7, 14), 0.55 + 0.2 * random(), 0.9, 0.1);
  }
  return out;
}

/** Loudness and pitch of the scraping at this speed (m/s). */
export const scrapeOf = (speed: number, what: What): { gain: number; rate: number } => (what === 'hedge' ? { gain: 0, rate: 1 } : { gain: (strikes(what) ? 1 : 0.4) * (0.35 + 0.65 * ramp(speed, 2.5, 20)), rate: 0.85 + 0.3 * ramp(speed, 4, 35) });

export class CrashNoise {
  private waiting: (Layer & { left: number })[] = [];
  private loop: LoopVoice | null = null;
  private level = 0;

  constructor(private bank: () => SoundBank | null) {}

  blow(what: What, strength: number): void {
    const bank = this.bank();
    if (!bank) return;
    for (const l of layersOf(what, strength)) l.after > 0 ? this.waiting.push({ ...l, left: l.after }) : this.play(bank, l);
    this.waiting.splice(0, this.waiting.length - 16); // a pile-up does not clatter for ever
  }

  private play(bank: SoundBank, l: Layer): void {
    const id = bank.pick(l.id);
    if (id) bank.shot(id, l.gain, l.rate);
  }

  /** Once per picture; `rub` = what the car slides along now, or null. */
  update(dt: number, rub: { what: What; speed: number } | null): void {
    const bank = this.bank();
    if (!bank) return;
    for (const w of this.waiting) if ((w.left -= dt) <= 0) this.play(bank, w);
    this.waiting = this.waiting.filter((w) => w.left > 0);
    const want = rub ? scrapeOf(rub.speed, rub.what) : { gain: 0, rate: 1 };
    // up at once, gone a tenth of a second after the touch
    this.level = want.gain > this.level ? want.gain : Math.max(want.gain, this.level - dt * 10);
    if (this.level > 0) this.loop ??= bank.loop('scrape_loop', undefined, Math.random());
    if (!this.loop) return;
    if (this.level > 0) this.loop.set(this.level, want.rate, 0.05);
    else {
      this.loop.stop(0.05);
      this.loop = null;
    }
  }

  /** For tests and the debug view. */
  state(): { waiting: number; scrape: number } {
    return { waiting: this.waiting.length, scrape: +this.level.toFixed(2) };
  }
}
