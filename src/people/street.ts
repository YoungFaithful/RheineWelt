// Connects the walkers to the running game: world, physics, the player and his car.
import { boxesOf } from '../vehicles/boxes';
import { kindOf } from '../vehicles/kinds';
import type * as THREE from 'three';
import { FEET, WALKER } from '../player/walker';
import { G_ALL, G_BUILDING, G_OBJECT, G_WALL, RAPIER, groups, type Physics } from '../player/physics';
import type { Player } from '../player/player';
import { isOn } from '../core/switches';
import { atWell } from '../world/underground/plan';
import { isCleared, isClosedToWalkers } from '../world/clearings';
import { SURFACE_CLASSES } from '../world/surfaces';
import type { World } from '../world/world';
import type { FigureLibrary } from './library';
import type { Quality } from './mix';
import { noGo } from './no-go';
import type { MovingBox } from './sense';
import { Walkers } from './walkers';
import { trackFinder } from './ways';

const NO_WALKING = new Set(['water', 'building', 'ballast'].map((c) => SURFACE_CLASSES.indexOf(c as (typeof SURFACE_CLASSES)[number])));
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };

/** Is there room for somebody upright on the floor `y` there: no wall, post or hedge? `but` = kinds of bodies that do not count. */
export function standing(physics: Physics, but?: RAPIER.QueryFilterFlags): (x: number, z: number, y: number) => boolean {
  const body = new RAPIER.Capsule(WALKER.halfHeight, WALKER.radius);
  return (x, z, y) => physics.world.intersectionWithShape({ x, y: y + FEET + 0.25, z }, UPRIGHT, body, but, groups(G_ALL, G_BUILDING | G_OBJECT | G_WALL)) === null;
}

/** Water, buildings, railway beds, and the strips kept clear for a trail or closed for an event. */
export const nobodyStands = (world: Pick<World, 'surfaceAt'>) => (x: number, z: number, y?: number): boolean => NO_WALKING.has(world.surfaceAt(x, z, y)) || isCleared({ x, z }) || isClosedToWalkers({ x, z });

export function createWalkers(o: {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  figures: FigureLibrary;
  world: World;
  player: Player;
  quality(): Quality;
  standing(): readonly { x: number; z: number }[];
  /** The player's car ran into somebody there. */
  struck?(x: number, z: number): void;
  /** The water from his wheels has soaked somebody there. */
  splashed?(x: number, z: number): void;
}): Walkers {
  const { world, player } = o;
  const [stands, shut] = [nobodyStands(world), noGo(world.mapTiles)];
  const stairs = isOn('underground');
  /** Reused every step. */
  const pool: MovingBox[] = [];
  const boxes: MovingBox[] = [];
  const me = { x: 0, y: 0, z: 0, onFoot: true };
  return new Walkers({
    scene: o.scene,
    camera: o.camera,
    figures: o.figures,
    world: {
      route: world.route,
      nearestRoad: world.nearestRoad,
      roadSpots: world.roadSpots,
      groundAt: world.groundAt,
      standAt: world.standAt,
      dug: (x, z, y = world.standAt(x, z) ?? 0) => (world.streetAt(x, z) ?? 0) > y + 1.5,
      free: standing(player.physics),
      onTrack: trackFinder(world.mapTiles.flatMap((t) => t.rails ?? [])),
      forbidden: (x, z) => stands(x, z) || shut(x, z) || (stairs && atWell(x, z, 0.35)),
    },
    roadLiftAt: world.roadLiftAt,
    tiles: world.mapTiles,
    quality: o.quality,
    player: () => {
      const p = player.getPosition();
      me.x = p.x;
      me.y = p.y;
      me.z = p.z;
      me.onFoot = player.mode === 'foot';
      return me;
    },
    cars: () => {
      let n = 0;
      for (const { car } of player.cars()) {
        const p = car.position();
        const { rideHeight } = car.frame;
        // in the air (helicopter, a jump over people's heads) it is in nobody's way
        if (p.y - rideHeight - (world.standAt(p.x, p.z) ?? p.y) > 2.5) continue;
        const v = car.body.linvel();
        const speed = Math.hypot(v.x, v.z) * (car.forwardSpeed() < 0 ? -1 : 1);
        const mine = car === player.car && player.mode === 'car' && kindOf(car.profile.id).group !== 'cycle';
        for (const b of boxesOf(car)) Object.assign((pool[n++] ??= { x: 0, z: 0, heading: 0, speed: 0, halfWidth: 1, halfLength: 2 }), { mine, x: b.x, z: b.z, heading: b.heading, halfWidth: b.halfWidth, halfLength: b.halfLength, speed });
      }
      boxes.length = 0;
      for (let i = 0; i < n; i++) boxes.push(pool[i]!);
      return boxes;
    },
    standing: o.standing,
    solid: (id, boxes) => player.addObstacles(id, boxes),
    ...(o.struck && { struck: o.struck }),
    ...(o.splashed && { splashed: o.splashed }),
  });
}
