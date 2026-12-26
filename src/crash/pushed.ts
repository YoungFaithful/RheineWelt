// Other people's cars that the player ran into: parked ones and those in traffic become loose bodies,
// get a dent on the side that was hit, and make themselves heard. Nobody in them comes to harm: the
// driver stops and hoots.
import * as THREE from 'three';
import { letGo, own } from '../vehicles/let-go';
import type { Models, VehicleModel } from '../core/models';
import type { ObjectCollision } from '../core/types';
import { paintVehicle } from '../game/blaulicht/paintshop';
import type { Car } from '../player/car';
import type { Knocks, Pose } from '../player/knock';
import { hornOfModel } from '../player/parked';
import { FIXED_DT, type RAPIER, willMeet } from '../player/physics';
import type { Traffic } from '../traffic';
import { outlineOf } from '../traffic/outline';
import { shapeOf } from '../traffic/shapes';
import type { Vehicle } from '../traffic/sim';
import type { World } from '../world/world';
import type { Dents } from './dents';
import { looksAfter } from './look';
import { CRASH, type Damage, type What, hurt, sideTo, strengthOf } from './rules';

/** Of so many cars that were hit the dents are remembered for `wreckOf`. */
const MOST_WRECKS = 200;
/** Longer than this is a bus: it stops, but nobody pushes it off the road. */
const LONGEST = 6;

interface Pushed {
  id: string;
  mass: number;
  half: { x: number; z: number };
  /** Middle of the body in its own frame. */
  mid: number;
  damage: Damage | null;
  vehicle: Vehicle | null;
  model: string;
  paint: string | null;
  pose: Pose;
  view: { root: THREE.Group; body: THREE.Object3D; blink: THREE.MeshStandardMaterial[] } | null;
  /** Seconds the alarm goes on, and till the next hoot. */
  noise: number;
  next: number;
  horn: string;
}

/** Seconds before the blow at which a car comes loose. */
const MEET = FIXED_DT * 1.5;

/** A car's box from the ground up, so that it does not sink when it comes loose. */
export function carBody(o: ObjectCollision): ObjectCollision {
  if (o.shape.kind !== 'box') return o;
  const { half, centre } = o.shape;
  const top = centre[1] + half[1];
  return { ...o, shape: { ...o.shape, half: [half[0], top / 2 - 0.01, half[2]], centre: [centre[0], top / 2 + 0.01, centre[2]] } };
}

export class PushedCars {
  readonly list = new Map<string, Pushed>();
  /** Damage by id (`traffic <n>`, or that of the parked car), also after the car was taken out of the world. */
  private wrecks = new Map<string, Damage>();

  constructor(
    private c: {
      scene: THREE.Scene;
      models: Models;
      world: Pick<World, 'dressing' | 'roadLiftAt'>;
      dents: Dents;
      knocks: Knocks;
      traffic(): Traffic | null;
      note(what: What, kg: number, speed: number, own: number): void;
      sound(id: string, x: number, z: number, gain: number): void;
    },
  ) {}

  /** A parked car is about to be hit: it comes loose. */
  parked(o: ObjectCollision, car: Pick<Car, 'body'>, speed: number): void {
    const plan = this.c.world.dressing?.car(o.id);
    this.add(o, null, plan?.paint ?? null, car, speed);
  }

  /** Only what the bodies really run into in the next moment: who just passes close by hits nothing. */
  private meets(car: Car, solid: RAPIER.Collider | null): boolean {
    if (!solid) return false;
    const v = car.body.linvel();
    const w = solid.parent()!.linvel();
    for (let i = 0; i < car.body.numColliders(); i++) if (willMeet(car.body.collider(i), v, solid, w, MEET)) return true;
    return false;
  }

