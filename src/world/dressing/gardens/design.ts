// What the gardens are like, plot by plot (plots.ts): lawn, beds, terrace, path, fences and hedges, trees and a few
// things out of a pool. Every choice comes from the seed of the house, so a garden is the same on every visit and
// whichever square is planned first. Pure; the looks are in look.ts and ground.ts.
import type { BarrierRun } from '../../barriers/plan';
import type { Slab } from '../../drives/plan';
import { HOUSES } from '../../house-models/plan';
import { Squares } from '../../lines';
import type { Placed } from '../catalogue';
import { along, face, pointToSegment, rectSamples, rectsTouch, type Rect } from '../geometry';
import { packWeeds, type Weeds } from '../place-weeds';
import type { Area, Site, SiteTile } from '../site';
import { Surface } from '../surface-map';
import { Lines, findBorders, type Border } from './borders';
import { closeEnds, goOn, type Place } from './ends';
import { GARDEN, type GardenModel, type GardenThing } from './kit';
import { PAINT_CELL, Painter, Paving, type Paint } from './paint';
import { bedGroups } from './groups';
import { DRY, FLORA, Flora, SETS } from './species';
import { Cell, at, claim, climb, findPlots, fromAxes, inAxes, ownerAt, pick, type Door, type Home, type HomeKind } from './plots';

/** A shrub or small tree; the vegetation draws it. */
export interface GardenPlant {
  species: 'fruit' | 'spruce' | 'birch' | 'shrub_laurel' | 'shrub_dogwood';
  x: number;
  z: number;
  /** Height and radius in metres. */
  h: number;
  r: number;
  seed: number;
}

/** `own`: the hedge's own number, 0 … 1, which decides its kind (src/world/vegetation/hedges.ts). */
export interface GardenHedge {
  line: number[];
  height: number;
  tile: string;
  own: number;
}

export interface GardenPart {
  things: Placed[];
  /** Drawn, solid and broken down like the baked ones (src/world/barriers/). */
  runs: BarrierRun[];
  hedges: GardenHedge[];
  plants: GardenPlant[];
  /** Low plants of the beds. */
  beds: Weeds;
  paint: Paint;
  stats: GardenStats;
}
export interface GardenStats {
  plots: Partial<Record<HomeKind, number>>;
  things: number;
  fenceMetres: number;
  hedgeMetres: number;
  plants: number;
  beds: number;
  paintBytes: number;
  ms: number;
}

/** At most so many in a square of 500 m. */
export const MOST = { things: 2000, fence: 7000, hedge: 4000, shrubs: 900, trees: 220, beds: 14000 };

export interface GardenInput {
  /** Beds planted in groups (switch `gardenGroups`) instead of rows. */
  groups?: boolean;
  site: Site;
  tiles: readonly SiteTile[];
  own: Area;
  doors?: readonly Door[];
  classAt?: (x: number, z: number) => number;
  /** Metres into laid ground, below 0 outside it, where its outlines are straight lines; null = not known. */
  intoLaid?: (x: number, z: number) => number | null;
  /** A home with a garage has the paving of its drive everywhere. */
  onePaving?: boolean;
  streetFronts?: boolean;
  shopRows?: boolean;
  /** Houses with a model of their own bring the bushes of their front garden (src/world/house-models/). */
  houseModels?: boolean;
  /** Drives: part of the ground already, nothing is painted over them. */
  slabs?: readonly Slab[];
  /** Fences in straight runs that end at something (switch `straightFences`). */
  straight?: boolean;
}

/** Side of a border, seen from its home: which neighbour, and how wide the bed along it is. */
interface Side {
  home: Home | null;
  bed: number;
}
type Layout = 'gravel' | 'bed' | 'beds' | 'round' | 'lawn';
type Zone = [u0: number, u1: number, w0: number, w1: number];

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
/** Share of a cell that lies inside, from the metres to the edge. */
const cover = (d: number): number => clamp(0.5 + d / PAINT_CELL, 0, 1);
/** The same over twice the width: between cells the picture is mixed evenly, so the edge comes out as one straight line at any angle. */
const line = (d: number): number => clamp(0.5 + d / (2 * PAINT_CELL), 0, 1);
/** Metres from a place outside a house to its wall; inside it none. */
function toWall(ring: readonly number[], x: number, z: number): number {
  let [least, within] = [Infinity, false];
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [ring[j]!, ring[j + 1]!, ring[i]!, ring[i + 1]!];
    const f = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1), 0, 1);
    least = Math.min(least, Math.hypot(ax + (bx - ax) * f - x, az + (bz - az) * f - z));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) within = !within;
  }
  return within ? 0 : least;
}

/** Class of driven ground (src/world/surfaces.ts). */
const [ASPHALT, PAVED] = [1, 2];

