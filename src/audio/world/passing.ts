// The other cars, heard: traffic, buses, the police and the rivals of a race. Each of the nearest few
// has an engine that follows its speed and load, and tyres, from its side of the listener, with the
// pitch rising as it comes and falling as it goes. Trams and trains have src/traffic/rails/sounds.ts.
import { kindOf } from '../../vehicles/kinds';
import type { LoopVoice, SoundBank } from './bank';
import { Gearbox, engineMix } from './rules';

/** One vehicle of the traffic's simulation, as far as it is heard. */
export interface TrafficCar {
  readonly id: number;
  readonly kind: { readonly id: string };
  x: number;
  z: number;
  heading: number;
  /** m/s, and m/s². */
  v: number;
  a: number;
  /** Knocked off its way: the engine is off. */
  loose: boolean;
}
/** A rival or a police car. `kind` = its vehicle kind, where the giver knows it. */
export interface OtherCar {
  x: number;
  z: number;
  heading: number;
  speed: number;
  kind?: string;
}
export interface Cars {
  sim: { vehicles: readonly TrafficCar[] };
  others(): readonly OtherCar[];
}

/** How a kind of vehicle sounds. */
export interface Voicing {
  engine: string;
  pitch: number;
  /** Of the engine, beside the recording's own level. */
  loud: number;
  tyres: number;
  /** m/s at which the last gear ends. */
  top: number;
  /** Metres at which it can no longer be heard. */
  reach: number;
}

export const MOST_CARS = 5;
const EACH = 0.05; // seconds between two looks
const REF = 6; // metres up to which a car is at its full level
const SOUND = 343; // m/s

const EVERYDAY = { loud: 0.5, tyres: 0.8, top: 48, reach: 90 };
const TRAFFIC: Record<string, Voicing> = {
  car_hatch_a: { ...EVERYDAY, engine: 'engine_small_petrol', pitch: 1 },
  car_hatch_b: { ...EVERYDAY, engine: 'engine_small_petrol', pitch: 0.95 },
  car_small_b: { ...EVERYDAY, engine: 'engine_small_petrol', pitch: 1.1 },
  car_estate_a: { ...EVERYDAY, engine: 'engine_large_petrol', pitch: 0.95 },
  car_saloon_a: { ...EVERYDAY, engine: 'engine_large_petrol', pitch: 1 },
  car_van_a: { ...EVERYDAY, engine: 'engine_diesel_van', pitch: 1.1 },
  car_taxi: { ...EVERYDAY, engine: 'engine_diesel_van', pitch: 1.15 },
  van_delivery: { ...EVERYDAY, engine: 'engine_diesel_van', pitch: 1, loud: 0.6 },
};
const COACH: Voicing = { engine: 'engine_bus', pitch: 1, loud: 0.9, tyres: 1, top: 24, reach: 120 };

/** Null for what has sounds of its own (bicycles) or none. */
export const voicingOf = (kind: string): Voicing | null => TRAFFIC[kind] ?? (kind.startsWith('bus') ? COACH : null);

/** Louder and higher than the street. Without a known kind, two rivals still do not sound the same. */
export function rivalVoicing(kind: string | undefined, seat: number): Voicing {
  const base = { loud: 1.25, tyres: 1, reach: 220 };
  if (kind) {
    const k = kindOf(kind);
    return { ...base, engine: k.sounds.engine ?? 'engine_large_petrol', pitch: (k.sounds.pitch ?? 1) * 1.04, top: k.profile.maxSpeed };
  }
  return { ...base, engine: seat % 3 === 1 ? 'engine_small_petrol' : 'engine_large_petrol', pitch: [1.16, 1.1, 1.04, 1.24][seat % 4]!, top: 62 };
}

/** Level at a distance: full up to `REF`, then falling as in the open, silent at `reach`. */
export function carLevel(distance: number, reach: number): number {
  if (distance >= reach) return 0;
  const edge = 1 - Math.max(0, distance - 0.6 * reach) / (0.4 * reach);
  return Math.min(1, REF / Math.max(distance, 0.1)) * edge;
}

/** Factor on the pitch for a source that goes away at `away` m/s (negative = comes nearer). */
export const doppler = (away: number): number => Math.max(0.75, Math.min(1.35, SOUND / (SOUND + Math.max(-90, away))));

