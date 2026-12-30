// Red cycle paths beside pavements (switch `cyclePaths`): what each mapped stretch looks like. Pure, without three.js.
//
// The stretches (region file `traffic/cycle-paths.json`, made by tools/traffic/cycle_paths.py) say where the map has a path of its
// own for bicycles, how wide it is, what it is made of and in what condition path and street are. The map names no colour; the
// town's classic is a dull red: concrete stones in the pavement, or asphalt where the map says so. Lanes on the carriageway are a line.

export interface Stretch {
  way: string;
  /** As the map names it. */
  surface: 'asphalt' | 'paving';
  width: number;
  /** No footway beside it. */
  alone: boolean;
  /** 0 = new, 1 = worn out. */
  age: number;
  /** Middle, x, z, x, z …; the walkers are to the right of it. */
  line: number[];
  /** Trees near it: x, z, height. */
  trees: [number, number, number][];
}

/** `tar`: the black seam where two kinds of asphalt meet. */
export type Laid = 'cycle_asphalt' | 'cycle_paving' | 'cycle_grey' | 'cycle_tar' | 'cycle_line';

/** A piece of path between two lines across it. Corners: street side and walkers' side at its begin, walkers' side and street side at its end. */
export interface Cell {
  outline: [[number, number], [number, number], [number, number], [number, number]];
  kind: Laid;
  /** Metres along the stretch at its begin and end, counted from a start of its own for every stretch. */
  from: number;
  to: number;
  width: number;
  age: number;
  trees: readonly [number, number, number][];
}

/** Metres: the row of setts or the white line towards the walkers, laid into their side; length of a cell; the seam. */
export const BORDER = 0.2;
const STEP = 1.5;
const SEAM = 0.05;

