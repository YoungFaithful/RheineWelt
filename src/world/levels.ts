// Level streets (switch `levelStreets`). The terrain grid of 2 m carries the noise of the survey, and roads, kerbs and
// pavements were laid on it: they ripple. Here the ground of every street is put on the plane that fits the street round it
// (some 25 m along it), so that small bumps go and real slopes stay; behind a kerb it rises evenly, so that the pavement falls
// towards the gutter by 2 %; beyond its back edge it runs out into the old ground. The same numbers go into the picture, the
// solid ground, the raised pavements and the plan of the street kit. Pure; needs nothing but the tile itself: at the border of a
// tile the old ground stays, because there two tiles must agree.
import type { KerbLine, RoadLine } from '../core/types';

const STEP = 2;
/** Width of the bell that weighs the ground round a point, and how far it is asked, metres. */
const BELL = 8;
const REACH = 18;
/** A difference up to the first is noise and goes; from the second on it is a ramp, a dam or an underpass and stays. */
const NOISE = 0.2;
const SHAPE = 0.45;
/** From the edge of the tile, metres: nothing changes, all changes. */
const RIM = [2, 12] as const;
const ON_WHEELS = /^(primary|secondary|tertiary|unclassified|residential|living_street|service)/;

export interface LevelsInput {
  x0: number;
  z0: number;
  size: number;
  /** As in height.bin. */
  heights: Float32Array;
  roads: readonly RoadLine[];
  kerbs: readonly KerbLine[];
}
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Side {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  l: number;
  d0: number;
  d1: number;
}

export class Levels {
  /** The new ground. */
  readonly heights: Float32Array;
  /** Metres by which the ground was moved at most, and at how many corners of the grid. */
  readonly stats = { most: 0, moved: 0, mean: 0 };
  /** What the plane changes, without the rise behind kerbs. */
  private plane: Float32Array;
  private n: number;
  private sides = new Map<number, Side[]>();

  constructor(private q: LevelsInput) {
    const { x0, z0, size, heights } = q;
    const n = (this.n = size / STEP + 1);
    this.plane = new Float32Array(n * n);
    this.heights = heights.slice();
    for (const k of q.kerbs) {
      if (k.behind !== 'pavement') continue;
      for (let i = 0; i * 2 + 3 < k.line.length; i++) {
        const [ax, az, bx, bz] = [k.line[i * 2]!, k.line[i * 2 + 1]!, k.line[i * 2 + 2]!, k.line[i * 2 + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        if (l < 0.01) continue;
        const s: Side = { ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, l, d0: k.depth[i]!, d1: k.depth[i + 1]! };
        for (let a = Math.floor((Math.min(ax, bx) - 11) / 8); a <= Math.floor((Math.max(ax, bx) + 11) / 8); a++) {
          for (let b = Math.floor((Math.min(az, bz) - 11) / 8); b <= Math.floor((Math.max(az, bz) + 11) / 8); b++) {
            const key = a * 100003 + b;
            const list = this.sides.get(key);
            if (list) list.push(s);
            else this.sides.set(key, [s]);
          }
        }
      }
    }
    const street = this.street();
    this.fit(street);
    let sum = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const o = j * n + i;
        const by = this.plane[o]! + this.rise(x0 + i * STEP, z0 + j * STEP);
        if (Math.abs(by) < 1e-4) continue;
        this.heights[o] = heights[o]! + by;
        this.stats.most = Math.max(this.stats.most, Math.abs(by));
        this.stats.moved++;
        sum += Math.abs(by);
      }
    }
    this.stats.mean = this.stats.moved ? sum / this.stats.moved : 0;
  }

