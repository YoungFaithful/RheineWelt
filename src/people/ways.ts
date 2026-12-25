// The ways of the walkers. The route service gives centre lines of streets and paths; here they are
// moved onto the pavement, checked against everything solid, and measured for room to both sides.
// Reads the road network only through `RoadApi`.
import type { RailLine, RoadApi, Vec3 } from '../core/types';

export interface WayWorld {
  route: RoadApi['route'];
  nearestRoad: RoadApi['nearestRoad'];
  roadSpots: RoadApi['roadSpots'];
  groundAt(x: number, z: number): number | null;
  /** Ground or raised pavement. */
  standAt(x: number, z: number): number | null;
  /** Can a person stand there without touching a wall, post, hedge or bench? `y`: the floor there. */
  free(x: number, z: number, y: number): boolean;
  /** Water, a building or a railway bed: nobody walks there even if a line on the map does. */
  forbidden(x: number, z: number): boolean;
  /** Between the rails of a tram or railway: one crosses there, but does not walk along. */
  onTrack(x: number, z: number): boolean;
}

/** Half a tram's width, half a person's, and the room a tram wants beside it before it goes on (`scan` in src/traffic/sim.ts). */
const TRACK = 1.9;

/** `WayWorld.onTrack` from the rails on the map. Bridges over the streets do not count. */
export function trackFinder(rails: Iterable<RailLine>, half = TRACK): (x: number, z: number) => boolean {
  const CELL = 16;
  const cells = new Map<number, number[]>();
  const key = (i: number, j: number): number => i * 100003 + j;
  for (const r of rails) {
    if (r.bridge) continue;
    for (let i = 0; i + 3 < r.line.length; i += 2) {
      const [ax, az, bx, bz] = [r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!];
      for (let u = Math.floor((Math.min(ax, bx) - half) / CELL); u <= Math.floor((Math.max(ax, bx) + half) / CELL); u++) {
        for (let v = Math.floor((Math.min(az, bz) - half) / CELL); v <= Math.floor((Math.max(az, bz) + half) / CELL); v++) {
          const list = cells.get(key(u, v));
          if (list) list.push(ax, az, bx, bz);
          else cells.set(key(u, v), [ax, az, bx, bz]);
        }
      }
    }
  }
  return (x, z) => {
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (let i = 0; i < list.length; i += 4) {
      const [ax, az] = [list[i]!, list[i + 1]!];
      const dx = list[i + 2]! - ax;
      const dz = list[i + 3]! - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < half) return true;
    }
    return false;
  };
}

/** One point per metre along the way. */
export interface Way {
  n: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  /** Metres from the start. */
  s: Float32Array;
  /** Metres one can step to the right and to the left and still stand well. */
  right: Float32Array;
  left: Float32Array;
  /** 1 where the way crosses a carriageway. */
  crossing: Uint8Array;
  length: number;
}

const STEP = 1;
/** Streets where people walk on the pavement, not on the street. */
const DRIVEN = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|road)/;
/** A pavement stands at least this much over the terrain. */
const RAISED = 0.03;
/** Longest stretch without pavement: across a side street or a main road. */
const LONGEST_CROSSING = 16;
const MOST_ROOM = 1.6;

export const isRaised = (w: Pick<WayWorld, 'groundAt' | 'standAt'>, x: number, z: number): boolean => (w.standAt(x, z) ?? 0) - (w.groundAt(x, z) ?? 0) > RAISED;

interface Spot extends Vec3 {
  crossing: boolean;
}

/** A way from here to there on one side of the streets, or null when there is none that a person can walk. */
export function makeWay(w: WayWorld, from: { x: number; z: number }, to: { x: number; z: number }, side: 1 | -1): Way | null {
  const work = planWay(w, from, to, side);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** The same in small portions (a few metres each), so that planning does not hold up a picture. */
export function* planWay(w: WayWorld, from: { x: number; z: number }, to: { x: number; z: number }, side: 1 | -1): Generator<undefined, Way | null, undefined> {
  const route = w.route(from, to, { for: 'foot' });
  if (!route || route.points.length < 2 || route.length < 12) return null;
  const spots: (Spot | null)[] = [];
  const pts = route.points;
  let rest = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.05) continue;
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const mid = w.nearestRoad((a.x + b.x) / 2, (a.z + b.z) / 2, { for: 'foot', maxDistance: 2 });
    const driven = mid ? DRIVEN.test(mid.class) : false;
    const width = mid?.width ?? 2.5;
    for (let t = rest; t < len; t += STEP) {
      const x = a.x + dx * t;
      const z = a.z + dz * t;
      const deck = a.y !== null && b.y !== null ? a.y + ((b.y - a.y) * t) / len : null;
      // to the right of the way is (−dz, dx)
      if (deck !== null) spots.push({ x: x - dz * 0.5 * side, z: z + dx * 0.5 * side, y: deck, crossing: driven }); // nobody walks along the bridge of a street
      else if (driven) spots.push(pavementBeside(w, x, z, -dz * side, dx * side, width));
      else spots.push(onPath(w, x, z, -dz * side, dx * side, width));
      if (spots.length % 4 === 0) yield;
    }
    rest = STEP - ((len - rest) % STEP || STEP);
    if (rest < 0) rest = 0;
  }
  return yield* finish(w, bridgeGaps(w, spots));
}

