// Titschen, the rules without a picture: hold to wind up, let go when the arm is flat. One key, one number.

export interface Stone {
  name: string;
  /** How well it flies: 1 = the flattest of the bank. */
  flat: number;
  /** Seconds the arm takes to and fro, and where on its way it is flat (0 … 1). */
  sweep: number;
  sweet: number;
}
const STONES: readonly Stone[] = [
  { name: 'Flacher Kiesel', flat: 1, sweep: 1.1, sweet: 0.8 },
  { name: 'Dachschiefer', flat: 1.1, sweep: 0.8, sweet: 0.72 },
  { name: 'Dicker Brocken', flat: 0.72, sweep: 1.35, sweet: 0.86 },
  { name: 'Scherbe vom Blumentopf', flat: 0.9, sweep: 0.95, sweet: 0.64 },
  { name: 'Flusskiesel, spiegelglatt', flat: 1.05, sweep: 0.9, sweet: 0.76 },
];
export const THROWS = STONES.length;
export const MEDALS = [
  { hops: 10, name: 'Gold' },
  { hops: 7, name: 'Silber' },
  { hops: 4, name: 'Bronze' },
] as const;
export const medalOf = (hops: number): string | null => MEDALS.find((m) => hops >= m.hops)?.name ?? null;

/** Hops for an arm at `power` when it lets go; `luck` 0 … 1 is worth one hop at most. */
export function hopsOf(stone: Stone, power: number, luck: number): number {
  const q = Math.max(0, 1 - Math.abs(power - stone.sweet) / 0.34);
  return Math.max(0, Math.floor(q ** 1.5 * 11.6 * stone.flat + luck * q));
}

/** Metres from the bank at which it touches the water, each leap shorter than the last; the last number is where it sinks. */
export function touches(hops: number): number[] {
  const out = [5.5];
  let leap = 5.2;
  for (let i = 0; i < hops; i++) {
    out.push(out[out.length - 1]! + leap);
    leap = Math.max(0.5, leap * 0.8);
  }
  return out;
}

export class Titschen {
  phase: 'ready' | 'wind' | 'fly' | 'sunk' | 'over' = 'ready';
  t = 0;
  power = 0;
  thrown = 0;
  best = 0;
  /** Of the stone in the air. */
  hops = 0;
  /** Counted so far. */
  count = 0;
  way: number[] = [];
  /** Metres from the bank, and height over the water. */
  at = { metres: 0, high: 1 };
  private leg = 0;

  constructor(private random: () => number = Math.random) {}

  get stone(): Stone {
    return STONES[Math.min(this.thrown, STONES.length - 1)]!;
  }
  private to(p: Titschen['phase']): void {
    this.phase = p;
    this.t = 0;
  }
  /** Returns 'hop' when it touches the water and goes on, 'sink' when it stays there. */
  step(dt: number, pressed: boolean, held: boolean): 'hop' | 'sink' | null {
    this.t += dt;
    if (this.phase === 'ready') {
      if (pressed) this.to('wind');
    } else if (this.phase === 'wind') {
      const k = (this.t / this.stone.sweep) % 2;
      this.power = k < 1 ? k : 2 - k;
      if (held) return null;
      this.hops = hopsOf(this.stone, this.power, this.random());
      this.way = touches(this.hops);
      this.leg = 0;
      this.count = 0;
      this.to('fly');
    } else if (this.phase === 'fly') {
      const [a, b] = [this.leg ? this.way[this.leg - 1]! : 0, this.way[this.leg]!];
      const time = this.leg ? 0.1 + (b - a) / 16 : 0.42;
      const k = Math.min(1, this.t / time);
      this.at = { metres: a + (b - a) * k, high: this.leg ? 4 * k * (1 - k) * (b - a) * 0.085 : 1.1 * (1 - k * k) };
      if (k < 1) return null;
      this.t = 0;
      this.leg++;
      if (this.leg < this.way.length) {
        this.count = this.leg;
        return 'hop';
      }
      this.best = Math.max(this.best, this.hops);
      this.thrown++;
      this.to('sunk');
      return 'sink';
    } else if (this.phase === 'sunk' && this.t > 1.3) this.to(this.thrown >= THROWS ? 'over' : 'ready');
    return null;
  }
}
