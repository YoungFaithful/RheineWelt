// Pavements that run on (switch `realPavements`). The baked paving follows what the photo from the air shows, piece by piece: where
// two pieces meet, it springs sideways by a metre in a right angle, and at street corners it runs out into a pointed wedge with
// lawn up to the kerb. Nobody lays slabs like that. So the paving is read in rows across, along every kerb: where two sound stretches
// follow each other and what lies between them springs or bulges, the front and back edge go over from one to the other in a long
// easy bend; where the paving gives out round a corner it is led round at the kerb. A path or drive that joins, a house at the edge
// or the border of the tile keeps what is there. Pure.
import type { KerbLine } from '../../core/types';
import { RingIndex } from '../lines';
import type { Sheet } from './glb';
import { LEAST as PLOT_LEAST } from './plot-edge';

export const MENDED = /^(pave|verge|bank)_[a-z]+$/;
/** What is read besides: it ends the paving. */
export const READ = /^(pave|verge|bank|path|drive|road|gutter|kerb|tram|rail|ballast)/;

const enum Is {
  none = 0,
  paved = 1,
  verge = 2,
  bank = 3,
  /** Carriageway, gutter, kerb. */
  street = 4,
  /** Paths, drives, tracks. */
  other = 5,
}
const isOf = (kind: string): Is =>
  /_edge$/.test(kind) ? Is.none : kind.startsWith('pave_') ? Is.paved : kind.startsWith('verge_') ? Is.verge : kind.startsWith('bank_') ? Is.bank : /^(road|gutter|kerb)/.test(kind) ? Is.street : Is.other;

/** Along the kerb a row every so many metres. */
const STEP = 0.5;
/** Across, metres: from before the kerb to behind the deepest pavement. */
const [FROM, TO, FINE] = [-3, 9.6, 0.2];
/** The line the rows stand on is the kerb without its jags: evened over so many rows to both sides, three times. */
const EVEN = 5;
/** Edges that move less from row to row are sound. */
const CALM = 0.13;
/** A sound stretch is at least so many rows. */
const LEAST = 5;
/** What lies between two sound stretches is mended up to this length, metres. */
const BETWEEN = 14;
/** Smaller springs stay. */
const WORTH = 0.3;
/** Turning more than this between two sound stretches, it is a corner. */
const CORNER = 28;
/** Width of the baked slopes behind the paving. */
const SLOPE = 0.45;
/** Paving round a corner. */
const ROUND = { wide: 2.2, least: 1.25, longest: 14 };
/** A house stands at least so far behind paving that is moved. */
const HOUSE = 0.12;
/** A verge stays before a pavement that has this much room left behind it, metres. */
const VERGE_LEAVES = 1.2;
const CELL = 2;
const DEG = 180 / Math.PI;

interface Row {
  /** At the kerb, and the way across it to the paving. */
  x: number;
  z: number;
  nx: number;
  nz: number;
  s: number;
  /** Metres from the kerb line to where the street ends, to the front and to the back edge of the paving, to the end of the slope. */
  c: number;
  f: number;
  b: number;
  /** What lies behind: grass or paving slope, or nothing. */
  behind: Is;
  /** The paving can be read here: street, perhaps a verge, paving, and open ground behind. */
  good: boolean;
  why: string;
}

export interface Mended {
  what: 'edge led over' | 'corner led round' | 'ends at the plot';
  x: number;
  z: number;
  /** Most that an edge moved or the paving grew, metres. */
  by: number;
}
export interface Report {
  mended: Mended[];
  kept: { why: string; x: number; z: number; by: number }[];
}

type Corner = [x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, dirt: number, clear: number];
type Tri = [Corner, Corner, Corner];

/** All triangles, found by place. Kinds that are not mended are there to be read only. */
class Ground {
  readonly kinds: string[] = [];
  private is: Is[] = [];
  readonly tris: { kind: number; t: Tri }[] = [];
  /** Places of the corners alone, for the search. */
  private flat: number[] = [];
  private cells = new Map<number, number[]>();
  private dead = new Set<number>();

