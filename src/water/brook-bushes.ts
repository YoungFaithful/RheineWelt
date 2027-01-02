// Bushes on the banks of a brook under trees (switch `brookBushes`). The baked world knows the trees along the small waters, but almost none
// of the bushes below them, so a brook that is hidden in green lay open in a lawn. Bushes stand where trees are near, above the water,
// in groups with gaps, never on a way, paving or a bridge. Everything comes from the place. Pure maths, no three.js.
import type { BarrierLine, GroundAt, RoadLine, WaterShape } from '../core/types';
import type { ShrubRecord } from '../world/layers';

const FLOWS = new Set(['river', 'stream', 'ditch', 'drain']);
/** Wider than this it is a river with banks of its own. */
const WIDEST = 6;
/** Metres between two places for a bush on one bank; nearest and farthest from the mapped edge of the water. */
const STEP = 1.5;
const [FROM, TO] = [0.9, 3.4];
/** A tree this near makes a wooded bank; the ground stands this far over the bed. */
const TREE = 7;
const OVER = 0.55;
/** Metres kept free beside ways, railings and fences: who walks there sees the brook, not a bush. */
const WAY = 3;
/** Ground classes a bush grows on, and water: the class picture has it wider than the brook, `OVER` keeps the bush out of it. */
const SOFT = new Set([4, 5, 6, 7, 8]);
/** Seeds below this give the loose bushes that lose their leaves (`plantTile`); above it stand clipped balls and evergreens of gardens. */
const WILD = 128;

const chance = (x: number, z: number, n: number): number => {
  const h = Math.sin(Math.round(x * 10) * 12.9898 + Math.round(z * 10) * 78.233 + n * 37.719) * 43758.5453;
  return h - Math.floor(h);
};
const group = (x: number, z: number): number => 0.5 + 0.28 * Math.sin(x * 0.37 + z * 0.21) + 0.22 * Math.sin(z * 0.53 - x * 0.17 + 2);

type Way = Pick<RoadLine, 'line' | 'width'> & { tunnel?: unknown };

/** `own`: is the place in this tile? Each tile plants its own pieces, so nothing stands twice. */
export function brookBushes(water: readonly WaterShape[], trees: readonly { x: number; z: number }[], ways: readonly Way[], groundAt: GroundAt, classAt: (x: number, z: number) => number, own: (x: number, z: number) => boolean, fences: readonly Pick<BarrierLine, 'line'>[] = []): ShrubRecord[] {
  const out: ShrubRecord[] = [];
  const cells = new Map<string, { x: number; z: number }[]>();
  for (const t of trees) {
    const key = `${Math.floor(t.x / TREE)} ${Math.floor(t.z / TREE)}`;
    cells.set(key, [...(cells.get(key) ?? []), t]);
  }
  const wooded = (x: number, z: number): boolean => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (cells.get(`${Math.floor(x / TREE) + a} ${Math.floor(z / TREE) + b}`)?.some((t) => Math.hypot(t.x - x, t.z - z) < TREE)) return true;
    return false;
  };
  const kept: Way[] = [...ways, ...fences.map(({ line }) => ({ line, width: 0.01 }))];
  const onWay = (x: number, z: number): boolean => kept.some(({ line: l, width, tunnel }) => {
    if (tunnel) return false;
    const r = (width || 3) / 2 + (WAY);
    for (let i = 0; i + 3 < l.length; i += 2) {
      const [ax, az, dx, dz] = [l[i]!, l[i + 1]!, l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - t * dx, z - az - t * dz) < r) return true;
    }
    return false;
  });
  const courses = water.filter((s) => s.line && !s.tunnel && !s.modelled && FLOWS.has(s.kind) && (s.width ?? 2) <= WIDEST);
  /** In the water of this or another brook: in a bend the other reach may be nearer than its own. */
  const inBrook = (x: number, z: number): boolean => courses.some(({ line: l, width = 2 }) => {
    for (let i = 0; i + 3 < l!.length; i += 2) {
      const [ax, az, dx, dz] = [l![i]!, l![i + 1]!, l![i + 2]! - l![i]!, l![i + 3]! - l![i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - t * dx, z - az - t * dz) < width / 2 + FROM - 0.1) return true;
    }
    return false;
  });
  for (const { line: l, width = 2 } of courses) {
    let rest = STEP / 2;
    for (let i = 0; i + 3 < l!.length; i += 2) {
      const [ax, az, bx, bz] = [l![i]!, l![i + 1]!, l![i + 2]!, l![i + 3]!];
      const long = Math.hypot(bx - ax, bz - az);
      if (long < 1e-6) continue;
      const [dx, dz] = [(bx - ax) / long, (bz - az) / long];
      let d = rest;
      for (; d < long; d += STEP) {
        const [cx, cz] = [ax + dx * d, az + dz * d];
        for (const side of [-1, 1]) {
          const dice = chance(cx, cz, side);
          if (group(cx + side * 9, cz) < 0.3 + 0.25 * dice) continue;
          const o = width / 2 + FROM + (TO - FROM) * chance(cx, cz, side + 5);
          const [x, z] = [cx - dz * side * o, cz + dx * side * o];
          if (!own(x, z) || !wooded(x, z) || inBrook(x, z) || onWay(x, z)) continue;
          if (![[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].every(([a, b]) => SOFT.has(classAt(x + a!, z + b!)))) continue;
          const [bed, here] = [groundAt(cx, cz), groundAt(x, z)];
          if (bed === null || here === null || here - bed < OVER) continue;
          out.push({ x, z, h: 1.1 + 1.5 * chance(x, z, 7), hedge: false, seed: Math.floor(WILD * chance(x, z, 8)) });
        }
      }
      rest = d - long;
    }
  }
  return out;
}
