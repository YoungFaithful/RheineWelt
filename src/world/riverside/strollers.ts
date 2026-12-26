// People who walk up and down the promenade and over the square while one plays: alone, in twos and threes, some with a
// child. Each party goes along one side of a way, round its end and back on the other side. All of them are one lot of
// the crowd; only their places change.
import type { Crowds, Lot, Reveller } from '../../game/events/shared/crowd';

/** A way as points [x, z], half the distance between there and back, and how many people. */
export interface Stroll {
  line: readonly (readonly [number, number])[];
  half: number;
  people: number;
}
/** Everybody is this far down while he is not out. */
const GONE = 500;
/** Nobody comes or goes nearer to the viewer than this. */
const UNSEEN = 65;
/** Beyond this from all ways nobody moves. */
const FAR = 260;

interface Party {
  way: Track;
  /** Metres along the round, and per second. */
  at: number;
  speed: number;
  chance: number;
  out: boolean;
  first: number;
  /** Beside the middle of the party, and behind it. */
  members: { side: number; back: number }[];
}

/** The round along a way: there on the right, half a circle, back, half a circle. */
export class Track {
  readonly long: number;
  readonly round: number;
  private from: number[] = [0];

  constructor(private way: Stroll) {
    for (let i = 1; i < way.line.length; i++) this.from.push(this.from[i - 1]! + Math.hypot(way.line[i]![0] - way.line[i - 1]![0], way.line[i]![1] - way.line[i - 1]![1]));
    this.long = this.from[this.from.length - 1]!;
    this.round = 2 * this.long + 2 * Math.PI * way.half;
  }

  /** Place on the middle line `s`, `side` to the right of it; `turn` = direction against the line's, clockwise from above. */
  private spot(s: number, side: number, turn: number): { x: number; z: number; heading: number } {
    const { line } = this.way;
    let i = 0;
    while (i + 2 < line.length && s > this.from[i + 1]!) i++;
    const [a, b] = [line[i]!, line[i + 1]!];
    const l = this.from[i + 1]! - this.from[i]!;
    const [tx, tz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const q = s - this.from[i]!;
    const [c, n] = [Math.cos(turn), Math.sin(turn)];
    const [dx, dz] = [tx * c - tz * n, tz * c + tx * n];
    return { x: a[0] + tx * q - tz * side, z: a[1] + tz * q + tx * side, heading: Math.atan2(-dx, -dz) };
  }

  at(m: number, side = 0): { x: number; z: number; heading: number } {
    const { half } = this.way;
    const bend = Math.PI * half;
    let t = ((m % this.round) + this.round) % this.round;
    const r = half + side;
    if (t < this.long) return this.spot(t, r, 0);
    t -= this.long;
    if (t < bend) return this.spot(this.long + Math.sin(t / half) * r, Math.cos(t / half) * r, -t / half);
    t -= bend;
    if (t < this.long) return this.spot(this.long - t, -r, Math.PI);
    t -= this.long;
    return this.spot(-Math.sin(t / half) * r, -Math.cos(t / half) * r, Math.PI - t / half);
  }
}

/** Share of the strollers who are out. */
export function strolling(now: { month: number; hour: number; rain: boolean }): number {
  const { month: m, hour: h } = now;
  const warm = m >= 5 && m <= 9 ? 1 : m === 4 || m === 10 ? 0.75 : 0.45;
  const day = h < 6 ? 0.03 : h < 9 ? 0.25 : h < 11 ? 0.6 : h < 21 ? 1 : h < 23 ? 0.6 : 0.2;
  return warm * day * (now.rain ? 0.3 : 1);
}

const dice = (i: number, k: number): number => {
  const v = Math.sin(i * 91.7 + k * 269.5) * 43758.5453;
  return v - Math.floor(v);
};

export class Strollers {
  private parties: Party[] = [];
  private list: Reveller[] = [];
  private lot: Lot;
  private share = -1;
  /** Ways that lead through a place somebody else has for a while. */
  private shut = new Set<Track>();
  private tracks: Track[] = [];
  private middles: { x: number; z: number; reach: number }[] = [];

  constructor(crowds: Crowds, ways: readonly Stroll[], kinds: readonly string[], private ground: (x: number, z: number) => number | null, wear: readonly string[] = ['summer', 'summer', 'own']) {
    let i = 0;
    for (const w of ways) {
      const way = new Track(w);
      this.tracks.push(way);
      const mid = way.at(way.long / 2, -w.half);
      this.middles.push({ ...mid, reach: way.long / 2 + FAR });
      for (let n = 0; n < w.people; i++) {
        const many = dice(i, 1) < 0.28 ? 1 : dice(i, 1) < 0.8 ? 2 : 3;
        const party: Party = { way, at: dice(i, 2) * way.round, speed: 0.95 + dice(i, 3) * 0.45, chance: dice(i, 4), out: false, first: this.list.length, members: [] };
        for (let k = 0; k < many; k++, n++) {
          const child = k === 2 || (k === 1 && dice(i, 5) < 0.18);
          const kind = kinds[Math.floor(dice(i, 6 + k) * kinds.length)]!;
          const size = child ? 0.64 + dice(i, 9) * 0.14 : 0.94 + dice(i, 10 + k) * 0.1;
          party.members.push({ side: (k - (many - 1) / 2) * 0.68, back: dice(i, 13 + k) * 0.35 });
          this.list.push({ x: 0, y: -GONE, z: 0, heading: 0, kind, costume: wear[Math.floor(dice(i, 16 + k) * wear.length)]!, move: 'walk', size, pace: party.speed / (crowds.walk(kind) * size), chance: dice(i, 19 + k) });
        }
        this.parties.push(party);
      }
    }
    this.lot = crowds.lot('riverside strollers', this.list);
  }

  get root(): Lot['root'] {
    return this.lot.root;
  }
  /** How many are out now. */
  get count(): number {
    return this.parties.reduce((n, p) => n + (p.out ? p.members.length : 0), 0);
  }

  /** Nobody walks a way that leads through a place where `taken` says yes; who is there is gone at once. Null = all ways are free. */
  keepOff(taken: ((x: number, z: number) => boolean) | null): void {
    this.shut = new Set(taken ? this.tracks.filter((w) => Array.from({ length: Math.ceil(w.round / 2) }, (_, i) => w.at(i * 2)).some((p) => taken(p.x, p.z))) : []);
    this.share = -1;
  }

  drop(): void {
    this.lot.drop();
  }

  update(dt: number, share: number, eye: { x: number; z: number }): void {
    const near = this.middles.some((m) => Math.hypot(eye.x - m.x, eye.z - m.z) < m.reach);
    this.lot.root.visible = near;
    if (!near) return void (this.share = -1);
    // a jump in the calendar shows at once, the evening comes slowly
    const jump = this.share < 0 || Math.abs(share - this.share) > 0.2;
    this.share = share;
    for (const p of this.parties) {
      p.at += p.speed * dt;
      const wanted = p.chance < share && !this.shut.has(p.way);
      if (wanted !== p.out) {
        const m = p.way.at(p.at);
        if (jump || Math.hypot(m.x - eye.x, m.z - eye.z) > UNSEEN) p.out = wanted;
      }
      p.members.forEach((q, k) => {
        const who = this.list[p.first + k]!;
        const spot = p.way.at(p.at - q.back, q.side);
        const y = p.out ? this.ground(spot.x, spot.z) : null;
        who.x = spot.x;
        who.z = spot.z;
        who.heading = spot.heading;
        who.y = y ?? -GONE;
      });
    }
    this.lot.moved();
  }
}