function stand(w: WayWorld, x: number, z: number): number | null {
  if (w.forbidden(x, z)) return null;
  const y = w.standAt(x, z);
  return y !== null && w.free(x, z, y) ? y : null;
}

/** The middle of the walkable strip beside a carriageway, on the wanted side. */
function pavementBeside(w: WayWorld, x: number, z: number, nx: number, nz: number, width: number): Spot | null {
  let first = -1;
  let last = -1;
  for (let o = width / 2 - 0.6; o < width / 2 + 6.5; o += 0.3) {
    const px = x + nx * o;
    const pz = z + nz * o;
    if (isRaised(w, px, pz) && !w.onTrack(px, pz) && stand(w, px, pz) !== null) {
      if (first < 0) first = o;
      last = o;
      if (last - first > 2.4) break;
    } else if (first >= 0) {
      if (last - first >= 0.55) break;
      first = -1;
    }
  }
  if (first < 0 || last - first < 0.55) return null;
  const o = (first + last) / 2;
  return { x: x + nx * o, z: z + nz * o, y: w.standAt(x + nx * o, z + nz * o)!, crossing: false };
}

/** On a path: a little to the right of its middle, or wherever on it there is room. */
function onPath(w: WayWorld, x: number, z: number, nx: number, nz: number, width: number): Spot | null {
  const most = Math.max(0.2, width / 2 - 0.4);
  for (const o of [Math.min(0.45, most), 0, -Math.min(0.45, most), most, -most, Math.min(1.4, most + 0.6), -Math.min(1.4, most + 0.6)]) {
    const px = x + nx * o;
    const pz = z + nz * o;
    const y = stand(w, px, pz);
    // a footway may lead over a street
    if (y !== null) return { x: px, z: pz, y, crossing: crosses(w, px, pz) };
  }
  return null;
}

/** Joins the pieces over short gaps (side streets, junctions); keeps the longest walkable piece. */
function bridgeGaps(w: WayWorld, spots: (Spot | null)[]): Spot[] {
  let best: Spot[] = [];
  let run: Spot[] = [];
  let lost = 0;
  const close = (): void => {
    if (run.length > best.length) best = run;
    run = [];
  };
  for (const p of spots) {
    if (!p) {
      lost++;
      continue;
    }
    const last = run[run.length - 1];
    if (last) {
      const d = Math.hypot(p.x - last.x, p.z - last.z);
      if (lost || d > 2.2) {
        const across = d <= LONGEST_CROSSING ? straight(w, last, p, d) : null;
        if (across) run.push(...across);
        else close();
      }
    }
    lost = 0;
    run.push(p);
  }
  close();
  return longest(best, (i) => overLong(best, i));
}

/** The longest piece between the places where the way is cut. `cutAfter(i)`: nobody goes from i to i + 1. */
function longest<T>(list: T[], cutAfter: (i: number) => boolean): T[] {
  let from = 0;
  let best: [number, number] = [0, 0];
  for (let i = 0; i < list.length; i++) {
    if (i < list.length - 1 && !cutAfter(i)) continue;
    if (i + 1 - from > best[1] - best[0]) best = [from, i + 1];
    from = i + 1;
  }
  return list.slice(best[0], best[1]);
}

/** Part of a stretch on the carriageway that is longer than any crossing: people do not walk along streets. */
function overLong(spots: readonly Spot[], i: number): boolean {
  if (!spots[i]!.crossing) return false;
  let a = i;
  let b = i;
  while (a > 0 && spots[a - 1]!.crossing) a--;
  while (b < spots.length - 1 && spots[b + 1]!.crossing) b++;
  return b - a > LONGEST_CROSSING;
}

