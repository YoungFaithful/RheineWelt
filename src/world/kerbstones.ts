// Kerbs as single stones (switch `realPavements`): granite about a metre long with a rounded front edge and open joints, half
// as long in tight bends, along a line without the kinks of the map; lowered at drives, crossings and corners as the baked
// kerb is; and two rows of setts as a gutter in front. Built from edges.json when a tile loads and drawn with the kinds of
// streets.ts in place of the baked kerb and gutter. Only for the eye: the solid kerb stays. Pure maths.
import * as THREE from 'three';
import type { KerbLine } from '../core/types';
import { geometryOf } from './meshes';

type HeightAt = (x: number, z: number) => number | null;

/** Gutter above the terrain, metres (LIFT of tools/bake/roads_geom.py). */
const LIFT = 0.012;
const STEP = 0.25;
/** How far the smooth line may leave the baked one: the road and the paving beside it stay where they are. */
const OFF = 0.045;
/** Width of a stone, and of stone and joint behind it. */
export const STONE = { wide: 0.168, back: 0.195, joint: 0.004 };
const GUTTER = 0.34;

export interface KerbCourse {
  /** Every STEP metres: x, z, unit normal away from the road, height of the stone's top above the gutter. */
  x: number[];
  z: number[];
  nx: number[];
  nz: number[];
  top: number[];
}

/** The kerb line in even steps, its kinks smoothed away; both ends stay. */
export function courseOf(k: Pick<KerbLine, 'line' | 'top'>, step = STEP): KerbCourse | null {
  const n0 = k.line.length / 2;
  const at = [0];
  for (let i = 1; i < n0; i++) at.push(at[i - 1]! + Math.hypot(k.line[i * 2]! - k.line[i * 2 - 2]!, k.line[i * 2 + 1]! - k.line[i * 2 - 1]!));
  const length = at[n0 - 1]!;
  if (!(length > 0.4)) return null;
  const n = Math.max(2, Math.round(length / step)) + 1;
  const [x, z, top]: number[][] = [[], [], []];
  for (let i = 0, j = 0; i < n; i++) {
    const s = (length * i) / (n - 1);
    while (j < n0 - 2 && at[j + 1]! < s) j++;
    const f = Math.min(1, Math.max(0, (s - at[j]!) / (at[j + 1]! - at[j]! || 1)));
    x!.push(k.line[j * 2]! + (k.line[j * 2 + 2]! - k.line[j * 2]!) * f);
    z!.push(k.line[j * 2 + 1]! + (k.line[j * 2 + 3]! - k.line[j * 2 + 1]!) * f);
    top!.push(k.top[j]! + (k.top[j + 1]! - k.top[j]!) * f);
  }
  const [x0, z0] = [x!.slice(), z!.slice()];
  // a pull towards the middle of the neighbours and a slightly stronger push back: kinks go, bends keep their radius
  for (let round = 0; round < 60; round++) {
    const pull = round % 2 ? -0.52 : 0.5;
    const [px, pz] = [x!.slice(), z!.slice()];
    for (let i = 1; i < n - 1; i++) {
      x![i] = px[i]! + pull * ((px[i - 1]! + px[i + 1]!) / 2 - px[i]!);
      z![i] = pz[i]! + pull * ((pz[i - 1]! + pz[i + 1]!) / 2 - pz[i]!);
    }
  }
  for (let i = 0; i < n; i++) {
    const [dx, dz] = [x![i]! - x0[i]!, z![i]! - z0[i]!];
    const d = Math.hypot(dx, dz);
    if (d > OFF) [x![i], z![i]] = [x0[i]! + (dx * OFF) / d, z0[i]! + (dz * OFF) / d];
  }
  const [nx, nz]: number[][] = [[], []];
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
    const [ux, uz] = [x![b]! - x![a]!, z![b]! - z![a]!];
    const l = Math.hypot(ux, uz) || 1;
    nx!.push(-uz / l);
    nz!.push(ux / l);
  }
  return { x: x!, z: z!, nx: nx!, nz: nz!, top: top! };
}

/** Where stones end, as places in the course: a metre each, half of it where the line bends more than a hand's width per stone. */
export function cutsOf(c: KerbCourse, step = STEP): number[] {
  const [n, whole] = [c.x.length, Math.round(1 / step)];
  const cuts = [0];
  while (cuts[cuts.length - 1]! < n - 1) {
    const a = cuts[cuts.length - 1]!;
    const b = Math.min(n - 1, a + whole);
    const turn = Math.abs(Math.asin(Math.max(-1, Math.min(1, c.nx[a]! * c.nz[b]! - c.nz[a]! * c.nx[b]!))));
    let next = turn > 0.13 ? Math.min(n - 1, a + whole / 2) : b;
    if (n - 1 - next < whole / 2) next = n - 1;
    cuts.push(next);
  }
  return cuts;
}

const seed = (x: number, z: number): number => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

class Mesh {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private mask: number[] = [];
  private idx: number[] = [];
  point(p: readonly [number, number, number], n: readonly [number, number, number], u: number, v: number, dirt: number): number {
    this.pos.push(...p);
    this.nrm.push(...n);
    this.uv.push(u, v);
    this.mask.push(dirt, 1);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, d, a, d, c);
  }
  done(kind: string): { kind: string; geometry: THREE.BufferGeometry }[] {
    return this.idx.length ? [{ kind, geometry: geometryOf({ position: [this.pos, 3], normal: [this.nrm, 3], uv: [this.uv, 2], uv1: [this.mask, 2] }, this.idx) }] : [];
  }
}

