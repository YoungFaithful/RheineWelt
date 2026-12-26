// Crashes (switch `crash`): the one place where every hard contact of the player's vehicle becomes an
// event with a strength, damages the vehicle, is heard, felt and seen, and moves what was hit.
// Numbers: content/crash.json; money: content/balance.json; what it costs the player: claims.ts.
import * as THREE from 'three';
import type { Events } from '../core/events';
import type { Models } from '../core/models';
import { isOn } from '../core/switches';
import type { SoundBank } from '../audio/world/bank';
import type { WorldSounds } from '../audio/world';
import type { Knocks, Pose } from '../player/knock';
import { FIXED_DT } from '../player/physics';
import { crashShake } from '../player/pad';
import type { Car } from '../player/car';
import type { Player } from '../player/player';
import type { Traffic } from '../traffic';
import { kindOf } from '../vehicles/kinds';
import { warmUp } from '../world/night/dark';
import type { World } from '../world/world';
import { Burst } from './burst';
import { Dents, crackTwin } from './dents';
import { breakThrough, isCar, slow, snapTrees, yields } from './gives';
import { DamageSign } from './hud';
import { Leaning } from './lean';
import { CrashNoise, NOISES } from './noise';
import { PushedCars, carBody } from './pushed';
import { looksAfter } from './look';
import { CRASH, type Band, type Damage, type What, bandOf, hurt, isDead, isPublic, limped, lossFor, sideTo, stageOf, totalOf, whatIs, worn } from './rules';
import { Sense, type Blow, type Rub } from './sense';
import { DEFAULTS, options, type CrashOptions } from './options';
import { Smoke } from './smoke';
import { Wear } from './wear';

/** In one step the player's car and a rival, who has no body in the physics, overlap. World axes, m/s. */
export interface Touch {
  /** Where, and which way it pushes the player's car (level, length 1). */
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  /** How fast they come together, and how fast they slide along each other. */
  closing: number;
  along: number;
  other: { body: THREE.Object3D | null; x: number; z: number; heading: number; hw: number; hl: number };
}

export interface Crash {
  /** Once per picture, after the player's own. */
  update(dt: number): void;
  /** When the world is loaded. */
  attach(knocks: Knocks): void;
  /** A knocked thing moved; true when it is drawn here. */
  moved(id: string, pose: Pose): boolean;
  /** 1 = sound … 0 = engine dead, by the vehicle's id (`auto-1`, `own-<kind>`), in the world or put away; 1 for an id never seen. */
  health(vehicleId: string): number;
  /** Makes a vehicle fully sound, driven, parked or put away. False for an id nobody ever had. */
  restore(vehicleId: string): boolean;
  /**
   * A car of the world becomes the player's vehicle `newId`, with the dents it has. `worldId` = id of the parked car, or
   * `traffic <n>` for number n of the traffic. In the world already or not yet. Returns its health; never hit = 1.
   */
  adopt(worldId: string, newId: string): number;
  /**
   * While on (a race runs), damage has no effect on the drive of any vehicle of the player and no engine dies; blows still
   * count, are seen and heard, down to `LIMP.health`. Off again: everything as configured, from the health there is then.
   */
  setSpared(on: boolean): void;
  spared(): boolean;
  /** Dents or a broken lamp, however little that cost. */
  marred(vehicleId: string): boolean;
  /** Makes one that hardly runs drivable again, `least` = health 0..1; its dents stay. */
  revive(vehicleId: string, least: number): void;
  /** The state of now; call the result to bring it back. */
  snapshot(vehicleId: string): () => void;
  /** Once per step while the player's car touches a rival: sound, dents on both, a jolt; next to no health. */
  touched(t: Touch): void;
  state(): Record<string, unknown>;
}

/** The side of a car, seen from above, on which a place lies. */
const sideOf = (t: { x: number; z: number }, o: { x: number; z: number; heading: number; hw: number; hl: number }) => {
  const [dx, dz, s, c] = [t.x - o.x, t.z - o.z, Math.sin(o.heading), Math.cos(o.heading)];
  return sideTo(dx * c - dz * s, dx * s + dz * c, o.hw, o.hl);
};

