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

/** Of a deck, `t` of the way from a to b; null = the ground. */
const height = (a: Corner, b: Corner, t: number): number | null => (a.y != null && b.y != null ? a.y + (b.y - a.y) * t : t < 0.5 ? (a.y ?? null) : (b.y ?? null));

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
      next.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: height(a, b, t) }, { x: b.x - (b.x - a.x) * t, z: b.z - (b.z - a.z) * t, y: height(b, a, t) });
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
      for (; d < len; d += SPACING) raw.push({ x: a.x + ((b.x - a.x) * d) / len, z: a.z + ((b.z - a.z) * d) / len, y: height(a, b, d / len) });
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

/** The size of a board in metres; the one where one has to brake is `ahead` times that. */
export const BOARD = { width: 2, height: 1.5, ahead: 1.25, inner: 0.45 };

export interface Board {
  x: number;
  z: number;
  /** Height of the road there where it is a deck or a tunnel, else null: the ground. */
  y: number | null;
  /** Unit direction in which somebody looks at it who comes along the course. */
  ux: number;
  uz: number;
  /** Stands ahead of the bend, where one has to brake: larger. */
  ahead?: boolean;
  /** A low one inside, where a tight bend begins: what stands there (a tree, a post) is not to be cut into. */
  inner?: boolean;
}

export interface Bend {
  /** Metres from the start: where the first board stands, and where the bend ends. */
  s: number;
  end: number;
  /** Where the car turns to. */
  to: 'left' | 'right';
  /** On the outside of the bend, in the order of the way. */
  boards: Board[];
}

/** What a fast car does with the road, m/s²: sideways, in getting faster, in braking. */
const CAN = { grip: 8.5, pull: 4, brake: 7 };
/** Bends tighter than this always get boards, metres. */
const TIGHT = 55;
/** A wider bend gets them where it has to be taken this much slower than one arrives. */
const SLOWER = 0.8;
/** Somebody has to turn by this much, radians: in a tight bend, in a wide one. */
const TURN = { tight: 0.6, wide: 0.35 };
const MOST = 8;
/** Metres between the boards of a bend at least, and between the one where one brakes and the bend. */
const GAP = { board: 9, ahead: 25 };
/** No board stands in the first metres after the start, where the field still stands and looks at its back. */
const START = 45;
/** Metres between the edge of the carriageway and a board, and from the middle of the course to its middle at least. */
const ASIDE = { edge: 0.9, middle: 5 };
/** From this far before a board the next one must not be covered by it, metres. */
const SEEN_FROM = [40, 15];
/** A curve tightens little by little: what one arrives with is the most of this many metres before it. */
const APPROACH = 150;

