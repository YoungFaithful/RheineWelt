// The parade itself: guards, bands, groups on foot and wagons behind their tractors, one after the other along the way.
// Where each of them is follows from one number, the metres the head has gone.
import * as THREE from 'three';
import { KINDS, type Crowds, type Lot, type Reveller } from '../shared/crowd';
import type { Aim, Move } from '../shared/crowd/moves';
import { Workshop, type Lettering } from '../shared/paint';
import { sculpt } from '../shared/sculpt';
import type { Floor } from './floor';
import { AWAY } from './kerbs';
import type { Route } from './route';
import type { SolidBox } from './solids';
import { buildFloat, buildGuestWagon, buildTractor, DRAWBAR, GUESTS, SEAT, type FloatDef } from './wagon';

export type Unit =
  | { as: 'guard'; colour: 'Red' | 'Blue'; ranks?: number }
  | { as: 'band'; colour: 'Red' | 'Blue'; ranks?: number }
  | { as: 'group'; costumes: string[]; ranks?: number }
  | { as: 'float'; float: string; tractor: [string, string] }
  | Guests<'guests'>
  | Guests<'prince'>;
interface Guests<K> { as: K; text: string; colours: [string, string]; tractor: [string, string] }

/** Movements only the column needs: on they go while they throw and wave. */
export const COLUMN_MOVES: Readonly<Record<string, Move>> = {
  // from the bag before the belly out to the side, from below: the hand stays under the shoulder
  strew: {
    clip: 'walk', seconds: 'clip',
    arms: (aim: Aim, t: number) => {
      const f = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI);
      aim('R_UpperArm', 0.3 + 0.35 * f, -0.9, -0.3);
      aim('R_Forearm', -0.55 + 1.35 * f, -0.15 + 0.4 * f, -0.75);
      aim('L_UpperArm', -0.3, -0.9, -0.3);
      aim('L_Forearm', 0.35, -0.05, -0.9);
    },
  },
  // waving beside the head, the elbow low
  hail: {
    clip: 'walk', seconds: 'clip',
    arms: (aim: Aim, t: number) => {
      aim('R_UpperArm', 0.72, -0.55, -0.35);
      aim('R_Forearm', 0.02 + 0.32 * Math.sin(t * 2 * Math.PI), 1, -0.22);
    },
  },
};

/** Metres between two units. */
const GAP = 5;
/** Nose of the tractor before its rear axle. */
const NOSE = 2.45;
/** Farther from the viewer than this nothing of the column is moved or drawn. */
const FAR = 190;
/** Farther from the player than this a wagon is not solid, and nobody throws. */
const NEAR = 45;
const TALL = { tractor: 1.5, float: 3.2, guests: 2.9 } as const;

interface Cart {
  id: number;
  mesh: THREE.Mesh;
  /** Metres behind the head, and from its middle to where it follows the way. */
  back: number;
  axle: number;
  half: { width: number; length: number };
  height: number;
  /** Where it is now. */
  at: { x: number; y: number; z: number; heading: number; pitch: number };
  shown: boolean;
}
interface Marcher { i: number; move: string; back: number; side: number; stride: number }
interface Rider { i: number; cart: Cart; x: number; y: number; z: number; turn: number }
/** Somebody with a bag of sweets; `high` = his hand over his feet. */
interface Thrower { i: number; afoot: boolean; high: number; wait: number }

