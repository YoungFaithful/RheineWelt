// The arithmetic of both maps, without the browser (tests/unit/map.test.ts).

import type { Ground } from '../../world/routing/track';

export type { Ground };
export interface Point {
  x: number;
  y: number;
}

/** World (metres, x east, z south) to picture (pixels, x right, y down). */
export interface MapView {
  /** The place in the world that lies at `ox, oy` in the picture. */
  cx: number;
  cz: number;
  /** Pixels per metre. */
  scale: number;
  /** The heading that points up, radians: 0 = north, positive = left (docs/contracts/runtime.md). */
  up: number;
  ox: number;
  oy: number;
}

export function toPicture(v: MapView, x: number, z: number): Point {
  const dx = (x - v.cx) * v.scale;
  const dz = (z - v.cz) * v.scale;
  const c = Math.cos(v.up);
  const s = Math.sin(v.up);
  return { x: v.ox + dx * c - dz * s, y: v.oy + dx * s + dz * c };
}

export function toGround(v: MapView, x: number, y: number): Ground {
  const dx = (x - v.ox) / v.scale;
  const dy = (y - v.oy) / v.scale;
  const c = Math.cos(v.up);
  const s = Math.sin(v.up);
  return { x: v.cx + dx * c + dy * s, z: v.cz - dx * s + dy * c };
}

/** Keeps a point within `radius` of the middle, in its direction. */
export function stickToRim(p: Point, middle: Point, radius: number): Point & { stuck: boolean } {
  const dx = p.x - middle.x;
  const dy = p.y - middle.y;
  const d = Math.hypot(dx, dy);
  if (d <= radius) return { x: p.x, y: p.y, stuck: false };
  return { x: middle.x + (dx / d) * radius, y: middle.y + (dy / d) * radius, stuck: true };
}

export { RouteTrack } from '../../world/routing/track';
