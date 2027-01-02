// Openings in the paving round the trunks of street trees: earth with an edge of stones or steel, or a cast grating, and
// where cars stand or drive beside it two bent steel hoops. Only in paved ground, never in parks, lawns and woods.
// Pure; what stands in a pit is the same whichever tile is planned first. Looks: look.ts, the grass in it: ../place-weeds.ts.
import type { ObjectCollision } from '../../../core/types';
import type { Placed } from '../catalogue';
import { hash, rectPoint, rectsTouch, type Rect } from '../geometry';
import { BLOCK, PAINT_BYTES, PAINT_CELL, type Paint } from '../gardens/paint';
import { MAIN, type Site, type SiteTile } from '../site';
import { Surface } from '../surface-map';

/** `ring` and `disc` are round: stones and a cast grating where a tree stands free (`OPEN`). The others but `heap` are rectangles that lie as the street runs. `heap`: no opening with an edge, only earth heaped round a trunk that stands in the kerb or at a wall. */
export type PitKind = 'stone' | 'steel' | 'grate' | 'ring' | 'disc' | 'heap';
export const isRound = (kind: PitKind): boolean => kind === 'ring' || kind === 'disc' || kind === 'heap';
export interface Pit {
  /** The trunk; the opening lies round it, not always in the middle. */
  tree: { x: number; z: number };
  kind: PitKind;
  /** Middle, height of its plane there, half the length (x) and depth (z), heading. −z looks to the street. */
  x: number;
  y: number;
  z: number;
  hx: number;
  hz: number;
  rotation: number;
  /** How the paving slopes, as `Placed`. */
  pitch: number;
  roll: number;
  /** 0 … 1: which of the colours of its kind; the same along a street. */
  tone: number;
}
export interface PitPlan {
  pits: Pit[];
  hoops: Placed[];
}
/** Width, height and thickness of a hoop. */
export const HOOP = { model: 'tree-hoop', size: [0.9, 0.5, 0.05], mass: 24, breakSpeed: 6 } as const;

/** Half an opening at most and at least, metres; a trunk nearer to the kerb than `CLOSE` gets none. */
const MOST = 0.98;
const LEAST = 0.32;
const CLOSE = 0.1;
const STEP = 0.1;
/** A square where a pit made to measure finds no room: half its side, how uneven the paving may be there (metres), how steep. */
const SQUARE = { least: 0.4, most: 0.8, bump: 0.09, slope: 0.35 };
/** A tree stands free: no kerb so near, paving all round it so far, no other trunk so near, metres. */
const OPEN = { kerb: 3.5, paved: 1.3, trunk: 2.6 };
/** Trunks up to so far apart, and not much farther than the next one, are one group and get one shape. */
const GROUP = { far: 14, more: 1.4 };
/** Radius of a heap of earth, metres. */
const HEAP = { least: 0.4, most: 0.7 };
/** The paving may rise or fall so much over a pit, and be so uneven, metres: else there is a step in it. */
const SLOPE = 0.2;
const BUMP = 0.045;
/** Classes of `surface.png` with paving, and those that are loose or green although a path is drawn there. */
const PAVED = new Set([1, 2]);
const LOOSE = new Set([3, 4, 5, 6, 7]);

/** What a garden's paint says about a point: 0 nothing, 1 lawn or bed, 2 paving. */
export function paintReader(paint: Paint | null): (x: number, z: number) => 0 | 1 | 2 {
  if (!paint) return () => 0;
  const at = new Map<number, number>();
  for (let n = 0; n < paint.blocks.length / 2; n++) at.set(paint.blocks[n * 2]! * 100003 + paint.blocks[n * 2 + 1]!, n * BLOCK * BLOCK * PAINT_BYTES);
  return (x, z) => {
    const [gx, gz] = [Math.floor(x / PAINT_CELL), Math.floor(z / PAINT_CELL)];
    const [i, j] = [Math.floor(gx / BLOCK), Math.floor(gz / BLOCK)];
    const from = at.get(i * 100003 + j);
    if (from === undefined) return 0;
    const k = from + ((gz - j * BLOCK) * BLOCK + gx - i * BLOCK) * PAINT_BYTES;
    if ((paint.data[k + 1]! & 15) > 5) return 2;
    return paint.data[k] ? 1 : 0;
  };
}

