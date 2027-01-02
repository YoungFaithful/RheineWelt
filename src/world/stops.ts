// Where people wait for a bus the ground is paved from the kerb to the back of the shelter, as long as the bus is; the baked streets
// often have a strip of grass there. The strip takes the slabs of the pavement next to it, a tree in it keeps a square of its own.
// Guiding stones for blind people run along the kerb and across to the front door. The posts stay where they are: the ground comes to
// them. Pure; `realPavements`.
import * as THREE from 'three';
import { Squares } from './lines';
import type { AreaShape, KerbLine, PointObject } from '../core/types';
import { Sheet, partInside } from './clip';
import { boxOf, cutGeometry, inside, meet, type Outline } from './openings';
import type { Surface } from './seams';
import type { Rest } from './tiles/pace';

/** A stretch of kerb where buses stop: its line in the direction of travel, and how deep people stand behind it. */
export interface Stand {
  id: string;
  line: [number, number][];
  /** Unit normals at the points of the line, away from the road. */
  out: [number, number][];
  deep: number[];
  /** Point of the line where the front door opens. */
  door: number;
  /** No pavement here: a bank of grass behind the kerb. */
  bank: boolean;
  /** Laid as a chequerboard of dark and pale stones. */
  check?: boolean;
}

/** Metres: how far a platform or post may stand from its kerb; how long a bus is where the map knows no platform; from the post to the front of the bus. */
const NEAR = 7;
const BUS = 13;
const FRONT = 1;
/** Shorter pieces of kerb than this are not worth paving. */
const LEAST = 4;
/** A platform or post may be drawn so far onto the road. */
const ONTO = 0.8;
/** A tree keeps a square of so many metres. */
const PIT = 1.5;
/** Guiding stones, metres: width of the strip, square at the door (along, away from the kerb), its distance from the kerb line; and the door behind the front of the bus. */
const GUIDE = { wide: 0.6, long: 1.2, deep: 0.9, off: 0.5, door: 2 };
const STEP = 1;
/** Paving on a bank begins behind the kerbstone and lies so high above the ground, metres. */
const BEHIND = 0.12;
const LIFT = 0.03;
const GAP = 3;

interface Foot {
  s: number;
  d: number;
}
/** Nearest place on a line: metres along it and beside it (positive: behind the kerb). */
function footOn(line: readonly number[], x: number, z: number): Foot {
  let [best, at, s, d] = [Infinity, 0, 0, 0];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) continue;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (l * l)));
    const [ex, ez] = [x - ax - dx * t, z - az - dz * t];
    const far = Math.hypot(ex, ez);
    if (far < best) [best, s, d] = [far, at + l * t, ex * -dz + ez * dx >= 0 ? far : -far];
    at += l;
  }
  return { s, d };
}
const lengthOf = (line: readonly number[]): number => {
  let l = 0;
  for (let i = 0; i + 3 < line.length; i += 2) l += Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
  return l;
};

function standOn(id: string, k: KerbLine, from: number, to: number, reach: number): Stand | null {
  const length = lengthOf(k.line);
  let front = to;
  for (const [a, b] of k.drops) if (a < to && b > to) front = a;
  // no narrow piece of grass between it and the drive next to it
  for (const [a, b] of k.drops) {
    // … whose setts are laid over the end of it
    if (a > front - 1 && a - front < GAP) to = Math.max(to, (a + b) / 2);
    if (b < from && from - b < GAP) from = (a + b) / 2;
  }
  const [a, b] = [Math.max(0, from), Math.min(length, to)];
  if (b - a < LEAST) return null;
  const n = Math.max(2, Math.ceil((b - a) / STEP) + 1);
  const line: [number, number][] = [];
  const deep: number[] = [];
  let [i, at] = [0, 0];
  for (let q = 0; q < n; q++) {
    const s = a + ((b - a) * q) / (n - 1);
    for (;;) {
      const l = Math.hypot(k.line[i * 2 + 2]! - k.line[i * 2]!, k.line[i * 2 + 3]! - k.line[i * 2 + 1]!);
      if (at + l >= s || i * 2 + 5 >= k.line.length) {
        const f = Math.min(1, Math.max(0, (s - at) / (l || 1)));
        line.push([k.line[i * 2]! + (k.line[i * 2 + 2]! - k.line[i * 2]!) * f, k.line[i * 2 + 1]! + (k.line[i * 2 + 3]! - k.line[i * 2 + 1]!) * f]);
        deep.push(Math.max(k.depth[i]! + (k.depth[i + 1]! - k.depth[i]!) * f, reach));
        break;
      }
      at += l;
      i++;
    }
  }
  const out = line.map((_, q): [number, number] => {
    const [p, r] = [line[Math.max(0, q - 1)]!, line[Math.min(n - 1, q + 1)]!];
    const l = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1;
    return [-(r[1] - p[1]) / l, (r[0] - p[0]) / l];
  });
  const step = (b - a) / (n - 1);
  return { id, line, out, deep, door: Math.max(0, Math.min(n - 1, Math.round((front - GUIDE.door - a) / step))), bank: k.behind === 'bank' };
}

