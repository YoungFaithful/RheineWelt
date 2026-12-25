// What stands beside the motorways and repeats: posts of the guard rails, delineator posts, kilometre boards,
// beacons, blue and brown signs (tools/bake/motorway/roadside/, docs/dev/motorway-roadside.md). One small file per square
// and one or two pictures with all faces of a stretch, kept while a square that uses them is there. The rails
// are drawn in the square's bridges.glb; their solid is made here (guard.ts). Noise walls and gantries are in bridges.glb and buildings_col.bin.
import * as THREE from 'three';
import type { ObjectCollision } from '../../core/types';
import { InstanceLayer, type LayerItem, type LayerModel } from '../dressing/layer';
import { boardModels, postModels } from '../dressing/sign-layer';
import { MotorwayDisplays, type DisplayGantry } from './displays';
import { guardMesh, type GuardLine } from './guard';
import { delineator, railPost } from './posts';

export interface RoadsideEntry {
  path: string;
  tiles: string[];
  bytes: number;
}

/** `{path}/{tile}.json`. All turns as for models: a face looks to −z at 0. */
export interface RoadsideTile {
  v: 1;
  /** Pictures the numbers in `signs[].face` mean. */
  faces: string[];
  /** Solid of the rails (guard.ts). */
  guard?: GuardLine[];
  /** Electronic signs over the lanes (displays.ts). */
  displays?: DisplayGantry[];
  /** Lit arrows of roadworks: x, y of the middle, z, turn. */
  arrows?: [number, number, number, number][];
  /** [x, y, z, turn, …] */
  rail: number[];
  /** [x, y, z, turn, 1 = on the right of its carriageway, 1 = a car can reach it, …] */
  delin: number[];
  signs: { x: number; y: number; z: number; r: number; light?: 1; /** [across, height, radius] */ posts: [number, number, number][]; /** [picture, height of the middle, width, height, u0, v0, u1, v1] */ face: number[] }[];
}

const POST = { height: 1.02, half: [0.06, 0.51, 0.05] as [number, number, number] };
/** Metres from which a board is one of the large ones, seen from far away. */
const LARGE = 1.4;

const UP = new THREE.Vector3(0, 1, 0);
const pose = (x: number, y: number, z: number, turn: number): THREE.Matrix4 => new THREE.Matrix4().makeRotationAxis(UP, turn).setPosition(x, y, z);
const place = (x: number, y: number, z: number, w: number, h: number, d: number): THREE.Matrix4 => new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z);

/** What of a square's file a car can knock over. */
export function lightThings(id: string, t: RoadsideTile): ObjectCollision[] {
  const out: ObjectCollision[] = [];
  for (let i = 0; i < t.delin.length; i += 6) {
    if (!t.delin[i + 5]) continue;
    const [x, y, z, rotation] = t.delin.slice(i, i + 4) as [number, number, number, number];
    out.push({ id: `mw ${id} d${i / 6}`, x, y, z, rotation, shape: { kind: 'box', half: POST.half, centre: [0, POST.height / 2, 0] }, knock: 'loose', breakSpeed: 2, model: 'delineator', mass: 2, light: true });
  }
  for (const [i, s] of t.signs.entries()) {
    if (!s.light) continue;
    const [, middle, w, h] = s.face as [number, number, number, number];
    const top = middle + h / 2;
    out.push({ id: `mw ${id} s${i}`, x: s.x, y: s.y, z: s.z, rotation: s.r, shape: { kind: 'box', half: [Math.min(w / 2, 0.25), top / 2, 0.05], centre: [0, top / 2, 0] }, knock: 'loose', breakSpeed: 2.5, model: 'road-board', mass: 9, light: true });
  }
  return out;
}

interface Picture {
  layer: InstanceLayer;
  map: THREE.Texture;
  free(): void;
  /** Squares that use it. */
  users: Set<string>;
}

export class Roadside {
  readonly group = new THREE.Group();
  readonly displays = new MotorwayDisplays();
  private posts: InstanceLayer;
  private masts = new InstanceLayer('motorway masts', postModels());
  private pictures = new Map<string, Promise<Picture>>();
  private ready = new Map<string, Picture>();
  private tiles: ReadonlySet<string>;
  private files = new Map<string, Promise<RoadsideTile>>();
  /** What hangs on a sign that can fall: copies in other lists. */
  private parts = new Map<string, { id: string; layer: InstanceLayer }[]>();
  private shown = new Set<string>();

  constructor(private base: string, readonly entry: RoadsideEntry, private night: { value: number }, private anisotropy: number) {
    this.group.name = 'motorway roadside';
    this.tiles = new Set(entry.tiles);
    this.posts = new InstanceLayer('motorway posts', new Map<string, LayerModel>([['rail', railPost()], ['left', delineator(false, night)], ['right', delineator(true, night)]]));
    this.group.add(this.posts.group, this.masts.group, this.displays.group);
  }

  has(id: string): boolean {
    return this.tiles.has(id);
  }

  /** Asks for a square's file ahead of its turn. */
  fetch(id: string): Promise<RoadsideTile> | null {
    if (!this.has(id)) return null;
    let p = this.files.get(id);
    if (!p) {
      p = fetch(`${this.base}/${id}.json`).then((r) => {
        if (!r.ok) throw new Error(`roadside ${id}: ${r.status}`);
        return r.json() as Promise<RoadsideTile>;
      });
      p.catch(() => this.files.delete(id));
      this.files.set(id, p);
    }
    return p;
  }

  /** The guard rails of a square as one smooth solid; null = there are none. */
  async solid(id: string): Promise<{ vertices: Float32Array; indices: Uint32Array } | null> {
    return guardMesh((await this.fetch(id))?.guard ?? []);
  }

