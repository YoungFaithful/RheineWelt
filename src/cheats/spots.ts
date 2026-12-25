// Where a person or a vehicle can be put: on solid ground, clear of walls, posts, people and other
// vehicles, on the same level as the one who asks (street below a bridge or its deck). Pure physics.
import { headingToDir } from '../core/coords';
import type { Bounds, GroundAt, RoadApi, Vec3 } from '../core/types';
import { CAR, yawQuat } from '../player/car';
import { floorNear } from '../player/floor';
import { G_ALL, G_BUILDING, G_GROUND, G_KERB_FACE, G_WALKER, type Physics, RAPIER, groups } from '../player/physics';
import { FEET, WALKER } from '../player/walker';
import type { Water } from '../vehicles/water';
import type { RoadNetwork } from '../world/roads';

export interface Land {
  physics: Physics;
  groundAt: GroundAt;
  bounds: () => Bounds;
  isWater: (x: number, z: number) => boolean;
}

/** The free space a vehicle needs round its middle, metres. */
export interface Room {
  /** Half its width and length. */
  x: number;
  z: number;
  /** Its height above the ground. */
  top: number;
  /** What hangs on behind the length `z` (the rear part of the bus). */
  behind?: number;
}

export interface VehicleSpot {
  x: number;
  z: number;
  /** Height of the floor there. */
  y: number;
  heading: number;
}

const CAR_ROOM: Room = { x: CAR.halfExtents.x, z: CAR.halfExtents.z, top: 1.5 };
/** Free space kept round a vehicle, metres. */
const MARGIN = 0.35;
/** The floor under a vehicle may differ by this much from corner to middle. */
const UNEVEN = 0.35;
/** Room to a person, metres from the outline. */
const PERSON = 0.6;

function inside(land: Land, x: number, z: number, edge: number): boolean {
  const b = land.bounds();
  return x > b.x0 + edge && x < b.x1 - edge && z > b.z0 + edge && z < b.z1 - edge;
}

/** `floorNear`, a few millimetres aside: a ray exactly on a line of the 2 m height grid falls through between its triangles. */
const floorAt = (physics: Physics, x: number, z: number, y: number, up?: number, down?: number): number | null => floorNear(physics, x + 0.004, z + 0.003, y, up, down);

/** Nothing solid in a box of these half sizes but the floor and the edges of pavements, which a wheel climbs. */
const clear = (physics: Physics, centre: Vec3, heading: number, x: number, y: number, z: number): boolean =>
  !physics.world.intersectionWithShape(centre, yawQuat(heading), new RAPIER.Cuboid(x + MARGIN, y, z + MARGIN), undefined, groups(G_ALL, G_ALL & ~G_GROUND & ~G_KERB_FACE));

/** Can a vehicle of this size stand here, on the floor nearest to the height `y`? Returns the height of that floor. */
export function vehicleFits(land: Land, x: number, z: number, y: number, heading: number, room: Room = CAR_ROOM, people: readonly Vec3[] = []): number | null {
  const { physics } = land;
  if (!inside(land, x, z, room.z + 2) || physics.insideBarrier(x, z)) return null;
  const floor = floorAt(physics, x, z, y);
  if (floor === null) return null;
  const f = headingToDir(heading);
  const at = (right: number, ahead: number): [number, number] => [x - f.z * right + f.x * ahead, z + f.x * right + f.z * ahead];
  const tail = room.z + (room.behind ?? 0);
  for (const [r, a] of [[-room.x, -tail], [room.x, -tail], [-room.x, room.z], [room.x, room.z], [0, -tail], [0, room.z]] as const) {
    const [cx, cz] = at(r, a);
    if (!inside(land, cx, cz, 1)) return null;
    const h = floorAt(physics, cx, cz, floor);
    if (h === null || Math.abs(h - floor) > UNEVEN) return null;
    if (h - (land.groundAt(cx, cz) ?? h) < 1 && land.isWater(cx, cz)) return null;
  }
  for (const p of people) {
    const [dx, dz] = [p.x - x, p.z - z];
    if (Math.abs(p.y - floor) < 3 && Math.abs(-f.z * dx + f.x * dz) < room.x + PERSON && Math.abs(f.x * dx + f.z * dz + (room.behind ?? 0) / 2) < (room.z + tail) / 2 + PERSON) return null;
  }
  const high = Math.max(0.3, (room.top - UNEVEN - 0.1) / 2);
  const [mx, mz] = at(0, (room.z - tail) / 2);
  return clear(physics, { x: mx, y: floor + UNEVEN + 0.1 + high, z: mz }, heading, room.x, high, (room.z + tail) / 2) ? floor : null;
}