  add(sheet: Sheet, whole: boolean): void {
    let kind = this.kinds.indexOf(sheet.kind);
    if (kind < 0) {
      kind = this.kinds.push(sheet.kind) - 1;
      this.is.push(isOf(sheet.kind));
    }
    if (!this.is[kind]) return;
    const { position: P, normal: N, uv: U, uv1: V, index: I } = sheet;
    const corner = (i: number): Corner => whole
      ? [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!, N[i * 3]!, N[i * 3 + 1]!, N[i * 3 + 2]!, U[i * 2]!, U[i * 2 + 1]!, V[i * 2]!, V[i * 2 + 1]!]
      : [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!, 0, 1, 0, 0, 0, 0, 1];
    for (let k = 0; k < I.length; k += 3) this.put(kind, [corner(I[k]!), corner(I[k + 1]!), corner(I[k + 2]!)]);
  }

  kindNo(name: string): number {
    const k = this.kinds.indexOf(name);
    if (k >= 0) return k;
    this.is.push(isOf(name));
    return this.kinds.push(name) - 1;
  }

  put(kind: number, t: Tri): void {
    const n = this.tris.push({ kind, t }) - 1;
    this.flat.push(t[0][0], t[0][2], t[1][0], t[1][2], t[2][0], t[2][2]);
    const [x0, x1] = [Math.min(t[0][0], t[1][0], t[2][0]), Math.max(t[0][0], t[1][0], t[2][0])];
    const [z0, z1] = [Math.min(t[0][2], t[1][2], t[2][2]), Math.max(t[0][2], t[1][2], t[2][2])];
    for (let p = Math.floor(x0 / CELL); p <= Math.floor(x1 / CELL); p++) {
      for (let q = Math.floor(z0 / CELL); q <= Math.floor(z1 / CELL); q++) {
        const key = p * 100003 + q;
        const l = this.cells.get(key);
        if (l) l.push(n);
        else this.cells.set(key, [n]);
      }
    }
  }

  gone(n: number): boolean {
    return this.dead.has(n);
  }

  /** The strongest thing at a place: street over paths over paving over green. `only` one of them if given. */
  find(x: number, z: number, only?: Is): { is: Is; kind: number; at: Corner } | null {
    const n = this.top(x, z, only);
    if (n < 0) return null;
    const { kind, t: [a, b, c] } = this.tris[n]!;
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
    const w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
    return { is: this.is[kind]!, kind, at: a.map((v, i) => v * u + b[i]! * w + c[i]! * (1 - u - w)) as Corner };
  }

  whatAt(x: number, z: number): Is {
    const n = this.top(x, z);
    return n < 0 ? Is.none : this.is[this.tris[n]!.kind]!;
  }

  private top(x: number, z: number, only?: Is): number {
    let [best, high] = [-1, -1];
    const F = this.flat;
    const list = this.cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
    if (!list) return -1;
    for (const n of list) {
      const is = this.is[this.tris[n]!.kind]!;
      if (only !== undefined ? is !== only : rank(is) <= high) continue;
      const k = n * 6;
      const [cx, cz] = [F[k + 4]!, F[k + 5]!];
      const [ax, az, bx, bz, px, pz] = [F[k]! - cx, F[k + 1]! - cz, F[k + 2]! - cx, F[k + 3]! - cz, x - cx, z - cz];
      const d = bz * ax - bx * az;
      if (Math.abs(d) < 1e-9) continue;
      const u = (bz * px - bx * pz) / d;
      const w = (ax * pz - az * px) / d;
      if (u < -1e-4 || w < -1e-4 || u + w > 1.0001 || this.dead.has(n)) continue;
      if (only !== undefined) return n;
      [best, high] = [n, rank(is)];
    }
    return best;
  }

