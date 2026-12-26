// The breweries, serving windows and pub lanes of the town (switch `pubs`, docs/dev/pubs.md). What stands before the houses
// is built when the player comes near and thrown away when he leaves. At each brewery he can order from a card of four;
// what follows is in rules.ts. On the evening of the round (evening.ts) he can try all of them against the clock.
import * as THREE from 'three';
import type { Events } from '../../../core/events';
import type { Models } from '../../../core/models';
import type { SaveService } from '../../../core/save';
import type { Vec3 } from '../../../core/types';
import type { Player } from '../../../player/player';
import { lampLightMaterial } from '../../../world/dressing/materials';
import { LAYER_DETAIL, type Quality } from '../../../world/look';
import { geometryOf } from '../../../world/meshes';
import { dark, seedOf, warmUp } from '../../../world/night/dark';
import { lampHeads, onlyWhenDark } from '../../../world/night/glow';
import type { World } from '../../../world/world';
import type { Calendar } from '../../calendar';
import type { MenuSpec } from '../../menu';
import { Bubble } from '../../street/streich/view';
import { buildBrewery, buildHatch, buildLane, buildSmall, buildStart, SMALL, SMALL_WIDE, type Built } from './build';
import type { Lot, MarketPeople } from '../../../world/market/people';
import { evening } from './evening';
import { dressCrowd, drinkers, strollers, type Spot } from './folk';
import { glassShape, Legs, Patron, starSprites } from './figures';
import { pubMaterial } from './look';
import { alongLine, drinkOf, extentOf, frameOf, nameOf, PLACES, pointAt, solidsOf, TABLE, thingsOf, type Brewery, type Frame, type Hatch } from './plan';
import { PubPlate } from './plate';
import { answerTo, CHASE, chaseEnds, crowdAt, drift, DRINKS, isOpen, PUB, Round, sway, Tally, type Drink } from './rules';

export interface PubContext {
  scene: THREE.Scene;
  camera: THREE.Camera;
  events: Events;
  world: World;
  player: Player;
  models: Models;
  save: SaveService;
  root: HTMLElement;
  quality(): Quality;
  /** The town's clock, or null without one. */
  date(): { year: number; month: number; day: number; hour: number; minute: number } | null;
  calendar(): Calendar | null;
  openList(spec: MenuSpec): boolean;
  closeList(): void;
  pay(cents: number, label: string): void;
  tellMarks(): void;
  /** The one crowd of the game (src/world/market/people/). */
  people: Promise<MarketPeople>;
}

/** Metres from the edge of a place at which it comes and goes; the people come later. */
const COMES = 200;
const GOES = 245;
const PEOPLE = 70;
const SMALL_PEOPLE = 48;
/** How the waiter walks along the wall, metres before it. */
const WALK = 1.35;
const LABELS: Record<Drink, string> = { alt: 'Altbier', wasser: 'Wasser', limo: 'Limo', koelsch: 'Kölsch' };
/** Guests before a small pub; share of a brewery's. */
const GUESTS: Record<Quality, number> = { low: 5, medium: 9, high: 16 };
/** So many of a brewery's guests are figures of their own, who laugh and point; the others belong to the crowd. */
const FIGURES: Record<Quality, number> = { low: 3, medium: 5, high: 7 };
const SHARE: Record<Quality, number> = { low: 0.25, medium: 0.55, high: 1 };
const FACES = ['man_jacket', 'woman_coat', 'man_denim', 'man_senior', 'woman_leather', 'man_office', 'woman_blazer'];
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

interface Standing {
  root: THREE.Group;
  body: THREE.Mesh;
  /** Only in the dark. */
  lights: THREE.Object3D[];
  tables: Map<string, Built['tables'][number]>;
  origin: Vec3;
  rest: { p: Float32Array; n: Int8Array };
}
interface Place {
  id: string;
  x: number;
  z: number;
  r: number;
  here: Standing | null;
  build(origin: Vec3): Built;
  brewery?: Brewery;
  /** A small pub in a lane: its front, once its wall was found. */
  small?: { front: [number, number, number, number] | null };
}

type Doing = 'rounds' | 'comes' | 'waits' | 'fetches' | 'brings' | 'angry' | 'chases' | 'grabs' | 'home';
/** One brewery while the player is near: its waiter and its guests. */
interface House {
  b: Brewery;
  f: Frame;
  waiter: Patron;
  legs: Legs | null;
  doing: Doing;
  t: number;
  /** Where he is along the wall, and where he goes. */
  u: number;
  to: number;
  guests: Patron[];
  lot: Lot | null;
  /** His colleagues, who pass outside the tables with full trays: where along the front, where to, how long they still stand. */
  others: { who: Patron; u: number; to: number; rest: number }[];
}

export class Pubs {
  readonly group = new THREE.Group();
  private places: Place[];
  private houses = new Map<string, House>();
  private material: THREE.MeshStandardMaterial;
  private light: THREE.Material;
  private halo: THREE.PointsMaterial | null = null;
  private tally = new Tally();
  readonly round = new Round(PLACES.breweries.map((b) => b.id), PLACES.round.seconds);
  private plate: PubPlate;
  private bubbles: { bubble: Bubble; of: Patron | null }[] = [];
  private said = 0;
  private note = { text: '', tone: 'wait' as 'wait' | 'good' | 'bad', left: 0 };
  /** Glasses that are still felt, and seconds of it. */
  private merry = { glasses: 0, left: 0, t: 0 };
  /** The glass on the player's table, and seconds until it is empty. */
  private glass: THREE.Mesh;
  private drinking = 0;
  private stars: THREE.Sprite[] = [];
  private dizzy = 0;
  private balance = 0;
  private view = 0;
  private listed: House | null = null;
  private knocked = 0;

