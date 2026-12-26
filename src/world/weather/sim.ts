// The weather as numbers: every value runs to the target of the state at its own pace and in the
// order nature has — wind, cloud, light and haze, drops, wet ground, puddles — and back again.
// Pure maths, no three.js.
import { STATES, type StateTargets, type WeatherState } from './states';

export interface WeatherValues {
  cloud: number;
  grey: number;
  dense: number;
  sun: number;
  visibility: number;
  mist: number;
  rain: number;
  snow: number;
  /** Wind now, gusts included, m/s. */
  wind: number;
  /** Film of water on open ground, water standing in hollows, lying snow: 0..1. */
  wet: number;
  puddles: number;
  snowCover: number;
  /** Air temperature, °C. */
  temperature: number;
}

export interface Strike {
  /** Metres to the lightning, its compass bearing in degrees, seconds until the thunder is heard. */
  distance: number;
  bearing: number;
  delay: number;
}

/** Seconds of play for the whole way of a value (1 played minute = 2 s, so about an hour of game time in all). */
export const PACE = { wind: 25, cloud: 70, light: 60, haze: 75, rain: 30, soak: 45, dry: 170, fill: 130, drain: 420, settle: 260, melt: 300 };
/** Switch `puddlesGrow`: seconds from dry to full puddles in steady rain, and back again in still, dull air. */
export const GROW = { fill: 480, drain: 900 };
/**
 * What the shader is told of puddles that grow: the first of the rain already stands in the lowest spots and the gutters, from there it
 * spreads evenly, and at the end a little further than it does without the switch.
 */
export const spread = (puddles: number): number => (puddles <= 0.01 ? 0 : 0.5 * Math.min(1, puddles / 0.08) + 0.6 * puddles);
/** Seconds after a change of state before light, haze and drops begin to follow the clouds. */
const LAG = { light: 12, haze: 20 };
const SOUND = 340;

const toward = (v: number, to: number, most: number): number => (Math.abs(to - v) <= most ? to : v + Math.sign(to - v) * most);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** The ground after a long time in this state. */
function settled(t: StateTargets, state: WeatherState): Pick<WeatherValues, 'wet' | 'puddles' | 'snowCover'> {
  if (state === 'clearing') return { wet: 0.8, puddles: 0.7, snowCover: 0 };
  if (t.snow > 0) return { wet: 0.25, puddles: 0, snowCover: 0.95 };
  return { wet: soaked(t.rain, t.mist), puddles: t.rain > 0 ? clamp01(t.rain * 1.3) : 0, snowCover: 0 };
}
/** How wet open ground gets at most under this rain; fog leaves a film too. */
const soaked = (rain: number, mist: number): number => Math.max(clamp01(rain * 2.6), mist * 0.25);

export class WeatherSim {
  state: WeatherState = 'clear';
  readonly now: WeatherValues;
  /** 0..1 light of a lightning at this moment. */
  flash = 0;
  /** Lightnings of the last step: the thunder follows `delay` seconds later. */
  readonly strikes: Strike[] = [];
  /** Temperature the air runs to; the forecast sets it. */
  airTarget = 8;
  /** Damp air: the ground dries that much slower (1 = as elsewhere). */
  drying = 1;
  /** Puddles grow for as long as it rains instead of standing at the strength of the rain after two minutes. */
  grows = false;
  private age = 1e6;
  private time = 0;
  private gustAt = 0;
  private meanWind = STATES.clear.wind;
  private gusts = STATES.clear.gusts;
  private nextStrike = 6;
  private flashes: { at: number; power: number }[] = [];

  constructor(private random: () => number = Math.random) {
    this.now = { ...pick(STATES.clear), wet: 0, puddles: 0, snowCover: 0, temperature: 8 };
  }

  /** The weather turns to this state; `at once` skips the change and also settles the ground. */
  set(state: WeatherState, atOnce = false): void {
    if (state !== this.state) this.age = 0;
    this.state = state;
    if (!atOnce) return;
    const t = STATES[state];
    this.age = 1e6;
    this.airTarget = airFor(t, this.airTarget);
    this.meanWind = t.wind;
    this.gusts = t.gusts;
    Object.assign(this.now, pick(t), settled(t, state), { temperature: this.airTarget });
    this.flash = 0;
    this.flashes.length = 0;
  }

  /** Lying snow by hand (cheats). */
  setSnowCover(v: number): void {
    this.now.snowCover = clamp01(v);
  }

