// Turns mapped hedge lines, hedge areas and chains of hedge cells into straight pieces of hedge.
// Pure geometry, tested in tests/unit/hedges.test.ts.

import { HEDGE_GREEN, hedgeBrown } from '../autumn';

/** One straight piece: centre, length along its axis, thickness, and its axis' direction. */
export interface HedgePiece {
  x: number;
  z: number;
  length: number;
  width: number;
  height: number;
  /** Heading in radians that turns the model's x axis onto the hedge. */
  rotation: number;
}

/**
 * What hedges are made of: share of all hedges, and the summer shade as a factor on the picture. The picture is olive; a clipped
 * hedge is a deep green, so all of them take red away.
 */
export const HEDGE_KINDS = [
  { name: 'privet', share: 0.4, shade: [0.66, 0.88, 1.1] },
  { name: 'hornbeam', share: 0.35, shade: [0.8, 0.96, 0.9] },
  { name: 'yew', share: 0.25, shade: [0.54, 0.72, 1.2] },
] as const;

/** A hedge's own number from the place where it begins. */
export function hedgeAt(x: number, z: number): number {
  let h = Math.imul(Math.round(x * 10), 374761393) ^ Math.imul(Math.round(z * 10), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Kind and shade of a hedge by its own number, 0 … 1. Two of one kind still differ a little in brightness. */
export function hedgeLook(own: number): { kind: (typeof HEDGE_KINDS)[number]; tint: [number, number, number] } {
  let left = own;
  const kind = HEDGE_KINDS.find((k) => (left -= k.share) < 0) ?? HEDGE_KINDS[0];
  const light = 0.92 + 0.16 * ((own * 97) % 1);
  return { kind, tint: [kind.shade[0] * light, kind.shade[1] * light, kind.shade[2] * light] };
}

/** Its code for the shader's year (../autumn.ts). */
export const hedgeLeaf = (own: number): number => (hedgeLook(own).kind.name === 'hornbeam' ? hedgeBrown((own * 41) % 1) : HEDGE_GREEN);

/** Wanted length of a piece; the model is 2 m long. */
const PIECE = 2;
const STEP = 0.5;

/** How thick a clipped hedge of this height is. */
export const hedgeWidth = (height: number): number => Math.min(1.3, 0.55 + 0.25 * height);

/**
 * Pieces along a polyline [x, z, …]. Where `blocked` says a way crosses, a gap is left.
 */
export function alongLine(line: readonly number[], height: number, width: number, blocked: (x: number, z: number) => boolean = () => false): HedgePiece[] {
  const out: HedgePiece[] = [];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.05) continue;
    const ux = (bx - ax) / length;
    const uz = (bz - az) / length;
    const rotation = Math.atan2(-uz, ux);
    const steps = Math.max(1, Math.round(length / STEP));
    let start = -1;
    for (let k = 0; k <= steps; k++) {
      const mid = ((k + 0.5) / steps) * length;
      const open = k < steps && !blocked(ax + ux * mid, az + uz * mid);
      if (open && start < 0) start = k;
      if (open || start < 0) continue;
      const from = (start / steps) * length;
      const run = ((k - start) / steps) * length;
      const n = Math.max(1, Math.round(run / PIECE));
      for (let p = 0; p < n; p++) {
        const at = from + ((p + 0.5) / n) * run;
        out.push({ x: ax + ux * at, z: az + uz * at, length: run / n, width, height, rotation });
      }
      start = -1;
    }
  }
  return out;
}

/** A guessed hedge is moved at most so far to get off paving; what is left of it is at least so long, metres. */
const ASIDE = 2;
const LEAST = 1.5;

/**
 * A hedge that is a guess gives way to paving: it is moved aside as a whole, by as little as it takes, and where there is no room
 * for it the paved stretches are left out, and stumps with them. Mapped hedges stay where they are.
 */
export function offPaving(line: readonly number[], width: number, paved: (x: number, z: number) => boolean): number[][] {
  const segments = Array.from({ length: line.length / 2 - 1 }, (_, i) => [line[i * 2]!, line[i * 2 + 1]!, line[i * 2 + 2]!, line[i * 2 + 3]!] as const).filter(([ax, az, bx, bz]) => Math.hypot(bx - ax, bz - az) > 0.05);
  // the longest stretch says which way is aside
  const [ax, az, bx, bz] = segments.reduce((a, b) => (Math.hypot(b[2] - b[0], b[3] - b[1]) > Math.hypot(a[2] - a[0], a[3] - a[1]) ? b : a), segments[0] ?? [0, 0, 0, 1]);
  const long = Math.hypot(bx - ax, bz - az);
  const [nx, nz] = [-(bz - az) / long, (bx - ax) / long];
  /** The steps of a stretch, moved by `by`: which of them have paving anywhere under the width of the hedge? */
  const steps = ([px, pz, qx, qz]: (typeof segments)[number], by: number): boolean[] => {
    const l = Math.hypot(qx - px, qz - pz);
    const n = Math.max(1, Math.round(l / STEP));
    const [ux, uz] = [(qx - px) / l, (qz - pz) / l];
    return Array.from({ length: n }, (_, k) => {
      const [x, z] = [px + (qx - px) * ((k + 0.5) / n) + nx * by, pz + (qz - pz) * ((k + 0.5) / n) + nz * by];
      return [-0.45, 0, 0.45].some((f) => paved(x - uz * width * f, z + ux * width * f));
    });
  };
  const bare = (by: number): boolean => segments.every((s) => !steps(s, by).includes(true));
  let by = 0;
  if (!bare(0)) for (let d = 0.2; d <= ASIDE + 0.01 && !by; d += 0.2) by = [d, -d].find(bare) ?? 0;
  const parts: number[][] = [];
  let part: number[] = [];
  const end = (): void => {
    let l = 0;
    for (let i = 0; i + 3 < part.length; i += 2) l += Math.hypot(part[i + 2]! - part[i]!, part[i + 3]! - part[i + 1]!);
    if (l >= LEAST - 0.01) parts.push(part);
    part = [];
  };
  for (const s of segments) {
    const on = steps(s, by);
    const at = (k: number): [number, number] => [s[0] + ((s[2] - s[0]) * k) / on.length + nx * by, s[1] + ((s[3] - s[1]) * k) / on.length + nz * by];
    on.forEach((p, k) => {
      if (p) return end();
      if (!part.length) part.push(...at(k));
      if (k + 1 === on.length || on[k + 1]) part.push(...at(k + 1));
    });
  }
  end();
  return parts;
}