export function designGardens(input: GardenInput): GardenPart {
  const t0 = performance.now();
  const { site, tiles, own, classAt, intoLaid } = input;
  const p = findPlots(input);
  const mine = p.homes.filter((h) => h.x >= own.x0 && h.x < own.x1 && h.z >= own.z0 && h.z < own.z1 && h.ground >= 14);
  const tileId = tiles.find((t) => t.id === `${Math.floor(own.x0 / 500)}_${Math.floor(own.z0 / 500)}`)?.id ?? tiles[0]!.id;
  const fences = new Lines();
  for (const t of tiles) {
    for (const r of t.runs ?? []) fences.add(r.line);
    for (const b of t.runs ? t.barriers : (t.mapped?.barriers ?? t.barriers)) if (b.kind !== 'bollard_row') fences.add(b.line);
  }

  /** Share of green ground within some four metres. */
  const greenRound = (x: number, z: number): number => {
    if (!classAt) return 1;
    let n = 0;
    for (let i = -4; i <= 4; i += 2) for (let j = -4; j <= 4; j += 2) if (GREEN.has(classAt(x + i, z + j))) n++;
    return n / 25;
  };

  const things: Placed[] = [];
  const runs: BarrierRun[] = [];
  const hedges: GardenPart['hedges'] = [];
  const plants: GardenPlant[] = [];
  if (input.houseModels) for (const h of HOUSES) for (const s of h.shrubs) if (s.x >= own.x0 && s.x < own.x1 && s.z >= own.z0 && s.z < own.z1) plants.push({ species: 'shrub_laurel', ...s });
  const painter = new Painter();
  /** Every plant once, also where two cells ask for it. */
  const planted = new Set<number>();
  const beds = { at: [] as number[], look: [] as number[], lot: [] as number[] };
  let [fenceMetres, hedgeMetres, trees] = [0, 0, 0];
  const plots: GardenStats['plots'] = {};

  // ---- ways that stay open: from every garage to the street
  const drives: Rect[] = [];
  for (const d of input.doors ?? []) {
    if (!d.garage || d.x < own.x0 - 40 || d.x > own.x1 + 40 || d.z < own.z0 - 40 || d.z > own.z1 + 40) continue;
    let l = 0.5;
    while (l < 14 && site.surface.at(d.x + d.nx * l, d.z + d.nz * l) === Surface.none && !site.houses.has(d.x + d.nx * l, d.z + d.nz * l)) l += 0.5;
    drives.push({ x: d.x + (d.nx * l) / 2, z: d.z + (d.nz * l) / 2, hx: 1.45, hz: l / 2 + 0.2, r: face(d.nx, d.nz) });
  }
  const inDrive = (x: number, z: number, more = 0): boolean => drives.some((q) => Math.abs(x - q.x) + Math.abs(z - q.z) < 24 && inside(q, x, z, more));

  const slabs = new Squares<Slab>(8);
  for (const s of input.slabs ?? []) {
    const [bx, bz] = [s.x + s.nx * s.long, s.z + s.nz * s.long];
    slabs.add(Math.min(s.x, bx) - s.half - 1, Math.max(s.x, bx) + s.half + 1, Math.min(s.z, bz) - s.half - 1, Math.max(s.z, bz) + s.half + 1, s);
  }
  /** How much of a cell is a drive. */
  const onSlab = (x: number, z: number): number => {
    let most = 0;
    for (const s of slabs.in(slabs.of(x), slabs.of(z))) {
      const along = (x - s.x) * s.nx + (z - s.z) * s.nz;
      most = Math.max(most, cover(Math.min(along, s.long - along, s.half - Math.abs((z - s.z) * s.nx - (x - s.x) * s.nz))));
    }
    return most;
  };

  // ---- trees and bushes that were measured from the air
  const grown = new Map<number, number>();
  for (const t of tiles) for (const o of t.trees) {
    const n = ownerAt(p, o.x, o.z);
    if (n) grown.set(n, (grown.get(n) ?? 0) + 1);
  }
  /** Homes that have a shed or garage of their own, or a wing in the garden. */
  const sheds = new Set<number>();
  for (const t of tiles) for (const b of t.buildings) {
    if (!/^(31001_(2000|1310|1313|2460|9998)|51009_|osm:)/.test(b.fn ?? '')) continue;
    for (let i = 0, j = b.ring.length - 2; i < b.ring.length; j = i, i += 2) {
      const [mx, mz] = [(b.ring[i]! + b.ring[j]!) / 2, (b.ring[i + 1]! + b.ring[j + 1]!) / 2];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = ownerAt(p, mx + dx, mz + dz);
        if (n) sheds.add(n);
      }
    }
  }

  // ---- borders
  /** What two neighbours have between them; both come to the same answer. */
  const between = (a: Home, b: Home | null, front: boolean): { sort: string; h: number; colour?: string } | null => {
    const s = b ? (a.seed ^ b.seed) >>> 0 : a.seed;
    const parcel = a.kind === 'parcel';
    const shared = (h: Home | null): boolean => h?.kind === 'court' || h?.kind === 'flats';
    if (shared(a) || shared(b)) {
      if (front || (a.kind === 'flats' && (!b || b.kind === 'flats'))) return null;
      const r = pick(s, 1);
      if (a.kind === 'court' && b?.kind === 'court') return r < 0.42 ? { sort: 'brick', h: 1.5 + 0.5 * pick(s, 2) } : r < 0.62 ? { sort: 'render', h: 1.5 + 0.4 * pick(s, 2), colour: 'grey' } : r < 0.7 ? { sort: 'chain', h: 1.2, colour: 'zinc' } : null;
      return r < 0.5 ? { sort: 'hedge', h: 1.5 + 0.4 * pick(s, 2) } : { sort: 'weld', h: 1.2, colour: 'green' };
    }
    // neighbours in one corner of the town like the same: two sorts between them
    const [gx, gz] = [Math.round((a.x + (b ?? a).x) / 90), Math.round((a.z + (b ?? a).z) / 90)];
    const town = pick(Math.imul(gx, 7919) ^ Math.imul(gz, 104729), 1);
    const r = pick(s, 3) < 0.5 ? town : pick(s, 4);
    const size = pick(s, 5);
    if (front) return pick(s, 6) < 0.55 ? null : r < 0.4 ? { sort: 'hedge', h: 0.7 + 0.25 * size } : r < 0.7 ? { sort: 'jaeger', h: 0.75, colour: size < 0.7 ? 'wood' : 'brown' } : { sort: 'chain', h: 0.8, colour: 'green' };
    if (parcel) return pick(s, 6) < 0.16 ? null : r < 0.36 ? { sort: 'chain', h: 1, colour: size < 0.6 ? 'green' : 'zinc' } : r < 0.62 ? { sort: 'hedge', h: 0.95 + 0.25 * size } : r < 0.85 ? { sort: 'jaeger', h: 0.8 + 0.2 * size, colour: 'wood' } : { sort: 'picket', h: 0.9, colour: 'brown' };
    if (pick(s, 6) < 0.08) return null;
    if (r < 0.34) return { sort: 'hedge', h: a.kind === 'row' ? 1.45 + 0.4 * size : 1.6 + 0.5 * size };
    if (r < 0.62) return { sort: 'chain', h: 1 + 0.25 * size, colour: size < 0.75 ? 'green' : 'zinc' };
    if (r < 0.86) return { sort: 'jaeger', h: 0.8 + 0.2 * size, colour: size < 0.7 ? 'wood' : 'brown' };
    if (r < 0.94) return { sort: 'picket', h: 0.9 + 0.15 * size, colour: size < 0.6 ? 'brown' : 'white' };
    return { sort: 'brick', h: 0.7 + 0.5 * size };
  };
  const wall = (h: Home, w: number): boolean => w > -h.b - 0.3; // beside or before the house
  const taken = (x: number, z: number, r: number): boolean => inDrive(x, z, r) || onSlab(x, z) > 0 || site.kept(x, z, 0.4) || site.atDeck(x, z, 0.3, 2);
  /** Does it run along beside a fence that stands already? */
  const doubled = (line: readonly number[]): boolean => {
    let [near, all] = [0, 0];
    for (let i = 0; i + 3 < line.length; i += 2) {
      const n = Math.max(2, Math.ceil(Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!)));
      for (let s = 0.5; s < n; s++, all++) if (fences.distance(line[i]! + ((line[i + 2]! - line[i]!) * s) / n, line[i + 1]! + ((line[i + 3]! - line[i + 1]!) * s) / n, 0.9) < 0.9) near++;
    }
    return near > all * 0.5;
  };
  const place: Place = {
    site, fences,
    taken: (x, z) => taken(x, z, 0.1),
    shut: (x, z) => { const k = at(p, x, z); return k >= 0 && p.cell[k] === Cell.shut; },
    owner: (x, z) => ownerAt(p, x, z),
  };
  if (input.straight) {
    const more = goOn(tiles.flatMap((t) => t.runs ?? []), tiles.flatMap((t) => t.gates ?? []), tiles.flatMap((t) => t.barriers.filter((b) => b.kind === 'hedge').map((b) => b.line)), place);
    for (const r of more) fences.add(r.line);
    runs.push(...more.filter((r) => r.line[0]! >= own.x0 && r.line[0]! < own.x1 && r.line[1]! >= own.z0 && r.line[1]! < own.z1));
  }
  /** Homes whose fences are drawn here, and with `straight` those round about, which decide where ours can end. */
  const round = input.straight ? p.homes.filter((h) => h.ground >= 14 && h.x > own.x0 - 50 && h.x < own.x1 + 50 && h.z > own.z0 - 50 && h.z < own.z1 + 50) : mine;
  const ours = new Set(mine);
  const borders = findBorders(p, site, round, fences, input.straight);
  const front = (b: Border, x: number, z: number): boolean => {
    const [A, B] = [p.homes[b.n - 1]!, b.m > 0 ? p.homes[b.m - 1]! : null];
    return wall(A, inAxes(A, x, z)[1]) && (!B || wall(B, inAxes(B, x, z)[1]));
  };
  const laid: { line: number[]; A: Home; B: Home | null; open: boolean; kind: NonNullable<ReturnType<typeof between>> }[] = [];
  for (const b of borders) {
    const [A, B] = [p.homes[b.n - 1]!, b.m > 0 ? p.homes[b.m - 1]! : null];
    // towards a way the baked fences stand in front of the house; here only what they leave open behind it
    if (b.m === -1 && (A.kind === 'court' || A.kind === 'flats')) continue;
    for (const [line, before] of byZone(b.line, (x, z) => front(b, x, z), (x, z) => taken(x, z, 0.1))) {
      if (b.m <= 0 && before && A.kind !== 'parcel') continue;
      const kind = between(A, B, before);
      if (!kind || doubled(line)) continue;
      laid.push({ line, A, B, open: b.m <= 0, kind });
      if (!input.straight) lay(laid.pop()!);
    }
  }
  const ends = closeEnds(laid.map((l) => l.line), place);
  laid.forEach((l, i) => void (ends[i] && ours.has(l.A) && !doubled(ends[i]!) && lay({ ...l, line: ends[i]! })));
  function lay({ line, A, B, open, kind }: (typeof laid)[number]): void {
    let l = 0;
    for (let i = 0; i + 3 < line.length; i += 2) l += Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
    for (const part of open && A.kind === 'parcel' ? withGate(line, l, A) : [line]) {
      if (kind.sort === 'hedge') {
        if (hedgeMetres + l > MOST.hedge) continue;
        hedges.push({ line: part.map(cm), height: Math.round(kind.h * 100) / 100, tile: tileId, own: pick(A.seed ^ (B?.seed ?? 0), 8) });
        hedgeMetres += l;
      } else {
        if (fenceMetres + l > MOST.fence) continue;
        runs.push({ t: kind.sort, h: Math.round(kind.h * 100) / 100, from: 'rule', why: 'garden', line: part.map(cm), ...(kind.colour ? { c: kind.colour } : {}) });
        fenceMetres += l;
      }
      fences.add(part);
      for (let i = 0; i + 3 < part.length; i += 2) {
        const [ax, az, bx, bz] = [part[i]!, part[i + 1]!, part[i + 2]!, part[i + 3]!];
        site.taken.add({ x: (ax + bx) / 2, z: (az + bz) / 2, hx: Math.hypot(bx - ax, bz - az) / 2, hz: kind.sort === 'hedge' ? 0.42 : 0.1, r: along(bx - ax, bz - az) });
      }
    }
  }

  // ---- the gardens
  for (const h of mine) {
    plots[h.kind] = (plots[h.kind] ?? 0) + 1;
    garden(h);
  }

  const packed = packWeeds(beds.at, beds.look, beds.lot, MOST.beds);
  const paint = painter.done();
  return {
    things, runs, hedges, plants, beds: packed, paint,
    stats: { plots, things: things.length, fenceMetres: Math.round(fenceMetres), hedgeMetres: Math.round(hedgeMetres), plants: plants.length, beds: packed.at.length / 4, paintBytes: paint.data.byteLength, ms: performance.now() - t0 },
  };

  function garden(h: Home): void {
    const r = (k: number): number => pick(h.seed, k);
    const mineAt = (u: number, w: number): boolean => ownerAt(p, ...fromAxes(h, u, w)) === h.n;
    const parcel = h.kind === 'parcel';
    const shared = h.kind === 'court' || h.kind === 'flats';
    /** Ground that stays free: paths, terrace, what stands there. In world metres. */
    const booked: Rect[] = [];
    const zoneRect = ([u0, u1, w0, w1]: Zone): Rect => {
      const [x, z] = fromAxes(h, (u0 + u1) / 2, (w0 + w1) / 2);
      return { x, z, hx: (u1 - u0) / 2, hz: (w1 - w0) / 2, r: along(h.sx, h.sz) };
    };

    // ---- how much there is behind the house: its wall there, how deep and how wide
    /** The foot of the back wall at `u`, seen from the garden; null = no ground there. */
    const back = (u: number): number | null => {
      let w = -h.b - 3;
      if (!mineAt(u, w)) for (w = -h.b - 0.7; w > -h.b - 3 && !mineAt(u, w); ) w -= 0.4;
      if (!mineAt(u, w)) return null;
      while (w < h.b && mineAt(u, w + 0.2)) w += 0.2;
      return w < h.b ? w + 0.25 : null;
    };
    const w0 = back(0) ?? back(h.a * 0.5) ?? back(-h.a * 0.5) ?? -h.b;
    let deep = 0;
    while (deep < h.back + 3 && mineAt(0, w0 - deep - 1)) deep += 0.5;
    const half = (s: number, w: number): number => {
      let u = 0;
      while (Math.abs(u) < h.a + h.side && mineAt(u + s * 0.5, w)) u += s * 0.5;
      return u;
    };
    const mid = w0 - Math.min(deep / 2, 5) - 0.5;
    const [left, right] = [half(-1, mid), half(1, mid)];
    const roomy = deep >= 4 && right - left >= 3.2;

    // ---- paving
    const paving: { zone: Zone; kind: Paving }[] = [];
    const ways = drives.filter((q) => Math.hypot(q.x - h.x, q.z - h.z) < 14 + Math.hypot(h.a + h.side, h.b + h.back));
    const garage = input.onePaving && ways.some((q) => ownerAt(p, q.x, q.z) === h.n);
    const sort = garage ? Paving.brick : r(10) < 0.4 ? Paving.slabs : r(10) < 0.72 ? Paving.pebble : Paving.brick;
    let terrace: Zone | null = null;
    if (roomy && !shared) {
      const wide = parcel ? 2.4 : clamp(2 * h.a * 0.72, 2.6, h.kind === 'villa' ? 6 : 4.4);
      const td = parcel ? 2 : clamp(deep * 0.35, 2.2, h.kind === 'villa' ? 4 : 3);
      const span = Math.max(0, Math.min(h.a, (right - left) / 2) - wide / 2 - 0.2);
      for (const c of [(r(11) < 0.5 ? -1 : 1) * span, 0, (r(11) < 0.5 ? 1 : -1) * span]) {
        const [q, q0, q1] = [back(c), back(c - wide * 0.42), back(c + wide * 0.42)];
        if (q === null || q0 === null || q1 === null || Math.max(q, q0, q1) - Math.min(q, q0, q1) > 0.7) continue;
        const foot = Math.max(q, q0, q1);
        terrace = [c - wide / 2, c + wide / 2, foot - td, foot + 0.3];
        paving.push({ zone: terrace, kind: sort });
        break;
      }
    }
    // from the gate to the door
    const doorU = h.door ?? (r(12) - 0.5) * h.a * 0.9;
    // (a path that the drives have laid already is part of the ground)
    const laid = h.door !== null && onSlab(...fromAxes(h, h.door, houseFront(h, h.door) + 0.9)) > 0.5;
    if (laid) booked.push(zoneRect([doorU - 0.7, doorU + 0.7, h.b - 1, h.b + h.front]));
    else if (shared ? input.onePaving && h.door !== null : h.door !== null || parcel || h.kind !== 'row') {
      const gate = gateNear(h, doorU);
      if (gate !== null) {
        const w = 0.55 + 0.1 * r(13);
        const foot = houseFront(h, doorU);
        const edge = frontEdge(h, gate) + (input.onePaving ? 1.6 : 0.6);
        if (Math.abs(gate - doorU) < 0.8) paving.push({ zone: [doorU - w, doorU + w, foot - 0.3, edge], kind: sort });
        else {
          const turn = Math.min(edge, foot + 1.5);
          paving.push({ zone: [doorU - w, doorU + w, foot - 0.3, turn], kind: sort }, { zone: [Math.min(gate, doorU) - w, Math.max(gate, doorU) + w, turn - 2 * w, turn], kind: sort }, { zone: [gate - w, gate + w, turn - 2 * w, edge], kind: sort });
        }
      }
    }
    // along the side of a house that stands alone, round to the terrace
    if (terrace && (h.kind === 'detached' || h.kind === 'villa' || h.kind === 'row') && r(14) < 0.75) {
      const s = terrace[0] + terrace[1] > 0 ? 1 : -1;
      for (const q of [s, -s]) {
        const u = q * (h.a + 0.75);
        if (!mineAt(u, 0) || !mineAt(u, h.b) || !mineAt(u, -h.b - 1)) continue;
        paving.push({ zone: q > 0 ? [h.a + 0.2, h.a + 1.25, terrace[2] + 1, h.b + 1.2] : [-h.a - 1.25, -h.a - 0.2, terrace[2] + 1, h.b + 1.2], kind: sort });
        if (q > 0) paving.push({ zone: [terrace[1] - 0.1, h.a + 1.25, terrace[2] + 1, terrace[2] + 2], kind: sort });
        else paving.push({ zone: [-h.a - 1.25, terrace[0] + 0.1, terrace[2] + 1, terrace[2] + 2], kind: sort });
        break;
      }
    }
    for (const q of paving) booked.push(zoneRect(q.zone));

    // ---- beds along the borders
    const sides = new Map<number, Side>();
    const width = (k: number): number => (r(20 + k) < 0.62 ? 0.55 + 0.75 * r(40 + k) : 0);
    const sideOf = (n: number): Side => {
      let s = sides.get(n);
      if (!s) {
        const home = n > 0 ? p.homes[n - 1]! : null;
        const kind = between(...(!home || h.n < home.n ? [h, home] : [home, h]) as [Home, Home | null], false);
        const w = shared ? 0 : width(home ? home.seed % 17 : 18);
        sides.set(n, (s = { home, bed: kind?.sort === 'hedge' && !shared ? Math.max(w, 0.6) : w }));
      }
      return s;
    };
    // vegetables at the back
    let rows: Zone | null = null;
    if (terrace && (parcel ? r(15) < 0.85 : deep > 9 && r(15) < 0.2)) {
      const c = r(16) < 0.5 ? -1 : 1;
      const wide = clamp((right - left) * (parcel ? 0.46 : 0.42), 2, 6);
      const u = c < 0 ? left + 0.9 : right - 0.9 - wide;
      const end = w0 - deep + 0.7;
      rows = [u, u + wide, end, end + clamp(deep * (parcel ? 0.5 : 0.3), 2, 6)];
    }
    // ---- the front: one plan for the whole of it
    const room0 = shared || parcel ? 0 : frontEdge(h, doorU > 0 ? -h.a * 0.4 : h.a * 0.4) - h.b;
    const lot = r(17);
    const layout: Layout = room0 < 0.9 ? 'lawn' : lot < 0.14 && room0 < 8 ? 'gravel' : lot < 0.38 && room0 < 5.5 ? 'bed' : lot > 0.8 && room0 > 3.6 ? 'round' : 'beds';
    const set = (layout === 'gravel' ? DRY : SETS)[Math.floor(r(23) * (layout === 'gravel' ? DRY : SETS).length)]!;
    /** Beds in front: at the wall, and at the street when enough lawn stays between. */
    const wallBed = layout === 'beds' || layout === 'round' ? Math.min(1.1 + 0.4 * r(24), room0 * 0.45) : 0;
    const streetBed = wallBed && r(25) < 0.75 && room0 - wallBed > 2.2 ? 0.8 + 0.4 * r(26) : 0;
    const ring = layout === 'round' ? clamp((room0 - wallBed - streetBed) / 2 - 0.35, 0.7, 1.5) : 0;
    const ringU = doorU > 0 ? Math.min(-ring - 0.4, (doorU - 0.7 - h.a) / 2) : Math.max(ring + 0.4, (doorU + 0.7 + h.a) / 2);
    const ringW = h.b + wallBed + (room0 - wallBed - streetBed) / 2;
    /** The strip at the back wall: a bed, pebbles, or nothing. */
    const strip = r(22) < 0.45 ? 'bed' : r(22) < 0.78 ? 'pebbles' : 'none';
    const tone = Math.floor(r(18) * 3);
    const turn = Math.floor((((Math.atan2(h.sz, h.sx) / (Math.PI / 2)) % 1) + 1) * 256) & 255;

    paintGround();
    if (!shared) plantRows();
    if (shared) return court();
    furnish();
    return;

    /** Metres from a point of this plot to its border with the ground of `o`; negative beyond it. */
    function gap(o: Home, x: number, z: number): number {
      const [a, b] = [climb(h, x, z), climb(o, x, z)];
      const l = Math.hypot(a[0] - b[0], a[1] - b[1]);
      return (claim(o, x, z, false) - claim(h, x, z, false)) / Math.max(l, 0.7);
    }
    /** The nearest border: metres, and the width of the bed along it. */
    function edge(x: number, z: number, u: number, w: number, k: number): { d: number; bed: number; out: boolean; by?: Home } {
      let best: { d: number; bed: number; out: boolean; by?: Home } = { d: 99, bed: 0, out: false };
      const seen = new Set<number>();
      for (const [di, dj] of ROUND) {
        const q = k + di + dj * p.n;
        const o = p.owner[q] ?? 0;
        if (o === h.n || o === 0 || seen.has(o)) continue;
        seen.add(o);
        const d = gap(p.homes[o - 1]!, x, z);
        if (d < 0) return { d, bed: 0, out: true };
        if (d < best.d) best = { d, bed: sideOf(o).bed, out: false, by: p.homes[o - 1]! };
      }
      const d = Math.min(h.back - (-w - h.b), h.side - (Math.abs(u) - h.a));
      if (w < -h.b && d < best.d && d < 2 && d > -0.3) best = { d: Math.max(0, d), bed: sideOf(0).bed, out: false };
      return best;
    }

    /** Whether a drive lies between a place and the front of the house: there it is only lawn. */
    function beyondDrive(x: number, z: number): boolean {
      const [fx, fz] = fromAxes(h, 0, h.b + 0.5);
      for (let f = 0.1; f < 1; f += 0.1) if (ways.some((q) => inside(q, x + (fx - x) * f, z + (fz - z) * f, 0))) return true;
      return false;
    }

    function paintGround(): void {
      const R = Math.hypot(h.a + h.side, h.b + Math.max(h.back, h.front)) + 1;
      const [i0, i1] = [Math.max(3, Math.floor(h.x - R - p.x0)), Math.min(p.n - 4, Math.ceil(h.x + R - p.x0))];
      const [j0, j1] = [Math.max(3, Math.floor(h.z - R - p.z0)), Math.min(p.n - 4, Math.ceil(h.z + R - p.z0))];
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * p.n + i;
          // its own cells, and one step on: under the fence, the kerb and into the neighbour's jagged edge
          if (p.owner[k] !== h.n) {
            const by = (d: number): boolean => p.owner[k - d] === h.n || p.owner[k + d] === h.n || p.owner[k - d * p.n] === h.n || p.owner[k + d * p.n] === h.n;
            // … and with one paving two steps: over the slope up to the pavement
            if (!by(1) && !(input.onePaving && p.owner[k] === 0 && by(2))) continue;
            if (p.cell[k] === Cell.open && p.owner[k] === 0) continue;
          }
          for (let q = 0; q < 4; q++) {
            const [gx, gz] = [(p.x0 + i) * 2 + (q & 1), (p.z0 + j) * 2 + (q >> 1)];
            const [x, z] = [(gx + 0.5) * PAINT_CELL, (gz + 0.5) * PAINT_CELL];
            const cls = classAt?.(x, z) ?? 0;
            // yards stay as they are, and a lawn ends on their outline: by whole cells it would end in waves
            let green = 1;
            if (shared) {
              const laid = cls === ASPHALT || (input.onePaving && cls === PAVED);
              const into = input.onePaving && toWall(h.ring, x, z) > 1.1 ? (intoLaid?.(x, z) ?? null) : null;
              if (into !== null) green = line(-into);
              if (into === null ? laid : green < 0.04) continue;
            }
            const [u, w] = inAxes(h, x, z);
            const e = edge(x, z, u, w, k);
            if (e.out) continue;
            let [pave, kind] = [0, sort as Paving];
            for (const s of paving) {
              const c = cover(Math.min(u - s.zone[0], s.zone[1] - u, w - s.zone[2], s.zone[3] - w));
              if (c > pave) [pave, kind] = [c, s.kind];
            }
            for (const s of ways) {
              const [c, v] = [Math.cos(s.r), Math.sin(s.r)];
              const [a, b] = [c * (x - s.x) - v * (z - s.z), v * (x - s.x) + c * (z - s.z)];
              const m = cover(Math.min(s.hx - Math.abs(a), s.hz - Math.abs(b)));
              if (m > pave) [pave, kind] = [m, input.onePaving || r(19) >= 0.5 ? Paving.brick : Paving.slabs];
            }
            if (shared && input.onePaving) {
              // the ground has given its reason for every yard (ground-reason.ts): what is left is lawn, with pebbles under the eaves
              const c = line(0.45 - toWall(h.ring, x, z));
              if (c > pave) [pave, kind] = [c, Paving.gravel];
            } else if (shared) {
              // one lawn with a calm edge instead of the photo's patches, and paved round the walls
              const lawn = Math.min(cover((greenRound(x, z) - 0.42) * 7), cover(-1.6 + Math.max(Math.abs(u) - h.a, Math.abs(w) - h.b)));
              if (1 - lawn > pave) pave = 1 - lawn;
            }
            let bed = 0;
            let t = tone;
            const isFront = w > h.b - 0.3 && !parcel;
            if (!shared) {
              if (e.bed > 0 && !isFront) bed = cover(e.bed - e.d);
              const wall = Math.abs(u) < h.a + 0.2;
              const foot = input.onePaving ? line(0.5 - toWall(h.ring, x, z)) : cover(0.5 - (-w - h.b));
              if (!isFront && (input.onePaving ? foot > 0 : wall) && w < -h.b + (input.onePaving ? 0.5 : 0) && strip !== 'none') {
                const c = foot;
                if (strip === 'bed') bed = Math.max(bed, c);
                else if (c > pave) [pave, kind] = [c, Paving.gravel];
              }
              if (rows) {
                const c = cover(Math.min(u - rows[0], rows[1] - u, w - rows[2], rows[3] - w));
                if (c > 0.3) [bed, t] = [Math.max(bed, c), 3];
              }
              if (isFront) {
                const f = w - h.b;
                const cut = (layout === 'gravel' || layout === 'bed') && input.onePaving && beyondDrive(x, z);
                if (cut) bed = 0;
                else if (layout === 'gravel' && input.onePaving) {
                  // it ends in a line: at the corner of the house, and before the neighbour's ground
                  const g = Math.min(line(f - 0.2), line(e.d - 0.35));
                  if (g > pave) [pave, kind] = [g, Paving.gravel];
                } else if (layout === 'gravel') [pave, kind] = [Math.max(pave, 0.999), pave > 0.5 ? kind : Paving.gravel];
                else if (layout === 'bed') bed = 1;
                else {
                  if (wallBed && wall) bed = cover(wallBed - f);
                  // … as far as its plants go: beyond the house there is lawn
                  if (streetBed) bed = Math.max(bed, cover(Math.min(streetBed - (room0 - f), input.onePaving ? h.a + 0.1 - Math.abs(u) : 9)));
                  if (ring) bed = Math.max(bed, cover(ring - Math.hypot(u - ringU, w - ringW)));
                }
              }
            }
            bed = Math.min(bed, 1 - pave);
            if (t === 3 && bed < 0.3) t = tone;
            const rest = (1 - onSlab(x, z)) * green;
            if (rest) painter.put(gx, gz, (1 - pave - bed) * rest, bed * rest, pave * rest, kind, t, turn);
            if (bed > 0.7 && !isFront && t !== 3 && e.bed > 0.4 && Math.abs(e.d - e.bed / 2) < 0.4 && e.by) alongBorder(x, z, e.d - e.bed / 2, e.by);
          }
        }
      }
    }

    /** One plant of a bed, at its exact place in the row. */
    function plant(what: Flora, x: number, z: number): void {
      const key = Math.round(x * 5) * 1048576 + Math.round(z * 5);
      if (planted.has(key) || ownerAt(p, x, z) !== h.n || site.houses.has(x, z) || site.surface.at(x, z) !== Surface.none || inDrive(x, z, 0.15) || onSlab(x, z) > 0) return;
      const [u, w] = inAxes(h, x, z);
      if (paving.some(({ zone: q }) => u > q[0] - 0.12 && u < q[1] + 0.12 && w > q[2] - 0.12 && w < q[3] + 0.12)) return;
      const y = site.standAt(x, z);
      if (y === null) return;
      planted.add(key);
      const n = (k: number): number => pick(key ^ h.seed, k);
      beds.at.push(x, y, z, FLORA[what].high * (0.82 + 0.34 * n(1)));
      beds.look.push(what, Math.floor(n(2) * 256), Math.floor(n(3) * 256), 0);
      beds.lot.push(n(4));
    }
    /** The plants of a border bed: two kinds in turn on its middle line. (x, z) lies `off` metres beside that line. */
    function alongBorder(x: number, z: number, off: number, o: Home): void {
      const [a, b] = [climb(h, x, z), climb(o, x, z)];
      const l = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (l < 0.5) return;
      const [nx, nz] = [(a[0] - b[0]) / l, (a[1] - b[1]) / l]; // towards the neighbour
      const apart = Math.max(FLORA[set[1]].apart, FLORA[set[2]].apart) + 0.15;
      const t = nz * x - nx * z;
      const step = Math.round(t / apart);
      // now and then a gap: a bed is not a hedge
      if (pick(h.seed ^ Math.imul(step, 7919), 9) < 0.22) return;
      const d = step * apart - t;
      plant(step % 3 ? set[2] : set[1], x + nx * off + nz * d, z + nz * off - nx * d);
    }
    /** Rows along the wall: tall behind, low in front. */
    function row(what: Flora, w: number, u0: number, u1: number, apart = FLORA[what].apart): void {
      const n = Math.max(1, Math.round((u1 - u0) / apart));
      for (let i = 0; i < n; i++) plant(what, ...fromAxes(h, u0 + ((i + 0.5) * (u1 - u0)) / n, w));
    }
    function plantRows(): void {
      const [u0, u1] = [-h.a + 0.2, h.a - 0.2];
      /** A bed in groups: from `from` metres before the wall, `deep` metres wide; turned round for the bed at the street, whose back is the fence. */
      const group = (from: number, deep: number, no: number, turned = false): void => {
        for (const s of bedGroups(u1 - u0, deep, set, (k) => pick(h.seed ^ Math.imul(no + 1, 7919), k))) plant(s.what, ...fromAxes(h, u0 + s.along, h.b + from + (turned ? deep - s.deep : s.deep)));
      };
      if (input.groups && (layout === 'bed' || wallBed)) {
        if (layout === 'bed') for (let f = 0.1, i = 0; f < room0 - 0.5; f += 1.7, i++) group(f, Math.min(1.7, room0 - f - 0.15), i);
        else group(0.1, wallBed - 0.1, 0);
        if (streetBed) group(room0 - streetBed, streetBed, 9, true);
        if (ring) for (const s of bedGroups(2 * ring, 2 * ring, set, (k) => pick(h.seed ^ 104729, k))) if (Math.hypot(s.along - ring, s.deep - ring) < ring - 0.15) plant(s.what, ...fromAxes(h, ringU + s.along - ring, ringW + s.deep - ring));
      } else
      if (layout === 'gravel') for (let f = 0.8, i = 0; f < room0 - 0.4; f += 1.7, i++) row(set[Math.min(i, 2)]!, h.b + f, u0, u1, 1.7);
      else if (layout === 'bed') for (let f = 0.45, i = 0; f < room0 - 0.3; f += 0.85, i++) row(set[Math.min(i, 2)]!, h.b + f, u0, u1);
      else if (wallBed) {
        row(set[0], h.b + 0.4, u0, u1);
        if (wallBed > 1) row(set[2], h.b + wallBed - 0.3, u0, u1);
        if (streetBed) row(set[2], h.b + room0 - streetBed / 2, u0, u1);
        if (ring) {
          plant(set[0], ...fromAxes(h, ringU, ringW));
          const n = Math.max(5, Math.floor((2 * Math.PI * (ring - 0.3)) / FLORA[set[2]].apart));
          for (let i = 0; i < n; i++) plant(set[2], ...fromAxes(h, ringU + Math.cos((i / n) * 2 * Math.PI) * (ring - 0.3), ringW + Math.sin((i / n) * 2 * Math.PI) * (ring - 0.3)));
        }
      }
      if (rows) for (let u = rows[0] + 0.4, i = 0; u < rows[1] - 0.2; u += 0.75, i++) {
        if (r(560 + i) < 0.3) continue; // dug over, empty until spring
        for (let w = rows[2] + 0.35; w < rows[3] - 0.2; w += FLORA[Flora.kale].apart) plant(r(580 + i) < 0.7 ? Flora.kale : Flora.cover, ...fromAxes(h, u, w));
      }
    }

    // ------------------------------------------------------------ things
    /** Is there room for it on this plot? Books the ground when there is. */
    function room(q: Rect, height: number, gapTo = 0.25): boolean {
      for (const [x, z] of rectSamples({ ...q, hx: q.hx + gapTo, hz: q.hz + gapTo }, 0.7)) if (ownerAt(p, x, z) !== h.n || p.cell[at(p, x, z)] !== Cell.open) return false;
      if (booked.some((o) => rectsTouch(o, q, 0.12)) || inDrive(q.x, q.z, Math.max(q.hx, q.hz)) || onSlab(q.x, q.z) > 0 || site.bush(q) || !site.free(q, 0.12, height)) return false;
      // level enough: nothing hangs in the air or sinks in
      const ys = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => site.standAt(q.x + a! * q.hx, q.z + b! * q.hz) ?? 1e9);
      return Math.max(...ys) - Math.min(...ys) < 0.45;
    }
    function put(model: GardenModel, u: number, w: number, looks: [number, number], more: { onPaving?: boolean; y?: number; paint?: string; turn?: number } = {}): boolean {
      if (things.length >= MOST.things) return false;
      const m: GardenThing = GARDEN[model];
      const [x, z] = fromAxes(h, u, w);
      const [dx, dz] = [h.sx * looks[0] + h.fx * looks[1], h.sz * looks[0] + h.fz * looks[1]];
      const q: Rect = { x, z, hx: m.size[0] / 2, hz: m.size[2] / 2, r: face(dx, dz) + (more.turn ?? 0) };
      if (more.onPaving) {
        if (rectSamples(q, 0.6).some(([a, b]) => ownerAt(p, a, b) !== h.n) || !site.free(q, 0.08, m.size[1])) return false;
      } else if (!room(q, m.size[1])) return false;
      const y = site.standAt(x, z);
      if (y === null) return false;
      booked.push(q);
      site.taken.add(q);
      const id = `garden ${Math.round(x * 10)}_${Math.round(z * 10)}`;
      things.push({ id, model, x, y: y + (more.y ?? 0), z, rotation: q.r, invented: true, ...(more.paint ? { paint: more.paint } : {}) });
      return true;
    }
    /** A place on the lawn behind the house, tried a few times. */
    function onLawn(model: GardenModel, k: number, paint?: string): boolean {
      const m = GARDEN[model];
      const [hx, hz] = [Math.max(m.size[0], m.size[2]) / 2 + 0.3, Math.max(m.size[0], m.size[2]) / 2 + 0.3];
      const [u0, u1] = [left + hx + 0.4, right - hx - 0.4];
      const [a, b] = [w0 - deep + hz + 0.6, (terrace?.[2] ?? w0) - hz - 0.2];
      if (u1 < u0 || b < a) return false;
      for (let t = 0; t < 6; t++) {
        const look = Math.floor(r(k + 60 + t) * 4);
        if (put(model, u0 + (u1 - u0) * r(k + t * 2), a + (b - a) * r(k + 1 + t * 2), ([[0, 1], [1, 0], [0, -1], [-1, 0]] as const)[look] as [number, number], { ...(paint ? { paint } : {}), turn: (r(k + 70) - 0.5) * 0.3 })) return true;
      }
      return false;
    }

    function furnish(): void {
      const big = h.ground;
      if (terrace) {
        const [u, w] = [(terrace[0] + terrace[1]) / 2, terrace[2] + Math.min(1.35, (terrace[3] - terrace[2]) / 2)];
        const s = r(100);
        const set: GardenModel = parcel ? (s < 0.6 ? 'garden-bench' : 'garden-set-white') : s < 0.42 ? 'garden-set-white' : s < 0.72 ? 'garden-set-wood' : 'garden-set-cover';
        put(set, u, w, [0, 1], { onPaving: true, turn: (r(101) - 0.5) * 0.5, paint: r(102) < 0.6 ? '#2f5a3a' : r(102) < 0.8 ? '#33507a' : '#7a3b2e' });
        if (r(103) < 0.35) put('garden-parasol', r(104) < 0.5 ? terrace[0] + 0.4 : terrace[1] - 0.4, terrace[2] + 0.45, [0, 1], { onPaving: true, paint: r(105) < 0.5 ? '#c9b48a' : '#3f6b52' });
        if (r(106) < 0.4) put('garden-planter', r(104) < 0.5 ? terrace[1] - 0.35 : terrace[0] + 0.35, terrace[2] + 0.35, [0, 1], { onPaving: true });
        // a wooden screen beside the terrace, where the neighbour sits close
        if (h.kind === 'row' && r(107) < 0.45) {
          for (const s2 of [-1, 1]) {
            const e = s2 < 0 ? left : right;
            if (Math.abs(e) > h.a + 1.2 || Math.min(Math.abs(e - terrace[0]), Math.abs(e - terrace[1])) > 1.6) continue;
            for (const d of [1, 2.85]) if (terrace[3] - d - 1 > terrace[2] - 0.8) put('garden-screen', e - s2 * 0.3, terrace[3] - 0.25 - d, [-s2, 0], { onPaving: true });
            break;
          }
        }
      }
      // the shed: at the far corner, its door to the house
      const corner = r(110) < 0.5 ? -1 : 1;
      const spotAt = (s: number, m: GardenModel, d = 0.55): [number, number] => [s < 0 ? left + GARDEN[m].size[0] / 2 + d : right - GARDEN[m].size[0] / 2 - d, w0 - deep + GARDEN[m].size[2] / 2 + d + 0.3];
      if (!parcel && terrace && !sheds.has(h.n) && deep > 7 && big > 75 && r(111) < 0.72) {
        const m: GardenModel = big > 130 && r(112) < 0.6 ? 'garden-shed' : 'garden-shed-flat';
        const paint = r(113) < 0.45 ? '#7a5a3c' : r(113) < 0.7 ? '#8d7f6a' : r(113) < 0.85 ? '#5b6b4a' : '#6e3b2a';
        const [u, w] = spotAt(corner, m);
        if (put(m, u, w, [0, 1], { paint }) || put(m, ...spotAt(-corner, m), [0, 1], { paint }) || put(m, u, w + 1.5, [-corner, 0], { paint })) {
          // stepping stones from the terrace
          const t = things.at(-1)!;
          const [tu, tw] = inAxes(h, t.x, t.z);
          for (let d = tw + GARDEN[m].size[2] / 2 + 1.7; d < terrace[2] - 1.4; d += 3.05) put('garden-steps', clamp(tu, terrace[0] + 0.4, terrace[1] - 0.4), d, [0, 1]);
        }
      }

      // ---- the pool of small things: a few, in an order of its own for every garden
      const barrel = (): boolean => {
        for (const s of [corner, -corner]) {
          const u = s * (h.a - 0.4);
          const w = back(u);
          if (w !== null && put('garden-barrel', u, w - 0.42, [0, -1], { paint: r(121) < 0.55 ? '#2c5d3c' : r(121) < 0.85 ? '#2b4f86' : '#5a5148', onPaving: true })) return true;
        }
        return false;
      };
      const atBack = (m: GardenModel, k: number): boolean => put(m, ...spotAt(r(k) < 0.5 ? -1 : 1, m, 0.4), [0, 1]) || put(m, ...spotAt(-corner, m, 0.4), [0, 1]);
      const atSide = (m: GardenModel, k: number): boolean => {
        const s = r(k) < 0.5 ? -1 : 1;
        for (let t = 0; t < 3; t++) if (put(m, (s < 0 ? left : right) - s * (GARDEN[m].size[2] / 2 + 0.45), w0 - deep * (0.35 + 0.5 * r(k + 1 + t)), [-s, 0])) return true;
        return false;
      };
      const wood = (m: GardenModel): boolean => {
        const u = -Math.sign((terrace?.[0] ?? 0) + (terrace?.[1] ?? 0) || 1) * (h.a - GARDEN[m].size[0] / 2 - 0.2);
        const w = back(u);
        return w !== null && put(m, u, w - GARDEN[m].size[2] / 2 - 0.12, [0, -1]);
      };
      const dish = (): boolean => {
        const u = (r(131) - 0.5) * 1.4 * h.a;
        const w = back(u);
        if (w === null || h.h < 5) return false;
        const [x, z] = fromAxes(h, u, w + 0.2);
        if (!site.houses.has(x, z)) return false;
        const [px, pz] = fromAxes(h, u, w - 0.02);
        const y = site.standAt(px, pz);
        if (y === null || things.length >= MOST.things) return false;
        things.push({ id: `garden dish ${Math.round(px * 10)}_${Math.round(pz * 10)}`, model: 'garden-dish', x: px, y: y + 2.7 + 0.5 * r(132), z: pz, rotation: face(-h.fx, -h.fz), invented: true });
        return true;
      };
      const pool: [number, () => boolean][] = parcel
        ? [[0.7, barrel], [0.7, () => atBack(r(140) < 0.6 ? 'garden-compost' : 'garden-composter', 141)], [0.2, () => onLawn('garden-flag', 200)], [0.3, () => onLawn('garden-glass', 220)], [0.3, () => onLawn('garden-beans', 240)], [0.3, () => onLawn('garden-gnome', 260)], [0.3, () => onLawn('garden-barrow', 280)], [0.25, () => onLawn('garden-birds', 300)]]
        : [
            [0.42, barrel], [0.3, () => atBack(r(140) < 0.5 ? 'garden-compost' : 'garden-composter', 141)], [0.38, () => onLawn(r(142) < 0.35 ? 'garden-dryer-full' : 'garden-dryer', 200)], [0.17, () => onLawn('garden-sandbox', 220)],
            [0.17, () => big > 90 && onLawn('garden-swing', 240)], [0.16, () => onLawn('garden-pool', 260, r(143) < 0.5 ? '#3a78b0' : '#c24a3a')], [0.1, () => atSide('garden-hutch', 144)], [0.16, () => onLawn('garden-gnome', 280)],
            [0.22, dish], [0.16, () => wood('garden-wood')], [0.14, () => onLawn('garden-barrow', 300)], [0.2, () => onLawn('garden-birds', 320)], [0.18, () => !!terrace && put('garden-grill', terrace[0] + 0.45, terrace[2] - 0.45, [0, 1])], [0.14, () => atSide('garden-bench', 148)],
          ];
      let left2 = roomy ? (parcel ? 3 : big < 60 ? 2 : big < 160 ? 3 : big < 500 ? 4 : 5) : 0;
      const order = pool.map((q, i) => ({ q, o: r(160 + i) })).sort((a, b) => a.o - b.o);
      for (const { q, o } of order) {
        if (!left2) break;
        if (r(180 + Math.floor(o * 997) % 40) < q[0] && q[1]()) left2--;
      }

      // ---- one or two trees, a few shrubs in the beds
      const standing = grown.get(h.n) ?? 0;
      const want = big > 420 ? 2 : big > 85 ? 1 : 0;
      for (let t = standing; t < want; t++) if (r(340 + t) < (parcel ? 0.6 : 0.75)) tree(t);
      if (h.kind !== 'parcel' && standing < 3 && r(345) < 0.1) {
        const e = frontEdge(h, 0);
        if (e - h.b > 5) grow('spruce', (r(346) < 0.5 ? -1 : 1) * h.a * 0.7, (h.b + e) / 2 + 0.4, 4 + 3 * r(347), 1.4, 2.4);
      }
      let shrubs = clamp(Math.round(big / 45), 1, 7);
      for (let t = 0; t < shrubs * 2 && shrubs; t++) {
        const s = r(350 + t) < 0.5 ? -1 : 1;
        const behind = r(370 + t) < 0.72;
        const u = behind ? (s < 0 ? left + 0.55 : right - 0.55) : s * h.a * (0.35 + 0.6 * r(390 + t));
        const w = behind ? w0 - deep * r(410 + t) : h.b + 0.6 + 2 * r(410 + t);
        if (grow(r(430 + t) < 0.55 ? 'shrub_laurel' : 'shrub_dogwood', u, w, 0.7 + 0.9 * r(450 + t), 0.5, 0.55)) shrubs--;
      }
    }

    function tree(t: number): void {
      for (let k = 0; k < 5; k++) {
        const u = left + 1.6 + (right - left - 3.2) * r(500 + t * 20 + k);
        const w = (terrace?.[2] ?? w0) - 1.6 - (deep - 5) * r(510 + t * 20 + k);
        const what = r(520 + t) < 0.8 ? 'fruit' : 'birch';
        if (grow(what, u, w, what === 'fruit' ? 3.2 + 2 * r(530 + t) : 6 + 3 * r(530 + t), what === 'fruit' ? 1.7 : 1.6, 2.1)) return;
      }
    }
    /** `clear`: metres to walls and to what stands there. */
    function grow(species: GardenPlant['species'], u: number, w: number, height: number, radius: number, clear: number): boolean {
      const isTree = !species.startsWith('shrub');
      if (isTree ? trees >= MOST.trees : plants.length - trees >= MOST.shrubs) return false;
      const [x, z] = fromAxes(h, u, w);
      if (!mineAt(u, w)) return false;
      const foot: Rect = { x, z, hx: isTree ? 0.25 : 0.35, hz: isTree ? 0.25 : 0.35, r: 0 };
      if (booked.some((o) => rectsTouch(o, foot, isTree ? 0.4 : 0.15)) || inDrive(x, z, 0.8) || !site.free(foot, isTree ? 0.5 : 0) || site.bush(foot, isTree ? 0.5 : 0.1)) return false;
      for (let a = 0; a < 8; a++) if (site.houses.has(x + Math.cos((a * Math.PI) / 4) * clear, z + Math.sin((a * Math.PI) / 4) * clear)) return false;
      if (isTree) for (let a = 0; a < 8; a++) if (site.onRoad(x + Math.cos((a * Math.PI) / 4) * 1.6, z + Math.sin((a * Math.PI) / 4) * 1.6, 0)) return false;
      plants.push({ species, x, z, h: height, r: radius, seed: Math.floor(pick(h.seed, Math.round(u * 100) ^ Math.round(w * 10)) * 256) });
      if (isTree) trees++;
      booked.push(foot);
      site.taken.add(foot);
      return true;
    }

    /** Behind blocks of flats: what all share. */
    function court(): void {
      const n = clamp(Math.round(h.ground / 160), 1, 4);
      const yard = (m: GardenModel, k: number): boolean => {
        for (let t = 0; t < 8; t++) {
          const u = -h.a + 2 * h.a * r(k + t * 2);
          const w = -h.b - 1.5 - Math.max(0, h.back - 4) * r(k + 1 + t * 2);
          if (put(m, u, w, [0, 1])) return true;
        }
        return false;
      };
      if (r(600) < 0.55) yard('garden-poles', 610);
      if (r(601) < 0.4) yard('garden-beater', 640);
      if (r(602) < 0.2) yard('garden-sandbox', 670);
      if (r(603) < 0.3) yard('garden-bench', 700);
      for (let t = 0; t < n * 2; t++) grow(r(730 + t) < 0.6 ? 'shrub_laurel' : 'shrub_dogwood', -h.a + 2 * h.a * r(740 + t), (r(750 + t) < 0.6 ? -1 : 1) * (h.b + 0.9), 0.8 + 0.8 * r(760 + t), 0.6, 0.6);
    }
  }

  /** Metres from the middle of a house to the end of its front ground at `u`. */
  function frontEdge(h: Home, u: number): number {
    let w = h.b + 0.3;
    while (w < h.b + h.front && ownerAt(p, ...fromAxes(h, u, w + 0.25)) === h.n) w += 0.25;
    return w;
  }
  /** The front wall at `u`. */
  function houseFront(h: Home, u: number): number {
    let w = h.b;
    while (w > 0 && ownerAt(p, ...fromAxes(h, u, w - 0.25)) === h.n) w -= 0.25;
    return w;
  }
  /** Where along the front one gets in: the opening of the fence nearest to `u`; null = there is no ground in front. */
  function gateNear(h: Home, u: number): number | null {
    let best: number | null = null;
    for (let o = 0; o <= h.a; o += 0.4) {
      for (const s of [1, -1]) {
        const v = u + s * o;
        if (Math.abs(v) > h.a) continue;
        const e = frontEdge(h, v);
        if (e < h.b + 0.8) continue;
        const [x, z] = fromAxes(h, v, e + 0.3);
        if (fences.distance(x, z, 0.75) === Infinity) return v;
        best ??= v;
      }
    }
    return best;
  }
}

