// Puts the small bridges of a tile together from one set of parts (switch `bridgeKit`, shape.ts), in place of what the world's
// files have there: loose blocks below the deck, a flat underside, parapets with open ends, setts in arcs. The deck keeps its heights
// and its solids. Drawn with the materials of the other bridges, so there is no program more.
import * as THREE from 'three';
import list from '@region/content/bridges.json';
import type { BoxCollision } from '../../core/types';
import { isOn } from '../../core/switches';
import { geometryOf } from '../meshes';
import { cutGeometry, type Outline } from '../openings';
import { partInside } from '../clip';
import { inTriangles } from '../mend/known-paving';
import { buildBridge, deckOf, Frame, KIT, pavedApron, pavedDeck, type BridgeData, type Part } from './shape';

const BRIDGES = list.bridges as unknown as readonly BridgeData[];
export const kitOn = (): boolean => isOn('bridgeKit');
const inTile = (tile: string): readonly BridgeData[] => BRIDGES.filter((b) => b.tile === tile);
/** What the files have of a bridge of bricks; the paving is dealt with by itself. */
const OLD = new Set(['brick', 'concrete', 'concrete_light']);

/** Outlines of what the building data has of these bridges once more: whole boxes round thin walls, a little short at their ends, where they meet others. */
export function partsGone(tile: string, buildings: readonly { id: string; ring: readonly number[] }[]): number[][] {
  if (!kitOn()) return [];
  return inTile(tile).flatMap((b) => b.gone ?? []).flatMap(({ house }) => {
    const ring = buildings.find((h) => h.id === house)?.ring;
    if (!ring) return [];
    // its longest side gives the direction
    let far = 0;
    let f = new Frame([0, 0], [1, 0]);
    for (let i = 0; i < ring.length; i += 2) for (let k = 0; k < i; k += 2) {
      const d = Math.hypot(ring[i]! - ring[k]!, ring[i + 1]! - ring[k + 1]!);
      if (d > far) [far, f] = [d, new Frame([ring[k]!, ring[k + 1]!], [ring[i]!, ring[i + 1]!])];
    }
    const at = Array.from({ length: ring.length / 2 }, (_, i) => f.of(ring[i * 2]!, ring[i * 2 + 1]!));
    const [s0, s1, t0, t1] = [Math.min(...at.map((p) => p[0])) + 0.45, Math.max(...at.map((p) => p[0])) - 0.45, Math.min(...at.map((p) => p[1])) - 0.08, Math.max(...at.map((p) => p[1])) + 0.08];
    return [([[s0, t0], [s1, t0], [s1, t1], [s0, t1]] as const).flatMap(([s, t]) => { const [x, , z] = f.to([s, t, 0]); return [x, z]; })];
  });
}

/** Ids of the buildings that are parts of these bridges. */
export const partIds = (): ReadonlySet<string> => new Set(kitOn() ? BRIDGES.flatMap((b) => b.gone ?? []).map((g) => g.house) : []);

/** Height of the way at (s, t), from the triangles of its paving; beside them the nearest corner counts. */
export function heights(f: Frame, meshes: readonly { position: ArrayLike<number>; index: ArrayLike<number> }[], limit: readonly number[]): (s: number, t: number) => number {
  type Corner = [s: number, t: number, y: number];
  const near: [Corner, Corner, Corner][] = [];
  for (const { position, index } of meshes) {
    const of = (i: number): Corner => [...f.of(position[i * 3]!, position[i * 3 + 2]!), position[i * 3 + 1]!];
    for (let k = 0; k < index.length; k += 3) {
      const t: [Corner, Corner, Corner] = [of(index[k]!), of(index[k + 1]!), of(index[k + 2]!)];
      if (t.some((p) => p[0] > -6 && p[0] < f.length + 12 && Math.abs(p[1]) < 9)) near.push(t);
    }
  }
  return (s, across) => {
    const t = Math.min(limit[1]!, Math.max(limit[0]!, across));
    let [best, y] = [Infinity, 0];
    for (const [a, b, c] of near) {
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((b[1] - c[1]) * (s - c[0]) + (c[0] - b[0]) * (t - c[1])) / d;
      const v = ((c[1] - a[1]) * (s - c[0]) + (a[0] - c[0]) * (t - c[1])) / d;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) return u * a[2] + v * b[2] + (1 - u - v) * c[2];
      for (const p of [a, b, c]) {
        const r = Math.hypot(p[0] - s, p[1] - t);
        if (r < best) [best, y] = [r, p[2]];
      }
    }
    return y;
  };
}

