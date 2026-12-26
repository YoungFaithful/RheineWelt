// A bus line: the way along the lanes that the line takes in the timetable data, with its stops.
// The turning loop at the station is not among the roads of the world: there the bus turns in a bend of
// its own and leaves out the stop inside the loop.
import { Grid } from '../core/grid';
import type { Bounds } from '../core/types';
import { Path, type Edge, type Lanes, type PathPoint } from './lanes';
import { BUS, LONG_BUS } from './bus';
import type { Service } from './sim';
import { turnBetween } from './turn';

export interface LineData {
  ref: string;
  mode: string;
  to: string;
  /** x0, z0, x1, z1, … */
  line: number[];
  stops: { name: string; s: number; side: string }[];
}

/** Seconds at a stop. */
const STAY = 15;
/** A bus cannot take a corner as tightly as a car. */
const RADIUS = 9;

/** Of the bend where a loop was left out: a tighter one folds the long bus, a wider one meets the station's wall. */
const TURN = 8.3;

/** Metres the way may jump where a loop was left out. */
const GAP = 15;

/** Nearer to the middle of a track than this a bus and a tram do not pass each other, metres. */
const PASS = 2.6;
/** Metres between the bus and the kerb at a stop; and farther than this from its lane it is on the track or in a bend. */
const AT_KERB = 0.25;
const ON_LANE = 0.4;
/** So far before and behind a junction one sees whether the tracks go on, metres. */
const PAST = 5;
/** Metres a bus on the track stands farther back before a junction than one in its lane. */
const ROOM_TO_TURN = 8;
/** In a junction the tracks may lie this far from the lane, metres. */
const WIDE = 3;
/** Metres a bus drives on behind the end of its line. */
const DRIVE_ON = 500;
/** The bus lanes on the tram tracks are one narrow way in the map; there a bus is this far from the middle, metres. */
const BUS_WAY = 5;
const BESIDE = 1.65;
/** Only north of here (z): in the south the bus ways are driven as they are, between walls and posts that fit no wider. */
const SOUTH = -4800;
/** Metres before a two-way road over which a one-way lane swings to its side of it. */
const MEET = 14;
/** Metres before and behind over which it swings there. */
const SWING = 7;
/** Metres to get onto the track and off it. */
const CHANGE = 12;

/** The whole way from one end to the other, or null when the line leaves the roads. `tracks`: of the trams, both ways. */
export function servicePath(line: LineData, lanes: Pick<Lanes, 'all' | 'junction'>, tracks: readonly Path[] = []): { path: Path; service: Service } | null {
  const edges: Edge[] = [];
  const near = new Grid<Edge>(50);
  for (const e of lanes.all) near.add(e, Math.min(e.ax, e.bx), Math.min(e.az, e.bz), Math.max(e.ax, e.bx), Math.max(e.az, e.bz));
  let missed = 0;
  let total = 0;
  for (let i = 0; i + 3 < line.line.length; i += 2) {
    const [ax, az, bx, bz] = line.line.slice(i, i + 4) as [number, number, number, number];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    total += len;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    // the roads were cut at other places than the line: every edge under this stretch, in order
    // (10 m more: a long edge may lie a little askew to it)
    const on = near
      .around((ax + bx) / 2, (az + bz) / 2, len / 2 + 10)
      .filter((e) => {
        if (e.ux * ux + e.uz * uz < 0.98) return false;
        const [px, pz] = [(e.ax + e.bx) / 2 - ax, (e.az + e.bz) / 2 - az];
        const along = px * ux + pz * uz;
        const middle = ((ax + bx) / 2 - e.ax) * e.ux + ((az + bz) / 2 - e.az) * e.uz;
        return Math.abs(px * uz - pz * ux) < 0.6 && ((along > 0 && along < len) || (middle > 0 && middle < e.len));
      })
      .sort((p, q) => (p.ax - q.ax) * ux + (p.az - q.az) * uz);
    if (!on.length) missed += len;
    for (const e of on) if (!edges.includes(e)) edges.push(e);
  }
  if (!edges.length || missed > total * 0.12) return null;
  for (let i = 1; i < edges.length; i++) if (Math.hypot(edges[i]!.ax - edges[i - 1]!.bx, edges[i]!.az - edges[i - 1]!.bz) > GAP) return null;
  // where it comes out of the bus station everybody has to know of the junction
  for (let i = 1; i < edges.length; i++) if (edges[i]!.rank !== edges[i - 1]!.rank) lanes.junction[edges[i]!.from] = true;
  const path = new Path(edges[0]!, 0, false, RADIUS, lanes.junction);
  for (const [i, e] of edges.slice(1).entries()) {
    for (const k of turn(edges[i]!, e)) path.extend(k);
    path.extend(e);
  }
  path.finish();
  path.points.splice(0, path.points.length, ...dense(path));
  keepRight(path, edges);
  if (tracks.length) shareTrack(path, tracks);

  const stops: Service['stops'] = [];
  const p = { x: 0, z: 0, y: null };
  let from = 0;
  for (const stop of line.stops) {
    const at = pointAlong(line.line, stop.s);
    let best = 12;
    let s = -1;
    for (let k = from; k <= path.length; k += 1) {
      path.at(k, p);
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d < best) [best, s] = [d, k];
      else if (s >= 0 && k > s + 40) break;
    }
    // not at the very ends, where the bus comes into the world and leaves it
    if (s < 15 || s > path.length - 15) continue;
    stops.push({ s, stay: STAY, kerb: toKerb(path, edges, s) });
    from = s + 5;
  }
  return { path, service: { line: line.ref, to: line.to, stops } };
}

