// What the real streets are made of at a point: lane, gutter, kerb, pavement, verge, path, track.
// Read from the same `roads.glb` that is drawn, painted into a grid of 25 cm cells. Pure (no three.js),
// used while placing street furniture and parked cars and thrown away afterwards.
import type { Bounds } from '../../core/types';

export const enum Surface {
  none = 0,
  /** Where vehicles drive: `road_*` and the gutter beside it. */
  lane = 1,
  /** Service roads and yards. */
  drive = 2,
  kerb = 3,
  pavement = 4,
  verge = 5,
  path = 6,
  track = 7,
}

const KINDS: [RegExp, Surface][] = [
  [/^(road|gutter)_/, Surface.lane],
  [/^drive_/, Surface.drive],
  [/^kerb/, Surface.kerb],
  [/^pave_/, Surface.pavement],
  [/^(verge|bank)_/, Surface.verge],
  [/^(rail|tram|ballast|sleeper)/, Surface.track],
  [/_edge$/, Surface.none],
  [/^path_/, Surface.path],
];
export const surfaceOf = (kind: string): Surface => KINDS.find(([r]) => r.test(kind))?.[1] ?? Surface.none;

/** Does what comes later cover what is there already? */
const stronger = (later: Surface, now: Surface): boolean => later !== Surface.none && now !== Surface.lane && (now !== Surface.track || later === Surface.lane);

interface Glb {
  nodes: { mesh?: number; name?: string; extras?: { kind?: string } }[];
  meshes: { primitives: { attributes: Record<string, number>; indices?: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number }[];
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
}

/** Every triangle of a `roads.glb` as (kind, ax, az, bx, bz, cx, cz) and the heights of its corners; `only` these kinds. Positions are plain world metres in these files. */
export function eachRoadTriangle(file: ArrayBuffer, visit: (kind: string, t: Float32Array, heights: Float32Array) => void, only?: RegExp): void {
  const v = new DataView(file);
  const jsonLength = v.getUint32(12, true);
  const g = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, jsonLength))) as Glb;
  const bin = 20 + jsonLength + 8;
  const t = new Float32Array(6);
  const h = new Float32Array(3);
  for (const n of g.nodes) {
    if (n.mesh === undefined) continue;
    const kind = n.extras?.kind ?? '';
    if (only && !only.test(kind)) continue;
    for (const p of g.meshes[n.mesh]!.primitives) {
      const pa = g.accessors[p.attributes['POSITION']!]!;
      if (pa.componentType !== 5126) throw new Error(`roads.glb: ${n.name} has packed positions`);
      const pv = g.bufferViews[pa.bufferView]!;
      const p0 = bin + (pv.byteOffset ?? 0) + (pa.byteOffset ?? 0);
      const stride = pv.byteStride ?? 12;
      const ia = p.indices === undefined ? null : g.accessors[p.indices]!;
      const i0 = ia ? bin + (g.bufferViews[ia.bufferView]!.byteOffset ?? 0) + (ia.byteOffset ?? 0) : 0;
      const wide = ia?.componentType === 5125;
      const count = ia ? ia.count : pa.count;
      for (let i = 0; i < count; i += 3) {
        for (let k = 0; k < 3; k++) {
          const j = !ia ? i + k : wide ? v.getUint32(i0 + (i + k) * 4, true) : v.getUint16(i0 + (i + k) * 2, true);
          t[k * 2] = v.getFloat32(p0 + j * stride, true);
          h[k] = v.getFloat32(p0 + j * stride + 4, true);
          t[k * 2 + 1] = v.getFloat32(p0 + j * stride + 8, true);
        }
        visit(kind, t, h);
      }
    }
  }
}

const SHIFT = 9;
const BLOCK = 1 << SHIFT;

export class SurfaceMap {
  static readonly CELL = 0.25;
  /** Squares of 512 x 512 cells, two cells to a byte; made when something lies in them. */
  private blocks: (Uint8Array | null)[];
  private bx: number;
  private nx: number;
  private nz: number;
  empty = true;
  /** Maps of single tiles this one is laid together from, and the squares already done. */
  private under: readonly SurfaceMap[] = [];
  private joined: Uint8Array | null = null;

  constructor(readonly bounds: Bounds) {
    this.nx = Math.ceil((bounds.x1 - bounds.x0) / SurfaceMap.CELL);
    this.nz = Math.ceil((bounds.z1 - bounds.z0) / SurfaceMap.CELL);
    this.bx = Math.ceil(this.nx / BLOCK);
    this.blocks = new Array<Uint8Array | null>(this.bx * Math.ceil(this.nz / BLOCK)).fill(null);
  }