  /** Before a step: cars in traffic the player's vehicle is about to hit hard come loose. */
  before(car: Car): void {
    const traffic = this.c.traffic();
    if (!traffic) return;
    const [p, v] = [car.position(), car.body.linvel()];
    for (const t of traffic.sim.vehicles) {
      const [dx, dz] = [t.x - p.x, t.z - p.z];
      const d = Math.hypot(dx, dz);
      if (t.loose || t.fallen || t.kind.bicycle || t.kind.length > LONGEST || t.rigid || d > 9 + 2 * MEET * Math.hypot(v.x, v.z) || Math.abs(t.y - (p.y - car.rideHeight)) > 2) continue;
      const [tx, tz] = [-Math.sin(t.heading) * t.v, -Math.cos(t.heading) * t.v];
      const closing = ((v.x - tx) * dx + (v.z - tz) * dz) / (d || 1);
      if (closing < CRASH.pushed.speed || !this.meets(car, traffic.bodies.solid(t))) continue;
      const { width, length, height, back } = t.kind;
      const plan = outlineOf(t.kind.id);
      const o: ObjectCollision = {
        id: `traffic ${t.id}`, model: t.kind.id, x: t.x, y: t.y, z: t.z, rotation: t.heading, knock: 'loose', mass: Math.round(width * length * CRASH.pushed.massPerM2),
        shape: { kind: 'box', half: [width / 2, height / 2, length / 2], centre: [0, height / 2, back], ...(plan && { plan }) },
      };
      t.loose = true;
      t.shock = 0;
      traffic.bodies.drop(t);
      const body = this.c.knocks.release(carBody(o), true);
      body.setLinvel({ x: tx, y: 0, z: tz }, true);
      this.c.note('car', o.mass, closing, car.body.mass());
      this.add(o, t, t.colour, car, closing);
    }
  }

  private add(o: ObjectCollision, vehicle: Vehicle | null, paint: string | null, car: Pick<Car, 'body'>, speed: number): void {
    const s = o.shape;
    const half = s.kind === 'box' ? { x: s.half[0], z: s.half[2] } : { x: 0.9, z: 2.1 };
    const q = { x: 0, y: Math.sin(o.rotation / 2), z: 0, w: Math.cos(o.rotation / 2) };
    const item: Pushed = {
      id: o.id, mass: o.mass, half, mid: s.kind === 'box' ? s.centre[2] : 0, damage: null, vehicle, model: o.model ?? '', paint, view: null,
      pose: { position: { x: o.x, y: o.y, z: o.z }, rotation: q }, noise: vehicle ? 0.1 : CRASH.pushed.alarm, next: vehicle ? CRASH.pushed.hoot : 0.25, horn: hornOfModel(vehicle?.kind.id ?? o.model ?? ''),
    };
    this.list.set(o.id, item);
    this.dent(item, car.body.translation(), strengthOf(0, speed, o.mass, car.body.mass()));
    void this.draw(item);
  }

  /** `place`: where it was hit and which way it was pushed (world), when that is known. */
  private dent(item: Pushed, from: { x: number; z: number }, strength: number, place?: { at: { x: number; z: number }; way: { x: number; z: number } }): void {
    const { position: p, rotation: r } = item.pose;
    const h = 2 * Math.atan2(r.y, r.w);
    const [dx, dz] = [from.x - p.x, from.z - p.z];
    const [x, z] = [dx * Math.cos(h) - dz * Math.sin(h), dx * Math.sin(h) + dz * Math.cos(h) - item.mid];
    const zone = sideTo(x, z, item.half.x, item.half.z);
    const { half } = item;
    const turn = (vx: number, vz: number) => ({ x: vx * Math.cos(h) - vz * Math.sin(h), z: vx * Math.sin(h) + vz * Math.cos(h) });
    let [at, way] = place ? [turn(place.at.x - p.x, place.at.z - p.z), turn(place.way.x, place.way.z)] : [null, null];
    if (!at || !way) {
      // it is only about to be hit: square to that side, where the other one comes nearest
      at = { x: Math.max(-half.x, Math.min(half.x, x)), z: Math.max(-half.z, Math.min(half.z, z)) + item.mid };
      way = { front: { x: 0, z: 1 }, rear: { x: 0, z: -1 }, left: { x: 1, z: 0 }, right: { x: -1, z: 0 } }[zone];
    }
    const blow = { zone, strength, what: 'car', mass: item.mass, at, way, half } as const;
    item.damage = looksAfter(item.damage, hurt(item.damage, { ...blow, mortal: false }), blow);
    this.wrecks.delete(item.id);
    this.wrecks.set(item.id, item.damage);
    if (this.wrecks.size > MOST_WRECKS) this.wrecks.delete(this.wrecks.keys().next().value!);
    if (item.view) this.c.dents.show(item.view.body, item.damage);
  }

  /** What was done to one of the world's cars, once: whoever asks has it now. null = nothing. */
  wreckOf(id: string): Damage | null {
    const d = this.wrecks.get(id) ?? null;
    this.wrecks.delete(id);
    return d;
  }

  /** Taken out of the world: out of the picture at once. */
  gone(id: string): void {
    const view = this.list.get(id)?.view;
    if (view) {
      view.root.removeFromParent();
      this.c.dents.show(view.body, null); // its own dented shapes
      letGo(view.root);
    }
    this.list.delete(id);
  }