/** Is a point paved? `classAt`: class of `surface.png`, 0 = not known. */
export function pavedAt(site: Site, classAt: (x: number, z: number) => number, painted: (x: number, z: number) => number): (x: number, z: number) => boolean {
  return (x, z) => {
    const s = site.surface.at(x, z);
    if (s === Surface.pavement) return true;
    if (s === Surface.path) return !LOOSE.has(classAt(x, z)) && !site.grounds.has(x, z);
    if (s === Surface.drive) return !LOOSE.has(classAt(x, z));
    if (s !== Surface.none) return false;
    const p = painted(x, z);
    return p === 2 || (p === 0 && PAVED.has(classAt(x, z)) && !site.grounds.has(x, z));
  };
}

/** Would a trunk come out of slabs or asphalt here? Wider than `pavedAt`: also in parks, on carriageways and kerbs. */
export function hardAt(site: Site, classAt: (x: number, z: number) => number, painted: (x: number, z: number) => number): (x: number, z: number) => boolean {
  return (x, z) => {
    if (site.houses.has(x, z)) return false;
    const s = site.surface.at(x, z);
    if (s === Surface.pavement || s === Surface.lane || s === Surface.kerb) return true;
    if (s === Surface.path || s === Surface.drive) return !LOOSE.has(classAt(x, z));
    // (the slope behind a pavement counts as verge, and is paved where the ground is)
    if (s !== Surface.none && s !== Surface.verge) return false;
    const p = painted(x, z);
    return p === 2 || (p === 0 && PAVED.has(classAt(x, z)));
  };
}

/** What a street does with its trees. `where`: what is beside them. */
function styleOf(where: 'main' | 'street' | 'calm' | 'parking', own: number, second: number): { kind: PitKind; hoops: boolean; half: number } {
  const half = 0.78 + 0.2 * second;
  switch (where) {
    case 'main':
      return { kind: own < 0.55 ? 'stone' : own < 0.8 ? 'steel' : 'grate', hoops: own < 0.8 && second < 0.75, half };
    case 'street':
      return { kind: own < 0.82 ? 'stone' : 'steel', hoops: second < 0.6 && !(own >= 0.62 && own < 0.82), half };
    case 'parking':
      return { kind: own < 0.7 ? 'stone' : 'steel', hoops: second < 0.8, half };
    default: // squares and lanes for walking
      return { kind: own < 0.45 ? 'grate' : own < 0.7 || own >= 0.85 ? 'stone' : 'steel', hoops: false, half: own < 0.45 ? 0.8 : half };
  }
}

/** A number for the street a tree stands in. */
function streetSum(way: { road: { name?: string } } | null | undefined, t: { x: number; z: number }): number {
  const street = way?.road.name ?? `${Math.floor(t.x / 90)} ${Math.floor(t.z / 90)}`;
  let sum = 0;
  for (let i = 0; i < street.length; i++) sum = (sum * 31 + street.charCodeAt(i)) % 65521;
  return sum;
}