  constructor(private c: PubContext) {
    this.group.name = 'pubs';
    this.material = pubMaterial(c.world.night, 4);
    this.light = lampLightMaterial(c.world.night);
    (this.light as THREE.MeshBasicMaterial).color.setRGB(2.5, 1.05, 0.24); // many lanterns side by side: the paving itself turns warm
    const at = c.world.standAt;
    this.places = [
      ...PLACES.breweries.map((b, i): Place => ({ id: b.id, ...extentOf(b), here: null, brewery: b, build: (o) => buildBrewery(b, i, o, at) })),
      ...PLACES.hatches.map((h, i): Place => ({ id: h.id, ...this.spotOf(h), r: 3, here: null, build: (o) => buildHatch(h, i, o, at) })),
      { id: 'round start', x: PLACES.round.start[0], z: PLACES.round.start[1], r: 2, here: null, build: (o) => buildStart(o, at) },
      ...PLACES.lanes.filter((l) => l.chains).flatMap((l) => alongLine(l.line, l.chains).map((p, i): Place => ({
        id: `${l.id} ${i}`, x: p.x, z: p.z, r: 8, here: null,
        build: (o) => buildLane({ ...l, line: [p.x - p.dx, p.z - p.dz, p.x + p.dx, p.z + p.dz], chains: 2 }, o, at, (x, z, dx, dz) => this.wallAt(x, z, dx, dz, 4.4)),
      }))),
      ...PLACES.lanes.flatMap((l) => l.pubs.map(([s, side, word], i) => this.smallPlace(`${l.id} pub ${i}`, pointAt(l.line, s), side, word))),
    ];
    // one tiny piece, drawn once, so that the shader is there before the first house
    const first = warmUp(new THREE.Mesh(glassShape(), this.material));
    this.group.add(first);
    this.glass = new THREE.Mesh(glassShape(), this.material);
    this.glass.visible = false;
    this.glass.userData.shadow = 'both';
    this.group.add(this.glass);
    c.scene.add(this.group);
    this.plate = new PubPlate(c.root);
    void c.people.then((p) => (dressCrowd(p), (this.people = p)));
    c.events.on('money.changed', ({ balance }) => void (this.balance = balance));
    c.events.on('player.moved', (p) => void (this.view = p.view));
    c.events.on('game.start', () => {
      this.tally.restore(c.save.get('pubs'));
      this.round.stop();
      this.merry = { glasses: 0, left: 0, t: 0 };
    });
  }

  private spotOf(h: Hatch): { x: number; z: number } {
    return frameOf(h.front).at(h.at, 0.9);
  }
  private hour(): number {
    const d = this.c.date();
    return d ? d.hour + d.minute / 60 : dark.value > 0.5 ? 21 : 15;
  }
  private day(): string {
    const d = this.c.date();
    return d ? `${d.year}-${d.month}-${d.day}` : '';
  }
  /** A small pub beside a lane. Its front follows the wall that is there; without a straight wall nothing is built. */
  private smallPlace(id: string, p: ReturnType<typeof pointAt>, side: 1 | -1, word: number): Place {
    const [nx, nz] = [p.dz * side, -p.dx * side]; // towards the wall
    const place: Place = {
      id, x: p.x, z: p.z, r: 7, here: null, small: { front: null },
      build: (o) => {
        const ends = [-1, 1].map((k) => {
          const [x, z] = [p.x + (p.dx * k * SMALL_WIDE) / 2, p.z + (p.dz * k * SMALL_WIDE) / 2];
          const d = this.wallAt(x, z, nx, nz, 3.9);
          return d === null ? null : { x: x + nx * d, z: z + nz * d, d };
        });
        const [a, b] = side === 1 ? [ends[0], ends[1]] : [ends[1], ends[0]];
        if (!a || !b || Math.abs(a.d - b.d) > 0.7 || Math.min(a.d, b.d) < 2.4) return buildLane({ id, line: [], chains: 0, pubs: [] }, o, this.c.world.standAt, () => null);
        place.small!.front = [a.x, a.z, b.x, b.z];
        return buildSmall(place.small!.front, word, o, this.c.world.standAt);
      },
    };
    return place;
  }
  /** Metres to the wall on this side, `up` metres above the ground; null = none near. */
  private wallAt(x: number, z: number, dx: number, dz: number, up: number): number | null {
    const y = (this.c.world.standAt(x, z) ?? 0) + up;
    const free = (d: number): boolean => this.c.player.body.sees({ x, y, z }, { x: x + dx * d, y, z: z + dz * d });
    if (free(9)) return null;
    let [near, far] = [0, 9];
    for (let i = 0; i < 9; i++) {
      const mid = (near + far) / 2;
      if (free(mid)) near = mid;
      else far = mid;
    }
    return near > 1.2 ? near : null;
  }

