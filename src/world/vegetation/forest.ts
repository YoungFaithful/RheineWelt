// Draws many plants: three mesh levels and a camera-facing far card, chosen per plant by its size
// on screen. Neighbouring levels overlap in a dithered band, so nothing pops.
//
// The plants lie in square cells. While the camera moves, only cells in the picture are walked
// through, and only the filled part of each list goes to the graphics card.
//
// Plants can also come and go in groups (`addGroup`, `removeGroup`: loading by distance). The lists then grow
// with what stands there at the same time, not with the world.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { LEAF_YEAR, leafCode } from '../autumn';
import { DECIDUOUS, EVERGREEN } from '../season';
import { MIRROR_FAR, inMirrors, mirrorView, notInMirrors } from '../mirror-view';
import { CAMERA_INSIDE, depthMaterial, LEAF_CUT, keepCanvasOpaque, SWAY, thinOut, vegetationUniforms, type Species } from './foliage';
import { modelled } from './model-trees';
import { leanOf, varied } from './variety';

export interface TreePlacement {
  species: string;
  variant: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number;
  tint: [number, number, number];
  /** Crown width relative to the model at this height. */
  spread?: number;
  /** Stretch along x, for hedge pieces. */
  along?: number;
  /** Rise of a hedge piece per metre of its length, along its own x axis: it runs with the ground and stays upright. */
  rise?: number;
  /** Its autumn: kind of colour and pace (../autumn.ts); without it a guess by its model. */
  leaf?: number;
  /** Metres from the ground to the lowest leaf, for a street tree pruned up; without it the crown is the model's. */
  stem?: number;
}

export interface Atlas {
  /** Broadleaf rows without leaves. */
  bare: boolean;
  color: THREE.Texture;
  normal: THREE.Texture;
  views: number;
  rows: number;
  /** The rows stand in so many blocks side by side; 1 without it. */
  blocks?: number;
  /** Rows of species that keep their leaves, one bit each; rows from 32 on lose theirs. */
  evergreen: number;
}

/** Metres. The switch distances hold for a tree of `reference` metres; smaller plants switch earlier. */
export const LEVELS = {
  d0: 42,
  d1: 90,
  d2: 130,
  reference: 25,
  /** Share of a distance over which two levels dissolve into each other. */
  band: 0.12,
  /** Trees and undergrowth up to here throw real-time shadows. */
  shadow: 60,
  shadowLow: 30,
  /** Bushes and hedges have no far card; they dissolve over the last quarter of these distances. */
  shrubs: 150,
  hedges: 320,
  /** 1 = the distances above; below 1 every switch and the shadows come nearer (quality setting). */
  detail: 1,
};

const CELL = 40;
/** Least room in a list of copies. The lists grow with what is in the picture, not with what stands there. */
const ROOM = 128;
/** Numbers kept of how a plant stands: the columns of its matrix without what is always 0; its place is in the plant. */
const POSE = 7;
/** A snapped tree lies on its crown: so far over, radians. */
const LIES = 1.42;
/** Blended twigs come after everything solid, far levels first. */
const SOFT_ORDER = 1.5;

/** One mesh level of one model: its parts share the list of copies. */
interface Batch {
  meshes: THREE.InstancedMesh[];
  matrix: THREE.InstancedBufferAttribute;
  tree: THREE.InstancedBufferAttribute;
  stem: THREE.InstancedBufferAttribute;
  n: number;
  /** Holds twigs that are blended: drawn from far to near. */
  soft: boolean;
}

/** The same plant in a light level, drawn only into the shadow maps. */
interface Caster {
  meshes: THREE.InstancedMesh[];
  matrix: THREE.InstancedBufferAttribute;
  stem: THREE.InstancedBufferAttribute;
  n: number;
}

interface Kind {
  levels: Batch[];
  caster: Caster;
  triangles: number[];
  impostor: { row: number; size: number } | null;
  crown: { from: number; to: number; radius: number; leaf: number };
}

interface Cell {
  tile: number;
  x: number;
  z: number;
  /** Centre height and radius of a ball round everything in the cell. */
  y: number;
  radius: number;
  /** Undergrowth is not drawn beyond this. */
  reach: number;
  shadow: number;
  items: number[];
  distance: number;
}

export class Forest extends THREE.Group {
  private kinds: Kind[] = [];
  private cells: Cell[] = [];
  private visibleCells: Cell[] = [];
  /** Number of a kind by `species/variant`. */
  private index = new Map<string, number>();
  /** Free numbers, and the plants that came as a group (a tile) with their cells. */
  private places: number[] = [];
  private guests = new Map<string, { numbers: number[]; cells: Set<Cell> }>();
  /** By number; empty where a number is free. */
  private plants: (TreePlacement | undefined)[];
  private kindOf: Uint16Array;
  private height: Float32Array;
  /** `POSE` numbers per plant. */
  private poses: Float32Array;
  private last = new THREE.Vector3(1e9, 0, 0);
  private lastDir = new THREE.Vector3();
  private mirrors = 0;

  /** Fill the lists anew with the next picture (a setting changed). */
  refresh(): void {
    this.last.set(1e9, 0, 0);
    for (const k of this.kinds) k.levels[0]?.meshes.forEach(trim);
  }

