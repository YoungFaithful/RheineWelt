// Moving traffic in the running game (switch `traffic`): connects the simulation with the roads, the
// physics, the player and the picture.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import type { SoundBank } from '../audio/world/bank';
import { Grid } from '../core/grid';
import type { Models } from '../core/models';
import type { Bounds } from '../core/types';
import { G_ALL, G_BARRIER, G_BUILDING, G_OBJECT, RAPIER, groups, type Physics } from '../player/physics';
import type { Player } from '../player/player';
import type { Quality } from '../world/look';
import type { World } from '../world/world';
import { Aside, BUS_HALF, START } from './aside';
import { TrafficBodies, gapBetween } from './bodies';
import { BUS, Bus, LONG_BUS } from './bus';
import { BIKES, KINDS, LORRIES } from './kinds';
import { HAULAGE } from './haulage';
import { createMotorway, type Motorway } from './motorway';
import { MOST as ON_MOTORWAY } from './motorway/sim';
import { withoutClosed, type Shut } from './motorway/closed';
import type { NetFile } from './motorway/net';
import { Lanes, type Clear, type Edge, type EdgeNet, type RoadGraph } from './lanes';
import cityData from '@region/content/traffic/city-lines.json';
import data from '@region/content/traffic/lines.json';
import railData from '@region/content/traffic/rails/lines.json';
import tramData from '@region/content/traffic/tram-lines.json';
import underData from '@region/content/underground/lines.json';
import { RailPath, type RailLine } from './rails/path';
import { departures } from './rails/departures';
import { RailRuns } from './rails/runs';
import { masts } from '../world/underground/tubes';
import type { StopAhead } from './rails/ride/stops';
import { Train } from './rails/train';
import { RailSounds } from './rails/sounds';
import { TrainSounds, type Aboard as InTrain } from './rails/sound';
import { TramSparks } from './rails/sparks';
import { wx } from '../world/weather/uniforms';
import type { SignalPlan } from '../signals/plan';
import { boxesOf } from '../vehicles/boxes';
import type { Closure } from './closure';
import { BUS_PACE, CityBuses, type Way } from './roam';
import { driveOn, extent, servicePath, type LineData } from './service';
import type { Stock } from './stock/parts';
import { StockView } from './stock/view';
import { TrafficSim, boxDistance, type Body, type Person, type Service, type Surroundings, type Vehicle } from './sim';
import { PEOPLE } from './street';
import { Taking, type Links } from './taken';
import { TrafficView } from './view';

/** Vehicles on the road around the player, without the buses. */
export const BUDGET: Record<Quality, number> = { low: 12, medium: 20, high: 30 };
const AT_NIGHT = 0.4;
/** Share of the motorway's full traffic by the quality of the picture. */
const MOTORWAY: Record<Quality, number> = { low: 0.6, medium: 0.85, high: 1 };
/** Seconds between two buses in the same direction. */
const BUS_EVERY = 150;
/** … and at the latest so long after one was taken from the line. */
const BUS_AGAIN = 20;
/** Share of the buses with a joint. */
const LONG = 0.7;
/** From here on haze and size hide what comes and goes. */
const SIGHT = 420;
/** Pieces along each side of a tile whose lanes are looked at. */
const PIECES = 4;
/** Half a car and a hand's breadth. */
const HALF = 1.05;
export { PEOPLE };

/** Free of posts, parked cars, walls and barriers from knee to shoulder height, for a car's width. `but` = kinds of bodies that do not count. */
export function clearOf(physics: Physics, groundAt: (x: number, z: number) => number | null, half = HALF, but?: RAPIER.QueryFilterFlags): Clear {
  return (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az);
    const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
    const [g, ga, gb] = [groundAt(x, z), groundAt(ax, az), groundAt(bx, bz)];
    if (g === null) return true;
    const yaw = Math.atan2(-(bx - ax), -(bz - az));
    const pitch = Math.atan2((gb ?? g) - (ga ?? g), len);
    const [sy, cy, sp, cp] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)];
    const box = new RAPIER.Cuboid(half, 0.4, len / 2);
    return physics.world.intersectionWithShape({ x, y: g + 1, z }, { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp }, box, but, groups(G_ALL, G_OBJECT | G_BUILDING | G_BARRIER)) === null;
  };
}

export type Traffic = ReturnType<typeof createTraffic>;

