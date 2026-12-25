// What stands in the way off the roads, as a grid of square metres: houses, water, hedges, walls
// (and railway tracks for vehicles). Used to join a start or a goal beside the roads to them by
// the way round a house or a wall, not through it. Pure data; filled in blocks where needed.
const BLOCK = 64;
/** The squares are coarse: a start or an end this close to a wall still counts as beside it, metres. */
const EDGE = 1.6;
/** Bits of a cell. */
export const SOLID = 1;
export const TRACK = 2;
export interface Flood {
  /** Metres to walk from the middle of the flood to a point; Infinity = no way within its radius. */
  metres(x: number, z: number): number;
  /** The way from the middle to the point. */
  path(x: number, z: number): { x: number; z: number }[];
}

export class Obstacles {
  private blocks = new Map<number, Uint8Array>();
  /** Squares that came packed, by tile: loading by distance has them only near the player. */
  private tiles = new Map<number, Uint8Array>();
  private size = 0;

  /** The squares of a tile, two bits each, rows from north to south. */
  pack(x0: number, z0: number, size: number): Uint8Array {
    const out = new Uint8Array((size * size) / 4);
    for (let j = 0, k = 0; j < size; j++) for (let i = 0; i < size; i++, k++) out[k >> 2]! |= this.at(x0 + i, z0 + j) << ((k & 3) * 2);
    return out;
  }

  addTile(x0: number, z0: number, size: number, packed: Uint8Array): void {
    this.size = size;
    this.tiles.set(tileKey(x0 / size, z0 / size), packed);
  }

  removeTile(x0: number, z0: number, size: number): void {
    this.tiles.delete(tileKey(x0 / size, z0 / size));
  }

  /** False = the tile here is not read: nobody can say what is in the way. */
  knows(x: number, z: number): boolean {
    return !this.size || this.tiles.has(tileKey(Math.floor(x / this.size), Math.floor(z / this.size)));
  }

  at(x: number, z: number): number {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const b = this.blocks.get(blockKey(i, j));
    const own = b ? b[mod(j) * BLOCK + mod(i)]! : 0;
    if (!this.size) return own;
    const { size } = this;
    const [ix, iz] = [Math.floor(i / size), Math.floor(j / size)];
    const t = this.tiles.get(tileKey(ix, iz));
    const k = (j - iz * size) * size + i - ix * size;
    return t ? own | ((t[k >> 2]! >> ((k & 3) * 2)) & 3) : own;
  }

  private set(i: number, j: number, bit: number): void {
    const key = blockKey(i, j);
    let b = this.blocks.get(key);
    if (!b) this.blocks.set(key, (b = new Uint8Array(BLOCK * BLOCK)));
    b[mod(j) * BLOCK + mod(i)]! |= bit;
  }

  line(ax: number, az: number, bx: number, bz: number, bit = SOLID): void {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    for (let k = 0; k <= n; k++) this.set(Math.floor(ax + ((bx - ax) * k) / n), Math.floor(az + ((bz - az) * k) / n), bit);
  }

  polyline(l: readonly number[], bit = SOLID): void {
    for (let i = 0; i + 3 < l.length; i += 2) this.line(l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!, bit);
  }

