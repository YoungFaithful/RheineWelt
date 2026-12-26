// What the free-roam game needs of the player's vehicles and of the traffic, as one small door.
// main.ts makes it from the real parts (`doorFor`); tests hand in a plain object.
import { EASY, type Car } from '../../player/car';
import { isKind } from '../../vehicles/kinds';
import type { VehicleLook } from '../../vehicles/street';
import { phaseAt, SignalPlan, type Arm } from '../../signals/plan';
import type { Cheats } from '../../cheats';
import type { Player } from '../../player/player';
import type { Obstacle } from './races/rival';
import type { Touch } from '../../crash';
import { isCamper, popTent, tentUp } from '../../vehicles/camper';
import { roofTentOf, setRoofTent, type RoofTent } from '../../vehicles/roof-tent';
import { darkGlass, repaint } from './view';

export interface Spot {
  x: number;
  z: number;
  heading: number;
}

export interface Door {
  /** A new, sound vehicle with this id on the free spot nearest to `at`; one with the same id goes away. null = no room there. */
  put(id: string, kind: string, at: Spot): Spot | null;
  remove(id: string): void;
  /** Seats the player in this vehicle of his, engine running. */
  enter(id: string): boolean;
  /** A vehicle of this kind fits exactly here: free of houses, things and people, on ground it can stand on. */
  fits(x: number, z: number, heading: number, kind: string): boolean;
  /** The vehicle in use, or used last. `line`, `to`: what a bus from the traffic shows. */
  current(): { id: string; kind: string; x: number; y: number; z: number; heading: number; line?: string; to?: string } | null;
  has(id: string): boolean;
  /** Radians the tail of the vehicle in use is out. */
  slip(): number;
  /** The car the player drives has no wheel on the ground. */
  air(): boolean;
  /** The crash system (switch `crash`) when it runs: then it counts the damage, shows it and weakens the car; null: the mode's own wear does. */
  wear: { health(id: string): number; restore(id: string): boolean; setSpared(on: boolean): void; adopt?(worldId: string, newId: string): number; touched?(t: Touch): void; marred?(id: string): boolean; revive?(id: string, least: number): void; snapshot?(id: string): () => void } | null;
  /** Factor on the engine's pull: 0 = dead, 1 = as built, more = tuned or nitro. */
  setPower(id: string, power: number): void;
  /** The blue light of the vehicle he sits in, if it has one; off: of all of his. */
  setBeacon?(on: boolean): void;
  /** Factor on the braking force. */
  setBrakes(id: string, factor: number): void;
  /** Factor on the grip the road gives this vehicle (tyres). */
  setGrip(id: string, factor: number): void;
  /** Body colour of one vehicle; cheap to call again and again (it paints only what is not painted yet). */
  paint(id: string, hex: string): void;
  /** What a bus of his shows: it is on this line, and driven on by whoever gets in. */
  setLine?(id: string, line: string, to: string): void;
  /** Black glass all round, as `paint` cheap to call again; whoever sits inside looks out as before. */
  darken?(id: string): void;
  /** The player holds the nitro down (Shift, or the pad's sprint button). */
  nitroHeld(): boolean;
  /** Other people's vehicles within `r` metres that one could take: parked ones, and those of the traffic that stand or crawl. */
  takeable(x: number, z: number, r: number): Loot[];
  /** Takes one: it becomes a vehicle of the player's and he sits in it. The new id and its kind, null = it is gone or cannot be driven. */
  take(loot: Loot): { id: string; kind: string } | null;
  /** Who saw what happens at this place; null = nobody. */
  seenBy(x: number, z: number): 'driver' | 'walker' | 'officer' | null;
  /** The body of the car the player drives, for settling a touch with a rival: where, how it moves, its size; `push` changes its speed (m/s, level, through its middle). null = on foot. */
  body(): { x: number; y: number; z: number; heading: number; vx: number; vz: number; hw: number; hl: number; push(dvx: number, dvz: number): void } | null;
  /**
   * Frees a course: vehicles of the traffic that STAND on it (a queue, a bus at its stop, one pushed across the lane)
   * and are further than `unseen` metres from the player are taken away. Trams and trains stay. Returns how many went.
   */
  clearCourse(points: readonly { x: number; z: number }[], me: { x: number; z: number }, unseen: number, /** Those that drive go too, up to so many metres beside the points: a motorway without traffic. */ all?: number): number;
  /** Share of the motorways' own traffic during a race, 0 = none; null = as usual again. */
  setMotorway?(share: number | null): void;
  /** The line of a running race, from the leader on: the traffic puts nothing new on it. null = the race is over. */
  setCourse(ahead: (() => { x: number; z: number }[]) | null): void;
  /** The start of a race: no vehicle drives in while it is shut (`half` metres to each side of the points). null = open again. */
  setShut?(zone: { points: { x: number; z: number }[]; half: number } | null): void;
  /** The weather runs on the game's calendar from now on: hours since midnight before `first`. */
  setCalendar(hours: () => number, first: { month: number; day: number }): void;
  /** The sky goes back to the forecast, whatever a cheat had set. */
  freeSky(): void;
  /** How much the camera shows speed: 0 = as always, 1 = racing, 2 = nitro blows. */
  setRush(n: number): void;
  /** Moving vehicles of the traffic within `radius` metres. */
  traffic(x: number, z: number, radius: number): Obstacle[];
  /** The sky's name in German, and the share of the dry grip that is left at a spot (1 = dry). */
  weather(x: number, z: number): { label: string; grip: number };
  /** The traffic lights before somebody at this place who goes that way: the crossing, metres to the stop line (negative: past it), red or not. null = none near. */
  lamp?(x: number, z: number, heading: number): { id: unknown; before: number; red: boolean } | null;
  /** The tent on the roof of the big off-roader or of the camping estate; opens only when it stands. False = it has none, or it moves. */
  roofTent?(id: string, state: RoofTent): boolean;
  /** Whether that tent is up. */
  tentUp?(id: string): boolean;
  /** The camping estate he sits in, or the nearest one within reach of somebody on foot. */
  camper?(): { id: string; open: boolean } | null;
  /** Its tent up or down; null = done, else why not. */
  popUp?(id: string, open: boolean): 'moving' | 'low' | null;
  /** Paint, plate, tent of a vehicle of his. */
  dress?(id: string, look: VehicleLook): void;
  /** It still stands where it was put, and he does not use it. */
  untouched?(id: string, at: { x: number; z: number }): boolean;
  /** The water of the map. */
  water?(): { at(x: number, z: number): boolean; current(x: number, z: number): { x: number; z: number } };
  /** How hard it rains now, 0 … 1. */
  rain?(): number;
  /** The clock has jumped so many hours ahead: the weather catches up at once. */
  passHours?(hours: number): void;
  /** The rivals of a race, for the traffic to keep clear of; null = none. */
  setRivals(list: (() => { x: number; z: number; heading: number; speed: number; y?: number; kind?: string }[]) | null): void;
}

