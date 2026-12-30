// The marks on a carriageway, each where something causes it: mended trenches along the water main with a branch to a house,
// shafts of the sewer in one line, drains where the water runs together and the leaves it carries, oil where cars stand, two
// dark tracks at a drive, cracks where the paving is old. The lines under the street are in lines.ts. Pure: the same ground
// gives the same marks. A rule that keeps marks apart looks at all that is loaded, also outside the tile that is asked for,
// and decides by the place of a mark, never by the order of the tiles.
import type { KerbLine, ParkingRow } from '../../../core/types';
import type { Decal } from '../catalogue';
import { along, face, hash, pointToSegment, type KerbPoint } from '../geometry';
import { MAIN, STREET, type Site } from '../site';
import { Surface } from '../surface-map';
import { linksOf, meeting, network, shaftsOf, spotOn, type Arm, type Link, type Node } from './lines';

/** Ground nobody closes with asphalt. */
const LAID = /sett|cobble|paving|gravel|unpaved|ground|dirt|compacted|concrete/;
/** Metres a mark in the road keeps from a rail. */
const RAIL = 1.5;
/** The width of a trench: scale of the patch picture (1.2 m, of which 0.86 are asphalt), and of a branch. */
const TRENCH = 0.6;
const BRANCH = 0.5;
/** Metres of one piece of a trench: short enough to follow the waves of the road. */
const PIECE = 1.2;
/** Metres it lies over the next one: two pieces that tilt differently would leave a bright line between them. */
const OVER = 0.03;

interface Course {
  link: Link;
  /** Metres from the middle to the kerb on the side of the water main, and to the main itself (signed like an offset). */
  kerb: number;
  water: number;
}
export interface Scar {
  link: Link;
  from: number;
  to: number;
  offset: number;
  branches: number[];
}

/** Items in the order of their own chance, each kept only if it is `apart` from all kept before. */
export function thin<T extends { x: number; z: number; first?: number }>(items: readonly T[], apart: number): T[] {
  const cells = new Map<number, T[]>();
  const cell = (v: number): number => Math.floor(v / apart);
  const lot = new Map(items.map((q) => [q, (q.first ?? 0) + hash(q.x, q.z)]));
  const out: T[] = [];
  for (const q of [...items].sort((a, b) => lot.get(a)! - lot.get(b)! || a.x - b.x || a.z - b.z)) {
    let free = true;
    for (let i = -1; free && i <= 1; i++) for (let j = -1; free && j <= 1; j++) free = !(cells.get((cell(q.x) + i) * 100003 + cell(q.z) + j) ?? []).some((o) => Math.hypot(o.x - q.x, o.z - q.z) < apart);
    if (!free) continue;
    out.push(q);
    const k = cell(q.x) * 100003 + cell(q.z);
    cells.set(k, [...(cells.get(k) ?? []), q]);
  }
  return out;
}

/** Trench pieces from `a` to `b` on a straight line: laid end to end, with a rim only where the trench begins and ends. */
export function trench(ax: number, az: number, bx: number, bz: number, scale: number, alpha: number, rims: readonly [boolean, boolean]): Decal[] {
  const l = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(l / PIECE));
  const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
  // the picture there and back again, so that each piece begins with what the last one ended with
  const [IN, OUT] = [0.1, 0.9];
  return Array.from({ length: n }, (_, i): Decal => {
    const there = i % 2 === 0;
    let [from, to] = there ? [IN, OUT] : [OUT, IN];
    if (i === 0 && rims[0]) from = 0;
    if (i === n - 1 && rims[1]) to = there ? 1 : 0;
    const share = Math.abs(to - from);
    const s = ((i + 0.5) * l) / n;
    return { kind: 'decal-patch', x: ax + ux * s, z: az + uz * s, rotation: along(ux, uz), scale, alpha, long: (l / n + OVER) / (2.4 * scale), ...(share < 1 ? { cut: [from, to] as [number, number] } : {}) };
  });
}

/** A trench is closed a few metres a day: each stretch a little wider or narrower, off the line, and lighter or darker than the last. */
export function sections(pieces: readonly Decal[]): Decal[] {
  let left = 0;
  let [wide, off, tone] = [1, 0, 0];
  return pieces.map((d) => {
    if (left-- <= 0) {
      const [h, g, k] = [hash(d.x, d.z), hash(d.z, d.x), hash(d.x + 7, d.z)];
      left = 1 + Math.floor(3 * h);
      [wide, off, tone] = [1 + 0.14 * (g - 0.5), 0.07 * (k - 0.5), 0.12 * (hash(d.z + 5, d.x) - 0.5)];
    }
    return { ...d, x: d.x + Math.sin(d.rotation) * off, z: d.z + Math.cos(d.rotation) * off, scale: d.scale * wide, long: d.long! / wide, alpha: Math.min(0.98, Math.max(0.24, d.alpha + tone)) };
  });
}

