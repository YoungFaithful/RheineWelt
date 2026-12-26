// Which ground belongs to which house. The map has no plots, so they are worked out: every home (and every hut in an
// allotment) claims the open ground round it, and where two claims meet runs the border. A claim is measured in the
// house's own axes, sideways three times as dear as to the front and back: between two houses in a row the border then
// runs straight on from the wall between them, as real ones do, also where one stands a step further back. Streets, water, public
// green and mapped fences end a claim. Pure; the same whichever square asks.
import { STREET, type Area, type Site, type SiteTile } from '../site';
import { Surface } from '../surface-map';
import { insideRing } from '../../lines';

/** Metres of ground looked at round a square, and round it the homes that have a say. */
const MARGIN = 100;
const HOMES = 92;

/** How a home stands: that decides what its garden is like. */
export type HomeKind = 'row' | 'detached' | 'villa' | 'court' | 'flats' | 'parcel';

/** A door the house is drawn with: where, and which way it looks. */
export interface Door {
  x: number;
  z: number;
  nx: number;
  nz: number;
  garage: boolean;
  /** Metres; not known where a door is made by hand. */
  wide?: number;
}

export interface Home {
  /** Number in this list, from 1. */
  n: number;
  /** A fixed number of its place: who comes first, and what its garden is made of. */
  seed: number;
  ring: readonly number[];
  area: number;
  h: number;
  kind: HomeKind;
  x: number;
  z: number;
  /** Unit vectors along the front and out of it to the street. */
  sx: number;
  sz: number;
  fx: number;
  fz: number;
  /** Half its size along both. */
  a: number;
  b: number;
  /** Metres of ground it can claim to the front, back and sides. */
  front: number;
  back: number;
  side: number;
  /** Where along the front its door is, when that is known. */
  door: number | null;
  /** Square metres of its ground. */
  ground: number;
}

/** What a cell of the grid is. */
export const enum Cell {
  open = 0,
  /** House, street, water: nobody's. */
  shut = 1,
  /** A mapped or baked fence, wall or hedge: ground of a plot, but its end. */
  fence = 2,
  house = 3,
}

export interface Plots {
  x0: number;
  z0: number;
  /** Cells of a metre along one side. */
  n: number;
  /** Number of the home, 0 = nobody's. */
  owner: Uint16Array;
  cell: Uint8Array;
  homes: Home[];
}

export const at = (p: Plots, x: number, z: number): number => {
  const [i, j] = [Math.floor(x - p.x0), Math.floor(z - p.z0)];
  return i >= 0 && j >= 0 && i < p.n && j < p.n ? j * p.n + i : -1;
};
export const ownerAt = (p: Plots, x: number, z: number): number => {
  const k = at(p, x, z);
  return k < 0 ? 0 : p.owner[k]!;
};

/** Along the front (u) and out to the street (w), from the middle of the house. */
export const inAxes = (h: Home, x: number, z: number): [number, number] => {
  const [dx, dz] = [x - h.x, z - h.z];
  return [dx * h.sx + dz * h.sz, dx * h.fx + dz * h.fz];
};
export const fromAxes = (h: Home, u: number, w: number): [number, number] => [h.x + h.sx * u + h.fx * w, h.z + h.sz * u + h.fz * w];

const SIDEWAYS = 3;
/** How dear a point is to a home; Infinity = out of its reach (`bound` false: as if it had none). */
export function claim(h: Home, x: number, z: number, bound = true): number {
  const [u, w] = inAxes(h, x, z);
  const side = Math.max(0, Math.abs(u) - h.a);
  const deep = Math.max(0, Math.abs(w) - h.b);
  if (bound && (side > h.side || deep > (w > 0 ? h.front : h.back))) return Infinity;
  return deep + SIDEWAYS * side;
}
/** The way in which a claim grows, per metre. */
export function climb(h: Home, x: number, z: number): [number, number] {
  const [u, w] = inAxes(h, x, z);
  let [gx, gz] = [0, 0];
  if (Math.abs(u) > h.a) [gx, gz] = [SIDEWAYS * Math.sign(u) * h.sx, SIDEWAYS * Math.sign(u) * h.sz];
  if (Math.abs(w) > h.b) [gx, gz] = [gx + Math.sign(w) * h.fx, gz + Math.sign(w) * h.fz];
  return [gx, gz];
}

