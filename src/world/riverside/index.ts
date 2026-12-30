// The river wall of the old town (switch `riverside`): promenade, casemates with their bars, quay, stairs, clock tower
// and ship. The ground and the solids come with the tile (bank.ts); here it is drawn: walls, paving, lamps and ship from
// as far as the tile is there, tables and parasols near by.
import * as THREE from 'three';
import { insideRing } from '../lines';
import { lampLightMaterial } from '../dressing/materials';
import { LAYER_DETAIL } from '../look';
import { geometryOf } from '../meshes';
import { seedAt } from '../night/dark';
import { lampHeads, onlyWhenDark } from '../night/glow';
import type { FigureLibrary } from '../../people/library';
import type { Physics } from '../../player/physics';
import { standing } from '../../people/street';
import type { BoxCollision } from '../../core/types';
import type { World } from '../world';
import { banks, type Bank } from './bank';
import { basins } from './basin';
import { ledges } from './ledge';
import { drawFloats, drawGangways, floatSolids, MARINA, piers, QUAYS, tilt } from './marina';
import { level } from '../../water/level';
import { benchSolids, buildArea, buildBenches } from './court';
import { buildBank } from './build';
import { buildThings, thingSolids } from './details';
import { buildFloods, floodLamps } from './flood-lamps';
import { buildBasin } from './harbour';
import { atRail, Guests, inGroups, type Now, type Terrace } from './guests';
import { bankMaterial } from './look';
import { items, loose, rack, type RackBike, type Taken } from './plan';
import { Shape, type V } from './shape';
import { furniture } from './solids';
import { dressRow, rows, type Row } from './fronts';
import { tips } from './tip';
import type { Houses } from '../houses';
import { lidFrom, type Lid } from './tube';
import { areas, benches, cafes, groups, lowerAt, photo, strolls, things, upperAt, type Area, type Cafe } from './square';
import { buildItems, buildRoof, buildShip } from './terrace';

/** Metres from the middle at which the terraces come and go. */
const NEAR = 330;
const GONE = 380;
/** Light of a globe on the paving, metres. */
const POOL = 10;
/** Parasols open and shut by the clock only from this distance on, metres. */
const OPENS = 120;
/** At high water nobody sits on the wide steps lower than this, metres above sea level. */
const DRY = 34.6;
/** What a globe adds to the paving: warmer and more than a street lamp, the setts are nearly black. */
const WARM = [3.4, 2.1, 0.95] as const;

export interface Paints {
  body: THREE.Material;
  light: THREE.Material;
  halo(like: THREE.PointsMaterial): THREE.PointsMaterial;
}

/** Something of the river wall that comes and goes with its tile. The camp sites (../campers/) use it too. */
export class Part {
  readonly group = new THREE.Group();
  readonly origin: THREE.Vector3;
  wall: THREE.Object3D[] = [];
  near: THREE.Object3D[] = [];
  /** Only drawn in the dark. */
  lights: THREE.Object3D[] = [];

  constructor(readonly id: string, x: number, y: number, z: number, protected paint: Paints) {
    this.origin = new THREE.Vector3(x, y, z);
    this.group.name = `riverside ${id}`;
    this.group.position.copy(this.origin);
    this.group.updateMatrixWorld(true);
  }

  protected readonly back = (v: V): V => [v[0] - this.origin.x, v[1] - this.origin.y, v[2] - this.origin.z];

  protected add<T extends THREE.Object3D>(o: T, name: string, shadow: string, layer = 0): T {
    o.name = `riverside ${name}`;
    o.userData.shadow = shadow;
    o.matrixAutoUpdate = false;
    if (layer) o.layers.set(layer);
    this.group.add(o);
    o.updateMatrixWorld(true);
    return o;
  }