  /** Takes what is mended out of a convex outline. */
  clear(o: readonly (readonly [number, number])[]): void {
    const way = Math.sign(o.reduce((s, [x, z], i) => s + x * o[(i + 1) % o.length]![1] - o[(i + 1) % o.length]![0] * z, 0)) || 1;
    const [X, Z] = [o.map((p) => p[0]), o.map((p) => p[1])];
    const [x0, x1, z0, z1] = [Math.min(...X), Math.max(...X), Math.min(...Z), Math.max(...Z)];
    const near = new Set<number>();
    for (let p = Math.floor(x0 / CELL); p <= Math.floor(x1 / CELL); p++) for (let q = Math.floor(z0 / CELL); q <= Math.floor(z1 / CELL); q++) for (const n of this.cells.get(p * 100003 + q) ?? []) near.add(n);
    for (const n of near) {
      if (this.dead.has(n)) continue;
      const { kind, t } = this.tris[n]!;
      if (this.is[kind]! > Is.bank) continue;
      if (Math.max(t[0][0], t[1][0], t[2][0]) <= x0 || Math.min(t[0][0], t[1][0], t[2][0]) >= x1 || Math.max(t[0][2], t[1][2], t[2][2]) <= z0 || Math.min(t[0][2], t[1][2], t[2][2]) >= z1) continue;
      let inside: Corner[] = [...t];
      const outside: Corner[][] = [];
      for (let i = 0; i < o.length && inside.length; i++) {
        const [[ax, az], [bx, bz]] = [o[i]!, o[(i + 1) % o.length]!];
        const side = (p: Corner): number => ((bx - ax) * (p[2] - az) - (bz - az) * (p[0] - ax)) * way;
        const [keep, off]: [Corner[], Corner[]] = [[], []];
        inside.forEach((p, k) => {
          const q = inside[(k + 1) % inside.length]!;
          const [a, b] = [side(p), side(q)];
          (a >= 0 ? keep : off).push(p);
          if (a >= 0 !== b >= 0) {
            const f = a / (a - b);
            const m = p.map((v, c) => v + (q[c]! - v) * f) as Corner;
            keep.push(m);
            off.push(m);
          }
        });
        if (off.length > 2) outside.push(off);
        inside = keep;
      }
      if (inside.length < 3 || area(inside) < 1e-5) continue;
      this.dead.add(n);
      for (const p of outside) for (let k = 1; k + 1 < p.length; k++) if (area([p[0]!, p[k]!, p[k + 1]!]) > 1e-6) this.put(kind, [p[0]!, p[k]!, p[k + 1]!]);
    }
  }
}
const RANK = [0, 2, 1, 1, 4, 3];
const rank = (i: Is): number => RANK[i]!;
const area = (p: readonly Corner[]): number => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length]![2] - p[(i + 1) % p.length]![0] * a[2], 0)) / 2;

