// Draws the street furniture and the parked cars. One instanced mesh per model, level and part; its
// list of copies is filled anew when the camera has moved or turned a little, with only the copies
// in the picture (and those close by, whose shadows fall into it). Every copy keeps its id: it can
// be taken out or moved on its own.
import * as THREE from 'three';
import { LAYER_DETAIL, LAYER_SHADOW_FAR, LAYER_SHADOW_MIDDLE, LAYER_SHADOW_NEAR } from '../look';

/** One look of a model at a range of distances. */
export interface LayerLevel {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material; /** For the shadow, when the picture cuts the outline. */ depth?: THREE.Material }[];
  /** Metres up to which it is drawn. */
  to: number;
  shadow: 'both' | 'receive' | 'none';
}
export interface LayerModel {
  levels: LayerLevel[];
  /** Simple shape that throws the shadow in the far bands. */
  caster?: THREE.BufferGeometry;
  /** `low`: the simple shape is too small for the farthest band. `slender`: it throws the shadow in the nearest band as well, where that of a far lamp may end. */
  throws?: 'low' | 'slender';
  /** Metres from the foot to the farthest point. */
  radius: number;
}
export interface LayerItem {
  id: string;
  model: string;
  matrix: THREE.Matrix4;
  /** Per copy, for the attribute named in `extra`. */
  data?: readonly number[];
}

interface List {
  mesh: THREE.InstancedMesh;
  extra: THREE.InstancedBufferAttribute | null;
  n: number;
  /** The first so many copies are close enough to throw a shadow in the nearest band. */
  close: number;
}
interface Copy {
  item: LayerItem;
  model: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  hidden: boolean;
  /** Level drawn at the moment, −1 none. */
  level: number;
}

/** Metres round the camera within which copies outside the picture stay listed: their shadows reach in. */
const CLOSE = 14;
/** Copies farther than this throw no shadow in the nearest band, which ends at 14 m (look.ts); beyond it the casters do. */
const SHADOW = 20;
/** The lists are filled anew after this many metres or this turn (cosine). */
const MOVE = 0.6;
const TURN = Math.cos((2 * Math.PI) / 180);
/** Reach of the far shadow stand-ins, and how far the camera moves before they are listed anew. */
const CASTER_REACH = 190;
/** Reach of the low ones: the middle band ends before it, also after the next move. */
const LOW_REACH = 75;
const CASTER_MOVE = 10;
const SQUARE = 40;

interface Square {
  x: number;
  z: number;
  copies: Copy[];
}
interface Kind {
  model: LayerModel;
  levels: LayerLevel[];
  lists: List[][];
  caster: List | null;
  most: number;
  /** Copies there are, and for how many the lists have room. */
  count: number;
  room: number;
}
/** Copies that came together and go together: a tile, or everything. */
interface Batch {
  shown: boolean;
  ids: string[];
  /** By squares of 40 m, so that far squares are skipped as a whole. */
  squares: Square[];
}

export class InstanceLayer {
  readonly group = new THREE.Group();
  /** Scales every distance (quality setting). */
  reach = 1;
  readonly stats = { copies: 0, meshes: 0, drawn: 0, updateMs: 0 };
  private models: Kind[] = [];
  private number = new Map<string, number>();
  private batches = new Map<string, Batch>();
  private rest: Copy[] = [];
  private farthest = 0;
  private drawn = 0;
  private byId = new Map<string, Copy>();
  private eye = new THREE.Vector3(Infinity, 0, 0);
  private look = new THREE.Vector3();
  private casterEye = new THREE.Vector3(Infinity, 0, 0);
  private planes = new THREE.Frustum();
  private fov = 0;
  private lastReach = 1;
  private stale = true;
  private static M = new THREE.Matrix4();
  private static V = new THREE.Vector3();

  constructor(private name: string, private known: ReadonlyMap<string, LayerModel>, private extra: { name: string; size: number } | null = null) {
    this.group.name = name;
  }