  // ---------------------------------------------------------------- what stands there
  private raise(p: Place): void {
    const { world, player } = this.c;
    const origin = { x: p.x, y: world.standAt(p.x, p.z) ?? 0, z: p.z };
    const built = p.build(origin);
    const root = new THREE.Group();
    root.name = `pub ${p.id}`;
    root.position.set(origin.x, origin.y, origin.z);
    const body = new THREE.Mesh(built.body, this.material);
    body.userData.shadow = 'both';
    body.layers.set(LAYER_DETAIL);
    if (built.tables.length) body.geometry.boundingSphere!.radius += 12; // a fallen table may lie a little outside
    root.add(body);
    const n = built.halos.length / 3;
    const heads = lampHeads(built.halos, Array<boolean>(n).fill(true), Array.from({ length: n }, (_, i) => 0.2 + 0.4 * seedOf(i)));
    if (!this.halo) {
      this.halo = (heads.material as THREE.PointsMaterial).clone();
      onlyWhenDark(this.halo);
      this.halo.size = 0.5;
      this.halo.color.setScalar(0.4);
    }
    heads.material = this.halo;
    const pools = new THREE.Mesh(this.pools(built.pools, origin), this.light);
    pools.userData.shadow = 'none';
    root.add(heads, pools);
    root.updateMatrixWorld(true);
    this.group.add(root);
    if (p.brewery) {
      player.physics.addObstacles(root.name, solidsOf(p.brewery, world.standAt));
      player.physics.openTile(root.name);
      player.physics.addThings(root.name, thingsOf(p.brewery, world.standAt));
    }
    if (p.small?.front) {
      const f = frameOf(p.small.front);
      player.physics.addObstacles(root.name, SMALL.map(([u, o]) => {
        const q = f.at(u, o);
        const y = world.standAt(q.x, q.z) ?? 0;
        return { ...q, y0: y - 0.4, y1: y + TABLE.height, hx: 0.45, hz: 0.25, rotation: f.heading };
      }));
    }
    const a = built.body.getAttribute('position').array as Float32Array;
    const b = built.body.getAttribute('normal').array as Int8Array;
    p.here = { root, body, lights: [heads, pools], origin, tables: new Map(built.tables.map((t) => [t.id, t])), rest: { p: a.slice(), n: Int8Array.from(b) } };
  }

  private strike(p: Place): void {
    const { physics } = this.c.player;
    const { root } = p.here!;
    this.group.remove(root);
    root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    if (p.brewery || p.small) physics.addObstacles(root.name, []);
    if (p.brewery) {
      physics.discard(physics.detachTile(root.name));
    }
    p.here = null;
  }

  /** Warm light on the paving, following the ground. */
  private pools(list: Built['pools'], origin: Vec3): THREE.BufferGeometry {
    const [RINGS, STEPS] = [4, 14];
    const [p, fall, index]: [number[], number[], number[]] = [[], [], []];
    for (const c of list) {
      const base = fall.length;
      for (let r = 0; r <= RINGS; r++) for (let q = 0; q < STEPS; q++) {
        const [t, d] = [(q / STEPS) * 2 * Math.PI, (c.r * r) / RINGS];
        const [x, z] = [c.x + Math.cos(t) * d, c.z + Math.sin(t) * d];
        p.push(x - origin.x, (this.c.world.standAt(x, z) ?? origin.y) + 0.045 - origin.y, z - origin.z);
        fall.push(Math.min(1, (1 - r / RINGS) * 1.2));
        if (r === RINGS) continue;
        const [a, b] = [base + r * STEPS + q, base + r * STEPS + ((q + 1) % STEPS)];
        index.push(a, b, a + STEPS, b, b + STEPS, a + STEPS);
      }
    }
    const g = geometryOf({ position: [p, 3], aFall: [fall, 1] }, index);
    g.setAttribute('aSeed', new THREE.Uint8BufferAttribute(fall.map(() => 102), 1, true));
    g.computeBoundingSphere();
    return g;
  }