/** The picture tilts by up to so many radians after a blow of `full` m/s (80 km/h), and is still again after `seconds`. */
const TILT = { most: Math.PI / 180, full: 22, seconds: 0.55 };
/** Points of damage from which thin smoke rises. */
const THIN = 45;
/** `at` and `way` of the world in a vehicle's own axes, with its half size. */
const inAxes = (car: Car, at: { x: number; z: number }, way: { x: number; z: number }) => axesOf({ ...car.position(), heading: car.heading(), hw: car.frame.half.x, hl: car.frame.half.z }, at, way);
const axesOf = (p: { x: number; z: number; heading: number; hw: number; hl: number }, at: { x: number; z: number }, way: { x: number; z: number }) => {
  const [dx, dz, s, c] = [at.x - p.x, at.z - p.z, Math.sin(p.heading), Math.cos(p.heading)];
  return { at: { x: dx * c - dz * s, z: dx * s + dz * c }, way: { x: way.x * c - way.z * s, z: way.x * s + way.z * c }, half: { x: p.hw, z: p.hl } };
};
/** A wheel that runs on its rim because the tyre is flat: where it touches the road. */
function rolling(car: Car): { at: { x: number; y: number; z: number }; way: { x: number; z: number }; speed: number } | null {
  const speed = car.speed();
  const wheel = speed > 4 ? car.damage?.flat?.find((i) => car.vehicle.wheelIsInContact(i)) : undefined;
  const at = wheel === undefined ? null : car.vehicle.wheelContactPoint(wheel);
  const v = car.body.linvel();
  return at && { at, way: { x: v.x * 0.6, z: v.z * 0.6 }, speed };
}
const GREY = new THREE.Color(0.35, 0.36, 0.38);

/** Vehicles whose engine can die: neither pedals nor oars, and nobody is left out on the water. */
export const mortal = (kind: string): boolean => !['cycle', 'boat'].includes(kindOf(kind).group);