  /** Corners of the grid on carriageways and pavements. */
  private street(): Uint8Array {
    const { q, n } = this;
    const out = new Uint8Array(n * n);
    const mark = (ax: number, az: number, bx: number, bz: number, r: number, value: number): void => {
      const [dx, dz] = [bx - ax, bz - az];
      const [i0, i1] = [Math.max(0, Math.ceil((Math.min(ax, bx) - r - q.x0) / STEP)), Math.min(n - 1, Math.floor((Math.max(ax, bx) + r - q.x0) / STEP))];
      const [j0, j1] = [Math.max(0, Math.ceil((Math.min(az, bz) - r - q.z0) / STEP)), Math.min(n - 1, Math.floor((Math.max(az, bz) + r - q.z0) / STEP))];
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const [x, z] = [q.x0 + i * STEP, q.z0 + j * STEP];
          const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          if ((ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2 <= r * r) out[j * n + i] = value;
        }
      }
    };
    const each = (r: RoadLine, by: number, value: number): void => {
      for (let i = 0; i + 3 < r.line.length; i += 2) mark(r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!, by, value);
    };
    for (const r of q.roads) if (ON_WHEELS.test(r.class) && !r.bridge && !r.tunnel) each(r, (r.width ?? 5) / 2 + 0.8, 1);
    for (const k of q.kerbs) {
      for (let i = 0; i * 2 + 3 < k.line.length; i++) {
        // the pavement, from its middle
        const [ax, az, bx, bz] = [k.line[i * 2]!, k.line[i * 2 + 1]!, k.line[i * 2 + 2]!, k.line[i * 2 + 3]!];
        const l = Math.hypot(bx - ax, bz - az) || 1;
        const half = Math.min(4, Math.max(k.depth[i]!, 0.6)) / 2;
        const [ox, oz] = [(-(bz - az) / l) * half, ((bx - ax) / l) * half];
        mark(ax + ox, az + oz, bx + ox, bz + oz, half + 0.6, 1);
      }
    }
    // bridges and tunnels were set by hand: nothing moves at their ends
    for (const r of q.roads) if (r.bridge || r.tunnel) each(r, (r.width ?? 5) / 2 + 12, 0);
    return out;
  }

  /** The plane that fits the street round every corner of it best, by weighed least squares. */
  private fit(street: Uint8Array): void {
    const { q, n, plane } = this;
    const R = REACH / STEP;
    const bell = Array.from({ length: 2 * R + 1 }, (_, d) => Math.exp(-(((d - R) * STEP) ** 2) / (2 * BELL * BELL)));
    const [flat, ramp, bowl] = [bell, bell.map((w, d) => w * (d - R)), bell.map((w, d) => w * (d - R) ** 2)];
    // all sums over the square are made row by row first, then column by column
    const middle = q.heights[(n * n - 1) / 2]!;
    const on = Float64Array.from(street);
    const high = Float64Array.from(q.heights, (h, k) => (street[k] ? h - middle : 0));
    const along = (from: Float64Array, bells: readonly number[], step: number, where: Uint8Array | null): Float64Array => {
      const out = new Float64Array(n * n);
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const o = j * n + i;
          if (where && !where[o]) continue;
          const at = step === 1 ? i : j;
          let sum = 0;
          for (let d = Math.max(-R, -at); d <= Math.min(R, n - 1 - at); d++) sum += from[o + d * step]! * bells[d + R]!;
          out[o] = sum;
        }
      }
      return out;
    };
    const [m0, m1, m2, h0, h1] = [along(on, flat, 1, null), along(on, ramp, 1, null), along(on, bowl, 1, null), along(high, flat, 1, null), along(high, ramp, 1, null)];
    const down = (from: Float64Array, bells: readonly number[]): Float64Array => along(from, bells, n, street);
    const S = { s: down(m0, flat), x: down(m1, flat), z: down(m0, ramp), xx: down(m2, flat), zz: down(m0, bowl), xz: down(m1, ramp), h: down(h0, flat), hx: down(h1, flat), hz: down(h0, ramp) };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const o = j * n + i;
        if (!street[o]) continue;
        const rim = smooth(RIM[0], RIM[1], Math.min(i, j, n - 1 - i, n - 1 - j) * STEP);
        if (!rim) continue;
        const [s, sx, sz, sxx, szz, sxz, sh, shx, shz] = [S.s[o]!, S.x[o]!, S.z[o]!, S.xx[o]!, S.zz[o]!, S.xz[o]!, S.h[o]!, S.hx[o]!, S.hz[o]!];
        // a pinch of flatness keeps thin pieces of street from tipping over
        const [mx, mz, mh] = [sx / s, sz / s, sh / s];
        const [vxx, vzz, vxz] = [sxx / s - mx * mx + 0.4, szz / s - mz * mz + 0.4, sxz / s - mx * mz];
        const [chx, chz] = [shx / s - mx * mh, shz / s - mz * mh];
        const det = vxx * vzz - vxz * vxz;
        const by = middle + mh - ((chx * vzz - chz * vxz) / det) * mx - ((chz * vxx - chx * vxz) / det) * mz - q.heights[o]!;
        plane[o] = by * (1 - smooth(NOISE, SHAPE, Math.abs(by))) * rim;
      }
    }
    // beside the street half of it, then none: a slope of two to four metres
    const own = plane.slice();
    for (let j = 1; j < n - 1; j++) {
      for (let i = 1; i < n - 1; i++) {
        const o = j * n + i;
        if (street[o]) continue;
        let [sum, count] = [0, 0];
        for (const k of [o - 1, o + 1, o - n, o + n, o - n - 1, o - n + 1, o + n - 1, o + n + 1]) if (street[k]) [sum, count] = [sum + own[k]!, count + 1];
        if (count) plane[o] = (sum / count) * 0.5;
      }
    }
  }

  /** Metres behind the nearest kerb (below 0: in front) and how deep the pavement is there. */
  private behind(x: number, z: number): { d: number; deep: number } | null {
    let best = 121;
    let out: { d: number; deep: number } | null = null;
    for (const s of this.sides.get(Math.floor(x / 8) * 100003 + Math.floor(z / 8)) ?? []) {
      const [dx, dz] = [x - s.ax, z - s.az];
      const t = Math.min(s.l, Math.max(0, dx * s.ux + dz * s.uz));
      const [px, pz] = [dx - s.ux * t, dz - s.uz * t];
      const d2 = px * px + pz * pz;
      if (d2 >= best) continue;
      best = d2;
      out = { d: Math.sqrt(d2) * (px * -s.uz + pz * s.ux >= 0 ? 1 : -1), deep: s.d0 + (s.d1 - s.d0) * (t / s.l) };
    }
    return out;
  }

  /** Rise of the ground behind a kerb. The baked pavement lies 12 cm above it at the kerb and less behind: together they fall by 2 %. */
  private rise(x: number, z: number): number {
    const k = this.behind(x, z);
    if (!k || k.d <= 0 || k.deep < 0.5) return 0;
    const d = Math.min(k.d, k.deep);
    const rim = smooth(RIM[0], RIM[1], Math.min(x - this.q.x0, z - this.q.z0, this.q.x0 + this.q.size - x, this.q.z0 + this.q.size - z));
    return Math.min(0.045 * d, 0.075 + 0.02 * d) * smooth(3, 0, k.d - k.deep) * rim;
  }

  private at(grid: Float32Array, x: number, z: number): number {
    const { n, q } = this;
    const [gx, gz] = [(x - q.x0) / STEP, (z - q.z0) / STEP];
    const [i, j] = [Math.min(n - 2, Math.max(0, Math.floor(gx))), Math.min(n - 2, Math.max(0, Math.floor(gz)))];
    const [a, b] = [Math.min(1, Math.max(0, gx - i)), Math.min(1, Math.max(0, gz - j))];
    const o = j * n + i;
    // the diagonal of the ground (docs/contracts/world.md)
    return a + b <= 1 ? grid[o]! * (1 - a - b) + grid[o + 1]! * a + grid[o + n]! * b : grid[o + n + 1]! * (a + b - 1) + grid[o + 1]! * (1 - b) + grid[o + n]! * (1 - a);
  }

  /** Metres by which paving and carriageway go up at a point: the exact rise, not that of the grid. */
  readonly paving = (x: number, z: number): number => this.at(this.plane, x, z) + this.rise(x, z);
  /** … and what lies on the open ground. */
  readonly open = (x: number, z: number): number => this.at(this.heights, x, z) - this.at(this.q.heights, x, z);
  /** Height of the gutter line, without the rise behind the kerb: for the stones of the kerb. */
  readonly gutter = (x: number, z: number): number => this.at(this.q.heights, x, z) + this.at(this.plane, x, z);

  /** Moves the solid pavements ([x, y, z, …]) with the ground. */
  lift(vertices: Float32Array): Float32Array {
    const out = vertices.slice();
    for (let k = 0; k < out.length; k += 3) out[k + 1] = out[k + 1]! + this.paving(out[k]!, out[k + 2]!);
    return out;
  }
}
