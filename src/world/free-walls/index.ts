// Draws the walls the survey has among the buildings as walls (switch `freeWalls`, plan.ts): a foot of stone, plaster or brick, a
// coping; at a gate with a cornice, a roof of slates over the whole outline with a little pyramid on each pier, and bands of stone on
// the piers. With the materials of the houses, so there is no program more. The old slabs are cut out of the houses' meshes.
import * as THREE from 'three';
import table from '@region/content/walls/gate-looks.json';
import type { BoxCollision, GroundAt } from '../../core/types';
import { isOn } from '../../core/switches';
import { geometryOf } from '../meshes';
import { isWall, planWalls, thickness, toRing, type FreeWall, type GateLook, type WallBuilding } from './plan';

const UV = 256; // as in houses.ts
type Rgb = readonly [number, number, number];
type P = readonly [number, number, number];
const srgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;
const LOOKS: Record<string, GateLook> = Object.fromEntries(Object.entries(table.joins).map(([id, l]) => [id, { plaster: srgb(l.plaster), stone: srgb(l.stone), foot: srgb(l.foot), gate: l.gate }]));
const SLATE: Rgb = [0.36, 0.37, 0.4];
const DARK: Rgb = [0.08, 0.08, 0.08];
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export const wallsOn = (): boolean => isOn('freeWalls');

/** Outline moved out by d metres (in, if negative); the clock runs right seen from above. */
export function moved(ring: readonly number[], by: number | ((i: number) => number)): number[] {
  const n = ring.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const at = (k: number): [number, number] => [ring[((k + n) % n) * 2]!, ring[((k + n) % n) * 2 + 1]!];
    const [[ax, az], [x, z], [cx, cz]] = [at(i - 1), at(i), at(i + 1)];
    const [l, m] = [Math.hypot(x - ax, z - az) || 1, Math.hypot(cx - x, cz - z) || 1];
    const [nx, nz, mx, mz] = [(z - az) / l, -(x - ax) / l, (cz - z) / m, -(cx - x) / m];
    const k = Math.max(0.5, 1 + nx * mx + nz * mz); // a sharp corner does not run away
    const d = typeof by === 'number' ? by : by(i);
    out.push(x + ((nx + mx) / k) * d, z + ((nz + mz) / k) * d);
  }
  return out;
}

export class Sheets {
  readonly by = new Map<string, { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }>();

  /** A flat face; corners in turn, `out`: roughly where it looks. `uv` in metres, its second number is the height over the ground. */
  face(kind: string, c: readonly P[], out: P, colour: Rgb | ((p: P) => Rgb), uv: (p: P) => [number, number], under: (p: P) => number = () => 20): void {
    let s = this.by.get(kind);
    if (!s) this.by.set(kind, (s = { pos: [], nor: [], uv: [], col: [], idx: [] }));
    const [a, b, d] = [c[0]!, c[1]!, c[2]!];
    const [u, v] = [[0, 1, 2].map((i) => b[i]! - a[i]!), [0, 1, 2].map((i) => d[i]! - a[i]!)];
    let n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (l < 1e-7) return;
    const turn = n[0]! * out[0] + n[1]! * out[1] + n[2]! * out[2] < 0;
    n = n.map((q) => (turn ? -q : q) / l);
    const first = s.pos.length / 3;
    for (const p of c) {
      s.pos.push(...p);
      s.nor.push(n[0]!, n[1]!, n[2]!);
      const [x, y] = uv(p);
      s.uv.push(x * UV, y * UV);
      const own = typeof colour === 'function' ? colour(p) : colour;
      s.col.push(linear(own[0]), linear(own[1]), linear(own[2]), Math.min(1, Math.max(0, under(p)) / 20));
    }
    for (let k = 1; k + 1 < c.length; k++) s.idx.push(first, first + (turn ? k + 1 : k), first + (turn ? k : k + 1));
  }
}

function edges(ring: readonly number[], visit: (ax: number, az: number, bx: number, bz: number, nx: number, nz: number, run: number, long: number) => void): void {
  let run = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const [ax, az, bx, bz] = [ring[i]!, ring[i + 1]!, ring[(i + 2) % ring.length]!, ring[(i + 3) % ring.length]!];
    const l = Math.hypot(bx - ax, bz - az);
    if (l > 0.01) visit(ax, az, bx, bz, (bz - az) / l, -(bx - ax) / l, run, l);
    run += l;
  }
}

/** Old plaster, `low` and `high` metres from the foot and from the top, `along` the wall: grey and dark where the ground splashes,
 *  dark under the cornice where water runs, bleached between, and nowhere quite the same. */
