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
import type { Player } from '../player/player';
import type { Traffic } from '../traffic';
import { kindOf } from '../vehicles/kinds';
import type { World } from '../world/world';
import { Dents } from './dents';
import { breakThrough, isCar, slow, yields } from './gives';
import { DamageSign } from './hud';
import { PushedCars, carBody } from './pushed';
import { CRASH, type Band, type What, isDead, isPublic, limped, lossFor, sideTo, stageOf, totalOf, whatIs, worn } from './rules';
import { Sense, type Blow } from './sense';
import { DEFAULTS, options, type CrashOptions } from './options';
import { Smoke } from './smoke';
import { Wear } from './wear';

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
  state(): Record<string, unknown>;
}

/** Vehicles whose engine can die: neither pedals nor oars, and nobody is left out on the water. */
export const mortal = (kind: string): boolean => !['cycle', 'boat'].includes(kindOf(kind).group);

export function createCrash(c: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; root: HTMLElement; events: Events; world: World; player: Player; models: Models; traffic(): Traffic | null; sounds: WorldSounds | null; options?: Partial<CrashOptions> }): Crash | null {
  if (!isOn('crash')) return null;
  Object.assign(options, DEFAULTS, c.options);
  const { events, player, world } = c;
  const dents = new Dents();
  const smoke = new Smoke(c.scene);
  const sign = new DamageSign(c.root);
  const wear = new Wear(() => player.cars(), mortal, player.stored);
  const sense = new Sense(player.physics, felt);
  let pushed: PushedCars | null = null;
  let shaking = { left: 0, metres: 0 };
  let drop: ((id: string) => void) | null = null;
  let stage = -1;
  let asked = false;
  let last: Record<string, unknown> | null = null;
  const bonnet = new THREE.Vector3();
  if (c.sounds) c.sounds.crashes = false;

  function felt(b: Blow): void {
    const { car, band, strength, zone, what } = b;
    const vehicle = wear.idOf(car) ?? '';
    wear.take({ id: vehicle, kind: car.profile.id, car }, { zone, strength, what, driven: b.driven, speed: b.speed });
    if (what === 'car' && b.other !== null) hurtOther(b);
    shaking = { left: CRASH.shake.seconds, metres: Math.min(CRASH.shake.most, strength * CRASH.shake.metres) };
    player.input.shake(crashShake(strength));
    heard(band, what, strength);
    last = { strength, band, what, zone };
    events.emit('vehicle.crash', { vehicle, driven: b.driven, strength, band, what, zone, street: isPublic(what), x: b.x, z: b.z });
  }

  /** Another vehicle of the player, or one that was pushed before. */
  function hurtOther(b: Blow): void {
    const body = player.physics.world.getCollider(b.other!)?.parent();
    const mine = player.cars().find((k) => k.car !== b.car && k.car.body.handle === body?.handle);
    const at = b.car.body.translation();
    if (!mine) return pushed?.again(at, b.strength);
    const [p, h] = [mine.car.position(), mine.car.heading()];
    const [dx, dz] = [at.x - p.x, at.z - p.z];
    const { half } = mine.car.frame;
    const side = sideTo(dx * Math.cos(h) - dz * Math.sin(h), dx * Math.sin(h) + dz * Math.cos(h), half.x, half.z);
    wear.take(mine, { zone: side, strength: b.strength, what: 'car' });
  }

  function heard(band: Band, what: What, strength: number): void {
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
        sense.note(g.what, g.root, speed, mass);
        world.breakThrough(g.sort === 'hedge', g.ax, g.az, g.bx, g.bz, v.x, v.z);
      }
      pushed?.before(car);
    },
    after(car) {
      wear.step(FIXED_DT);
      sense.after(car);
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
        const car = player.car;
        const own = body.mass();
        if (isCar(o)) p.parked(o, { body }, speed);
        const what = whatIs(o.model ?? '');
        if (what === 'lamp') world.dressing?.darken(o.id);
        const root = !o.light && o.knock === 'breaks' ? o.mass * CRASH.root : 0;
        if (root) slow(body, root);
        if (car && body.handle === car.body.handle) sense.note(what, o.mass + lossFor(root, own) * own, speed, own);
      };
    },
    moved: (id, pose) => pushed?.moved(id, pose) ?? false,
    update(dt) {
      if (!asked && c.sounds?.pack) {
        asked = true;
        void c.sounds.pack.preload(['crash', 'pellet_metal', 'pellet_wood', 'window_break', 'lamp_break', 'step_forest_floor_walk', 'step_grass_run', 'horn'].filter((f) => c.sounds!.pack!.has(f)));
      }
      const at = player.getPosition();
      pushed?.update(dt, at);
      for (const { car, view } of player.cars()) dents.show(view.body, car.damage);
      tell();
      const car = player.car;
      sign.show(player.mode === 'car' ? (car?.damage ?? null) : null);
      let from: THREE.Vector3 | null = null;
      if (car && stage >= 5) {
        const p = car.position();
        const f = car.forward();
        from = bonnet.set(p.x + f.x * car.frame.half.z * 0.75, p.y + car.frame.half.y * 0.5, p.z + f.z * car.frame.half.z * 0.75);
      }
      smoke.update(dt, from, stage >= 6 ? 1 : 0.6);
      if (shaking.left > 0) {
        const k = shaking.metres * (shaking.left / CRASH.shake.seconds) ** 2;
        shaking.left -= dt;
        c.camera.position.x += Math.sin(shaking.left * 97) * k;
        c.camera.position.y += Math.sin(shaking.left * 131 + 1) * k;
        c.camera.position.z += Math.sin(shaking.left * 113 + 2) * k;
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
    state: () => ({ damage: player.car?.damage ?? null, stage, last, pushed: [...(pushed?.list.keys() ?? [])] }),
  };
}