  /** Fills an outline [x, z, …] with its holes left free: every cell whose middle lies inside. */
  area(rings: readonly (readonly number[])[], bit = SOLID): void {
    const outer = rings[0];
    if (!outer) return;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 1; i < outer.length; i += 2) {
      z0 = Math.min(z0, outer[i]!);
      z1 = Math.max(z1, outer[i]!);
    }
    const cut: number[] = [];
    for (let j = Math.floor(z0); j <= z1; j++) {
      const z = j + 0.5;
      cut.length = 0;
      for (const r of rings) {
        for (let i = 0; i < r.length; i += 2) {
          const k = (i + 2) % r.length;
          const [az, bz] = [r[i + 1]!, r[k + 1]!];
          if (az > z !== bz > z) cut.push(r[i]! + ((r[k]! - r[i]!) * (z - az)) / (bz - az));
        }
      }
      cut.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cut.length; c += 2) for (let i = Math.ceil(cut[c]! - 0.5); i + 0.5 <= cut[c + 1]!; i++) this.set(i, j, bit);
    }
  }

  /** An upright box turned by `rotation` (as BoxCollision). */
  box(b: { x: number; z: number; hx: number; hz: number; rotation: number }): void {
    const [c, s] = [Math.cos(b.rotation), Math.sin(b.rotation)];
    const at = (u: number, v: number): [number, number] => [b.x + u * c + v * s, b.z - u * s + v * c];
    const long = b.hx > b.hz;
    this.line(...at(long ? -b.hx : 0, long ? 0 : -b.hz), ...at(long ? b.hx : 0, long ? 0 : b.hz));
  }

  /** Does the straight line touch a blocked square, apart from the first and last steps? */
  crosses(ax: number, az: number, bx: number, bz: number, bits: number, edge = EDGE): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / 0.5));
    const skip = Math.ceil((edge / Math.max(len, 0.01)) * n);
    for (let k = skip; k <= n - skip; k++) if (this.at(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n) & bits) return true;
    return false;
  }

  /** Distances from a point to what lies within `radius`, round what is in the way; done soon after the first of the targets is reached. */
  flood(x: number, z: number, radius: number, bits: number, targets: readonly { x: number; z: number }[]): Flood {
    const side = 2 * radius + 1;
    const i0 = Math.floor(x) - radius;
    const j0 = Math.floor(z) - radius;
    const dist = new Float32Array(side * side).fill(Infinity);
    const from = new Int32Array(side * side).fill(-1);
    /** Per square: 0 = not looked at, 1 = free, 2 = blocked. */
    const state = new Uint8Array(side * side);
    const shut = (i: number, j: number): boolean => {
      const c = j * side + i;
      if (!state[c]) state[c] = Math.hypot(i - radius, j - radius) > EDGE && this.at(i0 + i + 0.5, j0 + j + 0.5) & bits ? 2 : 1;
      return state[c] === 2;
    };
    const wanted = new Set<number>();
    for (const t of targets) {
      const i = Math.floor(t.x) - i0;
      const j = Math.floor(t.z) - j0;
      if (i > 0 && j > 0 && i < side - 1 && j < side - 1) for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) wanted.add((j + dj) * side + i + di);
    }
    let until = wanted.size ? 4 * radius : 0;
    // buckets of whole metres instead of a sorted queue
    const buckets: number[][] = [[radius * side + radius]];
    dist[radius * side + radius] = 0;
    for (let b = 0; b < buckets.length && b < until; b++) {
      const list = buckets[b];
      if (!list) continue;
      for (let q = 0; q < list.length; q++) {
        const c = list[q]!;
        if (Math.floor(dist[c]!) !== b) continue;
        if (wanted.has(c)) until = Math.min(until, b * 1.5 + 10);
        const ci = c % side;
        const cj = (c - ci) / side;
        for (let di = -1; di <= 1; di++) {
          for (let dj = -1; dj <= 1; dj++) {
            if (!di && !dj) continue;
            const ni = ci + di;
            const nj = cj + dj;
            if (ni < 0 || nj < 0 || ni >= side || nj >= side) continue;
            const n = nj * side + ni;
            // nor diagonally between two blocked corners
            if (shut(ni, nj) || (di && dj && (shut(ni, cj) || shut(ci, nj)))) continue;
            const d = dist[c]! + (di && dj ? Math.SQRT2 : 1);
            if (d >= dist[n]!) continue;
            dist[n] = d;
            from[n] = c;
            (buckets[Math.floor(d)] ??= []).push(n);
          }
        }
      }
      buckets[b] = [];
    }
    /** The free square at the point or right beside it that is reached soonest. */
    const cell = (px: number, pz: number): number => {
      const i = Math.floor(px) - i0;
      const j = Math.floor(pz) - j0;
      let best = -1;
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (i + di < 0 || j + dj < 0 || i + di >= side || j + dj >= side) continue;
          const c = (j + dj) * side + i + di;
          if (dist[c]! + (di || dj ? 1 : 0) < (best < 0 ? Infinity : dist[best]!)) best = c;
        }
      }
      return best;
    };
    return {
      metres: (px, pz) => dist[cell(px, pz)] ?? Infinity,
      path: (px, pz) => {
        const cells: { x: number; z: number }[] = [];
        for (let c = cell(px, pz); c >= 0 && from[c]! >= 0; c = from[c]!) cells.unshift({ x: i0 + (c % side) + 0.5, z: j0 + Math.floor(c / side) + 0.5 });
        // pull the string tight: leave out every corner that is not needed
        const all = [{ x, z }, ...cells, { x: px, z: pz }];
        const out = [all[0]!];
        for (let a = 0; a + 1 < all.length; ) {
          let b = a + 1;
          while (b + 1 < all.length && !this.near(all[a]!, all[b + 1]!, bits)) b++;
          out.push(all[b]!);
          a = b;
        }
        return out;
      },
    };
  }

  /** As `crosses`, with room for the shoulders. */
  private near(a: { x: number; z: number }, b: { x: number; z: number }, bits: number): boolean {
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [nx, nz] = [(-(b.z - a.z) / len) * 0.45, ((b.x - a.x) / len) * 0.45];
    return this.crosses(a.x + nx, a.z + nz, b.x + nx, b.z + nz, bits, 0.5) || this.crosses(a.x - nx, a.z - nz, b.x - nx, b.z - nz, bits, 0.5);
  }
}

const tileKey = (ix: number, iz: number): number => (Math.round(ix) + 32768) * 65536 + Math.round(iz) + 32768;
const blockKey = (i: number, j: number): number => (Math.floor(i / BLOCK) + 32768) * 65536 + Math.floor(j / BLOCK) + 32768;
const mod = (i: number): number => ((i % BLOCK) + BLOCK) % BLOCK;