export function aged(c: Rgb, low: number, high: number, along: number): Rgb {
  const grey = (c[0] + c[1] + c[2]) / 3;
  const patch = Math.sin(along * 0.9 + 1.3 * Math.sin(along * 0.37)) * 0.5 + Math.sin(along * 2.3 + 2) * 0.25;
  const foot = Math.max(0, 1 - low / (0.75 + 0.3 * patch));
  const run = Math.max(0, 1 - high / (0.5 + 0.3 * patch));
  // the wide middle is even: a slow change of tone over metres shows as contour lines in the finished picture
  const sun = low > 1 ? 0.12 : 0.12 * low;
  const dull = 0.45 * foot + 0.3 * run + sun;
  const light = (1 - 0.3 * foot) * (1 - 0.17 * run) * (1 + 0.45 * sun);
  const at = (v: number): number => Math.min(255, (v + (grey - v) * dull) * light);
  return [at(c[0]), at(c[1]), at(c[2])];
}

function buildWall(w: FreeWall, sheets: Sheets): void {
  const deep = w.low - 0.4;
  /** An upright band round an outline. */
  const band = (ring: readonly number[], y0: number, y1: number, kind: string, colour: Rgb, eaves = Infinity): void =>
    edges(ring, (ax, az, bx, bz, nx, nz, run, l) => {
      const along = (p: P): number => run + Math.hypot(p[0] - ax, p[2] - az);
      const n = Math.max(1, Math.round(l / 3));
      for (let k = 0; k < n; k++) {
        const [px, pz, qx, qz] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, ax + ((bx - ax) * (k + 1)) / n, az + ((bz - az) * (k + 1)) / n];
        sheets.face(kind, [[px, y0, pz], [qx, y0, qz], [qx, y1, qz], [px, y1, pz]], [nx, 0, nz], colour, (p) => [along(p), p[1] - w.low], (p) => (eaves === Infinity ? 20 : eaves - p[1]));
      }
    });
  /** A sloping or level strip between two outlines with the same corners. */
  const strip = (a: readonly number[], ya: number, b: readonly number[], yb: number, kind: string, colour: Rgb, up: 1 | -1): void => {
    let run = 0;
    for (let i = 0; i < a.length; i += 2) {
      const j = (i + 2) % a.length;
      const [ax, az, bx, bz] = [a[i]!, a[i + 1]!, a[j]!, a[j + 1]!];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const from = run;
      const uv = (p: P): [number, number] => [from + ((p[0] - ax) * (bx - ax) + (p[2] - az) * (bz - az)) / l, Math.hypot(((p[0] - ax) * (bz - az) - (p[2] - az) * (bx - ax)) / l, p[1] - ya)];
      sheets.face(kind, [[ax, ya, az], [bx, ya, bz], [b[j]!, yb, b[j + 1]!], [b[i]!, yb, b[i + 1]!]], [0, up, 0], colour, uv);
      run += l;
    }
  };
  const lid = (ring: readonly number[], y: number, kind: string, colour: Rgb): void => {
    const pts = Array.from({ length: ring.length / 2 }, (_, i) => new THREE.Vector2(ring[i * 2]!, ring[i * 2 + 1]!));
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) sheets.face(kind, t.map((i) => [pts[i]!.x, y, pts[i]!.y] as const), [0, 1, 0], colour, (p) => [p[0], p[2]]);
  };
  const { ring, top } = w;

  if (w.sort === 'rim') {
    const out = moved(ring, 0.04);
    band(ring, deep, top - 0.1, 'concrete', w.colour);
    band(out, top - 0.1, top, 'concrete', w.stone);
    if (thickness(ring) > 0.7) {
      const inner = moved(ring, -0.34);
      strip(out, top, inner, top, 'concrete', w.stone, 1);
      // seen from within
      edges(inner, (ax, az, bx, bz, nx, nz) => sheets.face('concrete', [[ax, w.low, az], [bx, w.low, bz], [bx, top, bz], [ax, top, az]], [-nx, 0, -nz], w.colour, (p) => [p[0] + p[2], p[1] - w.low]));
    } else lid(out, top, 'concrete', w.stone);
    return;
  }

  if (w.sort === 'garden') {
    band(ring, deep, top - 0.09, w.look, w.colour, top - 0.09);
    const out = moved(ring, 0.05);
    strip(ring, top - 0.09, out, top - 0.09, 'concrete', w.stone, -1);
    band(out, top - 0.09, top, 'concrete', w.stone);
    lid(out, top, 'concrete', w.stone);
    return;
  }

  // a gate: foot, plaster, cornice in two steps, roof of slates
  const n = ring.length / 2;
  const half = (i: number): number => {
    // from a corner inwards to the other side of the wall, half the way
    const [x, z] = [ring[i * 2]!, ring[i * 2 + 1]!];
    const far = moved(ring, (k) => (k === i ? -1 : 0));
    const [dx, dz] = [far[i * 2]! - x, far[i * 2 + 1]! - z];
    let t = 3;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      if (k === i || j === i) continue;
      const [ax, az, ex, ez] = [ring[k * 2]!, ring[k * 2 + 1]!, ring[j * 2]! - ring[k * 2]!, ring[j * 2 + 1]! - ring[k * 2 + 1]!];
      const det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-6) continue;
      const u = ((ax - x) * ez - (az - z) * ex) / det;
      const v = ((ax - x) * dz - (az - z) * dx) / det;
      if (u > 0.02 && v >= 0 && v <= 1) t = Math.min(t, u);
    }
    return Math.min(0.75, t * 0.48);
  };
  const eaves = top - 0.62;
  const cornice = 0.3;
  band(moved(ring, 0.05), deep, w.low + 0.62, 'concrete', w.foot);
  strip(moved(ring, 0.05), w.low + 0.62, ring, w.low + 0.62, 'concrete', w.foot, 1);
  const [y0, y1] = [w.low + 0.5, eaves - cornice];
  const rows = [0, 0.3, 0.6, 1, 1.4, y1 - y0 - 0.8, y1 - y0 - 0.4, y1 - y0 - 0.15, y1 - y0].filter((v) => v >= 0 && v <= y1 - y0).sort((p, q) => p - q);
  edges(ring, (ax, az, bx, bz, nx, nz, run, l) => {
    const count = Math.max(1, Math.round(l / 0.7));
    const at = (k: number, y: number): P => [ax + ((bx - ax) * k) / count, y0 + y, az + ((bz - az) * k) / count];
    const along = (p: P): number => run + Math.hypot(p[0] - ax, p[2] - az);
    for (let k = 0; k < count; k++) for (let r = 0; r + 1 < rows.length; r++) {
      if (rows[r + 1]! - rows[r]! < 0.01) continue;
      sheets.face('render', [at(k, rows[r]!), at(k + 1, rows[r]!), at(k + 1, rows[r + 1]!), at(k, rows[r + 1]!)], [nx, 0, nz], (p) => aged(w.colour, p[1] - y0, y1 - p[1], along(p)), (p) => [along(p), p[1] - w.low], (p) => y1 - p[1]);
    }
  });
  let at = ring as readonly number[];
  for (const [y0, y1, d, c] of [[eaves - cornice, eaves - 0.16, 0.07, w.stone], [eaves - 0.16, eaves, 0.15, w.stone]] as const) {
    const out = moved(ring, d);
    strip(at, y0, out, y0, 'concrete', c, -1);
    band(out, y0, y1, 'concrete', c);
    at = out;
  }
  const drip = moved(ring, 0.24);
  strip(at, eaves, drip, eaves, 'concrete', w.stone, -1);
  band(drip, eaves, eaves + 0.05, 'slate', SLATE);
  const ridge = moved(ring, (i) => -half(i));
  strip(drip, eaves + 0.05, ridge, top, 'slate', SLATE, 1);
  lid(ridge, top, 'slate', SLATE);
  // the piers beside the opening: courses of stone and plaster in turn; and a ball on top
  const [fx, fz] = w.free!;
  const course = 0.31;
  const proud = moved(ring, 0.025);
  for (let y = w.low + 0.62 + course; y + course < eaves - cornice; y += 2 * course) {
    edges(proud, (ax, az, bx, bz, nx, nz, run, l) => {
      if (l > 1.7 || Math.hypot((ax + bx) / 2 - fx, (az + bz) / 2 - fz) > 2.1) return;
      sheets.face('concrete', [[ax, y, az], [bx, y, bz], [bx, y + course, bz], [ax, y + course, az]], [nx, 0, nz], w.stone, (p) => [run + Math.hypot(p[0] - ax, p[2] - az), p[1] - w.low]);
    });
  }
  let [mx, mz, count] = [0, 0, 0];
  for (let i = 0; i < n; i++) if (Math.hypot(ring[i * 2]! - fx, ring[i * 2 + 1]! - fz) < 1.7) [mx, mz, count] = [mx + ring[i * 2]!, mz + ring[i * 2 + 1]!, count + 1];
  if (count) ball(sheets, mx / count, top + 0.3, mz / count, 0.17, w.stone, top - 0.15);
  // two slits in each long face
  edges(moved(ring, 0.008), (ax, az, bx, bz, nx, nz, _run, l) => {
    if (l < 3.5) return;
    for (const k of [0.33, 0.67]) {
      const [x, z, tx, tz] = [ax + (bx - ax) * k, az + (bz - az) * k, ((bx - ax) / l) * 0.05, ((bz - az) / l) * 0.05];
      sheets.face('trim', [[x - tx, w.low + 1.35, z - tz], [x + tx, w.low + 1.35, z + tz], [x + tx, w.low + 1.95, z + tz], [x - tx, w.low + 1.95, z - tz]], [nx, 0, nz], DARK, () => [0, 9]);
    }
  });
}