/** How far to the right of its line the bus can go at a stop so that others get past, metres; not off the tram's track. */
function toKerb(path: Path, edges: readonly Edge[], stop: number): number {
  const p = { x: 0, z: 0, y: null };
  let room = Infinity;
  for (let s = Math.max(0, stop - LONG_BUS.length); s <= stop; s += 3) {
    path.at(s, p);
    let [least, here] = [ON_LANE, 0];
    for (const e of edges) {
      const [dx, dz] = [p.x - e.ax, p.z - e.az];
      const along = dx * e.ux + dz * e.uz;
      const right = dz * e.ux - dx * e.uz;
      if (along < -1 || along > e.len + 1 || Math.abs(right - e.right) > least) continue;
      [least, here] = [Math.abs(right - e.right), e.road.width / 2 - right - BUS.width / 2 - AT_KERB];
    }
    room = Math.min(room, here);
  }
  return Math.max(0, room);
}

/** At the end of the line the bus does not stand in the lane until nobody looks: it drives on straight ahead, out of sight. False = no road there. */
export function driveOn(path: Path, lanes: Lanes, tracks: readonly Path[] = []): boolean {
  const { last, length } = path;
  const way: Edge[] = [last];
  for (let far = 0; far < DRIVE_ON; far += way[way.length - 1]!.len) {
    const e = way[way.length - 1]!;
    const on = lanes.all.filter((n) => n.from === e.to && !n.unsure && !lanes.barred(n) && !way.includes(n) && e.ux * n.ux + e.uz * n.uz > -0.2);
    if (!on.length) break;
    way.push(on.reduce((a, b) => (e.ux * b.ux + e.uz * b.uz > e.ux * a.ux + e.uz * a.uz ? b : a)));
  }
  if (way.length < 2) return false;
  const more = new Path(last, Math.max(0, last.len - 1), false, RADIUS, lanes.junction);
  for (const e of way.slice(1)) more.extend(e);
  more.finish();
  more.points.splice(0, more.points.length, ...dense(more));
  if (tracks.length) shareTrack(more, tracks);
  const by = length - 1;
  path.points.push(...more.points.filter((p) => p.s > 1.5).map((p) => ({ ...p, s: p.s + by })));
  path.crossings.push(...more.crossings.map((c) => ({ ...c, in: c.in + by, out: c.out + by })));
  path.passed.push(...more.passed.map((p) => ({ ...p, s: p.s + by })));
  path.edges.push(...way.slice(1));
  return true;
}

type Track = Pick<Path, 'points'>;

/** What x, z, x, z … cover. */
export function extent(line: readonly number[]): Bounds {
  const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < line.length; i += 2) [b.x0, b.x1, b.z0, b.z1] = [Math.min(b.x0, line[i]!), Math.max(b.x1, line[i]!), Math.min(b.z0, line[i + 1]!), Math.max(b.z1, line[i + 1]!)];
  return b;
}

