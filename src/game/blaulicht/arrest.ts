// Being arrested (switch `arrest`): out of the car, hands on the roof, an officer behind him, a talk, off to the patrol
// car, and black. It only plays the scene; what it costs and where he comes out again is the session's (session.ts).
import * as THREE from 'three';
import { apart, headingTo, type Pose, type XZ } from '../../core/coords';
import type { PlayerApi, Staged, Vec3, WorldApi } from '../../core/types';
import { kindOf } from '../../vehicles/kinds';
import { handsTo } from '../../vehicles/rider';
import type { Unit } from './crew';

export const ARREST = {
  /** Seconds between the order and getting out. */
  order: 1.3,
  /** m/s of the officer coming up, and of the two walking off. */
  come: 2.2, lead: 1.25,
  /** Seconds they walk before the picture goes black, at the most. */
  walk: 4.2,
  /** Seconds of black. */
  black: 2.6,
  /** Metres to a patrol car they still walk to. */
  car: 40,
} as const;

export interface Station extends XZ {
  id: string;
  name: string;
  /** Compass degrees one looks when one comes out. */
  facing: number;
}
export const nearestStation = (all: readonly Station[], at: XZ): Station => all.reduce((a, b) => (apart(b, at) < apart(a, at) ? b : a));

/** Where he stands beside the car, facing it: `side` −1 = its left. */
export function besideCar(car: Pose, half: number, side: -1 | 1): Pose {
  const [s, c] = [Math.sin(car.heading), Math.cos(car.heading)];
  const x = side * (half + 0.42);
  return { x: car.x + c * x + s * -0.1, z: car.z - s * x + c * -0.1, heading: car.heading + (side * Math.PI) / 2 };
}

type Phase = 'order' | 'hands' | 'talk' | 'lead' | 'black' | 'over';

export interface Scene {
  player: PlayerApi;
  world: Pick<WorldApi, 'standAt'>;
  units: readonly Unit[];
  /** Opens the officer's talk; calls back when it is over. */
  talk(done: () => void): void;
  /** The picture goes black, or comes back. */
  black(on: boolean): void;
  /** While it is black: he pays, the car goes, he is put before the station. */
  settle(): void;
  say(text: string, seconds: number): void;
}

export class Arrest {
  phase: Phase = 'order';
  /** The officer who does it, one more of the units to draw. */
  readonly officer: Unit;
  private t = 0;
  private me: Staged;
  private car: { height: number; half: number; at: Pose } | null = null;
  private goal: XZ | null = null;

  constructor(private c: Scene) {
    const { player, units } = c;
    const p = player.getPosition();
    const near = [...units].filter((u) => u.kind !== 'sky' && u.kind !== 'bike').sort((a, b) => apart(a, p) - apart(b, p))[0];
    // out of the nearest car on its left, or the officer who stands there already
    const from = near ? { x: near.x - (near.kind === 'foot' ? 0 : Math.cos(near.heading) * 1.4), y: near.y, z: near.z + (near.kind === 'foot' ? 0 : Math.sin(near.heading) * 1.4) } : { x: p.x + 4, y: p.y, z: p.z };
    if (apart(from, p) > 14) Object.assign(from, { x: p.x + ((from.x - p.x) / apart(from, p)) * 14, z: p.z + ((from.z - p.z) / apart(from, p)) * 14, y: p.y });
    this.officer = { id: 'arrest', kind: 'foot', ...from, heading: headingTo(from, p), speed: 0, steer: 0, rolled: 0, sees: true, blue: false, look: near?.look ?? 'older' };
    this.me = { ...p, heading: player.getHeading(), speed: 0 };
    player.setInputMode('arcade');
    c.say(player.mode === 'car' ? '„Motor aus! Aussteigen! Hände aufs Dach!“' : '„Stehen bleiben! Hände hoch, dass ich sie sehe!“', 3.5);
  }

  private stand(at: Pose, speed: number, pose?: Staged['pose']): void {
    this.me = { x: at.x, y: this.c.world.standAt(at.x, at.z) ?? this.me.y, z: at.z, heading: at.heading, speed, ...(pose && { pose }) };
    // on a bridge the ground is far below: his own height counts there
    const own = this.c.player.getPosition().y;
    if (Math.abs(this.me.y - own) > 1.5) this.me.y = own;
    this.c.player.stage?.(this.me);
  }

  private getOut(): void {
    const { player } = this.c;
    if (player.mode === 'car') {
      const [at, heading] = [player.getPosition(), player.getHeading()];
      const kind = kindOf(player.drawn().kind);
      const half = kind.profile.frame?.half.x ?? 0.9;
      if (!player.exitVehicle()) return; // walls on both sides: then it goes on where he sits
      const out = player.getPosition();
      const side = (out.x - at.x) * Math.cos(heading) - (out.z - at.z) * Math.sin(heading) < 0 ? -1 : 1;
      const roof = (kind.group === 'car' || kind.group === 'heavy') && kind.height > 1;
      if (roof) this.car = { height: Math.min(kind.height, 1.55), half, at: { x: at.x, z: at.z, heading } };
      this.stand(this.car ? besideCar(this.car.at, half, side) : { x: out.x, z: out.z, heading: player.getHeading() }, 0, this.car ? this.onRoof : this.up);
    } else this.stand({ ...player.getPosition(), heading: player.getHeading() }, 0, this.up);
    this.look();
  }