/** Does a house stand behind the stop, on its own side of the street? */
function lived(s: Stand, buildings: readonly { ring: number[] }[]): boolean {
  const q = Math.floor(s.line.length / 2);
  const [[x, z], [nx, nz]] = [s.line[q]!, s.out[q]!];
  return buildings.some(({ ring }) => {
    for (let i = 0; i < ring.length; i += 2) {
      const [dx, dz] = [ring[i]! - x, ring[i + 1]! - z];
      const [deep, side] = [dx * nx + dz * nz, Math.abs(dx * nz - dz * nx)];
      if (deep > 0 && deep < 30 && side < 20) return true;
    }
    return false;
  });
}

/** The stands of a tile. Kerbs run with the paving to their right as traffic does, so the front of a bus is the end of the line. */
export function standsOf(kerbs: readonly KerbLine[], areas: readonly AreaShape[], points: readonly PointObject[], buildings: readonly { ring: number[] }[] = []): Stand[] {
  const shelters = points.filter((p) => p.kind === 'shelter' && p.type === 'public_transport');
  const beside = (x: number, z: number): { k: KerbLine; foot: Foot } | null => {
    let best: { k: KerbLine; foot: Foot } | null = null;
    for (const k of kerbs) {
      const foot = footOn(k.line, x, z);
      // on its own side of the road, not on the one across
      if (foot.d > -ONTO && Math.abs(foot.d) < Math.abs(best?.foot.d ?? NEAR)) best = { k, foot };
    }
    return best;
  };
  /** Back wall of the shelters on this stretch. */
  const roof = (k: KerbLine, from: number, to: number): number => Math.max(0, ...shelters.map((p) => footOn(k.line, p.x, p.z)).filter((f) => f.s > from && f.s < to && f.d > 0 && f.d < NEAR).map((f) => f.d + 1.1));
  const out: Stand[] = [];
  const known: { x: number; z: number }[] = [];
  for (const a of areas) {
    if (a.kind !== 'platform' || !a.lines?.some((l) => l.mode === 'bus') || !a.rings[0]) continue;
    const ring = a.rings[0];
    const corners = Array.from({ length: ring.length / 2 }, (_, i) => ({ x: ring[i * 2]!, z: ring[i * 2 + 1]! }));
    const at = beside(corners.reduce((s, p) => s + p.x, 0) / corners.length, corners.reduce((s, p) => s + p.z, 0) / corners.length);
    if (!at) continue;
    const feet = corners.map((p) => footOn(at.k.line, p.x, p.z));
    const [from, to] = [Math.min(...feet.map((f) => f.s)), Math.max(...feet.map((f) => f.s))];
    const stand = standOn(a.id, at.k, from, to, Math.max(...feet.map((f) => Math.min(f.d, NEAR)), roof(at.k, from, to)));
    if (!stand) continue;
    // a platform built and drawn as a place of its own, paved by its tag, with a shelter, where the town begins behind it
    stand.check = /^(paving_stones|sett)$/.test(a.surface ?? '') && !stand.bank && shelters.some((p) => Math.abs(footOn([...ring, ring[0]!, ring[1]!], p.x, p.z).d) < 4) && lived(stand, buildings);
    out.push(stand);
    known.push(...corners);
  }
  for (const p of points) {
    if (p.kind !== 'bus_stop' || known.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 25)) continue;
    const at = beside(p.x, p.z);
    if (!at) continue;
    const [from, to] = [at.foot.s + FRONT - BUS, at.foot.s + FRONT];
    const stand = standOn(p.id, at.k, from, to, Math.max(Math.min(at.foot.d + 0.5, NEAR), roof(at.k, from, to)));
    if (stand) out.push(stand);
  }
  return out;
}