  /** A round patch of warm light under each of the lamps, where there is `ground`. `share`: a weaker lamp, `reach`: metres. */
  protected shine(lamps: readonly { x: number; z: number; share?: number; reach?: number }[], ground: (x: number, z: number) => number | null): THREE.Mesh {
    const [p, fall, seed, index]: [number[], number[], number[], number[]] = [[], [], [], []];
    const [ROUND, OUT] = [24, 7];
    for (const o of lamps) {
      if (!Number.isFinite(o.x + o.z)) continue;
      const base = fall.length;
      const there: boolean[] = [];
      for (let j = 0; j <= OUT; j++) for (let i = 0; i < ROUND; i++) {
        const [t, r] = [(i / ROUND) * 2 * Math.PI, ((o.reach ?? POOL) * j) / OUT];
        const [x, z] = [o.x + Math.cos(t) * r, o.z + Math.sin(t) * r];
        const y = ground(x, z);
        there.push(y !== null && Number.isFinite(y));
        p.push(x - this.origin.x, (y !== null && Number.isFinite(y) ? y : this.origin.y) + 0.035 - this.origin.y, z - this.origin.z);
        fall.push((o.share ?? 1) * (1 - j / OUT) ** 0.55);
        seed.push(255 * (0.1 + 0.4 * seedAt(o.x, o.z)));
      }
      for (let j = 0; j < OUT; j++) for (let i = 0; i < ROUND; i++) {
        const [a, b, c, d] = [j * ROUND + i, j * ROUND + ((i + 1) % ROUND), (j + 1) * ROUND + i, (j + 1) * ROUND + ((i + 1) % ROUND)];
        if (there[a] && there[b] && there[c] && there[d]) index.push(base + a, base + b, base + c, base + b, base + d, base + c);
      }
    }
    const g = geometryOf({ position: [p, 3], aFall: [fall, 1] }, index);
    g.setAttribute('aSeed', new THREE.Uint8BufferAttribute(seed, 1, true));
    g.computeBoundingSphere();
    const mesh = this.add(new THREE.Mesh(g, this.paint.light), 'lamp light', 'none');
    this.lights.push(mesh);
    return mesh;
  }

  protected heads(halos: number[]): THREE.Points {
    const n = halos.length / 3;
    const p = lampHeads(halos, Array.from({ length: n }, () => true), Array.from({ length: n }, (_, i) => 0.1 + 0.4 * seedAt(halos[i * 3]!, halos[i * 3 + 2]!)));
    p.material = this.paint.halo(p.material as THREE.PointsMaterial);
    this.lights.push(p);
    return this.add(p, 'halos', 'none');
  }

  /** Things that an event has sent away for a while. */
  protected taken: Taken | null = null;

  protected strike(list: THREE.Object3D[]): void {
    for (const o of list) {
      this.group.remove(o);
      (o as THREE.Mesh).geometry.dispose();
      this.lights = this.lights.filter((l) => l !== o);
    }
    list.length = 0;
  }
}

export class Stretch extends Part {
  constructor(readonly bank: Bank, paint: Paints, private physics: Physics) {
    const p = bank.at(bank.length / 2, 5);
    super(bank.data.id, p.x, bank.data.foot, p.z, paint);
    this.set = loose(bank, null);
  }

  /** `quay` = its furniture may stand (no high water). */
  update(eye: { x: number; z: number }, there: boolean, dark: boolean, quay: boolean): void {
    this.dark = dark;
    const away = Math.hypot(eye.x - this.origin.x, eye.z - this.origin.z);
    if (there && !this.wall.length) this.raiseWall();
    else if (!there && this.wall.length) this.lower();
    else if (there && away < NEAR && !this.near.length && (this.bank.data.kit || (this.bank.data.bars.length && quay))) this.raiseNear(quay);
    else if (this.near.length && (away > GONE || quay !== this.quay)) this.clear();
    for (const l of this.lights) l.visible = dark;
    // at high water the ship is somewhere safe
    for (const o of this.ship) o.visible = quay && (dark || !this.lights.includes(o));
  }
  private ship: THREE.Object3D[] = [];
  /** Do the near things that stand now include those of the lower quay? */
  private quay = true;
  private dark = false;
  /** What stands on it now, and who can sit there. */
  set: ReturnType<typeof loose>;