function straight(w: WayWorld, a: Spot, b: Spot, d: number): Spot[] | null {
  const out: Spot[] = [];
  const n = Math.max(1, Math.ceil(d / STEP));
  for (let k = 1; k < n; k++) {
    const x = a.x + ((b.x - a.x) * k) / n;
    const z = a.z + ((b.z - a.z) * k) / n;
    const y = stand(w, x, z);
    if (y === null) return null;
    out.push({ x, z, y, crossing: crosses(w, x, z) });
  }
  return out;
}

const crosses = (w: WayWorld, x: number, z: number): boolean => w.onTrack(x, z) || (!isRaised(w, x, z) && onCarriageway(w, x, z));

export function onCarriageway(w: Pick<WayWorld, 'roadSpots'>, x: number, z: number): boolean {
  for (const r of w.roadSpots(x, z, { for: 'car', maxDistance: 9 })) if (DRIVEN.test(r.class) && r.distance < r.width / 2) return true;
  return false;
}

/** Can he get from one point to the next? A post may stand between two free points. */
function between(w: WayWorld, a: Spot, b: Spot): boolean {
  for (const t of [0.5, 0.25, 0.75]) if (!standsNear(w, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.y + (b.y - a.y) * t)) return false;
  return true;
}

/** Free ground there, or a bridge deck, which only the way itself knows. */
function standsNear(w: WayWorld, x: number, z: number, y: number): boolean {
  const g = w.standAt(x, z);
  return g !== null && y - g > 0.5 ? true : stand(w, x, z) !== null;
}

function* smooth(w: WayWorld, spots: Spot[]): Generator<undefined, void, undefined> {
  for (let round = 0; round < 3; round++) {
    yield;
    for (let i = 1; i + 1 < spots.length; i++) {
      const [a, p, b] = [spots[i - 1]!, spots[i]!, spots[i + 1]!];
      const x = (a.x + 2 * p.x + b.x) / 4;
      const z = (a.z + 2 * p.z + b.z) / 4;
      const y = stand(w, x, z);
      if (y === null || Math.abs(y - p.y) > 0.5 || (isRaised(w, p.x, p.z) && !isRaised(w, x, z))) continue;
      p.x = x;
      p.z = z;
      p.y = y;
    }
  }
}

/** Moves two neighbours aside together where something stands between them. */
function* roundPosts(w: WayWorld, spots: Spot[]): Generator<undefined, void, undefined> {
  for (let i = 0; i + 1 < spots.length; i++) {
    if (i % 8 === 0) yield;
    const a = spots[i]!;
    const b = spots[i + 1]!;
    if (between(w, a, b)) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    for (const o of [0.25, -0.25, 0.5, -0.5, 0.8, -0.8]) {
      const [c, d] = [a, b].map((p) => ({ ...p, x: p.x + nx * o, z: p.z + nz * o })) as [Spot, Spot];
      const [yc, yd] = [stand(w, c.x, c.z), stand(w, d.x, d.z)];
      if (yc === null || yd === null || Math.abs(yc - a.y) > 0.3 || Math.abs(yd - b.y) > 0.3 || !between(w, c, d)) continue;
      if (isRaised(w, a.x, a.z) && !isRaised(w, c.x, c.z)) continue;
      if ((i > 0 && !between(w, spots[i - 1]!, c)) || (i + 2 < spots.length && !between(w, d, spots[i + 2]!))) continue;
      Object.assign(a, c, { y: yc });
      Object.assign(b, d, { y: yd });
      break;
    }
  }
}

