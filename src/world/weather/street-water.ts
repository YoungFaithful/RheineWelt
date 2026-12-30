// Where rain stands on a street, in metres when it has rained for long (switch `streetWater`): along the kerb on the low side of the crown,
// deepest where the kerb is lowered (crossings, driveways, corners), before a drain and where buses stop, and in the ruts of worn lanes.
// Worked out once for the window round the camera into a picture of 25 cm (hollows.ts), which the shader and the wheels both read, so there
// is one answer. Pure. The shape of the ruts comes from the local branch for #188.
import type { AreaShape, KerbLine, PointObject, RoadLine } from '../../core/types';
import { KerbIndex } from '../dressing/geometry';
import { StreetWear } from '../street-wear/rule';
import { value } from './pools';

export interface StreetFacts {
  kerbs: readonly KerbLine[];
  roads: readonly RoadLine[];
  points: readonly PointObject[];
  areas: readonly AreaShape[];
}
/** The window: `n` cells of `cell` metres from the corner. */
export interface Sheet {
  out: Float32Array;
  n: number;
  cell: number;
  x0: number;
  z0: number;
}

/** Metres of water at the stone, and how much the street rises for each metre away from it. */
export const KERB = { plain: [0.004, 0.026], corner: 0.036, lowered: 0.05, drain: 0.046, stop: 0.056, slope: 0.04 } as const;
/** Metres along the kerb: how far a lowered place or a drain reaches; where the map knows only the post of a stop, the bus stands so far back from it and ahead. */
const REACH = { lowered: 3, drain: 2.5, back: 14, ahead: 2 };

/** Where buses stop: the corners of a platform, or one post or shelter. */
export function busStops({ areas, points }: Pick<StreetFacts, 'areas' | 'points'>): { id: string; corners: { x: number; z: number }[] }[] {
  const out = areas.flatMap((a) => {
    const ring = a.rings[0];
    if (a.kind !== 'platform' || !ring || !a.lines?.some((l) => l.mode === 'bus')) return [];
    return [{ id: a.id, corners: Array.from({ length: ring.length / 2 }, (_, i) => ({ x: ring[i * 2]!, z: ring[i * 2 + 1]! })) }];
  });
  const squares = new Set<string>(); // a whole city has thousands
  const key = (x: number, z: number): string => `${Math.floor(x / 18)},${Math.floor(z / 18)}`;
  const known = (x: number, z: number): boolean => [-9, 9].some((dx) => [-9, 9].some((dz) => squares.has(key(x + dx, z + dz))));
  for (const s of out) for (const c of s.corners) squares.add(key(c.x, c.z));
  for (const kind of ['bus_stop', 'shelter']) for (const p of points) {
    if (p.kind !== kind || (kind === 'shelter' && p.type !== 'public_transport') || known(p.x, p.z)) continue;
    out.push({ id: p.id, corners: [{ x: p.x, z: p.z }] });
    squares.add(key(p.x, p.z));
  }
  return out;
}
/** Metres: ruts in full, half their width, what of them runs off; from the middle of the lane to a wheel. */
export const RUT = { deep: 0.03, half: 0.24, lost: 0.006, wheel: 0.76 } as const;

const STEP = KerbIndex.STEP;

/** Water at the stone along one kerb, a number for each half metre. `stops`: from, to along it where a bus stands. */
export function levels(run: readonly { x: number; z: number; at: number; drop: string | null }[], stops: readonly (readonly [number, number])[]): Float32Array {
  const out = new Float32Array(run.length);
  const raise = (i: number, high: number, reach: number): void => {
    const far = Math.ceil(reach / STEP);
    for (let k = Math.max(0, i - far); k <= Math.min(run.length - 1, i + far); k++) out[k] = Math.max(out[k]!, high * (1 - (Math.abs(k - i) / (far + 1)) ** 2));
  };
  for (const [i, p] of run.entries()) {
    // it comes and goes every ten metres or so
    const n = value(p.x * 0.11 + 7, p.z * 0.11 + 7) * 0.7 + value(p.x * 0.43, p.z * 0.43) * 0.3;
    out[i] = Math.max(out[i]!, KERB.plain[0] + (KERB.plain[1] - KERB.plain[0]) * n);
    if (p.drop) raise(i, p.drop === 'corner' ? KERB.corner : KERB.lowered, REACH.lowered);
    // the same places as the grates that are drawn (dressing/place-kit.ts)
    else if (i >= 9 && Math.round(p.at / STEP) % 54 === 20) raise(i, KERB.drain, REACH.drain);
    for (const [from, to] of stops) {
      const end = Math.min(1, Math.max(0, Math.min(p.at - from, to - p.at) / 2.5 + 1));
      if (end > 0) out[i] = Math.max(out[i]!, KERB.stop * end * (0.86 + 0.14 * n));
    }
  }
  return out;
}

function put(s: Sheet, x: number, z: number, depth: (x: number, z: number) => number): void {
  const [i, j] = [Math.floor((x - s.x0) / s.cell), Math.floor((z - s.z0) / s.cell)];
  if (i < 0 || j < 0 || i >= s.n || j >= s.n) return;
  const d = depth(s.x0 + (i + 0.5) * s.cell, s.z0 + (j + 0.5) * s.cell);
  if (d > s.out[j * s.n + i]!) s.out[j * s.n + i] = d;
}

