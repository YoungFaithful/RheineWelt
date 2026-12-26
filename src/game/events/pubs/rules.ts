// Ordering at a brewery, the tally on the beer mat, the waiter who loses his temper, and the round through all of them.
// Pure rules, no three.js. Nobody is hurt: whoever is caught gets a shove and sits on the pavement for a moment.

export type Random = () => number;
/** The whole card. There is nothing else. */
export const DRINKS = ['alt', 'wasser', 'limo', 'koelsch'] as const;
export type Drink = (typeof DRINKS)[number];

/** What the waiter makes of an order: he brings it, looks through the guest, or comes after him. */
export const answerTo = (d: Drink): 'serves' | 'ignores' | 'chases' => (d === 'alt' ? 'serves' : d === 'koelsch' ? 'chases' : 'ignores');

export const PUB = {
  /** Metres to the player's table within which he can order. */
  reach: 2.1,
  /** Seconds he needs for a glass, and seconds until the next one may be ordered. */
  drink: 3.2,
  /** Cents for a small glass, around 2005. */
  price: 160,
  /** Hours between which the waiters are out: past 24 = after midnight. */
  open: [10, 25] as readonly [number, number],
  /** So many people stand outside from this hour on. */
  evening: 17,
  /** Seconds the beer is felt. */
  merry: 150,
} as const;

export const CHASE = {
  /** Seconds between the word and the first step: the head start. */
  start: 1.3,
  /** He gives up after so many seconds, or this far away from the player or from his house. */
  seconds: 24,
  away: 26,
  leash: 130,
  grab: 1.15,
  /** Seconds the player sits on the pavement. */
  sit: 3.4,
  /** Cents the laughing guests put together for one who got away, once a day at each house. */
  prize: 200,
} as const;

/** `hour` 0 … 24 on the town's clocks. */
export const isOpen = (hour: number): boolean => {
  const [from, to] = PUB.open;
  return (hour >= from && hour < to) || hour + 24 < to;
};
/** Share of the guests who stand outside: few at noon, all in the evening. */
export function crowdAt(hour: number): number {
  if (!isOpen(hour)) return 0;
  const h = hour < 12 && hour + 24 < PUB.open[1] ? hour + 24 : hour;
  if (h >= PUB.evening + 2) return h > 24 ? 0.6 : 1;
  return h < PUB.evening - 3 ? 0.35 : 0.35 + (0.65 * (h - PUB.evening + 3)) / 5;
}

/** Strokes on the mat, house by house, for one day of the calendar. */
export class Tally {
  private day = '';
  private marks = new Map<string, number>();
  private paid = new Set<string>();
  /** Another day: a new mat. */
  on(day: string): void {
    if (day === this.day) return;
    this.day = day;
    this.marks.clear();
    this.paid.clear();
  }
  add(house: string): number {
    const n = this.of(house) + 1;
    this.marks.set(house, n);
    return n;
  }
  of(house: string): number {
    return this.marks.get(house) ?? 0;
  }
  get all(): number {
    return [...this.marks.values()].reduce((s, n) => s + n, 0);
  }
  /** Got away from this house's waiter. Cents, once a day. */
  prize(house: string): number {
    if (this.paid.has(house)) return 0;
    this.paid.add(house);
    return CHASE.prize;
  }
  save(): unknown {
    return { day: this.day, marks: Object.fromEntries(this.marks), paid: [...this.paid] };
  }
  restore(raw: unknown): void {
    const s = (raw && typeof raw === 'object' ? raw : {}) as { day?: unknown; marks?: unknown; paid?: unknown };
    this.day = typeof s.day === 'string' ? s.day : '';
    this.marks = new Map(Object.entries((s.marks && typeof s.marks === 'object' ? s.marks : {}) as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0 && Number.isFinite(e[1])));
    this.paid = new Set(Array.isArray(s.paid) ? s.paid.filter((p): p is string => typeof p === 'string') : []);
  }
}

export type ChaseEnd = 'grabbed' | 'puffed' | 'lost' | 'leash';
/** `t` seconds since the word; distances in metres. Null = it goes on. */
export function chaseEnds(o: { t: number; toPlayer: number; fromHouse: number; up: number; onFoot: boolean }): ChaseEnd | null {
  if (!o.onFoot) return 'lost';
  if (o.t < CHASE.start) return null;
  if (o.toPlayer < CHASE.grab && Math.abs(o.up) < 1.5) return 'grabbed';
  if (o.toPlayer > CHASE.away) return 'lost';
  if (o.fromHouse > CHASE.leash) return 'leash';
  return o.t > CHASE.start + CHASE.seconds ? 'puffed' : null;
}

/** How far the way sways, 0 … 1, after so many glasses, with `left` seconds of it still to go. */
export const sway = (glasses: number, left: number): number => (glasses <= 0 || left <= 0 ? 0 : Math.min(1, 0.22 * glasses) * Math.min(1, left / 20));
/** Radians a second the way ahead drifts to the left at time `t`: two slow waves that never repeat, no shaking. */
export const drift = (t: number, strength: number): number => strength * (0.3 * Math.sin(t * 0.83) + 0.18 * Math.sin(t * 1.37 + 1.1));

/** The round: one Altbier in each house, on foot, before the time is up. */
export class Round {
  phase: 'off' | 'runs' | 'won' | 'late' = 'off';
  left = 0;
  taken = 0;
  /** Seconds he was not on foot: the round is a walk. */
  private rode = 0;
  readonly been = new Set<string>();
  constructor(readonly houses: readonly string[], readonly seconds: number) {}

  begin(): void {
    this.phase = 'runs';
    this.left = this.seconds;
    this.taken = this.rode = 0;
    this.been.clear();
  }
  stop(): void {
    this.phase = 'off';
  }
  /** An Altbier was drunk there. True when this house is new in the round. */
  drank(house: string): boolean {
    if (this.phase !== 'runs' || !this.houses.includes(house) || this.been.has(house)) return false;
    this.been.add(house);
    if (this.been.size === this.houses.length) this.phase = 'won';
    return true;
  }
  /** True once, when he has just been on wheels for too long and the round is over. */
  update(dt: number, onFoot: boolean): boolean {
    if (this.phase !== 'runs') return false;
    this.left = Math.max(0, this.left - dt);
    this.taken += dt;
    if (this.left === 0) this.phase = 'late';
    this.rode = onFoot ? 0 : this.rode + dt;
    if (this.rode < 4) return false;
    this.phase = 'off';
    return true;
  }
  /** The nearest house that is still missing. */
  next(from: { x: number; z: number }, at: (id: string) => { x: number; z: number }): string | null {
    let best: string | null = null;
    let least = Infinity;
    for (const id of this.houses) {
      if (this.been.has(id)) continue;
      const p = at(id);
      const d = Math.hypot(p.x - from.x, p.z - from.z);
      if (d < least) [best, least] = [id, d];
    }
    return best;
  }
}