/** One row across, from the street over the kerb line to behind the paving. */
function row(g: Ground, x: number, z: number, nx: number, nz: number, s: number, off: number): Row {
  const is = (d: number): Is => g.whatAt(x + nx * d, z + nz * d);
  const r: Row = { x, z, nx, nz, s, c: 0, f: 0, b: 0, behind: Is.none, good: false, why: '' };
  /** Where one thing ends, to a centimetre. */
  const edge = (a: number, b: number, was: Is): number => {
    let [lo, hi] = [a, b];
    while (hi - lo > 0.008) {
      const m = (lo + hi) / 2;
      if (is(m) === was) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  };
  const runs: { is: Is; from: number; to: number }[] = [];
  // the street lies half a metre before the kerb, unless the evened line left it here
  for (let d = off < 0.25 && is(-0.5) === Is.street ? -0.5 : FROM; d <= TO; d += FINE) {
    const v = is(d);
    const last = runs[runs.length - 1];
    if (last?.is === v) last.to = d;
    else {
      const at = last ? edge(last.to, d, last.is) : d;
      if (last) last.to = at;
      runs.push({ is: v, from: at, to: d });
      // behind the paving and its slope nothing more is asked
      if (v === Is.none && runs.some((q) => q.is === Is.paved)) break;
    }
  }
  const solid = runs.filter((q) => q.to - q.from > 0.1 || q === runs[runs.length - 1]);
  let k = -1;
  solid.forEach((q, i) => {
    if (q.is === Is.street && i < solid.length - 1 && (k < 0 || Math.abs(q.to) < Math.abs(solid[k]!.to))) k = i;
  });
  if (k < 0) return { ...r, why: 'no street' };
  r.c = solid[k]!.to;
  if (r.c > 2.4) return { ...r, why: 'no kerb' };
  let next = solid[++k];
  r.f = r.b = r.c;
  if (next?.is === Is.verge) {
    r.f = r.b = next.to;
    next = solid[++k];
  }
  if (next?.is !== Is.paved) return { ...r, why: next?.is === Is.other ? 'path or drive' : 'no paving' };
  [r.f, r.b] = [r.f === r.c ? r.c : next.from, next.to];
  next = solid[++k];
  if (next?.is === Is.bank) {
    r.behind = Is.bank;
    next = solid[++k];
  }
  if (next && next.is !== Is.none) return { ...r, why: next.is === Is.other ? 'path or drive' : next.is === Is.street ? 'street behind' : 'more green behind' };
  if (!next) return { ...r, why: 'too deep' };
  r.good = true;
  return r;
}

interface Stretch {
  from: number;
  to: number;
}

export interface MendInput {
  sheets: readonly Sheet[];
  kerbs: readonly KerbLine[];
  buildings: readonly { ring: number[] }[];
  /** For each kerb how deep its pavement may be at each point (plot-edge.ts). */
  limits?: readonly (readonly number[] | null)[] | undefined;
}

export function mendRows({ sheets, kerbs, buildings, limits }: MendInput): { sheets: Sheet[]; touched: [number, number][][]; covered: (x: number, z: number) => boolean; report: Report } | null {
  const g = new Ground();
  for (const s of sheets) g.add(s, MENDED.test(s.kind));
  const houses = new RingIndex(buildings.map((b) => b.ring));
  const report: Report = { mended: [], kept: [] };
  const touched: [number, number][][] = [];
  kerbs.forEach((k, i) => k.behind === 'pavement' && along(k, limits?.[i] ?? null));
  if (!report.mended.length) return null;
  return { sheets: write(g), touched, covered: (x, z) => g.whatAt(x, z) !== Is.none, report };

  function along(k: KerbLine, most: readonly number[] | null): void {
    const at = [0];
    for (let i = 2; i < k.line.length; i += 2) at.push(at[at.length - 1]! + Math.hypot(k.line[i]! - k.line[i - 2]!, k.line[i + 1]! - k.line[i - 1]!));
    const long = at[at.length - 1]!;
    const n = Math.floor(long / STEP);
    if (n < 2 * LEAST) return;
    const point = (s: number): [number, number] => {
      const v = Math.min(long, Math.max(0, s));
      let [a, b] = [0, at.length - 1];
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (at[m]! <= v) a = m;
        else b = m;
      }
      const t = (v - at[a]!) / (at[b]! - at[a]! || 1);
      return [k.line[a * 2]! + (k.line[b * 2]! - k.line[a * 2]!) * t, k.line[a * 2 + 1]! + (k.line[b * 2 + 1]! - k.line[a * 2 + 1]!) * t];
    };
    let foot = Array.from({ length: n + 1 }, (_, i) => point((i * long) / n));
    for (let pass = 0; pass < 3; pass++) {
      foot = foot.map((_, i) => {
        const w = Math.min(EVEN, i, n - i);
        let [x, z] = [0, 0];
        for (let j = i - w; j <= i + w; j++) [x, z] = [x + foot[j]![0], z + foot[j]![1]];
        return [x / (2 * w + 1), z / (2 * w + 1)];
      });
    }
    const rows = foot.map(([x, z], i): Row => {
      const [[ax, az], [bx, bz]] = [foot[Math.max(0, i - 2)]!, foot[Math.min(n, i + 2)]!];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const [kx, kz] = point((i * long) / n);
      return row(g, x, z, -(bz - az) / l, (bx - ax) / l, (i * long) / n, Math.hypot(kx - x, kz - z));
    });
    // sound stretches: both edges calm from row to row
    const sound: Stretch[] = [];
    for (let i = 0; i <= n; i++) {
      const [r, q, last] = [rows[i]!, rows[i - 1], sound[sound.length - 1]];
      if (!r.good || r.b - r.f < 0.8) continue;
      if (q && last?.to === i - 1 && q.good && Math.abs(r.f - q.f) < CALM && Math.abs(r.b - q.b) < CALM) last.to = i;
      else sound.push({ from: i, to: i });
    }
    const steady = sound.filter((q) => q.to - q.from + 1 >= LEAST);
    for (let i = 1; i < steady.length; i++) join(rows, steady[i - 1]!, steady[i]!);
    if (most) endAtPlots(rows, rows.map((r) => {
      const i = Math.max(1, at.findIndex((v) => v >= r.s));
      return Math.max(most[i - 1]!, most[i]!);
    }));
  }

  /** What is paved beyond the border of the plots goes; verge that is left with no room for a pavement behind it becomes one. */
  function endAtPlots(old: readonly Row[], most: readonly number[]): void {
    // the bends made above are read again
    const rows = old.map((r, i) => (most[i]! < Infinity ? row(g, r.x, r.z, r.nx, r.nz, r.s, 0) : r));
    // the border as a calm line: the mean over two metres and a half
    const to = most.map((v, i) => {
      const near = most.slice(Math.max(0, i - 2), i + 3).filter((q) => q < Infinity);
      return v < Infinity ? near.reduce((n, q) => n + q, 0) / near.length : v;
    });
    const over = rows.map((r, i) => r.why !== 'no street' && r.why !== 'no kerb' && r.why !== 'path or drive' && r.why !== 'street behind' && r.b > to[i]! + WORTH);
    const paved = rows.map((r, i) => (r.b - r.f > 0.6 ? i : -1)).filter((i) => i >= 0);
    if (!paved.length) return;
    for (let from = 0; from < rows.length; from++) {
      if (!over[from]) continue;
      let end = from;
      while (over[end + 1]) end++;
      if (end - from + 1 >= LEAST) {
        const like = (i: number): Row => rows[paved.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a))]!;
        const made = rows.slice(from, end + 1).map((r, i): Row => {
          const b = Math.max(r.c + PLOT_LEAST, to[from + i]!);
          return { ...r, f: b - r.f >= VERGE_LEAVES ? r.f : r.c, b, behind: Is.bank };
        });
        lay(rows, from, made, [like(from), like(end)]);
        const mid = made[made.length >> 1]!;
        report.mended.push({ what: 'ends at the plot', x: mid.x + mid.nx * mid.b, z: mid.z + mid.nz * mid.b, by: rows[(from + end) >> 1]!.b - mid.b });
      }
      from = end;
    }
  }

  function join(rows: Row[], A: Stretch, B: Stretch): void {
    const [a, b] = [rows[A.to]!, rows[B.from]!];
    const gap = b.s - a.s;
    const m = rows[(A.to + B.from) >> 1]!;
    const spring = Math.max(Math.abs(a.b - b.b), Math.abs(a.f - b.f));
    const between = rows.slice(A.to + 1, B.from);
    // a row that cannot be read tells nothing, unless there is no paving in it
    const bulge = Math.max(0, ...between.filter((r) => r.good || r.why === 'no paving').map((r) => Math.max(Math.abs(r.b - (a.b + b.b) / 2), Math.abs(r.f - (a.f + b.f) / 2))));
    const turn = Math.abs(Math.atan2(a.nx * b.nz - a.nz * b.nx, a.nx * b.nx + a.nz * b.nz)) * DEG;
    const by = Math.max(spring, bulge);
    if (by < WORTH) return;
    const keep = (why: string): void => void report.kept.push({ why, x: m.x + m.nx * 2, z: m.z + m.nz * 2, by });
    if (turn > CORNER) return corner(rows, A, B, keep);
    if (gap > BETWEEN) return keep('long gap');
    const real = between.find((r) => r.why === 'path or drive' || r.why === 'street behind');
    if (real) return keep(real.why);
    // a bed or a strip of lawn that begins has a straight end across the paving: that is how it is built
    if (a.f - a.c < 0.05 !== b.f - b.c < 0.05 && Math.abs(a.b - b.b) < WORTH) return keep('verge begins');
    lead(rows, A, B, spring, by, keep);
  }

  /** Front and back edge go over from the stretch before to the stretch behind. */
  function lead(rows: Row[], A: Stretch, B: Stretch, spring: number, by: number, keep: (why: string) => void): void {
    const [a, b] = [rows[A.to]!, rows[B.from]!];
    // half of each stretch at most: its other half may be needed at its other end
    const want = Math.min(7, Math.max(1, spring * 2));
    const [ia, ib] = [Math.max(Math.ceil((A.from + A.to) / 2), A.to - Math.ceil(want / STEP)), Math.min(Math.floor((B.from + B.to) / 2), B.from + Math.ceil(want / STEP))];
    const [r0, r1] = [rows[ia]!, rows[ib]!];
    const whole = r1.s - r0.s;
    if (whole < spring * 1.7) return keep('no room');
    const used = rows.slice(ia, ib + 1);
    // the course of the edges beyond the sound part goes on as it came
    const goOn = (r: Row, edge: 'f' | 'b'): [number, number] => {
      if (r.s <= a.s) return [r[edge], NaN];
      if (r.s >= b.s) return [NaN, r[edge]];
      return [NaN, NaN];
    };
    const mix = (r: Row, edge: 'f' | 'b'): number => {
      const t = (r.s - r0.s) / whole;
      const w = t * t * (3 - 2 * t);
      const [before, behind] = goOn(r, edge);
      const d = b[edge] - a[edge];
      if (!Number.isNaN(before)) return before + d * w;
      if (!Number.isNaN(behind)) return behind - d * (1 - w);
      return a[edge] + d * w;
    };
    const made = used.map((r): Row => {
      const c = r.why === 'no street' || r.why === 'no kerb' ? a.c + ((b.c - a.c) * (r.s - a.s)) / (b.s - a.s) : r.c;
      const bare = a.f - a.c < 0.05 && b.f - b.c < 0.05;
      const f = bare ? c : Math.max(c, mix(r, 'f'));
      return { ...r, c, f, b: Math.max(f + 0.6, mix(r, 'b')), behind: r.s < m0(a, b) ? a.behind : b.behind };
    });
    if (made.some((r) => [HOUSE, SLOPE * 0.6].some((d) => houses.has(r.x + r.nx * (r.b + d), r.z + r.nz * (r.b + d))) || houses.has(r.x + r.nx * r.b * 0.7, r.z + r.nz * r.b * 0.7))) return keep('house in the way');
    // paving that reaches a house stays there
    if (used.some((r, i) => r.b > made[i]!.b + 0.15 && houses.has(r.x + r.nx * (r.b + 0.5), r.z + r.nz * (r.b + 0.5)))) return keep('paved up to a house');
    lay(rows, ia, made, [a, b]);
    const mid = made[made.length >> 1]!;
    report.mended.push({ what: 'edge led over', x: mid.x + mid.nx * mid.b, z: mid.z + mid.nz * mid.b, by });
  }

  /** Paving that gives out round a corner is led round at the kerb. */
  function corner(rows: Row[], A: Stretch, B: Stretch, keep: (why: string) => void): void {
    const [a, b] = [rows[A.to]!, rows[B.from]!];
    if (b.s - a.s > ROUND.longest) return keep('wide corner');
    const between = rows.slice(A.to, B.from + 1);
    if (between.some((r) => r.why === 'path or drive' || r.why === 'street behind')) return keep('path at the corner');
    if (between.some((r) => r.why === 'no street' || r.why === 'no kerb')) return keep('no kerb at the corner');
    const least = Math.min(...between.map((r) => r.b - r.c));
    // as wide as the narrower pavement; where the corner is tight, not beyond its middle
    const turn = Math.abs(Math.atan2(a.nx * b.nz - a.nz * b.nx, a.nx * b.nx + a.nz * b.nz));
    const radius = (b.s - a.s) / Math.max(0.2, turn);
    const wide = Math.min(ROUND.wide, a.b - a.f, b.b - b.f, radius * 0.85);
    if (least > wide * 0.75) return keep('paved already');
    if (wide < ROUND.least) return keep('tight corner');
    const first = rows.findIndex((r, i) => i >= A.to && r.b - r.c < wide - 0.02);
    let last = B.from;
    while (last > first && rows[last]!.b - rows[last]!.c >= wide - 0.02) last--;
    const [ia, ib] = [Math.max(0, first - 1), Math.min(rows.length - 1, last + 1)];
    if (first < 0 || ib - ia < 2) return keep('nothing to lead round');
    // a verge that reaches into the corner ends where the paving begins
    const made = rows.slice(ia, ib + 1).filter((r) => r.f - r.c < 0.05 || r.b - r.f < 0.05).map((r): Row => ({ ...r, f: r.c, b: Math.max(r.c + wide, r.b), behind: Is.bank }));
    if (made.length < 3 || made.some((r, i) => i && r.s - made[i - 1]!.s > STEP * 1.5)) return keep('verge in the corner');
    if (made.some((r) => [HOUSE, SLOPE * 0.6].some((d) => houses.has(r.x + r.nx * (r.b + d), r.z + r.nz * (r.b + d))) || houses.has(r.x + r.nx * r.b * 0.5, r.z + r.nz * r.b * 0.5))) return keep('house in the way');
    lay(rows, rows.findIndex((r) => r.s === made[0]!.s), made, [a, b]);
    const mid = made[made.length >> 1]!;
    report.mended.push({ what: 'corner led round', x: mid.x + mid.nx * wide, z: mid.z + mid.nz * wide, by: wide - Math.max(0, least) });
  }

  /** Takes out what lies between the first and the last row and lays verge, paving and slope anew. */
  function lay(rows: Row[], from: number, made: Row[], sound: readonly [Row, Row]): void {
    const old = rows.slice(from, from + made.length);
    const place = (r: Row, d: number): [number, number] => [r.x + r.nx * d, r.z + r.nz * d];
    // what the new corners look like is asked before anything is taken away
    const like = (o: Row, what: Is, t: number): Corner | null => {
      const [lo, hi] = what === Is.verge ? [o.c, o.f] : what === Is.paved ? [o.f, o.b] : [o.b, o.b + SLOPE];
      if (hi - lo < 0.05) return null;
      const d = lo + 0.02 + (hi - lo - 0.04) * t;
      return g.find(...place(o, d), what)?.at ?? null;
    };
    const kindAt = (what: Is, prefer: readonly Row[]): number => {
      for (const o of prefer) {
        const [lo, hi] = what === Is.verge ? [o.c, o.f] : what === Is.paved ? [o.f, o.b] : [o.b, o.b + SLOPE];
        const hit = hi - lo > 0.05 ? g.find(...place(o, (lo + hi) / 2), what) : null;
        if (hit) return hit.kind;
      }
      return g.kindNo(what === Is.verge ? 'verge_grass' : what === Is.paved ? 'pave_slabs' : 'bank_grass');
    };
    const [before, behind] = sound;
    const bands = ([[Is.verge, 'c', 'f'], [Is.paved, 'f', 'b'], [Is.bank, 'b', 'b']] as const).map(([what, lo, hi]) => {
      const across = Math.max(1, ...made.map((r) => Math.ceil(((what === Is.bank ? SLOPE : r[hi] - r[lo]) || 0) / 0.9)));
      const lines = made.map((r, i) => {
        const o = old[i]!;
        const w = (r.s - made[0]!.s) / (made[made.length - 1]!.s - made[0]!.s || 1);
        return Array.from({ length: across + 1 }, (_, j): Corner => {
          const t = j / across;
          const d = what === Is.bank ? r.b + SLOPE * t : r[lo] + (r[hi] - r[lo]) * t;
          const [x, z] = place(r, d);
          // the height that is there already, else that of the sound rows beside it
          const here = g.find(x, z, what)?.at ?? g.find(x, z, Is.paved)?.at ?? g.find(x, z, Is.verge)?.at;
          const [p, q] = [like(before, what, t), like(behind, what, t)];
          const near = like(o, what, t) ?? (p && q ? (p.map((v, c) => v + (q[c]! - v) * w) as Corner) : p ?? q);
          const edge = g.find(...place(r, r.b - 0.02), Is.paved)?.at;
          const kerb = g.find(...place(r, r.c - 0.03), Is.street)?.at;
          const base = near ?? edge ?? kerb;
          let y = here?.[1] ?? near?.[1] ?? edge?.[1] ?? kerb?.[1] ?? 0;
          if (what === Is.bank) y = NaN; // hung on the back edge below
          const n = base ?? [0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
          // the dirt of the sound pavement: at the old corners it was dark
          const dirt = p && q ? p[8] + (q[8] - p[8]) * w : (p ?? q ?? near ?? here)?.[8] ?? 0;
          return [x, y, z, n[3]!, n[4]! || 1, n[5]!, x, z, what === Is.bank ? (t ? 0 : 0.2) : dirt, 1];
        });
      });
      return { what, lines };
    });
    // heights without steps between the rows
    for (const { lines } of bands) smooth(lines);
    const paved = bands[1]!.lines;
    bands[2]!.lines.forEach((l, i) => {
      const [edge, inner] = [paved[i]![paved[i]!.length - 1]!, paved[i]!];
      const o = old[i]!;
      const foot = o.behind === Is.bank && Math.abs(o.b - made[i]!.b) < 0.5 ? g.find(...place(o, o.b + SLOPE - 0.03), Is.bank)?.at : null;
      const drop = foot && inner.length ? Math.max(0.02, Math.min(0.4, (g.find(...place(o, o.b - 0.02), Is.paved)?.at[1] ?? edge[1]) - foot[1])) : 0.09;
      l.forEach((p, j) => (p[1] = edge[1] - (drop * j) / (l.length - 1)));
    });
    const kinds = [kindAt(Is.verge, [before, behind, ...old]), kindAt(Is.paved, [before, behind, ...old]), kindAt(Is.bank, [before, behind, ...old])];
    for (let i = 1; i < made.length; i++) {
      const [p, q, op, oq] = [made[i - 1]!, made[i]!, old[i - 1]!, old[i]!];
      // old paving may spring between the rows
      const was = Math.max(before.b, behind.b, op.b, oq.b, old[i - 2]?.b ?? 0, old[i + 1]?.b ?? 0);
      const deep = Math.max(p.b, q.b, was) + SLOPE + 0.12;
      const quad = [place(p, p.c - 0.06), place(q, q.c - 0.06), place(q, deep), place(p, deep)];
      g.clear(quad);
      touched.push(quad);
    }
    bands.forEach(({ lines }, k) => {
      for (let i = 1; i < lines.length; i++) {
        const [p, q] = [lines[i - 1]!, lines[i]!];
        for (let j = 1; j < p.length; j++) {
          // seen from above the corners go round as the baked ones do
          for (const t of [[p[j - 1]!, p[j]!, q[j]!], [p[j - 1]!, q[j]!, q[j - 1]!]] as Tri[]) {
            if (area(t) < 1e-5) continue;
            const up = (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[2][0] - t[0][0]) * (t[1][2] - t[0][2]);
            g.put(kinds[k]!, up > 0 ? [t[0], t[2], t[1]] : t);
          }
        }
      }
    });
  }
}
const m0 = (a: Row, b: Row): number => (a.s + b.s) / 2;