  /** A table was knocked over (src/player/knock.ts). False when it is none of ours. */
  moved(id: string, position: Vec3, rotation: { x: number; y: number; z: number; w: number }): boolean {
    if (!id.startsWith('pub ')) return false;
    for (const { here } of this.places) {
      const t = here?.tables.get(id);
      if (!here || !t) continue;
      const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w)).setPosition(position.x - here.origin.x, position.y - here.origin.y, position.z - here.origin.z);
      // the thing in the physics turns as a model that faces −z; the shape was built with its frame's axes
      const foot = new THREE.Matrix4().makeRotationY(Math.atan2(-t.foot.elements[8]!, -t.foot.elements[10]!)).setPosition(t.foot.elements[12]!, t.foot.elements[13]!, t.foot.elements[14]!);
      m.multiply(foot.invert());
      const [p, n] = (['position', 'normal'] as const).map((k) => here.body.geometry.getAttribute(k) as THREE.BufferAttribute) as [THREE.BufferAttribute, THREE.BufferAttribute];
      const v = new THREE.Vector3();
      for (let i = t.from; i < t.from + t.count; i++) {
        v.fromArray(here.rest.p, i * 3).applyMatrix4(m);
        p.setXYZ(i, v.x, v.y, v.z);
        v.fromArray(here.rest.n, i * 3).transformDirection(m);
        n.setXYZ(i, v.x, v.y, v.z);
      }
      for (const a of [p, n]) (a.addUpdateRange(t.from * 3, t.count * 3), (a.needsUpdate = true));
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- the people
  private open(b: Brewery): void {
    const { models, world } = this.c;
    const f = frameOf(b.front);
    const waiter = Patron.make(models, 'man_vest', PLACES.breweries.indexOf(b), this.material, ['apron', 'tray']);
    if (!waiter) return;
    waiter.arm = 'tray';
    this.group.add(waiter.root);
    const h: House = { b, f, waiter, legs: null, doing: 'rounds', t: 1, u: f.length * 0.4, to: f.length * 0.7, guests: [], lot: null, others: [] };
    const crew = this.c.quality() === 'low' ? 1 : f.length > 12 ? 2 : 1;
    for (let i = 0; i < crew; i++) {
      const who = Patron.make(models, 'man_vest', i + 2, this.material, ['apron', 'tray'], 0.98 + i * 0.03);
      if (!who) continue;
      who.arm = 'tray';
      this.group.add(who.root);
      h.others.push({ who, u: (f.length * (i + 0.6)) / crew, to: (f.length * (i + 0.2)) / crew, rest: 0 });
    }
    const full = evening.run ? 1.35 : 1;
    const n = Math.round(b.guests * SHARE[this.c.quality()] * crowdAt(this.hour()) * full);
    const spots: [number, number, number, number][] = [];
    for (const side of [0, 1, 2]) b.tables.slice(1).forEach(([u, o], i) => {
      const [du, dz] = ([[0.25, 0.68], [-0.86, 0.08], [0.86, -0.02]] as const)[(side + i) % 3]!;
      spots.push([u + du, o + dz, u, o]);
    });
    b.benches.forEach(([u, o]) => [-0.8, 0.1, 0.8].forEach((du) => spots.push([u + du, o + 1.05, u + du * 0.4, o])));
    // barrels, then the crowd beyond the waiters' way in knots of three or four, thick at the tables and thinner to the ends
    b.barrels.forEach(([u, o]) => spots.push([u - 0.62, o + 0.25, u, o], [u + 0.6, o + 0.3, u, o]));
    const start = PLACES.round.start;
    const [t0, t1] = b.tables[0]!;
    for (let k = 0; k < 70 && spots.length < b.guests * 1.6; k++) {
      const [cu, co] = [((k * 0.618 + 0.21) % 1) * (f.length - 1) + 0.5, b.crowd[0] + ((k * 0.37 + 0.1) % 1) * (b.crowd[1] - b.crowd[0])];
      const m = 3 + (k % 2);
      for (let q = 0; q < m; q++) {
        const a = (q / m) * 2 * Math.PI + k;
        const [u, o] = [cu + Math.cos(a) * 0.55, Math.max(b.crowd[0] - 0.1, co + Math.sin(a) * 0.5)];
        const p = f.at(u, o);
        if (spots.some(([x, y]) => Math.hypot(x - u, y - o) < 0.52) || Math.hypot(p.x - start[0], p.z - start[1]) < 2.4 || Math.abs(u - t0) < 2.3) continue; // a gap behind the player's table, or the camera sees only backs
        spots.push([u, o, cu, co]);
      }
    }
    const sills = [0.32, 0.58, 0.8, 0.14].map((s) => s * f.length).filter((u) => Math.abs(u - b.look.door) > 1.3);
    const free = spots.filter(([u, o]) => Math.hypot(u - t0, o - t1 - 0.8) > 1 && !b.barrels.some(([x, y]) => Math.hypot(u - x, o - y) < 0.45) && Math.hypot(u - b.board[0], o - b.board[1]) > 0.6);
    // those at the wall look out into the lane
    free.splice(6, 0, ...sills.map((u): [number, number, number, number] => [u, 0.62, u + 0.3, 6]));
    // the figures of their own stand at the tables next to the player's
    const near = [...free].sort((a, b) => Math.hypot(a[0] - t0, a[1] - t1) - Math.hypot(b[0] - t0, b[1] - t1)).slice(0, FIGURES[this.c.quality()]);
    const all = free.filter((q) => !near.includes(q)).slice(0, Math.max(0, n - near.length));
    h.lot = this.crowd(all, f, b.id.length + PLACES.breweries.indexOf(b));
    near.slice(0, n).forEach(([u, o, lu, lo], i) => {
      const g = Patron.make(models, FACES[(i * 3 + PLACES.breweries.indexOf(b)) % FACES.length]!, i, this.material, ['glass'], 0.96 + ((i * 7) % 5) * 0.02);
      if (!g) return;
      const [p, l] = [f.at(u, o), f.at(lu, lo)];
      g.place(p.x, world.standAt(p.x, p.z) ?? 0, p.z, Math.atan2(-(l.x - p.x), -(l.z - p.z)));
      g.arm = i % 3 === 1 ? 'drink' : 'hold';
      g.figure.play(o < 0.7 ? 'lean_wall' : i % 3 === 0 ? 'listen' : 'idle_shift', { at: i * 2.3 });
      this.group.add(g.root);
      h.guests.push(g);
    });
    this.houses.set(b.id, h);
  }

  /** Guests before a small pub: round its tables, and some who stand in the lane. */
  private gather(p: Place): void {
    const f = frameOf(p.small!.front!);
    const n = Math.round(GUESTS[this.c.quality()] * 0.5 * crowdAt(this.hour()) * (evening.run ? 1.35 : 1));
    const salt = Math.abs(Math.round(p.x * 3 + p.z));
    const spots: [number, number, number, number][] = [];
    for (const [du, dz] of [[0.15, 0.7], [-0.8, 0.05], [0.8, -0.05]] as const) SMALL.forEach(([u, o]) => spots.push([u + du, o + dz, u, o]));
    spots.splice(3, 0, [1.9, 2.75, 2.4, 3.1], [2.8, 3.15, 2.3, 2.8], [2.2, 3.4, 2.4, 3.0]);
    spots.push([0.1, 2.6, 0.6, 2.9], [1.0, 2.9, 0.5, 2.8], [3.9, 2.8, 4.4, 3.0], [4.7, 3.1, 4.2, 2.9], [0.5, 3.35, 0.5, 2.8]);
    const lot = this.crowd(spots.slice(0, n), f, salt, true);
    if (lot) this.crowds.set(p.id, lot);
  }
  private crowds = new Map<string, Lot>();
  private people: MarketPeople | null = null;
  /** People of the shared crowd at these spots before a front; null until it has loaded. */
  private crowd(spots: readonly Spot[], f: Frame, salt: number, few = false): Lot | null {
    if (!this.people || !spots.length) return null;
    const at = f.at(f.length / 2, 3);
    const origin = { ...at, y: this.c.world.standAt(at.x, at.z) ?? 0 };
    const lot = this.people.lot(drinkers(f, spots, salt, this.c.world.standAt, few), origin);
    lot.root.position.set(origin.x, origin.y, origin.z);
    lot.root.updateMatrixWorld(true);
    this.group.add(lot.root);
    return lot;
  }
  private part(id: string): void {
    this.crowds.get(id)?.drop();
    this.crowds.delete(id);
  }

