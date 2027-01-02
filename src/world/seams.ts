// Tidy seams where the paving of the streets ends (switch `cleanGround`): an edging stone flush with the paving and a worn
// strip of earth beside it that thins out into the green, and a frayed fringe where the slopes behind the pavements run out
// into the open ground. Where the ground beside a pavement is paved too (yards, drives), a row of border stones is the seam and
// the yard's paving goes up to it. Worked out from the outlines of what `roads.glb` holds and drawn with the kinds and materials the
// streets have already (streets.ts): nothing new for the graphics card but some triangles. Only for the eye, not for physics.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import { DRIVE_KINDS, drivePattern, driveRows } from './drives/mesh';
import type { Drive } from './drives/plan';
import type { LaidAt } from './ground-picture';
import { pushTo } from './lines';
import { LyingOn } from './lying-on';
import { atOnce, breathe, paced, type Rest, type Steps } from './tiles/pace';

/** What lies at a spot, as far as seams care. */
const enum Lies {
  nothing = 0,
  hard = 1,
  green = 2,
  /** Lanes, gutters, kerbs, tracks: they have an edge of their own. */
  own = 3,
}
const HARD = /^(pave_|guide_|drive_(asphalt|concrete|paving|sett)|path_(paving|asphalt|concrete|sett))/;
/** Streets in a town: where one ends without a kerb, an edging row holds its asphalt. */
const STREET = /^road_(asphalt|asphalt_quiet|paving|concrete|sett)$/;
const lies = (kind: string): Lies => (HARD.test(kind) ? Lies.hard : /^(verge|bank)_/.test(kind) ? Lies.green : Lies.own);

const CELL = 0.25;
/** Width of the edging stone, of the worn strip beside it and of the fringe on open ground, metres. */
const STONE = 0.09;
const WORN = 0.3;
const FRINGE = 0.6;
/** Border stones between a pavement and a yard: wider, and proud of the slabs, which rise towards the kerb. */
const BORDER = { wide: 0.16, up: 0.016 };
/** How far the paving of a yard reaches up to the pavement: over the baked slope. */
const UP = 0.5;
/** Width of the baked slopes behind pavements (tools/bake/roads_geom.py). */
const SLOPE = 0.45;

type Point = [x: number, y: number, z: number];
interface Line {
  points: Point[];
  closed: boolean;
}
export interface Surface {
  geometry: THREE.BufferGeometry;
  kind: string;
}
type HeightAt = (x: number, z: number) => number | null;

/** Which surface covers a spot, painted into cells of 25 cm. */
class Cover {
  private n: number;
  private cells: Uint8Array;
  constructor(private x0: number, private z0: number, size: number) {
    this.n = Math.ceil(size / CELL);
    this.cells = new Uint8Array(this.n * this.n);
  }

  *paint(g: THREE.BufferGeometry, what: Lies): Steps<void> {
    const [P, I] = [g.getAttribute('position'), g.index!];
    const { n, cells } = this;
    for (let k = 0; k < I.count; k += 3) {
      if (k % 3000 === 2997) yield;
      const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
      const [ax, az, bx, bz, cx, cz] = [P.getX(a) - this.x0, P.getZ(a) - this.z0, P.getX(b) - this.x0, P.getZ(b) - this.z0, P.getX(c) - this.x0, P.getZ(c) - this.z0];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const i1 = Math.min(n - 1, Math.floor(Math.max(ax, bx, cx) / CELL));
      const j1 = Math.min(n - 1, Math.floor(Math.max(az, bz, cz) / CELL));
      for (let j = Math.max(0, Math.floor(Math.min(az, bz, cz) / CELL)); j <= j1; j++) {
        for (let i = Math.max(0, Math.floor(Math.min(ax, bx, cx) / CELL)); i <= i1; i++) {
          const [x, z] = [(i + 0.5) * CELL, (j + 0.5) * CELL];
          const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
          const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
          if (u < 0 || w < 0 || u + w > 1) continue;
          if (cells[j * n + i]! < what) cells[j * n + i] = what;
        }
      }
    }
  }

