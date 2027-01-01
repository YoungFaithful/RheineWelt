// The class picture of a tile (`surface.png`, half a metre a pixel, from the air) put in order: where laid ground meets grown
// ground its ragged outline becomes straight lines, small bays, tongues, rings and islands go, and every connected paved area gets
// one direction for its stones. Runs in the workers that read the picture; whoever asks for a class gets the same answer. Pure.
// Drives of garages are laid into it first, so that no lawn or earth is left on them. Classes by number: src/world/surfaces.ts.
import type { Slab } from './drives/plan';
import { reasonGround, type Reasons } from './ground-reason';
import { patches } from './patches';

/** Metres shown by the full range of the distance channel, to both sides of a border. */
export const REACH = 2;
/** Laid by people / grown; the rest (unknown, water, ballast) keeps its borders. */
const BUILT = [0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1];
const GROWN = [0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0];
const PAVED = 2;
/** Laid or grown patches smaller than this many square metres go. */
const PATCH = 16;
/** … and paving in the green that touches neither house nor road. */
const ISLAND = 250;
/** The outline may leave the picture's by so much, metres. */
const STRAIGHT = 1.1;
const HOUSE = 11;

export interface GroundPlan {
  /** What the ground is; the streets of the street file are laid ground. */
  classes: Uint8Array;
  /** What is to be drawn, where that differs: below the streets goes on what lies beside them. */
  drawn?: Uint8Array;
  /** Direction of the stones, 0..255 for a quarter turn. */
  angle: Uint8Array;
  /** 128 = on the border, above = metres into laid ground, 255 = REACH. */
  distance: Uint8Array;
}

/** The picture turned over its diagonal, in small squares so that memory is read nearly in order. */
function turned(a: Float32Array, n: number): Float32Array {
  const to = new Float32Array(n * n);
  const B = 32;
  for (let y = 0; y < n; y += B) {
    for (let x = 0; x < n; x += B) {
      const [y1, x1] = [Math.min(n, y + B), Math.min(n, x + B)];
      for (let j = y; j < y1; j++) for (let i = x; i < x1; i++) to[i * n + j] = a[j * n + i]!;
    }
  }
  return to;
}

/** Bell of about `r` pixels: three passes of a box along the rows, and the same along the columns. */
function blur(a: Float32Array, n: number, r: number): Float32Array {
  const row = new Float32Array(n + 2 * r + 1);
  const part = 1 / (2 * r + 1);
  const along = (f: Float32Array): Float32Array => {
    for (let j = 0; j < n; j++) {
      const o = j * n;
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < n; i++) row[i + r] = f[o + i]!;
        for (let i = 0; i < r; i++) row[i] = f[o]!;
        for (let i = n + r; i <= n + 2 * r; i++) row[i] = f[o + n - 1]!;
        let sum = 0;
        for (let i = 0; i <= 2 * r; i++) sum += row[i]!;
        for (let i = 0; i < n; i++) {
          f[o + i] = sum * part;
          sum += row[i + 2 * r + 1]! - row[i]!;
        }
      }
    }
    return f;
  };
  return turned(along(turned(along(a.slice()), n)), n);
}

/** Border lines of `f` at one half, pixel coordinates of middles; closed lines end where they begin. */
function outlines(f: Float32Array, n: number): number[][] {
  const next = new Map<number, number[]>();
  const spot = (e: number): [number, number] => {
    // edge number: twice the pixel, plus one for the edge downwards
    const k = e >> 1;
    const q = k + (e & 1 ? n : 1);
    const t = (0.5 - f[k]!) / (f[q]! - f[k]!);
    return [(k % n) + (e & 1 ? 0 : t), ((k / n) | 0) + (e & 1 ? t : 0)];
  };
  const join = (a: number, b: number): void => {
    for (const [p, q] of [[a, b], [b, a]] as const) {
      const l = next.get(p);
      if (l) l.push(q);
      else next.set(p, [q]);
    }
  };
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const k = j * n + i;
      const [a, b, c, d] = [f[k]! > 0.5, f[k + 1]! > 0.5, f[k + n]! > 0.5, f[k + n + 1]! > 0.5];
      if (a === b && b === c && c === d) continue;
      const cut: number[] = [];
      if (a !== b) cut.push(k * 2);
      if (b !== d) cut.push((k + 1) * 2 + 1);
      if (c !== d) cut.push((k + n) * 2);
      if (a !== c) cut.push(k * 2 + 1);
      join(cut[0]!, cut[1]!);
      if (cut.length === 4) join(cut[2]!, cut[3]!);
    }
  }
  const out: number[][] = [];
  const used = new Set<number>();
  const walk = (s: number): void => {
    const line: number[] = [];
    for (let e: number | undefined = s, was = -1; e !== undefined; ) {
      line.push(...spot(e));
      if (used.has(e)) break;
      used.add(e);
      const to: number | undefined = next.get(e)!.find((q) => q !== was && (q === s ? line.length > 4 : !used.has(q)));
      was = e;
      e = to;
    }
    if (line.length >= 4) out.push(line);
  };
  for (const [e, l] of next) if (l.length === 1 && !used.has(e)) walk(e);
  for (const e of next.keys()) if (!used.has(e)) walk(e);
  return out;
}

