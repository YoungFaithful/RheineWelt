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
type Rest = () => Promise<void> | undefined;
export interface PlacedArrow {
  x: number;
  z: number;
  deg: number;
  word: string;
}

/** Length of an arrow, and how much longer than wide it is drawn: a driver sees it at a flat angle. */
const LONG = 5;
const STRETCH = 3;
/** Metres a row may move back, and then forward, to get clear of another marking. */
const MOVES = [0, 1, 2, 3, 4, 5, 6, 8, 10, -1, -2, -3, -4];
/** Clear of a stop line by so much. */
const CLEAR = 1;
/** The built street may lie this far to the side of the map's middle line … */
const ASIDE = 3;
/** … if it is as wide as the map says, but for this. Else one edge counts alone if it is within EDGE of its place: in a mouth or beside another street it is not. */
const AS_WIDE = 1.6;
const EDGE = 1.3;
/** Metres before and behind a row where a painted lane line is looked for: longer than the gap between two dashes. */
const LOOK = 5;
/** A painted lane is this wide; a double line or the strip beside an edge line is none. */
const LANE = [1.9, 5.2] as const;
const CELL = 4;
const ABOVE = 0.005;

type Point = [right: number, forward: number];
const WORDS = ['l', 's', 'r', 'ls', 'lr', 'sr', 'lsr'];

