// The line of a race: the way along the roads as evenly spaced points, with how tight the road bends
// at each. Rivals drive on it, the player's progress is measured on it. Pure.

export interface Corner {
  x: number;
  z: number;
  /** Deck of a bridge, or null for the ground. */
  y?: number | null;
}

export interface LinePoint {
  x: number;
  z: number;
  y: number | null;
  /** Unit direction of travel. */
  ux: number;
  uz: number;
  /** Radius of the bend in metres; Infinity on a straight. */
  radius: number;
  /** Half the width that may be used to the left and right of the line. */
  half: number;
}

export const SPACING = 3;
/** Metres the line keeps from the edge of the carriageway: half a car and a hand's breadth. */
const KEEP = 1.5;
/** At a corner of the road the kerb is rounded and often nearer than the width says: the line stays this close to the middle there, metres. */
const APEX = 0.9;
const APEX_REACH = 14;
const SMOOTHING = 10;

/** Cuts every corner twice (Chaikin), so that a right angle of the map becomes a bend one can drive. */
function soften(p: Corner[], closed: boolean): Corner[] {
  let out = p;
  for (let pass = 0; pass < 2; pass++) {
    const next: Corner[] = [];
    const n = out.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = out[i]!;
      const b = out[(i + 1) % n]!;
      // long straights keep their ends: only the 11 m next to a corner are rounded
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const t = Math.min(0.25, 11 / Math.max(len, 0.01));
      if (!closed && i === 0) next.push(a);
      next.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y ?? null }, { x: b.x - (b.x - a.x) * t, z: b.z - (b.z - a.z) * t, y: b.y ?? null });
      if (!closed && i === n - 2) next.push(b);
    }
    out = next;
  }
  return out;
}

/** Radius of the circle through three points. */
function circle(a: Corner, b: Corner, c: Corner): number {
  const [ab, bc, ca] = [Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(c.x - b.x, c.z - b.z), Math.hypot(a.x - c.x, a.z - c.z)];
  const area2 = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
  return area2 < 1e-6 ? Infinity : (ab * bc * ca) / (2 * area2);
}

export class Line {
  readonly points: LinePoint[] = [];
  readonly length: number;

  /** `corners`: the way as the road network gives it. `closed`: a lap, the end joins the start. */
  constructor(
    corners: readonly Corner[],
    readonly closed: boolean,
    halfAt: (x: number, z: number) => number = () => 3,
  ) {
    const clean = corners.filter((p, i) => i === 0 || Math.hypot(p.x - corners[i - 1]!.x, p.z - corners[i - 1]!.z) > 0.5);
    if (closed && clean.length > 2 && Math.hypot(clean[0]!.x - clean[clean.length - 1]!.x, clean[0]!.z - clean[clean.length - 1]!.z) < 0.5) clean.pop();
    const soft = clean.length > 2 ? soften(clean, closed) : clean;
    const ring = closed ? [...soft, soft[0]!] : soft;
    const raw: Corner[] = [];
    let carry = 0;
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      let d = carry;
      for (; d < len; d += SPACING) raw.push({ x: a.x + ((b.x - a.x) * d) / len, z: a.z + ((b.z - a.z) * d) / len, y: a.y ?? b.y ?? null });
      carry = d - len;
    }
    if (!closed && ring.length) raw.push({ ...ring[ring.length - 1]! });
    const n = raw.length;
    // the map's roads are made of short straight pieces: a few passes of averaging make of them a line that can be driven fast
    for (let pass = 0; pass < SMOOTHING; pass++) {
      const was = raw.map((p) => ({ x: p.x, z: p.z }));
      for (let i = 0; i < n; i++) {
        if (!closed && (i === 0 || i === n - 1)) continue;
        const [a, b] = [was[(i - 1 + n) % n]!, was[(i + 1) % n]!];
        raw[i]!.x = (a.x + 2 * was[i]!.x + b.x) / 4;
        raw[i]!.z = (a.z + 2 * was[i]!.z + b.z) / 4;
      }
    }
    // … but it stays on the carriageway: no further from the middle of the road than its half width less half a car
    // (corners are cut only as far as the tarmac goes, not over the kerb)
    const mid = closed ? [...clean, clean[0]!] : clean;
    for (const p of raw) {
      let best = Infinity;
      let [nx, nz] = [p.x, p.z];
      for (let k = 0; k + 1 < mid.length; k++) {
        const [a, b] = [mid[k]!, mid[k + 1]!];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
        if (d < best) [best, nx, nz] = [d, a.x + dx * t, a.z + dz * t];
      }
      let room = Math.max(0.3, halfAt(nx, nz) - KEEP);
      for (let k = 1; k + 1 < mid.length && room > APEX; k++) {
        const [a, b, c] = [mid[k - 1]!, mid[k]!, mid[k + 1]!];
        if (Math.hypot(b.x - nx, b.z - nz) > APEX_REACH) continue;
        const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z)), Math.cos(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z))));
        if (turn > 0.6) room = APEX;
      }
      if (best > room) {
        p.x = nx + ((p.x - nx) * room) / best;
        p.z = nz + ((p.z - nz) * room) / best;
      }
    }
    const at = (i: number): Corner => raw[closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))]!;
    for (let i = 0; i < n; i++) {
      const p = raw[i]!;
      const [a, b] = [at(i - 1), at(i + 1)];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      this.points.push({ x: p.x, z: p.z, y: p.y ?? null, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len, radius: Math.min(circle(at(i - 5), p, at(i + 5)), circle(at(i - 3), p, at(i + 3))), half: halfAt(p.x, p.z) });
    }
    this.length = Math.max(SPACING, (closed ? n : n - 1) * SPACING);
  }

  /** The point at `s` metres from the start; on a lap `s` may run on past the end. */
  at(s: number, out: { x: number; z: number; y: number | null; ux: number; uz: number } = { x: 0, z: 0, y: null, ux: 0, uz: 1 }): typeof out {
    const n = this.points.length;
    if (!this.closed && s > this.length) {
      // past the finish the way goes straight on, so that nobody has to stop on the finish itself
      const last = this.points[n - 1]!;
      out.x = last.x + last.ux * (s - this.length);
      out.z = last.z + last.uz * (s - this.length);
      out.y = null;
      out.ux = last.ux;
      out.uz = last.uz;
      return out;
    }
    const f = (this.closed ? ((s % this.length) + this.length) % this.length : Math.max(0, Math.min(this.length, s))) / SPACING;
    const i = Math.min(n - 1, Math.floor(f));
    const a = this.points[i]!;
    const b = this.points[this.closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
    const t = f - i;
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.y = a.y;
    const len = Math.hypot(a.ux + (b.ux - a.ux) * t, a.uz + (b.uz - a.uz) * t) || 1;
    out.ux = (a.ux + (b.ux - a.ux) * t) / len;
    out.uz = (a.uz + (b.uz - a.uz) * t) / len;
    return out;
  }

  point(s: number): LinePoint {
    const n = this.points.length;
    const i = Math.round((this.closed ? ((s % this.length) + this.length) % this.length : Math.max(0, Math.min(this.length, s))) / SPACING);
    return this.points[this.closed ? i % n : Math.min(n - 1, i)]!;
  }

  /**
   * Where somebody at x, z is on the line: metres from the start, counted on from `near` (his place a moment
   * ago), so that a way that crosses itself or a second lap stays in order. Looks `back` metres behind and `ahead` in front.
   */
  project(x: number, z: number, near: number, back = 30, ahead = 90): { s: number; off: number } {
    let best = Infinity;
    let s = near;
    const from = Math.round(near / SPACING) * SPACING; // on the points themselves
    for (let d = -back; d <= ahead; d += SPACING) {
      const at = from + d;
      if (!this.closed && (at < 0 || at > this.length)) continue;
      const p = this.point(at);
      const off = Math.hypot(p.x - x, p.z - z);
      if (off < best) {
        best = off;
        s = at;
      }
    }
    if (best === Infinity) return { s: near, off: Infinity };
    // between the samples: along the direction of travel
    const p = this.point(s);
    const along = (x - p.x) * p.ux + (z - p.z) * p.uz;
    return { s: s + Math.max(-SPACING, Math.min(SPACING, along)), off: best };
  }
}