  /** Trees that lose their leaves within `r` metres of a point, and how wide their crowns are, metres. */
  treesNear(x: number, z: number, r: number): { tree: TreePlacement; crown: number; code: number }[] {
    const out: { tree: TreePlacement; crown: number; code: number }[] = [];
    for (const c of this.cells) {
      if (Math.abs(c.x - x) > r + CELL || Math.abs(c.z - z) > r + CELL || (this.shown && !this.shown.has(c.tile))) continue;
      for (const i of c.items) {
        const t = this.plants[i];
        if (!t || !DECIDUOUS.has(t.species) || Math.hypot(t.x - x, t.z - z) > r) continue;
        out.push({ tree: t, crown: this.kinds[this.kindOf[i]!]!.crown.radius * t.scale * (t.spread ?? 1), code: leafOf(t) });
      }
    }
    return out;
  }

  /** Every tree within `r` metres of a point, conifers too. */
  trunksNear(x: number, z: number, r: number): TreePlacement[] {
    const out: TreePlacement[] = [];
    for (const c of this.cells) {
      if (Math.abs(c.x - x) > r + CELL || Math.abs(c.z - z) > r + CELL) continue;
      for (const i of c.items) {
        const t = this.plants[i];
        if (t && this.kinds[this.kindOf[i]!]!.impostor && Math.hypot(t.x - x, t.z - z) <= r) out.push(t);
      }
    }
    return out;
  }

  /** Takes the hedge pieces within `r` metres of a point out of the picture; with its tile, solids and all, a hedge comes back whole. */
  clearHedge(x: number, z: number, r: number): void {
    this.plants.forEach((p, i) => {
      if (p?.species === 'hedge' && Math.hypot(p.x - x, p.z - z) < r) this.poses.fill(0, i * POSE, (i + 1) * POSE);
    });
    this.refresh();
  }

  /** Snapped trees by their number: the way they fall, and how far over they are, radians and radians per second. */
  private fallen = new Map<number, { x: number; z: number; angle: number; speed: number }>();
  private fellAt = 0;

  /** The tree that stands here falls over, away along dx, dz. It is the same copy, only turned: nothing new for the graphics card. */
  fell(x: number, z: number, dx: number, dz: number): boolean {
    const len = Math.hypot(dx, dz) || 1;
    for (const c of this.cells) {
      if (Math.abs(c.x - x) > CELL || Math.abs(c.z - z) > CELL) continue;
      for (const i of c.items) {
        const p = this.plants[i];
        if (!p || Math.hypot(p.x - x, p.z - z) > 0.05 || !this.kinds[this.kindOf[i]!]!.impostor) continue;
        if (!this.falling()) this.fellAt = performance.now();
        this.fallen.set(i, { x: dx / len, z: dz / len, angle: 0.15, speed: 1.2 });
        this.refresh();
        return true;
      }
    }
    return false;
  }

  private falling(): boolean {
    for (const f of this.fallen.values()) if (f.angle < LIES) return true;
    return false;
  }