/** `platforms`: stops the map knows without a post. */
export function causeMarks(site: Site, parking: readonly ParkingRow[], platforms: readonly { x: number; z: number }[] = []): Decal[] {
  const lane = (x: number, z: number): boolean => site.surface.at(x, z) === Surface.lane;
  /** No crack, cover or trench of the street on the bed of a tram. */
  const paved = (x: number, z: number): boolean => lane(x, z) && !site.tramBed(x, z);
  const open = (x: number, z: number): boolean => paved(x, z) && !site.surface.touches(x, z, RAIL, [Surface.track]);
  const roads = site.tiles.flatMap((t) => t.roads).filter((r) => STREET.test(r.class) && !r.bridge && !r.tunnel && (r.layer ?? 0) === 0);
  const nodes = network(roads);
  const links = linksOf(nodes);
  const wanted = links.filter((l) => site.wants(l.points.flatMap((p) => [p.x, p.z])));
  const courses = wanted.flatMap((link) => courseOf(site, link, parking) ?? []);
  const scars = courses.flatMap((c) => scarsOf(site, c, open));
  const layers: Decal[][] = [
    scars.flatMap((s) => drawScar(site, s, courses.find((c) => c.link === s.link)!, open)),
    cracks(wanted, scars, paved),
    shafts(nodes, links, open),
    mouths(site, nodes, links, open),
    drives(site, lane),
    oil(site, parking),
    ...gutter(site, lane, platforms),
  ];
  return layers.flat();
}

// ------------------------------------------------------------------ the water main and its trenches
const median = (l: number[]): number => l.sort((a, b) => a - b)[l.length >> 1]!;

/** Where the water main of a link lies: 1.5 m before the kerb, or beside the parked cars. */
export function courseOf(site: Site, link: Link, parking: readonly ParkingRow[]): Course | null {
  if (link.length < 30 || LAID.test(link.road.surface ?? '')) return null;
  const side = link.sewer > 0 ? -1 : 1;
  const [kerbs, bays]: number[][] = [[], []];
  const rows = parking.filter((p) => p.name === link.name || p.road === link.road.id);
  let asked = 0;
  for (let s = 10; s < link.length - 9; s += 6) {
    asked++;
    const p = spotOn(link, s);
    let d = 0.5;
    while (d < 12 && site.surface.at(p.x - p.uz * side * d, p.z + p.ux * side * d) === Surface.lane) d += 0.25;
    if (d > 1.5 && d < 12) kerbs!.push(d);
    let best = Infinity;
    for (const { line, width } of rows) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const mid = ((line[i]! + line[i + 2]!) / 2 - p.x) * -p.uz + ((line[i + 1]! + line[i + 3]!) / 2 - p.z) * p.ux;
        if (mid * side > 0) best = Math.min(best, pointToSegment(p.x, p.z, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!) - width / 2);
      }
    }
    if (best < 9) bays!.push(best);
  }
  if (kerbs!.length < asked / 2 || !kerbs!.length) return null;
  const kerb = median(kerbs!);
  if (kerb < 2.2) return null;
  const free = bays!.length > asked * 0.3 ? median(bays!) - 0.8 : Infinity;
  return { link, kerb, water: side * Math.max(0.75, Math.min(kerb - 1.5, free)) };
}

