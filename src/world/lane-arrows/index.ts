// Lane arrows before junctions, from the open map's `turn:lanes` and, where the map is silent, from the ways out of the
// junction. WHICH arrow lies where is worked out beforehand (tools/traffic/lane_arrows.py, the region's
// content/traffic/lane-arrows.json); here each row is laid on the built street: spread between its real edges, clear of stop
// lines and crossings, at the height of the asphalt. The pieces join the other markings: same material, same mesh.
import type * as THREE from 'three';
import { geometryOf } from '../meshes';

/** x, z (middle of the street), driving direction in degrees clockwise from north, width of the street, lanes in both
 *  directions (0 = one-way street), arrows of the lanes from the left: `l|s|sr`; an empty word is a bare lane. */
export type ArrowRow = [number, number, number, number, number, string];
export interface ArrowData {
  credit: string;
  /** x0, z0, x1, z1: inside it the arrows of the baked world make way for these. */
  area: [number, number, number, number];
  squares: Record<string, ArrowRow[]>;
}
export interface Surface {
  geometry: THREE.BufferGeometry;
  kind: string;
}
export interface PlacedArrow {
  x: number;
  z: number;
  deg: number;
  word: string;
}

/** The size of the painted picture on the road, as in the bake. */
const [WIDE, LONG] = [1, 5];
/** Metres a row may move back, and then forward, to get clear of another marking. */
const MOVES = [0, 1, 2, 3, 4, 5, 6, 8, 10, -1, -2, -3, -4];
/** Clear of a stop line by so much. */
const CLEAR = 1;
/** The built edge counts if it is this near to where the map's width puts it: in a mouth or beside another street it is not. */
const EDGE = 1.3;
const CELL = 4;
const ABOVE = 0.005;

/** Pictures (mirrored or not) that make up an arrow. The kit has four; the others are put together from them. */
const PICTURES: Record<string, [kind: string, mirrored: boolean][]> = {
  l: [['arrow_left', false]],
  s: [['arrow_straight', false]],
  r: [['arrow_right', false]],
  sr: [['arrow_straightright', false]],
  ls: [['arrow_straightright', true]],
  lr: [['arrow_left', false], ['arrow_right', false]],
  lsr: [['arrow_straightright', false], ['arrow_straightright', true]],
};

/** Height of the uppermost of some triangles at a point; looks only near the given places. */
class Sheet {
  private cells = new Map<number, number[]>();
  private static key = (i: number, j: number): number => (i + 40000) * 80000 + j + 40000;

  constructor(near: readonly ArrowRow[], reach: number) {
    for (const [x, z] of near) {
      for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
        for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) this.cells.set(Sheet.key(i, j), []);
      }
    }
  }

  add(g: THREE.BufferGeometry): void {
    const [P, I] = [g.getAttribute('position'), g.index!];
    for (let k = 0; k < I.count; k += 3) {
      const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
      const [ax, bx, cx, az, bz, cz] = [P.getX(a), P.getX(b), P.getX(c), P.getZ(a), P.getZ(b), P.getZ(c)];
      const [i1, j1] = [Math.floor(Math.max(ax, bx, cx) / CELL), Math.floor(Math.max(az, bz, cz) / CELL)];
      let t: number[] | null = null;
      for (let i = Math.floor(Math.min(ax, bx, cx) / CELL); i <= i1; i++) {
        for (let j = Math.floor(Math.min(az, bz, cz) / CELL); j <= j1; j++) {
          this.cells.get(Sheet.key(i, j))?.push(...(t ??= [ax, P.getY(a), az, bx, P.getY(b), bz, cx, P.getY(c), cz]));
        }
      }
    }
  }

  at(x: number, z: number): number | null {
    const t = this.cells.get(Sheet.key(Math.floor(x / CELL), Math.floor(z / CELL)));
    let top: number | null = null;
    if (t) {
      for (let k = 0; k < t.length; k += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = [t[k]!, t[k + 1]!, t[k + 2]!, t[k + 3]!, t[k + 4]!, t[k + 5]!, t[k + 6]!, t[k + 7]!, t[k + 8]!];
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
        const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
        if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
        const y = u * ay + v * by + (1 - u - v) * cy;
        if (top === null || y > top) top = y;
      }
    }
    return top;
  }
}

const isRoad = (kind: string): boolean => (kind.startsWith('road_') || kind.startsWith('drive_') || kind === 'tram_bed') && !kind.endsWith('_edge');
const isInTheWay = (kind: string): boolean => kind === 'mark_area' || kind === 'mark_thirty' || kind === 'mark_bicycle';

