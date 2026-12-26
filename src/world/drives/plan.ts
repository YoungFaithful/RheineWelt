// Drives in front of garages and carports (switch `garageDrives`), by rule: from the door straight to the first road it meets
// without a house in between, a little wider than the door; a row of garages shares one apron. Where the way crosses a
// pavement it ends at the paving's back edge and the kerb is lowered there. Uses only what lies in the tile itself, so that the
// picture and the plan of the street kit (its worker) come to the same answer. Pure.
import type { KerbLine, RoadLine } from '../../core/types';
import { RingIndex } from '../lines';

export interface GarageDoor {
  x: number;
  z: number;
  /** The way out. */
  nx: number;
  nz: number;
  /** Metres. */
  wide: number;
}

/** A strip of a drive, along its way out: `STRIP` metres wide. */
export interface Lane {
  x: number;
  z: number;
  /** Metres from the door to where the paving ends. */
  long: number;
}
export interface Drive {
  garages: number;
  nx: number;
  nz: number;
  lanes: Lane[];
  /** What it ends at: metres of pavement behind the kerb, or null where it runs onto a road without a kerb. */
  pavement: number | null;
  /** Kerb that is lowered: its place in the list, from, to in metres along it. */
  mouth: { kerb: number; from: number; to: number } | null;
  red: boolean;
}

export interface DrivesInput {
  doors: readonly GarageDoor[];
  buildings: readonly { ring: number[]; fn?: string }[];
  roads: readonly RoadLine[];
  /** Streams and tracks: no drive crosses one. */
  bars?: readonly { line?: number[]; tunnel?: boolean }[];
  kerbs: readonly KerbLine[];
  x0: number;
  z0: number;
  size: number;
}

export const STRIP = 0.5;
const FAR = 40;
const SIDE = 0.3;
/** Before a long row of garages: so deep, and one way out of it. */
const APRON = 6.5;
const WAY = 2;
export const CARPORT = /^51009_161/;
const DRIVEN = /^(primary|secondary|tertiary|unclassified|residential|living_street|service|track)/;

interface Hit {
  /** Metres to the end of the paving. */
  end: number;
  pavement: number | null;
  kerb: { n: number; at: number } | null;
}
interface Line {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}
const linesOf = (l: readonly number[]): Line[] =>
  Array.from({ length: Math.max(0, l.length / 2 - 1) }, (_, i) => ({ ax: l[i * 2]!, az: l[i * 2 + 1]!, bx: l[i * 2 + 2]!, bz: l[i * 2 + 3]! }));

/** Metres along the ray to a line, how far along the line, and how squarely it meets it; null = passes it by. */
function cross(x: number, z: number, nx: number, nz: number, s: Line): { t: number; f: number; steep: number } | null {
  const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
  const det = nz * dx - nx * dz;
  const l = Math.hypot(dx, dz);
  if (Math.abs(det) < 1e-6 * l || !l) return null;
  const [ox, oz] = [s.ax - x, s.az - z];
  const t = (oz * dx - ox * dz) / det;
  const f = (nx * oz - nz * ox) / det;
  return t > 0 && t < FAR && f >= 0 && f <= 1 ? { t, f, steep: Math.abs(det) / l } : null;
}

