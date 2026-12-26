// The world gives way: which street objects a vehicle tears out of the ground, and fences and hedges
// with a gap where it went through. Lamps and signals only at the speed the catalogue gives them, which
// is a heavy crash; young trees snap; walls, guard rails, houses and thick trunks never. No three.js in here.
import type { BoxCollision, ObjectCollision, PostCollision } from '../core/types';
import type { Car } from '../player/car';
import { FIXED_DT, type Physics } from '../player/physics';
import { CRASH, cutGap, givesWay, lossFor, speedFor, type What } from './rules';

export const isCar = (o: { model?: string }): boolean => /^(car|van)_/.test(o.model ?? '');

/** For `Knocks.heavy`. */
export function yields(o: ObjectCollision, mass: number, speed: number): boolean {
  if (isCar(o)) return speed >= CRASH.pushed.speed;
  // bollards, posts, small signs, bins, benches: at little more than walking pace, whatever hits them
  if (o.knock !== 'solid' && o.mass <= CRASH.small.mass) return speed >= CRASH.small.speed;
  return o.knock !== 'solid' && speed >= speedFor(o.breakSpeed ?? CRASH.looseSpeed, mass);
}

export interface Gap {
  what: What;
  sort: string;
  /** Kilograms the fence weighs in the blow. */
  root: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** Before a step: opens every fence and hedge the vehicle is about to hit fast enough, and takes the speed it costs. */
export function breakThrough(physics: Physics, car: Pick<Car, 'body' | 'frame'>): Gap[] {
  const v = car.body.linvel();
  const speed = Math.hypot(v.x, v.z);
  if (speed < 2) return [];
  const { half } = car.frame;
  const [p, q, mass] = [car.body.translation(), car.body.rotation(), car.body.mass()];
  const ahead = (3 * FIXED_DT) / 2;
  const at = { x: p.x + v.x * ahead, y: p.y, z: p.z + v.z * ahead };
  const found: { collider: number; box: BoxCollision }[] = physics.boxesIn(at, q, { x: half.x + 0.05, y: half.y, z: half.z + speed * ahead + 0.05 });
  const gaps: Gap[] = [];
  for (const { collider, box } of found) {
    const g = givesWay(box.sort);
    if (!g) continue;
    const [ux, uz] = [Math.cos(box.rotation), -Math.sin(box.rotation)];
    const [nx, nz] = [-uz, ux];
    const off = (box.x - p.x) * nx + (box.z - p.z) * nz;
    const vn = v.x * nx + v.z * nz;
    const along = (p.x - box.x) * ux + (p.z - box.z) * uz;
    const vu = v.x * ux + v.z * uz;
    // against its end the whole speed counts, beside it only what goes towards it
    const end = Math.abs(along) > box.hx && along * vu < 0;
    const closing = end ? speed : off * vn > 0 ? Math.abs(vn) : 0;
    if (closing < speedFor(g.speed, mass)) continue;
    const t = Math.abs(vn) > 1 ? Math.min(0.3, Math.max(0, off / vn)) : 0;
    const f = { x: -2 * (q.x * q.z + q.w * q.y), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) };
    const lengthwise = Math.abs(f.x * ux + f.z * uz);
    const width = 2 * (half.z * lengthwise + half.x * Math.sqrt(Math.max(0, 1 - lengthwise * lengthwise)) + CRASH.gap.beside);
    const { rest, ax, az, bx, bz } = cutGap(box, p.x + v.x * t, p.z + v.z * t, width);
    physics.breakBox(collider, rest);
    gaps.push({ what: g.what, sort: box.sort!, root: g.root, ax, az, bx, bz });
  }
  if (gaps.length) slow(car.body, Math.max(...gaps.map((g) => g.root)));
  return gaps;
}

/** m/s from which a young tree of this height snaps, and what it weighs in the blow, kg. */
export const snapsAt = (height: number): { speed: number; root: number } => ({ speed: CRASH.youngTree.speed + CRASH.youngTree.perMetre * height, root: CRASH.youngTree.root * height * height });

/** Before a step: snaps the young trees the vehicle is about to hit fast enough, and takes the speed that costs. */
export function snapTrees(physics: Physics, car: Pick<Car, 'body' | 'frame'>): { post: PostCollision; root: number }[] {
  const v = car.body.linvel();
  const speed = Math.hypot(v.x, v.z);
  if (speed < CRASH.youngTree.speed) return [];
  const { half } = car.frame;
  const [p, q, mass] = [car.body.translation(), car.body.rotation(), car.body.mass()];
  const ahead = (3 * FIXED_DT) / 2;
  const hit = physics.youngTreesIn({ x: p.x + v.x * ahead, y: p.y, z: p.z + v.z * ahead }, q, { x: half.x + 0.05, y: half.y, z: half.z + speed * ahead + 0.05 }).flatMap(({ collider, post }) => {
    const { speed: least, root } = snapsAt(post.young!);
    if ((post.x - p.x) * v.x + (post.z - p.z) * v.z <= 0 || speed < speedFor(least, mass)) return [];
    physics.snap(collider);
    return [{ post, root }];
  });
  if (hit.length) slow(car.body, Math.max(...hit.map((h) => h.root)));
  return hit;
}

/** What is torn out of the ground takes speed with it, besides its own weight. */
export function slow(body: Car['body'], root: number): void {
  const v = body.linvel();
  const k = 1 - lossFor(root, body.mass());
  body.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
}
