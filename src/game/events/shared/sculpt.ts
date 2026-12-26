// Papier-mâché: a figure is written down as a list of round shapes that run into each other (the wire frame), and
// this file draws one skin over all of them and paints it. No three.js in here: it runs in tests and in a worker.
//
// Lengths in metres, y up. The content files (regions/<id>/content/carnival/floats/) use the same words.

export type P3 = readonly [number, number, number];

/** A colour of the palette, or stripes of two of them: `[a, b, width, axis]`. */
export type Paint = string | readonly [string, string, number, 'x' | 'y' | 'z'];

export interface Lump {
  /** ball: radii `r`; limb: a cone with round ends from `a` to `b`, radii `r` = [at a, at b]; box: full sizes `r`, corners rounded by `round`; ring: `r` = [ring, thickness]. */
  as: 'ball' | 'limb' | 'box' | 'ring';
  at?: P3;
  a?: P3;
  b?: P3;
  r: readonly number[];
  round?: number;
  /** Degrees about x, y, z; y turns first. */
  turn?: P3;
  paint: Paint;
  /** How far it melts into what was there before (0.06). */
  soft?: number;
  /** `cut` takes away instead of adding, `dye` only paints what it covers. */
  how?: 'cut' | 'dye';
  /** Once more on the other side of x = 0. */
  twice?: boolean;
}

/** Lumps that belong together: placed, turned, scaled and repainted as one. */
export interface Group {
  use: string;
  at?: P3;
  turn?: P3;
  size?: number;
  /** Other colours for names of the palette. */
  paints?: Record<string, string>;
}

export interface Sculpture {
  palette: Record<string, string>;
  /** Named groups for `use`. */
  parts?: Record<string, (Lump | Group)[]>;
  lumps: (Lump | Group)[];
}

export interface Skin {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  index: Uint32Array;
}

type Rgb = [number, number, number];

interface Solid {
  kind: Lump['as'];
  how: 'add' | 'cut' | 'dye';
  /** World to own frame: 3 × 4, row by row; lengths are kept, `size` undoes the scale. */
  m: number[];
  size: number;
  r: readonly number[];
  round: number;
  /** Limb: from the origin along this. */
  b: P3;
  soft: number;
  c1: Rgb;
  c2: Rgb;
  wide: number;
  axis: 0 | 1 | 2;
  /** Ball round it, for skipping. */
  mid: P3;
  reach: number;
}

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export function toLinear(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [linear(((n >> 16) & 255) / 255), linear(((n >> 8) & 255) / 255), linear((n & 255) / 255)];
}

type M34 = number[];
const ONE: M34 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

/** own → outer: scale, then turn about y, x, z, then move. */
function frame(at: P3 = [0, 0, 0], turn: P3 = [0, 0, 0], size = 1): M34 {
  const [x, y, z] = turn.map((d) => (d * Math.PI) / 180) as [number, number, number];
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  // Rz · Rx · Ry
  const a = [cy, 0, sy, sx * sy, cx, -sx * cy, -cx * sy, sx, cx * cy];
  const r = [
    cz * a[0]! - sz * a[3]!, cz * a[1]! - sz * a[4]!, cz * a[2]! - sz * a[5]!,
    sz * a[0]! + cz * a[3]!, sz * a[1]! + cz * a[4]!, sz * a[2]! + cz * a[5]!,
    a[6]!, a[7]!, a[8]!,
  ].map((v) => v * size);
  return [r[0]!, r[1]!, r[2]!, at[0], r[3]!, r[4]!, r[5]!, at[1], r[6]!, r[7]!, r[8]!, at[2]];
}
function times(a: M34, b: M34): M34 {
  const o: M34 = [];
  for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) {
    o.push(a[i * 4]! * b[k]! + a[i * 4 + 1]! * b[4 + k]! + a[i * 4 + 2]! * b[8 + k]! + (k === 3 ? a[i * 4 + 3]! : 0));
  }
  return o;
}
const move = (m: M34, p: P3): P3 => [0, 1, 2].map((i) => m[i * 4]! * p[0] + m[i * 4 + 1]! * p[1] + m[i * 4 + 2]! * p[2] + m[i * 4 + 3]!) as unknown as P3;
/** Of a frame that only turns, moves and scales evenly (mirrored or not). */
function inverse(m: M34, size: number): M34 {
  const k = 1 / size; // the scale stays in: distances are measured in own lengths and multiplied by `size`
  const o: M34 = [];
  for (let i = 0; i < 3; i++) {
    const row = [m[i]! * k * k, m[4 + i]! * k * k, m[8 + i]! * k * k];
    o.push(row[0]!, row[1]!, row[2]!, -(row[0]! * m[3]! + row[1]! * m[7]! + row[2]! * m[11]!));
  }
  return o;
}