  /** Beyond the tile: `own`, so that its border gets no seam. */
  at(x: number, z: number): Lies {
    const [i, j] = [Math.floor((x - this.x0) / CELL), Math.floor((z - this.z0) / CELL)];
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? Lies.own : (this.cells[j * this.n + i] as Lies);
  }
}

/** The outlines of surfaces: sides that belong to one triangle only, joined to lines. The surface lies to the left. */
export const outlines = (geometries: readonly THREE.BufferGeometry[]): Line[] => atOnce(outlining(geometries));

/** Corners are told apart by numbers: a tile has hundreds of thousands of sides, and a name for each was most of the work. */
function* outlining(geometries: readonly THREE.BufferGeometry[]): Steps<Line[]> {
  let triangles = 0;
  for (const g of geometries) triangles += g.index!.count / 3;
  /** The corners of all triangles in turn, each triangle one way round as seen from above: place and number. */
  const [at, name] = [new Float64Array(triangles * 9), new Uint32Array(triangles * 3)];
  const numbers = new Map<number, number>();
  const numberOf = (x: number, z: number): number => {
    const spot = Math.round(x * 50) * 0x4000000 + Math.round(z * 50);
    let n = numbers.get(spot);
    if (n === undefined) numbers.set(spot, (n = numbers.size));
    return n;
  };
  const after = (c: number): number => (c % 3 === 2 ? c - 2 : c + 1);
  /** From one corner to another → the place in `at` where that side begins. */
  const sides = new Map<number, number>();
  const sideOf = (from: number, to: number): number => from * 0x4000000 + to;
  let t = 0;
  for (const g of geometries) {
    const [P, I] = [g.getAttribute('position'), g.index!];
    for (let k = 0; k < I.count; k += 3, t += 3) {
      if (k % 3000 === 2997) yield;
      const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
      const area = (P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getX(c) - P.getX(a)) * (P.getZ(b) - P.getZ(a));
      const turned = area > 0;
      for (let q = 0; q < 3; q++) {
        const v = q === 1 ? b : (q === 0) === turned ? c : a;
        const o = (t + q) * 3;
        at[o] = P.getX(v);
        at[o + 1] = P.getY(v);
        at[o + 2] = P.getZ(v);
        name[t + q] = numberOf(at[o]!, at[o + 2]!);
      }
      for (let q = t; q < t + 3; q++) {
        const [from, to] = [name[q]!, name[after(q)]!];
        if (from !== to && !sides.delete(sideOf(to, from))) sides.set(sideOf(from, to), q);
      }
    }
    yield;
  }
  const next = new Map<number, number[]>();
  const ends = new Set<number>();
  for (const [s, q] of sides) {
    pushTo(next, name[q]!, s);
    ends.add(name[after(q)]!);
  }
  yield;
  const point = (q: number): Point => [at[q * 3]!, at[q * 3 + 1]!, at[q * 3 + 2]!];
  const out: Line[] = [];
  const walk = (start: number): void => {
    let q = sides.get(start);
    if (q === undefined) return;
    const first = name[q]!;
    const points: Point[] = [point(q)];
    let s: number | undefined = start;
    while (q !== undefined) {
      sides.delete(s!);
      const to = after(q);
      points.push(point(to));
      if (name[to] === first) break;
      s = next.get(name[to]!)?.find((n) => sides.has(n));
      q = s === undefined ? undefined : sides.get(s);
    }
    const [a, b] = [points[0]!, points[points.length - 1]!];
    const closed = numberOf(a[0], a[2]) === numberOf(b[0], b[2]) && points.length > 3;
    if (closed) points.pop();
    out.push({ points, closed });
  };
  for (const [from, list] of next) {
    if (!ends.has(from)) for (const s of list) walk(s); // open lines from their start
    if (out.length % 50 === 49) yield;
  }
  for (const s of [...sides.keys()]) {
    walk(s);
    if (out.length % 50 === 49) yield;
  }
  return out;
}