const HOME = /^(31001_(1000|1010|1020|1021|1022|1023|1100|1110|1120|1122|1130|1131)|osm:(house|detached|terrace|residential|semidetached_house|apartments))$/;
const HUT = /^(31001_131\d|osm:(shed|allotment_house|cabin))$/;
/** Smaller ones are porches and wings of the house beside them. */
const LEAST = 30;
/** Areas that are nobody's garden. */
const PUBLIC = /^(park|nature_reserve|forest|wetland|pitch|sand|playground|sports_track|sports_ground|road_area|platform|parking|bicycle_parking|square|fountain|cemetery|farmland|farmyard|construction|railway_land|school_ground|industrial|meadow|scrub|orchard)$/;
/** Ground classes of `surface.png` on which nothing grows: asphalt, water, sports, ballast. */
const BARE = new Set([1, 8, 9, 10]);

export interface PlotsInput {
  site: Site;
  tiles: readonly SiteTile[];
  own: Area;
  doors?: readonly Door[];
  /** Ground class at a point; 0 = unknown. */
  classAt?: (x: number, z: number) => number;
}

/** Fills an outline: every cell whose middle lies inside. */
function fill(p: { x0: number; z0: number; n: number }, rings: readonly (readonly number[])[], visit: (k: number) => void): void {
  const ring = rings[0]!;
  let [z0, z1] = [Infinity, -Infinity];
  for (let i = 1; i < ring.length; i += 2) [z0, z1] = [Math.min(z0, ring[i]!), Math.max(z1, ring[i]!)];
  const xs: number[] = [];
  for (let j = Math.max(0, Math.floor(z0 - p.z0)); j <= Math.min(p.n - 1, Math.floor(z1 - p.z0)); j++) {
    const z = p.z0 + j + 0.5;
    xs.length = 0;
    for (const r of rings) {
      for (let i = 0, q = r.length - 2; i < r.length; q = i, i += 2) {
        const [zi, zq] = [r[i + 1]!, r[q + 1]!];
        if (zi > z !== zq > z) xs.push(((r[q]! - r[i]!) * (z - zi)) / (zq - zi) + r[i]!);
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let i = Math.max(0, Math.ceil(xs[k]! - p.x0 - 0.5)); i <= Math.min(p.n - 1, Math.floor(xs[k + 1]! - p.x0 - 0.5)); i++) visit(j * p.n + i);
    }
  }
}
/** Every cell a line passes through. */
function trace(p: { x0: number; z0: number; n: number }, line: readonly number[], visit: (k: number) => void): void {
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]! - p.x0, line[i + 1]! - p.z0, line[i + 2]! - p.x0, line[i + 3]! - p.z0];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.35));
    for (let s = 0; s <= steps; s++) {
      const [x, z] = [Math.floor(ax + ((bx - ax) * s) / steps), Math.floor(az + ((bz - az) * s) / steps)];
      if (x >= 0 && z >= 0 && x < p.n && z < p.n) visit(z * p.n + x);
    }
  }
}

const areaOf = (r: readonly number[]): number => {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!;
  return Math.abs(s) / 2;
};