  /** Points in his own axes, x to the right, z backwards, as places in the world. */
  private at = (x: number, y: number, z: number): THREE.Vector3 => {
    const [s, c] = [Math.sin(this.me.heading), Math.cos(this.me.heading)];
    return new THREE.Vector3(this.me.x + c * x + s * z, this.me.y + y, this.me.z - s * x + c * z);
  };
  private onRoof = (root: THREE.Object3D): void => void handsTo(root, this.at(-0.3, this.car!.height + 0.03, -0.62), this.at(0.3, this.car!.height + 0.03, -0.62), 0.3);
  private up = (root: THREE.Object3D): void => void handsTo(root, this.at(-0.36, 1.86, -0.12), this.at(0.36, 1.86, -0.12));
  private behind = (root: THREE.Object3D): void => void handsTo(root, this.at(-0.05, 0.98, 0.17), this.at(0.05, 0.98, 0.17), 0.12);

  /** A still camera beside the two, where nothing is in the way. */
  private look(): void {
    const { player } = this.c;
    const eye = { x: this.me.x, y: this.me.y + 1.2, z: this.me.z };
    for (const [round, far] of [[2.35, 4.6], [-2.35, 4.6], [2.7, 3], [-2.7, 3], [Math.PI, 3.4]] as const) {
      const h = this.me.heading + round;
      const at = { x: eye.x - Math.sin(h) * far, y: eye.y + 0.75, z: eye.z - Math.cos(h) * far };
      if (!player.body.sees(eye, at)) continue;
      const to = headingTo(at, eye);
      return player.setCamera({ ...at, heading: to, pitch: -Math.atan2(at.y - eye.y, far), fov: 52 });
    }
  }

  /** The officer walks towards a place; true when he is there. */
  private walk(dt: number, to: XZ, speed: number): boolean {
    const o = this.officer;
    const d = apart(o, to);
    const step = Math.min(d, speed * dt);
    if (d > 0.02) {
      o.heading = headingTo(o, to);
      o.x += ((to.x - o.x) / d) * step;
      o.z += ((to.z - o.z) / d) * step;
    }
    const ground = this.c.world.standAt(o.x, o.z);
    if (ground !== null && Math.abs(ground - this.me.y) < 1.5) o.y = ground;
    const there = d - step < 0.05;
    o.speed = there ? 0 : speed;
    return there;
  }

  private next(phase: Phase): void {
    this.phase = phase;
    this.t = 0;
  }

  update(dt: number): void {
    this.t += dt;
    const { player } = this.c;
    if (this.phase === 'order') {
      this.walk(dt, this.t < 0.5 ? this.officer : player.getPosition(), ARREST.come);
      if (apart(this.officer, player.getPosition()) < 2.6) this.officer.speed = 0;
      if (this.t < ARREST.order) return;
      this.getOut();
      this.next('hands');
    } else if (this.phase === 'hands') {
      const back = this.at(0.12, 0, 0.72);
      // round the car, not through it: first to a point well behind him
      const wide = this.at(0.12, 0, 2);
      const across = apart(this.officer, wide) > 0.3 && !this.goal;
      if (across) this.walk(dt, wide, ARREST.come);
      else this.goal ??= { x: back.x, z: back.z };
      if (this.t < 7 && (across || !this.walk(dt, this.goal!, 1.3))) return;
      Object.assign(this.officer, { x: back.x, z: back.z, heading: this.me.heading, speed: 0, reach: this.at(0.08, 1.35, 0.14) });
      this.next('talk');
      this.c.talk(() => this.leadOff());
    } else if (this.phase === 'lead') {
      const d = apart(this.me, this.goal!);
      if (d < 1.2 || this.t > ARREST.walk) {
        this.officer.speed = 0;
        this.c.black(true);
        return this.next('black');
      }
      const heading = headingTo(this.me, this.goal!);
      const step = ARREST.lead * dt;
      this.stand({ x: this.me.x - Math.sin(heading) * step, z: this.me.z - Math.cos(heading) * step, heading }, ARREST.lead, this.behind);
      const at = this.at(0.32, 0, 0.42);
      Object.assign(this.officer, { x: at.x, y: this.me.y, z: at.z, heading, speed: ARREST.lead, reach: this.at(0.17, 1.2, 0.05) });
    } else if (this.phase === 'black') {
      if (this.t > 0.6 && this.t - dt <= 0.6) {
        player.stage?.(null);
        player.setCamera(null);
        this.c.settle();
      }
      if (this.t < ARREST.black) return;
      player.setInputMode('normal');
      this.c.black(false);
      this.next('over');
    }
  }

  /** Something else takes the player: everything back at once. */
  abort(): void {
    const { player } = this.c;
    player.stage?.(null);
    player.setCamera(null);
    player.setInputMode('normal');
    this.c.black(false);
    this.phase = 'over';
  }

  private leadOff(): void {
    const free = (to: Vec3): boolean => this.c.player.body.walks({ x: this.me.x, y: this.me.y + 0.9, z: this.me.z }, { x: to.x, y: this.me.y + 0.9, z: to.z });
    const car = this.c.units.filter((u) => u.kind === 'car' && apart(u, this.me) < ARREST.car).sort((a, b) => apart(a, this.me) - apart(b, this.me))[0];
    // to the rear door on the near side; without a car in reach a few steps back the way the officer came
    const doors = car ? [-1, 1].map((s) => ({ x: car.x + Math.cos(car.heading) * s * 1.5 + Math.sin(car.heading) * 0.6, z: car.z - Math.sin(car.heading) * s * 1.5 + Math.cos(car.heading) * 0.6 })).sort((a, b) => apart(a, this.me) - apart(b, this.me)) : [];
    const away = this.at(0, 0, 6);
    this.goal = doors.find((d) => free({ ...d, y: this.me.y })) ?? { x: away.x, z: away.z };
    this.next('lead');
  }
}