export function hash(...v: number[]): number {
  let h = 2166136261;
  for (const x of v) h = Math.imul(h ^ Math.round(x * 10), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export const laidIn = (s: Pick<Stretch, 'surface'>): 'cycle_asphalt' | 'cycle_paving' => (s.surface === 'asphalt' ? 'cycle_asphalt' : 'cycle_paving');

/**
 * Where the red ends and the path goes on in grey asphalt: at the end of a stretch when the junction there was built anew, and in
 * the middle where a pipe was laid over the whole width. The older the path, the more often.
 */
export function greyPieces(s: Pick<Stretch, 'line' | 'age'>, long: number): [number, number][] {
  const [x, z] = [s.line[0]!, s.line[1]!];
  const out: [number, number][] = [];
  if (long < 25) return out;
  const often = 0.25 + 0.45 * s.age;
  const most = long * 0.22;
  if (hash(x, z, 1) < often) out.push([0, Math.min(most, 6 + 12 * hash(x, z, 2))]);
  if (hash(x, z, 3) < often) out.push([long - Math.min(most, 6 + 12 * hash(x, z, 4)), long]);
  if (long > 70 && hash(x, z, 5) < often) {
    const at = long * (0.35 + 0.3 * hash(x, z, 6));
    out.push([at, at + 5 + 7 * hash(x, z, 7)]);
  }
  return out;
}

interface Station {
  x: number;
  z: number;
  /** To the right, long enough to keep the width in a bend. */
  nx: number;
  nz: number;
}

export function lengthOf(line: readonly number[]): number {
  let l = 0;
  for (let i = 0; i + 3 < line.length; i += 2) l += Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
  return l;
}

/** A place on the middle; the direction across turns evenly through each corner of the line. */
function stationsOf(line: readonly number[]): (s: number) => Station {
  const n = line.length / 2;
  const at = [0];
  for (let i = 1; i < n; i++) at.push(at[i - 1]! + Math.hypot(line[i * 2]! - line[i * 2 - 2]!, line[i * 2 + 1]! - line[i * 2 - 1]!));
  const point = (s: number): [number, number] => {
    let i = 0;
    while (i < n - 2 && at[i + 1]! < s) i++;
    const f = (s - at[i]!) / (at[i + 1]! - at[i]! || 1);
    return [line[i * 2]! + (line[i * 2 + 2]! - line[i * 2]!) * f, line[i * 2 + 1]! + (line[i * 2 + 3]! - line[i * 2 + 1]!) * f];
  };
  return (s) => {
    const [[ax, az], [bx, bz], [x, z]] = [point(Math.max(0, s - 0.75)), point(Math.min(at[n - 1]!, s + 0.75)), point(s)];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    return { x, z, nx: -(bz - az) / l, nz: (bx - ax) / l };
  };
}

export function cellsOf(s: Stretch): Cell[] {
  const long = lengthOf(s.line);
  if (long < 1) return [];
  const spot = stationsOf(s.line);
  const red = laidIn(s);
  const grey = red === 'cycle_asphalt' ? greyPieces(s, long) : []; // stones are laid again as they were
  const seams = grey.flat().filter((v) => v > 0.5 && v < long - 0.5);
  const cuts = [...seams.flatMap((v) => [v - SEAM / 2, v + SEAM / 2])];
  const n = Math.max(1, Math.round(long / STEP));
  for (let i = 0; i <= n; i++) {
    const v = (long * i) / n;
    if (cuts.every((c) => Math.abs(c - v) > 0.2)) cuts.push(v);
  }
  cuts.sort((a, b) => a - b);
  // the marks of wear follow these metres: they differ from stretch to stretch
  const start = Math.floor(hash(s.line[0]!, s.line[1]!, 9) * 900);
  const [inner, outer] = [s.width / 2, s.width / 2 + (s.alone || red === 'cycle_paving' ? 0 : BORDER)];
  return cuts.slice(1).map((to, i): Cell => {
    const from = cuts[i]!;
    const mid = (from + to) / 2;
    const [a, b] = [spot(from), spot(to)];
    const across = (p: Station, d: number): [number, number] => [p.x + p.nx * d, p.z + p.nz * d];
    const kind: Laid = seams.some((v) => Math.abs(v - mid) < SEAM / 2) ? 'cycle_tar' : grey.some(([g0, g1]) => mid > g0 && mid < g1) ? 'cycle_grey' : red;
    return { outline: [across(a, -inner), across(a, outer), across(b, outer), across(b, -inner)], kind, from: start + from, to: start + to, width: s.width, age: s.age, trees: s.trees };
  });
}

/** 0 to 1: how much of a tree there is at a spot. Above a half its roots lift the path, below that its shade keeps it damp. */
export function treeAt(trees: readonly (readonly [number, number, number])[], x: number, z: number): number {
  let most = 0;
  for (const [tx, tz, high] of trees) {
    const reach = 2 + Math.min(4, high * 0.2);
    most = Math.max(most, (1 - Math.hypot(tx - x, tz - z) / reach) * Math.min(1, high / 14));
  }
  return most;
}

/** The line that parts a lane for bicycles on the carriageway from the cars. */
export interface Lane {
  way: string;
  /** Cars may cross it: strokes and gaps of a metre, narrow. Else broad and unbroken. */
  broken: boolean;
  line: number[];
}

export function strokesOf(l: Lane): Cell[] {
  const long = lengthOf(l.line);
  const spot = stationsOf(l.line);
  const half = (l.broken ? 0.12 : 0.25) / 2;
  const out: Cell[] = [];
  for (let from = 0; from + 0.5 < long; from += l.broken ? 2 : 1) {
    const to = Math.min(long, from + 1);
    const [a, b] = [spot(from), spot(to)];
    const across = (p: Station, d: number): [number, number] => [p.x + p.nx * d, p.z + p.nz * d];
    out.push({ outline: [across(a, -half), across(a, half), across(b, half), across(b, -half)], kind: 'cycle_line', from, to, width: half * 2, age: 0, trees: [] });
  }
  return out;
}
