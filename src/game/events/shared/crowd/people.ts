// The table of people: one row of four values per person and thing to know, read by the crowd's shader. A drawing then
// only lists who is in it, so that who is near, far or out of the picture can change without writing anybody anew.
import * as THREE from 'three';

/** People side by side in the table, four pixels each. */
export const ACROSS = 128;
const ROWS = 72;
export const ROOM = ACROSS * ROWS;

export class People {
  readonly data = new Float32Array(ROOM * 16);
  readonly texture: THREE.DataTexture;
  private taken: [number, number][] = [];

  constructor() {
    this.texture = new THREE.DataTexture(this.data, ACROSS * 4, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }

  /** Room for `n` people side by side; the first one's number. */
  take(n: number): number {
    let at = 0;
    for (const [from, count] of this.taken) {
      if (from - at >= n) break;
      at = from + count;
    }
    if (at + n > ROOM) throw new Error(`crowd: no room for ${n} more people`);
    this.taken.push([at, n]);
    this.taken.sort((a, b) => a[0] - b[0]);
    return at;
  }

  leave(at: number): void {
    this.taken = this.taken.filter(([from]) => from !== at);
  }
}
