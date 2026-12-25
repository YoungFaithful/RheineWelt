// Ground class and ground colour of a world that loads by distance (the counterpart of
// vegetation/ground-info.ts). The classes are known in the tiles that `classes` answers for. The colours lie in one picture of
// SLOTS x SLOTS tiles that repeats over the world: each tile has a fixed place in it, and the
// tile near the eye takes the place from the one 2 km away.
import * as THREE from 'three';
import { CLASS_N, COLOUR_N, type GroundLook } from '../vegetation/ground-info';
import { onceOnly } from '../surfaces';

export const SLOTS = 4;

const wrap = (v: number): number => ((v % SLOTS) + SLOTS) % SLOTS;
/** Place of a tile in the picture. */
export const slotOf = (ix: number, iz: number): number => wrap(iz) * SLOTS + wrap(ix);

export class TileColours implements GroundLook {
  readonly color: THREE.DataTexture;
  readonly colorScale: THREE.Vector2;
  readonly colorOffset = new THREE.Vector2(0, 0);
  private owner: (string | null)[] = new Array<string | null>(SLOTS * SLOTS).fill(null);

  constructor(
    private size: number,
    private renderer: THREE.WebGLRenderer | null,
    /** Classes of the tile in a column and row, if they are read. */
    private classes: (ix: number, iz: number) => Uint8Array | null,
    /** What to answer where they are not. */
    private guess: (x: number, z: number) => number,
    /** Is it known what `classes` says of a tile, be it that it has none? */
    private read: (ix: number, iz: number) => boolean = () => true,
  ) {
    const n = SLOTS * COLOUR_N;
    this.color = new THREE.DataTexture(new Uint8Array(n * n * 4), n, n, THREE.RGBAFormat);
    this.color.colorSpace = THREE.SRGBColorSpace;
    this.color.wrapS = this.color.wrapT = THREE.RepeatWrapping;
    this.color.magFilter = THREE.LinearFilter;
    this.color.minFilter = THREE.LinearMipmapLinearFilter;
    this.color.generateMipmaps = true;
    this.color.needsUpdate = true;
    this.colorScale = new THREE.Vector2(1 / (SLOTS * size), 1 / (SLOTS * size));
    onceOnly(this.color); // `put` fills it on the graphics chip
    renderer?.initTexture(this.color);
  }

  readonly known = (x: number, z: number): boolean => this.read(Math.floor(x / this.size), Math.floor(z / this.size));

  readonly surfaceAt = (x: number, z: number): number => {
    const ix = Math.floor(x / this.size);
    const iz = Math.floor(z / this.size);
    const c = this.classes(ix, iz);
    if (!c) return this.guess(x, z);
    const i = Math.floor((x / this.size - ix) * CLASS_N);
    const j = Math.floor((z / this.size - iz) * CLASS_N);
    return c[j * CLASS_N + i]!;
  };

  has(ix: number, iz: number): boolean {
    return this.owner[slotOf(ix, iz)] === `${ix}_${iz}`;
  }

  free(ix: number, iz: number): boolean {
    return this.owner[slotOf(ix, iz)] === null;
  }

  put(ix: number, iz: number, colours: Uint8Array): void {
    this.owner[slotOf(ix, iz)] = `${ix}_${iz}`;
    const from = new THREE.DataTexture(colours, COLOUR_N, COLOUR_N, THREE.RGBAFormat);
    from.colorSpace = THREE.SRGBColorSpace;
    this.renderer?.copyTextureToTexture(from, this.color, null, new THREE.Vector2(wrap(ix) * COLOUR_N, wrap(iz) * COLOUR_N));
    from.dispose();
  }

  /** A dropped tile gives its place back. */
  release(ix: number, iz: number): void {
    if (this.has(ix, iz)) this.owner[slotOf(ix, iz)] = null;
  }
}
