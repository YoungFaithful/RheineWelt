// The motorway's traffic in the running game: reads the lanes, tells the simulation who else drives there, and hands its
// vehicles to the picture and, near the player, to the rest of the traffic (solid, heard, seen by the others).
import type { Body, TrafficSim } from '../sim';
import { Motorist, motorists } from './cars';
import { MOTOR_KINDS } from './kinds';
import { MotorwayNet, type NetFile } from './net';
import { GUESTS, MOST, MotorwaySim } from './sim';

/** Nearer to the player than this they are vehicles like all others, metres; and until they are that much farther. */
const NEAR = 170;
const LEAVES = 200;

export interface Motorway {
  readonly sim: MotorwaySim;
  /** Those that are not among the vehicles of the town's traffic, for the picture. */
  readonly far: readonly Motorist[];
  setHour(h: number): void;
  /** Share of the full traffic instead of the usual one (a race): 0 = the road is empty at once, null = as usual again. */
  setShare(share: number | null): void;
  /** Those within `radius` metres of a place that the town's traffic does not know: for a rival far ahead of the player. */
  near(x: number, z: number, radius: number): Body[];
  /** `drives`: the player's vehicle if he sits in one; `others`: rivals, patrol cars. */
  update(dt: number, me: { x: number; z: number }, drives: (Body & { vx?: number; vz?: number }) | null, others: readonly Body[], jumped: boolean, amount: number): void;
}

export function createMotorway(file: NetFile, town: TrafficSim, open: (x: number, z: number) => boolean): Motorway {
  const sim = new MotorwaySim(new MotorwayNet(file), MOTOR_KINDS, Math.random, open);
  const cars: (Motorist[] | null)[] = Array.from({ length: MOST }, () => null);
  const far: Motorist[] = [];
  let share: number | null = null;
  const watcher = { x: 0, z: 0, vx: 0, vz: 0 };

  const drop = (i: number): void => {
    for (const v of cars[i] ?? []) town.leave(v);
    cars[i] = null;
  };
  const guest = (slot: number, b: Body & { vx?: number; vz?: number }): void => {
    const [vx, vz] = [b.vx ?? -Math.sin(b.heading) * b.speed, b.vz ?? -Math.cos(b.heading) * b.speed];
    sim.guest(slot, b.x, b.y ?? NaN, b.z, vx, vz, b.halfLength * 2, b.halfWidth * 2);
  };

  return {
    sim,
    far,
    setHour: (h) => void (sim.hour = h),
    setShare(to) {
      if (to === share) return;
      share = to;
      // back to usual: from further off, so that nothing appears beside the player; a race starts with the right amount
      if (to === null) return void sim.refill(watcher.x, watcher.z);
      sim.clear();
      for (let i = 0; i < MOST; i++) drop(i);
      far.length = 0;
    },
    near: (x, z, radius) => far.filter((v) => !v.hidden && Math.hypot(v.x - x, v.z - z) < radius + v.kind.length / 2).map((v) => v.boxes()[0]!),
    update(dt, me, drives, others, jumped, amount) {
      if (jumped) sim.clear();
      sim.amount = share ?? amount;
      Object.assign(watcher, { x: me.x, z: me.z, vx: 0, vz: 0 });
      if (drives) {
        guest(0, drives);
        watcher.vx = drives.vx ?? -Math.sin(drives.heading) * drives.speed;
        watcher.vz = drives.vz ?? -Math.cos(drives.heading) * drives.speed;
      } else sim.forget(0);
      let slot = 1;
      for (const b of others) if (slot < GUESTS) guest(slot++, b);
      while (slot < GUESTS) sim.forget(slot++);
      // what lies about after a crash is in the way where the physics have put it
      for (let i = 0; i < MOST; i++) {
        const v = cars[i]?.[0];
        if (!v || !sim.alive[i] || v.seed !== sim.seed[i]) continue;
        if (v.loose) sim.wreck(i, v.x, v.z);
        else if (v.shock > 0) {
          v.shock -= dt;
          sim.shock[i] = Math.max(0, v.shock);
        }
      }
      const n = Math.max(1, Math.ceil(dt / 0.05));
      for (let k = 0; k < n; k++) sim.step(dt / n, watcher);
      far.length = 0;
      for (let i = 0; i < MOST; i++) {
        let own = cars[i];
        if (own && (!sim.alive[i] || own[0]!.seed !== sim.seed[i])) {
          drop(i);
          own = null;
        }
        if (!sim.alive[i]) continue;
        if (!own) own = cars[i] = motorists(sim, i);
        else if (own[0]!.loose && Math.hypot(own[0]!.x - me.x, own[0]!.z - me.z) > LEAVES) {
          // a wreck out of reach is cleared away
          drop(i);
          sim.remove(i);
          continue;
        }
        if (!own[0]!.loose) for (const v of own) v.take(sim);
        const d = Math.hypot(own[0]!.x - me.x, own[0]!.z - me.z);
        for (const v of own) {
          const near = d < (v.near ? LEAVES : NEAR);
          if (near !== v.near) {
            v.near = near;
            if (near) town.enter(v);
            else town.leave(v);
          }
          if (!near) far.push(v);
        }
      }
    },
  };
}