/** The wind of a car that goes by close and fast, on top of its tyres: 0..1. */
export const passRush = (distance: number, relative: number): number => Math.max(0, 1 - distance / 18) * Math.max(0, Math.min(1, (relative - 9) / 30));

export interface Heard {
  key: string;
  distance: number;
  voicing: Voicing;
}
/** The few that are played: the loudest where the listener stands. One that is already heard keeps its place against an equal. */
export function choose<T extends Heard>(all: readonly T[], playing: { has(key: string): boolean }, most = MOST_CARS): T[] {
  const weight = (c: T): number => carLevel(c.distance, c.voicing.reach) * c.voicing.loud * (playing.has(c.key) ? 1.3 : 1);
  return all.filter((c) => c.distance < c.voicing.reach).sort((a, b) => weight(b) - weight(a)).slice(0, most);
}

/** Gives rivals and police cars, which come as places without names, the same name from look to look. */
export class Names {
  private known: { key: string; x: number; z: number }[] = [];
  private last = 0;
  name(list: readonly OtherCar[], dt: number): string[] {
    const free = new Set(this.known);
    const now = list.map((c) => {
      let best: { key: string; x: number; z: number } | null = null;
      let least = 4 + Math.abs(c.speed) * dt * 2;
      for (const k of free) {
        const d = Math.hypot(k.x - c.x, k.z - c.z);
        if (d < least) [best, least] = [k, d];
      }
      if (best) free.delete(best);
      return { key: best?.key ?? `other-${this.last++}`, x: c.x, z: c.z };
    });
    this.known = now;
    return now.map((k) => k.key);
  }
}

interface Candidate extends Heard {
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  /** 0..1, or null: from the change of speed. */
  throttle: number | null;
}
interface Voice {
  family: string;
  engine: LoopVoice[];
  recorded: number[];
  tyre: LoopVoice | null;
  tone: BiquadFilterNode;
  side: StereoPannerNode;
  box: Gearbox;
  speed: number;
  throttle: number;
}

export class Passing {
  private out: GainNode;
  private doors: BiquadFilterNode;
  private voices = new Map<string, Voice>();
  private names = new Names();
  private since = 0;
  private me = { x: 0, z: 0, vx: 0, vz: 0, set: false };
  private list: Candidate[] = [];

  constructor(
    private bank: SoundBank,
    private cars: () => Cars | null,
  ) {
    const { ctx, effects } = bank.mixer;
    this.out = ctx.createGain();
    this.doors = ctx.createBiquadFilter();
    this.doors.type = 'lowpass';
    this.doors.frequency.value = 20000;
    this.doors.Q.value = 0.4;
    this.doors.connect(this.out).connect(effects);
  }

  /** Once per drawn frame. `heading`: the direction looked in, 0 = north, positive = left. */
  update(dt: number, p: { x: number; z: number; closed: boolean }, heading: number): void {
    this.since += dt;
    if (this.since < EACH) return;
    const step = this.since;
    this.since = 0;
    const { me } = this;
    const [mx, mz] = [(p.x - me.x) / step, (p.z - me.z) / step];
    // a jump across the map is no speed
    const real = me.set && Math.hypot(mx, mz) < 120;
    Object.assign(me, { x: p.x, z: p.z, vx: real ? mx : 0, vz: real ? mz : 0, set: true });
    const { ctx } = this.bank.mixer;
    this.doors.frequency.setTargetAtTime(p.closed ? 3200 : 20000, ctx.currentTime, 0.1);
    this.out.gain.setTargetAtTime(p.closed ? 0.8 : 1, ctx.currentTime, 0.1);

    const chosen = choose(this.around(step), this.voices);
    for (const [key, v] of this.voices) {
      if (chosen.some((c) => c.key === key)) continue;
      this.end(v);
      this.voices.delete(key);
    }
    for (const c of chosen) this.play(c, step, heading);
  }