/** Nothing between the two points at chest height: the spot is in the same room, court or street. */
function inSight(land: Land, from: Vec3, x: number, y: number, z: number): boolean {
  const [dx, dy, dz] = [x - from.x, y - from.y, z - from.z];
  const d = Math.hypot(dx, dy, dz);
  return d < 0.1 || land.physics.castRay(from.x, from.y + 1.2, from.z, dx / d, dy / d, dz / d, d, G_GROUND | G_BUILDING) === null;
}

/** Tried one after the other: straight ahead first, then further to the sides, behind at last. */
const TURNS = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.35, -1.35, 1.8, -1.8, 2.3, -2.3, Math.PI];

/** The nearest free spot for a vehicle in front of somebody at `from` (his feet) who looks along `heading`. */
export function vehicleSpot(land: Land, from: Vec3, heading: number, room: Room = CAR_ROOM, people: readonly Vec3[] = [], reach = 40): VehicleSpot | null {
  for (let r = Math.max(room.x, room.z) + 2.5; r <= reach; r += r < 14 ? 1.5 : 3) {
    for (const turn of TURNS) {
      const dir = headingToDir(heading + turn);
      const [x, z] = [from.x + dir.x * r, from.z + dir.z * r];
      for (const h of [heading, heading + Math.PI / 2, heading + Math.PI / 4]) {
        const y = vehicleFits(land, x, z, from.y, h, room, people);
        if (y !== null && Math.abs(y - from.y) < 2.5 && inSight(land, from, x, y, z)) return { x, z, y, heading: h };
      }
    }
  }
  return null;
}

/** The nearest open water for a boat, lying along the bank, clear of other vehicles. */
export function boatSpot(land: Land, water: Water, at: { x: number; z: number }, room: Room, reach = 60): VehicleSpot | null {
  const free = room.x + 0.5;
  for (let r = 0; r <= reach; r += 1) {
    const n = r === 0 ? 1 : Math.max(12, Math.round(r * 3));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const [x, z] = [at.x + Math.cos(a) * r, at.z + Math.sin(a) * r];
      const y = land.groundAt(x, z);
      if (y === null || !inside(land, x, z, room.z + 2) || !water.at(x, z) || (water.bank(x, z, free)?.distance ?? free) < free) continue;
      const bank = water.bank(x, z, 12);
      const heading = bank ? Math.atan2(bank.z - z, -(bank.x - x)) : 0;
      const f = headingToDir(heading);
      if (![-0.9, 0.9].every((k) => water.at(x + f.x * room.z * k, z + f.z * room.z * k))) continue;
      if (clear(land.physics, { x, y: y + 0.9, z }, heading, room.x, 0.4, room.z)) return { x, z, y, heading };
    }
  }
  return null;
}

/** Can somebody stand here under the open sky, on the ground or (with `y`) on the floor right below that height? Returns the height. */
export function standHeight(land: Land, x: number, z: number, y?: number): number | null {
  const { physics } = land;
  const ground = land.groundAt(x, z);
  if (ground === null || !inside(land, x, z, 2)) return null;
  const floor = y === undefined ? ground : floorAt(physics, x, z, y, 0.4, 0.9);
  if (floor === null || floor < ground - 0.1) return null;
  if (floor - ground < 0.5 && land.isWater(x, z)) return null;
  const body = new RAPIER.Capsule(WALKER.halfHeight, WALKER.radius);
  if (physics.world.intersectionWithShape({ x, y: floor + FEET + 0.25, z }, { x: 0, y: 0, z: 0, w: 1 }, body, undefined, groups(G_WALKER, G_ALL & ~G_WALKER))) return null;
  // a roof overhead: in a house (they are hollow shells) or under a bridge
  return physics.castRay(x, floor + 0.5, z, 0, 1, 0, 120, G_BUILDING) === null ? floor : null;
}