/** A whole number that differs from place to place. */
export const seedOf = (x: number, z: number): number => {
  let h = Math.imul(Math.round(x * 20) ^ 0x5bd1e995, 0x9e3779b1) ^ Math.imul(Math.round(z * 20), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
};
/** The k-th number 0..1 of a seed. */
export const pick = (seed: number, k: number): number => {
  let h = Math.imul(seed ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export function findPlots({ site, tiles, own, doors = [], classAt }: PlotsInput): Plots {
  const n = own.x1 - own.x0 + 2 * MARGIN;
  const p: Plots = { x0: own.x0 - MARGIN, z0: own.z0 - MARGIN, n, owner: new Uint16Array(n * n), cell: new Uint8Array(n * n), homes: [] };
  const { cell, owner } = p;
  const shut = (k: number): void => void (cell[k] = Cell.shut);

  // ---- what is not anybody's garden
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [x, z] = [p.x0 + i + 0.5, p.z0 + j + 0.5];
      if (site.surface.at(x, z) !== Surface.none || (classAt && BARE.has(classAt(x, z)))) cell[j * n + i] = Cell.shut;
    }
  }
  const allotments: (readonly number[][])[] = [];
  for (const t of tiles) {
    for (const a of t.areas ?? []) {
      if (!a.rings[0]) continue;
      if (a.kind === 'allotments') allotments.push(a.rings);
      else if (PUBLIC.test(a.kind) && a.type !== 'underground') fill(p, a.rings, shut);
    }
    for (const w of t.water ?? []) {
      const { rings, line } = w as { rings?: number[][]; line?: number[] };
      if (rings?.[0]) fill(p, rings, shut);
      if (line) trace(p, line, shut);
    }
    // ways that are drawn on the photo alone, and the ground of tracks
    for (const r of t.roads) {
      if (r.tunnel || (r.layer ?? 0) < 0) continue;
      const half = STREET.test(r.class) ? r.width / 2 : 0;
      for (let o = -half; o <= half; o += 1) trace(p, o ? beside(r.line, o) : r.line, shut);
      if (half) trace(p, beside(r.line, half), shut);
    }
    for (const r of t.rails ?? []) if (!r.tunnel) for (const o of [-2, 0, 2]) trace(p, beside(r.line, o), shut);
  }
  // an allotment lies inside a larger park now and then: its own ground stays open
  const garden = new Uint8Array(allotments.length ? n * n : 0);
  for (const rings of allotments) fill(p, rings, (k) => void (garden[k] = 1));
  for (const t of tiles) for (const b of t.buildings) fill(p, [b.ring], (k) => void (cell[k] = Cell.house));
  const fenced = (k: number): void => void (cell[k] === Cell.open && (cell[k] = Cell.fence));
  for (const t of tiles) {
    for (const r of t.runs ?? []) trace(p, r.line, fenced);
    for (const b of t.runs ? t.barriers : (t.mapped?.barriers ?? t.barriers)) if (b.kind !== 'bollard_row') trace(p, b.line, fenced);
  }

  // ---- the homes, in an order that does not depend on the square
  const near = (x: number, z: number): boolean => x > own.x0 - HOMES && x < own.x1 + HOMES && z > own.z0 - HOMES && z < own.z1 + HOMES;
  const doorsIn = new Map<number, Door[]>();
  const square = (x: number, z: number): number => Math.floor(x / 8) * 100003 + Math.floor(z / 8);
  for (const d of doors) {
    if (!near(d.x, d.z)) continue;
    const k = square(d.x, d.z);
    const list = doorsIn.get(k);
    if (list) list.push(d);
    else doorsIn.set(k, [d]);
  }
  const seen = new Set<string>();
  for (const t of tiles) {
    for (const b of t.buildings) {
      const hut = HUT.test(b.fn ?? '');
      if (!hut && !HOME.test(b.fn ?? '')) continue;
      const m = measure(b.ring);
      if (!near(m.x, m.z) || (!hut && m.area < LEAST)) continue;
      if (hut && !(garden.length && garden[at(p, m.x, m.z)])) continue;
      const key = `${b.ring[0]}_${b.ring[1]}_${m.area}`;
      if (seen.has(key)) continue;
      seen.add(key);
      p.homes.push(asHome(b.ring, (b as { h?: number }).h ?? 8, m, hut));
    }
  }
  p.homes.sort((a, b) => a.seed - b.seed || a.x - b.x || a.z - b.z);
  p.homes.forEach((h, i) => (h.n = i + 1));

  // ---- the claims
  const best = new Float32Array(n * n).fill(Infinity);
  const visited = new Uint16Array(n * n);
  const stack: number[] = [];
  /** Walks over the open ground a home can reach; `visit` says whether it goes on from there. */
  const walk = (h: Home, visit: (k: number, x: number, z: number) => boolean): void => {
    stack.length = 0;
    const r = Math.hypot(h.a, h.b) + 1.5;
    const step = (k: number): void => {
      if (visited[k] === h.n || (cell[k] !== Cell.open && cell[k] !== Cell.fence)) return;
      visited[k] = h.n;
      const [x, z] = [p.x0 + (k % n) + 0.5, p.z0 + Math.floor(k / n) + 0.5];
      if (visit(k, x, z) && cell[k] === Cell.open) stack.push(k);
    };
    for (let j = Math.max(1, Math.floor(h.z - r - p.z0)); j <= Math.min(n - 2, h.z + r - p.z0); j++) {
      for (let i = Math.max(1, Math.floor(h.x - r - p.x0)); i <= Math.min(n - 2, h.x + r - p.x0); i++) {
        const k = j * n + i;
        if (cell[k] === Cell.house || cell[k] === Cell.shut) continue;
        // beside its wall
        for (const [q, dx, dz] of [[k - 1, -1, 0], [k + 1, 1, 0], [k - n, 0, -1], [k + n, 0, 1]] as const) {
          if (cell[q] === Cell.house && insideRing(p.x0 + i + 0.5 + dx, p.z0 + j + 0.5 + dz, h.ring)) {
            step(k);
            break;
          }
        }
      }
    }
    for (let k = stack.pop(); k !== undefined; k = stack.pop()) {
      const i = k % n;
      if (i > 0) step(k - 1);
      if (i < n - 1) step(k + 1);
      if (k >= n) step(k - n);
      if (k < n * (n - 1)) step(k + n);
    }
  };
  for (const h of p.homes) {
    const parcel = h.kind === 'parcel';
    walk(h, (k, x, z) => {
      const c = claim(h, x, z);
      if (c === Infinity || (garden.length > 0 && !!garden[k] !== parcel)) return false;
      if (c < best[k]! - 1e-4) {
        best[k] = c;
        owner[k] = h.n;
      }
      return true;
    });
  }
  // what is cut off from its house by the ground of others is nobody's
  visited.fill(0);
  const joined = new Uint8Array(n * n);
  for (const h of p.homes) {
    walk(h, (k) => {
      if (owner[k] !== h.n) return false;
      joined[k] = 1;
      h.ground++;
      return true;
    });
  }
  for (let k = 0; k < owner.length; k++) if (!joined[k]) owner[k] = 0;
  return p;

  function asHome(ring: readonly number[], height: number, m: Measured, hut: boolean): Home {
    const { x, z, area } = m;
    let [fx, fz, sx, sz, a, b] = [m.uz, -m.ux, m.ux, m.uz, m.a, m.b];
    // which of its four sides is the front: the one with the door that is nearest to a street, else the one that looks to the street
    const roads = hut ? site.ways : site.streets;
    const to = roads.nearest(x, z, 70) ?? site.ways.nearest(x, z, 40);
    let [tx, tz] = to ? [to.x - x, to.z - z] : [fx, fz];
    let entry: Door | null = null;
    if (!hut) {
      let least = Infinity;
      const r = Math.hypot(a, b) + 1;
      for (let i = Math.floor((x - r) / 8); i <= Math.floor((x + r) / 8); i++) {
        for (let j = Math.floor((z - r) / 8); j <= Math.floor((z + r) / 8); j++) {
          for (const d of doorsIn.get(i * 100003 + j) ?? []) {
            if (d.garage || !insideRing(d.x - d.nx * 0.5, d.z - d.nz * 0.5, ring)) continue;
            const far = site.streets.nearest(d.x, d.z, 60)?.distance ?? 60;
            if (far < least) [least, entry] = [far, d];
          }
        }
      }
      if (entry) [tx, tz] = [(entry as Door).nx, (entry as Door).nz];
    }
    const [along, out] = [tx * sx + tz * sz, tx * fx + tz * fz];
    if (Math.abs(along) > Math.abs(out)) {
      const s = Math.sign(along);
      [fx, fz, sx, sz, a, b] = [s * sx, s * sz, -s * fx, -s * fz, b, a];
    } else if (out < 0) [fx, fz, sx, sz] = [-fx, -fz, -sx, -sz];

    // walls shared with a neighbour, by points half a metre outside
    let [shared, wall] = [0, 0];
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [dx, dz] = [ring[i]! - ring[j]!, ring[i + 1]! - ring[j + 1]!];
      const l = Math.hypot(dx, dz);
      if (l < 1.5) continue;
      for (let s = 0.75; s < l; s += 1.5) {
        const [px, pz] = [ring[j]! + (dx * s) / l, ring[j + 1]! + (dz * s) / l];
        wall++;
        for (const o of [0.5, -0.5]) {
          const n0 = site.houses.at(px - (dz / l) * o, pz + (dx / l) * o);
          if (n0 >= 0 && site.houses.ring(n0) !== ring && areaOf(site.houses.ring(n0)) >= LEAST) {
            shared++;
            break;
          }
        }
      }
    }
    const row = shared >= 2 && shared > wall * 0.08;
    const flats = height > 16.5 || (height > 9 && area > 330);
    const kind: HomeKind = hut ? 'parcel' : flats ? 'flats' : height > 11.8 ? 'court' : row ? 'row' : area > 175 ? 'villa' : 'detached';
    const reach = { row: [12, 26, 7], detached: [14, 24, 9], villa: [18, 32, 14], court: [8, 22, 8], flats: [12, 16, 10], parcel: [9, 9, 7] }[kind] as [number, number, number];
    const door = entry as Door | null;
    const u = door ? (door.x - x) * sx + (door.z - z) * sz : null;
    return { n: 0, seed: seedOf(ring[0]! + x, ring[1]! + z), ring, area, h: height, kind, x, z, sx, sz, fx, fz, a, b, front: reach[0], back: reach[1], side: reach[2], door: u, ground: 0 };
  }
}

