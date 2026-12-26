// Where the Rhine is when it stands higher or lower than the world was surveyed (docs/dev/river-level.md). Pure: reads
// content/water/river.json (made by the region's tools/water/river.py) and shapes the heights of one tile.
//
// The rule of the whole game stays: where there is water, the terrain is its surface. So a rise lifts the terrain where
// the river is and where it gets to, and a fall lowers it as far as the bed allows. How much water stands there is kept
// beside it: + metres of water, − metres of dry bed or bank above the water, 0 = the river has no say there.

export interface RiverFile {
  /** Metres the river was let rise by, to find where it gets to. */
  rise: number;
  level: { x: number; z: number; step: number; wide: number; cm: number[] };
  tiles: Record<string, { wet?: string; bed?: string }>;
}

/** Steps of `bed` and cells of `wet` along the edge of a tile. */
const CELLS = 50;
const FINE = 125;
/** Metres per letter of `bed`. */
const BED = 0.2;
/** The surveyed surface may lie this far above the river's mean surface there. */
const FLAT = 0.3;

/** `A40CB3` → 0 forty times, 2, 1 three times. */
export function unpack(text: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let at = 0;
  for (const [, letter, times] of text.matchAll(/([A-Z])(\d*)/g)) {
    const n = times ? Number(times) : 1;
    out.fill(letter!.charCodeAt(0) - 65, at, at + n);
    at += n;
  }
  if (at !== length) throw new Error(`river.json: ${at} cells instead of ${length}`);
  return out;
}

interface Reach {
  wet: Uint8Array | null;
  bed: Uint8Array | null;
}

export class River {
  private known = new Map<string, Reach | null>();
  readonly size: number;

  /** Ground that was dug out after the file was made (the lower quay of the old town): a flood gets there as well. */
  dug: ((x: number, z: number) => boolean) | null = null;
  private asked = new Map<string, boolean>();

  constructor(private file: RiverFile) {
    this.size = file.level.step;
  }

  get tiles(): string[] {
    return Object.keys(this.file.tiles);
  }

  has(id: string): boolean {
    return id in this.file.tiles;
  }

  private reach(ix: number, iz: number): Reach | null {
    const id = `${ix}_${iz}`;
    let r = this.known.get(id);
    if (r === undefined) {
      const t = this.file.tiles[id];
      r = t ? { wet: t.wet ? unpack(t.wet, FINE * FINE) : null, bed: t.bed ? unpack(t.bed, (CELLS + 1) ** 2) : null } : null;
      this.known.set(id, r);
    }
    return r;
  }

  /** Height of the river's surface as surveyed, also beside the river: that of the river next to it. */
  surface(x: number, z: number): number {
    const { x: x0, z: z0, step, wide, cm } = this.file.level;
    const high = cm.length / wide;
    const u = Math.max(0, Math.min(wide - 1.001, (x - x0) / step));
    const v = Math.max(0, Math.min(high - 1.001, (z - z0) / step));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [s, t] = [u - i, v - j];
    const at = (a: number, b: number): number => cm[b * wide + a]! / 100;
    return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
  }

  /** Does a flood get there, if the ground is low enough? */
  reached(x: number, z: number): boolean {
    const [ix, iz] = [Math.floor(x / this.size), Math.floor(z / this.size)];
    const wet = this.reach(ix, iz)?.wet;
    if (!wet) return false;
    const cell = this.size / FINE;
    return wet[Math.min(FINE - 1, Math.floor((z - iz * this.size) / cell)) * FINE + Math.min(FINE - 1, Math.floor((x - ix * this.size) / cell))] === 1;
  }

  /** `dug`, asked once for every place. */
  private open(x: number, z: number): boolean {
    if (!this.dug) return false;
    const k = `${x.toFixed(1)} ${z.toFixed(1)}`;
    let is = this.asked.get(k);
    if (is === undefined) {
      if (this.asked.size > 60000) this.asked.clear();
      this.asked.set(k, (is = this.dug(x, z)));
    }
    return is;
  }

  /** Metres from the surveyed surface down to the bed; 0 outside the river. */
  bed(x: number, z: number): number {
    const [ix, iz] = [Math.floor(x / this.size), Math.floor(z / this.size)];
    const bed = this.reach(ix, iz)?.bed;
    if (!bed) return 0;
    const cell = this.size / CELLS;
    const [u, v] = [(x - ix * this.size) / cell, (z - iz * this.size) / cell];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [s, t] = [u - i, v - j];
    const at = (a: number, b: number): number => bed[Math.min(CELLS, b) * (CELLS + 1) + Math.min(CELLS, a)]!;
    return BED * ((at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t);
  }

  /** One spot: ground as surveyed → height now, and the water there. */
  at(x: number, z: number, ground: number, rise: number, onEdge = false): { y: number; water: number } {
    if (rise === 0) return { y: ground, water: 0 };
    const level = this.surface(x, z);
    const bed = ground <= level + FLAT ? this.bed(x, z) : 0;
    if (bed > 0.05) {
      if (rise > 0) return { y: ground + (level - ground) * Math.min(1, rise) + rise, water: bed + rise };
      const depth = bed + rise;
      return depth > 0 ? { y: ground + rise, water: depth } : { y: ground - bed, water: depth - 0.01 };
    }
    if (rise < 0) return { y: ground, water: 0 };
    // the corner points of two tiles must come out the same from either side
    const e = 0.01;
    const depth = level + rise - ground;
    if (!(onEdge ? this.reached(x - e, z - e) || this.reached(x + e, z - e) || this.reached(x - e, z + e) || this.reached(x + e, z + e) : this.reached(x, z)) && !(depth > 0 && this.open(x, z))) return { y: ground, water: 0 };
    return depth > 0 ? { y: level + rise, water: depth } : { y: ground, water: Math.max(-1, depth - 0.01) };
  }

  /** All of a tile; `into` are its arrays of the last time. */
  shape(t: { x0: number; z0: number; size: number; samples: number }, ground: Float32Array, rise: number, into: { heights: Float32Array; water: Float32Array }): void {
    const n = t.samples - 1;
    const step = t.size / n;
    for (let j = 0, k = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++, k++) {
        const s = this.at(t.x0 + i * step, t.z0 + j * step, ground[k]!, rise, i === 0 || j === 0 || i === n || j === n);
        into.heights[k] = s.y;
        into.water[k] = s.water;
      }
    }
  }

  /** Runs of cells a flood gets to, for the far view: x0, x1, z0, z1 of each. */
  strips(id: string): [number, number, number, number][] {
    const [ix, iz] = id.split('_').map(Number) as [number, number];
    const wet = this.reach(ix, iz)?.wet;
    const out: [number, number, number, number][] = [];
    if (!wet) return out;
    const cell = this.size / FINE;
    for (let j = 0; j < FINE; j++) {
      for (let i = 0; i < FINE; i++) {
        const from = i;
        while (i < FINE && wet[j * FINE + i]) i++;
        if (i > from) out.push([ix * this.size + from * cell, ix * this.size + i * cell, iz * this.size + j * cell, iz * this.size + (j + 1) * cell]);
      }
    }
    return out;
  }
}
