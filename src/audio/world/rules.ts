// The rules of the world's sounds without any audio in them, so that they can be tested alone:
// which step for which ground, when a foot falls, the pretended gearbox and the engine's mix.

/** Ground class (SURFACE_CLASSES) → family of steps, without the pace. */
const STEP_GROUND: Record<string, string | null> = {
  unknown: 'asphalt', asphalt: 'asphalt', sports: 'asphalt',
  paved: 'paving',
  gravel: 'gravel', ballast: 'gravel',
  lawn: 'grass', meadow: 'grass',
  forest_floor: 'forest_floor', soil: 'forest_floor',
  building: 'wood',
  snow: 'snow',
  water: null,
};

/** Ground class → tyre loop and its share of the level. */
const TYRE_GROUND: Record<string, { loop: string; gain: number } | null> = {
  unknown: { loop: 'tyre_asphalt', gain: 1 }, asphalt: { loop: 'tyre_asphalt', gain: 1 }, sports: { loop: 'tyre_asphalt', gain: 1 },
  paved: { loop: 'tyre_asphalt', gain: 1 },
  gravel: { loop: 'tyre_gravel', gain: 1 }, ballast: { loop: 'tyre_gravel', gain: 1 },
  lawn: { loop: 'tyre_grass', gain: 1 }, meadow: { loop: 'tyre_grass', gain: 1 },
  forest_floor: { loop: 'tyre_gravel', gain: 0.5 }, soil: { loop: 'tyre_gravel', gain: 0.5 },
  building: null, water: null,
};

/** Tyres squeal only on hard ground. */
const HARD = new Set(['unknown', 'asphalt', 'sports', 'paved']);

export const RUN_FROM = 3; // m/s
const STRIDE = { walk: 0.75, run: 1.1 }; // metres per foot fall

/** The family of step sounds, or null where a step makes none. `has` says which families the pack holds. */
export function stepFamily(ground: string, speed: number, has: (family: string) => boolean): string | null {
  const g = ground in STEP_GROUND ? STEP_GROUND[ground]! : 'asphalt';
  if (g === null) return null;
  const pace = speed >= RUN_FROM ? 'run' : 'walk';
  for (const f of [`step_${g}_${pace}`, `step_${g}_walk`, `step_asphalt_${pace}`]) if (has(f)) return f;
  return null;
}

export const tyreLoop = (ground: string): { loop: string; gain: number } | null => (ground in TYRE_GROUND ? TYRE_GROUND[ground]! : TYRE_GROUND.unknown!);
export const squeals = (ground: string): boolean => HARD.has(ground);

/** Counts the way walked and says when a foot falls. */
export class Stride {
  private way = 0;
  /** `moved` = metres over ground in this frame. Returns the number of foot falls (0 or 1 at any sane frame time). */
  step(moved: number, speed: number, grounded: boolean): number {
    if (!grounded || speed < 0.3) {
      // standing: the next step comes soon after setting off, not a whole stride later
      this.way = Math.max(this.way, STRIDE.walk * 0.6);
      return 0;
    }
    this.way += moved;
    const stride = speed >= RUN_FROM ? STRIDE.run : STRIDE.walk;
    if (this.way < stride) return 0;
    this.way = this.way % stride;
    return 1;
  }
}

/** Picks one of `n` variants, never the same twice running. */
export class Variants {
  private last = new Map<string, number>();
  constructor(private random: () => number = Math.random) {}
  pick(family: string, n: number): number {
    if (n <= 1) return 0;
    const before = this.last.get(family) ?? -1;
    let i = Math.floor(this.random() * (before < 0 ? n : n - 1));
    if (before >= 0 && i >= before) i++;
    this.last.set(family, i);
    return i;
  }
}

/** Shares of the car's top speed at which the pretended gearbox shifts up. */
const GEAR_TOPS = [0.13, 0.26, 0.42, 0.62, 1.05];
const HOLD_GEAR = 0.6; // seconds between two shifts
const RISE = 0.12; // seconds to follow rising revs
const FALL = 0.25;

