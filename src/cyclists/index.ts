// Cyclists in the running game (switch `cyclists`): puts them into the simulation of the traffic and
// connects them with world, physics, sound and the player. Without the switch `traffic` that
// simulation runs with no cars in it.
import type * as THREE from 'three';
import type { SoundBank } from '../audio/world/bank';
import type { Events } from '../core/events';
import type { Models } from '../core/models';
import type { GroundAt } from '../core/types';
import { Zones } from '../people/mix';
import { nobodyStands, standing } from '../people/street';
import { RAPIER, type Physics } from '../player/physics';
import type { Player } from '../player/player';
import { boxesOf } from '../vehicles/boxes';
import { kindOf } from '../vehicles/kinds';
import { PEOPLE, clearOf, type Traffic } from '../traffic';
import type { RoadGraph } from '../traffic/lanes';
import type { Quality } from '../world/look';
import type { World } from '../world/world';
import { Crowd } from './crowd';
import { Signals } from './signals';
import { CyclistsView } from './view';
import { CycleWays, HALF_WIDTH } from './ways';

/** Metres up to which a bell is heard. */
const HEARD = 35;

/** Moving vehicles are boxes in the physics too, the cyclist's own among them: those the simulation knows itself. */
const FIXED = RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC;

/** Can somebody stand there: free of walls, posts and hedges? */
export function standingRoom(physics: Physics, groundAt: GroundAt, forbidden: (x: number, z: number) => boolean = () => false): (x: number, z: number) => boolean {
  const free = standing(physics, FIXED);
  return (x, z) => {
    const y = groundAt(x, z);
    return y !== null && !forbidden(x, z) && free(x, z, y);
  };
}

export type Cyclists = ReturnType<typeof createCyclists>;

export function createCyclists(o: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; world: World; player: Player; models: Models; events: Events; traffic: Traffic; quality(): Quality; sounds(): SoundBank | null }) {
  const { world, player, traffic, events } = o;
  const { physics } = player;
  const { sim } = traffic;
  const graph = player.roadNetwork as unknown as RoadGraph;
  // tiles that come in later: as for the lanes of the cars, and in the same turn (src/traffic/index.ts)
  const { stream } = world;
  const clear = clearOf(physics, world.standAt, HALF_WIDTH, stream ? RAPIER.QueryFilterFlags.ONLY_FIXED : undefined);
  const ways = new CycleWays(graph, world.bounds, clear, traffic.lanes.junction, stream ? (b) => stream.solidIn(b) : undefined, stream ? [] : undefined);
  traffic.follow(ways);
  // with the switch `signals` everybody has the same lights, set before (src/main.ts)
  sim.lights ??= new Signals(graph, world.mapTiles.flatMap((t) => t.points ?? []).filter((p) => p.kind === 'traffic_signal'), ways.junction);
  sim.freeForBicycle = clearOf(physics, world.standAt, HALF_WIDTH, FIXED);
  const zones = new Zones(world.mapTiles);
  const view = new CyclistsView(o.scene, o.models, world.roadLiftAt, world.standAt);
  const sound = (family: string, x: number, z: number, gain: number): void => {
    const me = player.getPosition();
    const d = Math.hypot(x - me.x, z - me.z);
    if (d < HEARD) o.sounds()?.shotOf(family, gain * (1 - d / HEARD) ** 1.5, 0.04);
  };
  const room = standingRoom(physics, world.standAt, nobodyStands(world));
  const walkerAt = (x: number, z: number, radius: number): boolean => traffic.people(x, z, radius).some((q) => q.rider === undefined);
  const crowd = new Crowd({
    sim,
    ways,
    groundAt: world.standAt,
    quality: o.quality,
    zoneAt: (x, z) => zones.at(x, z),
    isLoaded: (x, z) => world.isLoaded(x, z),
    settled: traffic.settled,
    sees: traffic.sees,
    open: (x, z) => room(x, z) && !walkerAt(x, z, 0.6),
    walkerAt,
    solid: (id, boxes) => player.addObstacles(id, boxes),
    onRing: (r) => sound('bicycle_bell', r.v.x, r.v.z, 0.9),
    onFall: (r, own) => {
      sound('bicycle_bell', r.v.x, r.v.z, 0.7);
      sound('crash_light', r.v.x, r.v.z, 0.35);
      if (!own) return; // a rival's doing
      // the game's own way to trouble; it counts while the police are switched on (`blaulicht`)
      const bicycle = player.car && kindOf(player.car.profile.id).group === 'cycle';
      events.emit('deed.done', { deed: bicycle ? 'krach' : 'mensch', x: r.v.x, z: r.v.z });
    },
    onScold: (_, words) => events.emit('toast', { text: `„${words}“`, seconds: 4 }),
  });

  return {
    crowd,
    ways,
    view,
    /** Those who are off their bicycles, for cars that must brake for them. */
    near: (x: number, z: number, radius: number) => crowd.near(x, z, radius),
    rider: (id: number) => crowd.rider(id),
    lose: (id: number): void => crowd.lose(id),
    /** `hour` of the day, 0 to 24; `share` of the usual cyclists the weather lets out, 0 to 1. */
    setDay(hour: number, share: number): void {
      crowd.hour = hour;
      crowd.share = share;
    },
    /** After the traffic's own update. */
    update(dt: number): void {
      if (dt <= 0) return;
      const me = player.getPosition();
      const car = player.car && !player.flying ? boxesOf(player.car)[0]! : null;
      crowd.update(dt, me, car, { bodies: [...player.cars().flatMap((c) => boxesOf(c.car)), ...traffic.others()], people: [...traffic.people(me.x, me.z, PEOPLE), ...(player.mode === 'foot' ? [{ x: me.x, z: me.z, radius: 0.35 }] : [])] }, traffic.rivals());
    },
    draw: (dt: number): void => view.update(crowd.riders, o.camera, dt),
    state: () => ({
      ...crowd.count, riders: crowd.riders.length, metres: Math.round(ways.edges.reduce((n, e) => n + e.len, 0)),
      list: crowd.riders.map((r) => ({ id: r.id, kind: r.kind.id, x: r.v.x, z: r.v.z, speed: r.v.v, reason: r.v.reason, phase: r.fall?.phase ?? 'riding' })),
    }),
  };
}