/** Douglas and Peucker; the ends stay. */
function simple(line: number[], most: number): number[] {
  const n = line.length / 2;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const closed = Math.hypot(line[0]! - line[n * 2 - 2]!, line[1]! - line[n * 2 - 1]!) < 0.01;
  const todo: [number, number][] = [];
  if (closed && n > 4) {
    let [far, at] = [0, n >> 1];
    for (let i = 1; i < n - 1; i++) {
      const d = Math.hypot(line[i * 2]! - line[0]!, line[i * 2 + 1]! - line[1]!);
      if (d > far) [far, at] = [d, i];
    }
    keep[at] = 1;
    todo.push([0, at], [at, n - 1]);
  } else todo.push([0, n - 1]);
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const [ax, ay] = [line[a * 2]!, line[a * 2 + 1]!];
    const [dx, dy] = [line[b * 2]! - ax, line[b * 2 + 1]! - ay];
    const l = Math.hypot(dx, dy) || 1;
    let [far, at] = [most, -1];
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((line[i * 2]! - ax) * dy - (line[i * 2 + 1]! - ay) * dx) / l;
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) continue;
    keep[at] = 1;
    todo.push([a, at], [at, b]);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(line[i * 2]!, line[i * 2 + 1]!);
  return out;
}

/** Turns the pieces of an outline so that they run along and across the houses beside them. */
function square(line: number[], way: (x: number, y: number) => number | null, metres: number): number[] {
  const n = line.length / 2 - 1;
  // a line per piece: a point, a direction, its length
  const pieces: { x: number; y: number; ux: number; uy: number; l: number }[] = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay, bx, by] = [line[i * 2]!, line[i * 2 + 1]!, line[i * 2 + 2]!, line[i * 2 + 3]!];
    const l = Math.hypot(bx - ax, by - ay);
    if (l < 0.01) continue;
    const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
    let turn = Math.atan2(by - ay, bx - ax);
    const w = way(x, y);
    if (w !== null) {
      const off = turn - w - Math.round((turn - w) / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(off) < (l * metres > 25 ? 0.2 : 0.79)) turn -= off;
    }
    const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
    const before = pieces[pieces.length - 1];
    // two that run on side by side become one
    if (before && before.ux * ux + before.uy * uy > 0.99 && Math.abs((x - before.x) * uy - (y - before.y) * ux) * metres < 1.4) {
      const k = l / (l + before.l);
      const across = (x - before.x) * -before.uy + (y - before.y) * before.ux;
      const on = (x - before.x) * before.ux + (y - before.y) * before.uy;
      before.x += before.ux * on * k - before.uy * across * k;
      before.y += before.uy * on * k + before.ux * across * k;
      before.l += l;
    } else pieces.push({ x, y, ux, uy, l });
  }
  if (pieces.length < 2) return line;
  const foot = (p: (typeof pieces)[number], x: number, y: number): [number, number] => {
    const t = (x - p.x) * p.ux + (y - p.y) * p.uy;
    return [p.x + p.ux * t, p.y + p.uy * t];
  };
  const out: number[] = [];
  const corner = (a: (typeof pieces)[number], b: (typeof pieces)[number]): void => {
    // where the one ends and the other begins
    const [mx, my] = [(a.x + (a.ux * a.l) / 2 + b.x - (b.ux * b.l) / 2) / 2, (a.y + (a.uy * a.l) / 2 + b.y - (b.uy * b.l) / 2) / 2];
    const cross = a.ux * b.uy - a.uy * b.ux;
    if (Math.abs(cross) > 0.3) {
      const t = ((b.x - a.x) * b.uy - (b.y - a.y) * b.ux) / cross;
      const [x, y] = [a.x + a.ux * t, a.y + a.uy * t];
      if (Math.hypot(x - mx, y - my) * metres < 4) return void out.push(x, y);
    }
    out.push(...foot(a, mx, my), ...foot(b, mx, my));
  };
  const closed = Math.hypot(line[0]! - line[n * 2]!, line[1]! - line[n * 2 + 1]!) < 0.01;
  if (closed) corner(pieces[pieces.length - 1]!, pieces[0]!);
  else out.push(...foot(pieces[0]!, line[0]!, line[1]!));
  for (let i = 1; i < pieces.length; i++) corner(pieces[i - 1]!, pieces[i]!);
  if (closed) out.push(out[0]!, out[1]!);
  else out.push(...foot(pieces[pieces.length - 1]!, line[n * 2]!, line[n * 2 + 1]!));
  return out;
}