function ball(sheets: Sheets, x: number, y: number, z: number, r: number, colour: Rgb, foot: number): void {
  const at = (i: number, k: number): P => {
    const [a, b] = [(i / 10) * Math.PI * 2, (k / 6) * Math.PI];
    return [x + Math.cos(a) * Math.sin(b) * r, y + Math.cos(b) * r, z + Math.sin(a) * Math.sin(b) * r];
  };
  for (let i = 0; i < 10; i++) {
    for (let k = 0; k < 6; k++) {
      const c = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)].filter((p, j, all) => !j || Math.hypot(...p.map((v, q) => v - all[j - 1]![q]!)) > 1e-6);
      const m = at(i + 0.5, k + 0.5);
      if (c.length > 2) sheets.face('concrete', c, [m[0] - x, m[1] - y, m[2] - z], colour, (p) => [p[0] + p[2], 9]);
    }
    const [a, b] = [(i / 10) * Math.PI * 2, ((i + 1) / 10) * Math.PI * 2];
    const neck = (q: number, h: number): P => [x + Math.cos(q) * 0.09, h, z + Math.sin(q) * 0.09];
    sheets.face('concrete', [neck(a, foot), neck(b, foot), neck(b, y), neck(a, y)], [Math.cos(a), 0, Math.sin(a)], colour, (p) => [p[0] + p[2], 9]);
  }
}