export interface TrafficDoor {
  near(x: number, z: number, radius: number): { x: number; z: number; speed: number; halfLength: number; halfWidth: number; heading: number; y?: number }[];
  takeable?(x: number, z: number, r: number): { id: string; x: number; z: number }[];
  take?(id: string): { kind: string; colour: string; look?: VehicleLook; x: number; y: number; z: number; heading: number } | null;
  seenBy?(x: number, z: number): 'driver' | 'walker' | 'officer' | null;
  /** Traffic plus police around a point. */
  obstacles?(x: number, z: number, radius: number): { x: number; z: number; speed: number; halfLength: number; halfWidth: number; heading: number; y?: number }[];
  /** While set, no new vehicle is put on that line. */
  setCourse?(ahead: (() => { x: number; z: number }[]) | null): void;
  /** While set, nobody drives in there. */
  setShut?(zone: { points: { x: number; z: number }[]; half: number } | null): void;
  /** Share of the traffic on the motorways (src/traffic/motorway), null = as usual. */
  setMotorway?(share: number | null): void;
  /** The vehicles of the traffic and the call that takes one away (for a course that must be free). */
  sim?: { lights?: unknown; vehicles: { x: number; z: number; v: number; kind: { id: string; rail?: unknown } }[]; leave(v: never): void };
  bodies?: { drop(v: never): void };
  setRivals(list: () => readonly { x: number; z: number; heading: number; halfLength: number; halfWidth: number; speed: number; y?: number; kind?: string }[]): void;
}

/** A vehicle that is not the player's and can be taken. */
export interface Loot {
  id: string;
  from: 'parked' | 'traffic';
  x: number;
  z: number;
  /** Somebody sits in it: no lock to pick, he gets out. */
  manned: boolean;
  /** Parked: an old lock opens fast, an alarm makes noise. */
  old: boolean;
  alarm: boolean;
}

/** Other people's parked cars (src/player/parked.ts). */
export interface ParkedDoor {
  near(x: number, z: number, r: number): { id: string; x: number; z: number; old: boolean; alarm: boolean }[];
  take(id: string): { kind: string; colour: string; look?: VehicleLook; x: number; y: number; z: number; heading: number } | null;
}

