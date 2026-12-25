// A small map of the water round the eye for its drawing (switch `riverLook`, src/world/surfaces.ts): how it flows and
// how far the bank is, one point every 8 m, 1 km wide. It is worked out in small portions and swapped in when whole.
import * as THREE from 'three';

const N = 128;
export const RIVER_CELL = 8;
const SIZE = N * RIVER_CELL;
/** Metres the eye may leave the middle before the next map is begun. */
const SLACK = 128;
/** The bank is looked for this far. */
export const RIVER_REACH = 96;

/** What it needs to know of the waters (`Water` in src/vehicles/water.ts). */
export interface Waters {
  at(x: number, z: number): boolean;
  current(x: number, z: number): { x: number; z: number };
  bank(x: number, z: number, reach?: number): { distance: number } | null;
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

export class RiverMap {
  private front: THREE.DataTexture | null = null;
  private spare: THREE.DataTexture | null = null;
  private middle: { x: number; z: number } | null = null;
  private work: { x: number; z: number; next: number; wet: boolean } | null = null;

  constructor(private waters: () => Waters) {}

  /** Once per picture; `ms` = what it may take of it. */
  update(eye: { x: number; z: number }, ms = 0.6, now: () => number = () => performance.now()): void {
    if (!this.work) {
      if (this.middle && Math.max(Math.abs(eye.x - this.middle.x), Math.abs(eye.z - this.middle.z)) < SLACK) return;
      const snap = (v: number): number => Math.round(v / RIVER_CELL) * RIVER_CELL;
      this.work = { x: snap(eye.x), z: snap(eye.z), next: 0, wet: false };
      this.spare ??= texture();
    }
    const w = this.work;
    const waters = this.waters();
    const data = this.spare!.image.data as Uint16Array;
    const half = THREE.DataUtils.toHalfFloat;
    const until = now() + ms;
    do {
      for (let k = 0; k < 8 && w.next < N * N; k++, w.next++) {
        const x = w.x - SIZE / 2 + ((w.next % N) + 0.5) * RIVER_CELL;
        const z = w.z - SIZE / 2 + (Math.floor(w.next / N) + 0.5) * RIVER_CELL;
        const inside = waters.at(x, z);
        // land far from any water needs no exact number
        const bank = waters.bank(x, z, inside ? RIVER_REACH : 2 * RIVER_CELL)?.distance ?? (inside ? RIVER_REACH : 2 * RIVER_CELL);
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
    this.middle = { x: w.x, z: w.z };
    this.work = null;
  }
}