/** Calls back for every pixel within `more` metres of an oblong: metres to its rim, positive inside. */
function over(s: Slab, n: number, metres: number, more: number, visit: (k: number, inside: number) => void): void {
  const [ex, ez] = [s.x + s.nx * s.long, s.z + s.nz * s.long];
  const reach = s.half + more;
  const from = (a: number, b: number): number => Math.max(0, Math.floor((Math.min(a, b) - reach) / metres - 0.5));
  const to = (a: number, b: number): number => Math.min(n - 1, Math.ceil((Math.max(a, b) + reach) / metres - 0.5));
  const [i0, i1, j0, j1] = [from(s.x, ex), to(s.x, ex), from(s.z, ez), to(s.z, ez)];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const [x, z] = [(i + 0.5) * metres - s.x, (j + 0.5) * metres - s.z];
      const along = x * s.nx + z * s.nz;
      const inside = Math.min(along, s.long - along, s.half - Math.abs(z * s.nx - x * s.nz));
      if (inside > -more) visit(j * n + i, inside);
    }
  }
}

/** Lays the drives into the picture: grown ground becomes what most of the drive has already, or paving. Oblongs in metres from the tile's corner. */
export function layDrives(picture: Uint8Array, n: number, metres: number, slabs: readonly Slab[]): Uint8Array {
  const out = picture.slice();
  for (const s of slabs) {
    const count = [0, 0];
    over(s, n, metres, 0, (k) => {
      const c = picture[k]!;
      if (c === 1 || c === PAVED) count[c - 1]!++;
    });
    const kind = count[0]! > count[1]! ? 1 : PAVED;
    over(s, n, metres, 0, (k) => {
      if (GROWN[picture[k]!]) out[k] = kind;
    });
  }
  return out;
}

/** `metres` = size of a pixel. `slabs`: drives, see `layDrives`; `reasons`: what ground-reason.ts goes by, without it all laid ground stays. */
export function planGround(raw: Uint8Array, n: number, metres: number, slabs: readonly Slab[] = [], reasons: Reasons | null = null): GroundPlan {
  const reasoned = reasons && reasonGround(raw, n, metres, slabs, reasons);
  const picture = layDrives(reasoned?.picture ?? raw, n, metres, slabs);
  // with a margin that goes on as the rim is: an outline that is straightened there would turn over whole rows
  const m = n + 2 * MARGIN;
  const wide = new Uint8Array(m * m);
  const at = (v: number): number => Math.min(n - 1, Math.max(0, v - MARGIN));
  const curved = new Uint8Array(m * m);
  const park = reasoned?.park;
  for (let y = 0; y < m; y++) {
    const row = at(y) * n;
    for (let x = 0; x < m; x++) {
      const k = row + at(x);
      wide[y * m + x] = picture[k]!;
      if (park) curved[y * m + x] = park[k]!;
    }
  }
  const plan = straighten(wide, curved, m, metres, slabs.map((s) => ({ ...s, x: s.x + MARGIN * metres, z: s.z + MARGIN * metres })));
  const crop = (a: Uint8Array): Uint8Array => {
    const out = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) out.set(a.subarray((y + MARGIN) * m + MARGIN, (y + MARGIN) * m + MARGIN + n), y * n);
    return out;
  };
  const [classes, angle, distance] = [crop(plan.classes), crop(plan.angle), crop(plan.distance)];
  if (!reasoned) return { classes, angle, distance };
  return { classes: classes.map((c, k) => (c === HOUSE || c === 8 ? c : reasoned.street[k] || c)), drawn: classes, angle, distance };
}