  private list(geometry: THREE.BufferGeometry, material: THREE.Material, shadow: string, label: string, layer: number, room: number, depth?: THREE.Material): List {
    const { extra } = this;
    let g = geometry;
    let attribute: THREE.InstancedBufferAttribute | null = null;
    if (extra) {
      // shares the points, has its own data per copy
      g = new THREE.BufferGeometry();
      g.index = geometry.index;
      for (const k of Object.keys(geometry.attributes)) g.setAttribute(k, geometry.getAttribute(k));
      g.boundingSphere = geometry.boundingSphere;
      attribute = new THREE.InstancedBufferAttribute(new Float32Array(room * extra.size), extra.size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(extra.name, attribute);
    }
    const mesh = new THREE.InstancedMesh(g, material, room);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = label;
    mesh.count = 0;
    mesh.visible = false;
    mesh.boundingSphere = new THREE.Sphere();
    mesh.matrixAutoUpdate = false;
    mesh.userData.shadow = shadow;
    if (depth) mesh.customDepthMaterial = depth;
    mesh.layers.set(layer);
    this.group.add(mesh);
    this.stats.meshes++;
    const l: List = { mesh, extra: attribute, n: 0, close: 0 };
    if (shadow === 'both') {
      // the shadow pass draws the close copies only: they come first in the list
      mesh.onBeforeShadow = () => void (mesh.count = l.close);
      mesh.onAfterShadow = () => void (mesh.count = l.n);
    }
    return l;
  }

  /** Frees the lists of a model; the points stay, others share them. */
  private free(k: Kind): void {
    for (const { mesh } of [...k.lists.flat(), ...(k.caster ? [k.caster] : [])]) {
      mesh.removeFromParent();
      mesh.dispose();
      this.stats.meshes--;
      if (!this.extra || mesh.userData.shadow === 'cast') continue;
      const g = mesh.geometry;
      g.index = null;
      for (const a of Object.keys(g.attributes)) if (a !== this.extra.name) g.deleteAttribute(a);
      g.dispose();
    }
  }

  /** The lists of a model with room for `more` further copies. */
  private reserve(id: string, more: number): void {
    const n = this.number.get(id);
    const old = n === undefined ? null : this.models[n]!;
    if (old && old.count + more <= old.room) {
      old.count += more;
      return;
    }
    const m = old?.model ?? this.known.get(id);
    if (!m) throw new Error(`${this.name}: no model "${id}"`);
    const count = (old?.count ?? 0) + more;
    const room = old ? Math.max(count, old.room * 2) : count;
    if (old) this.free(old);
    const lists = m.levels.map((l, i) => l.parts.map((p) => this.list(p.geometry, p.material, p.material.transparent && l.shadow === 'both' ? 'none' : l.shadow, `${id}:${i}`, LAYER_DETAIL, room, p.depth)));
    const caster = m.caster ? this.list(m.caster, CASTER, 'cast', `shadow ${id}`, m.throws === 'low' ? LAYER_SHADOW_MIDDLE : LAYER_SHADOW_FAR, room) : null;
    if (caster) caster.mesh.castShadow = true;
    if (m.throws === 'slender') caster?.mesh.layers.enable(LAYER_SHADOW_NEAR);
    const kind: Kind = { model: m, levels: m.levels, lists, caster, most: Math.max(...m.levels.map((l) => l.to)), count, room };
    if (n === undefined) {
      this.number.set(id, this.models.length);
      this.models.push(kind);
    } else this.models[n] = kind;
    this.farthest = Math.max(this.farthest, kind.most);
    this.refill();
  }

  private refill(): void {
    this.stale = true;
    this.casterEye.x = Infinity;
  }

  /** More copies under a name of their own. They are drawn from `reveal` on. */
  add(name: string, items: readonly LayerItem[]): void {
    const count = new Map<string, number>();
    for (const i of items) {
      if (this.byId.has(i.id)) throw new Error(`${this.name}: two objects with the id ${i.id}`);
      count.set(i.model, (count.get(i.model) ?? 0) + 1);
    }
    for (const [id, more] of count) this.reserve(id, more);
    const batch: Batch = this.batches.get(name) ?? { shown: false, ids: [], squares: [] };
    this.batches.set(name, batch);
    const squares = new Map(batch.squares.map((q) => [`${Math.floor(q.x / SQUARE)}_${Math.floor(q.z / SQUARE)}`, q]));
    for (const item of items) {
      const e = item.matrix.elements;
      const c: Copy = { item, model: this.number.get(item.model)!, x: e[12]!, y: e[13]!, z: e[14]!, radius: this.known.get(item.model)!.radius * Math.max(1, Math.hypot(e[0]!, e[1]!, e[2]!)), hidden: false, level: -1 };
      this.byId.set(item.id, c);
      batch.ids.push(item.id);
      const key = `${Math.floor(c.x / SQUARE)}_${Math.floor(c.z / SQUARE)}`;
      const square = squares.get(key);
      if (square) square.copies.push(c);
      else squares.set(key, { x: (Math.floor(c.x / SQUARE) + 0.5) * SQUARE, z: (Math.floor(c.z / SQUARE) + 0.5) * SQUARE, copies: [c] });
    }
    batch.squares = [...squares.values()];
    this.stats.copies += items.length;
    if (batch.shown) this.refill();
  }

  reveal(name: string): void {
    const b = this.batches.get(name);
    if (!b) return;
    b.shown = true;
    this.refill();
  }

  /** Takes all copies added under this name away; the lists keep their room for the next. */
  remove(name: string): void {
    const b = this.batches.get(name);
    if (!b) return;
    for (const id of b.ids) {
      this.models[this.byId.get(id)!.model]!.count--;
      this.byId.delete(id);
    }
    this.stats.copies -= b.ids.length;
    this.batches.delete(name);
    this.refill();
  }

  /** Frees all lists; the models' points belong to whoever made them. */
  dispose(): void {
    for (const k of this.models) this.free(k);
    this.models = [];
    this.number.clear();
    this.batches.clear();
    this.byId.clear();
    this.group.removeFromParent();
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  /** Where a copy stands at the moment; null when there is none of this id. */
  matrixOf(id: string): THREE.Matrix4 | null {
    return this.byId.get(id)?.item.matrix ?? null;
  }

  /** Takes one copy out of the picture, or puts it back. */
  show(id: string, visible: boolean): void {
    const c = this.byId.get(id);
    if (!c || c.hidden === !visible) return;
    c.hidden = !visible;
    this.stale = true;
    this.casterEye.x = Infinity;
  }

  /** Moves one copy; for something that falls over, once per picture. */
  move(id: string, matrix: THREE.Matrix4): void {
    const c = this.byId.get(id);
    if (!c) return;
    c.item.matrix.copy(matrix);
    [c.x, c.y, c.z] = [matrix.elements[12]!, matrix.elements[13]!, matrix.elements[14]!];
    this.stale = true;
    if (this.models[c.model]!.caster) this.casterEye.x = Infinity; // its shadow falls with it
  }

  /** Ids of the copies standing within `r` metres of a point. */
  near(x: number, z: number, r: number): string[] {
    return [...this.byId.values()].filter((c) => !c.hidden && Math.hypot(c.x - x, c.z - z) <= r).map((c) => c.item.id);
  }

  /** Once per picture. */
  update(camera: THREE.PerspectiveCamera): void {
    const eye = InstanceLayer.V.setFromMatrixPosition(camera.matrixWorld);
    const e = camera.matrixWorld.elements;
    const turned = -e[8]! * this.look.x - e[9]! * this.look.y - e[10]! * this.look.z;
    if (!this.stale && turned > TURN && eye.distanceToSquared(this.eye) < MOVE * MOVE && this.fov === camera.projectionMatrix.elements[5] && this.reach === this.lastReach) return;
    const t0 = performance.now();
    this.stale = false;
    this.eye.copy(eye);
    this.look.set(-e[8]!, -e[9]!, -e[10]!);
    this.fov = camera.projectionMatrix.elements[5]!;
    this.lastReach = this.reach;
    this.planes.setFromProjectionMatrix(InstanceLayer.M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const casters = eye.distanceToSquared(this.casterEye) > CASTER_MOVE * CASTER_MOVE;
    if (casters) this.casterEye.copy(eye);

    for (const m of this.models) for (const level of m.lists) for (const l of level) l.n = 0;
    if (casters) for (const m of this.models) if (m.caster) m.caster.n = 0;
    this.drawn = 0;
    // moved copies stay in the square they came from: 6 m more than needed covers that
    const reach = Math.max(this.farthest * this.reach * 1.05, casters ? CASTER_REACH : 0) + SQUARE * 0.71 + 6;
    for (const batch of this.batches.values()) {
      if (!batch.shown) continue;
      for (const square of batch.squares) {
        const [sx, sz] = [square.x - eye.x, square.z - eye.z];
        if (sx * sx + sz * sz < reach * reach) this.fill(square.copies, eye, casters);
      }
    }
    for (const m of this.models) for (const level of m.lists) for (const l of level) l.close = l.n;
    for (const c of this.rest) for (const l of this.models[c.model]!.lists[c.level]!) put(l, c);
    this.stats.drawn = this.drawn;
    this.rest.length = 0;
    for (const m of this.models) {
      for (const level of m.lists) {
        for (const l of level) {
          finish(l);
          if (l.mesh.userData.shadow === 'both') l.mesh.castShadow = l.close > 0;
        }
      }
      if (casters && m.caster) finish(m.caster);
    }
    this.stats.updateMs = performance.now() - t0;
  }

  /** Lists the copies of one square that are to be drawn. */
  private fill(square: readonly Copy[], eye: THREE.Vector3, casters: boolean): void {
    const planes = this.planes.planes;
    for (const c of square) {
      if (c.hidden) continue;
      const m = this.models[c.model]!;
      const [dx, dy, dz] = [c.x - eye.x, c.y - eye.y, c.z - eye.z];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (casters && m.caster && d2 < (m.model.throws === 'low' ? LOW_REACH * LOW_REACH : CASTER_REACH * CASTER_REACH)) put(m.caster, c);
      const most = m.most * this.reach * 1.05;
      if (d2 > most * most) {
        c.level = -1;
        continue;
      }
      const d = Math.sqrt(d2);
      if (d > CLOSE + c.radius) {
        // a little wider than the picture, for what comes into it before the next filling
        const r = c.radius + MOVE + d * 0.045;
        let out = false;
        for (let i = 0; i < 4 && !out; i++) {
          const p = planes[i]!;
          out = p.normal.x * c.x + p.normal.y * c.y + p.normal.z * c.z + p.constant < -r;
        }
        if (out) continue;
      }
      // a copy keeps its level until it is 5 % beyond the border, so that nothing flickers
      let level = m.levels.findIndex((l, i) => d < l.to * this.reach * (c.level === i ? 1.05 : 1));
      if (c.level >= 0 && level > c.level && d < m.levels[c.level]!.to * this.reach * 1.05) level = c.level;
      c.level = level;
      if (level < 0) continue;
      this.drawn++;
      if (d < SHADOW) for (const l of m.lists[level]!) put(l, c);
      else this.rest.push(c);
    }
  }
}

const CASTER = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

function put(l: List, c: Copy): void {
  const s = l.mesh.boundingSphere!;
  if (l.n === 0) {
    s.center.set(c.x, c.y, c.z);
    s.radius = c.radius;
  } else {
    // smallest ball round the one so far and this copy
    const [dx, dy, dz] = [c.x - s.center.x, c.y - s.center.y, c.z - s.center.z];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d + c.radius > s.radius) {
      if (d + s.radius <= c.radius) {
        s.center.set(c.x, c.y, c.z);
        s.radius = c.radius;
      } else {
        const r = (d + s.radius + c.radius) / 2;
        const k = (r - s.radius) / d;
        s.center.set(s.center.x + dx * k, s.center.y + dy * k, s.center.z + dz * k);
        s.radius = r;
      }
    }
  }
  l.mesh.instanceMatrix.array.set(c.item.matrix.elements, l.n * 16);
  if (l.extra && c.item.data) l.extra.array.set(c.item.data, l.n * l.extra.itemSize);
  l.n++;
}

function finish(l: List): void {
  l.mesh.count = l.n;
  l.mesh.visible = l.n > 0;
  if (!l.n) return;
  for (const a of l.extra ? [l.mesh.instanceMatrix, l.extra] : [l.mesh.instanceMatrix]) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, l.n * a.itemSize);
    a.needsUpdate = true;
  }
}
