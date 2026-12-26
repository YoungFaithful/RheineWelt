// Builds the shapes of one way into a station: tunnel, stairs, walls, lamps, lifts. Its frame: x east, z south, y above the
// sea, all less the place of the way.
import * as THREE from 'three';
import { rgb, Shape, type Rgb } from '../market/shape';
import { geometryOf } from '../meshes';
import { PICTURE, SLABS } from './look';
import { facesOf, upright, type Point, type Way } from './ways';

const TILE = rgb(0xcfc8b4);
const BAND = rgb(0x55707a);
const CONCRETE = rgb(0x9a9890);
const COPING = rgb(0xb4b1a8);
const CEILING = rgb(0xb9b7b0);
const ROOF = rgb(0x5a5b5a);
const TREAD = rgb(0xa5a39b);
const RISER = rgb(0x77756e);
const NOSE = rgb(0xe9e6da);
const STEEL = rgb(0x5d6468);
const PANE = rgb(0x8fa3a8);
const DOOR = rgb(0x3c4347);
const LIGHT: Rgb = [1, 0.95, 0.84];
/** Strength of the light the lamps throw on walls and floor at night. */
const LIT = 0.35;
/** Steeper than this a floor is a stair, and its steps are drawn instead. */
const LEVEL = 0.6;

export function buildWay(way: Way): { body: THREE.BufferGeometry; ground: THREE.BufferGeometry | null } {
  const base = way.parts[0]!.f[0]!;
  const to = ([x, y, z]: Point): Point => [x - way.x, y - base, z - way.z];
  const s = new Shape(PICTURE.white);
  s.place(0, 0, 0);
  const { floors, ceilings, undersides, walls, sides, fronts, rails } = facesOf(way);
  for (const ring of undersides) {
    const q = ring.map(to);
    for (let i = 1; i + 1 < q.length; i++) s.tri(q[0]!, q[i]!, q[i + 1]!, CONCRETE);
  }
  for (const { ring, y, foot } of way.covers) {
    const q = [0, 1, 2, 3].map((i) => to([ring[i * 2]!, y, ring[i * 2 + 1]!])) as [Point, Point, Point, Point];
    const slab = (up: number): Point[] => q.map(([a, b, c]): Point => [a, b + up, c]);
    const [low, high] = [slab(0), slab(0.16)];
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4;
      s.quad(low[i]!, low[k]!, high[k]!, high[i]!, STEEL);
      s.quad(low[k]!, low[i]!, high[i]!, high[k]!, STEEL);
      const h = y - foot[i]!;
      s.box(q[i]![0], q[i]![1] - h / 2, q[i]![2], 0.12, h, 0.12, STEEL);
    }
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]] as const) {
      s.tri(low[a]!, low[b]!, low[c]!, CEILING, LIT);
      s.tri(low[a]!, low[c]!, low[b]!, CEILING, LIT);
      s.tri(high[a]!, high[b]!, high[c]!, ROOF);
      s.tri(high[a]!, high[c]!, high[b]!, ROOF);
    }
  }

  for (const face of walls) {
    const [a, b, c, d] = face.map(to) as [Point, Point, Point, Point];
    // a coloured band up to 1.1 m, tiles above; from outside plain concrete
    const at = (p: Point, q: Point, up: number): Point => [p[0], Math.min(q[1], p[1] + up), p[2]];
    const [e, f] = [at(a, d, 1.1), at(b, c, 1.1)];
    s.quad(a, b, f, e, BAND, LIT);
    if (e[1] < d[1] - 0.02 || f[1] < c[1] - 0.02) s.quad(e, f, c, d, TILE, LIT);
    s.quad(b, a, d, c, CONCRETE);
  }
  for (const face of [...sides, ...fronts, ...way.sills.map(upright)]) {
    const [a, b, c, d] = face.map(to) as [Point, Point, Point, Point];
    s.quad(a, b, c, d, CONCRETE);
    s.quad(b, a, d, c, CONCRETE);
  }
  for (const ring of ceilings) {
    const q = ring.map(to);
    for (let i = 1; i + 1 < q.length; i++) {
      s.tri(q[0]!, q[i]!, q[i + 1]!, CEILING, LIT);
      // seen from above where the roof looks out of the ground
      const [a, b, c] = [q[0]!, q[i + 1]!, q[i]!].map(([x, y, z]): Point => [x, y + 0.12, z]) as [Point, Point, Point];
      s.tri(a, b, c, ROOF);
    }
  }
  for (const [p, q] of rails) {
    const [a, b] = [to(p), to(q)];
    const n = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (n < 0.05) continue;
    const [ox, oz] = [((b[2] - a[2]) / n) * 0.11, (-(b[0] - a[0]) / n) * 0.11];
    const corner = (e: Point, side: number, up: number): Point => [e[0] + ox * side, e[1] + up, e[2] + oz * side];
    s.quad(corner(a, -1, 0.08), corner(b, -1, 0.08), corner(b, 1, 0.08), corner(a, 1, 0.08), COPING);
    for (const side of [-1, 1]) {
      const [l, r] = side < 0 ? [a, b] : [b, a];
      s.quad(corner(l, side, -0.02), corner(r, side, -0.02), corner(r, side, 0.08), corner(l, side, 0.08), COPING);
    }
  }
  for (const flight of way.stairs) steps(s, flight, to);
  for (const lift of way.lifts) housing(s, lift, to);
  for (const part of way.parts) {
    if (!part.roof || Math.abs(part.t[0]! - part.t[1]!) > 0.1 || part.ring.length !== 8) continue;
    const at = (f: number): Point => {
      const mid = (i: number): number => part.ring[i]! + (part.ring[i + 2]! - part.ring[i]!) * f;
      const far = (i: number): number => part.ring[i + 6]! + (part.ring[i + 4]! - part.ring[i + 6]!) * f;
      return to([(mid(0) + far(0)) / 2, part.t[0]!, (mid(1) + far(1)) / 2]);
    };
    const [a, b] = [at(0), at(1)];
    const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.floor(long / 4);
    for (let i = 0; i < n; i++) {
      const p = at((i + 0.5) / n);
      s.place(p[0], p[1], p[2], Math.atan2(b[0] - a[0], b[2] - a[2]));
      s.box(0, -0.05, 0, 0.22, 0.08, 1.3, LIGHT, 5);
    }
    s.place(0, 0, 0);
  }
  return { body: s.geometry(), ground: paved(floors.filter((r) => Math.max(...r.map((q) => q[1])) - Math.min(...r.map((q) => q[1])) < LEVEL), to) };
}