/** The distance channel (`n` pixels a side) read at the middles of `to` squares a side, in metres; mixed between the pixels, so that a straight border stays straight. */
export function metresToLaid(distance: Uint8Array, n: number, to: number): Float32Array {
  const out = new Float32Array(to * to);
  const at = (i: number): [number, number] => {
    const p = Math.min(n - 1.001, Math.max(0, ((i + 0.5) * n) / to - 0.5));
    return [Math.floor(p), p % 1];
  };
  for (let j = 0; j < to; j++) {
    const [y, v] = at(j);
    for (let i = 0; i < to; i++) {
      const [x, u] = at(i);
      const k = y * n + x;
      const byte = (distance[k]! * (1 - u) + distance[k + 1]! * u) * (1 - v) + (distance[k + n]! * (1 - u) + distance[k + n + 1]! * u) * v;
      out[j * to + i] = ((byte - 128) * REACH) / 127;
    }
  }
  return out;
}

/** Metres an outline in a park may leave its true line. */
const CURVED = 0.2;

/** Pixels round the picture while its outlines are drawn. */
const MARGIN = 16;

/** `curved`: where outlines keep their curves. */
function straighten(picture: Uint8Array, curved: Uint8Array, n: number, metres: number, slabs: readonly Slab[]): Pick<GroundPlan, 'classes' | 'angle' | 'distance'> {
  const N2 = n * n;
  const classes = picture.slice();
  const few = PATCH / (metres * metres);
  // ---- laid or grown, without what is narrower than about a metre and a half
  const laid = new Float32Array(N2);
  let last = 0;
  for (let k = 0; k < N2; k++) {
    // ground of neither sort goes with what lies beside it
    if (BUILT[picture[k]!]) last = 1;
    else if (GROWN[picture[k]!]) last = 0;
    laid[k] = k % n && !BUILT[picture[k]!] && !GROWN[picture[k]!] ? last : BUILT[picture[k]!]!;
  }
  let f = blur(laid, n, 2);
  // … but in a park a narrow band is a path of the map, not grain of the photo
  for (let k = 0; k < N2; k++) f[k] = (curved[k] ? laid[k]! : f[k]!) > 0.5 ? 1 : 0;
  patches(f.slice(), n, () => true, (pixels, v) => {
    let go = pixels.length < few;
    if (!go && v && pixels.length < ISLAND / (metres * metres)) go = !pixels.some((k) => picture[k] === 1 || picture[k] === HOUSE);
    if (go) for (const k of pixels) f[k] = 1 - v;
  });
  f = blur(f, n, 1);

  // ---- its outline in straight lines, and how far away it is
  const houses = directions(picture, n);
  const lines = outlines(f, n).map((l) => {
    let inPark = 0;
    for (let i = 0; i < l.length; i += 2) inPark += curved[Math.min(n - 1, Math.max(0, Math.round(l[i + 1]!))) * n + Math.min(n - 1, Math.max(0, Math.round(l[i]!)))]!;
    return inPark > l.length / 4 ? simple(l, CURVED / metres) : square(simple(l, STRAIGHT / metres), houses.at, metres);
  });
  const side = new Uint8Array(N2);
  const crossings: number[][] = Array.from({ length: n }, () => []);
  const near = new Float32Array(N2).fill(REACH);
  const R = REACH / metres;
  for (const l of lines) {
    for (let s = 0; s + 3 < l.length; s += 2) {
      const [ax, ay, bx, by] = [l[s]!, l[s + 1]!, l[s + 2]!, l[s + 3]!];
      const [lo, hi] = ay < by ? [ay, by] : [by, ay];
      for (let y = Math.max(0, Math.ceil(lo)); y < Math.min(n, hi); y++) crossings[y]!.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
      const [dx, dy] = [bx - ax, by - ay];
      const d2 = dx * dx + dy * dy || 1;
      for (let y = Math.max(0, Math.ceil(lo - R)); y <= Math.min(n - 1, hi + R); y++) {
        for (let x = Math.max(0, Math.ceil(Math.min(ax, bx) - R)); x <= Math.min(n - 1, Math.max(ax, bx) + R); x++) {
          const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / d2));
          const d = Math.hypot(ax + dx * t - x, ay + dy * t - y) * metres;
          if (d < near[y * n + x]!) near[y * n + x] = d;
        }
      }
    }
  }
  for (let y = 0; y < n; y++) {
    const cut = crossings[y]!.sort((a, b) => a - b);
    // which side a row begins on is what suits most of it: near the rim of the tile a line may have moved over its first pixel
    let same = 0;
    for (let x = 0, c = 0; x < n; x++) {
      while (c < cut.length && cut[c]! <= x) c++;
      side[y * n + x] = c & 1;
      if (c & 1 ? f[y * n + x]! > 0.5 : f[y * n + x]! <= 0.5) same++;
    }
    if (same < n / 2) for (let x = 0; x < n; x++) side[y * n + x] = 1 - side[y * n + x]!;
  }
  // drives keep their own true edges
  for (const s of slabs) {
    over(s, n, metres, REACH, (k, inside) => {
      if (inside <= (side[k] ? near[k]! : -near[k]!)) return;
      side[k] = inside > 0 ? 1 : 0;
      near[k] = Math.min(REACH, Math.abs(inside));
    });
  }
  const distance = new Uint8Array(N2);
  for (let k = 0; k < N2; k++) distance[k] = Math.round(128 + ((side[k] ? 1 : -1) * near[k]! * 127) / REACH);

  // ---- classes to match: pixels that changed sides take the class next to them
  const sorted = (k: number): boolean => (side[k] ? BUILT : GROWN)[classes[k]!] === 1 || !(BUILT[picture[k]!] || GROWN[picture[k]!]);
  const fill = (open: number[]): void => {
    for (let round = 0; open.length && round < 60; round++) {
      const rest: number[] = [];
      const set: [number, number][] = [];
      for (const k of open) {
        const count = new Uint8Array(12);
        let best = -1;
        for (const q of [k - 1, k + 1, k - n, k + n, k - n - 1, k - n + 1, k + n - 1, k + n + 1]) {
          const c = classes[q];
          if (c === undefined || c === 255 || Math.abs((q % n) - (k % n)) > 1 || !(side[k] ? BUILT : GROWN)[c]) continue;
          if (++count[c]! > (best < 0 ? 0 : count[best]!)) best = c;
        }
        if (best < 0) rest.push(k);
        else set.push([k, best]);
      }
      if (!set.length) break;
      for (const [k, c] of set) classes[k] = c;
      open = rest;
    }
    for (const k of open) classes[k] = side[k] ? PAVED : 4;
  };
  let open: number[] = [];
  for (let k = 0; k < N2; k++) if (!sorted(k)) open.push(k);
  for (const k of open) classes[k] = 255;
  fill(open);
  // small patches of another ground inside
  open = [];
  patches(classes.slice(), n, (c) => !!(BUILT[c] || GROWN[c]) && c !== 11, (pixels) => {
    if (pixels.length < few) for (const k of pixels) open.push(k);
  });
  for (const k of open) classes[k] = 255;
  fill(open);

  const angle = houses.laid();
  // a drive lies as its garage stands, also where it passes the house next door
  for (const s of slabs) {
    const way = houses.at(s.x / metres - 0.5, s.z / metres - 0.5);
    if (way !== null) over(s, n, metres, 0, (k) => (angle[k] = angleByte(way)));
  }
  return { classes, angle, distance };
}