/** The outline of an arrow as triangles, in metres from its middle. Drawn in a space squeezed by STRETCH, so that shaft, arms and heads all lengthen alike. */
function shapeOf(word: string): [Point, Point, Point][] {
  const out: [Point, Point, Point][] = [];
  const top = LONG / STRETCH;
  const [thin, head, tip] = [0.085, 0.24, 0.4]; // half the shaft, half a head, length of a turning head
  const quad = (a: Point, b: Point, c: Point, d: Point): void => void out.push([a, b, c], [a, c, d]);
  const shaft = (to: number): void => {
    for (let k = 0; k < 8; k++) quad([-thin, (to * k) / 8], [thin, (to * k) / 8], [thin, (to * (k + 1)) / 8], [-thin, (to * (k + 1)) / 8]);
  };
  const pointed = ([x, y]: Point, [dx, dy]: Point, half: number, long: number): void => {
    const at = (f: number, side: number): Point => [x + dx * long * f + dy * side * half * (1 - f), y + dy * long * f - dx * side * half * (1 - f)];
    for (let k = 0; k < 4; k++) quad(at(k / 4, -1), at(k / 4, 1), at((k + 1) / 4, 1), at((k + 1) / 4, -1));
  };
  /** leaves the shaft at `from` and bends to the side */
  const arm = (side: number, from: number, to: number): void => {
    const [bx, by] = [side * 0.27, to + 0.05];
    const at = (t: number): { p: Point; d: Point } => {
      const [dx, dy] = [2 * t * bx, 2 * (1 - t) * (to - from) + 2 * t * (by - to)];
      const l = Math.hypot(dx, dy);
      return { p: [t * t * bx, (1 - t) ** 2 * from + 2 * t * (1 - t) * to + t * t * by], d: [dx / l, dy / l] };
    };
    for (let k = 0; k < 8; k++) {
      const [a, b] = [at(k / 8), at((k + 1) / 8)];
      const beside = ({ p, d }: typeof a, s: number): Point => [p[0] + d[1] * thin * s, p[1] - d[0] * thin * s];
      quad(beside(a, -1), beside(a, 1), beside(b, 1), beside(b, -1));
    }
    const end = at(1);
    pointed(end.p, end.d, head, tip);
  };
  const on = word.includes('s');
  const high = top - head - 0.08;
  shaft(on ? top - 0.6 : high - 0.33);
  if (on) pointed([0, top - 0.6], [0, 1], head, 0.6);
  for (const [k, side] of [['l', -1], ['r', 1]] as const) if (word.includes(k)) arm(side, on ? 0.33 : high - 0.33, on ? 0.68 : high);
  const wide = out.flat().map((q) => q[0]);
  const mid = (Math.min(...wide) + Math.max(...wide)) / 2;
  return out.map((t) => t.map(([x, y]) => [x - mid, y * STRETCH - LONG / 2]) as [Point, Point, Point]);
}
const SHAPES = new Map(WORDS.map((w) => [w, shapeOf(w)]));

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

  async add(g: THREE.BufferGeometry, rest: Rest): Promise<void> {
    const [P, I] = [g.getAttribute('position'), g.index!];
    for (let k = 0; k < I.count; k += 3) {
      if (k % 3000 === 0) await rest();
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

/** Middles of the lanes of a row, from the lane lines and edges that are there; null = the lines do not tell. */
function paintedLanes(lines: Sheet, x: number, z: number, dx: number, dz: number, [left, right]: readonly [number, number], n: number, both: number, lane: number): number[] | null {
  const bounds = [-left];
  let from: number | null = null;
  for (let o = -left; o <= right; o += 0.1) {
    let hit = false;
    for (let a = -LOOK; a <= LOOK && !hit; a += 1) hit = lines.at(x + dx * a - dz * o, z + dz * a + dx * o) !== null;
    if (hit) from ??= o;
    else if (from !== null) {
      bounds.push((from + o - 0.1) / 2);
      from = null;
    }
  }
  bounds.push(right);
  const found = bounds.slice(1).flatMap((b, i) => (b - bounds[i]! >= LANE[0] && b - bounds[i]! <= LANE[1] ? [[bounds[i]!, b] as const] : []));
  if (both ? found.length < n : found.length !== n) return null;
  const own = found.slice(-n); // ours are the ones at the right-hand kerb
  if (own.at(-1)![1] - own[0]![0] > lane * n * 1.35) return null; // no line in the middle of the street
  return own.map(([a, b]) => (a + b) / 2);
}

/** Lays the rows on the streets of one square. `surfaces`: everything in its roads.glb and markings.glb. `rest` is awaited between
 *  the steps, so that a square that comes while driving does not hold up the picture. */
export async function layArrows(rows: readonly ArrowRow[], surfaces: readonly Surface[], rest: Rest = () => undefined): Promise<{ arrows: PlacedArrow[]; pieces: Surface[] }> {
  const arrows: PlacedArrow[] = [];
  const pieces: Surface[] = [];
  if (!rows.length) return { arrows, pieces };
  const [road, paint, lines] = [new Sheet(rows, 24), new Sheet(rows, 24), new Sheet(rows, 24)];
  for (const s of surfaces) {
    if (isRoad(s.kind)) await road.add(s.geometry, rest);
    else if (isInTheWay(s.kind)) await paint.add(s.geometry, rest);
    else if (s.kind === 'mark_line') await lines.add(s.geometry, rest);
  }
  const s = { position: [] as number[], normal: [] as number[], uv: [] as number[], uv1: [] as number[], index: [] as number[] };

  for (const [x, z, deg, width, both, words] of rows) {
    const lanes = words.split('|');
    const [dx, dz] = [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)]; // forward; to the right is (−dz, dx)
    let best: { x: number; z: number; word: string }[] = [];
    const wanted = lanes.filter(Boolean).length;
    for (const back of MOVES) {
      await rest();
      const [mx, mz] = [x - dx * back, z - dz * back];
      if (road.at(mx, mz) === null) continue;
      const edge = (side: number): number => {
        let e = 0;
        while (e < width / 2 + ASIDE && road.at(mx - dz * side * (e + 0.2), mz + dx * side * (e + 0.2)) !== null) e += 0.2;
        return e;
      };
      let [left, right] = [edge(-1), edge(1)];
      const built = [left, right] as const;
      if (Math.abs(left + right - width) > AS_WIDE) [left, right] = [left, right].map((e) => (Math.abs(e - width / 2) < EDGE ? e : width / 2)) as [number, number];
      const lane = (left + right) / (both || lanes.length);
      const first = both ? right - lane * lanes.length : -left;
      const painted = paintedLanes(lines, mx, mz, dx, dz, built, lanes.length, both, lane);
      const row: typeof best = [];
      lanes.forEach((word, i) => {
        if (!SHAPES.has(word)) return;
        const off = painted?.[i] ?? first + lane * (i + 0.5);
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
      const middle = road.at(a.x, a.z)!;
      for (const corners of SHAPES.get(a.word)!) {
        // on the far side of the outline the corners run the other way round
        const [[ar, af], [br, bf], [cr, cf]] = corners;
        const turned = (br - ar) * (cf - af) - (bf - af) * (cr - ar) < 0;
        for (const [r, f] of turned ? [corners[0], corners[2], corners[1]] : corners) {
          const [px, pz] = [a.x + dx * f - dz * r, a.z + dz * f + dx * r];
          s.index.push(s.position.length / 3);
          s.position.push(px, (road.at(px, pz) ?? middle) + ABOVE, pz);
          s.normal.push(0, 1, 0);
          s.uv.push(px, pz); // metres, as the other painted areas: the wear differs from arrow to arrow
          s.uv1.push(0, opacity);
        }
      }
    }
  }
  if (s.index.length) pieces.push({ kind: 'mark_area', geometry: geometryOf({ position: [s.position, 3], normal: [s.normal, 3], uv: [s.uv, 2], uv1: [s.uv1, 2] }, s.index) });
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
