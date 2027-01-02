// Where weeds grow in the town: in the joint behind the kerb, at the foot of walls, fences and posts, in tree pits, along
// paths and tracks, under guard rails, on waste ground. Only looks: nothing here is solid. Pure; the same
// ground gives the same weeds every time. Drawn by weed-layer.ts.
import { hash, rectPoint, type Rect } from './geometry';
import type { Placed, StreetCatalogue } from './catalogue';
import { isRound, type Pit } from './pits/place';
import type { Quarter } from './quarter';
import type { Area, Site, SiteTile } from './site';
import { Surface } from './surface-map';

/** Kinds of plant, by number: `KINDS` of weed-layer.ts draws them in this order. */
export const enum Weed {
  tuft = 0,
  rosette = 1,
  stalks = 2,
  leaves = 3,
  /** A ragged metre of growth in a joint full of dirt, laid along it. */
  strip = 4,
}
/** Of one tile, sorted by cells of `WEED_CELL` metres, in each cell those first that are drawn farthest. */
export interface Weeds {
  /** x, y, z, size in metres. */
  at: Float32Array;
  /** Kind, turn, colour (0 straw … 255 green), rank in its cell (0 … 255). */
  look: Uint8Array;
  /** cell x, cell z, first, how many. */
  cells: Int32Array;
}
export const WEED_CELL = 20;
/** Lots above this are not drawn, everywhere the same: no step in the growth where two tiles meet. */
const THIN = 0.3;
/** At most so many in a tile of 500 m, should one ever have more. */
export const WEEDS_PER_TILE = 32000;

const HARD = [Surface.pavement, Surface.drive, Surface.path, Surface.kerb] as const;
/** Weeds come in patches a few strides long, 0..1. */
const patch = (x: number, z: number): number => {
  const s = Math.sin(x * 0.53 + 1.9 * Math.sin(z * 0.31)) + Math.sin(z * 0.61 + 1.6 * Math.sin(x * 0.27 + 1)) + 0.7 * Math.sin((x + z) * 1.37 + 2 * Math.sin((x - z) * 0.83));
  return Math.max(0, Math.min(1, 0.5 + s * 0.33));
};
/** What a place grows: chance per spot, metres high from and to, share of stalks and of dead leaves. */
interface Bed {
  p: number;
  low: number;
  high: number;
  stalks: number;
  leaves: number;
  /** Where people walk and drive past the lot is halved and halved again: thinned last. */
  seen: number;
}
const JOINT: Bed = { p: 0.95, low: 0.07, high: 0.24, stalks: 0.05, leaves: 0.12, seen: 0.3 };
const WALL: Bed = { p: 0.85, low: 0.1, high: 0.36, stalks: 0.14, leaves: 0.18, seen: 0.4 };
/** In back yards, where nobody has mapped the ground: thinner. */
const YARD: Bed = { ...WALL, p: 0.12, seen: 1 };
const FENCE: Bed = { p: 0.6, low: 0.12, high: 0.4, stalks: 0.2, leaves: 0.1, seen: 0.6 };
const RAIL: Bed = { p: 0.8, low: 0.14, high: 0.42, stalks: 0.32, leaves: 0.03, seen: 0.4 };
const FOOT: Bed = { p: 0.85, low: 0.09, high: 0.3, stalks: 0.08, leaves: 0.1, seen: 0.4 };
const PIT: Bed = { p: 0.9, low: 0.09, high: 0.27, stalks: 0.06, leaves: 0.34, seen: 0.4 };
const PATH: Bed = { p: 0.36, low: 0.08, high: 0.26, stalks: 0.08, leaves: 0.14, seen: 0.5 };
const TRACK: Bed = { p: 0.36, low: 0.12, high: 0.42, stalks: 0.36, leaves: 0.02, seen: 0.8 };
/** Sidings hardly used, and the strip between the ballast and the bank. */
const SIDING: Bed = { p: 0.8, low: 0.14, high: 0.55, stalks: 0.4, leaves: 0.02, seen: 0.7 };
const BANK: Bed = { p: 0.6, low: 0.18, high: 0.6, stalks: 0.42, leaves: 0.03, seen: 0.8 };
const WASTE: Bed = { p: 0.5, low: 0.15, high: 0.5, stalks: 0.42, leaves: 0.04, seen: 1 };

/** Beside paving somebody sweeps now and then: what stands in the joints is small and there is not much of it. */
const swept = (b: Bed): Bed => ({ ...b, p: b.p * 0.6, low: b.low * 0.5, high: b.high * 0.48, stalks: b.stalks * 0.12 });
const SWEPT = new Map([JOINT, WALL, YARD, FENCE, FOOT, PIT, PATH].map((b) => [b, swept(b)]));