  /** Makes wall and things anew without what stands where `taken` says yes; the materials stay. */
  sweep(taken: Taken | null): void {
    const set = loose(this.bank, taken);
    const same = set.items.length === this.set.items.length && set.items.every((o, i) => o.n === this.set.items[i]!.n);
    if (same) return;
    this.set = set;
    if (!this.wall.length) return;
    this.lower();
    // the wall at once, the terraces with the next picture
    this.raiseWall();
    for (const l of this.lights) l.visible = this.dark;
  }

  /** The bicycles at its racks that are drawn now. */
  bikes(): RackBike[] {
    return this.near.length ? this.set.items.filter((o) => o.kind === 'cycles').flatMap((o) => rack(this.bank, o).flatMap(({ bike }) => bike ?? [])) : [];
  }

  /** The bicycle is out of its rack for good, the bar stays; false = none of these. */
  takeBike(id: string): boolean {
    const racks = items(this.bank).items.filter((o) => o.kind === 'cycles');
    if (!racks.some((o) => rack(this.bank, o).some(({ bike }) => bike?.id === id))) return false;
    this.bank.taken.add(id);
    if (this.wall.length) this.physics.addObstacles(`${this.group.name} above`, furniture(this.bank, this.set.items, true));
    if (this.near.length) this.clear(), this.raiseNear(this.quay);
    return true;
  }

  private lower(): void {
    this.strike(this.wall);
    this.clear();
    this.physics.addObstacles(`${this.group.name} above`, []);
  }

  private shape(): Shape {
    const m = new Shape();
    m.warp = ([s, y, d]) => {
      const p = this.bank.at(s, d);
      return this.back([p.x, y, p.z]);
    };
    const [x, y, z] = this.back([0, 0, 0]);
    m.lid = lidFrom(this.bank.lid, -x, -y, -z);
    return m;
  }

  /** Everything that stands on the quay goes, also as a solid. */
  private clear(): void {
    this.strike(this.near);
    this.physics.addObstacles(this.group.name, []);
  }

  /** Warm light on the promenade below its globes. */
  private pools(): THREE.Mesh[] {
    const { bank: b } = this;
    const lamps = (kind: string): { x: number; z: number }[] => this.set.items.filter((o) => o.kind === kind).map((o) => b.at(o.s, o.d));
    // each level by itself: a patch that ran from one to the other would hang down the wall
    const pool = (list: { x: number; z: number }[], y: (s: number, d: number) => number | null): THREE.Mesh[] => (list.length ? [this.shine(list, (x, z) => {
      const q = b.find(x, z);
      return q && q.s > 0 && q.s < b.length ? y(q.s, q.d) : null;
    })] : []);
    return [
      ...pool(lamps('lamp'), (s, d) => (d < -0.35 && d > -b.data.deck ? b.deck(s, d) : null)),
      ...pool(lamps('mast'), (s, d) => (d > 0.4 && d < b.wide(s) - 0.6 && b.riseAt(s, d) === null ? b.floor(s, d) : null)),
    ];
  }

  private raiseWall(): void {
    const { bank } = this;
    const m = this.shape();
    const halos: number[] = [];
    buildBank(m, bank);
    buildItems(m, bank, this.set.items.filter((o) => o.kind === 'lamp' || o.kind === 'lantern' || o.kind === 'bench'), { halos }, this.back);
    this.physics.addObstacles(`${this.group.name} above`, furniture(bank, this.set.items, true));
    this.wall.push(this.add(new THREE.Mesh(m.geometry(), this.paint.body), 'wall', 'both'), this.heads(halos), ...this.pools());
    this.ship = [];
    if (!bank.moored) return;
    const [afloat, lamps]: [Shape, number[]] = [this.shape(), []];
    buildShip(afloat, bank, { halos: lamps });
    this.ship.push(this.add(new THREE.Mesh(afloat.geometry(), this.paint.body), 'ship', 'both'), ...(lamps.length ? [this.heads(lamps)] : []));
    this.wall.push(...this.ship);
  }