/** The car has no gearbox, so the revs come from a pretended one: they climb in every gear and drop at the shift. */
export class Gearbox {
  gear = 0;
  rpm: number;
  private sinceShift = 10;
  constructor(
    readonly idle: number,
    readonly top: number,
  ) {
    this.rpm = idle;
  }

  /** `v` m/s over ground, `maxSpeed` of the car, `throttle` 0..1. Returns the revs to play. */
  step(dt: number, v: number, maxSpeed: number, throttle: number): number {
    const s = Math.max(0, v) / maxSpeed;
    this.sinceShift += dt;
    let want = GEAR_TOPS.findIndex((t) => s < t);
    if (want < 0) want = GEAR_TOPS.length - 1;
    // shifting down waits until the speed is clearly below the shift point, so that it does not hunt
    if (want < this.gear && s > (GEAR_TOPS[this.gear - 1] ?? 0) * 0.85) want = this.gear;
    if (want !== this.gear && this.sinceShift >= HOLD_GEAR) {
      this.gear += Math.sign(want - this.gear);
      this.sinceShift = 0;
    }
    const from = this.gear === 0 ? 0 : GEAR_TOPS[this.gear - 1]!;
    const t = Math.max(0, Math.min(1.15, (s - from) / (GEAR_TOPS[this.gear]! - from)));
    let target = this.gear === 0 ? this.idle + t * (0.8 * this.top - this.idle) : 0.45 * this.top + t * 0.35 * this.top;
    target = Math.min(this.top, target + Math.max(0, Math.min(1, throttle)) * 0.1 * this.top);
    const k = 1 - Math.exp(-dt / (target > this.rpm ? RISE : FALL));
    this.rpm += (target - this.rpm) * k;
    return this.rpm;
  }

  reset(): void {
    this.gear = 0;
    this.rpm = this.idle;
    this.sinceShift = 10;
  }
}

/** Share of the car's top speed at which each gear of `DrivenGearbox` reaches the highest revs. */
const RATIOS = [0.15, 0.26, 0.4, 0.57, 0.77, 1.08];
export const SHIFT = {
  /** Share of the highest revs at which it shifts up and down: `[foot off, full gas]`. */
  up: [0.48, 0.76],
  down: [0.2, 0.33],
  /** Seconds the engine pulls nothing during a change. */
  cutUp: 0.24,
  cutDown: 0.12,
  /** Seconds until the gearbox believes a changed foot: a tapped key must not shift at every tap. */
  foot: 0.8,
  /** Extra revs at full wheelspin, and the revs that stand under handbrake and gas. */
  spin: 0.18,
  held: 0.6,
};

/** The driver's own gearbox (switch `gearChanges`): shifts late under full gas and early without, and each change is a short gap in the pull. */
export class DrivenGearbox {
  gear = 0;
  rpm: number;
  /** A change began in this step: 1 up, −1 down, else 0. */
  shifted: -1 | 0 | 1 = 0;
  private cut = 0;
  private foot = 0;
  private since = 10;
  constructor(
    readonly idle: number,
    readonly top: number,
  ) {
    this.rpm = idle;
  }

  /** 1 = the engine pulls, 0 = in the middle of a change. */
  get pull(): number {
    return this.cut > 0 ? 0 : 1;
  }