/** `fine`: see `swept`. `own`: only what grows inside it is kept (a tile). `most`: the budget. */
export function placeWeeds(site: Site, tiles: readonly SiteTile[], objects: readonly Placed[], kit: StreetCatalogue, quarter: Quarter, own: Area | null, most = WEEDS_PER_TILE, pits: readonly Pit[] = [], fine = false): Weeds {
  const at: number[] = [];
  const look: number[] = [];
  const lot: number[] = [];
  const near = (x: number, z: number, r: number): boolean => !own || (x >= own.x0 - r && x < own.x1 + r && z >= own.z0 - r && z < own.z1 + r);
  const reaches = (line: readonly number[], r: number): boolean => {
    if (!own) return true;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i + 1 < line.length; i += 2) [x0, x1, z0, z1] = [Math.min(x0, line[i]!), Math.max(x1, line[i]!), Math.min(z0, line[i + 1]!), Math.max(z1, line[i + 1]!)];
    return x1 >= own.x0 - r && x0 < own.x1 + r && z1 >= own.z0 - r && z0 < own.z1 + r;
  };

  /** Perhaps a plant here. `rail` = also on ballast. */
  const grow = (x: number, z: number, wild: Bed, rail = false): void => {
    if (!near(x, z, 0)) return;
    const bed = (fine && SWEPT.get(wild)) || wild;
    const h = hash(x * 3.1, z * 2.7);
    const q = quarter.at(x, z);
    if (h > Math.min(0.95, bed.p * q * (0.25 + 1.5 * patch(x, z)))) return;
    const ground = site.surface.at(x, z);
    if (ground === Surface.lane || (ground === Surface.track && !rail) || site.houses.has(x, z) || site.kept(x, z, 0.1) || site.atDeck(x, z, 0.1, 0.5)) return;
    const y = site.standAt(x, z);
    if (y === null) return;
    const [a, b, c, d] = [hash(x, z * 5.3), hash(x * 7.7, z), hash(x + 31, z - 17), hash(z * 1.7, x * 2.3)];
    const stalks = Math.min(0.6, bed.stalks * (q > 1.5 ? 1.6 : 1));
    const kind = a < stalks ? Weed.stalks : a < stalks + bed.leaves ? Weed.leaves : a > (fine ? 0.58 : 0.76) && ground !== Surface.track ? Weed.rosette : Weed.tuft;
    const tall = bed.low + (bed.high - bed.low) * b * b * (q > 1.5 ? 1.25 : 1);
    const size = kind === Weed.stalks ? 0.18 + tall * 1.7 : kind === Weed.leaves ? 0.16 + 0.2 * b : kind === Weed.rosette ? 0.09 + tall * 0.55 : tall;
    at.push(x, y - 0.005, z, size);
    look.push(kind, Math.floor(c * 256), Math.floor(d * 256), 0);
    lot.push(hash(x * 1.3 + 7, z * 4.1) * bed.seen);
  };
  /** Perhaps a metre of growth along (dx, dz): where the patch is thick, one joins the next. */
  const lay = (x: number, z: number, dx: number, dz: number, wild: Bed, long = 1, sure = 0): void => {
    if (!near(x, z, 0)) return;
    const bed = (fine && SWEPT.get(wild)) || wild;
    const q = quarter.at(x, z);
    const h = hash(x * 5.9, z * 1.9);
    if (h > Math.min(0.96, q * (1.55 * patch(x, z) - 0.12 + sure) * Math.min(1, bed.p * 1.1))) return;
    const g = site.surface.at(x, z);
    if (g === Surface.lane || g === Surface.track || site.houses.has(x, z) || site.kept(x, z, 0.1) || site.atDeck(x, z, 0.1, 0.5)) return;
    const y = site.standAt(x, z);
    if (y === null) return;
    const turn = Math.atan2(dz, dx) / (2 * Math.PI) + (h * 997 % 1 < 0.5 ? 0.5 : 0);
    at.push(x, y, z, long * (0.85 + 0.45 * hash(z, x * 3.3)));
    look.push(Weed.strip, Math.floor((turn + 2) * 256) & 255, Math.floor(hash(x + 31, z - 17) * 256), 0);
    lot.push(hash(x * 1.3 + 7, z * 4.1) * bed.seen * 0.5);
  };
  /** Tall grass and weeds in the earth round a trunk, thickest at its foot and along the edge; round a grating only at the foot. */
  const growPit = (p: Pit): void => {
    const grate = p.kind === 'grate' || p.kind === 'disc';
    const heap = p.kind === 'heap';
    const [hx, hz] = grate ? [0.36, 0.36] : heap ? [p.hx, p.hz] : [p.hx - 0.09, p.hz - 0.09];
    const n = Math.min(64, Math.round(4 * hx * hz * (grate ? 30 : 24)));
    const lush = 0.55 + 0.9 * hash(p.tree.x * 1.7, p.tree.z * 2.9); // one pit is mown or trodden, the next one not
    const foot: Rect = { x: p.x, z: p.z, hx, hz, r: p.rotation };
    for (let i = 0; i < n; i++) {
      const [a, b, c, d, e] = [0, 1, 2, 3, 4].map((k) => hash(p.tree.x + i * 1.37 + k * 7.1, p.tree.z - i * 0.73 + k * 3.3)) as [number, number, number, number, number];
      let [u, v] = [2 * a - 1, 2 * b - 1];
      if (isRound(p.kind)) [u, v] = [u * Math.sqrt(1 - (v * v) / 2), v * Math.sqrt(1 - (u * u) / 2)];
      const [x, z] = rectPoint(foot, u * hx, v * hz);
      const trunk = Math.hypot(x - p.tree.x, z - p.tree.z);
      if (!near(x, z, 0) || trunk < 0.2 || c > lush) continue;
      const kind = d < 0.08 ? Weed.stalks : d < 0.2 ? Weed.leaves : d < 0.38 ? Weed.rosette : Weed.tuft;
      const tall = (0.17 + 0.25 * e) * (grate ? 0.6 : 1) * (trunk < 0.45 ? 1.2 : 1);
      const size = kind === Weed.stalks ? 0.3 + tall : kind === Weed.leaves ? 0.16 + 0.14 * e : kind === Weed.rosette ? 0.1 + tall * 0.35 : tall;
      const y = p.y - Math.tan(p.pitch) * v * hz - Math.tan(p.roll) * u * hx;
      at.push(x, y + 0.012, z, size);
      look.push(kind, Math.floor(e * 256) & 255, Math.floor(90 + 165 * hash(x, z)), 0);
      lot.push(THIN * 0.95 * hash(x * 1.3 + 7, z * 4.1));
    }
  };
  /** Along a line, every `step` metres; `side` = metres to the right of it. */
  const along = (line: readonly number[], step: number, visit: (x: number, z: number, nx: number, nz: number) => void): void => {
    let next = step / 2;
    let done = 0;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 1e-6) continue;
      const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
      for (; next <= done + l; next += step) {
        const [x, z] = [ax + ux * (next - done), az + uz * (next - done)];
        const j = (hash(x, z) - 0.5) * step * 0.8;
        if (near(x, z, 3)) visit(x + ux * j, z + uz * j, -uz, ux);
      }
      done += l;
    }
  };

  for (const p of pits) growPit(p);
  const dug = new Set(pits.map((p) => `${p.tree.x} ${p.tree.z}`));

  // the joint behind the kerb stones, and what wind and brooms leave in the gutter
  for (const run of site.kerbs.runs) {
    if (!run[0] || !reaches(run[0].kerb.line, 1)) continue;
    for (const [i, k] of run.entries()) {
      if ((k.drop && k.drop !== 'corner') || site.gone(k)) continue;
      const w = 0.15 + 0.05 * hash(k.x, k.z + 3);
      const j = (hash(k.z, k.x) - 0.5) * 0.45;
      grow(k.x + k.nx * w + k.nz * j, k.z + k.nz * w - k.nx * j, JOINT);
      if (i % 2) lay(k.x + k.nx * 0.17, k.z + k.nz * 0.17, -k.nz, k.nx, JOINT);
      // a narrow island: between its stones too
      if (k.depth > 0.6 && k.depth < 2.6 && k.kerb.behind === 'pavement') grow(k.x + k.nx * k.depth * hash(k.x + 5, k.z), k.z + k.nz * k.depth * hash(k.x + 5, k.z), JOINT);
    }
  }
  for (const t of tiles) {
    // the foot of the houses
    for (const { ring } of t.buildings) {
      if (!reaches(ring, 1)) continue;
      let area = 0;
      const n = ring.length;
      for (let i = 0; i < n; i += 2) area += ring[i]! * ring[(i + 3) % n]! - ring[(i + 2) % n]! * ring[i + 1]!;
      const out = area > 0 ? -1 : 1;
      const closed = ring[0] === ring[n - 2] && ring[1] === ring[n - 1] ? ring : [...ring, ring[0]!, ring[1]!];
      along(closed, 0.9, (x, z, nx, nz) => {
        if (HARD.includes(site.surface.at(x + nx * out * 0.4, z + nz * out * 0.4) as (typeof HARD)[number])) lay(x + nx * out * 0.13, z + nz * out * 0.13, -nz, nx, WALL, 1, 0.2);
      });
      along(closed, 0.45, (x, z, nx, nz) => {
        const g = site.surface.at(x + nx * out * 0.4, z + nz * out * 0.4);
        grow(x + nx * out * 0.14, z + nz * out * 0.14, HARD.includes(g as (typeof HARD)[number]) ? WALL : YARD);
      });
    }
    // fences, walls and guard rails on both sides
    const lines = t.runs ?? (t.mapped?.barriers ?? t.barriers).filter((b) => b.kind !== 'hedge' && b.kind !== 'bollard_row').map((b) => ({ t: b.kind, line: b.line }));
    for (const b of lines) {
      if (!reaches(b.line, 1)) continue;
      const guard = /^guard/.test(b.t);
      const wall = /^(brick|render|concrete|stone|noise|wall|retaining_wall)$/.test(b.t);
      along(b.line, 0.9, (x, z, nx, nz) => {
        for (const side of guard || !wall ? [0] : [1, -1]) lay(x + nx * side * 0.2, z + nz * side * 0.2, -nz, nx, guard ? RAIL : wall ? WALL : FENCE, guard ? 1.35 : 1);
      });
      along(b.line, guard ? 0.28 : 0.5, (x, z, nx, nz) => {
        const h = hash(x + 11, z);
        if (guard) return grow(x + nx * (h - 0.5) * 0.7, z + nz * (h - 0.5) * 0.7, RAIL);
        const side = h < 0.5 ? 1 : -1;
        const off = wall ? 0.18 + 0.05 * h : 0.12 * hash(z, x + 3);
        grow(x + nx * side * off, z + nz * side * off, wall ? WALL : FENCE);
      });
    }
    // tree pits in paved ground; under other trees the grass of the vegetation grows
    for (const p of t.trees) {
      if (dug.has(`${p.x} ${p.z}`) || !near(p.x, p.z, 1) || !HARD.includes(site.surface.at(p.x, p.z) as (typeof HARD)[number])) continue;
      for (let i = 0; i < 16; i++) {
        const [a, r] = [hash(p.x + i, p.z) * 6.283, 0.5 + 0.5 * hash(p.x, p.z + i)];
        grow(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, PIT);
      }
    }
    // the edges of foot and cycle paths, where the ground beside them is not paved
    for (const r of t.roads) {
      if (!/^(footway|path|cycleway|track|pedestrian|bridleway|service)/.test(r.class) || r.bridge || r.tunnel || !reaches(r.line, r.width)) continue;
      along(r.line, 0.6, (x, z, nx, nz) => {
        for (const side of [1, -1]) {
          const paved = (d: number): boolean => { const s = site.surface.at(x + nx * side * d, z + nz * side * d); return s !== Surface.none && s !== Surface.verge; };
          // the drawn edge lies within half a metre of the mapped width
          let d = Math.max(0.3, r.width / 2 - 0.5);
          if (!paved(d)) continue;
          while (d < r.width / 2 + 0.6 && paved(d)) d += 0.12;
          if (paved(d)) continue;
          const o = d + (hash(x, z + side) - 0.55) * 0.16;
          grow(x + nx * side * o, z + nz * side * o, PATH);
        }
      });
    }
    // beside the tracks and here and there between the rails
    for (const r of t.rails ?? []) {
      if (r.bridge || r.tunnel || r.embedded || !reaches(r.line, 3)) continue;
      along(r.line, 0.45, (x, z, nx, nz) => {
        const h = hash(x, z + 9);
        const o = h < 0.12 ? (h / 0.12 - 0.5) * 1 : (h < 0.56 ? 1 : -1) * (1.35 + 1.3 * hash(z + 2, x));
        if (!site.swept(x + nx * o, z + nz * o)) grow(x + nx * o, z + nz * o, TRACK, true);
        const side = hash(x + 4, z) < 0.5 ? 1 : -1;
        const far = side * (2.4 + 1.9 * hash(z + 8, x));
        if (!site.swept(x + nx * far, z + nz * far)) grow(x + nx * far, z + nz * far, BANK, true);
      });
      if (r.service || r.class === 'disused') along(r.line, 0.35, (x, z, nx, nz) => {
        const w = (hash(x + 6, z) - 0.5) * 3.6;
        if (!site.swept(x + nx * w, z + nz * w)) grow(x + nx * w, z + nz * w, SIDING, true);
      });
    }
    for (const a of t.areas ?? []) {
      const ring = a.rings[0];
      if (!ring || !reaches(ring, 0)) continue;
      if (a.kind === 'parking' && a.type !== 'underground' && a.type !== 'multi-storey') along([...ring, ring[0]!, ring[1]!], 0.5, (x, z, nx, nz) => grow(x + nx * (hash(x, z) - 0.5) * 0.4, z + nz * (hash(x, z) - 0.5) * 0.4, FENCE));
      if (!/^(construction|railway_land)$/.test(a.kind)) continue;
      const [xs, zs] = [ring.filter((_, i) => i % 2 === 0), ring.filter((_, i) => i % 2 === 1)];
      const [x0, x1] = [Math.max(Math.min(...xs), own?.x0 ?? -Infinity), Math.min(Math.max(...xs), own?.x1 ?? Infinity)];
      const [z0, z1] = [Math.max(Math.min(...zs), own?.z0 ?? -Infinity), Math.min(Math.max(...zs), own?.z1 ?? Infinity)];
      for (let i = Math.ceil(x0 / 3); i * 3 < x1; i++) {
        for (let j = Math.ceil(z0 / 3); j * 3 < z1; j++) {
          const [x, z] = [(i + hash(i, j) * 0.9) * 3, (j + hash(j, i) * 0.9) * 3];
          const g = site.surface.at(x, z);
          if ((g === Surface.none || g === Surface.verge) && quarter.rough(x, z)) grow(x, z, WASTE);
        }
      }
    }
  }
  // round the feet of posts, cabinets, bins and benches
  for (const o of objects) {
    const m = kit.models[o.model];
    if (!m || !near(o.x, o.z, 2) || /^(bicycle|wheelie|fence|wall|weeds|grass)/.test(o.model)) continue;
    const box = m.collision.shape === 'box';
    const foot: Rect = { x: o.x, z: o.z, hx: box ? (m.size[0] / 2) * (o.scaleX ?? 1) : 0.07, hz: box ? m.size[2] / 2 : 0.07, r: o.rotation };
    const n = box ? Math.min(12, Math.round((foot.hx + foot.hz) * 8)) : 6;
    const [c, s] = [Math.cos(o.rotation), Math.sin(o.rotation)];
    for (let i = 0; i < n; i++) {
      const a = hash(o.x + i, o.z) * 6.283;
      const k = 1 / Math.max(Math.abs(Math.cos(a)) / (foot.hx + 0.05), Math.abs(Math.sin(a)) / (foot.hz + 0.05));
      const [u, v] = [Math.cos(a) * k, Math.sin(a) * k];
      grow(o.x + c * u + s * v, o.z - s * u + c * v, FOOT);
    }
  }

  return packWeeds(at, look, lot, most, THIN);
}