  private raiseNear(quay: boolean): void {
    const { bank } = this;
    this.quay = quay;
    const here = this.set.items.filter((o) => o.kind !== 'lamp' && o.kind !== 'lantern' && o.kind !== 'bench' && (o.d < 0 || quay));
    const m = this.shape();
    const halos: number[] = [];
    buildItems(m, bank, here, { halos }, this.back);
    if (quay) for (const i of this.set.bars) buildRoof(m, bank, bank.data.bars[i]!, i, { halos });
    this.near.push(this.add(new THREE.Mesh(m.geometry(), this.paint.body), 'terraces', 'both', LAYER_DETAIL), ...(halos.length ? [this.heads(halos)] : []));
    this.physics.addObstacles(this.group.name, quay ? furniture(bank, here) : []);
  }

}

/** The square with its cafés, and the quay between the two walls. */
class Court extends Part {
  cafes: Cafe[] = [];

  constructor(readonly area: Area, paint: Paints, private physics: Physics, private solidAt: (x: number, z: number) => boolean) {
    const n = area.ring.length / 2;
    const mid = [0, 1].map((k) => area.ring.reduce((sum, v, i) => (i % 2 === k ? sum + v / n : sum), 0));
    super(area.data.id, mid[0]!, 35, mid[1]!, paint);
  }

  private open = false;

  /** `open` = the parasols are up; `jumped` = it is another time all at once. Otherwise they change only while the viewer is far: building anew takes a moment. */
  update(eye: { x: number; z: number }, loaded: (x: number, z: number) => boolean, dark: boolean, open: boolean, jumped: boolean): void {
    const { tiles } = this.area.data;
    const there = tiles.every((t) => this.area.paved.has(t)) && loaded(this.origin.x, this.origin.z);
    const away = Math.hypot(eye.x - this.origin.x, eye.z - this.origin.z);
    if (there && !this.wall.length) this.lay();
    else if (!there && this.wall.length) this.strike(this.wall), this.clear();
    else if (there && !this.area.data.slope && away < NEAR && !this.near.length) this.furnish(open);
    else if (this.near.length && (away > GONE || (this.cafes.length && open !== this.open && (jumped || away > OPENS)))) this.clear();
    for (const l of this.lights) l.visible = dark;
  }

  private lay(): void {
    const m = new Shape();
    buildArea(m, this.area, this.back);
    this.wall.push(this.add(new THREE.Mesh(m.geometry(), this.paint.body), 'paving', 'receive'));
  }

  /** Takes the things away that stand where `taken` says yes; the next picture brings the others back. */
  sweep(taken: Taken | null): void {
    if (this.area.data.slope) return;
    const spots = [...things.map((t) => [t[1], t[2]] as const), ...benches.map((b) => [b[0]!, b[1]!] as const), ...cafes(() => true).flatMap((c) => c.items.map((o) => c.at(o.s, o.d)).map((p) => [p.x, p.z] as const))].filter(([x, z]) => this.area.inside(x, z));
    const changed = spots.some(([x, z]) => !!taken?.(x, z) !== !!this.taken?.(x, z));
    this.taken = taken;
    if (changed && this.near.length) this.clear();
  }