  /** Once per picture while one falls: faster and faster, like a pole that tips over. */
  private tip(): void {
    if (!this.fallen.size || !this.falling()) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.fellAt) / 1000);
    this.fellAt = now;
    for (const f of this.fallen.values()) {
      if (f.angle >= LIES) continue;
      f.speed += 7 * Math.sin(f.angle) * dt;
      f.angle = Math.min(LIES, f.angle + f.speed * dt);
    }
    this.refresh();
  }

  private dir = new THREE.Vector3();
  private far: THREE.InstancedMesh;
  /** So many far cards fit into their lists. */
  private farMost = 0;
  private farData!: THREE.InstancedBufferAttribute;
  private farTint!: THREE.InstancedBufferAttribute;
  /** Tiles whose plants are drawn, by the number `tileAt` gives; null = all (the far view has plants of its own). */
  shown: ReadonlySet<number> | null = null;
  private farStem!: THREE.InstancedBufferAttribute;
  /** Far cards of bare trees, blended (switch `plantVariety`). It has the lists' form of `far`; empty while the trees are in leaf. */
  private farSoft: THREE.InstancedMesh | null = null;
  private evergreen = 0;
  private bare = false;
  drawn = { near: 0, mid: 0, low: 0, far: 0, casters: 0, updateMs: 0 };

  constructor(
    plants: readonly TreePlacement[],
    private species: Map<string, Species>,
    atlas: Atlas,
    private tileAt: (x: number, z: number) => number = () => 0,
  ) {
    super();
    this.name = 'forest';
    // trees that are only in a mirror are simple ones
    notInMirrors(() => (mirrorView.apart ? this.kinds.flatMap((k) => k.levels.slice(0, 2).flatMap((b) => b.meshes)) : []));
    this.plants = [...plants];
    const n = plants.length;
    this.kindOf = new Uint16Array(n);
    this.height = new Float32Array(n);
    this.poses = new Float32Array(n * POSE);
    this.cells = this.plant(plants, (i) => i);

    const quad = new THREE.PlaneGeometry(1, 1, 1, 2).translate(0, 0.5, 0);
    this.far = new THREE.InstancedMesh(quad, farMaterial(atlas, false, varied() || modelled()), 0);
    this.far.name = 'far cards';
    this.farRoom(ROOM);
    this.far.frustumCulled = false;
    this.far.renderOrder = 4;
    this.far.userData.shadow = 'none';
    this.add(this.far);
    this.evergreen = atlas.evergreen;
    this.bare = atlas.bare;
    if (!varied() && !modelled()) return;
    const soft = (this.farSoft = new THREE.InstancedMesh(quad.clone(), farMaterial(atlas, true), 0));
    soft.name = 'far twigs';
    soft.frustumCulled = false; // never hidden: its program is there from the first picture
    soft.renderOrder = SOFT_ORDER;
    soft.userData.shadow = 'none';
    this.farRoom(ROOM);
    this.add(soft);
  }

  /** The number of a kind; made when it is new. */
  private kind(key: string): number {
    const known = this.index.get(key);
    if (known !== undefined) return known;
    const [id, vi] = key.split('/') as [string, string];
    const v = this.species.get(id)!.variants[+vi]!;
    this.index.set(key, this.kinds.length);
    return this.kinds.push({
      levels: v.lods.map((_, level) => this.makeBatch(v.lods[level]!, ROOM, key, level)),
      // bushes and hedges are many and small: their lightest level is enough for a shadow
      caster: this.makeCaster(v.lods[v.impostor ? 1 : 2]!, ROOM, key),
      triangles: v.triangles,
      impostor: v.impostor ?? null,
      crown: { from: v.camera.crownFrom ?? 0, to: v.camera.crownTo ?? v.camera.top ?? 0, radius: v.camera.crownRadius ?? v.camera.halfDepth ?? 0, leaf: v.camera.leafFrom ?? 0 },
    }) - 1;
  }

  /** Changes of clothes still to come, one per picture. */
  private undressed: (() => void)[] = [];

  /**
   * Other clothes for the same plants (bare or in leaf): the meshes, their lists and all places stay.
   * One kind per picture: each brings geometry and leaf pictures to the graphics card, and all at once stopped the picture.
   */
  dress(species: Map<string, Species>, atlas: Atlas): void {
    const old = this.species;
    this.species = species;
    // the same materials with other pictures: new ones would be compiled anew
    const cards = [this.far, ...(this.farSoft ? [this.farSoft] : [])].map((m) => m.material as THREE.MeshLambertMaterial);
    this.undressed = [
      () => (cards.forEach((m) => (m.map = atlas.color)), (this.bare = atlas.bare)),
      () => cards.forEach((m) => ((m.userData.normals as { value: THREE.Texture }).value = atlas.normal)),
      // evergreens stay as they are
      ...[...this.index].flatMap(([key, n]) => (old.get(key.split('/')[0]!) === species.get(key.split('/')[0]!) ? [] : [() => this.dressKind(key, this.kinds[n]!)])),
      () => this.refresh(),
    ];
  }

  /** The next kind changes over. Call it before the picture is drawn, not from `update`, which runs within the drawing: look.ts would find the new material a picture too late, and a program without shadows and weather would be built for that one picture. */
  changeOver(): void {
    this.undressed.shift()?.();
  }

  private dressKind(key: string, k: Kind): void {
    const [id, vi] = key.split('/') as [string, string];
    const v = this.species.get(id)!.variants[+vi]!;
    const put = (m: THREE.InstancedMesh, p: { geometry: THREE.BufferGeometry; material: THREE.Material }): void => {
      m.geometry.dispose();
      m.geometry = p.geometry.clone();
      m.material = p.material;
      trim(m);
    };
    k.levels.forEach((b, level) => b.meshes.forEach((m, i) => (put(m, v.lods[level]![i]!), order(m, level), lists(m, b.matrix, b.tree, b.stem))));
    k.levels.forEach((b) => (b.soft = b.meshes.some(isSoft)));
    const c = k.caster;
    const none = ones(c.matrix.count);
    c.meshes.forEach((m, i) => {
      const p = v.lods[v.impostor ? 1 : 2]![i]!;
      put(m, p);
      lists(m, c.matrix, none, c.stem);
      if (p.material.userData.foliage) Object.assign(m.customDepthMaterial!, { map: p.material.map, alphaTest: p.material.userData.shadowCut ?? LEAF_CUT });
    });
  }

  /** Longer lists for one level. The meshes stay; what they had on the graphics card is given back. */
  private growBatch(b: Batch): void {
    free(b.meshes);
    b.matrix = twice(b.matrix);
    b.tree = twice(b.tree);
    b.stem = twice(b.stem);
    for (const m of b.meshes) lists(m, b.matrix, b.tree, b.stem);
  }

  private growCaster(c: Caster): void {
    free(c.meshes);
    c.matrix = twice(c.matrix);
    c.stem = twice(c.stem);
    const none = ones(c.matrix.count);
    for (const m of c.meshes) lists(m, c.matrix, none, c.stem);
  }

  /** Lists for so many far cards; what is in them stays. */
  private farRoom(n: number): void {
    const g = this.far.geometry;
    free(this.farSoft ? [this.far, this.farSoft] : [this.far]);
    const more = (from: THREE.InstancedBufferAttribute | undefined, size: number): THREE.InstancedBufferAttribute => {
      const to = dynamic(n, size);
      if (from) (to.array as Float32Array).set(from.array as Float32Array);
      return to;
    };
    g.setAttribute('aFar', (this.farData = more(this.farData, 4)));
    g.setAttribute('aTint', (this.farTint = more(this.farTint, 4)));
    g.setAttribute('aStem', (this.farStem = more(this.farStem, 3)));
    this.far.instanceMatrix = more(this.farMost ? this.far.instanceMatrix : undefined, 16);
    this.farMost = n;
    if (!this.farSoft) return;
    const h = this.farSoft.geometry;
    for (const [name, size] of [['aFar', 4], ['aTint', 4], ['aStem', 3]] as const) h.setAttribute(name, dynamic(n, size));
    this.farSoft.instanceMatrix = dynamic(n, 16);
  }

  private stays(row: number): boolean {
    return row < 32 && ((this.evergreen >> row) & 1) === 1;
  }

  /**
   * Hands the far cards to the blended mesh, farthest first. Bare trees leave the common list. Crowns in leaf are in both: the cut
   * card is the closed part of the crown with its depth, the blended one lies over it and gives the outline soft edges.
   * Returns how many are left in the common list.
   */
  private parted(n: number): number {
    const soft = this.farSoft;
    if (!soft) return n;
    const lists = [['aFar', 4], ['aTint', 4], ['aStem', 3]] as const;
    const from = lists.map(([name]) => this.far.geometry.getAttribute(name).array);
    const to = lists.map(([name]) => soft.geometry.getAttribute(name).array);
    const move = (a: ArrayLike<number>, b: { [i: number]: number }, i: number, k: number, size: number): void => {
      for (let e = 0; e < size; e++) b[k * size + e] = a[i * size + e]!;
    };
    let gone = 0;
    for (let i = n - 1; i >= 0; i--) {
      lists.forEach(([, size], l) => move(from[l]!, to[l]!, i, gone, size));
      move(this.far.instanceMatrix.array, soft.instanceMatrix.array, i, gone++, 16);
    }
    let left = this.bare && gone ? 0 : n;
    if (this.bare && gone)
      for (let i = 0; i < n; i++) {
        if (!this.stays(from[0]![i * 4]!)) continue;
        lists.forEach(([, size], l) => move(from[l]!, from[l]!, i, left, size));
        move(this.far.instanceMatrix.array, this.far.instanceMatrix.array, i, left++, 16);
      }
    soft.count = gone;
    for (const [name] of lists) upload(soft.geometry.getAttribute(name) as THREE.InstancedBufferAttribute, gone);
    upload(soft.instanceMatrix, gone);
    return left;
  }

  /** Books plants under the numbers `at` gives them and sorts them into cells. */
  private plant(plants: readonly TreePlacement[], at: (i: number) => number): Cell[] {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const size = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const cells = new Map<string, Cell>();
    const lean = varied();
    plants.forEach((t, k) => {
      const i = at(k);
      this.kindOf[i] = this.kind(`${t.species}/${t.variant}`);
      const spread = t.spread ?? 1;
      m.compose(pos.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rotation), size.set(t.along ?? t.scale * spread, t.scale, t.scale * spread));
      const e = m.elements;
      const o = i * POSE;
      this.poses[o] = e[0]!;
      this.poses[o + 1] = e[2]!;
      this.poses[o + 2] = e[5]!;
      this.poses[o + 3] = e[8]!;
      this.poses[o + 4] = e[10]!;
      const [lx, lz] = lean ? leanOf(t) : [0, 0];
      this.poses[o + 5] = lx * t.scale;
      this.poses[o + 6] = lz * t.scale;
      const v = this.species.get(t.species)!.variants[t.variant]!;
      this.height[i] = v.height * t.scale;
      const group = v.impostor ? 'tree' : t.species === 'hedge' ? 'hedge' : 'shrub';
      const tile = this.tileAt(t.x, t.z);
      const key = `${group}|${Math.floor(t.x / CELL)}|${Math.floor(t.z / CELL)}|${tile}`;
      let c = cells.get(key);
      if (!c) {
        c = {
          tile,
          x: (Math.floor(t.x / CELL) + 0.5) * CELL,
          z: (Math.floor(t.z / CELL) + 0.5) * CELL,
          y: 0,
          radius: 0,
          reach: group === 'tree' ? Infinity : group === 'hedge' ? LEVELS.hedges : LEVELS.shrubs,
          shadow: group === 'tree' ? LEVELS.shadow : LEVELS.shadowLow,
          items: [],
          distance: 0,
        };
        cells.set(key, c);
      }
      c.items.push(i);
    });
    for (const c of cells.values()) {
      const lo = Math.min(...c.items.map((i) => this.plants[i]!.y));
      const hi = Math.max(...c.items.map((i) => this.plants[i]!.y + this.height[i]!));
      c.y = (lo + hi) / 2;
      c.radius = Math.hypot(CELL * 0.71 + 8, (hi - lo) / 2);
    }
    return [...cells.values()];
  }

  /** Every kind there is, still without copies: so that none is new to the graphics card in the middle of a drive. */
  prepare(): void {
    for (const [id, s] of this.species) for (let v = 0; v < s.variants.length; v++) this.kind(`${id}/${v}`);
  }

  /** Counts up when a tile's plants come, go, or are shown or hidden (`shown` is changed in place). */
  changes = 0;

  /** Plants that come with a tile; seen when their tile is in `shown`. More may be added to the same tile. */
  addGroup(tile: string, plants: readonly TreePlacement[]): void {
    this.changes++;
    if (!plants.length) return;
    while (this.places.length < plants.length) {
      // numbers for half as many again
      const from = this.kindOf.length;
      const to = Math.ceil((from + plants.length) * 1.5);
      for (let i = to - 1; i >= from; i--) this.places.push(i);
      this.kindOf = longer(this.kindOf, new Uint16Array(to));
      this.height = longer(this.height, new Float32Array(to));
      this.poses = longer(this.poses, new Float32Array(to * POSE));
    }
    const numbers = plants.map((p) => {
      const i = this.places.pop()!;
      this.plants[i] = p;
      return i;
    });
    const cells = this.plant(plants, (k) => numbers[k]!);
    for (const c of cells) this.cells.push(c);
    const g = this.guests.get(tile);
    if (g) {
      for (const n of numbers) g.numbers.push(n);
      for (const c of cells) g.cells.add(c);
    } else this.guests.set(tile, { numbers, cells: new Set(cells) });
    this.changes++;
    this.refresh();
  }

  /** Takes everything out that came with a tile. */
  removeGroup(tile: string): void {
    const g = this.guests.get(tile);
    if (!g) return;
    this.guests.delete(tile);
    for (const i of g.numbers) {
      this.fallen.delete(i);
      this.plants[i] = undefined;
      this.places.push(i);
    }
    this.cells = this.cells.filter((c) => !g.cells.has(c));
    this.refresh();
  }

  private makeBatch(parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[], n: number, name: string, level: number): Batch {
    const matrix = dynamic(n, 16);
    const tree = dynamic(n, 4);
    const stem = dynamic(n, 4);
    const meshes = parts.map((p) => {
      const mesh = new THREE.InstancedMesh(p.geometry.clone(), p.material, 0);
      lists(mesh, matrix, tree, stem);
      mesh.name = `${name}:${level}`;
      mesh.frustumCulled = false;
      mesh.visible = false;
      order(mesh, level);
      trim(mesh);
      mesh.userData.shadow = 'receive';
      this.add(mesh);
      return mesh;
    });
    return { meshes, matrix, tree, stem, n: 0, soft: meshes.some(isSoft) };
  }

  private makeCaster(parts: { geometry: THREE.BufferGeometry; material: THREE.MeshLambertMaterial }[], n: number, name: string): Caster {
    const matrix = dynamic(n, 16);
    const stem = dynamic(n, 4);
    const caster: Caster = { meshes: [], matrix, stem, n: 0 };
    const none = ones(n);
    for (const p of parts) {
      const mesh = new THREE.InstancedMesh(p.geometry.clone(), p.material, 0);
      lists(mesh, matrix, none, stem);
      mesh.name = `${name}:shadow`;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.userData.shadow = 'cast';
      mesh.customDepthMaterial = depthMaterial(p.material.userData.foliage ? p.material.map : null, p.material.userData.shadowCut);
      // there for the shadow maps, empty for the picture itself
      mesh.onBeforeShadow = (_r, _o, _c, _s, _g, depth) => {
        // twigs as thin as a match cast no shadow from up there: the branches do
        mesh.count = (mesh.material as THREE.Material).userData.shadowless ? 0 : caster.n;
        // three.js has just laid the drawn material's picture and cut over the shadow's own; the shelter picture of the rain calls this without a material
        const own = (mesh.material as THREE.Material).userData;
        if (depth && own.shadowMap) Object.assign(depth, { map: own.shadowMap, alphaTest: own.shadowCut });
      };
      mesh.onAfterShadow = () => {
        mesh.count = 0;
      };
      this.add(mesh);
      caster.meshes.push(mesh);
    }
    return caster;
  }

  /** Call once per picture; true if it did work. The lists are only filled anew after the camera moved or turned noticeably. */
  update(camera: THREE.PerspectiveCamera): boolean {
    this.tip();
    const dir = camera.getWorldDirection(this.dir);
    const cam = this.last;
    const e = camera.matrixWorld.elements;
    if (Math.hypot(e[12]! - cam.x, e[13]! - cam.y, e[14]! - cam.z) < 0.5 && dir.dot(this.lastDir) > 0.997 && this.mirrors === mirrorView.turn) return false;
    this.mirrors = mirrorView.turn;
    const t0 = performance.now();
    cam.set(e[12]!, e[13]!, e[14]!);
    this.lastDir.copy(dir);
    for (const k of this.kinds) {
      k.caster.n = 0;
      for (const b of k.levels) b.n = 0;
    }
    vegetationUniforms.uShade.value = LEVELS.shadow * Math.max(LEVELS.detail, Math.min(1, LEVELS.detail * 1.1));
    const d = { near: 0, mid: 0, low: 0, far: 0, casters: 0, updateMs: 0 };
    // a cone round the view, a little wider than the picture to cover turns until the next filling
    const halfV = (camera.fov * Math.PI) / 360;
    const cone = Math.atan(Math.tan(halfV) * Math.hypot(1, camera.aspect)) + 0.1;
    const cosCone = Math.cos(cone);
    const sinCone = Math.sin(cone);
    // a longer lens shows more detail, so distances follow the field of view
    const zoom = Math.tan(halfV) / Math.tan(Math.PI / 6) / LEVELS.detail;
    const shadowShare = Math.max(LEVELS.detail, Math.min(1, LEVELS.detail * 1.1)); // more than 1 only in a photo
    const outside = (dx: number, dy: number, dz: number, radius: number): boolean => {
      const along = dx * dir.x + dy * dir.y + dz * dir.z;
      const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
      return off * cosCone - along * sinCone > radius;
    };

    // nearest cells first: what stands in front hides the rest before it is shaded
    const seen = this.visibleCells;
    seen.length = 0;
    for (const c of this.cells) {
      if (this.shown && !this.shown.has(c.tile)) continue;
      c.distance = Math.hypot(c.x - cam.x, c.z - cam.z);
      if (c.distance - c.radius > c.reach) continue;
      if (c.distance - c.radius > c.shadow * shadowShare && outside(c.x - cam.x, c.y - cam.y, c.z - cam.z, c.radius) && !inMirrors(c.x, c.z, c.radius, MIRROR_FAR)) continue;
      seen.push(c);
    }
    seen.sort((a, b) => a.distance - b.distance);

    let nf = 0;
    for (const c of seen) {
      for (const i of c.items) {
        const t = this.plants[i]!;
        const kind = this.kinds[this.kindOf[i]!]!;
        const top = this.height[i]!;
        const dx = t.x - cam.x;
        const dz = t.z - cam.z;
        const flat = Math.hypot(dx, dz);
        const wide = kind.crown.radius * t.scale * (t.spread ?? 1);
        const lies = this.fallen.size > 0 && this.fallen.has(i);
        if (flat < c.shadow * shadowShare) {
          if (kind.caster.n === kind.caster.matrix.count) this.growCaster(kind.caster);
          this.pose(i, t, kind.caster.matrix, kind.caster.n);
          setStem(kind.caster.stem, kind.caster.n++, t, kind);
          d.casters++;
        }
        const away = outside(dx, t.y + top / 2 - cam.y, dz, Math.max(lies ? top : top / 2, wide * 1.3) + 1);
        if (away && !inMirrors(t.x, t.z, wide, MIRROR_FAR)) continue;
        const k = Math.min((LEVELS.reference / top) * zoom, 2.2);
        const metres = Math.hypot(dx, t.y + top * 0.4 - cam.y, dz);
        const dist = away ? Math.max(metres * k, LEVELS.d1 + 0.01) : metres * k; // only in a mirror: a simple one
        // the camera sits in this crown: most of its leaves go instead of filling the picture
        const h = cam.y - t.y;
        const solid = flat < wide * 0.95 && h > Math.max(kind.crown.from * t.scale, t.stem ?? 0) && h < top ? CAMERA_INSIDE : 1;

        if (!kind.impostor && dist > LEVELS.d1) {
          const f = Math.min(1, (c.reach - metres) / (c.reach * 0.25));
          if (f > 0) {
            this.put(kind.levels[2]!, i, t, f);
            d.low++;
          }
          continue;
        }
        let level = 0;
        let fade = 1;
        for (; level < 3; level++) {
          const end = level === 0 ? LEVELS.d0 : level === 1 ? LEVELS.d1 : LEVELS.d2;
          const start = end * (1 - LEVELS.band);
          if (dist < start) break;
          if (dist < end) {
            fade = Math.max(1 - (dist - start) / (end - start), 0.002);
            break;
          }
        }
        // the shaders make of it how solid parts overlap and blended ones cross over
        const going = fade < 1 ? fade : solid;
        const coming = 1 - fade;
        // the far card always stands upright: a tree that lies keeps its last mesh
        if (lies && level + (fade < 1 ? 1 : 0) > 2) [level, fade] = [2, 1];
        for (let l = level; l <= (fade < 1 ? level + 1 : level); l++) {
          const f = l === level ? going : -coming;
          if (l < 3) {
            this.put(kind.levels[l]!, i, t, f);
            if (l === 0) d.near++;
            else if (l === 1) d.mid++;
            else d.low++;
          } else if (kind.impostor) {
            if (nf === this.farMost) this.farRoom(nf * 2);
            this.farData.setXYZW(nf, kind.impostor.row, kind.impostor.size * t.scale, t.rotation, f);
            this.farTint.setXYZW(nf, t.tint[0], t.tint[1], t.tint[2], t.spread ?? 1);
            // the middle row of the card: which height of the picture, drawn at which height
            const size = kind.impostor.size * t.scale;
            if (t.stem) this.farStem.setXYZ(nf, (kind.crown.leaf * t.scale) / size, t.stem / size, leafOf(t));
            else this.farStem.setXYZ(nf, 0.5, 0.5, leafOf(t));
            const o = nf * 16;
            const a = this.far.instanceMatrix.array;
            a[o] = a[o + 5] = a[o + 10] = a[o + 15] = 1;
            a[o + 4] = this.poses[i * POSE + 5]! / t.scale;
            a[o + 6] = this.poses[i * POSE + 6]! / t.scale;
            a[o + 12] = t.x;
            a[o + 13] = t.y;
            a[o + 14] = t.z;
            nf++;
            d.far++;
          }
        }
      }
    }

    for (const k of this.kinds) {
      for (const b of k.levels) {
        if (b.soft) farFirst(b);
        for (const m of b.meshes) {
          m.count = b.n;
          m.visible = b.n > 0;
        }
        upload(b.matrix, b.n);
        upload(b.tree, b.n);
        upload(b.stem, b.n);
      }
      for (const m of k.caster.meshes) m.visible = k.caster.n > 0;
      upload(k.caster.matrix, k.caster.n);
      upload(k.caster.stem, k.caster.n);
    }
    nf = this.parted(nf);
    this.far.count = nf;
    this.far.visible = nf > 0;
    upload(this.far.instanceMatrix, nf);
    upload(this.farData, nf);
    upload(this.farTint, nf);
    upload(this.farStem, nf);
    d.updateMs = performance.now() - t0;
    this.drawn = d;
    return true;
  }

  private put(b: Batch, i: number, t: TreePlacement, fade: number): void {
    if (b.n === b.matrix.count) this.growBatch(b);
    this.pose(i, t, b.matrix, b.n);
    setStem(b.stem, b.n, t, this.kinds[this.kindOf[i]!]!);
    b.tree.setXYZW(b.n++, t.tint[0], t.tint[1], t.tint[2], fade);
  }

  /** Writes how a plant stands into place `n` of a list. */
  private pose(i: number, t: TreePlacement, to: THREE.InstancedBufferAttribute, n: number): void {
    const a = to.array;
    const from = this.poses;
    const o = n * 16;
    const k = i * POSE;
    a[o] = from[k]!;
    a[o + 2] = from[k + 1]!;
    a[o + 5] = from[k + 2]!;
    a[o + 8] = from[k + 3]!;
    a[o + 10] = from[k + 4]!;
    a[o + 12] = t.x;
    a[o + 13] = t.y;
    a[o + 14] = t.z;
    a[o + 15] = 1;
    // the lists are filled anew all the time: what a fallen tree wrote there must go again
    a[o + 1] = (t.rise ?? 0) * (t.along ?? 0);
    a[o + 9] = 0;
    a[o + 4] = from[k + 5]!;
    a[o + 6] = from[k + 6]!;
    const f = this.fallen.size ? this.fallen.get(i) : undefined;
    if (!f) return;
    turn.makeRotationAxis(axis.set(f.z, 0, -f.x), f.angle).multiply(stood.fromArray(a, o).setPosition(0, 0, 0)).setPosition(t.x, t.y, t.z).toArray(a, o);
  }
}
const [turn, stood, axis] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Vector3()];