/** Between two lines beside the kerb, metres behind it, from one place of the stand to another. */
function strips({ line, out }: Stand, from: (q: number) => number, to: (q: number) => number, a = 0, b = line.length - 1): Outline[] {
  const at = (q: number, d: number): [number, number] => [line[q]![0] + out[q]![0] * d, line[q]![1] + out[q]![1] * d];
  return Array.from({ length: b - a }, (_, i) => [at(a + i, from(a + i)), at(a + i, to(a + i)), at(a + i + 1, to(a + i + 1)), at(a + i + 1, from(a + i + 1))] as const);
}
export const groundOf = (s: Stand): Outline[] => strips(s, () => 0, (q) => s.deep[q]!);

/** Turns the grass of the stands into slabs, in place: gives the new pieces, to be laid like the pavement. The whole stand is a kind of its own, without the trenches and patches of other pavements. `rest` lets a picture through in between. */
export async function paveStands(surfaces: readonly Surface[], stands: readonly Stand[], trees: readonly { x: number; z: number }[], rest: Rest = () => undefined): Promise<Surface[]> {
  const verges = surfaces.filter((s) => /^(verge_|bank_grass|pave_slabs$)/.test(s.kind));
  const laid = stands.filter((s) => !s.bank).flatMap((s) => groundOf(s).map((o) => ({ o, as: s.check ? 'pave_check' : 'pave_stand' })));
  const all = laid.map((l) => l.o);
  if (!verges.length || !all.length) return [];
  const pits = stands.flatMap(({ line: [first], out: [n] }) => {
    if (!first || !n) return [];
    const [hx, hz] = [(n[0] * PIT) / 2, (n[1] * PIT) / 2];
    return trees.filter((t) => Math.hypot(t.x - first[0], t.z - first[1]) < 40).map(({ x, z }): Outline => [[x + hx - hz, z + hz + hx], [x - hx - hz, z - hz + hx], [x - hx + hz, z - hz - hx], [x + hx + hz, z + hz - hx]]);
  });
  const made: Surface[] = [];
  for (const { geometry, kind } of verges) {
    if (kind.endsWith('_edge')) continue;
    const sheet = new Sheet(geometry);
    for (const { o, as } of laid) {
      await rest();
      const part = partInside(sheet, o);
      if (!part) continue;
      const own = kind === 'pave_slabs' ? [] : pits.filter((p) => meet(boxOf(p), boxOf(o)));
      for (const pit of own) {
        const kept = partInside(part, pit);
        if (kept) made.push({ geometry: kept, kind });
      }
      if (kind === 'pave_slabs') {
        made.push({ geometry: part, kind: as });
        continue;
      }
      cutGeometry(part, own);
      const M = part.getAttribute('uv1');
      for (let k = 0; M && k < M.count; k++) M.setXY(k, 0.1, 1);
      made.push({ geometry: part, kind: as });
    }
  }
  for (const { geometry } of verges) {
    await rest();
    cutGeometry(geometry, all);
  }
  return made;
}

/** Paving for the stands on a bank, where the streets have no pavement to go on with: it lies on the ground, whose grass goes. */
export function bankStands(surfaces: readonly Surface[], stands: readonly Stand[], heightAt: (x: number, z: number) => number | null): Surface[] {
  const made: Surface[] = [];
  for (const s of stands) {
    if (!s.bank) continue;
    const holes = groundOf(s);
    for (const { geometry, kind } of surfaces) if (/^(bank_|verge_)/.test(kind)) cutGeometry(geometry, holes);
    const ACROSS = Math.max(2, Math.ceil(Math.max(...s.deep) / 0.5));
    const [pos, uv, mask, index]: [number[], number[], number[], number[]] = [[], [], [], []];
    let along = 0;
    s.line.forEach(([x, z], q) => {
      if (q) along += Math.hypot(x - s.line[q - 1]![0], z - s.line[q - 1]![1]);
      for (let c = 0; c <= ACROSS; c++) {
        const d = BEHIND + ((s.deep[q]! - BEHIND) * c) / ACROSS;
        const [px, pz] = [x + s.out[q]![0] * d, z + s.out[q]![1] * d];
        pos.push(px, (heightAt(px, pz) ?? 0) + LIFT, pz);
        uv.push(d, along);
        mask.push(0.1, 1);
        if (!q || !c) continue;
        const [k, w] = [q * (ACROSS + 1) + c, ACROSS + 1];
        index.push(k - w - 1, k - w, k - 1, k - 1, k - w, k);
      }
    });
    const geometry = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', pos, 3], ['uv', uv, 2], ['uv1', mask, 2]] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    geometry.setIndex(index).computeVertexNormals();
    made.push({ geometry, kind: 'pave_stand' });
  }
  return made;
}