export type Toss = (x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;

const wagonOf = (u: Unit, floats: readonly FloatDef[]): { length: number; width: number } => {
  if (u.as !== 'float') return GUESTS;
  const d = floats.find((f) => f.id === u.float);
  if (!d) throw new Error(`parade: no float "${u.float}"`);
  return d.wagon;
};
/** Metres of one unit, and of the whole column. */
const long = (u: Unit, floats: readonly FloatDef[]): number => ('tractor' in u ? NOSE + DRAWBAR + wagonOf(u, floats).length : (u.ranks ?? 4) * 1.4);
export const lengthOf = (units: readonly Unit[], floats: readonly FloatDef[]): number => units.reduce((sum, u) => sum + long(u, floats) + GAP, 0);

/** Made in steps, a unit at a time (`build`), so that no picture has to wait for all of it. */
export class Parade {
  readonly group = new THREE.Group();
  length = 0;
  /** Where the bands near the viewer are: a sound can follow them. */
  readonly music: { x: number; y: number; z: number }[] = [];
  private carts: Cart[] = [];
  private people: Reveller[] = [];
  private marchers: Marcher[] = [];
  private riders: Rider[] = [];
  private throwers: Thrower[] = [];
  private bands: number[] = [];
  private lot: Lot | null = null;
  private todo: Unit[];
  /** The same tractor or wagon twice is drawn from the same shape. */
  private shapes = new Map<string, THREE.BufferGeometry>();

  constructor(units: readonly Unit[], private floats: readonly FloatDef[], private c: { route: Route; floor: Floor; crowds: Crowds; letters: Lettering; paint: THREE.Material; random: () => number; fine?: boolean }) {
    this.group.name = 'parade';
    this.todo = [...units];
    this.length = lengthOf(units, floats);
  }

  get ready(): boolean {
    return this.lot !== null;
  }

  /** One more unit; false = all of them are there. */
  build(): boolean {
    const u = this.todo.shift();
    if (u) {
      this.unit(u, this.built);
      this.built += long(u, this.floats) + GAP;
      return true;
    }
    if (!this.lot) {
      this.lot = this.c.crowds.lot('column', this.people);
      this.group.add(this.lot.root);
      return true;
    }
    return false;
  }
  /** Metres of the column that are there. */
  private built = 0;

  private somebody(costume: string, move: string, chance = this.c.random()): number {
    const { random } = this.c;
    return this.people.push({ x: 0, y: AWAY, z: 0, heading: 0, kind: KINDS[Math.floor(random() * KINDS.length)]!, costume, move, size: 0.95 + random() * 0.09, chance }) - 1;
  }

  /** On foot, `back` metres behind the head. */
  private walks(back: number, side: number, costume: string, move: string, chance?: number): void {
    const i = this.somebody(costume, move, chance);
    const p = this.people[i]!;
    // the way walked sets the step; colours were picked by the chance he was made with
    p.pace = 0;
    this.marchers.push({ i, move, back, side, stride: this.c.crowds.stride(p.kind, move) * (p.size ?? 1) });
    if (move === 'strew') this.throwers.push({ i, afoot: true, high: 1.2, wait: this.c.random() * 3 });
  }

  private cart(shape: string, back: number, axle: number, half: Cart['half'], height: number, make: (w: Workshop) => void): Cart {
    let g = this.shapes.get(shape);
    if (!g) {
      const w = new Workshop(this.c.letters);
      make(w);
      this.shapes.set(shape, (g = w.mesh(this.c.paint, shape).geometry));
    }
    const mesh = new THREE.Mesh(g, this.c.paint);
    mesh.name = shape;
    mesh.userData.shadow = 'both';
    mesh.rotation.order = 'YXZ';
    mesh.visible = false;
    this.group.add(mesh);
    const cart: Cart = { id: this.carts.length, mesh, back, axle, half, height, at: { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }, shown: false };
    this.carts.push(cart);
    return cart;
  }

  private rides(cart: Cart, x: number, y: number, z: number, turn: number, costume: string, move: string, throws = false): void {
    const i = this.somebody(costume, move);
    this.riders.push({ i, cart, x, y, z, turn });
    if (throws) this.throwers.push({ i, afoot: false, high: 1.9, wait: this.c.random() * 4 });
  }

  private unit(u: Unit, back: number): void {
    const { random } = this.c;
    if (u.as === 'guard' || u.as === 'band' || u.as === 'group') {
      const ranks = u.ranks ?? 4;
      if (u.as === 'band') this.bands.push(back + ranks * 0.7);
      for (let r = 0; r < ranks; r++) for (let f = 0; f < 4; f++) {
        const at = back + r * 1.4 + (u.as === 'group' ? random() * 0.5 : 0);
        const side = (f - 1.5) * 1.0 + (u.as === 'group' ? (random() - 0.5) * 0.4 : 0);
        if (u.as === 'guard') this.walks(at, side, `guard${u.colour}`, 'march');
        else if (u.as === 'band') this.walks(at, side, (r % 3 === 1 ? 'drummer' : 'horn') + u.colour, r % 3 === 1 ? 'drum' : 'horn');
        else this.walks(at, side, u.costumes[Math.floor(random() * u.costumes.length)]!, f === 3 && r % 2 ? 'strew' : random() < 0.4 ? 'hail' : 'walk');
      }
      return;
    }
    const [paint, rim] = u.tractor;
    const axle = back + NOSE;
    const pull = this.cart(`tractor ${paint} ${rim}`, axle, 0.9, { width: 0.95, length: 1.75 }, TALL.tractor, (w) => buildTractor(w, paint, rim));
    this.rides(pull, 0, SEAT.y, SEAT.z, 0, 'clown', 'sit');
    const { length, width } = wagonOf(u, this.floats);
    const middle = axle + DRAWBAR + length / 2;
    if (u.as === 'float') {
      const def = this.floats.find((f) => f.id === u.float)!;
      this.cart(`float ${def.id}`, middle, length / 3, { width: width / 2, length: length / 2 }, TALL.float, (w) => buildFloat(w, def, sculpt(def, this.c.fine ? 0.045 : 0.06)));
    } else {
      const wagon = this.cart(`guests ${u.text}`, middle, length / 3, { width: width / 2, length: length / 2 }, TALL.guests, (w) => buildGuestWagon(w, u.text, ...u.colours));
      const prince = u.as === 'prince';
      for (let i = 0; i < 16; i++) {
        const side = i % 2 ? 1 : -1;
        const throws = i % 3 !== 0;
        this.rides(wagon, side * (width / 2 - 0.42), GUESTS.deck, -1.6 + Math.floor(i / 2) * 0.68, (-side * Math.PI) / 2 + (random() - 0.5) * 0.7, prince ? (i % 3 ? 'corps' : 'society') : i % 4 ? 'society' : 'guest', throws ? 'throw' : 'wave', throws);
      }
      // the prince and his lady stand above all others
      if (prince) for (const k of [-1, 1]) {
        this.rides(wagon, k * 0.4, GUESTS.deck + 0.75, 0.4, 0, k < 0 ? 'king' : 'princess', 'wave');
        this.people[this.people.length - 1]!.star = true;
      }
    }
    // beside the wheels: stewards, so that nobody gets under them
    for (const z of [-length * 0.3, length * 0.3]) for (const side of [-1, 1]) this.walks(middle + z, side * (width / 2 + 0.6), 'steward', 'walk');
  }

  /** While the column waits people stand at ease. */
  rest(yes: boolean): void {
    if (yes === this.rests) return;
    this.rests = yes;
    for (const w of this.marchers) Object.assign(this.people[w.i]!, yes ? { move: w.i % 5 ? 'idle' : 'wave', pace: 0.9 } : { move: w.move, pace: 0 });
  }
  private rests = false;

  /** Puts everybody where he is when the head has gone `head` metres. `eye` = the viewer. */
  place(head: number, eye: { x: number; z: number }): void {
    if (!this.lot) return;
    const { route, floor } = this.c;
    const there = (m: number): boolean => m > 0 && m < route.length;
    for (const c of this.carts) {
      const m = head - c.back;
      const [f, r] = [route.at(m + c.axle), route.at(m - c.axle)];
      const [x, z] = [(f.x + r.x) / 2, (f.z + r.z) / 2];
      c.shown = there(m) && Math.hypot(x - eye.x, z - eye.z) < FAR;
      c.mesh.visible = c.shown;
      if (!c.shown) continue;
      const [fy, ry] = [floor.at(m + c.axle), floor.at(m - c.axle)];
      const pitch = Math.atan2(fy - ry, Math.hypot(f.x - r.x, f.z - r.z));
      c.at = { x, y: (fy + ry) / 2, z, heading: Math.atan2(-(f.x - r.x), -(f.z - r.z)), pitch };
      c.mesh.position.set(x, c.at.y, z);
      c.mesh.rotation.set(pitch, c.at.heading, 0);
    }
    for (const w of this.marchers) {
      const p = this.people[w.i]!;
      const m = head - w.back;
      const at = route.at(m, w.side);
      if (!there(m) || Math.hypot(at.x - eye.x, at.z - eye.z) > FAR) p.y = AWAY;
      else {
        p.y = floor.at(m, w.side);
        if (!this.rests) p.chance = (((m / w.stride) % 1) + 1 + (w.i % 7) * 0.004) % 1;
      }
      [p.x, p.z, p.heading] = [at.x, at.z, at.heading];
    }
    for (const o of this.riders) {
      const p = this.people[o.i]!;
      const { at, shown } = o.cart;
      const [c, s] = [Math.cos(at.heading), Math.sin(at.heading)];
      [p.x, p.z] = [at.x + o.x * c + o.z * s, at.z - o.x * s + o.z * c];
      p.y = shown ? at.y + o.y - o.z * Math.sin(at.pitch) : AWAY;
      p.heading = at.heading + o.turn;
    }
    this.lot.moved();
    this.music.length = 0;
    for (const b of this.bands) {
      const m = head - b;
      const at = route.at(m);
      if (there(m) && Math.hypot(at.x - eye.x, at.z - eye.z) < FAR) this.music.push({ x: at.x, y: floor.at(m) + 1.5, z: at.z });
    }
  }

  /** The wagons near the player, as boxes. */
  solids(at: { x: number; z: number }): SolidBox[] {
    return this.carts.filter((c) => c.shown && Math.hypot(c.at.x - at.x, c.at.z - at.z) < NEAR).map((c) => ({ id: c.id, x: c.at.x, y: c.at.y, z: c.at.z, heading: c.at.heading, halfWidth: c.half.width, halfLength: c.half.length, height: c.height }));
  }

  /** Whoever has sweets and is near throws a handful now and then. */
  strew(dt: number, at: { x: number; z: number }, toss: Toss): void {
    const { random } = this.c;
    for (const t of this.throwers) {
      const p = this.people[t.i]!;
      if (p.y === AWAY || Math.hypot(p.x - at.x, p.z - at.z) > NEAR) continue;
      if ((t.wait -= dt) > 0) continue;
      t.wait = 2.2 + random() * 3.4;
      const heading = p.heading;
      // whoever stands on a wagon looks to his side already; on foot he throws to his right
      const away = t.afoot ? { x: Math.cos(heading), z: -Math.sin(heading) } : { x: -Math.sin(heading), z: -Math.cos(heading) };
      const n = 3 + Math.floor(random() * 4);
      for (let i = 0; i < n; i++) {
        const v = 1.6 + random() * 3;
        const across = (random() - 0.5) * 2.4;
        toss(p.x + away.x * 0.4, p.y + t.high, p.z + away.z * 0.4, away.x * v - away.z * across, 2.6 + random() * 2.2, away.z * v + away.x * across);
      }
    }
  }

  /** For tests: carts and people that are drawn now. */
  count(): { units: number; carts: number; people: number } {
    return { units: this.carts.length, carts: this.carts.filter((c) => c.shown).length, people: this.people.filter((p) => p.y !== AWAY).length };
  }

  clear(): void {
    this.lot?.drop();
    this.group.removeFromParent();
    for (const g of this.shapes.values()) g.dispose();
  }
}