export function planDrives(q: DrivesInput): Drive[] {
  const houses = new RingIndex(q.buildings.filter((b) => !CARPORT.test(b.fn ?? '')).map((b) => b.ring));
  const inTile = (x: number, z: number): boolean => x > q.x0 && x < q.x0 + q.size && z > q.z0 && z < q.z0 + q.size;
  const kerbs = q.kerbs.flatMap((k, n) => {
    let at = 0;
    return linesOf(k.line).map((s, i) => {
      const long = Math.hypot(s.bx - s.ax, s.bz - s.az);
      at += long;
      return { ...s, n, at: at - long, long, d0: k.depth[i]!, d1: k.depth[i + 1]! };
    });
  });
  const roads = q.roads.filter((r) => DRIVEN.test(r.class) && !r.bridge && !r.tunnel).flatMap((r) => linesOf(r.line).map((s) => ({ ...s, half: (r.width ?? 3) / 2 })));
  const bars = (q.bars ?? []).flatMap((b) => (b.tunnel || !b.line ? [] : linesOf(b.line)));

  /** The way out from a point before the door; `free` = metres to what stands in it. */
  const look = (x: number, z: number, nx: number, nz: number): { free: number; hit: Hit | null } => {
    let free = 0.3;
    while (free < FAR && inTile(x + nx * free, z + nz * free) && !houses.has(x + nx * free, z + nz * free)) free += 0.25;
    for (const s of bars) free = Math.min(free, cross(x, z, nx, nz, s)?.t ?? FAR);
    let hit: Hit | null = null;
    let least = free;
    for (const s of kerbs) {
      const c = cross(x, z, nx, nz, s);
      if (!c || c.t >= least || c.steep < 0.6) continue;
      least = c.t;
      const deep = s.d0 + (s.d1 - s.d0) * c.f;
      hit = { end: Math.max(0, c.t - Math.max(0.17, deep) / c.steep + 0.06), pavement: deep, kerb: { n: s.n, at: s.at + s.long * c.f } };
    }
    for (const s of roads) {
      const c = cross(x, z, nx, nz, s);
      if (!c || c.steep < 0.5 || c.t >= free) continue;
      // a kerb lies before the middle of its road: only roads without one count here
      if (hit?.kerb && c.t > least) continue;
      const end = Math.max(0, c.t - s.half / c.steep) + 0.25;
      if (!hit?.kerb && hit && end >= hit.end) continue;
      hit = { end, pavement: null, kerb: null };
      least = Math.min(least, c.t);
    }
    return { free, hit };
  };

  const doors = [...q.doors, ...carports(q.buildings, (x, z, nx, nz) => look(x, z, nx, nz).hit?.end ?? null)].filter((d) => inTile(d.x, d.z));
  const out: Drive[] = [];
  const used = new Set<number>();
  for (const [i, first] of doors.entries()) {
    if (used.has(i)) continue;
    used.add(i);
    const { nx, nz } = first;
    const [ax, az] = [-nz, nx];
    const row = [{ d: first, u: 0 }];
    for (let grew = true; grew; ) {
      grew = false;
      for (const [j, d] of doors.entries()) {
        if (used.has(j) || d.nx * nx + d.nz * nz < 0.97 || Math.abs((d.x - first.x) * nx + (d.z - first.z) * nz) > 0.9) continue;
        const u = (d.x - first.x) * ax + (d.z - first.z) * az;
        if (!row.some((r) => Math.abs(u - r.u) < (r.d.wide + d.wide) / 2 + 1.6)) continue;
        used.add(j);
        row.push({ d, u });
        grew = true;
      }
    }
    const u0 = Math.min(...row.map((r) => r.u - r.d.wide / 2)) - SIDE;
    const u1 = Math.max(...row.map((r) => r.u + r.d.wide / 2)) + SIDE;
    const n = Math.max(4, Math.round((u1 - u0) / STRIP));
    const seen = Array.from({ length: n + 1 }, (_, k) => {
      const u = u0 + ((u1 - u0) * k) / n;
      // the front of a row is not quite straight: each lane begins at the door next to it
      const door = row.reduce((a, b) => (Math.abs(b.u - u) < Math.abs(a.u - u) ? b : a)).d;
      const step = (door.x - first.x) * nx + (door.z - first.z) * nz;
      const [x, z] = [first.x + ax * u + nx * step, first.z + az * u + nz * step];
      return { u, x, z, ...look(x, z, nx, nz) };
    });
    // a way out is where a car gets through between what stands left and right
    const open = seen.flatMap((s, k) => ([-2, -1, 0, 1, 2].every((o) => seen[Math.min(n, Math.max(0, k + o))]!.hit) ? [{ s, hit: s.hit! }] : []));
    if (!open.length) continue;
    const middle = (u0 + u1) / 2;
    const cost = (o: (typeof open)[number]): number => o.hit.end + 0.15 * Math.abs(o.s.u - middle);
    const way = open.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    const long = u1 - u0 > 7 && way.hit.end > APRON + 2;
    const centre = Math.min(u1 - WAY, Math.max(u0 + WAY, way.s.u));
    const lanes = seen.map((s): Lane => {
      const own = s.hit && s.hit.kerb?.n === way.hit.kerb?.n && Math.abs(s.hit.end - way.hit.end) < 2.5 ? s.hit.end : Math.min(way.hit.end, Math.max(0, s.free - 0.3));
      return { x: s.x, z: s.z, long: long && Math.abs(s.u - centre) > WAY + 0.01 ? Math.min(own, APRON) : own };
    });
    const ats = seen.flatMap((s, k) => (lanes[k]!.long > way.hit.end - 2.5 && s.hit?.kerb && s.hit.kerb.n === way.hit.kerb?.n ? [s.hit.kerb.at] : []));
    out.push({
      garages: row.length, nx, nz, lanes, pavement: way.hit.pavement,
      mouth: way.hit.kerb && ats.length ? { kerb: way.hit.kerb.n, from: Math.min(...ats), to: Math.max(...ats) } : null,
      red: Math.abs(Math.sin(first.x * 12.9898 + first.z * 78.233) * 43758.5453) % 1 < 0.45,
    });
  }
  return out;
}

