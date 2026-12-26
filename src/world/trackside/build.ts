// Shapes of what stands beside the tracks. Frame: the corner of the square, heights from `base`; a sign faces −z at heading 0.
import * as THREE from 'three';
import type { GroundAt, PostCollision } from '../../core/types';
import { rgb, Shape, type Rgb } from '../market/shape';
import { PICTURE } from './look';
import type { Square } from './plan';

const STEEL = rgb(0x6d7376);
const BLACK = rgb(0x17191b);
const CONCRETE = rgb(0x8f8d85);
const HOLLOW = rgb(0x1e1d1b);
const WHITE: Rgb = [0.92, 0.92, 0.9];
const GREEN: Rgb = [0.1, 1, 0.55];
/** The lids lie so far over the ballast; half their width. */
const LID = { up: 0.1, half: 0.18 };
/** Can, bottle, paper, bag: width, height, depth, colour. */
const LITTER: readonly (readonly [number, number, number, Rgb])[] = [[0.12, 0.065, 0.065, rgb(0xa9adb0)], [0.22, 0.07, 0.07, rgb(0x2f5a36)], [0.26, 0.012, 0.2, rgb(0xd9d6cc)], [0.3, 0.09, 0.22, rgb(0xb9c3c9)]];

export interface Built {
  /** Stands and throws a shadow; null = nothing. */
  signs: THREE.BufferGeometry | null;
  low: THREE.BufferGeometry | null;
  posts: PostCollision[];
}

export function buildSquare(q: Square, base: number, groundAt: GroundAt): Built {
  const signs = new Shape(PICTURE.white);
  const posts: PostCollision[] = [];
  const plate = (y: number, w: number, h: number, z: number, colour: Rgb, rect = PICTURE.white, x = 0): void => signs.quad([x + w / 2, y - h / 2, z], [x - w / 2, y - h / 2, z], [x - w / 2, y + h / 2, z], [x + w / 2, y + h / 2, z], colour, 0, rect);
  const stand = (x: number, z: number, dx: number, dz: number): number | null => {
    const y = groundAt(x, z);
    if (y !== null) signs.place(x - q.x0, y - base, z - q.z0, Math.atan2(dx, dz));
    return y;
  };
  for (const [x, z, dx, dz, kind, speed] of q.signals) {
    const y = stand(x, z, dx, dz);
    if (y === null) continue;
    if (kind === 'speed') {
      signs.box(0, 1.35, 0.04, 0.07, 2.7, 0.07, STEEL);
      signs.box(0, 2.45, 0, 0.56, 0.62, 0.03, WHITE);
      const figures = String(speed);
      const w = 0.42 / figures.length;
      [...figures].forEach((f, i) => plate(2.45, Math.min(0.3, w), 0.5, -0.017, WHITE, PICTURE.figure(Number(f)), (figures.length - 1) * w * 0.5 - i * w));
    } else {
      const top = kind === 'main' ? 5.6 : 4.7;
      signs.box(0, top / 2, 0.1, 0.16, top, 0.12, STEEL);
      signs.box(0, 0.12, 0.1, 0.5, 0.35, 0.5, CONCRETE);
      const [w, h] = kind === 'main' ? [0.78, 1.3] : [0.86, 0.86];
      signs.box(0, top - h / 2, 0, w, h, 0.1, BLACK);
      // each lamp under its hood; the lit one is green, for the line is free
      const lamps = kind === 'main' ? [[0.17, 0.4, 1], [-0.17, 0.4, 0], [0.17, 0, 0], [0.17, -0.4, 0]] : [[-0.2, 0.2, 1], [0.2, 0.2, 0], [0.2, -0.2, 1], [-0.2, -0.2, 0]];
      for (const [u, v, lit] of lamps as [number, number, number][]) {
        signs.box(u, top - h / 2 + v + 0.1, -0.13, 0.2, 0.02, 0.18, BLACK);
        signs.box(u, top - h / 2 + v, -0.06, 0.13, 0.13, 0.03, lit ? GREEN : rgb(0x2c2f31), lit ? 7 : 0);
      }
      if (kind === 'main') plate(top - h - 0.45, 0.17, 0.62, 0.03, WHITE, PICTURE.mast);
      else plate(1.75, 0.5, 0.85, 0.03, WHITE, PICTURE.announce);
      posts.push({ x: x - dx * -0.1, z: z - dz * -0.1, y0: y - 0.3, y1: y + top, radius: 0.12 });
    }
  }
  for (const [x, z, dx, dz, km] of q.boards) {
    const [whole, tenth] = km.split('.') as [string, string];
    for (const s of [1, -1]) {
      if (stand(x, z, dx * s, dz * s) === null) continue;
      if (s > 0) {
        signs.box(0, 0.8, 0.03, 0.07, 1.6, 0.05, STEEL);
        signs.box(0, 1.45, 0, 0.42, 0.62, 0.02, WHITE);
      }
      const w = 0.32 / Math.max(2, whole.length);
      [...whole].forEach((f, i) => plate(1.6, w, 0.24, -0.013, WHITE, PICTURE.figure(Number(f)), (whole.length - 1) * w * 0.5 - i * w));
      plate(1.32, 0.16, 0.24, -0.013, WHITE, PICTURE.figure(Number(tenth)));
    }
  }

  const low = new Shape(PICTURE.white);
  low.place(0, 0, 0);
  for (const { ax, az, bx, bz, open } of q.lids) {
    const [ya, yb] = [groundAt(ax, az), groundAt(bx, bz)];
    if (ya === null || yb === null) continue;
    const long = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / long, (bz - az) / long];
    // a finger's breadth between two lids
    const at = (end: 0 | 1, side: number, up: number): [number, number, number] => {
      const s = end ? long - 0.015 : 0.015;
      return [ax + dx * s - dz * side * LID.half - q.x0, (end ? yb : ya) - base + up, az + dz * s + dx * side * LID.half - q.z0];
    };
    const tone = 0.86 + 0.28 * ((Math.abs(ax * 7.3 + az * 3.1)) % 1);
    const colour = CONCRETE.map((v) => v * tone) as unknown as Rgb;
    const up = open ? LID.up - 0.05 : LID.up;
    low.quad(at(0, 1, up), at(1, 1, up), at(1, -1, up), at(0, -1, up), open ? HOLLOW : colour);
    low.quad(at(0, -1, -0.15), at(0, -1, LID.up), at(1, -1, LID.up), at(1, -1, -0.15), colour);
    low.quad(at(0, 1, LID.up), at(0, 1, -0.15), at(1, 1, -0.15), at(1, 1, LID.up), colour);
  }
  for (const { x, z, turn, kind } of q.litter) {
    const y = groundAt(x, z);
    if (y === null) continue;
    const [w, h, d, colour] = LITTER[kind]!;
    low.place(x - q.x0, y - base + 0.05, z - q.z0, turn);
    low.box(0, h / 2, 0, w, h, d, colour);
  }
  return { signs: signs.points ? signs.geometry() : null, low: low.points ? low.geometry() : null, posts };
}