const read = (g: THREE.BufferGeometry): { position: number[]; index: ArrayLike<number> } => {
  const P = g.getAttribute('position');
  return { position: Array.from({ length: P.count * 3 }, (_, i) => P.getComponent(Math.floor(i / 3), i % 3)), index: g.index!.array };
};

const meshOf = (p: Part, kind: string): THREE.Mesh => {
  const g = geometryOf({ position: [p.position, 3], normal: [p.normal, 3], uv: [p.uv, 2], uv1: [p.uv1, 2] }, p.index);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g);
  m.name = 'kit';
  m.userData.kind = kind;
  return m;
};

/** Level grass behind the old bank walls, for the material of the ground: corners of four-sided pieces, each a grid; null = none here. */
export function turfOf(tile: string, corner: { x0: number; z0: number; size: number }, groundAt: (x: number, z: number) => number | null): THREE.BufferGeometry | null {
  const [pos, uv, over, idx]: number[][] = [[], [], [], []];
  const N = 8;
  for (const { ring, y } of kitOn() ? inTile(tile).flatMap((b) => b.turf ?? []) : []) {
    // the sides 0-1 and 3-2 run along the wall; beyond both ends it falls to the ground
    const at = (u: number, v: number): [number, number] => [0, 1].map((k) => (ring[k]! * (1 - u) + ring[2 + k]! * u) * (1 - v) + (ring[6 + k]! * (1 - u) + ring[4 + k]! * u) * v) as [number, number];
    const first = pos!.length / 3;
    for (let i = -1; i <= N + 1; i++) for (let k = 0; k <= 3; k++) {
      const [x, z] = at(i < 0 ? -0.12 : i > N ? 1.02 : i / N, k / 3);
      pos!.push(x, i < 0 || i > N ? (groundAt(x, z) ?? y) - 0.05 : y, z);
      uv!.push((x - corner.x0) / corner.size, 1 - (z - corner.z0) / corner.size);
      over!.push(1.5);
    }
    for (let i = 0; i < N + 2; i++) for (let k = 0; k < 3; k++) {
      const a = first + i * 4 + k;
      idx!.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
    }
  }
  if (!idx!.length) return null;
  const g = geometryOf({ position: [pos!, 3], uv: [uv!, 2], waterOver: [over!, 1], waterSheet: [new Array(over!.length * 4).fill(0), 4] }, idx!);
  g.computeVertexNormals();
  if (g.getAttribute('normal').getY(5) < 0) {
    g.setIndex([...g.index!.array].reverse());
    g.computeVertexNormals();
  }
  g.computeBoundingSphere();
  return g;
}

/** Outline of the setts before a bridge, in triangles and world metres. */
const apronOf = (b: BridgeData): Outline[] => {
  const f = new Frame(b.from, b.to);
  const A = b.apron ?? [];
  return inTriangles(Array.from({ length: A.length / 2 }, (_, i) => { const [x, , z] = f.to([A[i * 2]!, A[i * 2 + 1]!, 0]); return [x, z]; }).flat());
};

/** Where the setts before these bridges lie: the streets' own pieces there go. */
export const apronsIn = (tile: string): Outline[] => (kitOn() ? inTile(tile).flatMap(apronOf) : []);