const STEP = 0.4;
/** Points at most STEP apart, tiny steps of the outline left out. */
function even(line: Line): Point[] {
  const out: Point[] = [];
  const n = line.points.length;
  for (let i = 0; i < n; i++) {
    const a = line.points[i]!;
    const last = out[out.length - 1];
    if (!last || i === n - 1 || Math.hypot(a[0] - last[0], a[2] - last[2]) > 0.12) out.push(a);
    if (i === n - 1 && !line.closed) break;
    const b = line.points[(i + 1) % n]!;
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / STEP);
    for (let k = 1; k < steps; k++) out.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps, a[2] + ((b[2] - a[2]) * k) / steps]);
  }
  return out;
}

/** Numbers one after another. A tile has hundreds of thousands, and as a plain list they were a third of what the game makes and soon throws away. */
class Row<T extends Float32Array | Uint32Array> {
  n = 0;
  constructor(private of: T) {}

  /** Room for `more` numbers from `n` on. */
  room(more: number): T {
    if (this.n + more > this.of.length) {
      const wider = new (this.of.constructor as new (n: number) => T)(Math.max(this.n + more, this.of.length * 2));
      wider.set(this.of);
      this.of = wider;
    }
    return this.of;
  }

  done(): T {
    return this.of.slice(0, this.n) as T;
  }
}

/** A band beside a line, built up piece by piece: rows of points with (dirt, opacity). */
class Band {
  private pos = new Row(new Float32Array(3072));
  private uv = new Row(new Float32Array(2048));
  private mask = new Row(new Float32Array(2048));
  private idx = new Row(new Uint32Array(4096));
  constructor(readonly kind: string) {}

  row(points: readonly Point[], uv: readonly (readonly [number, number])[], mask: readonly (readonly [number, number])[], join: boolean): void {
    const [n, at] = [points.length, this.pos.n / 3];
    const [P, U, M] = [this.pos.room(n * 3), this.uv.room(n * 2), this.mask.room(n * 2)];
    for (let i = 0; i < n; i++) {
      const [p, u, m] = [points[i]!, uv[i]!, mask[i]!];
      for (let k = 0; k < 3; k++) P[this.pos.n++] = p[k]!;
      for (let k = 0; k < 2; k++) {
        U[this.uv.n++] = u[k]!;
        M[this.mask.n++] = m[k]!;
      }
    }
    if (!join) return;
    // the line runs with the surface to its left, the band goes to the right
    const I = this.idx.room((n - 1) * 6);
    for (let i = 0; i < n - 1; i++) {
      const [a, b] = [at - n + i, at + i]; // the corner in the row before, and in this one
      I[this.idx.n++] = a;
      I[this.idx.n++] = b + 1;
      I[this.idx.n++] = b;
      I[this.idx.n++] = a;
      I[this.idx.n++] = a + 1;
      I[this.idx.n++] = b + 1;
    }
  }

  done(): Surface[] {
    if (!this.idx.n) return [];
    const pos = this.pos.done();
    const normal = new Float32Array(pos.length);
    for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
    const index = this.idx.done();
    const geometry = new THREE.BufferGeometry();
    for (const [name, numbers, size] of [['position', pos, 3], ['normal', normal, 3], ['uv', this.uv.done(), 2], ['uv1', this.mask.done(), 2]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(numbers, size));
    return [{ kind: this.kind, geometry: geometry.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? index : new Uint16Array(index), 1)) }];
  }
}

