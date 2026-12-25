// A way that is known beforehand (the course of a race): its tiles are loaded before the start and stay,
// so that nothing comes or goes while it is driven. Pure rules, tested in tests/unit/course.test.ts;
// stream.ts applies them.
import { gap, ranked, type TileSpot } from './rules';

/** What `world.keep` gives back. */
export interface Kept {
  /** Is everything within START metres of its first point there, in detail and solid? The rest goes on coming. */
  ready(): boolean;
  /** The world goes by distance again. */
  release(): void;
}

/** At most this many detailed tiles are held; of a longer way those that come next. All 54 race courses fit (the longest has 23). */
export const MOST = 24;
/** Metres round the first point that must be there before one sets off. */
export const START = 400;
/** Metres round the way within which the far stand-ins are held. */
export const FAR_HOLD = 1000;
/** Between two points that are looked at, metres. */
const STEP = 25;
/** So far ahead the place on the way is looked for first: a course may cross itself. */
const SEARCH = 400;

export class Course {
  private at: { x: number; z: number; tiles: string[] }[] = [];
  /** All tiles of the way, in the order in which they are met. */
  readonly tiles: string[];
  private place = 0;
  private window: ReadonlySet<string>;
  /** The tiles round the first point, the nearest first; held as well. */
  readonly start: string[];
  /** All of those were there once. */
  ready = false;
  /** Everything was there once: from then on nothing comes at all. */
  settled = false;

  constructor(points: readonly { x: number; z: number }[], readonly margin: number, tiles: readonly TileSpot[], size: number, private most = MOST) {
    const within = (reach: number, x: number, z: number): string[] =>
      ranked(tiles, (t) => {
        const d = gap(t, x, z, size);
        return d < reach ? d : Infinity;
      }).map((t) => t.id);
    points.forEach((p, i) => {
      const a = points[Math.max(0, i - 1)]!;
      const n = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.z - a.z) / STEP));
      for (let k = 1; k <= n; k++) {
        const [x, z] = [a.x + ((p.x - a.x) * k) / n, a.z + ((p.z - a.z) * k) / n];
        this.at.push({ x, z, tiles: within(margin, x, z) });
      }
    });
    this.start = within(START, points[0]!.x, points[0]!.z);
    this.tiles = [...new Set(this.at.flatMap((p) => p.tiles))];
    this.window = this.ahead();
  }

  /** The way has more tiles than are held at once. */
  get rolls(): boolean {
    return this.tiles.length > this.most;
  }

  distance(x: number, z: number): number {
    return Math.min(Infinity, ...this.at.map((p) => Math.hypot(p.x - x, p.z - z)));
  }

  /** On the way, or so little beside it that its tiles are enough. */
  holds(x: number, z: number): boolean {
    return this.distance(x, z) < this.margin / 2;
  }

  /** The tiles to hold, the next first, for somebody at this place. */
  held(x: number, z: number): ReadonlySet<string> {
    if (!this.rolls) return this.window;
    const d = (k: number): number => Math.hypot(this.at[k]!.x - x, this.at[k]!.z - z);
    let best = this.place;
    for (let k = this.place; k <= this.place + SEARCH / STEP; k++) if (d(k % this.at.length) < d(best)) best = k % this.at.length;
    if (d(best) > this.margin / 2) this.at.forEach((_, k) => void (d(k) < d(best) && (best = k)));
    if (best !== this.place && d(best) < this.margin / 2) {
      this.place = best;
      this.window = this.ahead();
    }
    return this.window;
  }

  private ahead(): ReadonlySet<string> {
    const out = new Set<string>();
    for (let k = 0; k < this.at.length && out.size < this.most; k++) {
      for (const id of this.at[(this.place + k) % this.at.length]!.tiles) if (out.size < this.most) out.add(id);
    }
    return new Set([...(this.ready ? out : this.start), ...out, ...this.start]);
  }
}