/** The bends of a line that need a warning: tight ones, and wide ones that are too fast for the speed one arrives with. `top` = the most a car reaches on this road, m/s. */
export function bendsOf(line: Line, top = 40): Bend[] {
  const pts = line.points;
  const n = pts.length;
  const allowed = (i: number): number => Math.sqrt(CAN.grip * pts[i]!.radius);
  /** How fast one can be at each point, coming from the start. */
  const speed: number[] = [];
  let v = 0;
  for (let lap = line.closed ? 0 : 1; lap < 2; lap++) {
    for (let i = 0; i < n; i++) speed[i] = v = Math.min(top, allowed(i), Math.sqrt(v * v + 2 * CAN.pull * SPACING));
  }
  const out: Bend[] = [];
  let before = -SPACING; // where the last bend ended
  for (let i = 0; i < n; i++) {
    let arrive = 0;
    for (let k = Math.max(0, i - APPROACH / SPACING, before / SPACING + 1); k < i; k++) arrive = Math.max(arrive, speed[k]!);
    const slow = (k: number): boolean => pts[k]!.radius < TIGHT || allowed(k) < SLOWER * arrive;
    if (!slow(i)) continue;
    let j = i;
    while (j + 1 < n && slow(j + 1)) j++;
    let turned = 0;
    let least = Infinity;
    for (let k = Math.max(1, i); k <= Math.min(n - 1, j + 1); k++) {
      turned += Math.atan2(pts[k - 1]!.ux * pts[k]!.uz - pts[k - 1]!.uz * pts[k]!.ux, pts[k - 1]!.ux * pts[k]!.ux + pts[k - 1]!.uz * pts[k]!.uz);
      least = Math.min(least, pts[k]!.radius);
    }
    if (Math.abs(turned) > (least < TIGHT ? TURN.tight : TURN.wide)) {
      const side = turned > 0 ? -1 : 1; // the outside: left of a right-hand bend
      const long = (j - i) * SPACING;
      const boardAt = (k: number, back: number, size = 1): Board => {
        const p = pts[k]!;
        // in a tunnel and on a bridge there is no room beside the carriageway
        const d = (p.y === null ? Math.max(ASIDE.middle, p.half + ASIDE.edge + (BOARD.width * size) / 2) : p.half + 0.2) * side;
        const [x, z] = [p.x - p.uz * d, p.z + p.ux * d];
        const from = pts[Math.max(0, k - Math.round(back / SPACING))]!;
        const far = Math.hypot(x - from.x, z - from.z) || 1;
        return { x, z, y: p.y, ux: (x - from.x) / far, uz: (z - from.z) / far };
      };
      const early = (k: number): boolean => k * SPACING < START || (line.closed && line.length - k * SPACING < 15);
      // one after the other as near as they may stand without covering each other for the one who comes
      const boards: Board[] = [];
      let last = -Infinity;
      for (let k = i; k <= j && boards.length < MOST; k++) {
        if (early(k) || (k - last) * SPACING < Math.max(GAP.board, long / MOST)) continue;
        const b = boardAt(k, 30);
        // the outside of this bend can be the carriageway of the next one
        if (b.y === null && pts.some((p) => Math.hypot(p.x - b.x, p.z - b.z) < ASIDE.middle - 0.5)) continue;
        const prior = boards[boards.length - 1];
        const covered = prior && SEEN_FROM.some((m) => {
          const eye = pts[Math.max(0, last - Math.round(m / SPACING))]!;
          const [ax, az, bx, bz] = [prior.x - eye.x, prior.z - eye.z, b.x - eye.x, b.z - eye.z];
          return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) < (BOARD.width / 2) * (1 / Math.hypot(ax, az) + 1 / Math.hypot(bx, bz));
        });
        if (covered) continue;
        boards.push(b);
        last = k;
      }
      // the low one inside, where one turns in and is tempted to cut
      if (least < TIGHT / 2) {
        const p = pts[i]!;
        const d = (p.half + 0.6) * -side;
        const [x, z] = [p.x - p.uz * d, p.z + p.ux * d];
        const from = pts[Math.max(0, i - 10)]!;
        const far = Math.hypot(x - from.x, z - from.z) || 1;
        if (p.y === null && !early(i) && !pts.some((q) => Math.hypot(q.x - x, q.z - z) < q.half)) boards.push({ x, z, y: null, ux: (x - from.x) / far, uz: (z - from.z) / far, inner: true });
      }
      // the first one where one has to brake, if there is a straight to brake on
      const need = Math.min(...Array.from({ length: j - i + 1 }, (_, k) => allowed(i + k)));
      const brake = (arrive ** 2 - need ** 2) / (2 * CAN.brake) + arrive * 0.6;
      const first = Math.max(Math.round(i - brake / SPACING), START / SPACING);
      let s = i * SPACING;
      if (need < SLOWER * arrive && brake > 20 && (i - first) * SPACING >= GAP.ahead && first * SPACING > before + 5) {
        boards.unshift({ ...boardAt(first, 40, BOARD.ahead), ahead: true });
        s = first * SPACING;
      }
      if (boards.length) out.push({ s, end: j * SPACING, to: turned > 0 ? 'right' : 'left', boards });
      before = j * SPACING;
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
