// Whoever gets into a bus of the traffic drives its line on from where it is: which of the city's lines that is
// (content/traffic/city-lines.json of the region, the same the traffic drives), its stops ahead, and the way back at the last one. Pure.
import data from '@region/content/traffic/city-lines.json';
import { onGround, type Roads } from './addresses';
import { BUSES, type BusStop, type BusTurn } from './bus';
import { PACE, STAY } from './line';

export interface Way {
  ref: string;
  to: string;
  /** x, z and metres from the start. */
  points: { x: number; z: number; s: number }[];
  stops: { name: string; s: number }[];
}
export interface Spot {
  x: number;
  z: number;
  heading: number;
}

/** Metres from the line within which a bus is on it. */
const NEAR = 40;
/** A stop so near before the nose is the one it stands at, metres: the next one is meant. */
const HERE = 10;
/** Two places of a line that comes by twice are equally near, metres. */
const SAME = 3;
/** Two stops of one name so near each other are one, metres. */
const TWICE = 60;
/** The way back begins within so many metres of the last stop. */
const BACK = 300;
/** The road of a stop lies this near the line: along Pempelforter Straße the line runs 8 m beside it, on no road at all; one farther away belongs to somebody else, metres. */
const ROAD = 9;
/** Without a road or path of any kind within so many metres the town is not built there: the line ends before it. */
const BUILT = 30;
/** Fewer stops than this in one piece are no line to drive. */
const LEAST = 3;
/** Seconds more than the timetable for the first stop: he has only just sat down. */
const SETTLE = 15;

function wayOf(l: { ref: string; to: string; steps: number[]; stops: { name: string; s: number }[] }): Way {
  let [x, z, s] = [0, 0, 0];
  const points: Way['points'] = [];
  for (let i = 0; i < l.steps.length; i += 2) {
    const [dx, dz] = [l.steps[i]! / 10, l.steps[i + 1]! / 10];
    [x, z] = [x + dx, z + dz];
    if (i) s += Math.hypot(dx, dz);
    points.push({ x, z, s });
  }
  // two platforms of one stop stand in the timetable data one after the other
  return { ref: l.ref, to: l.to, points, stops: l.stops.filter((q, i) => l.stops[i - 1]?.name !== q.name || q.s - l.stops[i - 1]!.s > TWICE) };
}
let ways: Way[] | null = null;
/** All 77 directions, worked out when first asked for. */
export const cityWays = (): readonly Way[] => (ways ??= data.lines.map(wayOf));

/** The point of the line at `s` and the way it goes there. */
export function poseAt({ points }: Pick<Way, 'points'>, s: number): Spot {
  let i = 1;
  while (i < points.length - 1 && points[i]!.s < s) i++;
  const [a, b] = [points[i - 1]!, points[i]!];
  const k = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1)));
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
}

/** Where on the line somebody is who goes that way; null = nowhere near it, or against it. Of two places equally near the first. */
export function onLine({ points }: Pick<Way, 'points'>, at: Spot, near = NEAR): { s: number; away: number } | null {
  const [ux, uz] = [-Math.sin(at.heading), -Math.cos(at.heading)];
  const places: { s: number; away: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const len = b.s - a.s;
    if (len <= 0) continue;
    const [tx, tz] = [(b.x - a.x) / len, (b.z - a.z) / len];
    if (tx * ux + tz * uz < 0.5) continue;
    const k = Math.max(0, Math.min(len, (at.x - a.x) * tx + (at.z - a.z) * tz));
    const away = Math.hypot(a.x + tx * k - at.x, a.z + tz * k - at.z);
    if (away < near) places.push({ s: a.s + k, away });
  }
  if (!places.length) return null;
  const least = Math.min(...places.map((p) => p.away));
  // the first pass that comes about as near, and of that pass the nearest place
  const first = places.find((p) => p.away <= least + SAME)!;
  return places.filter((p) => p.s < first.s + 2 * NEAR).reduce((a, b) => (b.away < a.away ? b : a));
}

/** Metres to the line, whichever way one goes. */
export function awayFrom(line: readonly number[], x: number, z: number): number {
  let least = Infinity;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const [dx, dz] = [bx - ax, bz - az];
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    least = Math.min(least, Math.hypot(ax + dx * k - x, az + dz * k - z));
  }
  return least;
}