export function createCrash(c: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; root: HTMLElement; events: Events; world: World; player: Player; models: Models; traffic(): Traffic | null; sounds: WorldSounds | null; options?: Partial<CrashOptions> }): Crash | null {
  if (!isOn('crash')) return null;
  Object.assign(options, DEFAULTS, c.options);
  const { events, player, world } = c;
  const dents = new Dents();
  const smoke = new Smoke(c.scene);
  const burst = isOn('crashSparks') ? new Burst(c.scene) : null;
  for (const o of [...(burst?.twins() ?? []), smoke.twin(), crackTwin()]) {
    o.name = 'crash, once while loading';
    o.userData.shadow = 'none';
    c.scene.add(warmUp(o));
  }
  const noise = isOn('crashSound') ? new CrashNoise(() => c.sounds?.pack ?? null) : null;
  const leaning = isOn('leaningPosts') ? new Leaning((id, at, turn) => world.dressing?.moveTo(id, at, turn)) : null;
  const sign = new DamageSign(c.root);
  const wear = new Wear(() => player.cars(), mortal, player.stored);
  const sense = new Sense(player.physics, felt);
  let pushed: PushedCars | null = null;
  let shaking = { left: 0, metres: 0 };
  const feel = isOn('crashFeel');
  const snap = isOn('snapTrees');
  const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let tilt = { left: 0, by: 0, seed: 0 };
  let drop: ((id: string) => void) | null = null;
  let stage = -1;
  let asked = false;
  let last: Record<string, unknown> | null = null;
  const bonnet = new THREE.Vector3();
  if (c.sounds) c.sounds.crashes = false;

  function felt(b: Blow): void {
    const { car, band, strength, zone, what } = b;
    const vehicle = wear.idOf(car) ?? '';
    wear.take({ id: vehicle, kind: car.profile.id, car }, { zone, strength, what, driven: b.driven, speed: b.speed, ...inAxes(car, b.at, b.way), spread: b.spread });
    if (what === 'car' && b.other !== null) hurtOther(b);
    jolt(strength, car, b.way);
    heard(band, what, strength);
    const post = b.other === null ? null : player.physics.belongsTo(b.other).object;
    if (post) leaning?.hit(post, what, strength, { x: -b.way.x, z: -b.way.z });
    const v = car.body.linvel();
    burst?.blow(b.at, b.way, v, strength, what, car.position().y - car.rideHeight, paintOf(car));
    last = { strength, band, what, zone, at: b.at, way: b.way };
    events.emit('vehicle.crash', { vehicle, driven: b.driven, strength, band, what, zone, street: isPublic(what), x: b.x, z: b.z });
  }

  /** Another vehicle of the player, or one that was pushed before. */
  function hurtOther(b: Blow): void {
    const body = player.physics.world.getCollider(b.other!)?.parent();
    const mine = player.cars().find((k) => k.car !== b.car && k.car.body.handle === body?.handle);
    const at = b.car.body.translation();
    if (!mine) return pushed?.again(at, b.strength, { at: b.at, way: { x: -b.way.x, z: -b.way.z } });
    const [p, { half }] = [mine.car.position(), mine.car.frame];
    const side = sideOf(at, { x: p.x, z: p.z, heading: mine.car.heading(), hw: half.x, hl: half.z });
    wear.take(mine, { zone: side, strength: b.strength, what: 'car', ...inAxes(mine.car, b.at, { x: -b.way.x, z: -b.way.z }) });
  }

  /** Rivals' dents, by their picture: they go with it. */
  const rivals = new WeakMap<THREE.Object3D, Damage>();
  /** Seconds in which a further step is still the same touch, unless it is much harder. */
  let brushed = { left: 0, strength: 0 };
  function touched(t: Touch): void {
    const own = player.cars()[0];
    if (!own || player.mode !== 'car') return;
    const strength = t.closing * 0.6;
    const [v, floor] = [own.car.body.linvel(), own.car.position().y - own.car.rideHeight];
    const at = { x: t.x, y: floor + 0.55, z: t.z };
    if (t.along > CRASH.sense.rub) rubbing = { left: 0.05, what: 'car', at, way: { x: t.nx, z: t.nz }, speed: t.along };
    const again = brushed.left > 0 && strength < brushed.strength * 1.5;
    brushed.left = 0.3;
    const band = bandOf(strength);
    if (again || !band) return;
    brushed.strength = strength;
    const { half } = own.car.frame;
    const p = own.car.position();
    wear.touch(own, { zone: sideOf(t, { x: p.x, z: p.z, heading: own.car.heading(), hw: half.x, hl: half.z }), strength, ...inAxes(own.car, at, { x: t.nx, z: t.nz }) });
    const { body } = t.other;
    if (body) {
      const was = rivals.get(body) ?? null;
      const blow = { zone: sideOf(t, t.other), strength, what: 'car', mass: 1300, ...axesOf(t.other, at, { x: -t.nx, z: -t.nz }) } as const;
      const now = looksAfter(was, hurt(was, { ...blow, mortal: false, scale: 0.5 }), blow);
      rivals.set(body, now);
      dents.show(body, now);
    }
    jolt(strength, own.car, { x: t.nx, z: t.nz });
    heard(band, 'car', strength);
    burst?.blow(at, { x: t.nx, z: t.nz }, v, strength, 'car', floor, paintOf(own.car));
    last = { strength, band, what: 'rival', at };
  }

  /** Metal slides along something: kept a moment beyond the step it was felt in. */
  let rubbing: (Rub & { left: number }) | null = null;
  const own = new WeakMap<object, THREE.Color>();
  /** The colour of a vehicle's sheet metal. */
  function paintOf(car: Car): THREE.Color {
    let colour = own.get(car);
    if (!colour) {
      player.cars().find((k) => k.car === car)?.view.body?.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!colour && m?.color && (m.name === 'paint' || m.userData?.paint || m.userData?.ownPaint)) colour = m.color; // the material's own: a new coat shows at once
      });
      if (colour) own.set(car, colour);
    }
    return colour ?? GREY;
  }

  /** What the driver feels. */
  function jolt(strength: number, car: Car, way: { x: number; z: number }): void {
    if (feel) {
      tilt = { left: TILT.seconds, by: calm ? 0 : TILT.most * Math.min(1, strength / TILT.full), seed: Math.random() * 6 };
      const f = car.forward();
      car.nod((way.x * f.x + way.z * f.z) * strength, (way.x * f.z - way.z * f.x) * strength);
    }
    shaking = { left: CRASH.shake.seconds, metres: Math.min(CRASH.shake.most, strength * CRASH.shake.metres) };
    player.input.shake(crashShake(strength));
  }

  function heard(band: Band, what: What, strength: number): void {
    if (noise) return noise.blow(what, strength);
    const bank: SoundBank | null = c.sounds?.pack ?? null;
    if (!bank) return;
    const loud = Math.min(1, 0.45 + strength / 12);
    const metal = band === 'heavy' ? 'crash_hard' : band === 'crash' ? 'crash_medium' : 'crash_light';
    if (what === 'hedge') {
      bank.shotOf('step_forest_floor_walk', 1.4 * loud, 0.1);
      bank.shotOf('step_grass_run', 1.4 * loud, 0.1);
    } else if (what === 'wood') {
      bank.shotOf('pellet_wood', 1.5 * loud, 0.1);
      bank.shot('crash_light', 0.6 * loud);
    } else if (what === 'bin' || what === 'sign' || what === 'bicycle' || what === 'fence') {
      bank.shotOf('pellet_metal', 1.3 * loud, 0.08);
      bank.shot(metal, 0.55 * loud);
    } else bank.shot(metal, loud);
    if (what === 'glass') bank.shotOf('window_break', loud, 0.05);
    if (what === 'lamp' || what === 'signal') bank.shotOf('lamp_break', loud, 0.05);
  }

  player.watcher = {
    controls(car, wish) {
      if (wear.floor) return wish;
      const [speed, kind] = [car.forwardSpeed(), car.profile.id];
      const c = worn(wish, car.damage, speed, kindOf(kind).group === 'air');
      return options.limp && mortal(kind) ? limped(c, car.damage, speed) : c;
    },
    dead: (car) => !wear.floor && isDead(car.damage),
    before(car, driving) {
      sense.before(car, driving);
      if (!driving) return;
      const v = car.body.linvel();
      const [speed, mass] = [Math.hypot(v.x, v.z), car.body.mass()];
      for (const g of breakThrough(player.physics, car)) {
        sense.note(g.what, g.root, speed, mass); // over its whole width
        world.breakThrough(g.sort === 'hedge', g.ax, g.az, g.bx, g.bz, v.x, v.z);
      }
      if (snap) for (const { post, root } of snapTrees(player.physics, car)) {
        sense.note('tree', root, speed, mass, { x: post.x, y: post.y0 + 1, z: post.z });
        world.fellTree(post.x, post.z, v.x, v.z);
      }
      pushed?.before(car);
    },
    after(car) {
      wear.step(FIXED_DT);
      sense.after(car);
      if (sense.rub) rubbing = { ...sense.rub, left: 0.05 };
    },
  };

  /** The stages tell themselves once, when they come. */
  function tell(): void {
    const d = player.car?.damage ?? null;
    const now = stageOf(d);
    if (now === stage) return;
    const worse = stage >= 0 && now > stage && player.mode === 'car';
    stage = now;
    events.emit('vehicle.damage', { stage: now, total: totalOf(d) });
    if (worse && now === 5 && !wear.floor) events.emit('toast', { text: 'Da qualmt’s vorne raus. Nicht mehr viel jetzt.', seconds: 4 });
    if (worse && now === 6 && options.repair) events.emit('toast', { text: 'Motor ist hin. In der Tasche: abschleppen lassen oder Panzertape.', seconds: 6 });
  }

  return {
    attach(knocks) {
      const p = (pushed = new PushedCars({
        scene: c.scene, models: c.models, world, dents, knocks, traffic: c.traffic,
        note: (...a) => sense.note(...a),
        sound: (id, _x, _z, gain) => void c.sounds?.pack?.shot(id, gain),
      }));
      knocks.heavy = (o, car, speed) => yields(o, car.mass(), speed);
      knocks.shaped = (o) => (isCar(o) ? carBody(o) : null);
      drop = (id) => knocks.forget(id);
      knocks.went = (id) => p.gone(id);
      knocks.fell = (o, body, speed) => {
        leaning?.gone(o.id);
        const car = player.car;
        const own = body.mass();
        if (isCar(o)) p.parked(o, { body }, speed);
        const what = whatIs(o.model ?? '');
        if (what === 'lamp') world.dressing?.darken(o.id);
        const root = !o.light && o.knock === 'breaks' ? o.mass * CRASH.root : 0;
        if (root) slow(body, root);
        if (car && body.handle === car.body.handle) sense.note(what, o.mass + lossFor(root, own) * own, speed, own, isCar(o) ? undefined : { x: o.x, y: o.y + 0.5, z: o.z });
      };
    },
    moved: (id, pose) => pushed?.moved(id, pose) ?? false,
    update(dt) {
      if (!asked && c.sounds?.pack) {
        asked = true;
        void c.sounds.pack.preload([...NOISES, 'horn_twin'].filter((f) => c.sounds!.pack!.has(f)));
      }
      brushed.left -= dt;
      if (rubbing && (rubbing.left -= dt) < -dt) rubbing = null;
      const driven = player.mode === 'car' ? player.car : null;
      if (rubbing && driven) burst?.scrape(dt, rubbing.at, rubbing.way, driven.body.linvel(), rubbing.speed, rubbing.what, driven.position().y - driven.rideHeight);
      const rim = driven && rubbing === null ? rolling(driven) : null;
      if (rim) burst?.scrape(dt, rim.at, { x: 0, z: 0 }, rim.way, rim.speed * 0.45, 'rail', rim.at.y);
      burst?.update(dt);
      leaning?.update(dt);
      noise?.update(dt, driven ? (rubbing ?? (rim && { what: 'fence', speed: rim.speed * 0.4 })) : null);
      const at = player.getPosition();
      pushed?.update(dt, at);
      dents.update();
      if (player.mode === 'car' && player.cars()[0]) dents.prepare(player.cars()[0]!.view.body);
      for (const { car, view } of player.cars()) dents.show(view.body, car.damage);
      tell();
      const car = player.car;
      sign.show(player.mode === 'car' ? (car?.damage ?? null) : null);
      let from: THREE.Vector3 | null = null;
      const total = totalOf(car?.damage ?? null);
      const thin = feel && total >= THIN ? 0.12 + (0.4 * (total - THIN)) / (CRASH.stages[4]! - THIN) : 0;
      if (car && (stage >= 5 || thin)) {
        const p = car.position();
        const f = car.forward();
        from = bonnet.set(p.x + f.x * car.frame.half.z * 0.75, p.y + car.frame.half.y * 0.5, p.z + f.z * car.frame.half.z * 0.75);
      }
      smoke.update(dt, from, stage >= 6 ? 1 : stage >= 5 ? 0.6 : thin);
      if (shaking.left > 0) {
        const k = shaking.metres * (shaking.left / CRASH.shake.seconds) ** 2;
        shaking.left -= dt;
        c.camera.position.x += Math.sin(shaking.left * 97) * k;
        c.camera.position.y += Math.sin(shaking.left * 131 + 1) * k;
        c.camera.position.z += Math.sin(shaking.left * 113 + 2) * k;
      }
      if (tilt.left > 0) {
        const k = tilt.by * (tilt.left / TILT.seconds) ** 2;
        tilt.left -= dt;
        c.camera.rotateZ(Math.sin(tilt.left * 41 + tilt.seed) * k);
        c.camera.rotateX(Math.sin(tilt.left * 53 + tilt.seed * 2) * k * 0.7);
      }
    },
    health: (id) => wear.health(id),
    restore(id) {
      const done = wear.restore(id);
      if (done) player.mendVehicle(player.vehicleDamage()); // changes nothing on the driven one, but saves all of them
      return done;
    },
    adopt(worldId, newId) {
      wear.adopt(newId, pushed?.wreckOf(worldId) ?? null);
      if (worldId.startsWith('traffic ')) drop?.(worldId); // it was loose: its body goes now, not with the next picture
      player.mendVehicle(player.vehicleDamage()); // saves all of them
      return wear.health(newId);
    },
    setSpared: (on) => void (wear.floor = on),
    spared: () => wear.floor,
    touched,
    marred: (id) => wear.marred(id),
    revive: (id, least) => wear.revive(id, least),
    snapshot: (id) => wear.snapshot(id),
    state: () => ({ damage: player.car?.damage ?? null, stage, last, pushed: [...(pushed?.list.keys() ?? [])], rubbing: rubbing && { what: rubbing.what, speed: rubbing.speed }, thrown: burst?.thrown ?? 0, noise: noise?.state() ?? null }),
  };
}