/** The stretches of a main that were dug up: one place in about 100 m, sooner in an old street. */
export function scarsOf(site: Site, { link, water }: Course, open: (x: number, z: number) => boolean): Scar[] {
  const wide = (n: Node): number => (n.arms.length > 2 ? Math.max(...n.arms.map((a) => a.road.width)) / 2 + 3.5 : 3);
  const [a, b] = [wide(link.from), link.length - wide(link.to)];
  const n = Math.max(1, Math.round((b - a) / 95));
  const main = MAIN.test(link.road.class);
  const out: Scar[] = [];
  for (let i = 0; i < n; i++) {
    const [h, g] = [hash(link.from.x + i * 13, link.from.z), hash(link.from.z + i * 7, link.to.x)];
    if (h > (0.35 + 0.5 * link.age) * Math.min(1, (b - a) / n / 60)) continue;
    const want = main ? 16 + 24 * g : 8 + 18 * g;
    const slot = (b - a) / n;
    const middle = a + slot * (i + 0.5 + 0.35 * (hash(link.to.z, i + 5) - 0.5));
    let [from, to] = [Math.max(a + slot * i, middle - want / 2), Math.min(a + slot * (i + 1), middle + want / 2)];
    // the longest part of it that lies clear and runs straight on
    let best: [number, number] = [0, 0];
    let begin = from;
    const clear = (s: number): boolean => {
      const [p, q] = [spotOn(link, s, water), spotOn(link, s + 1)];
      return p.ux * q.ux + p.uz * q.uz > 0.9995 && [-0.45, 0, 0.45].every((o) => open(p.x - p.uz * o, p.z + p.ux * o)) && !site.atDeck(p.x, p.z, 1, 1);
    };
    for (let s = from; ; s += 0.5) {
      if (s < to && clear(s)) continue;
      if (Math.min(s, to) - begin > best[1] - best[0]) best = [begin, Math.min(s, to)];
      begin = s + 0.5;
      if (s >= to) break;
    }
    [from, to] = best;
    if (to - from < 5) continue;
    out.push({ link, from, to, offset: water, branches: branchesOf(site, link, from, to, water) });
  }
  return out;
}

/** A trench is dug to reach a house: where on it the pipe turns off, at a front door if the doors are known. */
function branchesOf(site: Site, link: Link, from: number, to: number, water: number): number[] {
  const side = Math.sign(water);
  const at: number[] = [];
  const doors = site.tiles.flatMap((t) => t.doors ?? []).filter((d) => !d.garage);
  for (let s = from + 1; s < to - 1; s += 0.5) {
    const p = spotOn(link, s);
    const door = doors.some((d) => {
      const [ahead, out] = [(d.x - p.x) * p.ux + (d.z - p.z) * p.uz, ((d.x - p.x) * -p.uz + (d.z - p.z) * p.ux) * side];
      return Math.abs(ahead) < 0.26 && out > 3 && out < 25;
    });
    if (door) at.push(s);
  }
  if (!at.length) {
    const s = from + (to - from) * (0.3 + 0.4 * hash(from, to));
    const p = spotOn(link, s);
    for (let d = 4; d < 24; d += 1) if (site.houses.has(p.x - p.uz * side * d, p.z + p.ux * side * d)) return [s];
    return [];
  }
  const first = at[Math.floor(hash(from, 5) * at.length)]!;
  const more = at.filter((s) => Math.abs(s - first) > 6);
  return more.length && hash(to, 6) < 0.45 ? [first, more[Math.floor(hash(to, 7) * more.length)]!] : [first];
}

function drawScar(site: Site, { link, from, to, offset, branches }: Scar, { kerb }: Course, open: (x: number, z: number) => boolean): Decal[] {
  // younger ones are blacker; none is black, or it reads as a strip of another road along the kerb
  const alpha = 0.3 + 0.28 * hash(from, link.length);
  // set out by eye: its ends lie a hand off the line
  const [a, b] = [spotOn(link, from, offset + 0.2 * (hash(from, to) - 0.5)), spotOn(link, to, offset + 0.2 * (hash(to, from) - 0.5))];
  const out: Decal[] = [];
  const side = Math.sign(offset);
  for (const s of branches) {
    const p = spotOn(link, s, offset);
    const [nx, nz] = [-p.uz * side, p.ux * side];
    let d = 0.3;
    while (d < kerb + 1.5 && open(p.x + nx * (d + 0.2), p.z + nz * (d + 0.2))) d += 0.1;
    if (d > 0.7) out.push(...trench(p.x + nx * 0.3, p.z + nz * 0.3, p.x + nx * d, p.z + nz * d, BRANCH, alpha * 0.95, [false, false]));
  }
  // over the branches, so that their open end is under it
  out.push(...sections(trench(a.x, a.z, b.x, b.z, TRENCH, alpha, [true, true])));
  for (const s of branches) {
    // the stopcock of the house, beside its branch
    const p = spotOn(link, s + 0.55, offset + side * 0.6);
    if (open(p.x, p.z) && !site.atDeck(p.x, p.z, 1, 1)) out.push({ kind: 'decal-valve', x: p.x, z: p.z, rotation: along(p.ux, p.uz), scale: 1, alpha: 1 });
  }
  return out;
}