  /** Its own model takes the place of the many alike; until that is loaded, or without one, those go on drawing it. */
  private async draw(item: Pushed): Promise<void> {
    const made = shapeOf(item.model); // a moped lies there without its rider
    const file = made ? { near: made.bare ?? made.near } : await this.c.models.vehicleLevels(item.model);
    if (!file || !this.list.has(item.id)) return;
    const root = new THREE.Group();
    const body = file.near.clone(true);
    root.add(body);
    const blink: THREE.MeshStandardMaterial[] = [];
    body.traverse((m) => {
      const mesh = m as THREE.Mesh;
      const material = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (!mesh.isMesh || !material) return;
      const lamp = material.userData.night as string | undefined;
      if (material.name === 'contact_shadow') mesh.visible = false;
      if (!lamp) return;
      const mine = own(material.clone());
      mine.emissiveIntensity = 0;
      mesh.material = mine;
      if (lamp.startsWith('ind_')) blink.push(mine);
    });
    // `paintVehicle` asks only for the body
    if (item.paint) paintVehicle({ root, body: root } as unknown as VehicleModel, item.paint);
    root.traverse((o) => void (((o as THREE.Mesh).material as THREE.Material | undefined)?.userData['ownPaint'] && own((o as THREE.Mesh).material as THREE.Material)));
    item.view = { root, body, blink };
    this.place(item);
    this.c.scene.add(root);
    this.c.dents.show(body, item.damage);
    if (item.vehicle) item.vehicle.hidden = true;
    else this.c.world.dressing?.show(item.id, false);
  }

  /** From `Knocks`: a loose thing moved. True when it is one of these. */
  moved(id: string, pose: Pose): boolean {
    const item = this.list.get(id);
    if (!item) return false;
    item.pose = { position: { ...pose.position }, rotation: { ...pose.rotation } };
    const { x, y, z } = item.pose.position;
    if (item.vehicle) {
      const r = item.pose.rotation;
      Object.assign(item.vehicle, { x, y, z, heading: 2 * Math.atan2(r.y, r.w), tipped: 1 - 2 * (r.x * r.x + r.z * r.z) < 0.7 });
    }
    if (item.view) this.place(item);
    else if (!item.vehicle) this.c.world.dressing?.moveTo(id, item.pose.position, item.pose.rotation);
    return true;
  }

  private place(item: Pushed): void {
    const { position: p, rotation: r } = item.pose;
    item.view!.root.position.set(p.x, p.y + this.c.world.roadLiftAt(p.x, p.z), p.z);
    item.view!.root.quaternion.set(r.x, r.y, r.z, r.w);
  }

  /** Hit again while it lies about. */
  again(at: { x: number; z: number }, strength: number, place?: Parameters<PushedCars['dent']>[3]): void {
    let best: Pushed | null = null;
    let near = 4;
    for (const item of this.list.values()) {
      const d = Math.hypot(item.pose.position.x - at.x, item.pose.position.z - at.z);
      if (d < near) [best, near] = [item, d];
    }
    if (!best) return;
    this.dent(best, at, strength, place);
    if (!best.vehicle) best.noise = CRASH.pushed.alarm;
  }

  update(dt: number, ear: { x: number; z: number }): void {
    const driving = this.c.traffic()?.sim.vehicles;
    for (const item of this.list.values()) {
      if (item.vehicle ? !driving?.includes(item.vehicle) : !this.c.knocks.has(item.id)) {
        // the traffic took it away, out of sight, or its tile went
        if (!item.vehicle) this.wrecks.delete(item.id); // it will stand there again, whole
        this.gone(item.id);
        this.c.knocks.forget(item.id);
        continue;
      }
      if (item.noise <= 0) continue;
      const { x, z } = item.pose.position;
      for (const m of item.view?.blink ?? []) m.emissiveIntensity = item.next > 0.3 || item.vehicle ? 5 : 0;
      if ((item.next -= dt) <= 0) {
        const d = Math.hypot(x - ear.x, z - ear.z);
        if (d < CRASH.pushed.reach) this.c.sound(item.horn, x, z, 0.7 * (1 - d / CRASH.pushed.reach) ** 1.5);
        item.next = 0.6;
        if (item.vehicle) item.noise = 0; // he hoots once and stays where he is, with the lamps on
      }
      if (!item.vehicle) {
        item.noise -= dt;
        if (item.noise <= 0) for (const m of item.view?.blink ?? []) m.emissiveIntensity = 0;
      }
    }
  }
}
