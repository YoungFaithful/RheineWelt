// No fence stands in water. The railings the map has on a bridge run along the edges of its deck, and the baked fences put them on the
// ground below: garden fences stood in the harbour. The deck's own railing comes with the bridge's model, so a mapped one over water goes.
// Of any other fence the stretch in the water is cut out. Walls stay: basins and moats have them. Pure.
import type { GroundAt, RoadLine, WaterShape } from '../../core/types';
import type { BarrierFile, BarrierRun } from './plan';

/** Ground this many metres over the lowest within `ROUND` metres is a filled bank: the railing of a small bridge stands on it, as it should. */
const FILLED = 0.9;
const ROUND = [4, 7, 10];

type Way = Pick<RoadLine, 'line' | 'width'> & { bridge?: unknown };

/** Metres beside the mapped half width where a railing still is the deck's. */
const BESIDE = 3.5;
/** So much of a run has to lie along a bridge, and so many metres of it over water. */
const ALONG = 0.8;
const WET = 2;
const STEP = 0.5;
/** Metres from the bank at which a fence stands in the water: nearer, line and bank are not that exact. */
const OFF = 1;
/** What is left between two cuts and shorter than this goes too. */
const REST = 1;
const ROW = 8;
const FENCE = /^(rail|low_rail|tube|rails2|weld|chain|picket|board|jaeger|guard2?)$/;

function onDeck(ways: readonly Way[], x: number, z: number): boolean {
  return ways.some(({ line, width }) => {
    const reach = (width || 3) / 2 + BESIDE;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
      const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
      if (t >= 0 && t <= 1 && Math.hypot(x - ax - dx * t, z - az - dz * t) < reach) return true;
    }
    return false;
  });
}

/** Is a point in mapped water, an area or a river that is a line with a width? A river has thousands of corners, so all lies in rows of `ROW` metres. */
function waterOf(water: readonly WaterShape[]): (x: number, z: number) => boolean {
  type Rows = Map<number, number[]>;
  const put = (rows: Rows, from: number, to: number, side: readonly number[]): void => {
    for (let r = Math.floor(from / ROW); r <= Math.floor(to / ROW); r++) {
      const row = rows.get(r);
      if (row) row.push(...side);
      else rows.set(r, side.slice());
    }
  };
  const areas = water.flatMap(({ rings }) => {
    if (!rings?.length) return [];
    const rows: Rows = new Map();
    for (const g of rings) for (let i = 0, j = g.length - 2; i < g.length; j = i, i += 2) put(rows, Math.min(g[i + 1]!, g[j + 1]!), Math.max(g[i + 1]!, g[j + 1]!), [g[i]!, g[i + 1]!, g[j]!, g[j + 1]!]);
    return [rows];
  });
  const streams: Rows = new Map();
  for (const { line, rings, width = 0 } of water) {
    if (rings?.length || !line || width < 2 * OFF) continue;
    for (let i = 0; i + 3 < line.length; i += 2) put(streams, Math.min(line[i + 1]!, line[i + 3]!) - width / 2, Math.max(line[i + 1]!, line[i + 3]!) + width / 2, [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!, width / 2]);
  }
  return (x, z) => {
    const row = Math.floor(z / ROW);
    const l = streams.get(row) ?? [];
    for (let i = 0; i < l.length; i += 5) {
      const [ax, az, dx, dz] = [l[i]!, l[i + 1]!, l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < l[i + 4]!) return true;
    }
    return areas.some((rows) => {
      const s = rows.get(row) ?? [];
      let is = false;
      for (let i = 0; i < s.length; i += 4) if (s[i + 1]! > z !== s[i + 3]! > z && x < ((s[i + 2]! - s[i]!) * (z - s[i + 1]!)) / (s[i + 3]! - s[i + 1]!) + s[i]!) is = !is;
      return is;
    });
  };
}

/** The pieces of a fence on land; the run itself when it nowhere stands in water. */
function onLand(run: BarrierRun, inWater: (x: number, z: number) => boolean): BarrierRun[] {
  const { line } = run;
  const wetAt = (x: number, z: number): boolean => inWater(x, z) && [[OFF, 0], [-OFF, 0], [0, OFF], [0, -OFF]].every(([a, b]) => inWater(x + a!, z + b!));
  const parts: number[][] = [];
  let part: number[] = [];
  let cut = false;
  const end = (): void => {
    if (part.length > 2) parts.push(part);
    part = [];
  };
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
    for (let k = 0; k < n; k++) {
      const at = (t: number): [number, number] => [ax + ((bx - ax) * t) / n, az + ((bz - az) * t) / n];
      if (wetAt(...at(k + 0.5))) {
        cut = true;
        end();
        continue;
      }
      if (!part.length) part.push(...at(k));
      // the corners of the map, and the last point before a cut
      if (k === n - 1) part.push(bx, bz);
      else if (wetAt(...at(k + 1.5))) part.push(...at(k + 1));
    }
  }
  end();
  if (!cut) return [run];
  const { whole: _, ...plain } = run;
  const long = (l: readonly number[]): number => l.reduce((sum, v, i) => (i > 1 && i % 2 === 0 ? sum + Math.hypot(v - l[i - 2]!, l[i + 1]! - l[i - 1]!) : sum), 0);
  return parts.filter((l) => long(l) >= REST).map((l) => ({ ...plain, line: l }));
}

/** Does the ground go on here at the height of the bank, though the map has water? So it is where a brook runs through a pipe below a path. */
function filled(x: number, z: number, groundAt: GroundAt): boolean {
  const here = groundAt(x, z);
  if (here === null) return false;
  for (const r of ROUND) for (let k = 0; k < 12; k++) {
    const there = groundAt(x + r * Math.cos((k * Math.PI) / 6), z + r * Math.sin((k * Math.PI) / 6));
    if (there !== null && here - there > FILLED) return true;
  }
  return false;
}

/** The fences of a tile without what would stand in its water. `groundAt`: with it the railings of small bridges on filled ground stay. */
export function outOfWater(file: BarrierFile, ways: readonly Way[], water: readonly WaterShape[], groundAt?: GroundAt): BarrierFile {
  const wet = water.filter((w) => !w.tunnel);
  if (!wet.length) return file;
  const inWater = waterOf(wet);
  const decks = ways.filter((w) => w.bridge);
  const along = ({ line, from }: BarrierRun): 'deck' | 'filled' | null => {
    if (from !== 'map' || !decks.length) return null;
    let [all, beside, over, high] = [0, 0, 0, 0];
    for (let i = 0; i + 3 < line.length; i += 2) {
      const long = Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
      for (let m = STEP / 2; m < long; m += STEP) {
        const [x, z] = [line[i]! + ((line[i + 2]! - line[i]!) * m) / long, line[i + 1]! + ((line[i + 3]! - line[i + 1]!) * m) / long];
        all++;
        if (!onDeck(decks, x, z)) continue;
        beside++;
        if (!inWater(x, z)) continue;
        over++;
        if (groundAt && filled(x, z, groundAt)) high++;
      }
    }
    if (beside < all * ALONG || over * STEP < WET) return null;
    return high > over / 2 ? 'filled' : 'deck';
  };
  const runs = file.runs.flatMap((r) => {
    if (!FENCE.test(r.t)) return [r];
    const on = along(r);
    return on === 'filled' ? [r] : on ? [] : onLand(r, inWater);
  });
  return runs.length === file.runs.length && runs.every((r, i) => r === file.runs[i]) ? file : { ...file, runs };
}
