// Stunt jumps by numbers: when a hop is a jump, how far it went, how slow time runs meanwhile, and which moment
// of the drive the "again" key goes back to. No three.js, no physics: tests/unit/stunts.test.ts.
import type { GroundAt } from '../../../core/types';

export const STUNT = {
  /** m/s over ground at take-off; slower is falling off something. */
  speed: 9,
  /** A jump lasts at least this many seconds and gets this high above the ground: a kerb, a tram track or a hump does neither. */
  air: 0.7,
  height: 0.5,
  /** Seconds after touching down until it is known whether the car stays on its wheels. */
  settle: 0.7,
  /** Seconds before the take-off, or before the slide began, that "again" goes back to. */
  before: { jump: 1.8, drift: 1.3 },
  /** Seconds after a jump or a missed drift in which "again" still means it. */
  offer: 45,
} as const;

/** What the car does in one physics step. */
export interface Step {
  x: number;
  /** Height of the wheels' lowest point when the springs are at rest. */
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Wheels on the ground, 0 … 4. */
  wheels: number;
  /** 1 = upright, −1 = on its roof. */
  up: number;
  /** It was put somewhere else in this step. */
  moved: boolean;
}

export interface Jump {
  /** Take-off. */
  x: number;
  z: number;
  heading: number;
  /** Metres over ground from take-off to the first touch, seconds between them, and the greatest height of the wheels above the ground. */
  distance: number;
  time: number;
  height: number;
  /** Came down on its wheels and stayed on them. */
  clean: boolean;
}

/**
 * The surface the wheels would meet below a height: the floor of a tunnel, the deck of a bridge, the road. The terrain
 * alone will not do, a tunnel is dug metres deeper than its floor. `down`: metres straight down to the first thing a wheel
 * stands on, null where there is none; there `stand` answers.
 */
export const floorUnder = (down: (x: number, y: number, z: number) => number | null, stand: GroundAt): GroundAt => (x, z, from) => {
  if (from === undefined) return stand(x, z);
  const top = from + 1; // above a car that sinks into the road within a step, below the ceiling of a tunnel
  const d = down(x, top, z);
  return d === null ? stand(x, z, from) : top - d;
};

/** Where a thrown car comes down: seconds from now, its greatest height above the ground, and the place. */
export function flight(s: Step, groundAt: GroundAt): { time: number; height: number; x: number; y: number; z: number } {
  const dt = 0.05;
  let [x, y, z, vy, height] = [s.x, s.y, s.z, s.vy, 0];
  for (let t = dt; t < 5; t += dt) {
    vy -= 9.81 * dt;
    x += s.vx * dt;
    y += vy * dt;
    z += s.vz * dt;
    const g = groundAt(x, z, y + 1);
    if (g === null || y <= g) return { time: t, height, x, y: g ?? y, z };
    height = Math.max(height, y - g);
  }
  return { time: 5, height, x, y, z };
}

/** The upright of the ground at a place, over about the length of a car: what the car should land square on. */
export function uprightAt(at: { x: number; y: number; z: number }, groundAt: GroundAt): { x: number; y: number; z: number } {
  const h = (dx: number, dz: number): number => groundAt(at.x + dx, at.z + dz, at.y + 1.5) ?? at.y;
  const n = { x: (h(-1.5, 0) - h(1.5, 0)) / 3, y: 1, z: (h(0, -1.5) - h(0, 1.5)) / 3 };
  const l = Math.hypot(n.x, n.y, n.z);
  return { x: n.x / l, y: n.y / l, z: n.z / l };
}

export type JumpEvent = { kind: 'up'; left: number } | { kind: 'down' } | { kind: 'done'; jump: Jump } | { kind: 'off' };

/** Watches one car: tells when a real jump begins, when it touches down and what it was. */
export class JumpWatch {
  /** 'air' = off the ground, not known yet what it is; 'jump' = a real one; 'landed' = down, waiting to see it stays upright. */
  phase: 'ground' | 'air' | 'jump' | 'landed' = 'ground';
  /** Seconds until it comes down, worked out anew in every step of a jump. */
  left = 0;
  /** Upright of the ground where it will come down. */
  square = { x: 0, y: 1, z: 0 };
  private from = { x: 0, z: 0, heading: 0 };
  private time = 0;
  private height = 0;
  private since = 0;
  private done: Jump | null = null;

  reset(): void {
    this.phase = 'ground';
    this.left = 0;
    this.done = null;
  }

