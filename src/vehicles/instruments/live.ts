// What the instruments show at this moment: the needles' values, the running figures and the lit lamps of the vehicle in
// use. The display while playing steps `live` once per picture, also while it is hidden; the cabin only reads it, so both
// always agree. Speed, revs and handbrake are the vehicle's own; fuel, warmth, oil, volts, air and boost are for show: nothing
// drives differently for them and a tank never runs dry.
import type { VehicleGauge } from '../../core/types';
import { lampOn } from '../../world/night/dark';
import { angleOf } from './draw';
import type { Cluster, Dial, Field, Shows, Sign } from './format';

const KEY = 'rheinewelt.odometer';
/** The town is small and a day lasts half an hour: a tank is gone after some thirty kilometres. */
const THIRSTY = 20;
/** Seconds all warning lamps are lit after the start. */
const CHECK = 1.6;
const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));

interface Kept {
  /** Metres it has gone; metres since the page was loaded. */
  far: number;
  trip: number;
  fuel: number;
  water: number;
  oil: number;
}

/** So many kilometres a vehicle has on it when one meets it, 20,000 to 180,000; the same every time. */
const used = (id: string): number => 20_000 + ([...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 160_001, 7));

export class Live {
  /** The world's hour, 0 … 24, and the air's warmth; main.ts connects them. */
  air: () => { hour: number; degrees: number } = () => ({ hour: 14, degrees: 8 });
  /** Share of the vehicle that is whole. */
  health = 1;
  readonly values: Record<Shows, number> = { speed: 0, revs: 0, fuel: 0.6, water: 60, oilTemperature: 50, oil: 0, boost: 0, air: 0, volts: 13.8, economy: 0, clock: 0, height: 0 };
  readonly lit = new Set<Sign>();
  private kept = new Map<string, Kept>();
  private id = '';
  private since = 0;
  private saved = 0;
  private before = 0;
  private turn = { side: 0, held: 0, off: 0 };
  private gear = 'N';

  /** The vehicle's own numbers, made on first use. */
  private of(id: string): Kept {
    let k = this.kept.get(id);
    if (!k) {
      const far = (stored()[id] ?? used(id)) * 1000;
      this.kept.set(id, (k = { far, trip: 0, fuel: 0.4 + ((far / 1000) % 50) / 100, water: 55, oil: 45 }));
    }
    return k;
  }

