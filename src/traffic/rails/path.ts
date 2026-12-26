// A track as the line a rail vehicle runs along, and the timetable that follows from it.
// Data: lines.json, made by tools/traffic/rails.py. No three.js in here.
import { Path, type Edge } from '../lanes';

export interface RailLine {
  ref: string;
  kind: 'tram' | 'sbahn';
  to: string;
  /** Metres along the way where the middle of the train stands; `side` = where the platform is, seen in the direction of travel, if the map has one. */
  stops: { name: string; s: number; side?: 'left' | 'right' }[];
  /** x, y, z, … with y = top of the rail. */
  line: number[];
  /** Fastest at each point, km/h. */
  speed: number[];
}

/** `Path` wants a road to begin with; a track has none. */
const NO_ROAD: Edge = { id: -1, from: -1, to: -1, ax: 0, az: 0, bx: 1, bz: 0, len: 1, ux: 1, uz: 0, road: { id: '', class: 'rail', width: 0, line: [] } as unknown as Edge['road'], rank: 9, speed: 0, traffic: 0, oneway: true, deckA: null, deckB: null, right: 0, left: 0, next: [], exit: true };

/** Never changes, so all trains of a direction share it. */
export class RailPath extends Path {
  constructor(readonly line: RailLine) {
    super(NO_ROAD, 0, false, 0);
    this.points.length = 0;
    let s = 0;
    line.speed.forEach((kmh, i) => {
      const [x, y, z] = line.line.slice(i * 3, i * 3 + 3) as [number, number, number];
      const last = this.points[i - 1];
      if (last) s += Math.hypot(x - last.x, z - last.z);
      this.points.push({ x, y, z, s, speed: kmh / 3.6 });
    });
  }

  override forget(): void {}

  override index(s: number): number {
    let [a, b] = [0, this.points.length - 1];
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.points[m]!.s <= s) a = m;
      else b = m;
    }
    return a;
  }

  /** Beyond both ends it goes straight on. */
  override at(s: number, out: { x: number; z: number; y: number | null }): void {
    const i = this.index(s);
    const [a, b] = [this.points[i]!, this.points[i + 1]!];
    const t = (s - a.s) / (b.s - a.s);
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.y = t < 0 || t > 1 ? (t < 0 ? a.y : b.y) : a.y! + (b.y! - a.y!) * t;
  }

  /** The same as a new point. */
  spot(s: number): { x: number; z: number; y: number | null } {
    const p = { x: 0, z: 0, y: 0 as number | null };
    this.at(s, p);
    return p;
  }

  /** Where the front of a train of this length belongs at each stop. */
  marks(length: number): { name: string; s: number }[] {
    return this.line.stops.map((p) => ({ name: p.name, s: Math.min(this.length - 2, Math.max(length + 2, p.s + length / 2)) }));
  }
}

const GRID = 5;
/** Braking for a stop in the timetable, m/s². */
const EASY = 0.9;

/** When a train that nobody holds up is where. `s` = metres of its front. */
export class Timetable {
  private t: number[] = [];

  constructor(
    path: RailPath,
    stops: readonly { s: number; stay: number }[],
    /** Metres of the front at the beginning. */
    readonly from: number,
    pull: number,
  ) {
    const n = Math.max(2, Math.ceil((path.length - from) / GRID) + 1);
    const limit = Array.from({ length: n }, (_, i) => path.points[path.index(from + i * GRID)]!.speed);
    const stay = new Map(stops.map((p) => [Math.round((p.s - from) / GRID), p.stay]));
    for (const i of [0, ...stay.keys(), n - 1]) limit[i] = 0;
    for (let i = 1; i < n; i++) limit[i] = Math.min(limit[i]!, Math.sqrt(limit[i - 1]! ** 2 + 2 * pull * GRID));
    for (let i = n - 2; i >= 0; i--) limit[i] = Math.min(limit[i]!, Math.sqrt(limit[i + 1]! ** 2 + 2 * EASY * GRID));
    let t = 0;
    for (let i = 0; i < n; i++) {
      if (i) t += (2 * GRID) / Math.max(0.5, limit[i]! + limit[i - 1]!);
      this.t.push(t);
      // the stay lies between two points of the grid, so that every moment has one place
      t += stay.get(i) ?? 0;
    }
  }

  get seconds(): number {
    return this.t[this.t.length - 1]!;
  }

  placeAt(t: number): number {
    let [a, b] = [0, this.t.length - 1];
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.t[m]! <= t) a = m;
      else b = m;
    }
    return this.from + (a + Math.max(0, Math.min(1, (t - this.t[a]!) / (this.t[b]! - this.t[a]!)))) * GRID;
  }

  timeAt(s: number): number {
    const k = Math.max(0, Math.min(this.t.length - 1.001, (s - this.from) / GRID));
    const i = Math.floor(k);
    return this.t[i]! + (this.t[i + 1]! - this.t[i]!) * (k - i);
  }
}
