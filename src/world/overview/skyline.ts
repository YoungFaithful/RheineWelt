// The skyline: tall buildings of the whole city as plain blocks, from where the far view begins to
// close in haze (`farEnd`) to the end of sight. One mesh, made in idle moments from the houses of
// the map data; nothing is fetched for it.
import * as THREE from 'three';
import type { GroundAt, TileData } from '../../core/types';
import { geometryOf, still } from '../meshes';
import { skylineMaterial } from './materials';

/** Metres: buildings of this height and more. */
export const TALL = 25;
/** Square metres of ground plan: no masts and chimney pots. */
const LEAST = 80;
/** Bridges and their parts (their outline is the whole bridge, not a tower). */
const BRIDGE = /^(53001|51009)/;
/** Metres a corner may move when an outline is made simpler. */
const ROUGH = 1.5;
/** Metres the block is larger than the far view's own, which it covers. */
const COVER = 0.4;

export interface TallHouse {
  ring: number[];
  h: number;
}

/** Twice the signed area. */
function area2(r: readonly number[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!;
  return a;
}

/** An outline without the corners that hardly stand out; never fewer than three. */
export function simpler(ring: readonly number[], rough = ROUGH): number[] {
  const r = [...ring];
  if (r.length > 6 && r[0] === r.at(-2) && r[1] === r.at(-1)) r.length -= 2;
  while (r.length > 6) {
    let [least, at] = [rough, -1];
    for (let i = 0; i < r.length; i += 2) {
      const a = (i + r.length - 2) % r.length;
      const b = (i + 2) % r.length;
      const [dx, dz] = [r[b]! - r[a]!, r[b + 1]! - r[a + 1]!];
      const off = Math.abs((r[i]! - r[a]!) * dz - (r[i + 1]! - r[a + 1]!) * dx) / (Math.hypot(dx, dz) || 1e-6);
      if (off < least) [least, at] = [off, i];
    }
    if (at < 0) break;
    r.splice(at, 2);
  }
  return r;
}

export function tallHouses(tile: Pick<TileData, 'buildings'>): TallHouse[] {
  const out: TallHouse[] = [];
  for (const b of tile.buildings) if (b.h >= TALL && !BRIDGE.test(b.fn) && Math.abs(area2(b.ring)) / 2 >= LEAST) out.push({ ring: simpler(b.ring), h: b.h });
  return out;
}

/** Triangles that fill an outline [x, z, …] with its holes, seen from above: numbers of the corners, ring after ring. */
export function facingUp(rings: readonly (readonly number[])[]): number[] {
  const [outline, ...holes] = rings.map((r) => Array.from({ length: r.length / 2 }, (_, i) => new THREE.Vector2(r[i * 2]!, r[i * 2 + 1]!)));
  const all = [outline!, ...holes].flat();
  const out: number[] = [];
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(outline!, holes) as [number, number, number][]) {
    const [p, q, r] = [all[a]!, all[b]!, all[c]!];
    const up = (q.y - p.y) * (r.x - p.x) - (q.x - p.x) * (r.y - p.y) > 0;
    out.push(a, up ? b : c, up ? c : b);
  }
  return out;
}

/** Walls and flat roofs; `aMid` = one place per building, by which it is shown or not as a whole. */
export function skylineGeometry(houses: readonly TallHouse[], groundAt: GroundAt): THREE.BufferGeometry {
  const pos: number[] = [];
  const mid: number[] = [];
  const tone: number[] = [];
  const index: number[] = [];
  for (const { ring, h } of houses) {
    const n = ring.length / 2;
    const [cx, cz] = [0, 1].map((k) => ring.reduce((s, v, i) => s + (i % 2 === k ? v : 0), 0) / n) as [number, number];
    const y = groundAt(cx, cz) ?? 0;
    const first = pos.length / 3;
    const own = 0.26 + 0.12 * Math.abs(Math.sin(cx * 12.9 + cz * 78.2));
    for (let i = 0; i < n; i++) {
      const [dx, dz] = [ring[i * 2]! - cx, ring[i * 2 + 1]! - cz];
      const grow = 1 + COVER / (Math.hypot(dx, dz) || 1);
      for (const up of [y - 4, y + h + COVER]) {
        pos.push(cx + dx * grow, up, cz + dz * grow);
        mid.push(cx, cz);
        tone.push(own);
      }
    }
    // seen from above the outline runs anticlockwise (x east, z south) when `area2` is negative
    const turn = area2(ring) < 0;
    const face = (a: number, b: number, c: number): void => void index.push(first + a, first + (turn ? b : c), first + (turn ? c : b));
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      face(i * 2, k * 2, k * 2 + 1);
      face(i * 2, k * 2 + 1, i * 2 + 1);
    }
    for (const i of facingUp([ring])) index.push(first + i * 2 + 1);
  }
  return geometryOf({ position: [pos, 3], aMid: [mid, 2], aTone: [tone, 1] }, index);
}

/** Until when there is time to spare; on a busy machine a little every tenth of a second. */
const idle = (): Promise<number> => new Promise((r) => requestIdleCallback((d) => r(performance.now() + Math.max(4, d.timeRemaining() - 4)), { timeout: 100 }));

/** `modelled`: places where a landmark has a far form of its own. */
export async function makeSkyline(tiles: readonly TileData[], groundAt: GroundAt, modelled: readonly { x: number; z: number }[]): Promise<THREE.Mesh> {
  const houses: TallHouse[] = [];
  let until = await idle();
  for (const t of tiles) {
    if (performance.now() > until) until = await idle();
    for (const b of tallHouses(t)) if (!modelled.some((m) => Math.hypot(b.ring[0]! - m.x, b.ring[1]! - m.z) < 60)) houses.push(b);
  }
  await idle();
  const mesh = still(new THREE.Mesh(skylineGeometry(houses, groundAt), skylineMaterial()), 'skyline', 'none');
  mesh.frustumCulled = false; // all round the horizon
  return mesh;
}