// ------------------------------------------------------------------ the sewer
function shafts(nodes: readonly Node[], links: readonly Link[], open: (x: number, z: number) => boolean): Decal[] {
  const offset = new Map<Arm, number>();
  for (const l of links) {
    offset.set(l.first, l.sewer);
    offset.set(l.last, -l.sewer);
  }
  interface Shaft { x: number; z: number; r: number; first: number; age: number }
  const all: Shaft[] = [];
  for (const n of nodes) {
    if (n.arms.length < 3) continue;
    const m = meeting(n, (a) => offset.get(a) ?? 0);
    const a = m?.a ?? n.arms[0]!;
    const [x, z] = m ? [m.x, m.z] : [n.x - a.uz * (offset.get(a) ?? 0), n.z + a.ux * (offset.get(a) ?? 0)];
    all.push({ x, z, r: along(a.ux, a.uz), first: m ? 0 : 1, age: 0 });
  }
  for (const l of links) {
    for (const { s, bend } of shaftsOf(l)) {
      const p = spotOn(l, s, l.sewer);
      all.push({ x: p.x, z: p.z, r: along(p.ux, p.uz), first: bend ? 2 : 3, age: l.age });
    }
  }
  const kept = thin(all.filter((s) => open(s.x, s.z)), 20);
  return kept.flatMap((s): Decal[] => {
    const h = hash(s.z, s.x);
    const rotation = s.r + 0.17 * (h - 0.5);
    const cover: Decal = { kind: 'decal-manhole', x: s.x, z: s.z, rotation, scale: 1, alpha: 1 };
    // set anew with a square of fresh asphalt round it, or with two caps of the water main beside it at a junction
    if (hash(s.x + 3, s.z) < 0.12 + 0.3 * s.age) return [{ kind: 'decal-patch', x: s.x, z: s.z, rotation: s.r, scale: 1.1, long: 0.52, alpha: 0.5 + 0.35 * h }, cover];
    if (s.first !== 0) return [cover];
    const caps = [0.9, 1.45].map((d, i): Decal => ({ kind: 'decal-valve', x: s.x + Math.cos(s.r + i * 0.35) * d, z: s.z - Math.sin(s.r + i * 0.35) * d, rotation, scale: 1, alpha: 1 }));
    const set = caps.filter((c) => open(c.x, c.z));
    // the mains meet here, so it was opened sooner or later: one square round the caps
    const [px, pz] = [s.x + Math.cos(s.r) * 1.2, s.z - Math.sin(s.r) * 1.2];
    if (set.length && hash(s.z + 9, s.x) < 0.6 && [[-1, -0.5], [-1, 0.5], [1, -0.5], [1, 0.5]].every(([u, v]) => open(px + Math.cos(s.r) * u! + Math.sin(s.r) * v!, pz - Math.sin(s.r) * u! + Math.cos(s.r) * v!))) return [{ kind: 'decal-patch', x: px, z: pz, rotation: s.r, scale: 0.95, alpha: 0.5 + 0.35 * h }, cover, ...set];
    return [cover, ...set];
  });
}