export interface WallSite { own: readonly WallBuilding[]; near: readonly WallBuilding[]; basins: readonly (readonly number[])[]; gone: ReadonlySet<string>; inTile: (x: number, z: number) => boolean }

/** The walls that are drawn with this tile. */
export function wallsHere(site: WallSite, groundAt: GroundAt): FreeWall[] {
  return planWalls(site.own.filter((b) => site.inTile(b.ring[0]!, b.ring[1]!)), site.near, site.basins, LOOKS, site.gone, groundAt);
}

export function drawWalls(walls: readonly FreeWall[], materials: Record<string, THREE.Material>): THREE.Group {
  const sheets = new Sheets();
  for (const w of walls) buildWall(w, sheets);
  return sheetGroup(sheets, materials, 'free walls');
}

/** One mesh per material. */
export function sheetGroup(sheets: Sheets, materials: Record<string, THREE.Material>, name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const [kind, s] of sheets.by) {
    const g = geometryOf({ position: [s.pos, 3], normal: [s.nor, 3], color: [s.col, 4], uv: [s.uv, 2] }, s.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, materials[kind]);
    m.name = `${name} ${kind}`;
    m.userData.shadow = 'both';
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return group;
}

/** What one bumps into: a thin box along every side of the outline. */
export function wallBoxes(walls: readonly FreeWall[]): BoxCollision[] {
  const out: BoxCollision[] = [];
  for (const w of walls) edges(w.ring, (ax, az, bx, bz, nx, nz, _run, l) => {
    if (l < 0.25) return;
    out.push({ x: (ax + bx) / 2 - nx * 0.08, z: (az + bz) / 2 - nz * 0.08, y0: w.low - 0.4, y1: w.top, hx: l / 2, hz: 0.08, rotation: Math.atan2(-(bz - az), bx - ax), sort: 'wall' });
  });
  return out;
}

/** Keeps the triangles that do not belong to one of these outlines: those with all corners at it go. The slabs are drawn a little wider than their outline. */
export function withoutSlabs(v: ArrayLike<number>, index: ArrayLike<number>, rings: readonly (readonly number[])[], reach = 0.42): Uint32Array {
  const box = rings.map((r) => {
    const [xs, zs] = [r.filter((_, i) => !(i % 2)), r.filter((_, i) => i % 2)];
    return [Math.min(...xs) - reach, Math.max(...xs) + reach, Math.min(...zs) - reach, Math.max(...zs) + reach] as const;
  });
  const near = (i: number, k: number): boolean => {
    const [x, z, b] = [v[i * 3]!, v[i * 3 + 2]!, box[k]!];
    return x > b[0] && x < b[1] && z > b[2] && z < b[3] && toRing(rings[k]!, x, z) < reach;
  };
  const keep: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
    if (!rings.some((_, k) => near(a, k) && near(b, k) && near(c, k))) keep.push(a, b, c);
  }
  return Uint32Array.from(keep);
}

/** Outlines of the slabs to be taken out: all walls of the survey that are built here, also from the neighbour's side of a border. */
export const slabs = (buildings: readonly WallBuilding[], gone: ReadonlySet<string>, basins: readonly (readonly number[])[]): (readonly number[])[] => {
  const planned = new Set(planWalls(buildings, [], basins, {}, gone, () => 0).map((w) => w.id));
  return buildings.filter((b) => isWall(b) && planned.has(b.id)).map((b) => b.ring);
};