  step(dt: number, s: Step, groundAt: GroundAt): JumpEvent | null {
    if (s.moved) {
      const was = this.phase;
      this.reset();
      return was === 'jump' || was === 'landed' ? { kind: 'off' } : null;
    }
    if (this.phase === 'landed') {
      this.since += dt;
      if (this.since < STUNT.settle) return null;
      const jump = { ...this.done!, clean: s.up > 0.7 };
      this.reset();
      return { kind: 'done', jump };
    }
    const g = groundAt(s.x, s.z, s.y + 1);
    // a car on its roof or side has no wheel on the ground either, and is not flying
    const lies = s.wheels === 0 && g !== null && s.y - g < 0.25 && s.up < 0.5;
    if (s.wheels > 0 || lies) {
      const flew = this.phase === 'jump';
      // the tail touched the crest once more: the jump begins, if at all, after that
      if (flew && this.time < STUNT.air / 2) {
        this.reset();
        return { kind: 'off' };
      }
      if (this.phase === 'ground' || !flew) {
        this.reset();
        return null;
      }
      this.done = { ...this.from, distance: Math.hypot(s.x - this.from.x, s.z - this.from.z), time: this.time, height: this.height, clean: false };
      this.phase = 'landed';
      this.since = 0;
      this.left = 0;
      return { kind: 'down' };
    }
    // ---- in the air
    if (this.phase === 'ground') {
      this.phase = 'air';
      this.from = { x: s.x, z: s.z, heading: Math.atan2(-s.vx, -s.vz) };
      this.time = this.height = 0;
    }
    this.time += dt;
    if (g !== null) this.height = Math.max(this.height, s.y - g);
    const ahead = flight(s, groundAt);
    this.left = ahead.time;
    if (this.phase === 'jump') this.square = uprightAt(ahead, groundAt);
    if (this.phase === 'air' && this.time > 0.1 && Math.hypot(s.vx, s.vz) >= STUNT.speed && this.time + ahead.time >= STUNT.air && Math.max(this.height, ahead.height) >= STUNT.height) {
      this.phase = 'jump';
      return { kind: 'up', left: ahead.time };
    }
    return null;
  }
}

// ------------------------------------------------------------------ slow motion
export const SLOW = {
  /** How fast time runs in the middle of a jump. */
  factor: 0.35,
  /** Real seconds to get there and back. */
  ease: 0.18,
  /** Real seconds it lasts at most, however long the jump. */
  most: 2.2,
  /** Seconds of the game before the landing at which the driver gets time and view back. */
  back: 0.22,
} as const;

/** How fast time runs, and how far the picture has gone to the side camera; both move in real time. */
export class SlowMotion {
  /** 1 = as always. */
  pace = 1;
  /** 0 = behind the car, 1 = beside it. */
  side = 0;
  private lasted = 0;
  private flying = false;

  constructor(private slow = true) {}

  begin(): void {
    this.flying = true;
    this.lasted = 0;
  }

  /** `left`: seconds of the game until the car comes down, 0 = it is down. */
  update(real: number, left: number): number {
    if (left < SLOW.back) this.flying = false;
    if (this.flying) this.lasted += real;
    const on = this.flying && this.lasted < SLOW.most;
    const go = (now: number, to: number, seconds: number): number => (now < to ? Math.min(to, now + real / seconds) : Math.max(to, now - real / seconds));
    this.pace = this.slow ? go(this.pace, on ? SLOW.factor : 1, SLOW.ease / (1 - SLOW.factor)) : 1;
    this.side = go(this.side, this.flying ? 1 : 0, 0.3);
    return this.pace;
  }

  stop(): void {
    this.flying = false;
    this.pace = 1;
    this.side = 0;
  }
}

// ------------------------------------------------------------------ the way back
/** The last seconds of a drive, a moment every tenth of a second; "again" picks one of them. */
export class Trail<T> {
  private list: { t: number; at: T }[] = [];
  private now = 0;

  constructor(private seconds = 8, private every = 0.1) {}

  clear(): void {
    this.list = [];
  }

  /** `take` is asked only when a moment is due. */
  step(dt: number, take: () => T | null): void {
    this.now += dt;
    if (this.now - (this.list[this.list.length - 1]?.t ?? -Infinity) < this.every - 1e-6) return;
    const at = take();
    if (at === null) return;
    this.list.push({ t: this.now, at });
    while (this.list.length && this.now - this.list[0]!.t > this.seconds) this.list.shift();
  }

  /** The moment about `ago` seconds back; the oldest there is when the drive is younger than that. */
  back(ago: number): T | null {
    let best: T | null = null;
    for (const m of this.list) {
      if (this.now - m.t < ago && best !== null) break;
      best = m.at;
      if (this.now - m.t <= ago) break;
    }
    return best;
  }
}

/** Slides that went wrong: a knock, or the car came round. */
export const MISSED = { angle: 0.3, speed: 11, least: 0.2, round: 1.75, after: 0.5 } as const;

export class SlideWatch {
  /** Seconds the slide has lasted; 0 = none. */
  lasted = 0;
  private over = 0;
  /** A missed one is over when the car runs straight again: what follows the knock is no new slide. */
  private spoilt = false;

  reset(): void {
    this.lasted = this.over = 0;
    this.spoilt = false;
  }