/** The pieces of the tracks around this way: a line is ten kilometres long, a way one. */
function nearby(tracks: readonly Path[], way: readonly PathPoint[]): Track[] {
  const { x0, x1, z0, z1 } = extent(way.flatMap((p) => [p.x, p.z]));
  const out: Track[] = [];
  for (const { points } of tracks) {
    let piece: PathPoint[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      if (Math.max(a.x, b.x) < x0 - 9 || Math.min(a.x, b.x) > x1 + 9 || Math.max(a.z, b.z) < z0 - 9 || Math.min(a.z, b.z) > z1 + 9) {
        piece = [];
        continue;
      }
      if (!piece.length) out.push({ points: (piece = [a]) });
      piece.push(b);
    }
  }
  return out;
}

/** Where from this point to the track, if it runs along here: with the way (`along` 1) or against it (−1). */
function toTrack(tracks: readonly Track[], p: PathPoint, ux: number, uz: number, along: 1 | -1, most = PASS): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let least = most;
  for (const { points } of tracks) {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const len = b.s - a.s;
      if (Math.abs(a.x - p.x) > len + most || Math.abs(a.z - p.z) > len + most) continue;
      const [tx, tz] = [(b.x - a.x) / len, (b.z - a.z) / len];
      if ((tx * ux + tz * uz) * along < 0.95) continue;
      const k = Math.max(0, Math.min(len, (p.x - a.x) * tx + (p.z - a.z) * tz));
      const [x, z] = [a.x + tx * k - p.x, a.z + tz * k - p.z];
      const d = Math.hypot(x, z);
      if (d < least) [best, least] = [{ x, z }, d];
    }
  }
  return best;
}

/** A point every 3 m at least, so that the way can be bent. */
const dense = (path: Path): PathPoint[] =>
  path.points.flatMap((a, i) => {
    const b = path.points[i + 1];
    const n = b ? Math.ceil((b.s - a.s) / 3) : 1;
    return Array.from({ length: n }, (_, k): PathPoint => (k ? { x: a.x + ((b!.x - a.x) * k) / n, z: a.z + ((b!.z - a.z) * k) / n, y: a.y === null || b!.y === null ? null : a.y + ((b!.y - a.y) * k) / n, s: a.s + ((b!.s - a.s) * k) / n, speed: Math.min(a.speed, b!.speed) } : { ...a }));
  });

/** On a way for buses only that both directions use, each keeps so far to its side that two pass each other;
 *  and where a one-way lane runs into a two-way road, or out of one, it is on its side before the two lanes meet. */
function keepRight(path: Path, edges: readonly Edge[]): void {
  const by = new Map<Edge, (along: number) => number>();
  edges.forEach((e, i) => {
    if (e.az >= SOUTH) return;
    if (e.road.class === 'service' && !e.oneway && e.road.width < BUS_WAY) by.set(e, () => BESIDE - e.right); // a narrow way has its lane in the middle
    if (!e.oneway) return;
    // one-way roads are cut into pieces: how far it is to the two-way road before and behind
    const to = (dir: 1 | -1): { far: number; more: number } | null => {
      let far = 0;
      for (let k = i + dir; far < MEET; k += dir) {
        const [n, m] = [edges[k], edges[k - dir]!];
        if (!n || n.ux * m.ux + n.uz * m.uz < 0.8) return null;
        if (!n.oneway) return { far, more: Math.max(0, n.right - e.right) };
        far += n.len;
      }
      return null;
    };
    const [on, off] = [to(1), to(-1)];
    if (!on && !off) return;
    const part = (q: { far: number; more: number } | null, d: number): number => (q ? q.more * Math.max(0, 1 - (q.far + d) / MEET) : 0);
    by.set(e, (along) => Math.max(part(on, e.len - along), part(off, along)));
  });
  if (!by.size) return;
  const { points } = path;
  const own = [...by.keys()];
  const moves = points.map((p) => {
    let along = 0;
    const e = own.find((k) => {
      const [dx, dz] = [p.x - k.ax, p.z - k.az];
      along = dx * k.ux + dz * k.uz;
      return along > -0.1 && along < k.len + 0.1 && Math.abs(dx * k.uz - dz * k.ux) < BESIDE + 0.3;
    });
    const far = e ? by.get(e)!(along) : 0;
    return e ? { x: -e.uz * far, z: e.ux * far } : { x: 0, z: 0 };
  });
  // the mean over some metres: in a bend, and where the way begins and ends, it swings over
  const over = points.map((p, i) => {
    let [x, z, n] = [0, 0, 0];
    for (let k = i; k >= 0 && p.s - points[k]!.s <= SWING; k--) [x, z, n] = [x + moves[k]!.x, z + moves[k]!.z, n + 1];
    for (let k = i + 1; k < points.length && points[k]!.s - p.s <= SWING; k++) [x, z, n] = [x + moves[k]!.x, z + moves[k]!.z, n + 1];
    return { ...p, x: p.x + x / n, z: p.z + z / n };
  });
  points.splice(0, points.length, ...over);
}

