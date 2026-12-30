// Where a puddle is drawn, as plain sums: the shader (shading.ts) and whoever drives or walks through one get the same
// answer. The pattern on level ground hangs on a hash of whole numbers here: the shader's usual one, a sine, comes out
// differently on every graphics card and cannot be worked out again (switch `puddleSpray`).
import { detailTexture } from '../surfaces';
import { FULL_DEPTH } from './hollows';

/** GLSL twin of `cell`. */
export const CELL_GLSL = /* glsl */ `
float wxCell( vec2 p ) { ivec2 i = ivec2( p ); uint h = uint( i.x ) * 374761393u + uint( i.y ) * 668265263u; h = ( h ^ ( h >> 13 ) ) * 1274126177u; return float( ( h ^ ( h >> 16 ) ) & 65535u ) / 65535.0; }`;

/** 0..1 for a pair of whole numbers. */
export function cell(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) & 65535) / 65535;
}

export function value(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  let [a, b] = [x - i, y - j];
  a *= a * (3 - 2 * a);
  b *= b * (3 - 2 * b);
  const low = cell(i, j) * (1 - a) + cell(i + 1, j) * a;
  return low * (1 - b) + (cell(i, j + 1) * (1 - a) + cell(i + 1, j + 1) * a) * b;
}
const sunkAt = (x: number, y: number): number => (value(x, y) * 4 + value(x * 2.13 + 7.7, y * 2.13 + 7.7) * 2 + value(x * 4.37 + 3.1, y * 4.37 + 3.1)) / 7;

/** The picture of small noise at (u, v) laps, one of its four channels, 0..1. */
function noise(u: number, v: number, channel: number): number {
  const { data, width: n } = detailTexture().image as { data: Uint8Array; width: number };
  const [x, y] = [u * n - 0.5, v * n - 0.5];
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const at = (p: number, q: number): number => data[((q & (n - 1)) * n + (p & (n - 1))) * 4 + channel]!;
  const [a, b] = [x - i, y - j];
  return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255;
}

export interface Spot {
  x: number;
  z: number;
  /** How full the puddles are (`wxGround.y`), 0..1. */
  full: number;
  /** Depth of the hollow of the terrain there, 1 = `FULL_DEPTH`. */
  hollow: number;
  /** 0..1 towards the kerb (`gutter`). */
  gutter: number;
  /** On a street, not on open ground, which lets water in. */
  street: boolean;
  /** Puddles on level ground as well (switch `flatPuddles`). */
  flat: boolean;
  /** Water on the street by its own rule (street-water.ts), 1 = `FULL_DEPTH`; then `gutter` does not count. Left out = without that rule. */
  laid?: number;
}

/** The numbers of the shader's block; it reads them from here. */
export const POOL = { hollow: 0.85, fine: 0.3, broad: 0.22, gutter: 0.42, line: [0.95, 0.24], sunk: [0.86, 0.61], ground: 0.025, scale: 0.19, shift: 3.7, ragged: 0.05, runsOff: 0.03, edge: 0.01, rarer: 0.05 } as const;
/** Metres of water for each step over the edge of a puddle on level ground. */
const DEEPER = 0.32;

/** Metres of water that stands there; 0 = no puddle. Without snow, roofs and slopes, which the asker knows. */
export function poolDepth(s: Spot): number {
  if (s.full <= 0.01) return 0;
  const n1 = noise(s.x * 0.19, s.z * 0.19, 0) - 0.5;
  const mix = ([a, b]: readonly [number, number]): number => a + (b - a) * Math.min(1, s.full);
  const deep = s.hollow * POOL.hollow + n1 * POOL.fine + (noise(s.x * 0.031, s.z * 0.031, 3) - 0.5) * POOL.broad + (s.street && s.laid === undefined ? s.gutter * POOL.gutter : 0);
  let over = ((deep - mix(POOL.line)) / POOL.hollow) * FULL_DEPTH;
  if (s.flat) over = Math.max(over, (sunkAt(s.x * POOL.scale + POOL.shift, s.z * POOL.scale + POOL.shift) + n1 * POOL.ragged - mix(POOL.sunk) - (!s.street ? POOL.ground : s.laid === undefined ? 0 : POOL.rarer)) * DEEPER);
  if (s.laid) over = Math.max(over, s.laid * FULL_DEPTH - POOL.runsOff * (1 - Math.min(1, s.full)) + n1 * POOL.edge);
  return Math.max(0, Math.min(FULL_DEPTH, over));
}

/** The strip along the kerb that the streets carry in their points: 0 a metre away, 0.8 at the gutter, 1 at the stones (tools/bake/roads_geom.py). */
export const gutter = (toKerb: number): number => (toKerb >= 1 ? 0 : toKerb > 0.3 ? ((1 - toKerb) / 0.7) * 0.8 : 1 - toKerb);

const ROUND = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);
/** Metres to the next kerb, seen by the step up to the pavement; 1 = none within a metre. */
export function toKerb(x: number, z: number, heightAt: (x: number, z: number) => number | null): number {
  const here = heightAt(x, z);
  if (here === null) return 1;
  for (let r = 0.1; r < 1; r += 0.15) {
    for (const [dx, dz] of ROUND) {
      const step = (heightAt(x + dx * r, z + dz * r) ?? here) - here;
      if (step > 0.025 && step < 0.3) return r;
    }
  }
  return 1;
}