/** Fills the window, in small steps. */
export function* streetWater(s: Sheet, facts: StreetFacts): Generator<void, void> {
  const size = s.n * s.cell;
  const near = (x: number, z: number, by: number): boolean => x > s.x0 - by && z > s.z0 - by && x < s.x0 + size + by && z < s.z0 + size + by;
  const touches = (line: readonly number[], by: number): boolean => {
    let [ax, az, bx, bz] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < line.length; i += 2) [ax, az, bx, bz] = [Math.min(ax, line[i]!), Math.min(az, line[i + 1]!), Math.max(bx, line[i]!), Math.max(bz, line[i + 1]!)];
    return bx > s.x0 - by && bz > s.z0 - by && ax < s.x0 + size + by && az < s.z0 + size + by;
  };
  // one index for each kerb, so that the work can stop between them
  const kerbs: KerbIndex[] = [];
  for (const k of facts.kerbs) {
    if (!touches(k.line, 0)) continue;
    kerbs.push(new KerbIndex([k]));
    if (kerbs.length % 4 === 0) yield;
  }
  yield;
  const posts: { x: number; z: number }[] = [];
  const stops = new Map<KerbLine, [number, number][]>();
  for (const { corners } of busStops(facts)) {
    if (!corners.some((c) => near(c.x, c.z, 30))) continue;
    yield;
    const feet = corners.flatMap((c) => kerbs.flatMap((k) => k.near(c.x, c.z, 7)[0] ?? []).sort((a, b) => a.d - b.d)[0] ?? []).sort((a, b) => a.d - b.d);
    const first = feet[0]?.p;
    if (!first) continue;
    const along = feet.filter((g) => g.p.kerb === first.kerb).map((g) => g.p.at);
    const [from, to] = [Math.min(...along), Math.max(...along)];
    stops.set(first.kerb, [...(stops.get(first.kerb) ?? []), to - from > 5 ? [from, to] : [to - REACH.back, to + REACH.ahead]]);
    for (const g of feet) posts.push(g.p);
  }
  yield;
  for (const { runs: [run] } of kerbs) {
    if (!run?.[0]) continue;
    const level = levels(run, stops.get(run[0].kerb) ?? []);
    yield;
    let done = 0;
    for (const [i, p] of run.entries()) {
      if (!near(p.x, p.z, 2)) continue;
      if (++done % 24 === 0) yield;
      const high = level[i]!;
      // a little behind the stone too: the picture is smooth from cell to cell, and must not run dry before the kerb
      for (let d = -0.375; d < high / KERB.slope; d += 0.125) for (const a of [0, 0.25]) {
        put(s, p.x - p.nx * d + p.nz * a, p.z - p.nz * d - p.nx * a, (x, z) => high - KERB.slope * Math.max(0, -(x - p.x) * p.nx - (z - p.z) * p.nz));
      }
    }
    yield;
  }
  const open = facts.roads.filter((r) => !r.bridge && !r.tunnel && (r.layer ?? 0) === 0 && touches(r.line, r.width));
  yield;
  const wear = new StreetWear(open);
  yield;
  const waits = facts.points.filter((p) => p.kind === 'traffic_signal' && near(p.x, p.z, 30));
  yield;
  for (const w of wear.ways) {
    if (w.load < 0.35) continue;
    const lane = (w.half * 2) / w.lanes;
    for (let i = 0; i + 1 < w.at.length; i++) {
      const [ax, az, l] = [w.pts[i * 2]!, w.pts[i * 2 + 1]!, w.at[i + 1]! - w.at[i]!];
      if (l < 0.01) continue;
      const [ux, uz] = [(w.pts[i * 2 + 2]! - ax) / l, (w.pts[i * 2 + 3]! - az) / l];
      for (let k = 0; k < w.lanes; k++) {
        const mid = -w.half + (k + 0.5) * lane;
        let worn = 0;
        for (let t = 0, step = 0; t < l; t += 0.2, step++) {
          const [x, z] = [ax + ux * t - uz * mid, az + uz * t + ux * mid];
          if (!near(x, z, 2)) continue;
          if (step % 5 === 0) {
            worn = 0;
            const own = wear.ownerAt(x, z);
            if (own === w) {
              let most = w.load > 0.75 ? 0.5 : 0;
              for (const p of posts) most = Math.max(most, 1.1 * (1 - Math.hypot(p.x - x, p.z - z) / 20));
              for (const p of waits) most = Math.max(most, 1.2 * (1 - Math.hypot(p.x - x, p.z - z) / 34));
              worn = Math.min(1, most) * Math.min(1, (wear.at(w, x, z).wear / w.load) * 1.2);
            }
          }
          if (step % 40 === 39) yield;
          if (worn <= 0) continue;
          for (const side of [-RUT.wheel, RUT.wheel]) {
            // the ground sinks and rises along a rut
            const deep = RUT.deep * worn * (0.5 + 0.5 * value((w.at[i]! + t) * 0.13 + w.seed * 97, k * 2 + (side > 0 ? 1 : 0) + 0.5));
            for (let o = -0.5; o <= 0.5; o += 0.2) {
              put(s, x - uz * (side + o), z + ux * (side + o), (cx, cz) => {
                const off = (-(cx - ax) * uz + (cz - az) * ux - mid - side) / RUT.half;
                return deep * Math.exp(-off * off) - RUT.lost;
              });
            }
          }
        }
        yield;
      }
    }
  }
}
