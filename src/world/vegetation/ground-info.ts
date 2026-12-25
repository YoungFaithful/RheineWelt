// What the ground is made of and what colour it has, readable by code: `surface.png` and the
// aerial photo of all tiles in memory. Grass and flowers ask here where they may grow.
import * as THREE from 'three';
import type { Bounds } from '../../core/types';
import { SURFACE_CLASSES, SURFACE_LOOK } from '../surfaces';

/** Pixels per tile edge: the class map as baked, the colour map coarse (grass only needs the tone). */
export const CLASS_N = 1024;
export const COLOUR_N = 512;

/** Class numbers of `surface.png` (docs/contracts/world.md). */
export const SURFACE = { lawn: 4, meadow: 5, forest: 6 } as const;

const linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const toByte = (v: number): number => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const step = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Blades take less of the photo's tint than the ground: next to a path the photo is pale, a blade is not. */
const BLADE_HUE = 0.45;

/**
 * The colour surfaces.ts gives the ground near the camera (its `photoDelight` and `kitTap`, without
 * the fine structure), so that blades and ground match. Keep the two in step.
 */
export function groundTone(cls: number, r: number, g: number, b: number): [number, number, number] {
  const l0 = lum(r, g, b);
  const shaded = (1 - step(0.012, 0.085, l0)) * Math.min(1, Math.max(0, ((b - r) / (b + r + 0.004)) * 2.2 - 0.25)) * step(0.7, 1, b / (g + 0.002));
  const lit = (c: number, warm: number): number => (c + ((c + (l0 * warm - c) * 0.62) * 3.4 + 0.012 - c) * shaded) * 0.74;
  const photo = [lit(r, 1.08), lit(g, 1), lit(b, 0.86)] as const;
  // grass at the edge of another class keeps the lawn's colour
  const look = SURFACE_LOOK[SURFACE_CLASSES[cls === SURFACE.meadow || cls === SURFACE.forest ? cls : SURFACE.lawn]!];
  const lp = Math.max(lum(...photo), 0.002);
  const k = Math.min(look.hi, Math.max(look.lo, lp / lum(...look.colour)));
  const lb = lum(...look.colour) * k;
  return [0, 1, 2].map((c) => look.colour[c]! * k + ((photo[c]! * lb) / lp - look.colour[c]! * k) * look.hue * BLADE_HUE) as [number, number, number];
}

export interface GroundTile {
  x0: number;
  z0: number;
  photo: CanvasImageSource;
  surface: CanvasImageSource | null;
}

/** What grass and tyres ask the ground; one whole picture (GroundInfo) or tile by tile (tiles/colours.ts). */
export interface GroundLook {
  readonly color: THREE.Texture;
  readonly colorScale: THREE.Vector2;
  readonly colorOffset: THREE.Vector2;
  readonly surfaceAt: (x: number, z: number) => number;
  /** False as long as `surfaceAt` only guesses there, because the ground is still being read. Without it everything is known. */
  readonly known?: (x: number, z: number) => boolean;
}

/** Reads a square picture of `n` pixels a side: RGBA, row 0 = north. */
export type ReadPicture = (source: CanvasImageSource, n: number) => Uint8ClampedArray;

/** Class numbers of one tile, CLASS_N pixels a side. */
export function readClasses(read: ReadPicture, surface: CanvasImageSource | null): Uint8Array {
  const out = new Uint8Array(CLASS_N * CLASS_N);
  if (!surface) return out;
  const d = read(surface, CLASS_N);
  for (let k = 0; k < out.length; k++) out[k] = d[k * 4]!;
  return out;
}

