// A small map of the water round the eye for its drawing (switch `riverLook`, src/world/surfaces.ts): how it flows and
// how far the bank is, one point every 8 m, 1 km wide. It is worked out in small portions and swapped in when whole.
import * as THREE from 'three';

const N = 128;
export const RIVER_CELL = 8;
const SIZE = N * RIVER_CELL;
/** Metres the eye may leave the middle before the next map is begun. */
const SLACK = 128;
/** Milliseconds of a picture it takes after the level has moved. */
const HURRY = 3;
/** The bank is looked for this far. */
export const RIVER_REACH = 96;

/** What it needs to know of the waters (`Water` in src/vehicles/water.ts). */
export interface Waters {
  at(x: number, z: number): boolean;
  current(x: number, z: number): { x: number; z: number };
  bank(x: number, z: number, reach?: number): { distance: number } | null;
  /** True while the bank has to be searched for (the river is not at its ordinary level): then the map asks for it only close to one. */
  searched?(): boolean;
}

/** Read by the ground's shader. */
export const river = {
  /** r, g = current east and south in m/s; b = metres to the bank, negative on land. */
  map: { value: null as THREE.DataTexture | null },
  /** xy = corner, z = 1 / size, w = 1 while the map holds water. */
  at: { value: new THREE.Vector4(0, 0, 1 / SIZE, 0) },
  /** 1 while the last picture is there to mirror. */
  mirror: { value: 0 },
};

const texture = (): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint16Array(N * N * 4), N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  return t;
};

/** Cells to the nearest cell of the other kind, roughly: two sweeps over the grid. */
export function cellsToOther(wet: Uint8Array, n: number): Float32Array {
  const d = new Float32Array(n * n).fill(n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if ((i && wet[k - 1] !== wet[k]) || (i < n - 1 && wet[k + 1] !== wet[k]) || (j && wet[k - n] !== wet[k]) || (j < n - 1 && wet[k + n] !== wet[k])) d[k] = 0.5;
  }
  const via = (k: number, i: number, dx: number, o: number, len: number): void => {
    if (i + dx >= 0 && i + dx < n && o >= 0 && o < n * n) d[k] = Math.min(d[k]!, d[o]! + len);
  };
  for (const way of [1, -1]) {
    for (let c = 0; c < n * n; c++) {
      const k = way > 0 ? c : n * n - 1 - c;
      const i = k % n;
      via(k, i, -way, k - way, 1);
      via(k, i, 0, k - way * n, 1);
      via(k, i, -1, k - way * n - 1, Math.SQRT2);
      via(k, i, 1, k - way * n + 1, Math.SQRT2);
    }
  }
  return d;
}

export class RiverMap {
  private front: THREE.DataTexture | null = null;
  private spare: THREE.DataTexture | null = null;
  private middle: { x: number; z: number } | null = null;
  /** The banks have moved since the map in work was begun. */
  private stale = false;
  private work: { x: number; z: number; next: number; wet: boolean; first: { next: number; wet: Uint8Array; cells: Float32Array | null } | null } | null = null;
  /** The level has just moved: the next map may take more of each picture. */
  private hurry = false;

  constructor(private waters: () => Waters) {}

  /** The banks have moved: a new map is begun, the old one stays until it is whole. */
  again(): void {
    this.middle = null;
    this.stale = this.work !== null;
    this.hurry = true;
  }

  /** Once per picture; `ms` = what it may take of it. */
  update(eye: { x: number; z: number }, ms = 0.6, now: () => number = () => performance.now()): void {
    if (!this.work) {
      if (this.middle && Math.max(Math.abs(eye.x - this.middle.x), Math.abs(eye.z - this.middle.z)) < SLACK) return;
      const snap = (v: number): number => Math.round(v / RIVER_CELL) * RIVER_CELL;
      this.work = { x: snap(eye.x), z: snap(eye.z), next: 0, wet: false, first: this.waters().searched?.() ? { next: 0, wet: new Uint8Array(N * N), cells: null } : null };
      this.spare ??= texture();
    }
    const w = this.work;
    const waters = this.waters();
    const data = this.spare!.image.data as Uint16Array;
    const half = THREE.DataUtils.toHalfFloat;
    const until = now() + (this.hurry ? Math.max(ms, HURRY) : ms);
    const place = (k: number): [number, number] => [w.x - SIZE / 2 + ((k % N) + 0.5) * RIVER_CELL, w.z - SIZE / 2 + (Math.floor(k / N) + 0.5) * RIVER_CELL];
    // first where water is at all; from that how far the bank is, exactly only close to it
    const { first } = w;
    if (first && !first.cells) {
      do {
        for (let k = 0; k < 32 && first.next < N * N; k++, first.next++) first.wet[first.next] = waters.at(...place(first.next)) ? 1 : 0;
      } while (first.next < N * N && now() < until);
      if (first.next < N * N) return;
      first.cells = cellsToOther(first.wet, N);
    }
    do {
      for (let k = 0; k < 8 && w.next < N * N; k++, w.next++) {
        const [x, z] = place(w.next);
        const inside = first ? first.wet[w.next] === 1 : waters.at(x, z);
        // land far from any water needs no exact number
        const reach = inside ? RIVER_REACH : 2 * RIVER_CELL;
        const far = first ? first.cells![w.next]! * RIVER_CELL : 0;
        const bank = far > 1.6 * RIVER_CELL ? Math.min(reach, far) : (waters.bank(x, z, first ? 2 * RIVER_CELL : reach)?.distance ?? (first ? Math.min(reach, 2 * RIVER_CELL) : reach));
        const flow = inside ? waters.current(x, z) : { x: 0, z: 0 };
        w.wet ||= inside;
        data.set([half(flow.x), half(flow.z), half(inside ? bank : -bank), half(1)], w.next * 4);
      }
    } while (w.next < N * N && now() < until);
    if (w.next < N * N) return;
    [this.front, this.spare] = [this.spare, this.front];
    this.front!.needsUpdate = true;
    river.map.value = this.front;
    river.at.value.set(w.x - SIZE / 2, w.z - SIZE / 2, 1 / SIZE, w.wet ? 1 : 0);
    this.middle = this.stale ? null : { x: w.x, z: w.z };
    this.hurry = this.stale;
    this.stale = false;
    this.work = null;
  }
}