function paved(rings: readonly Point[][], to: (p: Point) => Point): THREE.BufferGeometry | null {
  if (!rings.length) return null;
  const flat = rings.flatMap((r) => r.slice(2).flatMap((_, i) => [r[0]!, r[i + 2]!, r[i + 1]!]));
  const g = geometryOf({
    position: [flat.flatMap((p) => to(p)), 3],
    normal: [flat.flatMap(() => [0, 1, 0]), 3],
    uv: [flat.flatMap(([x, , z]) => [x / SLABS, z / SLABS]), 2],
    color: [flat.flatMap(() => [0.42, 0.41, 0.39]), 3],
    aGlow: [flat.flatMap(() => [LIT / 8]), 1],
  }, flat.map((_, i) => i));
  g.computeBoundingSphere();
  return g;
}

/** The slope that is solid runs through the middle of every step. */
function steps(s: Shape, [ax, az, bx, bz, wide, ya, yb, n]: readonly number[], to: (p: Point) => Point): void {
  const long = Math.hypot(bx! - ax!, bz! - az!);
  // a little into the walls, so that no light comes through
  const half = wide! / 2 + 0.03;
  const [ox, oz] = [(-(bz! - az!) / long) * half, ((bx! - ax!) / long) * half];
  const at = (f: number, side: number, y: number): Point => to([ax! + (bx! - ax!) * f + ox * side, y, az! + (bz! - az!) * f + oz * side]);
  let below = ya!;
  for (let i = 0; i <= n!; i++) {
    const [f, y] = [i / n!, i === n ? yb! : ya! + ((yb! - ya!) * (i + 0.5)) / n!];
    s.quad(at(f, -1, below), at(f, 1, below), at(f, 1, y), at(f, -1, y), RISER, LIT);
    below = y;
    if (i === n) break;
    const nose = f + 0.045 / long;
    s.quad(at(f, -1, y), at(f, 1, y), at(nose, 1, y), at(nose, -1, y), NOSE, LIT);
    s.quad(at(nose, -1, y), at(nose, 1, y), at((i + 1) / n!, 1, y), at((i + 1) / n!, -1, y), TREAD, LIT);
  }
  // a hand rail on both sides
  for (const side of [-0.94, 0.94]) {
    const bar = (off: number, up: number, y: number): Point[] => [0, 1].map((f) => {
      const q = at(f, side + off, y + up);
      return [q[0], q[1] + (f ? yb! - ya! : 0), q[2]];
    });
    const [low, high, near, far] = [bar(0, 0.86, ya!), bar(0, 0.92, ya!), bar(-0.04, 0.92, ya!), bar(0.04, 0.92, ya!)];
    for (const [p, q] of [[low, high], [near, far]] as const) {
      s.quad(p[0]!, p[1]!, q[1]!, q[0]!, STEEL);
      s.quad(p[1]!, p[0]!, q[0]!, q[1]!, STEEL);
    }
  }
}

function housing(s: Shape, [x, z, dx, dz, size, y0, y1, low]: readonly number[], to: (p: Point) => Point): void {
  const p = to([x!, y0!, z!]);
  const h = y1! - y0!;
  s.place(p[0], p[1], p[2], Math.atan2(-dx!, -dz!)); // the door at −z
  s.box(0, h / 2 - 0.05, 0, size!, h + 0.1, size!, PANE);
  for (const i of [-1, 1]) for (const k of [-1, 1]) s.box((i * size!) / 2, h / 2, (k * size!) / 2, 0.12, h + 0.12, 0.12, STEEL);
  s.box(0, h + 0.05, 0, size! + 0.3, 0.14, size! + 0.3, STEEL);
  for (const y of [0, low! - y0!]) {
    const front = -size! / 2 - 0.07;
    s.quad([0.6, y + 0.02, front], [-0.6, y + 0.02, front], [-0.6, y + 2.1, front], [0.6, y + 2.1, front], DOOR);
    s.quad([0.015, y + 0.02, front - 0.01], [-0.015, y + 0.02, front - 0.01], [-0.015, y + 2.1, front - 0.01], [0.015, y + 2.1, front - 0.01], PANE);
  }
  s.place(0, 0, 0);
}