/** Lays the rows on the streets of one square. `surfaces`: everything in its roads.glb and markings.glb. */
export function layArrows(rows: readonly ArrowRow[], surfaces: readonly Surface[]): { arrows: PlacedArrow[]; pieces: Surface[] } {
  const arrows: PlacedArrow[] = [];
  const pieces: Surface[] = [];
  if (!rows.length) return { arrows, pieces };
  const [road, paint] = [new Sheet(rows, 24), new Sheet(rows, 24)];
  for (const s of surfaces) {
    if (isRoad(s.kind)) road.add(s.geometry);
    else if (isInTheWay(s.kind)) paint.add(s.geometry);
  }
  const shapes = new Map<string, { position: number[]; normal: number[]; uv: number[]; uv1: number[]; index: number[] }>();

  for (const [x, z, deg, width, both, words] of rows) {
    const lanes = words.split('|');
    const [dx, dz] = [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)]; // forward; to the right is (−dz, dx)
    let best: { x: number; z: number; word: string }[] = [];
    const wanted = lanes.filter(Boolean).length;
    for (const back of MOVES) {
      const [mx, mz] = [x - dx * back, z - dz * back];
      if (road.at(mx, mz) === null) continue;
      const edge = (side: number): number => {
        let e = 0;
        while (e < width / 2 + EDGE && road.at(mx - dz * side * (e + 0.2), mz + dx * side * (e + 0.2)) !== null) e += 0.2;
        return Math.abs(e - width / 2) < EDGE ? e : width / 2;
      };
      const [left, right] = [edge(-1), edge(1)];
      const lane = (left + right) / (both || lanes.length);
      const first = both ? right - lane * lanes.length : -left;
      const row: typeof best = [];
      lanes.forEach((word, i) => {
        if (!PICTURES[word]) return;
        const off = first + lane * (i + 0.5);
        const [cx, cz] = [mx - dz * off, mz + dx * off];
        for (let a = -LONG / 2 - CLEAR; a <= LONG / 2 + CLEAR; a += 0.25) {
          for (const r of [-0.42, 0, 0.42]) {
            const [px, pz] = [cx + dx * a - dz * r, cz + dz * a + dx * r];
            if (paint.at(px, pz) !== null || (Math.abs(a) <= LONG / 2 && road.at(px, pz) === null)) return;
          }
        }
        row.push({ x: cx, z: cz, word });
      });
      if (row.length > best.length) best = row;
      if (best.length === wanted) break;
    }
    for (const a of best) {
      // two streets of the map may lie on the same asphalt
      if (arrows.some((o) => Math.hypot(o.x - a.x, o.z - a.z) < LONG + 1 && Math.abs((o.x - a.x) * dz - (o.z - a.z) * dx) < 1.2)) continue;
      arrows.push({ ...a, deg });
      const opacity = 0.8 + 0.15 * Math.abs(Math.sin(a.x * 12.9898 + a.z * 78.233)); // no two alike
      for (const [kind, mirrored] of PICTURES[a.word]!) {
        let s = shapes.get(kind);
        if (!s) shapes.set(kind, (s = { position: [], normal: [], uv: [], uv1: [], index: [] }));
        const STEPS = 10;
        const n = s.position.length / 3;
        for (let k = 0; k <= STEPS; k++) {
          for (let c = 0; c <= 2; c++) {
            const [f, r] = [(k / STEPS - 0.5) * LONG, (c / 2 - 0.5) * WIDE];
            const [px, pz] = [a.x + dx * f - dz * r, a.z + dz * f + dx * r];
            const y = road.at(px, pz) ?? road.at(a.x + dx * f, a.z + dz * f)!;
            s.position.push(px, y + ABOVE, pz);
            s.normal.push(0, 1, 0);
            s.uv.push(mirrored ? 1 - c / 2 : c / 2, k / STEPS);
            s.uv1.push(0, opacity);
            if (k < STEPS && c < 2) {
              const v = n + k * 3 + c;
              s.index.push(v, v + 1, v + 3, v + 1, v + 4, v + 3);
            }
          }
        }
      }
    }
  }
  for (const [kind, s] of shapes) {
    pieces.push({ kind: `mark_${kind}`, geometry: geometryOf({ position: [s.position, 3], normal: [s.normal, 3], uv: [s.uv, 2], uv1: [s.uv1, 2] }, s.index) });
  }
  return { arrows, pieces };
}

/** The rows of a square; null = this region or place has none of its own, the baked arrows stay. */
export function rowsOf(data: ArrowData | null, id: string, x0: number, z0: number): ArrowRow[] | null {
  if (!data || x0 < data.area[0] || z0 < data.area[1] || x0 >= data.area[2] || z0 >= data.area[3]) return null;
  return data.squares[id] ?? [];
}

/** The region's file, fetched with the first streets; null if the region has none. */
export async function loadArrows(): Promise<ArrowData | null> {
  const files = import.meta.glob('@region/content/traffic/lane-arrows.json', { import: 'default' });
  const load = Object.values(files)[0];
  return load ? ((await load()) as ArrowData) : null;
}