const GREEN = new Set([4, 5, 6, 7]);
const ROUND = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1], [-2, 0], [2, 0], [0, -2], [0, 2]] as const;
const cm = (v: number): number => Math.round(v * 100) / 100;

function inside(q: Rect, x: number, z: number, more: number): boolean {
  const [c, s] = [Math.cos(q.r), Math.sin(q.r)];
  const [dx, dz] = [x - q.x, z - q.z];
  return Math.abs(c * dx - s * dz) < q.hx + more && Math.abs(s * dx + c * dz) < q.hz + more;
}

/** Cuts a line where it changes from the back to the front of the houses, and leaves out what is taken. */
function byZone(line: readonly number[], front: (x: number, z: number) => boolean, taken: (x: number, z: number) => boolean): [number[], boolean][] {
  const out: [number[], boolean][] = [];
  let part: number[] = [];
  let zone: boolean | null = null;
  const end = (): void => {
    if (part.length >= 4) out.push([part, zone!]);
    part = [];
  };
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const l = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.round(l / 0.5));
    for (let s = 0; s < steps; s++) {
      const [t0, t1] = [s / steps, (s + 1) / steps];
      const [mx, mz] = [ax + ((bx - ax) * (t0 + t1)) / 2, az + ((bz - az) * (t0 + t1)) / 2];
      const now = taken(mx, mz) ? null : front(mx, mz);
      if (now !== zone) {
        if (zone !== null) end();
        zone = now;
        if (now !== null) part = [ax + (bx - ax) * t0, az + (bz - az) * t0];
      }
      if (now === null) continue;
      const [x, z] = [ax + (bx - ax) * t1, az + (bz - az) * t1];
      // straight on: the last point moves along
      const n = part.length;
      if (s > 0 && n >= 4) [part[n - 2], part[n - 1]] = [x, z];
      else part.push(x, z);
    }
  }
  end();
  return out.filter(([l]) => l.length >= 4 && Math.hypot(l[0]! - l.at(-2)!, l[1]! - l.at(-1)!) + (l.length > 4 ? 1 : 0) > 0.7);
}

/** An opening of a metre in the fence of an allotment, in front of its hut. */
function withGate(line: number[], length: number, h: Home): number[][] {
  if (length < 3) return [line];
  // the point of the line that lies straight in front of the hut
  let best = { d: 1.2, i: -1, x: 0, z: 0 };
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const [fx, fz] = fromAxes(h, 0, h.b + h.front + 4);
    const den = (bx - ax) * (fz - h.z) - (bz - az) * (fx - h.x);
    if (Math.abs(den) < 1e-6) continue;
    const t = ((h.x - ax) * (fz - h.z) - (h.z - az) * (fx - h.x)) / den;
    if (t < 0 || t > 1) continue;
    const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
    if (pointToSegment(x, z, h.x, h.z, fx, fz) < best.d) best = { d: 0, i, x, z };
  }
  if (best.i < 0) return [line];
  const { i, x, z } = best;
  const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
  const l = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [((bx - ax) / l) * 0.65, ((bz - az) / l) * 0.65];
  const parts = [[...line.slice(0, i + 2), x - ux, z - uz], [x + ux, z + uz, ...line.slice(i + 2)]];
  return parts.filter((q) => Math.hypot(q[0]! - q.at(-2)!, q[1]! - q.at(-1)!) > 0.8);
}