/** Fills an outline with rows of hedge that run along its longest edge. */
export function fillArea(ring: readonly number[], height: number): HedgePiece[] {
  const n = ring.length / 2;
  let longest = 0;
  let angle = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ring[2 * j]! - ring[2 * i]!;
    const dz = ring[2 * j + 1]! - ring[2 * i + 1]!;
    if (Math.hypot(dx, dz) > longest) {
      longest = Math.hypot(dx, dz);
      angle = Math.atan2(dz, dx);
    }
  }
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pts = Array.from({ length: n }, (_, i) => ({ u: ring[2 * i]! * c + ring[2 * i + 1]! * s, v: -ring[2 * i]! * s + ring[2 * i + 1]! * c }));
  const v0 = Math.min(...pts.map((p) => p.v));
  const v1 = Math.max(...pts.map((p) => p.v));
  const rows = Math.max(1, Math.round((v1 - v0) / 0.75));
  const step = (v1 - v0) / rows;
  const out: HedgePiece[] = [];
  for (let r = 0; r < rows; r++) {
    const v = v0 + (r + 0.5) * step;
    const cuts: number[] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % n]!;
      if (p.v > v !== q.v > v) cuts.push(p.u + ((q.u - p.u) * (v - p.v)) / (q.v - p.v));
    });
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const [u0, u1] = [cuts[k]!, cuts[k + 1]!];
      if (u1 - u0 < 0.3) continue;
      out.push(...alongLine([u0 * c - v * s, u0 * s + v * c, u1 * c - v * s, u1 * s + v * c], height, step * 1.12));
    }
  }
  return out;
}

export interface HedgeCell {
  x: number;
  z: number;
  h: number;
}

/**
 * Joins hedge cells (a raster of 1.5 m) into lines: neighbours are linked by the shortest tree,
 * then the points are pulled towards their neighbours so that the raster's zigzag disappears.
 * `first`: one cell, the same for every line of one hedge.
 */
export function chainCells(cells: readonly HedgeCell[], reach = 2.3): { line: number[]; height: number; first: HedgeCell }[] {
  const links: { a: number; b: number; d: number }[] = [];
  for (let a = 0; a < cells.length; a++) {
    for (let b = a + 1; b < cells.length; b++) {
      const d = Math.hypot(cells[a]!.x - cells[b]!.x, cells[a]!.z - cells[b]!.z);
      if (d <= reach) links.push({ a, b, d });
    }
  }
  links.sort((p, q) => p.d - q.d);
  const root = cells.map((_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]!]!;
    return i;
  };
  const near: number[][] = cells.map(() => []);
  const kept = links.filter(({ a, b }) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra === rb) return false;
    root[ra] = rb;
    near[a]!.push(b);
    near[b]!.push(a);
    return true;
  });
  let pts = cells.map((c) => ({ ...c }));
  for (let pass = 0; pass < 3; pass++) {
    pts = pts.map((p, i) => {
      const ns = near[i]!;
      const mean = (f: (c: HedgeCell) => number): number => ns.reduce((sum, k) => sum + f(pts[k]!), 0) / (ns.length || 1);
      const height = ns.length ? (p.h + mean((c) => c.h)) / 2 : p.h;
      return ns.length === 2 ? { x: (p.x + mean((c) => c.x)) / 2, z: (p.z + mean((c) => c.z)) / 2, h: height } : { ...p, h: height };
    });
  }
  const lines = kept.map(({ a, b }) => ({ line: [pts[a]!.x, pts[a]!.z, pts[b]!.x, pts[b]!.z], height: (pts[a]!.h + pts[b]!.h) / 2, first: cells[find(a)]! }));
  // a cell without a neighbour stays a short piece of its own
  cells.forEach((c, i) => {
    if (!near[i]!.length) lines.push({ line: [c.x - 0.75, c.z, c.x + 0.75, c.z], height: c.h, first: c });
  });
  return lines;
}