  private furnish(open: boolean): void {
    const m = new Shape();
    this.open = open;
    const { taken } = this;
    this.cafes = cafes((x, z) => this.solidAt(x, z) && !taken?.(x, z), open, this.area);
    const own = things.filter((t) => this.area.inside(t[1], t[2]) && !taken?.(t[1], t[2]));
    for (const c of this.cafes) buildItems(m, c, c.items, { halos: [] }, this.back);
    buildBenches(m, this.area, this.back, taken);
    const halos: number[] = [];
    buildThings(m, own, (x, z) => this.area.heightAt(x, z), this.back, halos, things);
    const height = (x: number, z: number): number | null => this.area.heightAt(x, z);
    const inside = (x: number, z: number): boolean => this.area.inside(x, z);
    const floods = floodLamps(inside);
    buildFloods(m, floods, inside, height, this.back, halos);
    const shining = own.filter((t) => t[0] === 'globe' || t[0] === 'mast').map((t) => ({ x: t[1], z: t[2] }));
    const glare = floods.flatMap((l) => [{ ...l, share: 0.3, reach: 6 }, { ...l, share: 0.95, reach: 1.3 }]);
    this.near.push(this.add(new THREE.Mesh(m.geometry(), this.paint.body), 'cafes', 'both', LAYER_DETAIL), this.heads(halos), this.shine([...shining, ...glare], height));
    this.physics.addObstacles(this.group.name, [...this.cafes.flatMap((c) => furniture(c, c.items)), ...benchSolids(this.area, taken), ...thingSolids(own, (x, z) => this.area.heightAt(x, z))]);
  }

  private clear(): void {
    this.strike(this.near);
    this.cafes = [];
    this.physics.addObstacles(this.group.name, []);
  }
}

/** A place of its own shape beside the stretches: a harbour basin with its boat, a wall over a lawn. */
interface Place {
  readonly id: string;
  /** The ground as surveyed; null as long as its tile was never read. */
  readonly before: unknown;
  readonly lid: Lid;
  readonly origin: V;
  readonly lamps: readonly { x: number; z: number }[];
  draw(m: Shape, back: (v: V) => V, halos: number[]): void;
  heightAt(x: number, z: number): number | null;
  things(): BoxCollision[];
}
const places = (): Place[] => [
  ...basins().map((b): Place => {
    const mid = (k: 0 | 1): number => b.corners.reduce((sum, c) => sum + c[k] / b.corners.length, 0);
    return {
      id: b.data.id, get before() { return b.before; }, get lid() { return b.lid; }, origin: [mid(0), b.data.level, mid(1)],
      lamps: b.data.lamps.map(([i, s]) => b.at(i!, s!, b.data.sides[i!]!.path - 0.3)),
      draw: (m, back, halos) => buildBasin(m, b, back, halos), heightAt: (x, z) => b.heightAt(x, z), things: () => b.things(),
    };
  }),
  ...ledges().map((o): Place => {
    const p = o.at(o.length / 2, 0);
    return { id: o.data.id, get before() { return o.before; }, get lid() { return o.lid; }, origin: [p.x, o.data.top, p.z], lamps: o.lampSpots, draw: (m, back, halos) => o.draw(m, back, halos), heightAt: (x, z) => o.heightAt(x, z), things: () => o.things() };
  }),
  ...tips().map((o): Place => ({
    id: o.data.id, get before() { return o.before; }, lid: o.lid, origin: [o.data.crest[17]![0]!, o.data.level, o.data.crest[17]![1]!], lamps: [],
    draw: (m, back) => o.draw(m, back), heightAt: () => null, things: () => o.things(),
  })),
];

class Dock extends Part {
  constructor(readonly place: Place, paint: Paints, private physics: Physics) {
    super(place.id, ...place.origin, paint);
  }

  update(there: boolean, dark: boolean): void {
    if (there && !this.wall.length) {
      const m = new Shape();
      const [x, y, z] = this.back([0, 0, 0]);
      m.lid = lidFrom(this.place.lid, -x, -y, -z);
      const halos: number[] = [];
      this.place.draw(m, this.back, halos);
      this.wall.push(this.add(new THREE.Mesh(m.geometry(), this.paint.body), 'place', 'both'), this.heads(halos), this.shine(this.place.lamps, (u, w) => this.place.heightAt(u, w)));
      this.physics.addObstacles(this.group.name, this.place.things());
    } else if (!there && this.wall.length) {
      this.strike(this.wall);
      this.physics.addObstacles(this.group.name, []);
    }
    for (const l of this.lights) l.visible = dark;
  }
}