const angleByte = (way: number): number => Math.round((way / (Math.PI / 2) + 1) * 256) & 255;

/** Which way the houses stand. */
function directions(picture: Uint8Array, n: number): { at: (x: number, y: number) => number | null; laid: () => Uint8Array } {
  const N2 = n * n;
  const walls = new Float32Array(N2);
  for (let k = 0; k < N2; k++) if (picture[k] === HOUSE) walls[k] = 1;
  const soft = blur(walls, n, 1);
  const own = new Int32Array(N2).fill(-1);
  // four times the angle, so that all four sides of a house say the same
  const sum: { x: number; y: number; size: number }[] = [];
  patches(picture, n, (c) => c === HOUSE, (pixels) => {
    let [x, y] = [0, 0];
    for (const k of pixels) {
      own[k] = sum.length;
      const i = k % n;
      if (i < 1 || i > n - 2 || k < n || k >= N2 - n) continue;
      const [gx, gy] = [soft[k + 1]! - soft[k - 1]!, soft[k + n]! - soft[k - n]!];
      const g2 = gx * gx + gy * gy;
      if (g2 < 0.03) continue;
      const [cx, cy] = [(gx * gx - gy * gy) / g2, (2 * gx * gy) / g2];
      x += cx * cx - cy * cy;
      y += 2 * cx * cy;
    }
    sum.push({ x, y, size: pixels.length });
  });
  // all ground goes to the house next to it
  let front = new Int32Array(N2);
  let more = new Int32Array(N2);
  let count = 0;
  let last = -1; // the same two houses meet along a whole line
  for (let k = 0; k < N2; k++) if (own[k]! >= 0) front[count++] = k;
  const [cos, sin] = [new Float64Array(sum.length), new Float64Array(sum.length)];
  // a shed goes by the big house beside it: neighbours that stand nearly alike become one, the larger first
  const lead = sum.map((_, i) => i);
  const root = (i: number): number => (lead[i] === i ? i : (lead[i] = root(lead[i]!)));
  const beside = new Set<number>();
  while (count) {
    let c2 = 0;
    for (let t = 0; t < count; t++) {
      const k = front[t]!;
      const i = k % n;
      for (let side = 0; side < 4; side++) {
        const q = side === 0 ? (i ? k - 1 : -1) : side === 1 ? (i < n - 1 ? k + 1 : -1) : side === 2 ? k - n : k + n;
        if (q < 0 || q >= N2) continue;
        if (own[q]! < 0) {
          own[q] = own[k]!;
          more[c2++] = q;
        } else if (own[q] !== own[k]) {
          const pair = Math.min(own[q]!, own[k]!) * 100000 + Math.max(own[q]!, own[k]!);
          if (pair !== last) beside.add((last = pair));
        }
      }
    }
    [front, more, count] = [more, front, c2];
  }
  const pairs = [...beside].map((v) => [Math.floor(v / 100000), v % 100000] as const).sort((a, b) => Math.min(sum[b[0]]!.size, sum[b[1]]!.size) - Math.min(sum[a[0]]!.size, sum[a[1]]!.size));
  for (const [p, q] of pairs) {
    const [a, b] = [root(p), root(q)];
    if (a === b) continue;
    const [A, B] = [sum[a]!, sum[b]!];
    const [la, lb] = [Math.hypot(A.x, A.y), Math.hypot(B.x, B.y)];
    const alike = la && lb ? (A.x * B.x + A.y * B.y) / (la * lb) : 1;
    // within some 4 degrees; sheds of less than 40 square metres within 12
    if (alike < (Math.min(A.size, B.size) < 168 ? 0.67 : 0.96)) continue;
    const [big, small] = A.size >= B.size ? [a, b] : [b, a];
    lead[small] = big;
    if (Math.min(A.size, B.size) >= 168) [sum[big]!.x, sum[big]!.y] = [A.x + B.x, A.y + B.y];
    sum[big]!.size = Math.max(A.size, B.size);
  }
  sum.forEach((_, i) => {
    const s = sum[root(i)]!;
    const l = Math.hypot(s.x, s.y);
    [cos[i], sin[i]] = l > 0 ? [s.x / l, s.y / l] : [1, 0];
  });
  const turnOf = (i: number): number => Math.atan2(sin[i]!, cos[i]!) / 4;
  return {
    at: (x, y) => {
      const i = own[Math.min(n - 1, Math.max(0, Math.round(y))) * n + Math.min(n - 1, Math.max(0, Math.round(x)))]!;
      return i < 0 ? null : turnOf(i);
    },
    laid: () => {
      const bytes = Uint8Array.from(sum, (_, i) => angleByte(turnOf(i)));
      const out = new Uint8Array(N2);
      for (let k = 0; k < N2; k++) if (own[k]! >= 0) out[k] = bytes[own[k]!]!;
      return out;
    },
  };
}