function solids(s: Sculpture): Solid[] {
  const out: Solid[] = [];
  const walk = (list: readonly (Lump | Group)[], outer: M34, size: number, paints: Record<string, string>, depth: number): void => {
    for (const l of list) {
      if ('use' in l) {
        const part = s.parts?.[l.use];
        if (!part || depth > 6) throw new Error(`sculpt: no part "${l.use}"`);
        const own: Record<string, string> = {};
        for (const [k, v] of Object.entries(l.paints ?? {})) own[k] = paints[v] ?? v;
        walk(part, times(outer, frame(l.at, l.turn, l.size)), size * (l.size ?? 1), { ...paints, ...own }, depth + 1);
        continue;
      }
      const colour = (name: string): Rgb => {
        const hex = name.startsWith('#') ? name : paints[name];
        if (!hex) throw new Error(`sculpt: no paint "${name}"`);
        return toLinear(hex);
      };
      for (const side of l.twice ? [1, -1] : [1]) {
        const mirror: M34 = [side, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
        const at = l.as === 'limb' ? l.a! : (l.at ?? [0, 0, 0]);
        const m = times(times(outer, mirror), frame(at, l.as === 'limb' ? undefined : l.turn));
        const b: P3 = l.as === 'limb' ? [l.b![0] - l.a![0], l.b![1] - l.a![1], l.b![2] - l.a![2]] : [0, 0, 0];
        const own = l.as === 'box' ? Math.hypot(l.r[0]!, l.r[1]!, l.r[2]!) / 2 : l.as === 'ring' ? l.r[0]! + l.r[1]! : l.as === 'limb' ? Math.hypot(...b) / 2 + Math.max(l.r[0]!, l.r[1]!) : Math.max(...l.r);
        const striped = typeof l.paint !== 'string';
        const names = l.paint as readonly [string, string, number, 'x' | 'y' | 'z'];
        out.push({
          kind: l.as, how: l.how ?? 'add', m: inverse(m, size), size, r: l.r, round: l.round ?? 0.03, b,
          soft: (l.soft ?? 0.06) * size,
          c1: colour(striped ? names[0] : (l.paint as string)), c2: colour(striped ? names[1] : (l.paint as string)),
          wide: striped ? names[2] : 0, axis: striped ? (['x', 'y', 'z'].indexOf(names[3]) as 0 | 1 | 2) : 0,
          mid: move(m, [b[0] / 2, b[1] / 2, b[2] / 2]), reach: own * size,
        });
      }
    }
  };
  walk(s.lumps, ONE, 1, s.palette, 0);
  return out;
}

// the last point asked for, in the frame of the shape that was measured last
let [qx, qy, qz] = [0, 0, 0];

function distance(s: Solid, x: number, y: number, z: number): number {
  const m = s.m;
  qx = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!;
  qy = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!;
  qz = m[8]! * x + m[9]! * y + m[10]! * z + m[11]!;
  const r = s.r;
  let d: number;
  if (s.kind === 'ball') {
    const [a, b, c] = [r[0]!, r[1] ?? r[0]!, r[2] ?? r[0]!];
    const k0 = Math.hypot(qx / a, qy / b, qz / c);
    const k1 = Math.hypot(qx / (a * a), qy / (b * b), qz / (c * c));
    d = k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(a, b, c);
  } else if (s.kind === 'limb') {
    const b = s.b;
    const l2 = b[0] * b[0] + b[1] * b[1] + b[2] * b[2];
    const t = Math.min(1, Math.max(0, (qx * b[0] + qy * b[1] + qz * b[2]) / l2));
    d = Math.hypot(qx - b[0] * t, qy - b[1] * t, qz - b[2] * t) - (r[0]! + (r[1]! - r[0]!) * t);
  } else if (s.kind === 'box') {
    const [a, b, c] = [Math.abs(qx) - r[0]! / 2 + s.round, Math.abs(qy) - r[1]! / 2 + s.round, Math.abs(qz) - r[2]! / 2 + s.round];
    d = Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - s.round;
  } else d = Math.hypot(Math.hypot(qx, qz) - r[0]!, qy) - r[1]!;
  return d * s.size;
}

/** Distance to the finished figure; `near` = the shapes that matter here. */
function field(near: readonly Solid[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (const s of near) {
    if (s.how === 'dye') continue;
    const e = distance(s, x, y, z);
    const k = s.soft;
    if (s.how === 'add') {
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    } else {
      const h = Math.max(k - Math.abs(d + e), 0) / k;
      d = Math.max(d, -e) + h * h * k * 0.25;
    }
  }
  return d;
}

/** What it is painted with there: the shape one stands on, then the paint laid over it. */
function paintAt(near: readonly Solid[], x: number, y: number, z: number, out: Rgb): void {
  let best = 1e3;
  for (const s of near) {
    const e = distance(s, x, y, z);
    if (s.how === 'add' ? e < best : s.how === 'cut' ? e < 0.012 : e < 0) {
      if (s.how === 'add') best = e;
      let c = s.c1;
      if (s.wide) {
        const p = (s.axis === 0 ? qx : s.axis === 1 ? qy : qz) / s.wide;
        if (p - 2 * Math.floor(p / 2) >= 1) c = s.c2;
      }
      out[0] = c[0];
      out[1] = c[1];
      out[2] = c[2];
    }
  }
}

/** Rough value between -1 and 1 that changes slowly from place to place: hand-laid paper, strokes of the brush. */
const wobble = (x: number, y: number, z: number): number =>
  (Math.sin(x * 9.1 + Math.sin(y * 7.3) * 1.7) + Math.sin(y * 11.7 + Math.sin(z * 8.9) * 1.9) + Math.sin(z * 10.3 + Math.sin(x * 6.7) * 1.4)) / 3;

const BLOCK = 6;

/** The skin over a sculpture; `cell` = width of its mesh in metres. */
export function sculpt(s: Sculpture, cell: number): Skin {
  const all = solids(s);
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (const o of all) {
    if (o.how !== 'add') continue;
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i]!, o.mid[i]! - o.reach - 2 * cell);
      hi[i] = Math.max(hi[i]!, o.mid[i]! + o.reach + 2 * cell);
    }
  }
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / cell / BLOCK)) as [number, number, number];
  const position: number[] = [];
  const near: Solid[][] = [];
  const faces: number[] = [];
  const known = new Map<number, number>();
  const [nx, ny, nz] = [n[0] * BLOCK + 1, n[1] * BLOCK + 1, n[2] * BLOCK + 1];
  const width = BLOCK + 2;
  const v = new Float32Array(width * width * width);
  const half = (BLOCK * cell) / 2;
  const across = half * Math.sqrt(3) + 2 * cell;
  const key = (i: number, j: number, k: number): number => i + (nx + 1) * (j + (ny + 1) * k);

  // Surface nets: one corner per cell that the surface runs through. Blocks of cells far from everything are left out.
  for (let bz = 0; bz < n[2]; bz++) for (let by = 0; by < n[1]; by++) for (let bx = 0; bx < n[0]; bx++) {
    const [x0, y0, z0] = [lo[0]! + bx * BLOCK * cell, lo[1]! + by * BLOCK * cell, lo[2]! + bz * BLOCK * cell];
    const [cx, cy, cz] = [x0 + half, y0 + half, z0 + half];
    const here = all.filter((o) => Math.hypot(cx - o.mid[0], cy - o.mid[1], cz - o.mid[2]) < o.reach + across + o.soft);
    if (!here.some((o) => o.how === 'add')) continue;
    if (Math.abs(field(here, cx, cy, cz)) > across * 1.6) continue;
    for (let k = 0; k < width; k++) for (let j = 0; j < width; j++) for (let i = 0; i < width; i++) v[i + width * (j + width * k)] = field(here, x0 + i * cell, y0 + j * cell, z0 + k * cell);
    for (let k = 0; k <= BLOCK; k++) for (let j = 0; j <= BLOCK; j++) for (let i = 0; i <= BLOCK; i++) {
      const [gi, gj, gk] = [bx * BLOCK + i, by * BLOCK + j, bz * BLOCK + k];
      const id = key(gi, gj, gk);
      if (known.has(id)) continue;
      let [sx, sy, sz, count] = [0, 0, 0, 0];
      const at = (a: number, b: number, c: number): number => v[i + a + width * (j + b + width * (k + c))]!;
      for (let e = 0; e < 12; e++) {
        const axis = e >> 2;
        const [p, q] = [e & 1, (e >> 1) & 1];
        const from: [number, number, number] = axis === 0 ? [0, p, q] : axis === 1 ? [p, 0, q] : [p, q, 0];
        const to: [number, number, number] = [...from];
        to[axis] = 1;
        const [f, g] = [at(...from), at(...to)];
        if (f < 0 === g < 0) continue;
        const t = f / (f - g);
        sx += from[0] + (to[0] - from[0]) * t;
        sy += from[1] + (to[1] - from[1]) * t;
        sz += from[2] + (to[2] - from[2]) * t;
        count++;
      }
      if (!count) continue;
      known.set(id, position.length / 3);
      position.push(x0 + (i + sx / count) * cell, y0 + (j + sy / count) * cell, z0 + (k + sz / count) * cell);
      near.push(here);
    }
    // faces round the edges that start in this block
    for (let k = 0; k < BLOCK; k++) for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) {
      const f = v[i + width * (j + width * k)]! < 0;
      const [gi, gj, gk] = [bx * BLOCK + i, by * BLOCK + j, bz * BLOCK + k];
      if (f !== v[i + 1 + width * (j + width * k)]! < 0) faces.push(f ? 1 : 0, key(gi, gj - 1, gk - 1), key(gi, gj, gk - 1), key(gi, gj, gk), key(gi, gj - 1, gk));
      if (f !== v[i + width * (j + 1 + width * k)]! < 0) faces.push(f ? 1 : 0, key(gi - 1, gj, gk - 1), key(gi - 1, gj, gk), key(gi, gj, gk), key(gi, gj, gk - 1));
      if (f !== v[i + width * (j + width * (k + 1))]! < 0) faces.push(f ? 1 : 0, key(gi - 1, gj - 1, gk), key(gi, gj - 1, gk), key(gi, gj, gk), key(gi - 1, gj, gk));
    }
  }

  const index: number[] = [];
  for (let i = 0; i < faces.length; i += 5) {
    const [a, b, c, d] = [1, 2, 3, 4].map((k) => known.get(faces[i + k]!));
    if (a === undefined || b === undefined || c === undefined || d === undefined) continue;
    if (faces[i]) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  }
  void nz;

  const count = position.length / 3;
  const normal = new Float32Array(position.length);
  const color = new Float32Array(position.length);
  const rgb: Rgb = [1, 1, 1];
  const h = cell * 0.6;
  for (let i = 0; i < count; i++) {
    const list = near[i]!;
    const [x, y, z] = [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!];
    let gx = field(list, x + h, y, z) - field(list, x - h, y, z);
    let gy = field(list, x, y + h, z) - field(list, x, y - h, z);
    let gz = field(list, x, y, z + h) - field(list, x, y, z - h);
    let l = Math.hypot(gx, gy, gz) || 1;
    [gx, gy, gz] = [gx / l, gy / l, gz / l];
    paintAt(list, x - gx * 0.004, y - gy * 0.004, z - gz * 0.004, rgb);
    // painters darken the folds and lighten what stands out
    const open = Math.min(1, Math.max(0, field(list, x + gx * 0.16, y + gy * 0.16, z + gz * 0.16) / 0.16));
    const fold = 0.42 + 0.58 * open;
    const stroke = 1 + 0.07 * wobble(x * 2.1, y * 2.1, z * 2.1) + 0.05 * gy;
    for (let k = 0; k < 3; k++) {
      // folds go warm: red loses least
      const f = k === 0 ? fold ** 0.75 : fold ** 1.15;
      color[i * 3 + k] = Math.min(1, rgb[k]! * f * stroke);
    }
    // paper is never quite smooth
    gx += 0.07 * wobble(x * 1.7 + 3, y * 1.9, z * 1.8);
    gy += 0.07 * wobble(x * 1.8, y * 1.7 + 5, z * 1.9);
    gz += 0.07 * wobble(x * 1.9, y * 1.8, z * 1.7 + 7);
    l = Math.hypot(gx, gy, gz) || 1;
    normal.set([gx / l, gy / l, gz / l], i * 3);
  }
  return { position: Float32Array.from(position), normal, color, index: Uint32Array.from(index) };
}