/** The floating piers of the marina: they rise and fall with the river. */
class Floats extends Part {
  private rise: number | null = null;
  private bridges: { mesh: THREE.Mesh; tilt: [number, number, number] }[] = [];

  constructor(paint: Paints, private physics: Physics) {
    const all = piers();
    const mid = (k: 'x' | 'z'): number => all.reduce((sum, p) => sum + p[k] / all.length, 0);
    super(MARINA.id, mid('x'), MARINA.level, mid('z'), paint);
  }

  update(there: boolean, dark: boolean): void {
    if (there && !this.wall.length) this.launch();
    else if (!there && this.wall.length) {
      this.strike(this.wall);
      this.bridges = [];
      this.rise = null;
      this.physics.addObstacles(this.group.name, []);
    }
    for (const l of this.lights) l.visible = dark;
    if (this.wall.length) this.ride(level.now?.rise ?? 0);
  }

  private launch(): void {
    const m = new Shape();
    const halos: number[] = [];
    drawFloats(m, this.back, halos);
    this.wall.push(this.add(new THREE.Mesh(m.geometry(), this.paint.body), 'marina', 'both'), this.heads(halos));
    for (const quay of QUAYS) {
      const rule = tilt(quay);
      if (!rule) continue;
      const g = new Shape();
      drawGangways(g, this.back, quay);
      if (quay === 'point') for (const o of tips()) o.drawSinking(g, this.back);
      const mesh = this.add(new THREE.Mesh(g.geometry(), this.paint.body), 'gangways', 'both');
      this.wall.push(mesh);
      this.bridges.push({ mesh, tilt: rule });
    }
  }

  private ride(rise: number): void {
    if (rise === this.rise) return;
    this.rise = rise;
    const { origin: o } = this;
    for (const w of this.wall) {
      const b = this.bridges.find(({ mesh }) => mesh === w);
      // a gangway is sheared: its end on the quay stays, the other goes with the pier
      if (b) w.matrix.set(1, 0, 0, 0, b.tilt[0] * rise, 1, b.tilt[1] * rise, (b.tilt[0] * o.x + b.tilt[1] * o.z + b.tilt[2]) * rise, 0, 0, 1, 0, 0, 0, 0, 1);
      else w.matrix.makeTranslation(0, rise, 0);
      w.matrixWorldNeedsUpdate = true;
      w.updateMatrixWorld(true);
    }
    this.physics.addObstacles(this.group.name, floatSolids(rise));
  }
}

/** What lies before the house fronts of one group of neighbours. Seen as far as the houses show their own windows. */
class Fronts extends Part {
  constructor(readonly row: Row, paint: Paints) {
    super(`fronts ${row.id}`, row.x, row.y, row.z, paint);
  }

  /** True if it was made just now: one of them a picture is enough. */
  update(eye: THREE.Vector3, there: boolean, houses: Houses | null, range: number, dark: boolean, may: boolean): boolean {
    let made = false;
    if (there && houses && may && !this.wall.length) {
      const halos: number[] = [];
      const m = dressRow(this.row, houses, this.back, halos);
      this.wall.push(this.add(new THREE.Mesh(m.geometry(), this.paint.body), 'fronts', 'both', LAYER_DETAIL), this.heads(halos));
      made = true;
    } else if (!there && this.wall.length) this.strike(this.wall);
    this.group.visible = Math.hypot(eye.x - this.origin.x, eye.z - this.origin.z) < range + this.row.reach;
    for (const l of this.lights) l.visible = dark;
    return made;
  }
}