/** In a street that bus and tram share, the bus drives on the track of its direction: in the middle no tram could pass it. */
function shareTrack(path: Path, all: readonly Path[]): void {
  const { points } = path;
  const tracks = nearby(all, points);
  if (!tracks.length) return;
  const between = (i: number, most?: number): { x: number; z: number } | null => {
    const [p, a, b] = [points[i]!, points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [ux, uz] = [(b.x - a.x) / len, (b.z - a.z) / len];
    return toTrack(tracks, p, ux, uz, -1, most) && toTrack(tracks, p, ux, uz, 1, most);
  };
  // where the tracks go on beyond a junction it stays on its own: the lanes in there run between the two, too near to the other;
  // else it is in its lane again, where the others expect it
  const goesOn = path.crossings.map((c) => [c.in - PAST, c.out + PAST].every((s) => between(path.index(s), WIDE)));
  // there it waits farther back, out of the way of those who turn into its street
  path.crossings.forEach((c, i) => goesOn[i] && (c.in = Math.max(0, c.in - ROOM_TO_TURN)));
  const moves = points.map((p, i) => {
    const k = path.crossings.findIndex((c) => p.s > c.in - CHANGE && p.s < c.out + CHANGE);
    if (k < 0 || goesOn[k]) return between(i, k < 0 ? PASS : WIDE);
    // who turns into the street of the tracks is on its own as soon as it is round: the bend swings over it towards the other
    const c = path.crossings[k]!;
    return Math.abs(c.turn) > 0.5 && p.s > (c.in + c.out) / 2 ? between(i, WIDE) : null;
  });
  const shifted = points.map((p, i) => {
    let [x, z] = [moves[i]?.x ?? 0, moves[i]?.z ?? 0];
    if (!moves[i]) {
      let least = CHANGE;
      for (let k = 0; k < points.length; k++) {
        const d = Math.abs(points[k]!.s - p.s);
        if (moves[k] && d < least) [least, x, z] = [d, moves[k]!.x * (1 - d / CHANGE), moves[k]!.z * (1 - d / CHANGE)];
      }
    }
    return { ...p, x: p.x + x, z: p.z + z };
  });
  points.splice(0, points.length, ...shifted);
}

/** Pieces of a bend between two roads that do not meet. */
function turn(a: Edge, b: Edge): Edge[] {
  if (Math.hypot(b.ax - a.bx, b.az - a.bz) < 1) return [];
  let [x, z] = [a.bx, a.bz];
  const points = turnBetween({ x, z, ux: a.ux, uz: a.uz }, { x: b.ax, z: b.az, ux: b.ux, uz: b.uz }, TURN, 0.6);
  return points.flatMap((p) => {
    const len = Math.hypot(p.x - x, p.z - z);
    if (len < 0.05) return [];
    const e: Edge = { ...a, id: -1, from: -1, to: -1, ax: x, az: z, bx: p.x, bz: p.z, len, ux: (p.x - x) / len, uz: (p.z - z) / len, speed: Math.sqrt(2 * TURN), right: 0, left: 0, deckA: null, deckB: null, next: [], exit: false };
    [x, z] = [p.x, p.z];
    return [e];
  });
}

function pointAlong(line: readonly number[], s: number): { x: number; z: number } {
  let left = s;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const len = Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
    if (left <= len && len > 0) return { x: line[i]! + ((line[i + 2]! - line[i]!) * left) / len, z: line[i + 1]! + ((line[i + 3]! - line[i + 1]!) * left) / len };
    left -= len;
  }
  return { x: line[line.length - 2]!, z: line[line.length - 1]! };
}