/** The seams of one tile: further surfaces for `Streets.loadTile`. */
export async function seams(surfaces: readonly Surface[], heightAt: HeightAt, tile: { x0: number; z0: number; size: number }, laid?: LaidAt, drive?: (x: number, z: number) => Drive | null): Promise<Surface[]> {
  const cover = new Cover(tile.x0, tile.z0, tile.size);
  const [hard, slopes, streets]: THREE.BufferGeometry[][] = [[], [], []];
  const paving = new LyingOn();
  for (const { geometry, kind } of surfaces) {
    if (kind.endsWith('_edge')) continue;
    await paced(cover.paint(geometry, lies(kind)));
    if (HARD.test(kind)) {
      hard!.push(geometry);
      await paced(paving.adding(geometry));
    }
    else if (kind === 'bank_grass') slopes!.push(geometry);
    else if (STREET.test(kind) && isOn('realPavements')) streets!.push(geometry);
    await breathe();
  }
  const [stone, worn, fringe] = [new Band('kerb'), new Band(isOn('realPavements') ? 'worn_earth_edge' : 'path_earth_edge'), new Band('verge_grass_edge')];
  // beside clean slabs a dark joint where the lawn begins, not a band of brown earth
  const [strong, weak, reach] = isOn('realPavements') ? [0.5, 0.3, 0.14] : [1, 0.7, WORN];
  const yards = new Map<string, Band>();
  for (const [list, isHard] of [[hard!, true], [streets!, true], [slopes!, false]] as const) {
    for (const line of await paced(outlining(list))) {
      await breathe();
      const points = even(line);
      const n = points.length;
      if (n < 2) continue;
      let along = 0;
      let joined = false;
      let yardWay: number | Drive | null = null;
      for (let i = 0; i < n + (line.closed ? 1 : 0); i++) {
        if (i % 100 === 99) await breathe();
        const p = points[i % n]!;
        const before = points[line.closed ? (i + n - 1) % n : Math.max(0, i - 1)]!;
        const after = points[line.closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
        const [ux, uz, vx, vz] = [p[0] - before[0], p[2] - before[2], after[0] - p[0], after[2] - p[2]];
        const [lu, lv] = [Math.hypot(ux, uz), Math.hypot(vx, vz)];
        const [tx, tz] = [(lu ? ux / lu : 0) + (lv ? vx / lv : 0), (lu ? uz / lu : 0) + (lv ? vz / lv : 0)];
        const l = Math.hypot(tx, tz) || 1;
        // away from the surface, longer in a corner so that the band keeps its width there
        const wide = Math.min(1.4, lu && lv ? 2 / l : 1);
        const [ox, oz] = [(-tz / l) * wide, (tx / l) * wide];
        if (i) along += lu;
        const beside = cover.at(p[0] + ox * 0.2, p[2] + oz * 0.2);
        const beyond = cover.at(p[0] + ox * 0.42, p[2] + oz * 0.42);
        const wanted = beside !== Lies.own && beyond !== Lies.own && beside !== Lies.hard && (isHard || beside === Lies.nothing);
        if (!wanted) {
          joined = false;
          yardWay = null;
          continue;
        }
        const ground = (d: number): number => heightAt(p[0] + ox * d, p[2] + oz * d) ?? p[1];
        /** Height of what lies `d` metres beside the line. */
        const y = (d: number): number => {
          if (beside === Lies.nothing) return Math.max(ground(d), p[1] + (ground(SLOPE) - p[1]) * Math.min(1, d / 0.15));
          if (beyond === Lies.green && cover.at(p[0] + ox * 0.75, p[2] + oz * 0.75) === Lies.green) return p[1]; // level verge
          return p[1] + (ground(SLOPE) - p[1]) * Math.min(1, d / SLOPE);
        };
        const at = (d: number, up: number): Point => [p[0] + ox * d, y(Math.max(0, d)) + up, p[2] + oz * d];
        const plain = (list2: readonly Point[]): [number, number][] => list2.map((q) => [q[0], q[2]]);
        if (isHard) {
          const way = laid?.(p[0] + ox * 0.8, p[2] + oz * 0.8) ?? null;
          const [wide, up] = way === null ? [STONE, 0.006] : [BORDER.wide, BORDER.up];
          // it rises with the slabs it lies on, over any crease between here and the next row
          const on = (d: number): Point => {
            const [x, z] = [p[0] - ox * d, p[2] - oz * d];
            const h = Math.max(...[-0.2, 0, 0.2].map((s) => paving.at(x + (tx / l) * s, z + (tz / l) * s)));
            return [x, (h > p[1] - 0.05 && h < p[1] + 0.05 ? h : p[1]) + up, z];
          };
          stone.row([on(wide + 0.02), on(wide), at(-0.01, up), at(0.004, up - 0.002), at(0.012, -0.05)],
            [[0, along], [0.02, along], [wide, along], [wide + 0.02, along], [wide + 0.07, along]], [[1, 1], [0.1, 1], [0.1, 1], [1, 1], [1, 1]], joined);
          const w = [at(0, 0.012), at(reach === WORN ? 0.1 : reach / 3, 0.014), at(reach, 0.014)];
          // on paved ground there is no bare earth
          const bare = way === null ? strong : 0;
          worn.row(w, plain(w), [[0.45, bare], [0.2, way === null ? weak : 0], [0, 0]], joined);
          if (way !== null) {
            const slope = [0, 0.17, 0.34, UP].map((d): Point => {
              const [x, z] = [p[0] + ox * d, p[2] + oz * d];
              return [x, Math.max((heightAt(x, z) ?? p[1]) + 0.012, p[1] + 0.003 - (p[1] - ground(UP)) * (d / UP)), z];
            });
            const own = drive?.(p[0] + ox * 0.8, p[2] + oz * 0.8) ?? null;
            const kind = (own && DRIVE_KINDS[own.paving]) ?? 'yard_paving';
            if (!yards.has(kind)) yards.set(kind, new Band(kind));
            const turn = (way * Math.PI) / 512;
            const [nx, nz] = own ? [own.nx, own.nz] : [Math.cos(turn), Math.sin(turn)];
            // the same stones as the ground's shader draws beside it: across and along by the same turned axes
            const uv = slope.map(([x, , z]) => (own ? driveRows : drivePattern)(nx, nz, x, z));
            yards.get(kind)!.row(slope, uv, slope.map(() => [0, 1] as const), yardWay === (own ?? way));
            yardWay = own ?? way;
          } else yardWay = null;
        } else {
          // over the crest of a bank the ground bends: close steps, or it pokes through
          const w = [-0.16, 0, 0.12, 0.24, 0.36, 0.48, FRINGE].map((d): Point => {
            const [x, z] = [p[0] + ox * d, p[2] + oz * d];
            const h = heightAt(x, z) ?? p[1];
            const [near, far] = [heightAt(x - ox * 0.12, z - oz * 0.12) ?? h, heightAt(x + ox * 0.12, z + oz * 0.12) ?? h];
            return [x, Math.max(h, d > 0 ? -Infinity : p[1] - d * 0.4) + 0.025 + Math.max(0, h - (near + far) / 2), z];
          });
          fringe.row(w, plain(w), [1, 1, 1, 0.8, 0.55, 0.3, 0].map((o) => [0, o] as const), joined);
        }
        joined = true;
      }
    }
  }
  const out: Surface[] = [];
  for (const band of [stone, worn, fringe, ...yards.values()]) {
    await breathe();
    out.push(...band.done());
  }
  return out;
}

/** How near a corner of a path must lie to a pavement to belong to its edge, and the highest step it goes up, metres. */
const MEETS = 0.16;
const RISE = 0.2;

/** Paths and drives are baked on the open ground, a few centimetres below the pavement they lead to; the lawn's slope came through the joint as a green zigzag. Their corners at a pavement go up to it, in place. `rest` lets a picture through in between. */
export async function meetPavements(surfaces: readonly Surface[], rest: Rest = () => undefined): Promise<number> {
  const pavement = new LyingOn();
  for (const { geometry, kind } of surfaces) {
    if (!/^(pave_|guide_)/.test(kind) || kind.endsWith('_edge')) continue;
    for (const _ of pavement.adding(geometry)) await rest();
    await rest();
  }
  const round = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * MEETS, Math.sin((i * Math.PI) / 4) * MEETS] as const);
  let raised = 0;
  for (const { geometry, kind } of surfaces) {
    if (!/^(path_|drive_)/.test(kind)) continue;
    const P = geometry.getAttribute('position');
    for (let k = 0; k < P.count; k++) {
      if (k % 1000 === 999) await rest();
      const [x, y, z] = [P.getX(k), P.getY(k), P.getZ(k)];
      let top = pavement.at(x, z);
      for (const [dx, dz] of round) top = Math.max(top, pavement.at(x + dx, z + dz));
      if (top <= y + 0.002 || top > y + RISE) continue;
      P.setY(k, top);
      raised++;
    }
    P.needsUpdate = true;
  }
  return raised;
}