  step(id: string, c: Cluster, g: VehicleGauge, gear: { gear: number; rev: number }, dt: number): void {
    const { values: v, lit } = this;
    const k = this.of(id);
    const fresh = id !== this.id;
    if (fresh) {
      this.id = id;
      this.since = 0;
      this.before = g.kmh;
      if (k.fuel < 0.2) k.fuel = 0.92; // somebody has been to the filling station
    }
    this.since += dt;
    const ease = (from: number, to: number, seconds: number): number => (fresh ? to : from + (to - from) * (1 - Math.exp(-dt / seconds)));
    const dead = this.health <= 0;
    const pull = dt > 0 ? clamp((g.kmh - this.before) / 3.6 / dt, -12, 12) : 0; // m/s²
    this.before = g.kmh;

    v.speed = ease(v.speed, g.kmh, 0.07);
    const revs = c.dials.find((d) => d.shows === 'revs');
    const red = revs ? (revs.bands?.[0]?.from ?? revs.most * 0.9) : 6;
    v.revs = ease(v.revs, dead ? 0 : Math.max(c.idle, gear.rev * red), 0.07);
    const metres = (g.kmh / 3.6) * dt;
    k.far += metres;
    k.trip += metres;
    v.economy = ease(v.economy, g.kmh < 4 || pull < -0.8 ? 0 : clamp(c.thirst * (0.6 + g.kmh / 220) + Math.max(0, pull) * 6, 0, 40), 0.5);
    k.fuel = Math.max(0.06, k.fuel - ((metres / 100_000) * c.thirst * THIRSTY) / c.tank);
    v.fuel = ease(v.fuel, k.fuel, 0.8);
    k.water += ((this.health < 0.35 ? 122 : 89) - k.water) * (1 - Math.exp(-dt / 45));
    k.oil += (88 + v.revs * 3 - k.oil) * (1 - Math.exp(-dt / 90));
    v.water = ease(v.water, k.water, 0.8);
    v.oilTemperature = ease(v.oilTemperature, k.oil, 0.8);
    v.oil = ease(v.oil, dead ? 0 : clamp(0.9 + v.revs * 0.75, 0, 4.8), 0.3);
    v.air = ease(v.air, dead ? 4 : clamp(9.4 + Math.min(0, pull) * 0.35, 6.5, 9.4), 1.5);
    v.volts = ease(v.volts, dead ? 12 : 13.9, 0.6);
    v.boost = ease(v.boost, v.revs > 1.8 ? clamp(pull / 5, 0, 1) * 0.9 : 0, 0.25);
    v.clock = this.air().hour % 12;
    v.height = ease(v.height, g.height ?? 0, 0.1);
    this.gear = g.sign !== undefined && !g.height ? g.sign : g.reversing ? 'R' : g.kmh < 1 ? 'N' : String(gear.gear);

    lit.clear();
    if (this.since < CHECK) for (const l of c.lamps) if (!['left', 'right', 'beam', 'lights'].includes(l.sign)) lit.add(l.sign);
    if (g.handbrake) lit.add('brake');
    if (this.health < 0.35) lit.add('engine');
    if (dead) lit.add('oil').add('battery');
    if (k.fuel < 0.12) lit.add('fuel');
    if (v.water > 115) lit.add('water');
    if (lampOn(0.2) > 0.5) lit.add('beam').add('lights');
    // he has no key for them: they go with a slow turn, half a second longer than the wheel is held
    const { turn } = this;
    const side = g.kmh > 3 && g.kmh < 45 && Math.abs(g.steer ?? 0) > 0.2 ? Math.sign(g.steer!) : 0;
    if (side && side === turn.side) turn.held += dt;
    else if (side) Object.assign(turn, { side, held: 0 });
    turn.off = side ? 0.5 : turn.off - dt;
    if (turn.off <= 0) turn.held = 0;
    if (turn.held > 0.3 && this.since % 0.68 < 0.36) lit.add(turn.side > 0 ? 'left' : 'right');

    if ((this.saved += dt) > 10) this.save();
  }

  /** Degrees of a needle now. */
  angle(d: Dial, minute = false): number {
    if (minute) return angleOf(d, (this.values.clock % 1) * d.most);
    return this.id === '' ? (d.needle.rest ?? d.from) : angleOf(d, this.values[d.shows]);
  }

  /** The words of a running field now. */
  text(f: Field): string {
    const k = this.of(this.id);
    const drums = f.kind === 'drums';
    switch (f.shows) {
      case 'odometer': {
        const n = String(Math.floor(k.far / 1000) % 10 ** f.places);
        return drums ? n.padStart(f.places, '0') : n;
      }
      case 'trip': {
        const n = Math.floor(k.trip / 100) % 10 ** (f.places + 1);
        return drums ? String(n).padStart(f.places + 1, '0') : `${Math.floor(n / 10)},${n % 10}`;
      }
      case 'speed':
        return String(Math.round(this.values.speed));
      case 'gear':
        return this.gear;
      case 'clock': {
        const m = Math.floor(this.air().hour * 60);
        return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`;
      }
      case 'outside':
        return `${Math.round(this.air().degrees)}°C`;
    }
  }

  private save(): void {
    this.saved = 0;
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...stored(), ...Object.fromEntries([...this.kept].map(([id, k]) => [id, Math.round(k.far) / 1000])) }));
    } catch {
      // no store: they count for this visit only
    }
  }
}

function stored(): Record<string, number> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return all && typeof all === 'object' ? (all as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export const live = new Live();