  private around(step: number): Candidate[] {
    const { me, list } = this;
    list.length = 0;
    const cars = this.cars();
    if (!cars) return list;
    const add = (key: string, voicing: Voicing, x: number, z: number, heading: number, speed: number, throttle: number | null): void => {
      const distance = Math.hypot(x - me.x, z - me.z);
      if (distance < voicing.reach) list.push({ key, voicing, distance, x, z, vx: -Math.sin(heading) * speed, vz: -Math.cos(heading) * speed, speed: Math.abs(speed), throttle });
    };
    for (const v of cars.sim.vehicles) {
      const voicing = v.loose ? null : voicingOf(v.kind.id);
      if (voicing) add(`t${v.id}`, voicing, v.x, v.z, v.heading, v.v, Math.max(0, Math.min(1, 0.25 + v.a / 2)));
    }
    const others = cars.others();
    const names = this.names.name(others, step);
    others.forEach((r, i) => add(names[i]!, rivalVoicing(r.kind, Number(names[i]!.slice(6))), r.x, r.z, r.heading, r.speed, null));
    return list;
  }

  private begin(c: Candidate): Voice | null {
    const { bank } = this;
    const { ctx } = bank.mixer;
    // two of the four recordings are enough beside one's own engine
    const ids = [`${c.voicing.engine}_low`, `${c.voicing.engine}_high`];
    if (!ids.every((id) => bank.ready(id)) || !bank.ready('tyre_asphalt')) {
      void bank.preload([...ids, 'tyre_asphalt']);
      return null;
    }
    const side = ctx.createStereoPanner();
    side.connect(this.doors);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.connect(side);
    const recorded = ids.map((id) => bank.def(id)!.rpm!);
    const idle = bank.def(`${c.voicing.engine}_idle`)?.rpm ?? recorded[0]! / 2;
    return {
      family: c.voicing.engine, engine: ids.map((id) => bank.loop(id, tone, Math.random())!), recorded, tyre: bank.loop('tyre_asphalt', side, Math.random()),
      tone, side, box: new Gearbox(idle, recorded[1]! * 1.15), speed: c.speed, throttle: 0.3,
    };
  }

  private play(c: Candidate, step: number, heading: number): void {
    let v = this.voices.get(c.key);
    if (!v) {
      const made = this.begin(c);
      if (!made) return;
      this.voices.set(c.key, (v = made));
    }
    const { me } = this;
    const t = this.bank.mixer.ctx.currentTime;
    const { voicing, distance: d } = c;
    const [dx, dz] = [c.x - me.x, c.z - me.z];
    const [rx, rz] = [c.vx - me.vx, c.vz - me.vz];
    const shift = d > 1 ? doppler((rx * dx + rz * dz) / d) : 1;
    const want = c.throttle ?? Math.max(0.15, Math.min(1, 0.45 + (c.speed - v.speed) / step / 6));
    v.throttle += (want - v.throttle) * Math.min(1, step / 0.25);
    v.speed = c.speed;
    const level = carLevel(d, voicing.reach);
    const mix = engineMix(v.box.step(step, c.speed, voicing.top, v.throttle), v.recorded);
    const load = 0.5 + 0.5 * v.throttle;
    v.engine.forEach((l, i) => l.set(mix[i]!.gain * load * level * voicing.loud, mix[i]!.rate * voicing.pitch * shift, 0.18));
    const roll = Math.min(1.4, c.speed / 14) * voicing.tyres + 1.2 * passRush(d, Math.hypot(rx, rz));
    v.tyre?.set(roll * level, Math.min(2.2, 0.7 + c.speed / 30) * shift, 0.18);
    // far away the treble is lost in the air
    v.tone.frequency.setTargetAtTime((1600 + 5400 * v.throttle) / (1 + d / 80), t, 0.08);
    const right = d > 0.5 ? (dx * Math.cos(heading) - dz * Math.sin(heading)) / d : 0;
    v.side.pan.setTargetAtTime(0.85 * right * Math.min(1, d / 5), t, 0.05);
  }

  private end(v: Voice): void {
    for (const l of [...v.engine, v.tyre]) l?.stop(0.3);
    const { side, tone } = v;
    setTimeout(() => (tone.disconnect(), side.disconnect()), 1000);
  }

  state(): Record<string, unknown> {
    return Object.fromEntries([...this.voices].map(([key, v]) => [key, { family: v.family, rpm: Math.round(v.box.rpm), engine: +Math.max(...v.engine.map((l) => l.level)).toFixed(3), tyre: +(v.tyre?.level ?? 0).toFixed(3) }]));
  }
}
