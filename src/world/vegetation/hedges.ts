// Turns mapped hedge lines, hedge areas and chains of hedge cells into straight pieces of hedge.
// Pure geometry, tested in tests/unit/hedges.test.ts.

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
 */
export function chainCells(cells: readonly HedgeCell[], reach = 2.3): { line: number[]; height: number }[] {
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
  const lines = kept.map(({ a, b }) => ({ line: [pts[a]!.x, pts[a]!.z, pts[b]!.x, pts[b]!.z], height: (pts[a]!.h + pts[b]!.h) / 2 }));
  // a cell without a neighbour stays a short piece of its own
  cells.forEach((c, i) => {
    if (!near[i]!.length) lines.push({ line: [c.x - 0.75, c.z, c.x + 0.75, c.z], height: c.h });
  });
  return lines;
}