/** A roof on posts is open all round: cars drive in where the road is nearest. */
function carports(buildings: DrivesInput['buildings'], endOf: (x: number, z: number, nx: number, nz: number) => number | null): GarageDoor[] {
  const out: GarageDoor[] = [];
  for (const { ring, fn } of buildings) {
    if (!CARPORT.test(fn ?? '')) continue;
    let area = 0;
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) area += ring[i * 2]! * ring[((i + 1) % n) * 2 + 1]! - ring[((i + 1) % n) * 2]! * ring[i * 2 + 1]!;
    // smaller ones roof a door or bins, larger ones are halls
    if (Math.abs(area / 2) < 11 || Math.abs(area / 2) > 140) continue;
    const turn = area > 0 ? 1 : -1;
    let best: { door: GarageDoor; end: number } | null = null;
    for (let i = 0; i < n; i++) {
      const [ax, az, bx, bz] = [ring[i * 2]!, ring[i * 2 + 1]!, ring[((i + 1) % n) * 2]!, ring[((i + 1) % n) * 2 + 1]!];
      const wide = Math.hypot(bx - ax, bz - az);
      if (wide < 2.3) continue;
      const [nx, nz] = [((bz - az) / wide) * turn, (-(bx - ax) / wide) * turn];
      const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
      const end = endOf(x, z, nx, nz);
      if (end !== null && (!best || end < best.end)) best = { door: { x, z, nx, nz, wide: Math.max(2.3, wide - 2 * SIDE) }, end };
    }
    if (best) out.push(best.door);
  }
  return out;
}

const FLUSH = 0.03;
/** The kerbs with the mouths of the drives lowered; those without one are the same objects. */
export function lowered(kerbs: readonly KerbLine[], drives: readonly Drive[]): KerbLine[] {
  return kerbs.map((k, n) => {
    const mouths = drives.flatMap((d) => (d.mouth?.kerb === n ? [d.mouth] : []));
    if (!mouths.length) return k;
    const at = [0];
    for (let i = 2; i + 1 < k.line.length; i += 2) at.push(at[at.length - 1]! + Math.hypot(k.line[i]! - k.line[i - 2]!, k.line[i + 1]! - k.line[i - 1]!));
    const end = at[at.length - 1]!;
    const places = [...new Set([...at, ...mouths.flatMap((m) => [m.from - 1, m.from, m.to, m.to + 1]).filter((s) => s > 0 && s < end)])].sort((a, b) => a - b);
    const out: KerbLine = { ...k, line: [], top: [], depth: [], drops: [...k.drops, ...mouths.map((m): [number, number, string] => [m.from, m.to, 'garage'])].sort((a, b) => a[0] - b[0]) };
    let i = 0;
    for (const s of places) {
      while (i < at.length - 2 && at[i + 1]! < s) i++;
      const f = Math.min(1, Math.max(0, (s - at[i]!) / (at[i + 1]! - at[i]! || 1)));
      const mix = (l: readonly number[], a = i, b = i + 1): number => l[a]! + (l[b]! - l[a]!) * f;
      out.line.push(mix(k.line, i * 2, i * 2 + 2), mix(k.line, i * 2 + 1, i * 2 + 3));
      let top = mix(k.top);
      for (const m of mouths) top = Math.min(top, FLUSH + Math.max(0, top - FLUSH) * Math.min(1, Math.max(0, m.from - s, s - m.to)));
      out.top.push(top);
      out.depth.push(mix(k.depth));
    }
    return out;
  });
}

/** The drive and its mouth on the road as strips: from, to and half the width. Nothing is put there. */
export function stripsOf(d: Drive): { ax: number; az: number; bx: number; bz: number; r: number }[] {
  const over = (d.pavement ?? 0) + 1.2;
  const most = Math.max(...d.lanes.map((l) => l.long));
  return d.lanes.map((l) => {
    const end = l.long > most - 2.5 ? l.long + over : l.long;
    return { ax: l.x, az: l.z, bx: l.x + d.nx * end, bz: l.z + d.nz * end, r: STRIP * 0.55 };
  });
}