  /** Puts a square's posts and signs into the lists (seen from `reveal` on); returns what can fall over. */
  async bring(id: string): Promise<ObjectCollision[]> {
    const t = await this.fetch(id);
    if (!t) return [];
    const items: LayerItem[] = [];
    for (let i = 0; i < t.rail.length; i += 4) items.push({ id: `mw ${id} r${i / 4}`, model: 'rail', matrix: pose(t.rail[i]!, t.rail[i + 1]!, t.rail[i + 2]!, t.rail[i + 3]!) });
    for (let i = 0; i < t.delin.length; i += 6) items.push({ id: `mw ${id} d${i / 6}`, model: t.delin[i + 4] ? 'right' : 'left', matrix: pose(t.delin[i]!, t.delin[i + 1]!, t.delin[i + 2]!, t.delin[i + 3]!) });
    this.posts.remove(id); // left over from a try that failed
    this.masts.remove(id);
    this.posts.add(id, items);
    const masts: LayerItem[] = [];
    const plates = new Map<string, LayerItem[]>();
    for (const [i, s] of t.signs.entries()) {
      const [page, middle, w, h, ...rect] = s.face as [number, number, number, number, ...number[]];
      const foot = pose(s.x, s.y, s.z, s.r);
      const name = `mw ${id} s${i}`;
      const file = t.faces[page]!;
      const radius = s.posts[0]?.[2] ?? 0;
      const list = plates.get(file) ?? [];
      plates.set(file, list);
      list.push({ id: name, model: w > LARGE ? 'large' : 'small', matrix: foot.clone().multiply(place(0, middle, -0.036 - radius, w, h, 1)), data: rect });
      for (const [k, [x, height, r]] of s.posts.entries()) masts.push({ id: `${name} p${k}`, model: s.light ? 'post' : 'mast', matrix: foot.clone().multiply(place(x, -0.3, 0, r, height + 0.3, r)) });
    }
    this.masts.add(id, masts);
    for (const [file, list] of plates) {
      const p = await this.picture(file, id);
      p.layer.remove(id);
      p.layer.add(id, list);
      for (const l of list) this.parts.set(l.id, [{ id: l.id, layer: p.layer }, ...masts.filter((m) => m.id.startsWith(`${l.id} p`)).map((m) => ({ id: m.id, layer: this.masts }))]);
    }
    this.displays.bring(id, t.displays ?? [], t.arrows);
    return lightThings(id, t);
  }

  reveal(id: string): void {
    if (!this.has(id)) return;
    this.shown.add(id);
    this.posts.reveal(id);
    this.masts.reveal(id);
    for (const p of this.ready.values()) if (p.users.has(id)) p.layer.reveal(id);
  }

  drop(id: string): void {
    if (!this.has(id)) return;
    this.shown.delete(id);
    this.files.delete(id);
    this.displays.drop(id);
    this.posts.remove(id);
    this.masts.remove(id);
    for (const k of this.parts.keys()) if (k.startsWith(`mw ${id} `)) {
      this.parts.delete(k);
      this.feet.delete(k);
    }
    for (const [file, p] of this.ready) {
      if (!p.users.delete(id)) continue;
      p.layer.remove(id);
      if (p.users.size) continue;
      this.ready.delete(file);
      this.pictures.delete(file);
      p.free();
    }
  }

  private async picture(file: string, user: string): Promise<Picture> {
    let p = this.pictures.get(file);
    if (!p) {
      p = new THREE.TextureLoader().loadAsync(`${this.base}/${file}`).then((map) => {
        map.flipY = false;
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = this.anisotropy;
        const look = boardModels(map, this.night);
        const layer = new InstanceLayer(`motorway boards ${file}`, look.models, { name: 'iRect', size: 4 });
        this.group.add(layer.group);
        const made: Picture = { layer, map, users: new Set(), free: () => (layer.dispose(), look.free(), map.dispose()) };
        this.ready.set(file, made);
        return made;
      });
      p.catch(() => this.pictures.delete(file));
      this.pictures.set(file, p);
    }
    const there = await p;
    there.users.add(user);
    return there;
  }

  /** Draws something that was knocked over at another pose of its foot; false when it is none of ours. */
  moved(id: string, position: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }): boolean {
    if (!id.startsWith('mw ')) return false;
    const to = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w)).setPosition(position.x, position.y, position.z);
    if (this.posts.has(id)) {
      this.posts.move(id, to);
      return true;
    }
    const parts = this.parts.get(id);
    if (!parts) return true;
    const was = this.feet.get(id) ?? this.footOf(id);
    if (!was) return true;
    const change = to.clone().multiply(was.clone().invert());
    for (const p of parts) {
      const m = p.layer.matrixOf(p.id);
      if (m) p.layer.move(p.id, change.clone().multiply(m));
    }
    this.feet.set(id, to);
    return true;
  }
  /** Feet of signs that have moved. */
  private feet = new Map<string, THREE.Matrix4>();

  /** The foot of a sign that stands: that of its post, which has no turn of its own. */
  private footOf(id: string): THREE.Matrix4 | null {
    const m = this.masts.matrixOf(`${id} p0`);
    if (!m) return null;
    const [position, turn, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    m.decompose(position, turn, size);
    return new THREE.Matrix4().makeRotationFromQuaternion(turn).setPosition(position.x, position.y + 0.3, position.z);
  }

  /** Once per picture. */
  update(camera: THREE.PerspectiveCamera, detail: number): void {
    if (!this.shown.size) return;
    this.displays.update(camera);
    for (const l of [this.posts, this.masts, ...[...this.ready.values()].map((p) => p.layer)]) {
      l.reach = 0.6 + 0.4 * detail;
      l.update(camera);
    }
  }
}