export function placePits(site: Site, tiles: readonly SiteTile[], classAt: (x: number, z: number) => number = () => 0, paint: Paint | null = null): PitPlan {
  const out: PitPlan = { pits: [], hoops: [] };
  const painted = paintReader(paint);
  const paved = pavedAt(site, classAt, painted);
  const hard = hardAt(site, classAt, painted);
  const trees = tiles.flatMap((t) => t.trees);
  const cells = new Map<number, { x: number; z: number }[]>();
  const cell = (x: number, z: number): number => Math.floor(x / 4) * 100003 + Math.floor(z / 4);
  for (const t of trees) {
    const list = cells.get(cell(t.x, t.z));
    if (list) list.push(t);
    else cells.set(cell(t.x, t.z), [t]);
  }
  /** Metres to the next trunk. */
  const neighbour = (t: { x: number; z: number }): number => {
    let d = Infinity;
    for (const i of [-4, 0, 4]) for (const j of [-4, 0, 4]) for (const o of cells.get(cell(t.x + i, t.z + j)) ?? []) if (o !== t) d = Math.min(d, Math.hypot(o.x - t.x, o.z - t.z));
    return d;
  };

  /** Trunks within `far`, the nearest first. */
  const around = (t: { x: number; z: number }, far: number): { o: { x: number; z: number }; d: number }[] => {
    const found: { o: { x: number; z: number }; d: number }[] = [];
    for (let i = -far - 4; i <= far + 4; i += 4) for (let j = -far - 4; j <= far + 4; j += 4) {
      for (const o of cells.get(cell(t.x + i, t.z + j)) ?? []) {
        const d = Math.hypot(o.x - t.x, o.z - t.z);
        if (o !== t && d <= far && !found.some((f) => f.o === o)) found.push({ o, d });
      }
    }
    return found.sort((a, b) => a.d - b.d);
  };
  const stands = (t: { x: number; z: number }): boolean => {
    if (!hard(t.x, t.z) || site.kerbs.nearest(t.x, t.z, OPEN.kerb) || site.surface.touches(t.x, t.z, 2, [Surface.drive]) || neighbour(t) < OPEN.trunk) return false;
    for (let i = 0; i < 8; i++) if (!hard(t.x + OPEN.paved * Math.cos(i * 0.7854), t.z + OPEN.paved * Math.sin(i * 0.7854))) return false;
    return true;
  };
  const free = new Map<object, boolean>();
  /** Does a pit fit round here? Where the tree and all that stand in a row or a grid with it stand free; so one group has one shape. */
  const standsFree = (t: { x: number; z: number }): boolean => {
    const known = free.get(t);
    if (known !== undefined) return known;
    const group = new Set([t]);
    let all = true;
    for (const o of group) {
      if (!stands(o)) {
        all = false;
        break;
      }
      const near = around(o, GROUP.far).filter((n) => hard(n.o.x, n.o.z));
      for (const n of near) if (n.d <= near[0]!.d * GROUP.more) group.add(n.o);
    }
    if (all) for (const o of group) free.set(o, true);
    else free.set(t, false);
    return all;
  };

  /** The street and the way at a trunk, and how a pit lies there. */
  const lies = (t: { x: number; z: number }) => {
    const kerb = site.kerbs.nearest(t.x, t.z, 6)?.p;
    const road = site.streets.nearest(t.x, t.z, 16);
    const way = road ?? site.ways.nearest(t.x, t.z, 16);
    // −z looks to the street: away from the paving behind the kerb, or to the nearest line
    const [nx, nz] = kerb ? [kerb.nx, kerb.nz] : way && way.distance > 0.3 ? [t.x - way.x, t.z - way.z] : [0, 1];
    return { road, way, rotation: Math.atan2(nx, nz) };
  };

  /** A real pit with its hoops; false where there is no room or the ground is steep or uneven. */
  const dig = (t: { x: number; z: number }): boolean => {
    if (!Number.isFinite(t.x) || !Number.isFinite(t.z) || (site.area && !site.wants([t.x, t.z]))) return false;
    if (!paved(t.x, t.z) || site.houses.has(t.x, t.z) || site.kept(t.x, t.z, 0.5) || site.atDeck(t.x, t.z, 0.5, 3)) return false;
    const { road, way, rotation } = lies(t);
    const sum = streetSum(way, t);
    const [own, second] = [hash(sum, 3), hash(sum, 11)];
    const ground = site.surface.at(t.x, t.z);
    const drive = site.surface.touches(t.x, t.z, 2, [Surface.drive]);
    const beside = road && road.distance < road.road.width / 2 + 7;
    const where = drive ? 'parking' : !beside ? 'calm' : MAIN.test(road.road.class) ? 'main' : road.road.class === 'living_street' ? 'calm' : 'street';
    const style = styleOf(where, own, second);
    // a yard behind the houses has no grating
    if (style.kind === 'grate' && ground === Surface.none && !(way && way.distance < way.road.width / 2 + 5)) style.kind = 'stone';

    const round = standsFree(t);
    if (round) style.hoops = false;

    // it grows to each side as far as the paving goes and nothing stands there
    const most = Math.min(style.half, MOST, neighbour(t) / 2 - 0.1);
    if (!(most >= LEAST)) return false;
    const foot = site.standAt(t.x, t.z);
    if (foot === null || !Number.isFinite(foot)) return false;
    const reach = [CLOSE, CLOSE, CLOSE, CLOSE] as [number, number, number, number]; // −x, +x, −z, +z
    const at = (u: number, v: number): [number, number] => rectPoint({ x: t.x, z: t.z, hx: 0, hz: 0, r: rotation }, u, v);
    const good = (u: number, v: number): boolean => {
      const [x, z] = at(u, v);
      // not over a step: there another paving begins
      if (Math.abs((site.standAt(x, z) ?? Infinity) - foot) > 0.03 + SLOPE * Math.hypot(u, v)) return false;
      return paved(x, z) && !site.houses.has(x, z) && !site.taken.touches({ x, z, hx: 0.04, hz: 0.04, r: rotation });
    };
    const edge = (side: number, d: number): boolean => {
      const [a, b] = side < 2 ? [reach[2], reach[3]] : [reach[0], reach[1]];
      const n = Math.max(1, Math.ceil((a + b) / 0.2));
      for (let i = 0; i <= n; i++) {
        const w = -a + ((a + b) * i) / n;
        if (!(side < 2 ? good(side ? d : -d, w) : good(w, side === 3 ? d : -d))) return false;
      }
      return true;
    };
    if (![0, 1, 2, 3].every((s) => edge(s, CLOSE))) return false;
    const open = [true, true, true, true];
    while (open.some(Boolean)) {
      for (let s = 0; s < 4; s++) {
        if (!open[s]) continue;
        const d = reach[s]! + STEP;
        if (d > most + 1e-6 || !edge(s, d)) open[s] = false;
        else reach[s] = d;
      }
    }
    // gratings lie even round the trunk
    let kind = style.kind;
    const least = Math.min(...reach);
    if (kind === 'grate' && least < 0.55) kind = 'steel';
    if (round) kind = kind === 'grate' ? 'disc' : 'ring';
    if (kind === 'grate' || round) reach.fill(least);
    const [hx, hz] = [(reach[0] + reach[1]) / 2, (reach[2] + reach[3]) / 2];
    if (hx < LEAST || hz < LEAST) return false;
    const [x, z] = at((reach[1] - reach[0]) / 2, (reach[3] - reach[2]) / 2);

    // the plane of the paving there
    const q: Rect = { x, z, hx, hz, r: rotation };
    const h = ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]) => site.standAt(...rectPoint(q, a * hx, b * hz)));
    const mid = site.standAt(x, z);
    if (mid === null || h.some((v) => v === null || !Number.isFinite(v))) return false;
    const [a, b, c, d] = h as [number, number, number, number];
    if (Math.max(a, b, c, d) - Math.min(a, b, c, d) > SLOPE * 2 * Math.max(hx, hz)) return false;
    const [sx, sz, level] = [(b + d - a - c) / (4 * hx), (c + d - a - b) / (4 * hz), (a + b + c + d) / 4];
    const bump = Math.max(mid - level, Math.abs(a - (level - sx * hx - sz * hz)));
    if (bump > BUMP) return false;
    const pit: Pit = { tree: { x: t.x, z: t.z }, kind, x, y: level + Math.max(0, bump), z, hx, hz, rotation, pitch: Math.atan(-sz), roll: Math.atan(-sx), tone: hash(sum, 23) };
    out.pits.push(pit);

    if (!style.hoops || kind === 'grate' || !(beside || drive) || hash(t.x, t.z) > 0.88) return true;
    // along the street before and behind the trunk; where the opening is too narrow for that, at its two ends
    const lengthwise = hz >= 0.5 && hx >= 0.45;
    const wide = Math.min(1, ((lengthwise ? hx : hz) * 2 - 0.12) / HOOP.size[0]);
    if (wide < 0.55) return true;
    for (const s of [-1, 1]) {
      const [px, pz] = lengthwise ? rectPoint(q, 0, s * (hz - 0.13)) : rectPoint(q, s * (hx - 0.13), 0);
      const bar: Rect = { x: px, z: pz, hx: (HOOP.size[0] / 2) * wide, hz: 0.04, r: rotation + (lengthwise ? 0 : Math.PI / 2) };
      if (rectsTouch(bar, { x: t.x, z: t.z, hx: 0.24, hz: 0.24, r: rotation }) || site.taken.touches(bar, 0.05)) continue;
      const y = pit.y + (lengthwise ? sz * s * (hz - 0.13) : sx * s * (hx - 0.13));
      out.hoops.push({ id: `hoop ${t.x.toFixed(2)} ${t.z.toFixed(2)} ${s > 0 ? 'b' : 'a'}`, model: HOOP.model, x: px, y, z: pz, rotation: bar.r, scaleX: wide, invented: true });
    }
    return true;
  };

  /** On steep or uneven paving, or with little room: a square, or a ring where it stands free, with the trunk in its middle, as large as fits; its stones go deep. */
  const square = (t: { x: number; z: number }): boolean => {
    const { way, rotation } = lies(t);
    for (let half = Math.min(SQUARE.most, neighbour(t) / 2 - 0.1); half >= SQUARE.least; half -= STEP) {
      const grid = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b): [number, number, number | null] => {
        const [x, z] = rectPoint({ x: t.x, z: t.z, hx: 0, hz: 0, r: rotation }, a * (half + 0.05), b * (half + 0.05));
        const s = site.surface.at(x, z);
        return [a, b, s === Surface.lane || s === Surface.kerb || site.houses.has(x, z) ? null : site.standAt(x, z)];
      }));
      if (grid.some(([, , y]) => y === null || !Number.isFinite(y))) continue;
      const mean = (by: (a: number, b: number) => number): number => grid.reduce((s, [a, b, y]) => s + by(a, b) * y!, 0);
      const [level, du, dv] = [mean(() => 1 / 9), mean((a) => a / 6), mean((_, b) => b / 6)];
      const off = Math.max(...grid.map(([a, b, y]) => Math.abs(y! - level - a * du - b * dv)));
      if (off > SQUARE.bump || Math.hypot(du, dv) > SQUARE.slope * half) continue;
      out.pits.push({ tree: { x: t.x, z: t.z }, kind: standsFree(t) ? 'ring' : 'stone', x: t.x, y: level + off, z: t.z, hx: half, hz: half, rotation, pitch: Math.atan(-dv / half), roll: Math.atan(-du / half), tone: hash(streetSum(way, t), 23) });
      return true;
    }
    return false;
  };

  /** Else a flat mound of earth round the trunk, as far as there is room: its skirt goes into the ground, so steps and slopes do not show under it. */
  const heap = (t: { x: number; z: number }): void => {
    const y = site.standAt(t.x, t.z);
    if (y === null || !Number.isFinite(y)) return;
    const free = (r: number): boolean => {
      for (let i = 0; i < 12; i++) {
        const [x, z] = [t.x + r * Math.cos(i * 0.5236), t.z + r * Math.sin(i * 0.5236)];
        const s = site.surface.at(x, z);
        if (s === Surface.lane || s === Surface.kerb || site.houses.has(x, z)) return false;
      }
      return true;
    };
    // where the trunk itself stands at the edge, the least there is
    let r = HEAP.least;
    const most = Math.min(HEAP.most, neighbour(t) / 2);
    while (r + STEP <= most && free(r + STEP)) r += STEP;
    const height = (dx: number, dz: number): number => {
      const h = site.standAt(t.x + dx, t.z + dz);
      return h !== null && Math.abs(h - y) < 0.5 * r + 0.03 ? h : y; // a step counts for nothing
    };
    const [sx, sz] = [(height(r, 0) - height(-r, 0)) / (2 * r), (height(0, r) - height(0, -r)) / (2 * r)];
    out.pits.push({ tree: { x: t.x, z: t.z }, kind: 'heap', x: t.x, y, z: t.z, hx: r, hz: r, rotation: 0, pitch: Math.atan(-sz), roll: Math.atan(-sx), tone: hash(t.x, t.z) });
  };

  for (const t of trees) {
    if (!Number.isFinite(t.x) || !Number.isFinite(t.z) || (site.area && !site.wants([t.x, t.z]))) continue;
    // bridges stay as they are; where others lay out the ground, or a walk leads to a door, a flat square without hoops
    if (!dig(t) && hard(t.x, t.z) && !site.atDeck(t.x, t.z, 0.5, 3) && !square(t) && !site.kept(t.x, t.z, 0.5)) heap(t);
  }
  return out;
}

/** Low steel in the ground: it stops a car that creeps, and gives way like other posts. */
export function hoopBodies(hoops: readonly Placed[]): ObjectCollision[] {
  const [w, h, d] = HOOP.size;
  return hoops.map((o) => ({ id: o.id, model: o.model, x: o.x, y: o.y, z: o.z, rotation: o.rotation, shape: { kind: 'box', half: [(w / 2) * (o.scaleX ?? 1), h / 2, d / 2], centre: [0, h / 2, 0] }, knock: 'breaks', breakSpeed: HOOP.breakSpeed, mass: HOOP.mass }));
}