/** Metres a road may lie under the ground and still be the street that is closed. */
const UNDER = 3;

/** The 701 and the S6 of 2005, and the trams of the north as they run today (tools/traffic/rails.py). */
const RAIL_LINES = [...(railData.lines as RailLine[]).filter((l) => !l.more || isOn('railNetwork')), ...tramData.lines, ...(isOn('underground') ? underData.lines : [])] as RailLine[];

export function createTraffic(o: {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; world: World; player: Player; models: Models; quality(): Quality;
  /** False: no cars and buses, only what others put on the roads (src/cyclists) and on the rails. */
  cars?: boolean;
  /** Exits and entries of the motorways that are closed for good (src/world/closed-exits/). */
  closedExits?: readonly Shut[];
  /** Where the world's files lie; without it the motorways' lanes (manifest `motorwayLanes`) are not read. */
  base?: string;
  /** Trams 701 and 705 and the S-Bahn S6. */
  rails?: boolean;
  /** The one clock of the traffic lights (switch `signals`). */
  lights?: SignalPlan | null;
  sounds?(): SoundBank | null;
  /** The player's hand in the cab of a tram: before and after a step (rails/drive.ts). */
  cab?: { driven(): boolean; drive(dt: number): void; after(): void; where?(): InTrain | null } | null;
}) {
  const cars = o.cars ?? true;
  const { camera, world, player } = o;
  const { physics } = player;
  const graph = player.roadNetwork as unknown as RoadGraph;
  // nothing has moved since the world was loaded: without this the questions below find no solids at all
  physics.refreshQueries();
  // tiles that come in later: their lanes are looked at when their solids are there, and only at what stands still
  const { stream } = world;
  // the bus lines need their whole way from the start: its tiles stay
  const busLines = (data.lines as LineData[]).filter((l) => cars && l.mode === 'bus');
  const stay = new Set(stream ? busLines.flatMap((l) => l.line.flatMap((x, i) => (i % 2 ? [] : (stream.tileAt(x, l.line[i + 1]!) ?? [])))) : []);
  const lanes = new Lanes(graph, world.bounds, cars ? clearOf(physics, world.standAt, HALF, stream ? RAPIER.QueryFilterFlags.ONLY_FIXED : undefined) : undefined, cars && stream ? (b) => stream.solidIn(b) : undefined, stream ? [...stay].flatMap((id) => graph.segmentsOf!(id)) : undefined);
  /** Streets closed for a while, for an event. */
  let closed: readonly Closure[] = [];
  const keepsOut = (c: Closure) => (e: Edge): boolean => c.closes(e);
  /** Who is told, with the tiles that stay, and what is still to do for tiles that came, one an update: a whole tile at once would be felt. */
  const nets: { net: EdgeNet; stay: ReadonlySet<string> }[] = [];
  const looks: (() => void)[] = [];
  const lookAt = (net: EdgeNet, b: Bounds): void => {
    const s = (b.x1 - b.x0) / PIECES;
    for (let i = 0; i < PIECES * PIECES; i++) {
      const [x0, z0] = [b.x0 + (i % PIECES) * s, b.z0 + Math.floor(i / PIECES) * s];
      looks.push(() => net.recheck({ x0, z0, x1: x0 + s, z1: z0 + s }));
    }
  };
  /** Its edges come when the files of a tile are read and go when they are forgotten. */
  const follow = (net: EdgeNet, stay: ReadonlySet<string> = new Set()): void => {
    nets.push({ net, stay });
    for (const c of closed) net.closeFor(c.id, keepsOut(c));
    for (const id of stream?.known() ?? []) if (!stay.has(id)) net.grow(id, graph.segmentsOf!(id));
  };
  if (cars) follow(lanes, stay);
  stream?.onKnown.push((id) => {
    for (const { net, stay } of nets) {
      if (stay.has(id)) continue;
      looks.push(() => net.grow(id, graph.segmentsOf!(id), false));
      // read in a hurry: its solids may be there before its turn
      looks.push(() => stream.solidIn(stream.boundsOf(id)) && lookAt(net, stream.boundsOf(id)));
    }
  });
  stream?.onGone.push((id) => {
    for (const { net, stay } of nets) if (!stay.has(id)) looks.push(() => net.drop(id));
  });
  stream?.onSolid.push((b) => {
    physics.refreshQueries();
    for (const { net } of nets) lookAt(net, b);
  });
  /** Is it known what stands on the roads there? */
  const settled = (x: number, z: number): boolean => !stream || (!looks.length && stream.solidIn({ x0: x, x1: x, z0: z, z1: z }));
  const marks = new Grid<{ x: number; z: number }>(16);
  for (const t of world.mapTiles) for (const p of t.points ?? []) if (p.kind === 'crossing') marks.add(p, p.x, p.z);
  const crossings = new Set<number>();
  graph.nodes.forEach((n, i) => {
    if (marks.around(n.x, n.z, 2).some((p) => Math.hypot(p.x - n.x, p.z - n.z) < 2)) crossings.add(i);
  });
  const sim = new TrafficSim(lanes, KINDS, world.laneGroundAt, crossings);
  sim.lights = o.lights ?? null;
  if (cars) [sim.heavies, sim.bikes] = [LORRIES, BIKES];
  if (cars) sim.freeForCar = clearOf(physics, world.standAt, HALF, RAPIER.QueryFilterFlags.ONLY_FIXED);
  const bodies = new TrafficBodies(physics);
  const lanesFile = cars && o.base ? world.manifest?.motorwayLanes : undefined;
  const view = new TrafficView(o.scene, BUDGET.high + 6, world.roadLiftAt, lanesFile ? ON_MOTORWAY : undefined);
  let motorway: Motorway | null = null;
  let hour = 14;
  let share: number | null = null;
  if (lanesFile) {
    const { tileSize, tiles } = world.manifest!;
    const there = new Set(tiles.map((t) => t.id));
    void fetch(`${o.base}/${lanesFile}`)
      .then((r) => (r.ok ? (r.json() as Promise<NetFile>) : Promise.reject(new Error(`${r.status}`))))
      .then((file) => {
        motorway = createMotorway(withoutClosed(file, o.closedExits ?? []), sim, (x, z) => there.has(`${Math.floor(x / tileSize)}_${Math.floor(z / tileSize)}`), isOn('motorwayRamps') ? lanes : undefined);
        motorway.setHour(hour);
        motorway.setShare(share);
        lanes.giveAway(motorway.sim.net.covers());
      })
      .catch((e) => console.warn('traffic: no lanes for the motorways:', e));
  }
  const stock = new StockView(o.scene, world.roadLiftAt);
  let parked: readonly Stock[] = [];
  const rails = o.rails ? new RailRuns(sim, RAIL_LINES, (x, z) => world.isLoaded(x, z), Math.random, undefined, isOn('underground') ? masts() : []) : null;
  rails?.obey(o.lights ?? null, graph);
  const railSounds = rails && o.sounds ? new RailSounds(o.sounds) : null;
  const trainSounds = rails && o.sounds && isOn('trainSound') ? new TrainSounds(o.sounds, { trackOf: (t) => rails.trackOf(t), shared: (t) => rails.shared.sides.get(t.path) ?? [] }) : null;
  const sparks = rails && isOn('tramSparks')
    ? new TramSparks(o.scene, { shared: (path) => rails.shared.sides.get(path) ?? [], groundAt: world.standAt, crackle: (gain, rate) => trainSounds?.works && trainSounds.shot('rail_crackle', gain, rate) })
    : null;
  // tried once now, because a line marks the junctions it needs
  // also without trams: on one line down the middle of that street the buses would meet head-on
  const tracks = RAIL_LINES.filter((l) => l.kind === 'tram' && !l.under).map((l) => new RailPath(l));
  const lines = busLines.filter((l) => servicePath(l, lanes, tracks));
  const wait = lines.map((_, i) => (i * BUS_EVERY) / lines.length);
  const lineOf = new WeakMap<Vehicle, number>();
  // buses keep clear of what stands in their lane, looked at like the lanes of the cars
  const asides = new WeakMap<Vehicle, Aside>();
  const busClear = clearOf(physics, world.standAt, BUS_HALF, RAPIER.QueryFilterFlags.ONLY_FIXED); // others who drive there are no reason
  /** Streets where a line does not get past what stands there; it drives on all the same. */
  const shut = new Set<string>();
  const keepClear = (v: Vehicle): void => {
    const aside = asides.get(v);
    if (!aside) return;
    aside.update(v.s + v.nose);
    if (v.lineEnd === Infinity && v.path.length - v.s < 120) {
      const end = v.path.length;
      if (driveOn(v.path, lanes, tracks)) v.lineEnd = end;
    }
    v.narrow = aside.narrow;
    for (const p of aside.shut.splice(0)) {
      const far = (e: Edge): number => Math.hypot((e.ax + e.bx) / 2 - p.x, (e.az + e.bz) / 2 - p.z) - e.len / 2;
      const road = lanes.all.reduce((m, e) => (far(e) < far(m) ? e : m)).road;
      const name = `${v.service!.line}: ${road.name ?? road.class}`;
      if (!shut.has(name)) console.warn(`traffic: no room for the bus ${name} (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
      shut.add(name);
    }
  };
  if (cars) void view.load(o.models, [...KINDS, ...LORRIES, ...BIKES, ...(lanesFile ? HAULAGE : [])]).then((missing) => missing.length && console.warn('traffic: no model for', missing.join(', ')));

  let night = false;
  let clocked = false;
  let filled = false;
  let fresh = false;
  let running = false;
  let otherBodies: readonly Body[] = [];
  let otherPeople: readonly Person[] = [];
  let peopleNear: (x: number, z: number, radius: number) => readonly Person[] = () => [];
  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const before = { x: 0, z: 0, set: false };
  /** More vehicles that are not the traffic's own and not the player's: rivals in a race. */
  let others: () => readonly Body[] = () => [];
  const foreign = (): Body[] => [...player.cars().flatMap((c) => boxesOf(c.car)), ...otherBodies, ...others()];
  const taking = new Taking({
    sim, bodies, physics, groundAt: world.standAt, others: foreign,
    player: () => ({ ...player.getPosition(), onFoot: player.mode === 'foot' }),
  });

  /** In the picture and not behind a house. A little more than what is seen, so that nothing pops up at the edge. */
  const sees = (x: number, z: number, at: number | null = null): boolean => {
    const eye = camera.position;
    const away = Math.hypot(x - eye.x, z - eye.z);
    if (away > SIGHT) return false;
    const y = (at ?? world.roughStandAt(x, z) ?? eye.y) + 1.5;
    sphere.center.set(x, y, z);
    sphere.radius = 7;
    if (!frustum.intersectsSphere(sphere)) return false;
    // hidden only if both ends are; the walls are the physics' own
    const [sx, sz] = [(-(z - eye.z) / away) * 3, ((x - eye.x) / away) * 3];
    return [-1, 0, 1].some((k) => {
      const [dx, dy, dz] = [x + sx * k - eye.x, y - eye.y, z + sz * k - eye.z];
      const d = Math.hypot(dx, dy, dz) || 1;
      return physics.castRay(eye.x, eye.y, eye.z, dx / d, dy / d, dz / d, d - 0.5, G_BUILDING) === null;
    });
  };

  const lookAside = (v: Bus, way: Way, from = v.s + v.nose, many = Infinity): void => {
    const aside = new Aside(way.path, busClear, (x, z) => !stream || stream.solidIn({ x0: x - 3, x1: x + 3, z0: z - 3, z1: z + 3 }), way.service.stops);
    aside.update(from, many);
    asides.set(v, aside);
  };
  /** A line with a fixed timetable has only its one way: while that is closed, no bus runs on it. */
  const cutOff = (l: LineData): boolean => closed.some((c) => l.line.some((x, i) => i % 2 === 0 && i + 3 < l.line.length && c.crosses(x, l.line[i + 1]!, l.line[i + 2]!, l.line[i + 3]!)));
  const addBuses = (dt: number, env: Surroundings): void => {
    lines.forEach((line, i) => {
      if (cutOff(line)) return;
      if ((wait[i]! -= night ? dt / 2 : dt) > 0) return;
      const way = servicePath(line, lanes, tracks);
      if (!way) return void (wait[i] = Infinity);
      const v = new Bus(Math.random() < LONG ? LONG_BUS : BUS, way.path, way.service);
      lookAside(v, way, 0, START); // also under the bus itself
      v.place(0, world.laneGroundAt);
      const taken = sim.vehicles.some((k) => Math.hypot(k.x - v.x, k.z - v.z) < 25) || env.bodies.some((b) => Math.hypot(b.x - v.x, b.z - v.z) < 25) || env.people.some((q) => Math.hypot(q.x - v.x, q.z - v.z) < 12);
      if (taken || v.boxes().some((b) => sim.onCourse(b.x, b.z)) || env.sees(v.x, v.z, v.y) || Math.hypot(v.x - env.x, v.z - env.z) < 45) return void (wait[i] = 2);
      sim.enter(v);
      lineOf.set(v, i);
      wait[i] = BUS_EVERY;
    });
  };

  /** A bus on its way already, `from` metres along; null = somebody is there. */
  const putBus = (way: Way, from: number, env: Surroundings): Bus | null => {
    const v = new Bus(Math.random() < LONG ? LONG_BUS : BUS, way.path, way.service, from);
    v.place(0, world.laneGroundAt);
    const boxes = v.boxes();
    const near = (b: Body, room: number): boolean => Math.hypot(b.x - v.x, b.z - v.z) < 45 && boxes.some((q) => gapBetween(q, b) < room);
    if (boxes.some((b) => sim.onCourse(b.x, b.z)) || sim.vehicles.some((k) => k.boxes().some((b) => near(b, 5))) || env.bodies.some((b) => near(b, 5)) || env.people.some((q) => boxes.some((b) => boxDistance(b, q.x, q.z) < 6))) return null;
    lookAside(v, way);
    sim.enter(v);
    return v;
  };

  /** The player waits in the dark for the streets of another place. */
  let hurry = false;
  /** The player's bus stands at this stop of this way at once; cars that are there drive on elsewhere. */
  const placeBus = (bus: Bus, way: Way, stop: Service['stops'][number]): boolean => {
    if ((hurry = looks.length > 0)) return false; // what stands in the lanes there is not known yet
    if (way.path !== bus.path) {
      Object.assign(bus, { path: way.path, lineEnd: Infinity });
      lookAside(bus, way, stop.s);
    } else asides.get(bus)?.update(stop.s, Infinity);
    Object.assign(bus, { taken: null, narrow: [] });
    bus.service!.stops = way.service.stops.filter((q) => q.s >= stop.s).map((q) => ({ ...q }));
    bus.jumpTo(stop.s - bus.nose, world.laneGroundAt);
    bus.staying = stop.stay;
    const boxes = bus.boxes();
    for (const v of [...sim.vehicles]) if (v !== bus && !v.kind.rail && v.boxes().some((b) => boxes.some((q) => gapBetween(q, b) < 3))) sim.leave(v);
    return true;
  };

  // all other lines, only round the player
  let around: Surroundings | null = null;
  let read: ReadonlySet<string> = new Set();
  const inMiddle = extent(lines.flatMap((l) => l.line));
  const { bounds } = world;
  const cityBuses = cars ? new CityBuses({
    lines: cityData.lines, lanes, tracks,
    closed: (ax, az, bx, bz) => closed.some((c) => c.crosses(ax, az, bx, bz)),
    known: (x, z) => (stream ? read.has(stream.tileAt(x, z) ?? '') : x > bounds.x0 && x < bounds.x1 && z > bounds.z0 && z < bounds.z1),
    quiet: (x, z) => x > inMiddle.x0 - 20 && x < inMiddle.x1 + 20 && z > inMiddle.z0 - 20 && z < inMiddle.z1 + 20,
    put: (way, from, fresh) => {
      const v = putBus(way, from, around!);
      if (!v || fresh || !v.boxes().some((b) => around!.sees(b.x, b.z, v.y))) return v;
      sim.leave(v);
      return null;
    },
    onto: (bus, way) => {
      Object.assign(bus, { path: way.path, hint: 0, taken: null, narrow: [] });
      const next = bus.s + bus.nose + 1;
      bus.service!.stops = way.service.stops.filter((q) => q.s > next);
      lookAside(bus, way);
    },
    place: placeBus,
    has: (bus) => sim.vehicles.includes(bus),
    leave: (bus) => sim.leave(bus),
  }) : null;

  /** Buses still to be put on their lines at the start or after a jump: one in each picture, the way of one alone takes many milliseconds. */
  let due: { i: number; from: number }[] = [];
  /** At the start and after a jump the buses are out on their lines already, as far apart as the timetable has them. */
  const spreadBuses = (): void => {
    lines.forEach((line, i) => {
      if (cutOff(line)) return;
      const from = Math.random() * BUS_EVERY * BUS_PACE;
      wait[i] = BUS_EVERY - from / BUS_PACE;
      due.push({ i, from });
    });
  };
  const nextBus = (env: Surroundings): void => {
    const next = due.shift();
    if (!next) return;
    const { i, from } = next;
    const line = lines[i]!;
    if (cutOff(line)) return;
    const way = servicePath(line, lanes, tracks);
    if (!way || from > way.path.length - 40) return;
    // a little further on where somebody is in the way
    for (let more = 0; more < 90 && from + more < way.path.length - 40; more += 15) {
      const v = putBus(way, from + more, env);
      if (!v) continue;
      lineOf.set(v, i);
      break;
    }
    due.unshift({ i, from: from + BUS_EVERY * BUS_PACE });
  };

  let [onCall, own]: (typeof sim.giveWay)[] = [null, null];
  const heed = (): void => void (sim.giveWay = onCall || own ? () => own?.() ?? onCall?.() ?? null : null);

  return {
    sim,
    lanes,
    view,
    bodies,
    sees,
    settled,
    /** Ways of others (the cyclists') that wait for the solids of their tiles like the lanes. */
    follow: (net: EdgeNet): void => follow(net),
    setNight: (on: boolean): void => {
      night = on;
      if (!clocked) motorway?.setHour((hour = on ? 23 : 14));
    },
    /** Hour of the town's clocks, 0–24, where there is a clock: how much there is on the motorways. */
    setHour(h: number): void {
      clocked = true;
      motorway?.setHour((hour = h));
    },
    /** For a race on the motorway: 0 = nobody else there, 0.45 = light traffic, null = as usual again. */
    setMotorway: (to: number | null): void => {
      share = to;
      motorway?.setShare(to);
    },
    /** The motorways' own traffic (docs of src/traffic/motorway/), or null. */
    get motorway(): Motorway | null {
      return motorway;
    },
    /** Who has to be braked for besides the player: people within a radius. */
    setPeople: (near: typeof peopleNear): void => void (peopleNear = near),
    /** Vehicles and people with rules of their own (the police), anew before every update. */
    setOthers(vehicles: readonly Body[], people: readonly Person[]): void {
      otherBodies = vehicles;
      otherPeople = people;
    },
    /** Those people, for others who must not appear on top of them. */
    people: (x: number, z: number, radius: number): readonly Person[] => peopleNear(x, z, radius),
    /** Vehicles somebody else drives (rivals in a race): the traffic keeps its distance to them too. */
    setRivals: (list: typeof others): void => void (others = list),
    /** What a rival has to drive round: the traffic and the vehicles of the police. */
    obstacles: (x: number, z: number, radius: number): Body[] => [...sim.near(x, z, radius), ...(motorway?.near(x, z, radius) ?? []), ...otherBodies.filter((b) => Math.hypot(b.x - x, b.z - z) < radius + b.halfLength)],
    /** A race is on: the course ahead of its leader as points; no new vehicle is put into its lane. null = none. */
    setCourse: (ahead: typeof sim.course): void => void (sim.course = ahead),
    /** The start of a race, closed to everybody until the field has left it; null = open. */
    setShut: (zone: typeof sim.shut): void => void (sim.shut = zone),
    /** Streets closed for a while (closure.ts), all of them anew; an empty list opens them. Who is in there is gone at once. */
    setClosed(list: readonly Closure[]): void {
      const [was, now] = [closed, list];
      closed = list;
      const { roughStandAt } = world;
      const stops = list.filter((c) => !c.forGood);
      sim.closed = stops.length ? (x, z, y) => stops.some((c) => c.inside(x, z)) && (y === null || y > (roughStandAt(x, z) ?? y) - UNDER) : null;
      for (const { net } of nets) {
        for (const c of was) if (!now.includes(c)) net.openAgain(c.id);
        for (const c of now) if (!was.includes(c)) net.closeFor(c.id, keepsOut(c));
      }
      sim.clearClosed();
      const forTrams = list.filter((c) => c.trams);
      rails?.close(forTrams.length ? (x, z) => forTrams.some((c) => c.inside(x, z)) : null);
    },
    /** An ambulance on a call (asked often, null = none): cars ahead of it in its direction pull to the right and slow down. */
    giveWay: (siren: typeof sim.giveWay): void => void ((onCall = siren), heed()),
    /** The siren the player switches himself (src/siren/): it goes before the one of a job. */
    setSiren: (siren: typeof sim.giveWay): void => void ((own = siren), heed()),
    /** Only those rivals. */
    rivals: (): readonly Body[] => others(),
    /** Boxes for people that `near` does not have: rivals, and places of cars taken this moment. */
    more: (): Body[] => [...others(), ...taking.ghosts.map((g) => g.body)],
    /** Whom taking a car concerns: the event bus, the walkers (the driver becomes one of them), the cyclists, the police. */
    link(links: Links): void {
      taking.links = {
        ...links,
        busGone: (v) => {
          const i = lineOf.get(v);
          if (i !== undefined) wait[i] = Math.min(wait[i]!, BUS_AGAIN);
        },
      };
    },
    /** The trams and trains near the player, and the track one of them runs on: for the cab (rails/drive.ts). */
    trains: () => rails?.trains ?? [],
    trackOf: (t: Train) => rails?.trackOf(t) ?? null,
    /** Do the signals in the tunnel show red? By their places, `x z`. */
    tunnelRed: (): Set<string> => new Set((rails?.tracks ?? []).flatMap((k) => (k.line.under ? k.signals.filter((m) => m.light() === 'red').map((m) => `${m.x} ${m.z}`) : []))),
    /** A single sound at the player's train, in the room it is in; and what the trains sound like now. */
    railShot: (id: string, gain?: number, rate?: number): void => void (trainSounds?.works ? trainSounds.shot(id, gain, rate) : o.sounds?.()?.shot(id, gain, rate)),
    railSound: () => trainSounds?.state() ?? null,
    /** One spark now at the collector nearest to the eye, for a picture; `seconds` it lasts, standing still at `t` until the next call. */
    spark: (seconds?: number, t?: number) => (rails && sparks?.show(rails.trains, camera, seconds, t)) ?? null,
    /** Trains that only stand there and are drawn with the others (src/world/main-station/). */
    park: (list: readonly Stock[]): void => void (parked = list),
    /** The next trains of the light rail or the railway at a stop, for its boards. */
    departures: (stop: string) => (rails ? departures(rails, stop) : []),
    /** The player's tram at the end of a loop goes on as this one of the other direction; null = it is not there. */
    turn: (t: Train) => rails?.turn(t) ?? null,
    /** For whoever rides along (rails/ride/): what he can get into, the stops ahead of it, and being at one of them at once. */
    ride: {
      vehicles: (): (Train | Bus)[] => [...(rails?.trains ?? []), ...sim.vehicles.filter((v) => v instanceof Bus)],
      ahead(v: Train | Bus): StopAhead[] {
        if (v instanceof Train) return rails?.ahead(v) ?? [];
        const front = v.s + v.nose;
        return cityBuses?.ahead(v) ?? v.service!.stops.slice(v.staying > 0 ? 1 : 0).map((q) => {
          const p = { x: 0, z: 0, y: null as number | null };
          v.path.at(q.s, p);
          return { name: q.name ?? '', s: q.s, seconds: Math.max(0, q.s - front) / BUS_PACE, x: p.x, z: p.z };
        });
      },
      /** Asked every picture until it says true: a bus has to wait for the roads there. */
      bring(v: Train | Bus, stop: StopAhead): boolean {
        if (v instanceof Train) return rails?.forward(v, stop) ?? false;
        if (cityBuses?.runs.some((r) => r.bus === v)) return cityBuses.bring(v, stop);
        const at = v.service!.stops.find((q) => Math.abs(q.s - stop.s) < 1);
        return !!at && placeBus(v, { path: v.path, service: { ...v.service!, stops: [...v.service!.stops] } }, at);
      },
    },
    /** Vehicles in the street that stand or crawl (up to 10 km/h; patrol cars only standing) with their body within `r` metres. No trams, no trains. */
    takeable: (x: number, z: number, r: number) => taking.takeable(x, z, r),
    /** Takes this one out of the traffic; its driver gets out. null = it has moved on, or he cannot get out. */
    take: (id: string) => taking.take(id),
    /** Does anybody see this place, and who? */
    seen: (x: number, z: number): boolean => taking.seenBy(x, z) !== null,
    seenBy: (x: number, z: number) => taking.seenBy(x, z),
    /** Those rivals and the vehicles of the police, for others who must not appear on top of them. */
    others: (): Body[] => [...otherBodies, ...others()],
    /** Moving vehicles near a point as boxes with heading and speed, for people who want to cross. */
    near: (x: number, z: number, radius: number) => sim.near(x, z, radius),
    update(dt: number): void {
      if (dt <= 0) return;
      for (let i = hurry ? 8 : 1; i > 0; i--) looks.shift()?.();
      hurry = false;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      taking.update(dt);
      o.cab?.drive(dt);
      const me = player.getPosition();
      const people: Person[] = [...peopleNear(me.x, me.z, PEOPLE), ...otherPeople];
      const step = Math.hypot(me.x - before.x, me.z - before.z);
      if (player.mode === 'foot' && !o.cab?.driven()) people.push({ x: me.x, y: me.y, z: me.z, radius: 0.35, vx: before.set && step < 2 ? (me.x - before.x) / dt : 0, vz: before.set && step < 2 ? (me.z - before.z) / dt : 0 });
      const jumped = before.set && step > 60;
      Object.assign(before, { x: me.x, z: me.z, set: true });
      const own = player.car && (!player.flying || o.cab?.driven()) ? boxesOf(player.car) : [];
      const env: Surroundings = {
        x: me.x, z: me.z, budget: !cars ? 0 : Math.round(BUDGET[o.quality()] * (night ? AT_NIGHT : 1)), people, sees,
        bodies: [...own, ...player.cars().filter((c) => c.car !== player.car).flatMap((c) => boxesOf(c.car)), ...otherBodies, ...others(), ...taking.ghosts.map((g) => g.body)],
      };
      if (!filled || jumped) {
        // at the start and after a jump across the map the streets are busy at once
        if (jumped) {
          rails?.release();
          sim.clear();
          due = [];
        }
        // busy as soon as it is known what stands in the lanes there
        filled = settled(me.x, me.z);
        if (filled) sim.fill(env);
        fresh = filled;
      }
      addBuses(dt, env);
      motorway?.update(dt, me, own[0] ?? null, [...others(), ...otherBodies], jumped, MOTORWAY[o.quality()], sim.giveWay?.() ?? null);
      sim.vehicles.forEach(keepClear);
      rails?.update(dt, env, night, !running || jumped);
      if (fresh) spreadBuses(); // when the trams have their places
      nextBus(env);
      if (cityBuses && filled && !looks.length) {
        around = env;
        if (stream) read = new Set(stream.known());
        cityBuses.update(dt, env, fresh);
      }
      fresh = false;
      running = true;
      // small steps, however long the picture took
      const n = Math.ceil(dt / 0.034);
      for (let i = 0; i < n; i++) sim.step(dt / n, env);
      bodies.update(sim, me, own, dt);
      o.cab?.after();
      if (rails && trainSounds?.works) trainSounds.update(rails.trains, { x: me.x, y: me.y, z: me.z, yaw: player.cam.yaw, aboard: o.cab?.where?.() ?? null, within: player.cam.firstPerson(), wet: wx.wxGround.value.x }, dt);
      else if (rails) railSounds?.update(rails.trains, me, dt);
    },
    /** Metres to which vehicles are drawn in full; null = as in the game (a photo asks for more). */
    showFull(metres: number | null): void {
      view.fullWithin = metres ?? null;
    },
    draw(dt: number): void {
      view.update(sim.vehicles, camera, dt, motorway?.far);
      stock.update([...sim.vehicles.filter((v) => v instanceof Bus), ...(rails?.trains ?? []), ...parked], camera);
      if (rails) sparks?.update(rails.trains, camera, wx.wxAir.value.x, wx.wxGround.value.x, dt);
      if (dt <= 0) (railSounds?.hush(), trainSounds?.hush());
    },
    state: () => ({
      ...sim.count, vehicles: sim.vehicles.length, bodies: bodies.size, ...view.stats, stock: stock.stats, night,
      lanes: { edges: lanes.edges.length, blocked: lanes.blocked.length, shut: [...shut] }, cityBuses: cityBuses?.runs.length ?? 0,
      list: sim.vehicles.map((v) => ({ id: v.id, kind: v.kind.id, x: v.x, y: v.y, z: v.z, heading: v.heading, speed: v.v, reason: v.reason, line: v.service?.line ?? null, to: v.service?.to ?? null, box: v.body() })),
    }),
  };
}