export interface Bend {
  /** Metres from the start where the bend begins. */
  s: number;
  /** Where the car turns to. */
  to: 'left' | 'right';
  /** Places for boards on the outside of the bend, facing the one who comes: x, z and the heading he drives at there. */
  boards: { x: number; z: number; ux: number; uz: number }[];
}

/** The bends of a line that need a warning: tighter than `radius` metres and turning by more than about 35 degrees. */
export function bendsOf(line: Line, radius = 55): Bend[] {
  const pts = line.points;
  const out: Bend[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (pts[i]!.radius >= radius) continue;
    let j = i;
    while (j + 1 < pts.length && pts[j + 1]!.radius < radius) j++;
    const [a, b] = [pts[Math.max(0, i - 1)]!, pts[Math.min(pts.length - 1, j + 1)]!];
    const cross = a.ux * b.uz - a.uz * b.ux; // positive = to the right
    const turned = Math.abs(Math.atan2(cross, a.ux * b.ux + a.uz * b.uz));
    if (turned > 0.6) {
      const out1 = cross > 0 ? -1 : 1; // the outside: left of a right-hand bend
      const boards: Bend['boards'] = [];
      const n = Math.min(4, Math.max(2, Math.round(turned / 0.45)));
      for (let k = 0; k < n; k++) {
        const p = pts[Math.round(i + ((j - i) * (k + 0.5)) / n)]!;
        const d = (p.half + 1.4) * out1;
        boards.push({ x: p.x - p.uz * d, z: p.z + p.ux * d, ux: a.ux, uz: a.uz });
      }
      out.push({ s: i * SPACING, to: cross > 0 ? 'right' : 'left', boards });
    }
    i = j;
  }
  return out;
}

/** Two cars seen from above as boxes: do they overlap? The way out of each other from `a` to `b` (unit) and how deep, metres. */
export function overlap(a: { x: number; z: number; heading: number; hw: number; hl: number }, b: { x: number; z: number; heading: number; hw: number; hl: number }): { nx: number; nz: number; depth: number } | null {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  let best: { nx: number; nz: number; depth: number } | null = null;
  for (const box of [a, b]) {
    const axes = [[Math.cos(box.heading), -Math.sin(box.heading)], [-Math.sin(box.heading), -Math.cos(box.heading)]] as const; // right, ahead
    for (const [ux, uz] of axes) {
      const reach = (o: typeof a): number => Math.abs(Math.cos(o.heading) * ux - Math.sin(o.heading) * uz) * o.hw + Math.abs(-Math.sin(o.heading) * ux - Math.cos(o.heading) * uz) * o.hl;
      const gap = dx * ux + dz * uz;
      const depth = reach(a) + reach(b) - Math.abs(gap);
      if (depth <= 0) return null;
      if (!best || depth < best.depth) best = { nx: gap < 0 ? -ux : ux, nz: gap < 0 ? -uz : uz, depth };
    }
  }
  return best;
}