export interface WeatherDoor {
  getWeather(): { label: string; rain?: number };
  skip?(hours: number): void;
  setClock?(hours: () => number, start: { month: number; date: number; mild: boolean }): void;
  release?(): void;
  gripAt(x: number, z: number): number;
}

export function doorFor(player: Player, cheats: Cheats, traffic: () => TrafficDoor | null, sky: WeatherDoor, crash: Door['wear'] = null, parked: ParkedDoor | null = null): Door {
  EASY.on = true; // the free-roam game is an arcade racer: steering eased in, calmer when fast, the tail held
  const find = (id: string) => player.cars().find((c) => c.id === id);
  /** The grip function a car had before tyres were fitted, and what is painted how. */
  const dryGrip = new WeakMap<object, (x: number, z: number) => number>();
  const painted = new WeakMap<object, string>();
  const door: Door = {
    put(id, kind, at) {
      const spot = cheats.vehicleSpotAt(at, kind);
      if (!spot) return null;
      const was = find(id)?.car;
      if (player.cars()[0]?.id === id) player.swapCar(kind, spot);
      else {
        player.removeCar(id);
        player.addCar(kind, spot, id);
      }
      const car = find(id)?.car;
      if (car) car.power = 1;
      if (was?.profile.id === kind) player.lookOf(id, was.look); // the same one at another place
      return spot;
    },
    remove: (id) => void player.removeCar(id),
    enter: (id) => player.enterCar(id),
    fits(x, z, heading, kind) {
      const spot = cheats.vehicleSpotAt({ x, z, heading }, kind, true);
      return !!spot && Math.hypot(spot.x - x, spot.z - z) < 0.3;
    },
    current() {
      const c = player.cars()[0];
      if (!c) return null;
      const p = c.car.position();
      const { line, to } = c.car.look ?? {};
      return { id: c.id, kind: c.kind, x: p.x, y: p.y, z: p.z, heading: c.car.heading(), ...(line && { line }), ...(to && { to }) };
    },
    has: (id) => !!find(id),
    wear: crash,
    slip: () => (player.mode === 'car' ? (player.cars()[0]?.car.slipAngle() ?? 0) : 0),
    air: () => player.mode === 'car' && (player.cars()[0]?.car.wheelsOnGround() ?? 4) === 0,
    setPower(id, power) {
      const car = find(id)?.car;
      if (car) car.power = power;
    },
    setBeacon(on) {
      for (const { car } of player.cars()) car.beacon = on && player.mode === 'car' && car === player.car;
    },
    setBrakes(id, factor) {
      const car = find(id)?.car;
      if (car) car.brakeBoost = factor;
    },
    setGrip(id, factor) {
      const car = find(id)?.car;
      if (!car) return;
      let base = dryGrip.get(car);
      if (!base) dryGrip.set(car, (base = car.gripAt));
      car.gripAt = factor === 1 ? base : (x, z) => base(x, z) * factor;
    },
    paint(id, hex) {
      const view = player.pictureOf(id);
      if (!view) return;
      const key = `${hex} ${view.fromFile}`; // a model from a file arrives late: then once more
      if (painted.get(view) === key) return;
      painted.set(view, key);
      repaint(view.root, hex);
    },
    setLine: (id, line, to) => player.lookOf(id, { ...find(id)?.car.look, line, to }),
    darken(id) {
      const view = player.pictureOf(id);
      if (view) darkGlass(view.root);
    },
    nitroHeld: () => player.mode === 'car' && player.input.actionDown('sprint'),
    takeable: (x, z, r) => [
      ...(parked?.near(x, z, r).map((c): Loot => ({ id: c.id, from: 'parked', x: c.x, z: c.z, manned: false, old: c.old, alarm: c.alarm })) ?? []),
      ...(traffic()?.takeable?.(x, z, r).map((c): Loot => ({ id: c.id, from: 'traffic', x: c.x, z: c.z, manned: true, old: false, alarm: false })) ?? []),
    ]
      // one in the traffic whose BODY is in reach comes first: the middle of a bus is six metres off when one stands at its door, a parked car's never
      .sort((a, b) => Number(b.manned) - Number(a.manned) || Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)),
    take(loot) {
      const got = loot.from === 'parked' ? parked?.take(loot.id) : traffic()?.take?.(loot.id);
      if (!got) return null;
      if (!isKind(got.kind)) return null;
      const id = player.addCar(got.kind, { x: got.x, y: got.y, z: got.z, heading: got.heading });
      player.lookOf(id, got.look ?? { colour: got.colour });
      crash?.adopt?.(loot.id, id);
      player.enterCar(id);
      return { id, kind: got.kind };
    },
    seenBy: (x, z) => traffic()?.seenBy?.(x, z) ?? null,
    setRush: (n) => void (player.rush = n),
    setCourse: (ahead) => void traffic()?.setCourse?.(ahead),
    setShut: (zone) => void traffic()?.setShut?.(zone),
    body() {
      const car = player.mode === 'car' ? player.car : null;
      if (!car) return null;
      const [p, v] = [car.position(), car.body.linvel()];
      return {
        x: p.x, y: p.y, z: p.z, heading: car.heading(), vx: v.x, vz: v.z, hw: car.frame.half.x, hl: car.frame.half.z,
        push: (dvx, dvz) => car.body.applyImpulse({ x: dvx * car.profile.mass, y: 0, z: dvz * car.profile.mass }, true),
      };
    },
    setMotorway: (share) => void traffic()?.setMotorway?.(share),
    clearCourse(points, me, unseen, all) {
      const t = traffic();
      if (!t?.sim || points.length < 2) return 0;
      let gone = 0;
      for (const v of [...t.sim.vehicles]) {
        if (v.kind.rail) continue;
        if ((!all && Math.abs(v.v) > 1.5) || Math.hypot(v.x - me.x, v.z - me.z) < unseen) continue;
        let on = false;
        for (let i = 0; i + 1 < points.length && !on; i++) {
          const [a, b] = [points[i]!, points[i + 1]!];
          const [dx, dz] = [b.x - a.x, b.z - a.z];
          const k = Math.max(0, Math.min(1, ((v.x - a.x) * dx + (v.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
          on = Math.hypot(v.x - (a.x + dx * k), v.z - (a.z + dz * k)) < (all ?? 4.5);
        }
        if (!on) continue;
        t.bodies?.drop(v as never);
        t.sim.leave(v as never);
        gone++;
      }
      return gone;
    },
    setCalendar: (hours, first) => sky.setClock?.(hours, { month: first.month, date: first.day, mild: true }),
    freeSky: () => sky.release?.(),
    traffic: (x, z, radius) => (traffic()?.obstacles?.(x, z, radius) ?? traffic()?.near(x, z, radius))?.map((b) => ({ x: b.x, z: b.z, speed: b.speed, halfWidth: b.halfWidth, halfLength: b.halfLength, heading: b.heading, ...(b.y !== undefined && { y: b.y }) })) ?? [],
    weather: (x, z) => ({ label: sky.getWeather().label, grip: sky.gripAt(x, z) }),
    lamp(x, z, heading) {
      const plan = traffic()?.sim?.lights;
      if (!(plan instanceof SignalPlan)) return null;
      const [ux, uz] = [-Math.sin(heading), -Math.cos(heading)];
      const arm = plan.armAt(x, z, ux, uz);
      if (!arm) return null;
      const { junction: j } = arm;
      return { id: j, before: (j.x - x) * ux + (j.z - z) * uz - ('line' in arm ? (arm as Arm).line : 12), red: phaseAt(arm, plan.now) === 'red' };
    },
    roofTent(id, state) {
      const car = find(id)?.car;
      if (car && isCamper(car)) return popTent(car, state === 'open') === null;
      return !!car && setRoofTent(car, state);
    },
    tentUp(id) {
      const car = find(id)?.car;
      return !!car && (isCamper(car) ? tentUp(car) : roofTentOf(car) === 'open');
    },
    camper() {
      const p = player.getPosition();
      const far = (c: { car: Car }): number => Math.hypot(c.car.position().x - p.x, c.car.position().z - p.z);
      const cars = player.cars();
      const it = player.mode === 'car' ? cars.slice(0, 1).find((c) => isCamper(c.car)) : cars.filter((c) => isCamper(c.car) && far(c) < 4.2).sort((a, b) => far(a) - far(b))[0];
      return it ? { id: it.id, open: tentUp(it.car) } : null;
    },
    popUp(id, open) {
      const car = find(id)?.car;
      return car && isCamper(car) ? popTent(car, open) : 'moving';
    },
    dress: (id, look) => player.lookOf(id, look),
    untouched(id, at) {
      const p = find(id)?.car.position();
      return !!p && player.cars()[0]?.id !== id && Math.hypot(p.x - at.x, p.z - at.z) < 8;
    },
    water: () => player.waters(),
    rain: () => sky.getWeather().rain ?? 0,
    passHours: (hours) => sky.skip?.(hours),
    setRivals(list) {
      traffic()?.setRivals(list ? () => list().map((r) => ({ ...r, halfLength: 2.2, halfWidth: 0.95 })) : () => []);
    },
  };
  return door;
}