/** What the shader needs to prune a crown up: lowest leaf in the model, where it goes, top of the model (all in model space). */
function setStem(a: THREE.InstancedBufferAttribute, n: number, t: TreePlacement, k: Kind): void {
  if (t.stem) a.setXYZW(n, k.crown.leaf, t.stem / t.scale, k.crown.to, leafOf(t));
  else a.setXYZW(n, 0, 0, 0, leafOf(t));
}

const leafOf = (t: TreePlacement): number => (t.leaf ??= leafCode(t.species, t.x, t.z));

const isSoft = (m: THREE.InstancedMesh): boolean => !!(m.material as THREE.Material).userData.soft;
/** Solid levels from near to far, so that near ones hide the rest; blended ones the other way round. */
const order = (m: THREE.InstancedMesh, level: number): void => void (m.renderOrder = isSoft(m) ? SOFT_ORDER + 0.1 * (3 - level) : level + 1);

/** A near tree has other parts below high quality than at high quality (model-trees.ts, `medium`). */
const trim = (m: THREE.InstancedMesh): void => {
  const parts = m.geometry.userData['parts'] as [number, number][] | undefined;
  if (parts) m.geometry.setDrawRange(...parts[LEVELS.detail < 1 ? 0 : 1]!);
};

/** Turns the lists of one level round: they were filled from near to far. */
function farFirst(b: Batch): void {
  for (const list of [b.matrix, b.tree, b.stem]) {
    const a = list.array;
    const s = list.itemSize;
    for (let i = 0, j = b.n - 1; i < j; i++, j--) for (let e = 0; e < s; e++) [a[i * s + e], a[j * s + e]] = [a[j * s + e]!, a[i * s + e]!];
  }
}