  /** `spin` = m/s of wheelspin, `held` = handbrake and gas together. */
  step(dt: number, v: number, maxSpeed: number, throttle: number, spin = 0, held = false): number {
    const s = Math.max(0, v) / maxSpeed;
    const gas = Math.max(0, Math.min(1, throttle));
    this.foot += (gas - this.foot) * (1 - Math.exp(-dt / SHIFT.foot));
    this.cut = Math.max(0, this.cut - dt);
    this.since += dt;
    this.shifted = 0;
    const at = (k: readonly number[]): number => k[0]! + (k[1]! - k[0]!) * this.foot;
    const revs = s / RATIOS[this.gear]!;
    if (this.since >= HOLD_GEAR) {
      if (revs > at(SHIFT.up) && this.gear < RATIOS.length - 1) this.shifted = 1;
      else if (revs < at(SHIFT.down) && this.gear > 0) this.shifted = -1;
      if (this.shifted) {
        this.gear += this.shifted;
        this.cut = this.shifted > 0 ? SHIFT.cutUp : SHIFT.cutDown;
        this.since = 0;
      }
    }
    let target = Math.max(this.idle, (s / RATIOS[this.gear]!) * this.top) + SHIFT.spin * this.top * Math.max(0, Math.min(1, spin / 9)) * gas;
    if (held && gas > 0.3) target = Math.max(target, SHIFT.held * this.top);
    target = Math.min(this.top, target);
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt / (this.cut > 0 ? 0.07 : target > this.rpm ? RISE : FALL)));
    return this.rpm;
  }
}

/** Sliding tyres on hard ground: `scrub` = the rubbing, there early; `squeal` comes later, wanders in pitch, and hardly in the wet. `time` in seconds. */
export function slideSound(s: number, speed: number, time: number, wet: boolean): { scrub: number; squeal: number; rate: number } {
  const k = Math.max(0, Math.min(1, (s - 0.2) / 0.6));
  return {
    scrub: 0.4 * Math.sqrt(Math.max(0, Math.min(1, s))),
    squeal: k * k * (3 - 2 * k) * (wet ? 0.3 : 1),
    rate: 0.88 + Math.min(0.3, speed / 60) + 0.035 * Math.sin(time * 5.3) + 0.02 * Math.sin(time * 13.7),
  };
}

/**
 * How the loops of an engine (sorted by their recorded revs) are played at `rpm`: every loop at
 * the pitch that makes it sound like `rpm`, and only the two around `rpm` audible, cross-faded at equal power.
 */
export function engineMix(rpm: number, recorded: number[]): { rate: number; gain: number }[] {
  const out = recorded.map((r) => ({ rate: Math.max(0.5, Math.min(2, rpm / r)), gain: 0 }));
  const last = recorded.length - 1;
  if (rpm <= recorded[0]!) out[0]!.gain = 1;
  else if (rpm >= recorded[last]!) out[last]!.gain = 1;
  else {
    const i = recorded.findIndex((r) => r > rpm) - 1;
    const w = Math.log(rpm / recorded[i]!) / Math.log(recorded[i + 1]! / recorded[i]!);
    out[i]!.gain = Math.cos((w * Math.PI) / 2);
    out[i + 1]!.gain = Math.sin((w * Math.PI) / 2);
  }
  return out;
}

/** 0..1: how much the tyres slide. `locked` = the handbrake's hold on the rear axle, `slip` = the tail's angle in radians, `spin` = m/s of wheel spin. */
export function slide(speed: number, locked: number, slip: number, spin: number): number {
  const byLock = speed > 2 ? locked * Math.min(1, speed / 8) : 0;
  const byAngle = Math.max(0, Math.min(1, (Math.abs(slip) - 0.14) / 0.3));
  const bySpin = Math.max(0, Math.min(1, (spin - 1.5) / 5));
  return Math.max(byLock, byAngle, bySpin);
}

/** Which crash sound for the speed lost at an impact (m/s), or null for a touch. */
export function crashKind(lost: number): 'crash_light' | 'crash_medium' | 'crash_hard' | null {
  return lost < 1.5 ? null : lost < 4 ? 'crash_light' : lost < 8 ? 'crash_medium' : 'crash_hard';
}

/** Engine family of the pack for a car profile. */
export const engineFamily = (profile: string): string => (profile === 'hatch' ? 'engine_small_petrol' : profile === 'moped' ? 'engine_moped' : 'engine_large_petrol');