/** The nearest free ground to stand on; right here first. */
export function standSpot(land: Land, x: number, z: number, reach = 160): Vec3 | null {
  const b = land.bounds();
  const cx = Math.min(b.x1 - 2.5, Math.max(b.x0 + 2.5, x));
  const cz = Math.min(b.z1 - 2.5, Math.max(b.z0 + 2.5, z));
  for (let r = 0; r <= reach; r += r < 20 ? 1 : 2.5) {
    const n = r === 0 ? 1 : Math.min(32, Math.ceil((r * 2 * Math.PI) / 1.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const [px, pz] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      const y = standHeight(land, px, pz);
      if (y !== null) return { x: px, y, z: pz };
    }
  }
  return null;
}

/** What the player sits in when he jumps. */
export interface Ride {
  room: Room;
  /** Also along footpaths (two wheels). */
  paths?: boolean;
  /** For a boat: the water it needs. */
  water?: Water;
}

/** Metres round the picked point in which a street, a bank or open water is looked for. */
const JUMP_REACH = 200;

/**
 * Where somebody lands who picked this point on the map. On a bridge: on its deck. On foot: right there if one can stand
 * there, from the water on the bank, from a house on the nearest street or path. In a vehicle: on the nearest street,
 * along it, `facing` decides which way; a boat in open water. Null = no room anywhere near.
 */
export function jumpSpot(land: Land, roads: Pick<RoadApi, 'roadSpots'> & Pick<RoadNetwork, 'deckPoint'>, at: { x: number; z: number }, facing: number, ride: Ride | null, people: readonly Vec3[] = []): VehicleSpot | null {
  if (ride?.water) return boatSpot(land, ride.water, at, ride.room, JUMP_REACH);
  const along = (h: number): number => (Math.cos(h - facing) >= 0 ? h : Math.atan2(-Math.sin(h), -Math.cos(h)));
  const fits = (x: number, z: number, y: number | undefined, heading: number): VehicleSpot | null => {
    const floor = ride ? vehicleFits(land, x, z, y ?? land.groundAt(x, z) ?? 0, heading, ride.room, people) : standHeight(land, x, z, y);
    return floor === null ? null : { x, z, y: floor, heading };
  };
  const deck = roads.deckPoint(at.x, at.z);
  const onDeck = deck && ((ride ? null : fits(at.x, at.z, deck.y, along(deck.heading))) ?? fits(deck.x, deck.z, deck.y, along(deck.heading)));
  if (onDeck) return onDeck;

  if (!ride) {
    const here = fits(at.x, at.z, undefined, facing);
    if (here) return here;
    if (land.isWater(at.x, at.z)) {
      const bank = standSpot(land, at.x, at.z, JUMP_REACH);
      if (bank) return { ...bank, heading: facing };
    }
  }
  let covered: VehicleSpot | null = null;
  // a car takes a path only where no street is near
  for (const use of ride && !ride.paths ? (['car', 'foot'] as const) : (['foot'] as const)) {
    for (const p of roads.roadSpots(at.x, at.z, { for: use, maxDistance: JUMP_REACH, set: true })) {
      const spot = fits(p.x, p.z, undefined, along(p.heading));
      if (!spot) continue;
      // a roof overhead: in the tunnel under the street, or under a bridge; only if there is nothing else
      if (land.physics.castRay(p.x, spot.y + 0.5, p.z, 0, 1, 0, 120, G_BUILDING) === null) return spot;
      covered ??= spot;
    }
  }
  if (covered) return covered;
  const free = standSpot(land, at.x, at.z, JUMP_REACH);
  return free && (ride ? vehicleSpot(land, free, facing, ride.room, people) : { ...free, heading: facing });
}