/** Ground colours of one tile, COLOUR_N pixels a side, sRGB with alpha 255. */
export function readColours(read: ReadPicture, photo: CanvasImageSource, classes: Uint8Array): Uint8Array {
  const p = read(photo, COLOUR_N);
  const out = new Uint8Array(COLOUR_N * COLOUR_N * 4);
  const k = CLASS_N / COLOUR_N;
  for (let j = 0; j < COLOUR_N; j++) {
    for (let i = 0; i < COLOUR_N; i++) {
      const o = (j * COLOUR_N + i) * 4;
      const tone = groundTone(classes[j * k * CLASS_N + i * k]!, linear[p[o]!]!, linear[p[o + 1]!]!, linear[p[o + 2]!]!);
      for (let c = 0; c < 3; c++) out[o + c] = toByte(tone[c]!);
      out[o + 3] = 255;
    }
  }
  return out;
}

export class GroundInfo implements GroundLook {
  /** World x, z → texture: `uv = (x, z) · scale + offset`; row 0 is north. */
  readonly color: THREE.DataTexture;
  readonly colorScale: THREE.Vector2;
  readonly colorOffset: THREE.Vector2;
  private classes: Uint8Array;
  private nx: number;

  constructor(
    tiles: readonly GroundTile[],
    private bounds: Bounds,
    private size: number,
  ) {
    const tx = Math.round((bounds.x1 - bounds.x0) / size);
    const tz = Math.round((bounds.z1 - bounds.z0) / size);
    this.nx = tx * CLASS_N;
    this.classes = new Uint8Array(tx * tz * CLASS_N * CLASS_N);
    const colour = new Uint8Array(tx * tz * COLOUR_N * COLOUR_N * 4);
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    const read = (source: CanvasImageSource, n: number): Uint8ClampedArray => {
      canvas.width = canvas.height = n;
      g.drawImage(source, 0, 0, n, n);
      return g.getImageData(0, 0, n, n).data;
    };
    for (const t of tiles) {
      const ix = Math.round((t.x0 - bounds.x0) / size);
      const iz = Math.round((t.z0 - bounds.z0) / size);
      if (t.surface) {
        const d = read(t.surface, CLASS_N);
        for (let j = 0; j < CLASS_N; j++) {
          for (let i = 0; i < CLASS_N; i++) this.classes[(iz * CLASS_N + j) * this.nx + ix * CLASS_N + i] = d[(j * CLASS_N + i) * 4]!;
        }
      }
      const p = read(t.photo, COLOUR_N);
      const k = CLASS_N / COLOUR_N;
      for (let j = 0; j < COLOUR_N; j++) {
        for (let i = 0; i < COLOUR_N; i++) {
          const o = (j * COLOUR_N + i) * 4;
          const to = ((iz * COLOUR_N + j) * tx * COLOUR_N + ix * COLOUR_N + i) * 4;
          const tone = groundTone(this.classes[(iz * CLASS_N + j * k) * this.nx + ix * CLASS_N + i * k]!, linear[p[o]!]!, linear[p[o + 1]!]!, linear[p[o + 2]!]!);
          for (let c = 0; c < 3; c++) colour[to + c] = toByte(tone[c]!);
          colour[to + 3] = 255;
        }
      }
    }
    this.color = new THREE.DataTexture(colour, tx * COLOUR_N, tz * COLOUR_N, THREE.RGBAFormat);
    this.color.colorSpace = THREE.SRGBColorSpace;
    this.color.magFilter = THREE.LinearFilter;
    this.color.minFilter = THREE.LinearMipmapLinearFilter;
    this.color.generateMipmaps = true;
    this.color.needsUpdate = true;
    this.colorScale = new THREE.Vector2(1 / (bounds.x1 - bounds.x0), 1 / (bounds.z1 - bounds.z0));
    this.colorOffset = new THREE.Vector2(-bounds.x0 * this.colorScale.x, -bounds.z0 * this.colorScale.y);
  }

  /** Surface class at a point; 0 = unknown or outside. */
  readonly surfaceAt = (x: number, z: number): number => {
    const b = this.bounds;
    if (!(x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1)) return 0;
    const i = Math.floor(((x - b.x0) / this.size) * CLASS_N);
    const j = Math.floor(((z - b.z0) / this.size) * CLASS_N);
    return this.classes[j * this.nx + i]!;
  };
}