/** Where the nose of the bus belongs: at the right kerb of the road the line takes, not of one that crosses it. */
export function stopPlace(world: Roads, way: Pick<Way, 'points'>, stop: { name: string; s: number }): BusStop {
  const p = poseAt(way, stop.s);
  const r = world.roadSpots(p.x, p.z, { for: 'car', maxDistance: ROAD }).find((q) => Math.abs(Math.cos(q.heading - p.heading)) > 0.9);
  const out = r ? Math.max(0.8, r.width / 2 - 1.6) : 0.8;
  const { x, z } = r ?? p;
  return { name: stop.name, x: x + Math.cos(p.heading) * out, z: z - Math.sin(p.heading) * out, s: stop.s, side: 'right', heading: p.heading };
}

/** The pieces of a line, metres, that have ground all along and stops enough: only those can be driven. */
export function pieces(world: Roads, way: Way): { from: number; to: number; stops: Way['stops'] }[] {
  const list: { from: number; to: number }[] = [];
  let from: number | null = null;
  const { points } = way;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    if (onGround(world, a, b)) from ??= a.s;
    else if (from !== null) {
      list.push({ from, to: a.s });
      from = null;
    }
  }
  if (from !== null) list.push({ from, to: points[points.length - 1]!.s });
  // the last metre of the timetable's way is rounded
  return list.map((p) => ({ ...p, stops: way.stops.filter((s) => s.s >= p.from - 1 && s.s <= p.to + 1) })).filter((p) => p.stops.length >= LEAST);
}

/** The stops of a line from metre `first` on, as far as the world goes; null = none. `from`: where the bus is, metres. */
function turnFrom(world: Roads, way: Way, from: number, start: { x: number; z: number }, first: number, kind: string): BusTurn | null {
  const b = world.bounds;
  const piece = pieces(world, way).find((p) => from >= p.from - 1 && from <= p.to + 1);
  if (!piece) return null;
  const stops: BusTurn['stops'] = [];
  for (const stop of piece.stops) {
    if (stop.s < first) continue;
    const p = poseAt(way, stop.s);
    if (p.x < b.x0 + 60 || p.x > b.x1 - 60 || p.z < b.z0 + 60 || p.z > b.z1 - 60) break;
    if (!world.nearestRoad(p.x, p.z, { for: 'walk', maxDistance: BUILT })) break;
    stops.push({ ...stopPlace(world, way, stop), due: Math.round((stop.s - from) / PACE + stops.length * STAY + SETTLE) });
  }
  if (!stops.length) return null;
  return { ref: way.ref, to: way.to, mode: 'bus', length: BUSES[kind]!.length, stops, line: way.points.flatMap((p) => [p.x, p.z]), from: { x: start.x, z: start.z, s: from } };
}

/** The line this bus is on, from here on. `nose`: where its front is. */
export function carryOn(world: Roads, bus: { line: string; to?: string; kind: string }, nose: Spot, all = cityWays()): BusTurn | null {
  const same = all.filter((w) => w.ref === bus.line);
  // its own direction first; one that has turned round since is on the other
  for (const way of [...same.filter((w) => w.to === bus.to), ...same.filter((w) => w.to !== bus.to)]) {
    const at = onLine(way, nose);
    const turn = at && turnFrom(world, way, at.s, nose, at.s + HERE, bus.kind);
    if (turn) return turn;
  }
  return null;
}

/** At the last stop: the other direction, or the same round once more, if it begins near here. */
export function wayBack(world: Roads, line: { ref: string; to: string; kind: string }, at: { x: number; z: number }, all = cityWays()): BusTurn | null {
  // where a piece begins: at the first stop, or after ground that is missing
  const starts = all.filter((w) => w.ref === line.ref).flatMap((way) => pieces(world, way).map(({ stops }) => {
    const p = poseAt(way, stops[0]!.s);
    return { way, first: stops[0]!.s, far: Math.hypot(p.x - at.x, p.z - at.z) };
  }));
  const near = starts.filter((s) => s.far < BACK).sort((a, b) => Number(a.way.to === line.to) - Number(b.way.to === line.to) || a.far - b.far);
  for (const { way, first } of near) {
    const turn = turnFrom(world, way, first, at, first, line.kind);
    // its clock starts at the first departure, by the usual timetable
    if (turn && turn.stops.length > 1) return { ...turn, stops: turn.stops.map(({ due: _, ...s }) => s), fresh: true };
  }
  return null;
}