// ------------------------------------------------------------------ where streets meet
/** Metres before the edge of the crossing street where the engine of the first waiting car stands, and one car more. */
const WAITS = [2.4, 8.2] as const;
/** The mouth of a side street: the seam where its asphalt was laid against the main one cracks, and waiting cars drip. */
function mouths(site: Site, nodes: readonly Node[], links: readonly Link[], open: (x: number, z: number) => boolean): Decal[] {
  const age = new Map<Arm, number>(links.flatMap((l) => [[l.first, l.age], [l.last, l.age]] as const));
  const signals = site.tiles.flatMap((t) => t.points).filter((p) => p.kind === 'traffic_signal');
  const out: Decal[] = [];
  for (const n of nodes) {
    if (n.arms.length < 3 || !site.wants([n.x, n.z])) continue;
    const most = Math.max(...n.arms.map((a) => a.road.width));
    const lit = signals.some((s) => Math.hypot(s.x - n.x, s.z - n.z) < 28);
    // the street that goes straight on has the seamless surface
    const through = n.arms.filter((a) => n.arms.some((b) => b !== a && a.ux * b.ux + a.uz * b.uz < -0.94));
    for (const a of n.arms) {
      const side = !through.includes(a);
      if (LAID.test(a.road.surface ?? '') || a.l < 4 || (!side && !lit)) continue;
      const edge = most / 2 + 0.4;
      const half = a.road.width / 2;
      const at = (d: number, o: number): [number, number] => [n.x + a.ux * d - a.uz * o, n.z + a.uz * d + a.ux * o];
      if (side) for (let o = -half + 1.2; o <= half - 1.1; o += 2.3) {
        const [x, z] = at(edge, o);
        const h = hash(x, z);
        if (h < 0.4 + 0.4 * (age.get(a) ?? 0.5) && open(x, z)) out.push({ kind: 'decal-crack-long', x, z, rotation: along(-a.uz, a.ux) + (h < 0.2 ? Math.PI : 0), scale: 0.85, alpha: 0.55 + 0.35 * hash(z, x) });
      }
      // they come towards the node, on their right: to the left of the way out
      for (const [i, d] of WAITS.entries()) {
        const [x, z] = at(edge + d + 0.5 * (hash(n.x, n.z + i) - 0.5), a.road.oneway ? 0 : -half / 2);
        const h = hash(x, z);
        if (h < (i ? 0.35 : 0.8) && edge + d < a.l + 6 && open(x, z)) out.push({ kind: 'decal-stain', x, z, rotation: h * 40, scale: 0.6 + 0.5 * hash(z, x), alpha: 0.35 + 0.25 * hash(x + 2, z) });
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ old asphalt
/** Cracks: on along the end of a trench, along the seam in the middle, across where the cold pulls the road apart. */
function cracks(links: readonly Link[], scars: readonly Scar[], lane: (x: number, z: number) => boolean): Decal[] {
  const out: Decal[] = [];
  const add = (kind: string, l: Link, s: number, o: number, scale: number): void => {
    const p = spotOn(l, s, o);
    if (!lane(p.x, p.z)) return;
    const h = hash(p.x, p.z);
    out.push({ kind, x: p.x, z: p.z, rotation: along(p.ux, p.uz) + (h < 0.5 ? Math.PI : 0), scale, alpha: 0.5 + 0.4 * hash(p.z, p.x) });
  };
  for (const { link, from, to, offset } of scars) for (const [s, d] of [[from, -1], [to, 1]] as const) if (hash(s, link.length) < 0.6) add('decal-crack-long', link, s + d * 1.2, offset, 0.8);
  for (const l of links) {
    if (LAID.test(l.road.surface ?? '')) continue;
    const half = l.road.width / 2;
    for (let i = 0; (i + 0.5) * 11 < l.length - 5; i++) {
      const [h, g, k] = [hash(l.from.x + i, l.from.z), hash(l.from.z + i * 3, l.to.z), hash(l.to.x - i, l.from.x)];
      const s = (i + 0.2 + 0.6 * g) * 11;
      if (h < 0.05 + 0.2 * l.age) add('decal-crack-long', l, s, 0.25 * (k - 0.5), 0.8 + 0.5 * k);
      else if (h > 0.93 - 0.2 * l.age) add('decal-crack-cross', l, s, (k < 0.5 ? -1 : 1) * Math.max(0.8, half - 2.2), 0.75 + 0.4 * g);
    }
  }
  return out;
}

// ------------------------------------------------------------------ cars
/** Two dark tracks where a car turns into a drive every day. */
function drives(site: Site, lane: (x: number, z: number) => boolean): Decal[] {
  const out: Decal[] = [];
  for (const run of site.kerbs.runs) {
    if (!run[0] || !STREET.test(run[0].kerb.class) || !site.wants(run[0].kerb.line)) continue;
    for (const [i0, i1] of lowered(run, /^(driveway|garage)$/)) {
      const k = run[(i0 + i1) >> 1]!;
      if (site.gone(k)) continue;
      if (hash(k.x, k.z) < 0.55) continue;
      for (const o of [0.75, -0.75]) {
        const [x, z] = [k.x - k.nx * 0.95 + k.nz * o, k.z - k.nz * 0.95 - k.nx * o];
        if (lane(x, z)) out.push({ kind: 'decal-stain', x, z, rotation: along(k.nx, k.nz) + 0.12 * (hash(z, x) - 0.5), scale: 0.36, long: 5, alpha: 0.3 + 0.2 * hash(k.z, k.x) });
      }
    }
  }
  return out;
}

/** Length of a space at the kerb, and how far behind its front end an engine stands. */
const SPACE = 5.8;
const ENGINE = 1.2;
/** Cars drip where they stand: under the engine, in the middle of the space; buses where they stop. */
export function oil(site: Site, parking: readonly ParkingRow[]): Decal[] {
  const out: Decal[] = [];
  const stops = site.tiles.flatMap((t) => t.points).filter((p) => p.kind === 'bus_stop' || p.kind === 'tram_stop');
  for (const row of parking) {
    if (!site.wants(row.line)) continue;
    const L = row.line;
    const go: [number, number] = [Math.sin((row.dir * Math.PI) / 180), -Math.cos((row.dir * Math.PI) / 180)];
    let done = 0;
    let next = 0.3;
    for (let i = 0; i + 3 < L.length; i += 2) {
      const l = Math.hypot(L[i + 2]! - L[i]!, L[i + 3]! - L[i + 1]!);
      if (l < 1e-6) continue;
      const [ux, uz] = [(L[i + 2]! - L[i]!) / l, (L[i + 3]! - L[i + 1]!) / l];
      const engine = ux * go[0] + uz * go[1] > 0 ? SPACE - ENGINE : ENGINE;
      for (; next + engine <= done + l && next + SPACE <= row.length + 0.5; next += SPACE) {
        const s = next + engine - done;
        if (s < 0) continue;
        const [px, pz] = [L[i]! + ux * s, L[i + 1]! + uz * s];
        const [h, g, k] = [hash(px, pz), hash(pz, px), hash(px + 5, pz)];
        if (h > 0.42 || stops.some((q) => Math.hypot(q.x - px, q.z - pz) < 11)) continue;
        const [x, z] = [px + ux * 0.6 * (g - 0.5) - uz * 0.4 * (k - 0.5), pz + uz * 0.6 * (g - 0.5) + ux * 0.4 * (k - 0.5)];
        const on = site.surface.at(x, z);
        if (on !== Surface.lane && on !== Surface.pavement) continue;
        out.push({ kind: 'decal-stain', x, z, rotation: g * 6.28, scale: 0.35 + 0.45 * k * k, alpha: 0.5 + 0.45 * g });
      }
      done += l;
    }
  }
  for (const p of stops) {
    if (p.kind !== 'bus_stop' || !site.wants([p.x, p.z])) continue;
    const k = site.kerbs.nearest(p.x, p.z, 8)?.p;
    if (!k) continue;
    // the bus stands with its door at the post and its engine behind it
    const r = site.streets.nearest(k.x, k.z, 14);
    if (!r) continue;
    for (const [d, scale] of [[-1.5, 0.9], [-8.5, 1.4], [-10, 0.8]] as const) {
      const [tx, tz] = [k.nz, -k.nx]; // the way the traffic goes that has this kerb on its right
      const [x, z] = [k.x - k.nx * 1.5 + tx * d, k.z - k.nz * 1.5 + tz * d];
      if (site.surface.at(x, z) === Surface.lane) out.push({ kind: 'decal-stain', x, z, rotation: hash(x, z) * 6.28, scale, alpha: 0.5 + 0.2 * hash(z, x) });
    }
  }
  return out;
}

// ------------------------------------------------------------------ water in the gutter
/** Stretches of a run lowered for a reason, as first and last point. */
export function lowered(run: readonly { drop: string | null }[], why: RegExp): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < run.length; i++) {
    if (!run[i]!.drop || !why.test(run[i]!.drop!)) continue;
    let j = i;
    while (j + 1 < run.length && run[j + 1]!.drop === run[i]!.drop) j++;
    out.push([i, j]);
    i = j;
  }
  return out;
}

/** Metres between two drains at most: on level streets, where the gutter itself is laid up and down, and where the street falls. */
const LEVEL_STEP = 24;
const FALL_STEP = 30;
/** Fall along the gutter below which a street counts as level (fitted over 60 m; the ground is too coarse to say more). */
const LEVEL = 0.005;
/** What lies beyond the end of a run counts as this many metres without a drain. */
const BEYOND = 9;
/** Steps to either side in which a drain may stand beside its place: 0, 1, −1, 2 … up to 12 m. */
const NEAR = Array.from({ length: 49 }, (_, i) => (i % 2 ? (i + 1) / 2 : -i / 2));

export interface Drain {
  i: number;
  why: 'crossing' | 'stop' | 'low' | 'between';
  /** Along the run, the way the water comes from: −1 or 1. */
  up: 1 | -1;
}
/**
 * Drains along one kerb whose points lie half a metre apart. `high` = height of the gutter at each. Before a lowered kerb on
 * the side the water comes from, so that nobody steps into a puddle (on both, where it is level); before a stop (`stops` = where
 * its posts stand), so that the bus does not splash those who wait; at low points; and between
 * these often enough. None in a lowered stretch or where `free` says no. No run of 12 m or more with a free place is without one.
 */
export function drainsOf(run: readonly { drop: string | null }[], high: readonly number[], free: (i: number) => boolean = () => true, stops: readonly number[] = []): Drain[] {
  const n = run.length;
  const over = (i: number, half: number): [number, number] => [Math.max(0, i - half), Math.min(n - 1, i + half)];
  const mean = high.map((_, i) => {
    const [a, b] = over(i, 13);
    let sum = 0;
    for (let k = a; k <= b; k++) sum += high[k]!;
    return sum / (b - a + 1);
  });
  /** Metres per metre along the run, 0 where the street is level. */
  const fall = high.map((_, i) => {
    const [a, b] = over(i, 60);
    const mid = (a + b) / 2;
    let [up, all] = [0, 0];
    for (let k = a; k <= b; k++) [up, all] = [up + (k - mid) * high[k]!, all + (k - mid) ** 2];
    const slope = all ? (2 * up) / all : 0;
    return Math.abs(slope) < LEVEL ? 0 : slope;
  });
  const out: Drain[] = [];
  const add = (i: number, why: Drain['why'], up: 1 | -1, apart: number): boolean => {
    if (i < 1 || i >= n - 1 || run[i]!.drop !== null || out.some((o) => Math.abs(o.i - i) < apart * 2) || !free(i)) return false;
    out.push({ i, why, up });
    return true;
  };
  const upOf = (i: number): 1 | -1 => (fall[i] ? (fall[i]! > 0 ? 1 : -1) : mean[over(i, 12)[1]]! > mean[over(i, 12)[0]]! ? 1 : -1);
  /** The free place nearest to `i`, a few metres to either side. */
  const beside = (i: number, why: Drain['why'], apart: number): boolean => NEAR.some((d) => run[i + d] && add(i + d, why, upOf(i + d), apart));
  for (const [a, b] of lowered(run, /^crossing$/)) {
    const f = fall[(a + b) >> 1]!;
    if (f <= 0) add(a - 2, 'crossing', -1, 4);
    if (f >= 0) add(b + 2, 'crossing', 1, 4);
  }
  for (const i of stops) for (const d of [8, 10, 6, 12]) if (add(i + d * upOf(i), 'stop', upOf(i), 6)) break;
  for (let i = 4; i < n - 4; i++) {
    const [a, b] = over(i, 30);
    const [l, r] = [mean.slice(a, i), mean.slice(i + 1, b + 1)];
    if (mean[i]! > Math.min(...l) || mean[i]! >= Math.min(...r) || Math.max(...l) - mean[i]! < 0.03 || Math.max(...r) - mean[i]! < 0.03) continue;
    beside(i, 'low', 8);
  }
  // the way allowed is counted step by step: 1 = one whole distance walked
  const walked = [0];
  for (let i = 1; i < n; i++) walked.push(walked[i - 1]! + 0.5 / (fall[i] ? FALL_STEP : LEVEL_STEP));
  const fixed = out.map((o) => walked[o.i]!).sort((a, b) => a - b);
  const at = [-BEYOND / LEVEL_STEP, ...fixed, walked[n - 1]! + BEYOND / LEVEL_STEP];
  for (let q = 0; q + 1 < at.length; q++) {
    const parts = Math.ceil(at[q + 1]! - at[q]! - 1e-9);
    for (let m = 1; m < parts; m++) {
      const want = at[q]! + ((at[q + 1]! - at[q]!) * m) / parts;
      const i = walked.findIndex((v) => v >= want);
      if (i >= 0) beside(i, 'between', 8);
    }
  }
  for (let d = 0; !out.length && n >= 24 && d <= n >> 1; d++) if (!add((n >> 1) + d, 'between', 1, 0)) add((n >> 1) - d, 'between', 1, 0);
  return out.sort((a, b) => a.i - b.i);
}
const streetKerb = (k: KerbLine): boolean => STREET.test(k.class);

/**
 * The grate, 30 × 50 cm with its long side along the kerb (the picture is square: `scale` its depth, `long` stretches it), and
 * the metres of its middle before the kerb: inside a gutter of 34 cm, never over the asphalt.
 */
export const GRATE = { out: 0.17, scale: 0.6, long: 5 / 3 };
/** Drains, and the dirt, the leaves and the litter the water leaves there. */
function gutter(site: Site, lane: (x: number, z: number) => boolean, platforms: readonly { x: number; z: number }[]): Decal[][] {
  const mapped = site.tiles.flatMap((t) => t.points).filter((p) => p.kind === 'bus_stop');
  const posts = [...mapped, ...platforms.filter((s) => !mapped.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 25))];
  const found: (Drain & { x: number; z: number; k: KerbPoint; first: number })[] = [];
  const [leaves, litter, dirt]: Decal[][] = [[], [], []];
  const tree = (k: KerbPoint, r: number): boolean => site.trunk({ x: k.x, z: k.z, hx: r, hz: r, r: 0 });
  const heap = (k: KerbPoint, scale: number, alpha: number): void => {
    const [x, z] = [k.x - k.nx * 0.42, k.z - k.nz * 0.42];
    if (lane(x, z)) leaves!.push({ kind: 'decal-leaves', x, z, rotation: hash(x, z) * 6.28, scale, alpha, gutter: true });
  };
  for (const run of site.kerbs.runs) {
    if (!run[0] || !streetKerb(run[0].kerb) || run.length < 6) continue;
    const high: number[] = [];
    for (const k of run) high.push(site.standAt(k.x - k.nx * 0.4, k.z - k.nz * 0.4) ?? high[high.length - 1] ?? 0);
    // the plan of surfaces is coarse: right at the kerb it may already say pavement
    const free = (i: number): boolean => {
      const k = run[i]!;
      return [0.3, 0.6, 0.9].some((d) => lane(k.x - k.nx * d, k.z - k.nz * d)) && !site.atDeck(k.x, k.z, 1, 1);
    };
    const stops = posts.flatMap((p) => {
      const k = site.kerbs.nearest(p.x, p.z, 6)?.p;
      return k?.kerb === run[0]!.kerb ? [run.indexOf(k)] : [];
    });
    for (const d of drainsOf(run, high, free, stops)) {
      const k = run[d.i]!;
      if (site.gone(k)) continue; // a tram runs through this kerb
      const [x, z] = [k.x - k.nx * GRATE.out, k.z - k.nz * GRATE.out];
      found.push({ ...d, x, z, k, first: { crossing: 0, stop: 1, low: 2, between: 3 }[d.why] });
    }
    if (!site.wants(run[0].kerb.line)) continue;
    for (let i = 8, last = -99; i + 8 < run.length; i++) {
      const [a, k, b] = [run[i - 4]!, run[i]!, run[i + 4]!];
      if (site.gone(k)) continue;
      // a pocket of the road: the kerb turns towards it, and what is blown in stays
      const turn = Math.acos(Math.max(-1, Math.min(1, a.nx * b.nx + a.nz * b.nz)));
      if (turn > 0.87 && b.nz * a.nx - b.nx * a.nz < 0 && i - last > 12 && tree(k, 8)) {
        heap(k, 0.9 + 0.5 * hash(k.x, k.z), 0.9);
        last = i;
      }
      // straight under a tree
      if (i % 9 === 4 && hash(k.x, k.z) < 0.22 && tree(k, 2)) heap(k, 0.5 + 0.5 * hash(k.z, k.x), 0.8);
    }
  }
  const drains = thin(found, 5);
  for (const d of drains) {
    const [h, g] = [hash(d.x, d.z), hash(d.z, d.x)];
    // the water brings them, the grate holds them back
    const k = site.kerbs.nearest(d.k.x + d.k.nz * 0.7 * d.up, d.k.z - d.k.nx * 0.7 * d.up, 1.5)?.p ?? d.k;
    // a tongue of dirt on the side the water comes from, one here and there swept clean
    if (g > 0.15) {
      const long = 1.5 + h;
      const m = site.kerbs.nearest(d.k.x + d.k.nz * (0.2 + long / 2) * d.up, d.k.z - d.k.nx * (0.2 + long / 2) * d.up, 1.5)?.p;
      if (m && m.drop === null) dirt!.push({ kind: 'decal-stain', x: m.x - m.nx * 0.16, z: m.z - m.nz * 0.16, rotation: face(m.nx, m.nz), scale: 0.34, long: long / (0.9 * 0.34), alpha: 0.4 + 0.3 * h, gutter: true });
    }
    if (tree(d.k, 6) && h < 0.7) heap(k, 0.6 + 0.5 * g, 0.9);
    else if (h > 0.9) litter!.push({ kind: 'decal-litter', x: k.x - k.nx * 0.5, z: k.z - k.nz * 0.5, rotation: g * 6.28, scale: 0.5 + 0.3 * g, alpha: 0.95, gutter: true });
  }
  return [dirt!, drains.map((d): Decal => ({ kind: 'decal-drain', x: d.x, z: d.z, rotation: face(d.k.nx, d.k.nz), scale: GRATE.scale, long: GRATE.long, alpha: 1, gutter: true })), leaves!, litter!];
}
