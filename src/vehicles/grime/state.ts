// How dirty the vehicles of the town are, by the weather of the last hours and days. One state for all of them, moved on by the
// weather's own clock (also while the player sleeps); each vehicle takes its own share of it by its number, in the shader.
// Pure maths, no three.js.
import type { WeatherValues } from '../../world/weather/sim';

/** Seconds of play per day of the game. */
const DAY = 24 * 120;
/** Seconds for two thirds of the way. After ten minutes on wet roads a clean bus has nine tenths of what it can get. */
const PACE = { mud: 260, clean: 7 * DAY, soak: 25, dry: 150, drips: 220, fade: 6 * DAY, dust: 4 * DAY, rinse: 240 };

const near = (v: number, to: number, dt: number, pace: number): number => to + (v - to) * Math.exp(-dt / pace);
const ramp = (a: number, b: number, v: number): number => Math.min(1, Math.max(0, (v - a) / (b - a)));

export interface Grime {
  /** What the wheels throw up from wet roads, 0..1. */
  mud: number;
  /** 0 = wet and dark, 1 = dried and pale. */
  dry: number;
  /** Lines that ran down and dried. */
  drips: number;
  /** Dry dust and the grey film of the upper parts; rain takes it off. */
  dust: number;
}

export class GrimeState {
  /** An ordinary week behind it. */
  now: Grime = { mud: 0.3, dry: 1, drips: 0.3, dust: 0.35 };

  step(dt: number, w: Pick<WeatherValues, 'rain' | 'wet' | 'snowCover'>): void {
    const g = this.now;
    const road = Math.max(ramp(0.1, 0.6, w.wet), w.snowCover * 0.8);
    const pours = ramp(0.65, 1, w.rain);
    // a cloudburst takes some of it off again
    const most = 1 - 0.35 * pours;
    if (road > 0 && g.mud < most) g.mud = near(g.mud, most, dt * road, PACE.mud);
    else g.mud = near(g.mud, pours > 0 ? most : 0.15, dt, pours > 0 ? PACE.rinse : PACE.clean); // in dry weather the depot's brushes win
    // a body dries sooner than the road does
    const wet = w.rain > 0.03 ? 1 : 0.35 * ramp(0.4, 0.9, w.wet);
    g.dry = near(g.dry, 1 - wet, dt, wet > g.dry ? PACE.soak : PACE.dry);
    g.drips = w.rain > 0.03 ? near(g.drips, g.mud, dt, PACE.drips) : near(g.drips, 0.1, dt, PACE.fade);
    g.dust = w.rain > 0.03 ? near(g.dust, 0.12, dt * (0.5 + w.rain), PACE.rinse) : near(g.dust, 0.85, dt * (1 - 0.7 * road), PACE.dust);
  }

  load(data: unknown): void {
    const d = data as Partial<Grime> | null | undefined;
    for (const k of Object.keys(this.now) as (keyof Grime)[]) {
      const v = d?.[k];
      if (typeof v === 'number' && v >= 0 && v <= 1) this.now[k] = v;
    }
  }
}