interface Measured {
  x: number;
  z: number;
  ux: number;
  uz: number;
  a: number;
  b: number;
  area: number;
}
/** The box round an outline that lies along most of its walls. */
function measure(ring: readonly number[]): Measured {
  // directions of the walls, a quarter turn being the same
  let [c, s] = [0, 0];
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [dx, dz] = [ring[i]! - ring[j]!, ring[i + 1]! - ring[j + 1]!];
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) continue;
    const t = 4 * Math.atan2(dz, dx);
    [c, s] = [c + l * Math.cos(t), s + l * Math.sin(t)];
  }
  const t = Math.atan2(s, c) / 4;
  const [ux, uz] = [Math.cos(t), Math.sin(t)];
  let [u0, u1, w0, w1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    const [u, w] = [ring[i]! * ux + ring[i + 1]! * uz, -ring[i]! * uz + ring[i + 1]! * ux];
    [u0, u1, w0, w1] = [Math.min(u0, u), Math.max(u1, u), Math.min(w0, w), Math.max(w1, w)];
  }
  const [u, w] = [(u0 + u1) / 2, (w0 + w1) / 2];
  return { x: u * ux - w * uz, z: u * uz + w * ux, ux, uz, a: (u1 - u0) / 2, b: (w1 - w0) / 2, area: areaOf(ring) };
}

/** A line moved sideways, piece by piece. */
function beside(line: readonly number[], o: number): number[] {
  if (!o) return [...line];
  const out: number[] = [];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const [nx, nz] = [(-(bz - az) / l) * o, ((bx - ax) / l) * o];
    out.push(ax + nx, az + nz, bx + nx, bz + nz);
  }
  return out;
}