  private close(h: House): void {
    for (const p of [h.waiter, ...h.others.map((o) => o.who), ...h.guests]) (this.group.remove(p.root), p.dispose(this.c.models));
    for (const b of this.bubbles.filter((o) => o.of === h.waiter || h.guests.includes(o.of!))) b.bubble.dispose();
    this.bubbles = this.bubbles.filter((o) => o.of !== h.waiter && !h.guests.includes(o.of!));
    h.lot?.drop();
    if (this.listed === h) this.listed = null;
    this.houses.delete(h.b.id);
  }

  // ---------------------------------------------------------------- words
  /** In the air over a head when the player looks that way, else at the bottom of the picture. */
  private speak(text: string, from: Vec3, of: Patron | null): void {
    const p = this.c.player.getPosition();
    const d = Math.hypot(from.x - p.x, from.z - p.z);
    if (d > 45) return;
    const seconds = 1.6 + text.length * 0.045;
    const off = Math.atan2(-(from.x - p.x), -(from.z - p.z)) - this.view;
    if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.6 || this.c.player.frozen) {
      this.bubbles = this.bubbles.filter((b) => b.of !== of || of === null || (b.bubble.dispose(), false));
      this.bubbles.push({ bubble: new Bubble(this.c.scene, text, from, seconds), of });
    } else this.tell(`„${text}“`, seconds);
  }
  private tell(text: string, seconds = 3.4): void {
    this.plate.said(text);
    this.said = seconds;
  }
  private remark(text: string, tone: 'wait' | 'good' | 'bad', seconds = 5): void {
    this.note = { text, tone, left: seconds };
  }

  // ---------------------------------------------------------------- the key
  private tableOf(h: House): { x: number; z: number } {
    return h.f.at(...h.b.tables[0]!);
  }
  private near(p: { x: number; z: number }, r: number): boolean {
    const me = this.c.player.getPosition();
    return Math.hypot(me.x - p.x, me.z - p.z) < r;
  }

  action(e: string): { hint: string; run: () => void } | null {
    const { player } = this.c;
    if (player.mode !== 'foot' || player.flying || player.sitting) return null;
    const [sx, sz] = PLACES.round.start;
    if (this.near({ x: sx, z: sz }, 2.4) && this.round.phase !== 'runs') return { hint: `${e} – Die längste Theke der Welt`, run: () => this.start() };
    for (const h of this.houses.values()) {
      if (!this.near(this.tableOf(h), PUB.reach) || h.doing !== 'rounds' || this.drinking > 0) continue;
      return { hint: `${e} – beim Köbes bestellen`, run: () => this.ask(h) };
    }
    if (this.knocked <= 0 && isOpen(this.hour())) for (const w of PLACES.hatches) {
      if (this.near(this.spotOf(w), 1.5)) return { hint: `${e} – ans Fenster klopfen (${drinkOf(w)})`, run: () => this.knock(w) };
    }
    return null;
  }

  /** The herbal liqueur and the cherry one: he is sixteen, and nobody here is stupid. */
  private knock(w: Hatch): void {
    this.knocked = 4;
    const p = frameOf(w.front).at(w.at, 0.5);
    this.speak(pick(w.no), { x: p.x, y: (this.c.world.standAt(p.x, p.z) ?? 0) + 2.05, z: p.z }, null);
  }

  private ask(h: House): void {
    h.doing = 'comes';
    h.to = h.b.tables[0]![0];
    this.speak(pick(PLACES.talk.greet), h.waiter.head, h.waiter);
    const opened = this.c.openList({
      id: 'pub-card',
      title: nameOf(h.b),
      note: 'Die Karte hat vier Zeilen.',
      verb: 'bestellen',
      back: 'doch nichts',
      rows: () => DRINKS.map((d) => {
        const short = d === 'alt' && this.balance < PUB.price;
        return { id: d, label: LABELS[d], detail: d === 'alt' ? 'Das kleine Glas, 0,25 l' : '', ...(d === 'alt' && { price: PUB.price }), enabled: !short, ...(short && { reason: 'So viel Geld hast du nicht.' }), run: () => this.order(h, d) };
      }),
      onClose: () => {
        if (this.listed === h && (h.doing === 'comes' || h.doing === 'waits')) h.doing = 'rounds';
        this.listed = null;
      },
    });
    if (opened) this.listed = h;
    else h.doing = 'rounds';
  }

  private order(h: House, d: Drink): void {
    this.listed = null;
    this.c.closeList();
    const what = answerTo(d);
    if (what === 'serves') {
      this.c.pay(-PUB.price, nameOf(h.b));
      h.doing = 'fetches';
      h.to = this.door(h);
    } else if (what === 'ignores') {
      // he looks through him and goes to the next table
      h.doing = 'rounds';
      h.to = h.b.tables[1]?.[0] ?? h.f.length * 0.8;
      h.t = 0;
      this.tell(pick(PLACES.talk.ignore));
    } else {
      h.doing = 'angry';
      h.t = 0;
      this.speak(pick(PLACES.talk.koelsch), h.waiter.head, h.waiter);
      h.waiter.show('tray', false);
      h.waiter.arm = 'fist';
      this.laugh(h);
    }
  }
  private door(h: House): number {
    return h.b.look.door;
  }
  private laugh(h: House): void {
    // they turn to each other and lift their glasses to the mouth; nobody waves
    h.guests.slice(0, 5).forEach((g) => (g.arm = 'drink', g.figure.play('listen')));
    const g = h.guests[Math.floor(Math.random() * Math.min(4, h.guests.length))];
    if (g) this.speak(pick(PLACES.talk.guests), g.head, g);
  }

  // ---------------------------------------------------------------- the round
  private start(): void {
    const cal = this.c.calendar();
    const { event } = PLACES.round;
    if (cal && !cal.isOn(event)) {
      if (!cal.offer(event)) this.tell('Noch steht hier keiner. Um 18 Uhr geht es los.');
      return;
    }
    this.round.begin();
    this.tell('Vier Häuser, vier Alt, alles zu Fuß. Die Uhr läuft.', 5);
    this.remark('Reihenfolge egal', 'wait');
    this.c.tellMarks();
  }
  /** For the maps: where the round begins; while it runs, the houses still missing. */
  marks(): { id: string; kind: 'event'; name: string; x: number; z: number }[] {
    const [x, z] = PLACES.round.start;
    if (this.round.phase !== 'runs') return this.c.calendar()?.isOn(PLACES.round.event) ? [] : [{ id: 'pubs-round', kind: 'event', name: 'Die längste Theke der Welt', x, z }];
    return PLACES.breweries.filter((b) => !this.round.been.has(b.id)).map((b) => ({ id: `pubs-${b.id}`, kind: 'event', name: nameOf(b), x: extentOf(b).x, z: extentOf(b).z }));
  }

  private drank(h: House): void {
    this.tally.on(this.day());
    this.tally.add(h.b.id);
    this.merry = { glasses: this.merry.glasses + 1, left: PUB.merry, t: this.merry.t };
    this.remark('Ein Strich mehr', 'good');
    this.speak(pick(PLACES.talk.next), h.waiter.head, h.waiter);
    if (this.round.drank(h.b.id)) {
      if (this.round.phase === 'won') {
        const saved = this.c.save.get('pubs') as { won?: boolean } | undefined;
        const { taken } = this.round;
        this.tell(`Vier Striche in ${Math.floor(taken / 60)}:${String(Math.floor(taken % 60)).padStart(2, '0')}. Die Theke hat ein Ende, und du hast es gesehen.`, 8);
        if (!saved?.won) this.c.pay(PLACES.round.prize, 'Die längste Theke');
        this.won = true;
      } else this.remark(`Noch ${PLACES.breweries.length - this.round.been.size}`, 'good');
      this.c.tellMarks();
    }
    this.store();
  }
  private won = false;
  private store(): void {
    const was = this.c.save.get('pubs') as { won?: boolean } | undefined;
    this.c.save.set('pubs', { ...(this.tally.save() as object), won: this.won || was?.won === true });
  }

  // ---------------------------------------------------------------- once per picture
  update(dt: number): void {
    const { player, camera, world } = this.c;
    const eye = camera.position;
    let built = false;
    for (const p of this.places) {
      const away = Math.hypot(eye.x - p.x, eye.z - p.z) - p.r;
      if (!p.here) {
        if (!built && away < (p.brewery ? COMES : 120) && world.isLoaded(p.x, p.z) && world.standAt(p.x, p.z) !== null) (this.raise(p), (built = true));
        continue;
      }
      if (away > GOES || !world.isLoaded(p.x, p.z)) {
        this.strike(p);
        const left = this.houses.get(p.id);
        if (left) this.close(left);
        this.part(p.id);
        continue;
      }
      for (const l of p.here.lights) l.visible = dark.value > 0;
      if (p.small?.front) {
        const [there, now] = [this.crowds.has(p.id), crowdAt(this.hour()) > 0.5];
        if (!there && now && this.people && away < SMALL_PEOPLE) this.gather(p);
        else if (there && (!now || away > SMALL_PEOPLE + 12)) this.part(p.id);
      }
      if (!p.brewery) continue;
      const h = this.houses.get(p.id);
      const busy = h && h.doing !== 'rounds';
      if (!h && this.people && away < PEOPLE && isOpen(this.hour())) this.open(p.brewery);
      else if (h && !busy && (away > PEOPLE + 15 || !isOpen(this.hour()))) this.close(h);
    }
    if (dt <= 0) return;
    for (const h of this.houses.values()) this.serve(h, dt);

    this.words(dt);
    this.feel(dt, player);
    this.show(dt, player);
  }

  /** Right before the picture is drawn, with the eye that will see it: the crowd's shapes go by their distance from it. */
  draw(eye: { x: number; z: number }, dt: number): void {
    const { player, world } = this.c;
    const p = player.getPosition();
    const me = { x: p.x, z: p.z, r: player.mode === 'foot' ? 0.55 : 1.8 };
    const full = crowdAt(this.hour()) > 0.5;
    for (const [i, l] of PLACES.lanes.entries()) {
      let away = Infinity;
      for (const q of this.ways[i]!) away = Math.min(away, Math.hypot(q.x - eye.x, q.z - eye.z));
      const lot = this.strolls.get(l.id);
      if (lot && (!full || away > 75)) (lot.drop(), this.strolls.delete(l.id));
      else if (!lot && full && away < 55 && this.people && this.ways[i]!.every((q) => world.isLoaded(q.x, q.z) && world.standAt(q.x, q.z) !== null)) {
        const at = this.ways[i]![Math.floor(this.ways[i]!.length / 2)]!;
        const origin = { x: at.x, y: world.standAt(at.x, at.z) ?? 0, z: at.z };
        const made = this.people.lot(strollers(l.line, i, world.standAt), origin);
        made.root.position.set(origin.x, origin.y, origin.z);
        made.root.updateMatrixWorld(true);
        this.group.add(made.root);
        this.strolls.set(l.id, made);
      }
    }
    for (const lot of [...this.strolls.values(), ...this.crowds.values(), ...[...this.houses.values()].map((h) => h.lot)]) lot?.update(Math.min(dt, 0.1), 1, me, eye);
  }
  private strolls = new Map<string, Lot>();
  /** Points along each lane, to measure how far it is. */
  private ways = PLACES.lanes.map((l) => alongLine(l.line, 12));

  /** The waiter. Along the wall he walks by himself; after somebody he uses his legs. */
  private serve(h: House, dt: number): void {
    const { player, world } = this.c;
    const { waiter: w } = h;
    h.t += dt;
    for (const g of h.guests) g.update(dt);
    for (const o of h.others) this.pass(h, o, dt);
    w.update(dt);
    if (h.doing === 'chases' || h.doing === 'home' || h.doing === 'grabs') return this.run(h, dt);
    const p = h.f.at(h.u, WALK);
    const y = world.standAt(p.x, p.z) ?? 0;
    const street = h.f.heading;
    const step = Math.sign(h.to - h.u) * Math.min(Math.abs(h.to - h.u), 1.5 * dt);
    const walks = Math.abs(h.to - h.u) > 0.02 && h.doing !== 'angry';
    if (walks) {
      h.u += step;
      const way = h.f.at(h.u + Math.sign(step), WALK);
      w.place(p.x, y, p.z, Math.atan2(-(way.x - p.x), -(way.z - p.z)));
      w.figure.move(1.5);
      h.t = 0;
      return;
    }
    if (w.figure.playing.clip === 'walk') w.figure.move(0);
    w.place(p.x, y, p.z, street);
    if (h.doing === 'rounds' && h.t > 2.6) h.to = Math.random() < 0.3 ? this.door(h) : pick(h.b.tables)[0];
    else if (h.doing === 'comes') h.doing = 'waits';
    else if (h.doing === 'fetches' && h.t > 0.9) (h.doing = 'brings', h.to = h.b.tables[0]![0]);
    else if (h.doing === 'brings' && h.t > 0.3) {
      h.doing = 'rounds';
      this.speak(pick(PLACES.talk.serve), w.head, w);
      const t = h.f.at(h.b.tables[0]![0], h.b.tables[0]![1] + 0.16);
      this.glass.position.set(t.x, (world.standAt(t.x, t.z) ?? 0) + 1.11, t.z);
      this.glass.visible = true;
      this.drinking = PUB.drink;
      this.drinker = h;
    } else if (h.doing === 'angry' && h.t > CHASE.start) {
      h.doing = 'chases';
      h.legs = new Legs(w, { player, world }, { x: p.x, y, z: p.z }, street);
      this.remark('Weg hier!', 'bad', 4);
    }
  }
  private drinker: House | null = null;

  /** A colleague goes from table to table outside them, stops, turns to the guests, goes on. */
  private pass(h: House, o: House['others'][number], dt: number): void {
    const step = Math.sign(o.to - o.u) * Math.min(Math.abs(o.to - o.u), 1.25 * dt);
    const p = h.f.at(o.u, h.b.aisle);
    const y = this.c.world.standAt(p.x, p.z) ?? 0;
    if (Math.abs(step) > 1e-4) {
      o.u += step;
      const way = h.f.at(o.u + Math.sign(step), h.b.aisle);
      o.who.place(p.x, y, p.z, Math.atan2(-(way.x - p.x), -(way.z - p.z)));
      o.who.figure.move(1.25);
      o.rest = 2 + Math.random() * 3;
    } else {
      o.who.figure.move(0);
      o.who.place(p.x, y, p.z, h.f.heading + (Math.round(o.u) % 2 ? Math.PI : 0.5));
      if ((o.rest -= dt) < 0) o.to = pick(h.b.tables)[0];
    }
    o.who.update(dt);
  }

  /** After the player, or back to the house. */
  private run(h: House, dt: number): void {
    const { player } = this.c;
    const { waiter: w } = h;
    const legs = h.legs!;
    const me = player.getPosition();
    const m = legs.mover;
    const base = h.f.at(h.u, WALK);
    const fromHouse = Math.hypot(m.x - base.x, m.z - base.z);
    const toPlayer = Math.hypot(m.x - me.x, m.z - me.z);
    if (h.doing === 'grabs') {
      if (h.t > 2.2) h.doing = 'home';
      return;
    }
    if (h.doing === 'home') {
      legs.go(dt, base, 1.9, 0.7);
      if (fromHouse > 0.9 && toPlayer < 55 && h.t < 120) return;
      h.legs = null;
      h.doing = 'rounds';
      w.show('tray', true);
      w.arm = 'tray';
      return;
    }
    const before = Math.floor((h.t - dt) / 3.6);
    if (Math.floor(h.t / 3.6) !== before) this.speak(pick(PLACES.talk.chase), w.head, w);
    legs.go(dt, me, m.running, 0.7);
    const end = chaseEnds({ t: h.t, toPlayer, fromHouse, up: w.root.position.y - me.y, onFoot: player.mode === 'foot' && !player.flying });
    if (!end) return;
    h.t = 0;
    if (end === 'grabbed') {
      h.doing = 'grabs';
      w.arm = 'rest'; // both hands, elbows bent
      w.gesture('shove', 1.2, () => w.figure.move(0));
      const d = Math.max(0.1, toPlayer);
      player.sitDown(CHASE.sit, ((me.x - m.x) / d) * 2.2, ((me.z - m.z) / d) * 2.2);
      this.dizzy = CHASE.sit + 0.6;
      this.speak(pick(PLACES.talk.grabbed), w.head, w);
      this.remark('Erwischt', 'bad');
      return;
    }
    h.doing = 'home';
    w.figure.move(0);
    this.speak(pick(PLACES.talk.lost), w.head, w);
    this.tally.on(this.day());
    const cents = this.tally.prize(h.b.id);
    this.remark('Entwischt', 'good');
    if (cents) {
      this.tell('Die Gäste haben gesammelt. Fürs Zuschauen.', 5);
      this.c.pay(cents, 'Trinkgeld der Gäste');
      this.store();
    }
  }

  private words(dt: number): void {
    this.bubbles = this.bubbles.filter((b) => {
      if (b.of) b.bubble.move(b.of.head);
      return b.bubble.update(dt) || (b.bubble.dispose(), false);
    });
    if (this.said > 0 && (this.said -= dt) <= 0) this.plate.said(null);
    this.note.left = Math.max(0, this.note.left - dt);
    this.knocked -= dt;
  }

  /** The glass, the sway in his step, the stars round his head. */
  private feel(dt: number, player: Player): void {
    if (this.drinking > 0) {
      this.drinking -= dt;
      this.glass.scale.y = Math.max(0.15, this.drinking / PUB.drink);
      if (this.drinking <= 0) {
        this.glass.visible = false;
        if (this.drinker && this.houses.has(this.drinker.b.id)) this.drank(this.drinker);
        this.drinker = null;
      }
    }
    const m = this.merry;
    m.t += dt;
    m.left = Math.max(0, m.left - dt);
    if (m.left === 0) m.glasses = 0;
    if (player.mode === 'foot' && !player.frozen && player.getSpeed() > 0.5) player.cam.yaw += drift(m.t, sway(m.glasses, m.left)) * dt;
    this.dizzy = Math.max(0, this.dizzy - dt);
    if (this.dizzy > 0 && !this.stars.length) this.stars = starSprites(5).map((s) => (this.group.add(s), s));
    const p = player.getPosition();
    this.stars.forEach((s, i) => {
      const a = this.dizzy * 4 + (i / 5) * 2 * Math.PI;
      s.visible = this.dizzy > 0 && player.sitting;
      s.position.set(p.x + Math.cos(a) * 0.32, p.y + 1.25 + 0.05 * Math.sin(a * 2), p.z + Math.sin(a) * 0.32);
    });
    if (this.round.update(dt, player.mode === 'foot')) {
      this.tell('Die Runde geht zu Fuß. Abgebrochen.', 5);
      this.c.tellMarks();
    } else if (this.round.phase === 'late') {
      this.round.stop();
      this.tell('Zeit um. Die Theke war länger als du.', 6);
      this.c.tellMarks();
    }
  }

  private show(_dt: number, player: Player): void {
    this.tally.on(this.day());
    const at = [...this.houses.values()].find((h) => this.near(this.tableOf(h), 9));
    const runs = this.round.phase === 'runs';
    if ((!at && !runs && this.note.left <= 0) || player.mode !== 'foot') return this.plate.view(null);
    const me = player.getPosition();
    const where = (id: string): { x: number; z: number } => extentOf(PLACES.breweries.find((b) => b.id === id)!);
    const next = runs ? this.round.next(me, where) : null;
    this.plate.view({
      title: runs ? 'Längste Theke' : at ? nameOf(at.b) : 'Bierdeckel',
      strokes: this.tally.all,
      round: runs ? { left: Math.ceil(this.round.left), stops: PLACES.breweries.map((b) => ({ name: nameOf(b), done: this.round.been.has(b.id), next: b.id === next, away: Math.round(Math.hypot(where(b.id).x - me.x, where(b.id).z - me.z) / 10) * 10 })) } : null,
      note: this.note.left > 0 ? this.note.text : '',
      tone: this.note.tone,
    });
  }

  debugState(): Record<string, unknown> {
    return {
      standing: this.places.filter((p) => p.here).map((p) => p.id),
      houses: [...this.houses.values()].map((h) => ({ id: h.b.id, doing: h.doing, guests: h.guests.length, others: h.others.map((o) => ({ ...o.who.root.position, turn: o.who.root.rotation.y })), waiter: { ...h.waiter.root.position }, table: this.tableOf(h) })),
      crowds: [...this.crowds.keys(), ...this.strolls.keys()],
      tally: this.tally.save(), round: { phase: this.round.phase, left: this.round.left, been: [...this.round.been] }, merry: { ...this.merry }, drinking: this.drinking, dizzy: this.dizzy,
    };
  }
}