  /**
   * One map from those of single tiles (all with the bounds of the world), as if their streets had been
   * painted into it in this order. A square is laid together when somebody first looks at it.
   */
  static join(maps: readonly SurfaceMap[]): SurfaceMap {
    const m = new SurfaceMap(maps[0]!.bounds);
    m.under = maps.filter((o) => !o.empty);
    m.empty = !m.under.length;
    m.joined = new Uint8Array(m.blocks.length);
    return m;
  }

  private lay(n: number): void {
    this.joined![n] = 1;
    const parts = this.under.flatMap((m) => m.blocks[n] ?? []);
    if (parts.length < 2) return void (this.blocks[n] = parts[0] ?? null);
    const out = parts[0]!.slice();
    for (const p of parts.slice(1)) {
      for (let k = 0; k < out.length; k++) {
        const [now, more] = [out[k]!, p[k]!];
        if (!more) continue;
        // lanes and tracks stay, everything else gives way to the later tile
        const low = stronger(more & 15, now & 15) ? more & 15 : now & 15;
        const high = stronger(more >> 4, now >> 4) ? more >> 4 : now >> 4;
        out[k] = low | (high << 4);
      }
    }
    this.blocks[n] = out;
  }

  private get(i: number, j: number): Surface {
    const n = (j >> SHIFT) * this.bx + (i >> SHIFT);
    if (this.joined && !this.joined[n]) this.lay(n);
    const b = this.blocks[n];
    if (!b) return Surface.none;
    const k = ((j & (BLOCK - 1)) << SHIFT) | (i & (BLOCK - 1));
    return ((b[k >> 1]! >> ((k & 1) * 4)) & 15) as Surface;
  }

  private set(i: number, j: number, s: Surface): void {
    const n = (j >> SHIFT) * this.bx + (i >> SHIFT);
    const b = (this.blocks[n] ??= new Uint8Array((BLOCK * BLOCK) / 2));
    const k = ((j & (BLOCK - 1)) << SHIFT) | (i & (BLOCK - 1));
    const half = (k & 1) * 4;
    b[k >> 1] = (b[k >> 1]! & (0xf0 >> half)) | (s << half);
  }

  /**
   * Paints the streets of one tile. Lanes win over whatever overlaps them, and a track over all but a lane: a
   * footbridge drawn across a railway cutting hid the rails below, and what was mapped on it stood on them.
   */
  add(roads: ArrayBuffer): void {
    this.empty = false;
    const C = SurfaceMap.CELL;
    const { x0, z0 } = this.bounds;
    eachRoadTriangle(roads, (kind, t) => {
      const s = surfaceOf(kind);
      if (s === Surface.none) return;
      const [ax, az, bx, bz, cx, cz] = t as unknown as [number, number, number, number, number, number];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) return;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / C));
      const i1 = Math.min(this.nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / C));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / C));
      const j1 = Math.min(this.nz - 1, Math.floor((Math.max(az, bz, cz) - z0) / C));
      for (let j = j0; j <= j1; j++) {
        const z = z0 + (j + 0.5) * C;
        for (let i = i0; i <= i1; i++) {
          const x = x0 + (i + 0.5) * C;
          const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
          const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
          if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
          if (stronger(s, this.get(i, j))) this.set(i, j, s);
        }
      }
    });
  }

  at(x: number, z: number): Surface {
    const i = Math.floor((x - this.bounds.x0) / SurfaceMap.CELL);
    const j = Math.floor((z - this.bounds.z0) / SurfaceMap.CELL);
    return i >= 0 && j >= 0 && i < this.nx && j < this.nz ? this.get(i, j) : Surface.none;
  }

  /** True when any of the kinds lies within `r` metres of a point. */
  touches(x: number, z: number, r: number, kinds: readonly Surface[]): boolean {
    const C = SurfaceMap.CELL;
    for (let dz = -Math.ceil(r / C); dz <= Math.ceil(r / C); dz++) {
      for (let dx = -Math.ceil(r / C); dx <= Math.ceil(r / C); dx++) {
        if (Math.hypot(dx, dz) * C > r + 0.01) continue;
        const s = this.at(x + dx * C, z + dz * C);
        if (s !== Surface.none && kinds.includes(s)) return true;
      }
    }
    return false;
  }
}