/** Heights along the rows, evened over three of them; the first and the last stay. */
function smooth(lines: Corner[][]): void {
  for (let pass = 0; pass < 3; pass++) {
    const y = lines.map((l) => l.map((p) => p[1]));
    for (let i = 1; i < lines.length - 1; i++) lines[i]!.forEach((p, j) => (p[1] = (y[i - 1]![j]! + 2 * y[i]![j]! + y[i + 1]![j]!) / 4));
  }
}

/** What is left and what is new, a mesh for each kind. */
function write(g: Ground): Sheet[] {
  const by = new Map<string, Tri[]>();
  g.tris.forEach(({ kind, t }, n) => {
    const name = g.kinds[kind]!;
    if (g.gone(n) || !MENDED.test(name)) return;
    const l = by.get(name);
    if (l) l.push(t);
    else by.set(name, [t]);
  });
  return [...by].map(([kind, tris]): Sheet => {
    const known = new Map<string, number>();
    const [position, normal, uv, uv1, index]: number[][] = [[], [], [], [], []];
    for (const t of tris) {
      for (const p of t) {
        const key = `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)},${Math.round(p[2] * 1000)},${Math.round(p[6] * 100)},${Math.round(p[7] * 100)}`;
        let i = known.get(key);
        if (i === undefined) {
          i = position!.length / 3;
          known.set(key, i);
          position!.push(p[0], p[1], p[2]);
          normal!.push(p[3], p[4], p[5]);
          uv!.push(p[6], p[7]);
          uv1!.push(p[8], p[9]);
        }
        index!.push(i);
      }
    }
    return { kind, position: Float32Array.from(position!), normal: Float32Array.from(normal!), uv: Float32Array.from(uv!), uv1: Float32Array.from(uv1!), index: Uint32Array.from(index!) };
  });
}
