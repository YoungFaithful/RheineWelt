// The market square on the day of the parade: the grandstands before the town hall, the commentator, barriers, and
// people everywhere but on the way of the column.
import * as THREE from 'three';
import def from '@region/content/carnival/parade.json';
import { compassToHeading } from '../../../core/coords';
import { KINDS, type Reveller } from '../shared/crowd';
import type { CostumeName } from '../shared/crowd/costumes';
import { dice, out, patch, type Keep, type Kit, type Steps, type Taken } from './kit';
import { dressGround, dressParade, dressPeople } from './photo';
import type { Route } from './route';
import { buildDesk, buildGrandstand, DESK, ROW, seatAt } from './stands';
import { buildBarrier } from './wagon';

/** Costumes that can sit: no robe or cape to stick out through the bench. */
const SITS: readonly CostumeName[] = ['guest', 'guest', 'guest', 'guest', 'guest', 'guest', 'society', 'society', 'society', 'clown', 'cowboy', 'cowboy2', 'pirate', 'cow', 'tiger', 'plain', 'plain', 'party', 'party', 'chick', 'hippie', 'frog', 'harlequin', 'lion', 'neon', 'bunny', 'chef'];
/** Every so many barriers there is a way through. */
const GATE = 6;

export function* buildSquare(kit: Kit, route: Route, o: { keep?: readonly Keep[]; bare?: boolean; photo?: readonly [number, number] } = {}): Steps {
  const { stands, desk, crowd, garlands, half, from, to } = def.square;
  const people: Reveller[] = [];
  const random = dice(2702);
  const middle = { x: (crowd.from[0]! + crowd.to[0]!) / 2, z: (crowd.from[1]! + crowd.to[1]!) / 2 };
  const base = new THREE.Vector3(middle.x, kit.ground(middle.x, middle.z), middle.z);
  const [furniture, rails]: [Taken[], Taken[]] = [[], []];
  for (const s of stands) {
    const [h, foot] = [compassToHeading(s.to), kit.ground(s.x, s.z)];
    const g = kit.workshop();
    buildGrandstand(g, s);
    kit.mesh(g, 'grandstand', new THREE.Vector3(s.x, foot, s.z), h);
    for (let r = 0; r < s.rows; r++) for (let x = -s.wide / 2 + 0.4; x < s.wide / 2 - 0.3; x += 0.6) {
      if (random() < 0.06) continue;
      const p = seatAt(x + (random() - 0.5) * 0.1, r);
      const up = random() < 0.32;
      people.push({
        ...out(s, h, p.x, p.z + (up ? -0.12 : 0.08)), y: foot + p.y, heading: h + (random() - 0.5) * 0.5, kind: KINDS[Math.floor(random() * KINDS.length)]!, costume: SITS[Math.floor(random() * SITS.length)]!,
        move: up ? (['cheer', 'wave', 'clap'] as const)[Math.floor(random() * 3)]! : (['sit', 'sitClap', 'sitWave', 'sitClap'] as const)[Math.floor(random() * 4)]!, size: 0.95 + random() * 0.08, pace: 0.85 + random() * 0.3, chance: random(),
      });
    }
    furniture.push(patch(s, [-s.wide / 2 - 0.4, s.wide / 2 + 0.4], [-4, 12]));
    rails.push(patch(s, [-s.wide / 2 - 3.2, s.wide / 2 + 3.2], [-4, 12])); // no barrier in the gap between two stands
    kit.solid(s, [-s.wide / 2, s.wide / 2], [0.2, 0.5 + s.rows * ROW.deep], ROW.first + s.rows * ROW.rise + 1);
    yield;
  }
  // the commentator and his guest
  const d = kit.workshop();
  buildDesk(d, desk.text);
  const [dh, dy] = [compassToHeading(desk.to), kit.ground(desk.x, desk.z)];
  kit.mesh(d, 'commentator', new THREE.Vector3(desk.x, dy, desk.z), dh);
  for (const [x, costume, move] of [[-0.55, 'society', 'speak'], [0.5, 'guest', 'wave']] as const) people.push({ ...out(desk, dh, x, 1.15), y: dy + DESK.high, heading: dh, kind: x < 0 ? 'man_senior' : 'woman_blazer', costume, move, chance: random() });
  furniture.push(patch(desk, [-1.9, 1.9], [-1, 3]));
  kit.solid(desk, [-1.5, 1.5], [0, 2.4], DESK.high + 2.4);
  yield;

  // barriers on both sides of the way, except where the grandstand has its own rail
  const fence = kit.workshop();
  const [first, last] = [route.near(from[0]!, from[1]!).metres, route.near(to[0]!, to[1]!).metres];
  for (const k of [-1, 1]) for (let m = first, n = 0; m < last; m += 2.5, n++) {
    const p = route.at(m, k * half);
    // the inside of a bend is shorter than its middle
    if (n % GATE === GATE - 1 || route.near(p.x, p.z).off < half - 0.15 || [...furniture, ...rails].some((t) => t(p.x, p.z))) continue;
    const y = kit.room(p.x, p.z);
    if (y === null) continue;
    fence.place(p.x - base.x, y - base.y, p.z - base.z, p.heading + Math.PI / 2);
    buildBarrier(fence);
    kit.solid({ x: p.x, z: p.z, to: (-p.heading * 180) / Math.PI }, [-0.05, 0.05], [-1.22, 1.22], 1.1);
  }
  kit.mesh(fence, 'barriers', base);
  yield;
  const way: Taken = (x, z) => route.near(x, z).off < half + 0.35;
  const packed = people.length;
  yield* kit.pack(people, random, crowd, [...furniture, way], o.keep ?? [], (x, z) => {
    // at the nearest piece of the column, a little up the street
    const p = route.at(route.near(x, z).metres - 3);
    return Math.atan2(-(p.x - x), -(p.z - z));
  }, ['cheer', 'wave', 'wave', 'clap', 'idle', 'beer', 'cheer']);
  if (o.bare) for (const p of people) if (p.costume === 'balloons') p.costume = 'clown';
  if (o.photo) {
    dressPeople(people, packed, random);
    const dressed = people.length;
    dressParade(kit, route, route.near(desk.x, desk.z).metres, half, people, random);
    // nobody right under the camera
    const seen = people.splice(dressed).filter((p) => !(o.keep ?? []).some(([x, z, r]) => Math.hypot(x - p.x, z - p.z) < r));
    people.push(...seen);
    dressGround(kit, { x: o.photo[0], z: o.photo[1] }, 24, 120, random);
  }
  yield* kit.crowds.sew(people);
  kit.lot('square', people);
  kit.garlands(garlands, base);
  kit.scraps(4200, [48, 10, 44], base, random);
  kit.harden();
}