/** The budget, then in the order in which they are read: cell by cell. Lots of `thin` and more are left out. */
export function packWeeds(at: readonly number[], look: readonly number[], lot: readonly number[], most: number, thin = Infinity): Weeds {
  let list = lot.flatMap((l, i) => (l < thin ? [i] : []));
  if (list.length > most) list = list.sort((a, b) => lot[a]! - lot[b]!).slice(0, most);
  const cell = (i: number): number => Math.floor(at[i * 4]! / WEED_CELL) * 100003 + Math.floor(at[i * 4 + 2]! / WEED_CELL);
  list.sort((a, b) => cell(a) - cell(b) || lot[a]! - lot[b]!);
  const out: Weeds = { at: new Float32Array(list.length * 4), look: new Uint8Array(list.length * 4), cells: new Int32Array(0) };
  const cells: number[] = [];
  for (let n = 0; n < list.length; n++) {
    const i = list[n]!;
    for (let k = 0; k < 4; k++) {
      out.at[n * 4 + k] = at[i * 4 + k]!;
      out.look[n * 4 + k] = look[i * 4 + k]!;
    }
    if (!n || cell(i) !== cell(list[n - 1]!)) cells.push(Math.floor(at[i * 4]! / WEED_CELL), Math.floor(at[i * 4 + 2]! / WEED_CELL), n, 0);
    cells[cells.length - 1]!++;
  }
  // rank within the cell: a share of the weeds is the first part of every cell
  for (let c = 0; c < cells.length; c += 4) for (let n = 0; n < cells[c + 3]!; n++) out.look[(cells[c + 2]! + n) * 4 + 3] = Math.floor((n / cells[c + 3]!) * 256);
  out.cells = Int32Array.from(cells);
  return out;
}