export class Riverside {
  readonly docks: readonly Dock[];
  readonly stretches: readonly Stretch[];
  private floats: Floats;
  private fronts: Fronts[];
  readonly courts: readonly Court[];
  readonly guests: Guests;
  private quay = true;
  /** When it was in the last picture. */
  private hours = 0;
  private dressing: THREE.Mesh | null = null;
  private body: THREE.Material;

  /** `now`: when it is and whether it rains. */
  constructor(private scene: THREE.Scene, private world: World, physics: Physics, figures: FigureLibrary, private now: () => Now) {
    this.guests = new Guests(figures, scene, strolls(), upperAt);
    let small: THREE.PointsMaterial | null = null;
    /** Smaller and softer than the head of a street lamp, with the same shader. */
    const halo = (like: THREE.PointsMaterial): THREE.PointsMaterial => {
      if (small) return small;
      onlyWhenDark((small = like.clone()));
      small.size = 0.6;
      small.color.setScalar(0.5);
      return small;
    };
    const body = (this.body = bankMaterial(world.night));
    const light = lampLightMaterial(world.night) as THREE.MeshBasicMaterial;
    light.color.setRGB(...WARM);
    const paint: Paints = { body, light, halo };
    this.stretches = banks().map((b) => new Stretch(b, paint, physics));
    const free = standing(physics);
    this.courts = areas().map((a) => new Court(a, paint, physics, (x, z) => free(x, z, a.heightAt(x, z) ?? 0)));
    this.docks = places().map((p) => new Dock(p, paint, physics));
    this.floats = new Floats(paint, physics);
    this.fronts = rows().map((r) => new Fronts(r, paint));
    for (const s of [...this.stretches, ...this.courts, ...this.docks, this.floats, ...this.fronts]) scene.add(s.group);
    // one point of the material, so that its shader is there from the start
    const first = new Shape();
    first.tri([0, -60, 0], [0.01, -60, 0], [0, -60, 0.01], { layer: 0, size: 1, colour: [0, 0, 0] });
    const mesh = new THREE.Mesh(first.geometry(), body);
    mesh.name = 'riverside shader';
    mesh.frustumCulled = false;
    mesh.userData.shadow = 'none';
    scene.add(mesh);
  }

  /** Once per picture. */
  update(dt: number, camera: THREE.PerspectiveCamera): void {
    const eye = camera.position;
    const dark = this.world.night.value > 0;
    const loaded = (x: number, z: number): boolean => this.world.isLoaded(x, z);
    const full = (x: number, z: number): boolean => this.world.isFull(x, z); // a front is made round the windows of the detailed houses
    for (const s of this.stretches) s.update(eye, s.bank.before !== null && loaded(s.origin.x, s.origin.z), dark, this.quay);
    for (const d of this.docks) d.update(d.place.before !== null && loaded(d.origin.x, d.origin.z), dark);
    this.floats.update(loaded(this.floats.origin.x, this.floats.origin.z), dark);
    let may = true;
    for (const f of this.fronts) if (f.update(eye, f.row.walls.every(({ data: { a, b } }) => full(a[0]!, a[1]!) && full(b[0]!, b[1]!)), this.world.houses, this.world.detailRange, dark, may)) may = false;
    const now = this.now();
    const summer = now.month >= 4 && now.month <= 10 && now.hour >= 9 && !now.rain;
    const hours = now.month * 720 + now.hour;
    const jumped = Math.abs(hours - this.hours) > 0.5;
    this.hours = hours;
    for (const c of this.courts) c.update(eye, loaded, dark, summer, jumped);
    const open: Terrace[] = [];
    for (const { bank, wall, near, set } of this.stretches) {
      if (near.length && set.seats.length) open.push({ id: bank.data.id, bank, seats: set.seats });
      else if (bank.data.steps && wall.length && Math.hypot(eye.x - bank.at(20, 0).x, eye.z - bank.at(20, 0).z) < NEAR) open.push({ id: `${bank.data.id}${this.quay ? '' : ' at high water'}`, bank, seats: set.seats, steps: true, ...(!this.quay && { from: DRY }) });
    }
    const round = this.stretches.find((s) => s.bank.data.parapet === 'rail')?.bank;
    if (round && this.courts.some((c) => c.cafes.length)) open.push({ id: 'square', make: (share) => [...inGroups(groups, share, upperAt), ...atRail(round, share)] });
    for (const c of this.courts) for (const cafe of c.cafes) open.push({ id: `cafe ${cafe.name}`, bank: cafe, seats: cafe.seats });
    this.guests.update(dt, open, now, camera);
  }

