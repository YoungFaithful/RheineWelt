// Fishing, the rules without a picture: hold and let go to cast, wait for the float to go under, strike, then a tug of war.
// Every fish goes back into the water. Pure: time and chance come from outside.
import kinds from '@region/content/waterside/fish.json';

export type Water = 'river' | 'lake';

export interface Kind {
  id: string;
  name: string;
  /** Kilograms: a small one and the largest that lives there. */
  kg: readonly [number, number];
  in: readonly Water[];
  /** Bites more by night or by day; left out: no matter. */
  when?: 'night' | 'day';
  /** How often, against the others. */
  often: number;
  /** How hard it pulls, 1 = a perch. */
  pull: number;
  /** Length for its height, and its colours: back, belly, fins. */
  shape: { slim: number; back: string; belly: string; fins: string };
  word: string;
}

/** Which fish lives in which water here. */
export const KINDS = kinds as unknown as readonly Kind[];
export const kindBy = (id: string): Kind | undefined => KINDS.find((k) => k.id === id);

/** Which one bites. Heavy ones are rare, and a long cast helps a little. */
export function bites(water: Water, night: boolean, metres: number, random: () => number): { kind: Kind; kg: number } {
  const list = KINDS.filter((k) => k.in.includes(water)).map((k) => ({ k, n: k.often * (!k.when ? 1 : (k.when === 'night') === night ? 1.6 : 0.4) * (k.pull > 1.35 ? 0.6 + metres / 30 : 1) }));
  let dice = random() * list.reduce((s, l) => s + l.n, 0);
  const { k } = list.find((l) => (dice -= l.n) <= 0) ?? list[list.length - 1]!;
  const [low, high] = k.kg;
  return { kind: k, kg: Math.round((low + (high - low) * random() ** 3) * 100) / 100 };
}

export const CAST = { least: 5, most: 24, sweep: 1.15, fly: 0.9 } as const;
export const LINE = { breaks: 0.45, slack: 2 } as const;
export type Lost = 'early' | 'late' | 'broke' | 'slack';
export type Phase = 'ready' | 'wind' | 'fly' | 'wait' | 'bite' | 'fight' | 'landed' | 'lost';

export class Fishing {
  phase: Phase = 'ready';
  /** Seconds in this phase. */
  t = 0;
  power = 0;
  /** Where the float lies, metres from the bank; in the fight how far the fish still is. */
  metres = 0;
  /** The line: 0 hangs, 1 is about to break. */
  tension = 0;
  /** The fish pulls away now. */
  pulls = false;
  lost: Lost | null = null;
  fish: { kind: Kind; kg: number } | null = null;
  /** The float twitches: 0 … 1. */
  twitch = 0;
  private nibbles: number[] = [];
  private bite = 0;
  private window = 0;
  private strain = 0;
  private slack = 0;
  private turn = 0;

  constructor(private water: Water, private night: () => boolean, private random: () => number = Math.random) {}

  private to(phase: Phase): void {
    this.phase = phase;
    this.t = 0;
  }
  private lose(why: Lost): void {
    this.lost = why;
    this.to('lost');
  }
  again(): void {
    Object.assign(this, { fish: null, lost: null, tension: 0, metres: 0, twitch: 0, power: 0 });
    this.to('ready');
  }

  /** `pressed`: went down in this step; `held`: is down. */
  step(dt: number, pressed: boolean, held: boolean): void {
    this.t += dt;
    const r = this.random;
    switch (this.phase) {
      case 'ready':
        if (pressed) this.to('wind');
        return;
      case 'wind': {
        const k = (this.t / CAST.sweep) % 2;
        this.power = k < 1 ? k : 2 - k;
        if (held) return;
        this.metres = CAST.least + (CAST.most - CAST.least) * this.power;
        return this.to('fly');
      }
      case 'fly':
        if (this.t < CAST.fly) return;
        this.nibbles = Array.from({ length: Math.floor(r() * 4) }, (_, i) => 1.4 + i * 1.3 + r() * 0.7);
        this.bite = (this.nibbles[this.nibbles.length - 1] ?? 0.8) + 1.2 + r() * 2.8;
        this.window = 1.1 + r() * 0.65;
        return this.to('wait');
      case 'wait': {
        const near = this.nibbles.find((n) => this.t >= n && this.t < n + 0.45);
        this.twitch = near === undefined ? 0 : Math.sin(((this.t - near) / 0.45) * Math.PI);
        // striking at a nibble scares it; while nothing happens the key only brings the line in
        if (pressed) return near === undefined ? this.again() : this.lose('early');
        if (this.t >= this.bite) {
          this.fish = bites(this.water, this.night(), this.metres, r);
          this.to('bite');
        }
        return;
      }
      case 'bite':
        this.twitch = 1;
        if (pressed) {
          Object.assign(this, { tension: 0.45, strain: 0, slack: 0, pulls: false, turn: 0.8, twitch: 0 });
          return this.to('fight');
        }
        if (this.t > this.window) this.lose('late');
        return;
      case 'fight':
        return this.fight(dt, held);
      default:
    }
  }

  private fight(dt: number, held: boolean): void {
    const { kind } = this.fish!;
    if ((this.turn -= dt) <= 0) {
      this.pulls = !this.pulls;
      this.turn = this.pulls ? 0.7 + this.random() * 0.5 * kind.pull : 0.9 + this.random() * 1.2;
    }
    if (held) {
      this.metres -= dt * (this.pulls ? 0.6 : 3.4) / (0.6 + 0.4 * kind.pull);
      this.tension += dt * (this.pulls ? 1.05 * kind.pull : 0.16);
    } else {
      this.metres += dt * (this.pulls ? 1.1 * kind.pull : 0);
      this.tension -= dt * (this.pulls ? 0.45 : 0.75);
    }
    this.metres = Math.min(CAST.most + 8, this.metres);
    this.tension = Math.min(1.15, Math.max(0, this.tension));
    this.strain = this.tension >= 1 ? this.strain + dt : 0;
    this.slack = this.tension <= 0.02 ? this.slack + dt : 0;
    if (this.strain > LINE.breaks) return this.lose('broke');
    if (this.slack > LINE.slack) return this.lose('slack');
    if (this.metres <= 1) this.to('landed');
  }
}

/** What is known of the fish he has had: how many, and the heaviest. */
export type Album = Record<string, { n: number; kg: number }>;
export function enter(album: Album, id: string, kg: number): { fresh: boolean; best: boolean } {
  const was = album[id];
  album[id] = { n: (was?.n ?? 0) + 1, kg: Math.max(was?.kg ?? 0, kg) };
  return { fresh: !was, best: !was || kg > was.kg };
}
export function readAlbum(raw: unknown): Album {
  const out: Album = {};
  if (raw && typeof raw === 'object') for (const [id, v] of Object.entries(raw as Album)) if (kindBy(id) && typeof v?.n === 'number' && typeof v.kg === 'number') out[id] = { n: v.n, kg: v.kg };
  return out;
}
export const weight = (kg: number): string => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(1).replace('.', ',')} kg`);