/** Stones and gutter of all kerbs of a tile. u = metres across, v = stones (kerb) or metres (gutter) along. */
export function kerbstones(kerbs: readonly KerbLine[], heightAt: HeightAt): { kind: string; geometry: THREE.BufferGeometry }[] {
  const [stones, gutter] = [new Mesh(), new Mesh()];
  for (const k of kerbs) {
    const c = courseOf(k);
    if (!c) continue;
    const cuts = cutsOf(c);
    let count = Math.floor(seed(c.x[0]!, c.z[0]!) * 200);
    let before: number[] | null = null;
    for (let s = 0; s + 1 < cuts.length; s++, count++) {
      const [a, b] = [cuts[s]!, cuts[s + 1]!];
      const long = Math.hypot(c.x[b]! - c.x[a]!, c.z[b]! - c.z[a]!) || 1;
      // laid by hand: a few millimetres in height and line from stone to stone
      const [up, out] = [(seed(c.x[a]!, c.z[a]!) - 0.5) * 0.005, (seed(c.z[a]!, c.x[a]!) - 0.5) * 0.006];
      for (const end of [0, 1]) {
        const i = end ? b : a;
        const f = (end ? -1 : 1) * (STONE.joint / long);
        const [px, pz] = [c.x[i]! + (c.x[b]! - c.x[a]!) * f, c.z[i]! + (c.z[b]! - c.z[a]!) * f];
        const [nx, nz, top] = [c.nx[i]!, c.nz[i]!, c.top[i]!];
        const round = Math.min(0.022, top * 0.45);
        const at = (d: number, h: number, ground = false): [number, number, number] => {
          const [x, z] = [px + nx * (d + out), pz + nz * (d + out)];
          return [x, (heightAt(x, z) ?? 0) + (ground ? h : LIFT + h + up), z];
        };
        const v = count + (end ? 0.9999 : 0.0001);
        const front = [-nx, 0, -nz] as const;
        const row = [
          stones.point(at(0, -0.05, true), front, 0, v, 0.9),
          stones.point(at(0.005, top - round), front, top + 0.05 - round, v, 0.35),
          stones.point(at(0.005 + round * 0.35, top - round * 0.3), [-nx * 0.7, 0.71, -nz * 0.7], top + 0.05 - round * 0.4, v, 0.1),
          stones.point(at(0.005 + round, top), [0, 1, 0], 0.2, v, 0.05),
          stones.point(at(STONE.back, top + 0.002), [0, 1, 0], 0.2 + STONE.back - 0.005 - round, v, 0.1),
        ];
        // end 0 also closes the joint to the stone before
        if (before) for (let q = 0; q < row.length - 1; q++) stones.quad(before[q]!, before[q + 1]!, row[q]!, row[q + 1]!);
        before = row;
      }
    }
    let last: [number, number] | null = null;
    let along = 0;
    for (let i = 0; i < c.x.length; i++) {
      if (i) along += Math.hypot(c.x[i]! - c.x[i - 1]!, c.z[i]! - c.z[i - 1]!);
      // every metre in the straight, every step in a bend
      if (i % 4 && i < c.x.length - 1 && Math.abs(c.nx[i]! * c.nz[Math.max(0, i - 2)]! - c.nz[i]! * c.nx[Math.max(0, i - 2)]!) < 0.02) continue;
      const at = (d: number, h: number): [number, number, number] => {
        const [x, z] = [c.x[i]! + c.nx[i]! * d, c.z[i]! + c.nz[i]! * d];
        return [x, (heightAt(x, z) ?? 0) + h, z];
      };
      const row: [number, number] = [gutter.point(at(-GUTTER, LIFT + 0.001), [0, 1, 0], 0, along, 0.35), gutter.point(at(0.012, LIFT - 0.006), [0, 1, 0], GUTTER + 0.012, along, 0.75)];
      if (last) gutter.quad(last[0], last[1], row[0], row[1]);
      last = row;
    }
  }
  return [...stones.done('kerb'), ...gutter.done('gutter_sett')];
}

/** Lowered stretches where cars cross the pavement: middle line, for the paving behind (streets.ts). */
export function drivesOf(kerbs: readonly KerbLine[]): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const k of kerbs) {
    if (k.behind !== 'pavement') continue;
    for (const [from, to, why] of k.drops) {
      if (why !== 'driveway' && why !== 'garage') continue;
      let at = 0;
      for (let i = 0; i * 2 + 3 < k.line.length; i++) {
        const [ax, az, bx, bz] = [k.line[i * 2]!, k.line[i * 2 + 1]!, k.line[i * 2 + 2]!, k.line[i * 2 + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        for (let s = Math.max(from, at); s <= Math.min(to, at + l); s += 0.15) out.push({ x: ax + ((bx - ax) * (s - at)) / (l || 1), z: az + ((bz - az) * (s - at)) / (l || 1) });
        at += l;
      }
    }
  }
  return out;
}