const ones = (n: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(1), 4);

function longer<T extends Uint16Array | Float32Array>(from: T, to: T): T {
  to.set(from);
  return to;
}

/** Hangs the lists of copies on a mesh. */
function lists(m: THREE.InstancedMesh, matrix: THREE.InstancedBufferAttribute, tree: THREE.InstancedBufferAttribute, stem: THREE.InstancedBufferAttribute): void {
  m.geometry.setAttribute('aTree', tree);
  m.geometry.setAttribute('aStem', stem);
  m.instanceMatrix = matrix;
}

/** Gives back what meshes hold on the graphics card; three.js makes it anew when they are drawn again. */
function free(meshes: readonly THREE.InstancedMesh[]): void {
  for (const m of meshes) {
    m.geometry.dispose();
    m.dispose();
  }
}

function dynamic(n: number, size: number): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
}

/** The same list with room for twice as many. */
function twice(from: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute {
  const to = dynamic(from.count * 2, from.itemSize);
  (to.array as Float32Array).set(from.array as Float32Array);
  return to;
}

/** Sends only the first `n` entries to the graphics card. */
function upload(a: THREE.BufferAttribute, n: number): void {
  if (n === 0) return;
  a.clearUpdateRanges();
  a.addUpdateRange(0, n * a.itemSize);
  a.needsUpdate = true;
}

/**
 * Card turned to the camera about the upright axis; blends the two nearest of the baked views. `core`: only the closed part of the
 * crown, without small holes and islands; the soft card over it draws the rest.
 */
function farMaterial(atlas: Atlas, soft = false, core = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial(soft ? { map: atlas.color, transparent: true, depthWrite: false, forceSinglePass: true, side: THREE.DoubleSide } : { map: atlas.color, alphaTest: core ? 0.8 : 0.38, alphaToCoverage: true, side: THREE.DoubleSide })
  keepCanvasOpaque(m)
  if (soft) [m.blendSrc, m.blendDst] = [THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor]
  m.customProgramCacheKey = () => `far-cards${soft ? '-soft' : core ? '-core' : ''}`
  const normals = (m.userData.normals = { value: atlas.normal })
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, vegetationUniforms, { uNormals: normals, uEvergreen: { value: atlas.evergreen }, uGrid: { value: new THREE.Vector3(atlas.views, atlas.rows, atlas.blocks ?? 1) } })
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      ${SWAY}
      attribute vec4 aFar; attribute vec4 aTint; attribute vec3 aStem; uniform vec3 uGrid; uniform int uEvergreen; varying float vTurns; varying vec2 vLeaf;
      varying vec4 vUv2; varying float vBlend; varying float vFade; varying vec3 vTint; varying float vRot;`)
      .replace('#include <begin_vertex>', /* glsl */ `
      vec3 origin = instanceMatrix[3].xyz, to = cameraPosition - origin; to.y = 0.0; to = normalize(to);
      vec3 side = vec3(to.z, 0.0, -to.x);
      bool middle = abs(position.y - 0.5) < 0.1; // the row at the foot of the crown, higher for a street tree
      float up = middle ? aStem.y : position.y, seen = middle ? aStem.x : uv.y;
      vec3 transformed = side * position.x * aFar.y * aTint.w + vec3(0.0, up * aFar.y, 0.0) + to * aFar.y * 0.12;
      transformed += plantSway(origin, aFar.y / 22.0, up) * (0.6 * up * up);
      float turn = (atan(to.x, to.z) - aFar.z) / 6.2831853 * uGrid.x;
      float i0 = floor(turn); vBlend = turn - i0;
      vec2 cell = vec2(clamp(uv.x, 0.004, 0.996), (1.0 - seen) * 0.992 + 0.004);
      float row = floor(aFar.x + 0.5), block = floor(row / uGrid.y);
      float v = 1.0 - (row - block * uGrid.y + cell.y) / uGrid.y;
      vUv2 = vec4(((mod(i0, uGrid.x) + cell.x) / uGrid.x + block) / uGrid.z, v, ((mod(i0 + 1.0, uGrid.x) + cell.x) / uGrid.x + block) / uGrid.z, v);
      vTurns = row < 32.0 && ((uEvergreen >> int(row)) & 1) == 1 ? 0.0 : 1.0; vLeaf = vec2(aStem.z, seen);
      vFade = aFar.w; vTint = aTint.rgb; vRot = aFar.z;`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform sampler2D uNormals; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uLeafFill; uniform float uWinter; uniform vec3 uYear; varying float vTurns; varying vec2 vLeaf; ${LEAF_YEAR}${EVERGREEN} varying vec4 vUv2; varying float vBlend; varying float vFade; varying vec3 vTint; varying float vRot;`)
      .replace('#include <alphatest_fragment>', soft ? 'diffuseColor.a = min(diffuseColor.a * min(abs(vFade), 1.0) * (vTurns > 0.5 && uWinter < 0.5 ? uYear.z : 1.0), 1.0); if (diffuseColor.a < 0.012) discard;' : `#include <alphatest_fragment>\n${thinOut('vUv2.xy * vec2(textureSize(map, 0)) / 4.0', 'vTint', 'min(2.0 * abs(vFade), 1.0) * (vTurns > 0.5 && uWinter < 0.5 ? leafHangs(vLeaf.x, uYear) : 1.0)')}`)
      .replace('#include <map_fragment>', /* glsl */ `
      float bl = smoothstep(0.3, 0.7, vBlend);
      vec4 texA = texture2D(map, vUv2.xy), texB = texture2D(map, vUv2.zw);
      vec4 tx = mix(texA, texB, bl); tx.rgb = mix(texA.rgb * texA.a, texB.rgb * texB.a, bl) / max(tx.a, 0.01);
      vec2 tl = vUv2.xy * vec2(textureSize(map, 0)); float lod = max(0.0, 0.5 * log2(max(dot(dFdx(tl), dFdx(tl)), dot(dFdy(tl), dFdy(tl)))));
      ${core ? 'tx.a = mix(texture2D(map, vUv2.xy, 1.5).a, texture2D(map, vUv2.zw, 1.5).a, bl);' : ''}
      tx.a *= 1.0 + ${soft ? '0.0' : '0.08'} * lod;
      // a bare tree is not green: neither the tint of the leaves nor the light through them is for it
      float leafy = smoothstep(0.0, 0.02, tx.g - tx.r); // trunk and boughs are in the picture too: no leaf tint and no light through them
      diffuseColor *= vec4(tx.rgb * mix(vec3(0.85), vTint, leafy), tx.a);
      // trunk and boughs stand in the shade of their own leaves; trees this far away throw none
      if (uWinter < 0.5) diffuseColor.rgb *= mix(0.42, 1.0, smoothstep(0.0, 0.02, tx.g - tx.r));
      // the picture holds trunk and boughs too: only what is green turns
      if (vTurns > 0.5 && uWinter < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, leafYear(diffuseColor.rgb, vLeaf.x, 0.25 + vLeaf.y * 0.85, uYear), smoothstep(0.0, 0.02, tx.g - tx.r));
      ${isOn('greenFamily') ? 'if (vTurns < 0.5) diffuseColor.rgb = evergreen(diffuseColor.rgb, uWinter);' : ''}`)
      .replace('#include <normal_fragment_begin>', /* glsl */ `
      vec3 nt = mix(texture2D(uNormals, vUv2.xy).xyz, texture2D(uNormals, vUv2.zw).xyz, bl) * 2.0 - 1.0;
      float cr = cos(vRot), sr = sin(vRot);
      vec3 normal = normalize((viewMatrix * vec4(cr * nt.x + sr * nt.z, nt.y, -sr * nt.x + cr * nt.z, 0.0)).xyz), nonPerturbedNormal = normal;`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
      { vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float through = pow(saturate(dot(-L, geometryViewDir) * 0.5 + 0.5), 3.0) * 0.3 + 0.16 * saturate(0.5 - 0.5 * dot(normal, L));
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.25, 1.2, 0.45) * uSunColor * through * 0.35 * leafy; reflectedLight.indirectDiffuse += diffuseColor.rgb * uLeafFill * BRDF_Lambert(vec3(1.0)) * 3.0 * leafy; }`)
  }
  return m
}