  /** For pictures: everything of photo.ts, and more people; `false` takes it away. Far too much for playing. */
  async dress(on: boolean): Promise<void> {
    if (this.dressing) this.scene.remove(this.dressing), this.dressing.geometry.dispose(), (this.dressing = null);
    this.guests.drop();
    if (!on) return;
    const kit = await import('./photo');
    const ground = (x: number, z: number): number | null => upperAt(x, z) ?? lowerAt(x, z);
    const m = new Shape();
    const [x0, y0, z0] = [-photo.spots[0]![0], -35, -photo.spots[0]![1]];
    m.warp = (v) => [v[0] + x0, v[1] + y0, v[2] + z0];
    const steps = this.stretches.find((s) => s.bank.data.steps)?.bank;
    kit.litter(m, photo.spots, ground, steps, (s, d) => steps!.floor(s, d));
    this.dressing = new THREE.Mesh(m.geometry(), this.body);
    this.dressing.name = 'riverside for pictures';
    this.dressing.userData.shadow = 'both';
    this.dressing.position.set(-x0, -y0, -z0);
    this.scene.add(this.dressing);
    await this.guests.more({ wear: kit.WEAR, costumes: kit.COSTUMES }, (kinds) => kit.walkers(photo.ways, ground, kinds));
  }

  /** Single bicycles at the racks along the bank, as far as they are drawn now. */
  bikesHere(): RackBike[] {
    return this.stretches.flatMap((s) => s.bikes());
  }

  /** Takes one of them out of its rack, in picture and physics; false = none of these. */
  takeBike(id: string): boolean {
    return this.stretches.some((s) => s.takeBike(id));
  }

  /** High water: `false` takes everything off the lower quay — tables, awnings, heaters, plants, guests, also as solids. */
  setQuay(open: boolean): void {
    this.quay = open;
  }

  private apart = new Map<string, { rings: readonly number[][]; things: boolean }>();

  /** An event needs these places (outlines x, z, x, z …) for people of its own: ours stay away until it says null. With `things` also
   * lamps, benches, bicycles, tables and awnings go, and their solids; walls, steps, paving and trees stay. No material is made or thrown away. */
  keepOff(who: string, rings: readonly number[][] | null, { things = false }: { things?: boolean } = {}): void {
    if (rings) this.apart.set(who, { rings, things });
    else if (!this.apart.delete(who)) return;
    const inside = (of: readonly { rings: readonly number[][] }[]): Taken | null => {
      const all = of.flatMap((o) => o.rings);
      return all.length ? (x, z) => all.some((r) => insideRing(x, z, r)) : null;
    };
    const all = [...this.apart.values()];
    this.guests.keepOff(inside(all));
    const swept = inside(all.filter((o) => o.things));
    for (const s of [...this.stretches, ...this.courts]) s.sweep(swept);
  }

  state(): { id: string; wall: boolean; near: boolean; triangles: number }[] {
    return [...this.stretches, ...this.courts, ...this.docks, this.floats, ...this.fronts].map((s) => ({
      id: s.id, wall: s.wall.length > 0, near: s.near.length > 0,
      triangles: [...s.wall, ...s.near].reduce((n, o) => n + (o instanceof THREE.Mesh ? o.geometry.getAttribute('position').count / 3 : 0), 0),
    }));
  }
}