/** Smooths the corners, leads round posts, measures lengths and the room to both sides. */
function* finish(w: WayWorld, all: Spot[]): Generator<undefined, Way | null, undefined> {
  if (all.length < 12) return null;
  yield* smooth(w, all);
  yield* roundPosts(w, all);
  // the points have moved a little: look again where they are on a street or on rails
  for (let i = 0; i < all.length; i++) {
    if (i % 8 === 0) yield;
    const p = all[i]!;
    if (p.y - (w.standAt(p.x, p.z) ?? p.y) < 0.5) p.crossing = crosses(w, p.x, p.z);
  }
  const spots = longest(all, (i) => !between(w, all[i]!, all[i + 1]!) || overLong(all, i));
  // no way begins or ends on a street or on rails, nor right beside them: people turn round there
  const first = spots.findIndex((p) => !p.crossing);
  if (first > 0) spots.splice(0, first + 3);
  if (spots[spots.length - 1]?.crossing) {
    while (spots[spots.length - 1]?.crossing) spots.pop();
    spots.splice(-3);
  }
  const n = spots.length;
  if (n < 12) return null;
  const px = spots.map((p) => p.x);
  const pz = spots.map((p) => p.z);
  const way: Way = {
    n,
    x: Float32Array.from(px),
    z: Float32Array.from(pz),
    y: Float32Array.from(spots, (p) => p.y),
    s: new Float32Array(n),
    right: new Float32Array(n),
    left: new Float32Array(n),
    crossing: Uint8Array.from(spots, (p) => (p.crossing ? 1 : 0)),
    length: 0,
  };
  for (let i = 1; i < n; i++) way.s[i] = way.s[i - 1]! + Math.hypot(px[i]! - px[i - 1]!, pz[i]! - pz[i - 1]!);
  way.length = way.s[n - 1]!;
  for (let i = 0; i < n; i++) {
    if (i % 4 === 0) yield;
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const len = Math.hypot(px[b]! - px[a]!, pz[b]! - pz[a]!) || 1;
    const nx = -(pz[b]! - pz[a]!) / len;
    const nz = (px[b]! - px[a]!) / len;
    const onPavement = isRaised(w, px[i]!, pz[i]!);
    for (const s of [1, -1] as const) {
      let room = 0;
      for (let o = 0.4; o <= MOST_ROOM; o += 0.4) {
        const x = px[i]! + nx * o * s;
        const z = pz[i]! + nz * o * s;
        const y = stand(w, x, z);
        if (y === null || Math.abs(y - spots[i]!.y) > 0.25 || (onPavement && !isRaised(w, x, z)) || (!way.crossing[i] && w.onTrack(x, z))) break;
        if (i + 1 < n) {
          const mx = x + (px[i + 1]! - px[i]!) / 2;
          const mz = z + (pz[i + 1]! - pz[i]!) / 2;
          if (!standsNear(w, mx, mz, spots[i]!.y) || (!way.crossing[i] && w.onTrack(mx, mz))) break;
        }
        room = o;
      }
      (s > 0 ? way.right : way.left)[i] = room;
    }
  }
  return way;
}

/** The same way walked back. */
export function reversed(w: Way): Way {
  const flip = <T extends Float32Array | Uint8Array>(a: T): T => a.slice().reverse() as T;
  const s = new Float32Array(w.n);
  for (let i = 0; i < w.n; i++) s[i] = w.length - w.s[w.n - 1 - i]!;
  return { n: w.n, x: flip(w.x), z: flip(w.z), y: flip(w.y), s, right: flip(w.left), left: flip(w.right), crossing: flip(w.crossing), length: w.length };
}

/** A point on the middle line. */
export interface OnWay extends Vec3 {
  i: number;
  /** Unit direction of the way. */
  dx: number;
  dz: number;
  right: number;
  left: number;
  crossing: boolean;
}

/** The point `s` metres along the way. `from`: index near it (the last one found). Writes into `out`. */
export function pointOnWay(w: Way, s: number, from: number, out: OnWay): OnWay {
  let i = Math.max(0, Math.min(w.n - 2, from));
  while (i > 0 && w.s[i]! > s) i--;
  while (i < w.n - 2 && w.s[i + 1]! < s) i++;
  const len = Math.max(1e-3, w.s[i + 1]! - w.s[i]!);
  const t = Math.max(0, Math.min(1, (s - w.s[i]!) / len));
  const mix = (a: Float32Array): number => a[i]! + (a[i + 1]! - a[i]!) * t;
  out.i = i;
  out.x = mix(w.x);
  out.z = mix(w.z);
  out.y = mix(w.y);
  // the direction turns over the length of a step, not at the points
  const j = Math.max(0, i - 1);
  const k = Math.min(w.n - 1, i + 2);
  const ax = w.x[i + 1]! - w.x[j]!;
  const az = w.z[i + 1]! - w.z[j]!;
  const bx = w.x[k]! - w.x[i]!;
  const bz = w.z[k]! - w.z[i]!;
  const dx = ax + (bx - ax) * t;
  const dz = az + (bz - az) * t;
  const d = Math.hypot(dx, dz) || 1;
  out.dx = dx / d;
  out.dz = dz / d;
  out.right = Math.min(w.right[i]!, w.right[i + 1]!);
  out.left = Math.min(w.left[i]!, w.left[i + 1]!);
  out.crossing = w.crossing[i] === 1 || w.crossing[i + 1] === 1;
  return out;
}