  /** 'begin' once per slide, 'missed' when it ended badly. */
  step(dt: number, s: { slip: number; speed: number; wheels: number; hit: boolean }): 'begin' | 'missed' | null {
    const slip = Math.abs(s.slip);
    const real = this.lasted >= MISSED.least;
    if (real && (s.hit || (slip > MISSED.round && s.speed > 1.5))) {
      this.reset();
      this.spoilt = true;
      return 'missed';
    }
    if (this.spoilt) {
      if (slip < MISSED.angle / 2 || s.speed < 1) this.reset();
      return null;
    }
    // one goes on while it is held, and is remembered for a moment after it: the wall comes right behind the bend
    if (slip > MISSED.angle && s.wheels > 0 && (this.lasted > 0 ? s.speed > 3 : s.speed > MISSED.speed)) {
      this.over = 0;
      const first = this.lasted === 0;
      this.lasted += dt;
      return first ? 'begin' : null;
    }
    if (this.lasted > 0 && (this.over += dt) > MISSED.after) this.reset();
    return null;
  }
}

// ------------------------------------------------------------------ places and records
export interface Place {
  id: string;
  name: string;
  /** Take-off, and the way one comes. */
  x: number;
  z: number;
  /** Radians, the game's heading. */
  heading: number;
  /** Metres of free run-up before it. */
  run: number;
}

/** The own ground of a jump place, metres: behind the start of the run-up, beyond the take-off (flight and roll), to either side. */
export const OWN_GROUND = { behind: 10, beyond: 80, side: 12 };

/** Inside the marked run-up or landing ground of one of these places. */
export const onOwnGround = (x: number, z: number, places: readonly Place[]): boolean =>
  places.some((p) => {
    const [dx, dz, s, c] = [x - p.x, z - p.z, Math.sin(p.heading), Math.cos(p.heading)];
    const ahead = -dx * s - dz * c;
    return ahead > -p.run - OWN_GROUND.behind && ahead < OWN_GROUND.beyond && Math.abs(dx * c - dz * s) < OWN_GROUND.side;
  });

/** Best jumps by place: the known ones by their id, any other spot by where it is. */
export type Records = Record<string, { distance: number; time: number; height: number }>;

const turn = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const NEAR = 40;
/** Spots of the player's own that are kept; the shortest one goes first. */
export const OWN_SPOTS = 60;

export function placeOf(jump: { x: number; z: number; heading: number }, places: readonly Place[]): Place | null {
  return places.find((p) => Math.hypot(p.x - jump.x, p.z - jump.z) < NEAR && turn(p.heading, jump.heading) < 0.9) ?? null;
}

/** The key a jump's record is kept under: a known place, a spot jumped at before, or a new one. */
export function keyFor(jump: { x: number; z: number; heading: number }, places: readonly Place[], records: Records): string {
  const known = placeOf(jump, places);
  if (known) return known.id;
  for (const key of Object.keys(records)) {
    const m = /^@(-?\d+),(-?\d+),(-?\d+)$/.exec(key);
    if (m && Math.hypot(Number(m[1]) - jump.x, Number(m[2]) - jump.z) < NEAR && turn((Number(m[3]) * Math.PI) / 180, jump.heading) < 0.9) return key;
  }
  return `@${Math.round(jump.x)},${Math.round(jump.z)},${Math.round((jump.heading * 180) / Math.PI)}`;
}

/** What the "again" key goes back to: a jump always, a missed drift and the start of a race only with the switch `againKey`. */
export const goesBack = (to: 'jump' | 'drift' | 'race', againKey: boolean): boolean => to === 'jump' || againKey;

/** A new best is further by at least this much (metres): the plate shows one decimal. */
const FURTHER = 0.1;

/** Enters a clean jump. `before` = the best distance until now, null = the first one there. */
export function enter(records: Records, key: string, jump: Jump): { best: boolean; before: number | null } {
  const before = records[key]?.distance ?? null;
  const best = jump.clean && (before === null || jump.distance >= before + FURTHER);
  if (best) {
    const r = (n: number): number => Math.round(n * 100) / 100;
    records[key] = { distance: r(jump.distance), time: r(jump.time), height: r(jump.height) };
    const own = Object.keys(records).filter((k) => k.startsWith('@') && k !== key);
    if (own.length >= OWN_SPOTS) delete records[own.reduce((a, b) => (records[b]!.distance < records[a]!.distance ? b : a))];
  }
  return { best, before };
}

export function readRecords(raw: unknown): Records {
  const out: Records = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, v] of Object.entries(raw as Record<string, Partial<Records[string]> | null>)) {
    if (v && [v.distance, v.time, v.height].every((n) => typeof n === 'number' && Number.isFinite(n))) out[key] = { distance: v.distance!, time: v.time!, height: v.height! };
  }
  return out;
}