/** Changes the structures of a tile as they come from the file; what one bumps into beside them. */
export function layKit(tile: string, scene: THREE.Object3D, groundAt?: (x: number, z: number) => number | null): BoxCollision[] {
  const boxes: BoxCollision[] = [];
  if (LIFTS.some((l) => l.tile === tile)) for (const o of scene.children as THREE.Mesh[]) {
    const P = o.geometry.getAttribute('position');
    const { position } = read(o.geometry);
    liftDecks(tile, position);
    for (let i = 0; i < P.count; i++) P.setY(i, position[i * 3 + 1]!);
  }
  for (const b of inTile(tile)) {
    const f = new Frame(b.from, b.to);
    const old = [...scene.children] as THREE.Mesh[];
    const decks = old.filter((o) => o.userData.kind === b.deck);
    if (!decks.length) {
      console.warn(`bridge kit: no deck "${b.deck}" for ${b.id}`);
      continue;
    }
    const [lo, hi] = [b.edges[0]!, b.edges[1]!];
    const brick = b.kind === 'arch' ? KIT.thick : 0;
    const top = heights(f, decks.map((o) => read(o.geometry)), [lo + brick + 0.02, hi - brick - 0.02]);
    const { parts, boxes: solid } = buildBridge(b, top);
    if (b.kind === 'arch') for (const o of old) if (OLD.has(String(o.userData.kind))) without(o.geometry, f, [b.parapet[0]! - 1.3, b.parapet[1]! + 1.3], [lo - 0.2, hi + 0.2]);
    if (b.deck.endsWith('_sett')) {
      const row = pavedDeck(b, top);
      const [s0, s1] = deckOf(b);
      const ring: Outline = ([[s0, lo], [s1, lo], [s1, hi], [s0, hi]] as const).map(([s, t]) => { const [x, , z] = f.to([s, t, 0]); return [x, z] as const; });
      for (const o of old) if (String(o.userData.kind).startsWith(b.deck)) cutGeometry(o.geometry, [ring, ...apronOf(b)]);
      scene.add(meshOf(row, 'gutter_sett'));
      const wide = groundAt ? pavedApron(b, top, (s, t) => { const [x, , z] = f.to([s, t, 0]); return groundAt(x, z) ?? top(s, t); }) : null;
      if (wide) {
        const whole = meshOf(wide, 'gutter_sett').geometry;
        for (const o of apronOf(b)) {
          const part = partInside(whole, o);
          if (!part) continue;
          const m = new THREE.Mesh(part);
          m.name = 'kit';
          m.userData.kind = 'gutter_sett';
          scene.add(m);
        }
      }
    }
    for (const [kind, p] of parts.by) scene.add(meshOf(p, kind));
    boxes.push(...solid);
  }
  return boxes;
}

interface Lift { tile: string; from: number[]; to: number[]; middle: number; half: number; by: number }
const LIFTS = list.lift as readonly Lift[];

/** Straightens the decks that sag in the files: corners (x, y, z in turn, world metres), drawn or solid. */
export function liftDecks(tile: string, v: { length: number; [i: number]: number }): void {
  if (!kitOn()) return;
  for (const l of LIFTS) {
    if (l.tile !== tile) continue;
    const f = new Frame(l.from, l.to);
    for (let i = 0; i < v.length; i += 3) {
      const [s, t] = f.of(v[i]!, v[i + 2]!);
      const u = (s - l.middle) / l.half;
      if (Math.abs(u) < 1 && Math.abs(t) < 1.9) v[i + 1] = v[i + 1]! + l.by * (1 - u * u);
    }
  }
}

/** Takes the triangles out whose middle lies in a piece along the bridge. */
function without(g: THREE.BufferGeometry, f: Frame, s: readonly [number, number], t: readonly [number, number]): void {
  const P = g.getAttribute('position');
  const I = g.index!.array;
  const keep: number[] = [];
  for (let k = 0; k < I.length; k += 3) {
    const c = [I[k]!, I[k + 1]!, I[k + 2]!];
    const [a, b] = f.of(c.reduce((n, i) => n + P.getX(i), 0) / 3, c.reduce((n, i) => n + P.getZ(i), 0) / 3);
    if (a < s[0] || a > s[1] || b < t[0] || b > t[1]) keep.push(...c);
  }
  if (keep.length < I.length) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(keep), 1));
}
