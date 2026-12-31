// Pieces of deck where two bakes left a bridge open between them (switch `deckGaps`). The map is cut at its kilometre lines, and
// at some of them the deck of one bake ends before the other one begins: one sees and falls through. The files of the world stay
// as they are; the pieces come in with their tile, drawn (bridges.ts) and solid (tiles/stream.ts). Numbers in the region's
// content/bridges/gaps.json.
import * as THREE from 'three';
import data from '@region/content/bridges/gaps.json';
import { isOn } from '../core/switches';
import { join } from './riverside/bank';
import type { NearFiles } from './tiles/near';
import type { Triangles } from './tiles/solids';

type Point = readonly [x: number, y: number, z: number];

export interface DeckPiece {
  /** What it is, for the reader. */
  at: string;
  /** The tile whose bake left it out. */
  tile: string;
  /** Kind of its surface, as in the streets. */
  top: string;
  /** Metres from the surface to the underside. */
  thick: number;
  /** Rows across the deck, one after the other along it, as many points in each, from left to right. */
  rows: Point[][];
  /** Between these two rows a railing stands on the left edge. */
  rail?: [number, number];
}

export const PIECES = data.pieces as unknown as DeckPiece[];

/** Heights of the bars over the deck and of the whole railing, thickness of its steel, distance of the posts, metres. */
const BARS = [0.38, 0.72, 1.05] as const;
const STEEL = 0.05;
const POSTS = 2.3;

interface Sheet extends Triangles {
  uv: Float32Array;
}

/** Triangles with corners of their own per quad, so that every face is lit flat. */
class Faces {
  private v: number[] = [];
  private i: number[] = [];
  private uv: number[] = [];

  /** Seen from the side on which a, b, c, d run anticlockwise. `u`, `s`: metres across and along at a and c. */
  quad(a: Point, b: Point, c: Point, d: Point, [u0, s0]: readonly [number, number], [u1, s1]: readonly [number, number]): void {
    const n = this.v.length / 3;
    this.v.push(...a, ...b, ...c, ...d);
    this.uv.push(u0, s0, u0, s1, u1, s1, u1, s0);
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  box(from: Point, to: Point, side: Point, up: number): void {
    const [a, b] = [from, to].map((p) => [0, 1, 2, 3].map((k): Point => {
      const [w, h] = [k === 0 || k === 3 ? -0.5 : 0.5, k < 2 ? 0 : up];
      return [p[0] + side[0] * w, p[1] + h, p[2] + side[2] * w];
    })) as [Point[], Point[]];
    for (let k = 0; k < 4; k++) this.quad(a[k]!, a[(k + 1) % 4]!, b[(k + 1) % 4]!, b[k]!, [0, 0], [STEEL, 1]);
  }

  sheet(): Sheet {
    return { vertices: Float32Array.from(this.v), indices: Uint32Array.from(this.i), uv: Float32Array.from(this.uv) };
  }
}

const flat = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[2] - a[2]);
const down = ([x, y, z]: Point, by: number): Point => [x, y - by, z];

/** The faces of a piece by kind. Its two ends stay open: there the baked decks go on. Pure. */
export function sheetsOf(p: DeckPiece): Map<string, Sheet> {
  const [top, under, sides] = [new Faces(), new Faces(), new Faces()];
  let along = 0;
  for (let r = 0; r + 1 < p.rows.length; r++) {
    const [near, far] = [p.rows[r]!, p.rows[r + 1]!];
    const next = along + flat(near[0]!, far[0]!);
    let across = 0;
    for (let c = 0; c + 1 < near.length; c++) {
      const [a, b, q, d] = [near[c]!, near[c + 1]!, far[c + 1]!, far[c]!];
      const right = across + flat(a, b);
      top.quad(a, b, q, d, [across, along], [right, next]);
      under.quad(down(a, p.thick), down(d, p.thick), down(q, p.thick), down(b, p.thick), [across, along], [right, next]);
      across = right;
    }
    const last = near.length - 1;
    for (const [a, b] of [[far[0]!, near[0]!], [near[last]!, far[last]!]] as const) sides.quad(a, down(a, p.thick), down(b, p.thick), b, [0, along], [p.thick, next]);
    along = next;
  }
  const out = new Map([[p.top, top.sheet()], ['soffit', under.sheet()], ['concrete', sides.sheet()]]);
  if (p.rail) out.set('steel_rail', railing(p.rows.slice(p.rail[0], p.rail[1] + 1)));
  return out;
}

function railing(rows: Point[][]): Sheet {
  const f = new Faces();
  for (let r = 0; r + 1 < rows.length; r++) {
    const [near, far] = [rows[r]!, rows[r + 1]!];
    const width = flat(near[0]!, near[1]!);
    /** A hand inwards from the edge. */
    const inside = (k: 0 | 2): number => ((near[1]![k] - near[0]![k]) / width) * 0.08;
    const [a, b] = [near[0]!, far[0]!].map((q): Point => [q[0] + inside(0), q[1], q[2] + inside(2)]) as [Point, Point];
    const long = flat(a, b);
    const on: Point = [((b[0] - a[0]) / long) * STEEL, 0, ((b[2] - a[2]) / long) * STEEL];
    const side: Point = [-on[2], 0, on[0]];
    for (const h of BARS) f.box(down(a, STEEL - h), down(b, STEEL - h), side, STEEL);
    const n = Math.max(1, Math.round(long / POSTS));
    for (let k = 0; k < n; k++) {
      const foot = [0, 1, 2].map((i) => a[i]! + ((b[i]! - a[i]!) * k) / n) as unknown as Point;
      f.box(foot, [foot[0] + on[0], foot[1], foot[2] + on[2]], side, BARS[2]);
    }
  }
  return f.sheet();
}

const piecesIn = (tile: string): DeckPiece[] => (isOn('deckGaps') ? PIECES.filter((p) => p.tile === tile) : []);

/** The pieces of a tile as solid walls and floors, with its houses and bridges. */
export function closeDecks(tile: string, f: Pick<NearFiles, 'walls'>): void {
  for (const p of piecesIn(tile)) for (const s of sheetsOf(p).values()) f.walls = f.walls ? join(f.walls, s) : s;
}

/** The pieces of a tile as meshes like those of its `bridges.glb`: named by their kind. */
export function deckMeshes(tile: string): THREE.Mesh[] {
  return piecesIn(tile).flatMap((p) => [...sheetsOf(p)].map(([kind, s]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.vertices, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2));
    g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(s.uv.length), 2));
    g.setIndex(new THREE.BufferAttribute(s.indices, 1));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g);
    mesh.name = 'deck piece';
    mesh.userData.kind = kind;
    return mesh;
  }));
}