/** Guiding stones at the front door, laid into the slabs: a square where one gets in and a strip from there across the pavement. After the slabs have their rows. `rest` lets a picture through in between. */
export async function guideStones(surfaces: readonly Surface[], stands: readonly Stand[], rest: Rest = () => undefined): Promise<Surface[]> {
  if (!stands.length) return [];
  const made: Surface[] = [];
  const holes: Outline[] = [];
  const slabs: Sheet[] = [];
  for (const s of surfaces) {
    if (!/^(pave_slabs|pave_stand|pave_check|pave_blocks|bank_paved)$/.test(s.kind)) continue;
    slabs.push(new Sheet(s.geometry));
    await rest();
  }
  for (const { line, out, deep, door: q } of stands) {
    const [[x, z], [nx, nz], back] = [line[q]!, out[q]!, deep[q]!];
    if (back < 2) continue;
    const box = (u: number, d0: number, d1: number): Outline => {
      const at = (a: number, d: number): [number, number] => [x + nz * a + nx * d, z - nx * a + nz * d];
      return [at(-u, d0), at(u, d0), at(u, d1), at(-u, d1)];
    };
    const [door, across] = [box(GUIDE.long / 2, GUIDE.off, GUIDE.off + GUIDE.deep), box(GUIDE.wide / 2, GUIDE.off + GUIDE.deep, back + 0.3)];
    for (const [o, ribs] of [[door, 0], [across, 1]] as const) {
      let laid = false;
      for (const sheet of slabs) {
        const part = partInside(sheet, o);
        if (!part) continue;
        laid = true;
        const [P, U, M] = [part.getAttribute('position'), part.getAttribute('uv'), part.getAttribute('uv1')];
        for (let k = 0; k < P.count; k++) {
          const [dx, dz] = [P.getX(k) - x, P.getZ(k) - z];
          const [along, off] = [dx * nz - dz * nx + 0.3 * 40, dx * nx + dz * nz - GUIDE.off];
          // the ribs lie along the kerb where one gets in, along the way on the strip
          if (ribs) U?.setXY(k, along + GUIDE.wide / 2, off);
          else U?.setXY(k, off, along);
          M?.setXY(k, 0.1, 1);
        }
        made.push({ geometry: part, kind: 'guide_slabs' });
      }
      if (laid) holes.push(o);
      await rest();
    }
  }
  for (const { geometry } of slabs) {
    cutGeometry(geometry, holes);
    await rest();
  }
  return made;
}

/** Where stands and driveways are paved, per tile: nothing grows there. */
const paved = new Map<string, Outline[]>();
/** Metres from its first corner within which an outline is looked at. */
const REACHED = 12;
/**
 * The same outlines by the squares in which they are looked at: the grass asks for every point it looks at, so one look at one
 * square has to do.
 */
const squares = new Squares<Outline>(REACHED);
const reachOf = (o: Outline): [number, number, number, number] => [o[0]![0] - REACHED, o[0]![0] + REACHED, o[0]![1] - REACHED, o[0]![1] + REACHED];

export function keepStands(tile: string, stands: readonly Stand[], bands: readonly Outline[] = []): void {
  for (const o of paved.get(tile) ?? []) squares.drop(...reachOf(o), o);
  paved.delete(tile);
  if (!stands.length && !bands.length) return;
  const list = [...stands.flatMap(groundOf), ...bands];
  paved.set(tile, list);
  for (const o of list) squares.add(...reachOf(o), o);
}

export function isStand(x: number, z: number): boolean {
  for (const o of squares.in(squares.of(x), squares.of(z))) if (Math.abs(o[0]![0] - x) < REACHED && Math.abs(o[0]![1] - z) < REACHED && inside(o, x, z)) return true;
  return false;
}