  /** Moves the weather on by `dt` seconds of play. */
  step(dt: number): void {
    this.age += dt;
    this.time += dt;
    const v = this.now;
    const t = STATES[this.state];

    v.temperature = toward(v.temperature, airFor(t, this.airTarget), dt * 0.08);
    this.meanWind = toward(this.meanWind, t.wind, (dt / PACE.wind) * 10);
    this.gusts = toward(this.gusts, t.gusts, dt / PACE.wind);
    // gusts: two slow waves that never fall into step, shown only when they swell
    this.gustAt += dt;
    const swell = 0.5 + 0.5 * Math.sin(this.gustAt * 0.83) * Math.sin(this.gustAt * 0.31 + 1.7);
    v.wind = this.meanWind * (1 + this.gusts * (swell * swell * 1.6 - 0.35));

    const cloud = dt / PACE.cloud;
    v.cloud = toward(v.cloud, t.cloud, cloud);
    v.grey = toward(v.grey, t.grey, cloud);
    v.dense = toward(v.dense, t.dense, cloud);
    if (this.age > LAG.light) v.sun = toward(v.sun, t.sun, dt / PACE.light);
    if (this.age > LAG.haze || t.visibility > v.visibility) {
      // visibility is felt as density, so that is what changes evenly
      const [a, b] = [1 / v.visibility, 1 / t.visibility];
      v.visibility = 1 / toward(a, b, (dt / PACE.haze) * Math.max(0.0008, Math.abs(1 / STATES.storm.visibility - a)));
      v.mist = toward(v.mist, t.mist, dt / PACE.haze);
    }

    // no drop falls out of a sky that has not closed yet; it stops before the sky opens
    const ready = clamp01((v.grey - 0.7) / 0.25);
    const pulse = 1 + 0.16 * Math.sin(this.time * 0.41) * Math.sin(this.time * 0.173 + 0.6);
    v.rain = toward(v.rain, clamp01(t.rain * ready * pulse), dt / PACE.rain);
    v.snow = toward(v.snow, clamp01(t.snow * ready * pulse), dt / PACE.rain);

    // the ground follows what falls on it
    const film = soaked(v.rain, v.mist);
    const drying = (0.45 + 0.9 * v.sun + v.wind * 0.05) * (v.temperature < 0 ? 0.4 : 1) * this.drying;
    if (film > v.wet) v.wet = toward(v.wet, film, (dt / PACE.soak) * (0.4 + v.rain));
    else v.wet = toward(v.wet, film, (dt / PACE.dry) * drying);
    if (this.grows) {
      if (v.rain > 0.12) v.puddles = toward(v.puddles, 1, (dt / GROW.fill) * (0.35 + v.rain));
      else v.puddles = toward(v.puddles, 0, (dt / GROW.drain) * Math.max(0.6, drying)); // it seeps away in damp air too
    } else if (v.rain > 0.12) v.puddles = toward(v.puddles, clamp01(v.rain * 1.3), (dt / PACE.fill) * (0.5 + v.rain));
    else v.puddles = toward(v.puddles, 0, (dt / PACE.drain) * drying);
    if (v.snow > 0.02 && v.temperature < 2) v.snowCover = clamp01(v.snowCover + (dt / PACE.settle) * v.snow * 1.4);
    const thaw = Math.max(0, v.temperature - 0.5) / 5 + v.rain * 2 + v.sun * (v.temperature > -2 ? 0.25 : 0);
    if (v.snowCover > 0 && v.snow <= 0.02) {
      const gone = Math.min(v.snowCover, (dt / PACE.melt) * thaw);
      v.snowCover -= gone;
      if (gone > 0) v.wet = Math.max(v.wet, Math.min(0.85, v.snowCover * 3));
    }

    this.lightning(dt, t.thunder ? v.rain : 0);
  }

  private lightning(dt: number, strength: number): void {
    this.strikes.length = 0;
    if (strength > 0.55) {
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) {
        this.nextStrike = 7 + this.random() * 22;
        // never nearer than 800 m: it is weather, not a hit
        const distance = 800 + this.random() ** 1.6 * 5200;
        this.strikes.push({ distance, bearing: this.random() * 360, delay: distance / SOUND });
        const power = Math.min(1, 1500 / distance + 0.15);
        this.flashes.push({ at: this.time, power }, { at: this.time + 0.13 + this.random() * 0.12, power: power * 0.7 });
      }
    }
    this.flash = 0;
    this.flashes = this.flashes.filter((f) => this.time - f.at < 0.6);
    for (const f of this.flashes) {
      const a = this.time - f.at;
      if (a >= 0) this.flash = Math.max(this.flash, f.power * Math.exp(-a * 11));
    }
  }

  save(): object {
    return { state: this.state, now: { ...this.now }, wind: this.meanWind, gusts: this.gusts, air: this.airTarget, age: this.age };
  }

  /** False (and unchanged) when the data does not fit. */
  load(data: unknown): boolean {
    const d = data as { state?: WeatherState; now?: Record<string, unknown>; wind?: number; gusts?: number; air?: number; age?: number } | null;
    if (!d?.state || !STATES[d.state] || !d.now) return false;
    for (const k of Object.keys(this.now)) if (typeof d.now[k] !== 'number' || !Number.isFinite(d.now[k])) return false;
    this.state = d.state;
    for (const k of Object.keys(this.now) as (keyof WeatherValues)[]) this.now[k] = d.now[k] as number;
    this.meanWind = Number(d.wind) || this.now.wind;
    this.gusts = Number(d.gusts) || 0;
    this.airTarget = Number.isFinite(d.air) ? d.air! : this.now.temperature;
    this.age = Number(d.age) || 0;
    return true;
  }
}

function pick(t: StateTargets): Pick<WeatherValues, 'cloud' | 'grey' | 'dense' | 'sun' | 'visibility' | 'mist' | 'rain' | 'snow' | 'wind'> {
  const { cloud, grey, dense, sun, visibility, mist, rain, snow, wind } = t;
  return { cloud, grey, dense, sun, visibility, mist, rain, snow, wind };
}

/** Snow needs frost, rain needs more than that. */
function airFor(t: StateTargets, wanted: number): number {
  if (t.snow > 0) return Math.min(-1, wanted);
  if (t.rain > 0) return Math.max(2, wanted);
  return wanted;
}
