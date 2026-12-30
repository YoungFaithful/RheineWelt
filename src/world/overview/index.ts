// The far view: the whole south of the city as simple tiles (ground with aerial photo, blocks,
// crowns, water) around the detailed world. Display only: no collision, no streets.
// Data and format: public/overview (a link to the output of tools/bake/full_area/overview.py), FORMAT.md there.
//
// A tile comes either from here or from the detailed world, never from both: `setNear` names the detailed
// ones. Only while a detailed tile is not whole do houses from here stand on its ground, and trees until it has its own.
// Which tiles are held is decided in rules.ts; fetching and unpacking happens
// in worker.ts. three.js calls `update(camera)` once per picture because of `isLOD`.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import type { GroundAt } from '../../core/types';
import type { Field } from '../fields/data';
import { fieldsShown } from '../fields/tiles';
import { read } from '../files';
import { still } from '../meshes';
import { FAR_BLOCKS_ORDER, roofPhoto, type RoofPhoto } from '../photo-roofs';
import { crownGeometry, farCrownGeometry } from './crown';
import { snapBorder, type MeshData, type OverviewManifest, type OverviewTileInfo } from './format';
import type { RiverLevel } from '../../water/level';
import { riverTint } from '../../water/level/tint';
import { farBlocks, farEnd, farGround, farLand, farTrees, farWater, TO_HORIZON, treeEnd } from './materials';
import { loadLand } from './land';
import { drawingMirror } from '../mirror-view';
import { FAR, aloft, dropTile, farParts, isEye, photoBudget, photoBytes, photoSize, tileDistance, treesReach, wantedTiles, type FarQuality, type FarSpec, type NearTiles } from './rules';
import { facingUp } from './skyline';
import type { FarAnswer, FarRequest } from './worker';

interface Tile {
  info: OverviewTileInfo;
  group: THREE.Group;
  ground: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  trees: THREE.InstancedMesh | null;
  /** Is it near enough for tree shapes? */
  wooded: boolean;
  px: number;
  /** Are the farm fields in its photo? */
  painted: boolean;
  /** Is it nearer than the end of the far view? */
  within: boolean;
  /** The same photo for the roofs of its blocks (switch `photoRoofs`). */
  roofs: RoofPhoto | null;
}

interface WaterPiece {
  tile: string;
  index: number[];
}

export interface OverviewStats {
  held: number;
  shown: string[];
  pending: number;
  /** Tiles that this place wants and that are not here yet. */
  missing: number;
  /** Bytes of the photos on the graphics card now, and the most this quality level allows. */
  photoBytes: number;
  photoBudget: number;
  /** Longest time one far tile took on the main thread, ms. */
  worstMs: number;
  errors: number;
}

/** At most this many tiles come in per second while the game runs. */
const PER_SECOND = 6;
const IN_FLIGHT = 3;
/** In the air more of them come into sight: so many a second, and on their way at once. */
const AIR = { perSecond: 20, inFlight: 8, seconds: 8 };
/** Metres to a tile from where its trees have the simple shape. */
const SIMPLE_TREES = 350;
/** The land beyond the data reaches this many tiles further. */
const RIM = 9;

function toGeometry(d: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3, true));
  g.setIndex(new THREE.BufferAttribute(d.position.length / 3 > 65535 ? d.index : Uint16Array.from(d.index), 1));
  g.computeBoundingBox();
  g.boundingSphere = g.boundingBox!.getBoundingSphere(new THREE.Sphere());
  return g;
}

export class Overview extends THREE.Object3D {
  readonly isLOD = true;
  readonly autoUpdate = true;
  private spec: FarSpec = FAR.medium;
  private quality: FarQuality = 'medium';
  /** Somebody is in the air: how fast he goes, m/s. */
  private air: { vx: number; vz: number } | null = null;
  private tiles = new Map<string, Tile>();
  private near: NearTiles = { whole: new Set(), laid: new Set(), grown: new Set(), standby: new Set() };
  /** Tiles that stay for now, whatever the distance, and the photo each needs. */
  private kept = new Map<string, 256 | 512>();
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private ticket = 0;
  /** What is on its way: ticket → tile and photo size. */
  private pending = new Map<number, { info: OverviewTileInfo; px: 256 | 512; shapes: boolean; painted: boolean }>();
  private arrived: FarAnswer[] = [];
  private failed = new Map<string, number>();
  private blocksMaterial = farBlocks();
  private treesMaterial = farTrees();
  private crown = crownGeometry();
  private farCrown = farCrownGeometry();
  private water: THREE.Mesh | null = null;
  private pieces: WaterPiece[] = [];
  private land: THREE.Mesh;
  private landCells: { id: string; corners: [number, number, number, number] }[] = [];
  private lastTile = 0;
  private lastPick = 0;
  private lastUpdate = 0;
  private picked: OverviewTileInfo[] = [];
  private frustum = new THREE.Frustum();
  private viewMatrix = new THREE.Matrix4();
  private box = new THREE.Box3();
  private worstMs = 0;
  /** Blocks that came during the last picture: seen from the next on, once the look (look.ts) knows their material. Drawn before, each costs a second program. */
  private unlit: THREE.Object3D[] = [];
  /** A photo is being laid out (src/photo/): what has come is shown at once, whatever a picture then costs. */
  hurry = false;
  private errors = 0;

  /** The farm fields that reach into a tile (switch `fields`): painted into its photo. Set before the first tile is asked for. */
  farm: ((x0: number, z0: number) => Field[]) | null = null;

  static async create(base: string, renderer: THREE.WebGLRenderer | null, groundAt: GroundAt): Promise<Overview> {
    const json = async (name: string): Promise<unknown> => (await read(`${base}/${name}`)).json();
    const land = TO_HORIZON ? loadLand().catch((e: unknown) => console.warn('overview: no map of the far land', e)) : null;
    const [manifest, water] = await Promise.all([json('manifest.json'), json('water.json'), land]);
    return new Overview(base, manifest as OverviewManifest, (water as { water: { tile: string; y: number; rings: number[][] }[] }).water, renderer, groundAt);
  }

  private constructor(
    private base: string,
    readonly manifest: OverviewManifest,
    water: { tile: string; y: number; rings: number[][] }[],
    private renderer: THREE.WebGLRenderer | null,
    private groundAt: GroundAt,
  ) {
    super();
    this.name = 'overview';
    this.matrixAutoUpdate = false;
    this.worker.onmessage = (e: MessageEvent<FarAnswer>) => this.arrived.push(e.data);
    this.land = this.makeLand();
    this.add(this.land);
    this.makeWater(water);
  }

  setQuality(q: FarQuality): void {
    this.quality = q;
    this.spec = this.air ? aloft(FAR[q]) : FAR[q];
    farEnd.value = this.spec.far;
    if (!this.lastUpdate) treeEnd.value = this.spec.trees; // from the first picture on it moves there: `update`
    this.lastPick = 0;
  }

  /** Somebody goes this fast (m/s), in the air or not: from there one sees farther, and gets there sooner. */
  travel(vx: number, vz: number, flies: boolean): void {
    const was = !!this.air;
    this.air = flies ? { vx, vz } : null;
    if (was !== flies) this.setQuality(this.quality);
  }

  /** What the detailed world shows; the parts of the tiles held here follow in the same picture. */
  setNear(near: NearTiles): void {
    const { whole, laid } = this.near;
    const same = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((id) => b.has(id));
    const changed = !same(near.whole, whole) || !same(near.laid, laid);
    const grown = !same(near.grown, this.near.grown);
    this.near = near;
    if (grown && !changed) for (const t of this.tiles.values()) this.showParts(t);
    if (changed) {
      for (const [id, t] of this.tiles) {
        if (farParts(id, near).held) this.showParts(t);
        else this.release(id);
      }
      this.fillWater();
      this.fillLand();
      // the ground of a tile that has just come is exact now: its neighbours here lie down on it
      const size = this.manifest.tileSize;
      const own = this.manifest.tiles.filter((t) => this.grounded(t.id) && !whole.has(t.id) && !laid.has(t.id));
      for (const t of this.tiles.values()) if (own.some((o) => Math.abs(o.x0 - t.info.x0) <= size && Math.abs(o.z0 - t.info.z0) <= size)) this.join(t);
    }
    this.lastPick = 0;
  }

  /** Has the detailed world ground here, with its water? Then none is drawn from here. */
  private grounded(id: string): boolean {
    return this.near.whole.has(id) || this.near.laid.has(id);
  }

  private showParts(t: Tile): void {
    const { ground, houses, trees } = farParts(t.info.id, this.near);
    t.group.visible = t.within && houses;
    t.ground.visible = ground;
    if (t.trees) t.trees.visible = t.wooded && trees;
  }

  /** Whether a tile can be shown from here at once (or is too far away to be seen, or not in the data). */
  ready(id: string, x: number, z: number): boolean {
    if (this.tiles.has(id) || (this.failed.get(id) ?? 0) > 2) return true;
    const info = this.manifest.tiles.find((t) => t.id === id);
    return !info || tileDistance(info, x, z) > this.spec.far;
  }

  /** Holds the tiles within `reach` of some ways, at most half of what this quality has; their photos do not change size. */
  hold(ways: readonly ((x: number, z: number) => number)[], reach: number): void {
    const size = this.manifest.tileSize;
    const list = !ways.length ? [] : this.manifest.tiles.map((t) => ({ id: t.id, d: Math.max(0, Math.min(...ways.map((w) => w(t.x0 + size / 2, t.z0 + size / 2))) - size / 2) }));
    this.kept = new Map(list.filter((t) => t.d < reach).sort((a, b) => a.d - b.d).slice(0, this.spec.tiles / 2).map((t) => [t.id, photoSize(t.d, this.spec, 0)]));
    this.lastPick = 0;
  }

  /** Is all of that here? */
  holding(): boolean {
    const covered = this.covered();
    return [...this.kept].every(([id, px]) => covered.has(id) || (this.failed.get(id) ?? 0) > 2 || (this.tiles.get(id)?.px ?? 0) >= px);
  }

  /** Detailed tiles that are not held here. */
  private covered(): ReadonlySet<string> {
    const { whole, standby } = this.near;
    return standby.size ? new Set([...whole].filter((id) => !standby.has(id))) : whole;
  }

  /** Before the game starts: fetches what lies within `reach` of a place, as fast as it goes. */
  async prepare(x: number, z: number, reach: number): Promise<void> {
    const near = this.manifest.tiles.filter((t) => !this.near.whole.has(t.id) && tileDistance(t, x, z) < Math.min(reach, this.spec.far));
    for (const t of near) this.request(t, photoSize(tileDistance(t, x, z), this.spec, 0), true);
    const end = performance.now() + 20000;
    const ids = new Set(near.map((t) => t.id));
    while ([...this.pending.values()].some((p) => ids.has(p.info.id)) && performance.now() < end) {
      while (this.arrived.length) this.take(this.arrived.shift()!);
      await new Promise((r) => setTimeout(r, 5));
    }
    this.fillLand();
  }

  update(camera: THREE.Camera): void {
    if (!isEye(camera, drawingMirror)) return;
    const now = performance.now();
    treeEnd.value = this.hurry ? this.spec.trees : treesReach(treeEnd.value, this.spec.trees, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    for (const o of this.unlit.splice(0)) o.visible = true;
    if (this.arrived.length && (this.hurry || now - this.lastTile > 1000 / (this.air ? AIR.perSecond : PER_SECOND))) {
      this.lastTile = now;
      do this.take(this.arrived.shift()!);
      while (this.hurry && this.arrived.length);
      if (this.hurry) this.pick(camera);
      else this.worstMs = Math.max(this.worstMs, performance.now() - now);
    } else if (now - this.lastPick > 200) {
      this.lastPick = now;
      this.pick(camera);
    }
  }

  stats(): OverviewStats {
    let bytes = 0;
    const shown: string[] = [];
    for (const [id, t] of this.tiles) {
      bytes += photoBytes(t.px);
      if (t.group.visible) shown.push(id);
    }
    return { held: this.tiles.size, shown, pending: this.pending.size, missing: this.picked.filter((t) => !this.tiles.has(t.id)).length, photoBytes: bytes, photoBudget: photoBudget(this.spec), worstMs: this.worstMs, errors: this.errors };
  }

  // ── what is held and shown ─────────────────────────────────────────────────────────
  private pick(camera: THREE.Camera): void {
    const eye = camera.position;
    this.frustum.setFromProjectionMatrix(this.viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const inView = (t: OverviewTileInfo): boolean => {
      this.box.min.set(t.x0, t.minY - 1, t.z0);
      this.box.max.set(t.x0 + 500, t.maxY + 60, t.z0 + 500);
      return this.frustum.intersectsBox(this.box);
    };
    const covered = this.covered();
    const ahead = this.air && { x: eye.x + this.air.vx * AIR.seconds, z: eye.z + this.air.vz * AIR.seconds };
    this.picked = wantedTiles(this.manifest.tiles, eye, inView, this.spec, covered, ahead);
    if (this.kept.size) this.picked = [...new Set([...this.picked, ...this.manifest.tiles.filter((t) => this.kept.has(t.id) && !covered.has(t.id))])];
    const wanted = new Set(this.picked.map((t) => t.id));
    for (const [id, t] of this.tiles) {
      if (dropTile(t.info, eye, this.spec, covered, this.tiles.size - this.kept.size, wanted)) {
        this.release(id);
        continue;
      }
      const d = tileDistance(t.info, eye.x, eye.z);
      t.within = d < this.spec.far;
      t.wooded = d < treeEnd.value;
      this.showParts(t);
      if (t.trees) t.trees.geometry = d < SIMPLE_TREES ? this.crown : this.farCrown;
    }
    const busy = new Set([...this.pending.values()].map((p) => p.info.id));
    // missing tiles first, then photos in the wrong size
    for (const shapes of [true, false]) {
      for (const info of this.picked) {
        if (this.pending.size >= (this.air || this.hurry ? AIR.inFlight : IN_FLIGHT)) break;
        const t = this.tiles.get(info.id);
        if (t && this.near.laid.has(info.id)) continue; // its photo does not show
        if (!!t === shapes || busy.has(info.id) || (this.failed.get(info.id) ?? 0) > 2) continue;
        const least = this.kept.get(info.id);
        const px = least ? (Math.max(least, t?.px ?? 0) as 256 | 512) : photoSize(tileDistance(info, eye.x, eye.z), this.spec, t?.px ?? 0);
        if (shapes || t!.px !== px || (t!.painted !== fieldsShown() && this.farm?.(info.x0, info.z0).length)) this.request(info, px, shapes);
      }
    }
    this.fillLand();
  }

  private request(info: OverviewTileInfo, px: 256 | 512, shapes: boolean): void {
    const ticket = ++this.ticket;
    const painted = fieldsShown();
    this.pending.set(ticket, { info, px, shapes, painted });
    const q: FarRequest = { ticket, url: new URL(`${this.base}/${info.id}`, location.href).href, x0: info.x0, z0: info.z0, px, shapes, ...(this.farm && painted && { fields: this.farm(info.x0, info.z0) }) };
    this.worker.postMessage(q);
  }

  private take(a: FarAnswer): void {
    const p = this.pending.get(a.ticket);
    this.pending.delete(a.ticket);
    if (!p) return void a.photo?.close();
    if (a.error || !a.photo) {
      this.errors++;
      this.failed.set(p.info.id, (this.failed.get(p.info.id) ?? 0) + 1);
      console.warn('overview: far tile not loaded', p.info.id, a.error);
      return;
    }
    const old = this.tiles.get(p.info.id);
    if (this.covered().has(p.info.id) || (!p.shapes && !old) || (p.shapes && old)) return a.photo.close(); // no longer needed
    const photo = this.makePhoto(a.photo);
    if (old) {
      const m = old.ground.material;
      m.map!.dispose();
      m.map = photo;
      if (old.roofs) old.roofs.photo.value = photo;
      old.px = p.px;
      old.painted = p.painted;
      return;
    }
    const group = new THREE.Group();
    group.name = `far tile ${p.info.id}`;
    const g = toGeometry(a.ground!);
    g.setAttribute('uv', new THREE.BufferAttribute(a.ground!.uv, 2));
    const ground = still(new THREE.Mesh(g, farGround(photo)), 'far ground', 'receive');
    group.add(ground);
    const roofs = isOn('photoRoofs') && a.blocks!.index.length ? roofPhoto(photo, p.info.x0, p.info.z0, this.manifest.tileSize) : null;
    if (a.blocks!.index.length) {
      const b = toGeometry(a.blocks!);
      b.setAttribute('color', new THREE.BufferAttribute(a.blocks!.color, 3, true));
      const blocks = still(new THREE.Mesh(b, roofs ? farBlocks(roofs) : this.blocksMaterial), 'far blocks', 'none');
      group.add(blocks);
      if (roofs) {
        blocks.renderOrder = FAR_BLOCKS_ORDER;
        blocks.visible = false;
        this.unlit.push(blocks);
      }
    }
    let trees: THREE.InstancedMesh | null = null;
    if (a.trees!.count) {
      trees = still(new THREE.InstancedMesh(this.crown, this.treesMaterial, 0), 'far trees', 'none');
      trees.instanceMatrix = new THREE.InstancedBufferAttribute(a.trees!.matrix, 16);
      trees.instanceColor = new THREE.InstancedBufferAttribute(a.trees!.color, 3, true);
      trees.count = a.trees!.count;
      const box = g.boundingBox!.clone();
      box.max.y += 45;
      trees.boundingBox = box.expandByScalar(8);
      trees.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      group.add(trees);
    }
    group.matrixAutoUpdate = false;
    const tile: Tile = { info: p.info, group, ground, trees, wooded: false, px: p.px, painted: p.painted, within: true, roofs };
    this.showParts(tile);
    this.join(tile);
    this.tiles.set(p.info.id, tile);
    this.add(group);
    this.lastPick = 0;
  }

  private makePhoto(bitmap: ImageBitmap): THREE.Texture {
    const t = new THREE.Texture(bitmap);
    t.flipY = false; // already turned by the worker
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    t.onUpdate = () => bitmap.close(); // on the graphics card now
    this.renderer?.initTexture(t);
    return t;
  }

  private join(t: Tile): void {
    const P = t.ground.geometry.getAttribute('position') as THREE.BufferAttribute;
    if (snapBorder(P.array as Float32Array, this.groundAt)) P.needsUpdate = true;
  }

  private release(id: string): void {
    const t = this.tiles.get(id);
    if (!t) return;
    this.tiles.delete(id);
    this.remove(t.group);
    for (const o of t.group.children as THREE.Mesh[]) if (o !== t.trees) o.geometry.dispose();
    t.trees?.dispose();
    if (t.roofs) for (const o of t.group.children as THREE.Mesh[]) if (o.name === 'far blocks') (o.material as THREE.Material).dispose();
    t.ground.material.map!.dispose();
    t.ground.material.dispose();
  }

  // ── water and the land beyond ──────────────────────────────────────────────────────
  private makeWater(list: { tile: string; y: number; rings: number[][] }[]): void {
    const pos: number[] = [];
    for (const w of list) {
      if (!w.rings.length) continue;
      const first = pos.length / 3;
      for (const r of w.rings) for (let i = 0; i < r.length; i += 2) pos.push(r[i]!, w.y, r[i + 1]!);
      const index = facingUp(w.rings).map((i) => first + i);
      this.pieces.push({ tile: w.tile, index });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const up = new Int8Array(pos.length);
    for (let k = 1; k < up.length; k += 3) up[k] = 127;
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3, true));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const room = this.pieces.reduce((n, p) => n + p.index.length, 0);
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(room), 1).setUsage(THREE.DynamicDrawUsage));
    this.water = still(new THREE.Mesh(g, farWater()), 'far water', 'none');
    this.add(this.water);
    this.fillWater();
  }

  /** The far river rises and falls with the level (switch `riverLevel`), and a flood shows on the land it gets to. */
  follow(level: RiverLevel): void {
    const { river } = level;
    const g = this.water!.geometry;
    const own = g.getAttribute('position').array as Float32Array;
    const known = new Set(this.manifest.tiles.map((t) => t.id));
    const more: number[] = [];
    for (const tile of river.tiles) {
      if (!known.has(tile)) continue;
      const index: number[] = [];
      for (const [x0, x1, z0, z1] of river.strips(tile)) {
        const n = (own.length + more.length) / 3;
        const y = river.surface((x0 + x1) / 2, (z0 + z1) / 2);
        more.push(x0, y, z0, x1, y, z0, x0, y, z1, x1, y, z1);
        index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
      }
      this.pieces.push({ tile, index });
    }
    const still = new Float32Array(own.length + more.length);
    still.set(own);
    still.set(more, own.length);
    const moves = new Uint8Array(still.length / 3);
    for (let k = 0; k < own.length / 3; k++) {
      const [x, y, z] = [own[k * 3]!, own[k * 3 + 1]!, own[k * 3 + 2]!];
      moves[k] = river.has(`${Math.floor(x / river.size)}_${Math.floor(z / river.size)}`) && Math.abs(y - river.surface(x, z)) < 0.6 ? 1 : 0;
    }
    const position = new THREE.BufferAttribute(still.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    const up = new Int8Array(still.length);
    for (let k = 1; k < up.length; k += 3) up[k] = 127;
    g.setAttribute('position', position);
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.pieces.reduce((n, p) => n + p.index.length, 0)), 1).setUsage(THREE.DynamicDrawUsage));
    g.computeBoundingBox();
    g.boundingBox!.expandByVector(new THREE.Vector3(0, 6, 0));
    g.boundingSphere = g.boundingBox!.getBoundingSphere(new THREE.Sphere());
    const material = this.water!.material as THREE.MeshStandardMaterial;
    const clear = material.color.clone();
    const set = (): void => {
      const { rise } = level;
      // below its own level the far ground of the river is in the way: it lies one metre under the surface
      const by = Math.max(-0.9, rise);
      for (let k = 0; k < moves.length; k++) {
        const flood = k * 3 >= own.length;
        position.array[k * 3 + 1] = flood ? (rise > 0.3 ? still[k * 3 + 1]! + rise : -100) : still[k * 3 + 1]! + (moves[k] ? by : 0);
      }
      position.needsUpdate = true;
      const [r, green, b, much] = riverTint.value.toArray();
      material.color.copy(clear).lerp(new THREE.Color(r, green, b), much);
    };
    level.onChange.push(set);
    set();
    this.fillWater();
  }

  /** Only the water of tiles without detailed ground, which draws its own, also when it is laid ahead. */
  private fillWater(): void {
    // one list, written anew: a new one for every tile that comes or goes leaves the old one on the graphics chip
    const g = this.water!.geometry;
    const index = g.index!;
    let n = 0;
    for (const p of this.pieces) {
      if (this.grounded(p.tile)) continue;
      (index.array as Uint32Array).set(p.index, n);
      n += p.index.length;
    }
    g.setDrawRange(0, n);
    index.needsUpdate = true;
  }

  /** One coarse sheet, below the lowest ground, for every cell without a tile: beyond the data and until a tile has come. */
  private makeLand(): THREE.Mesh {
    const { tiles, tileSize: s } = this.manifest;
    const ix = tiles.map((t) => Math.round(t.x0 / s));
    const iz = tiles.map((t) => Math.round(t.z0 / s));
    const [i0, i1] = [Math.min(...ix) - RIM, Math.max(...ix) + RIM + 1];
    const [j0, j1] = [Math.min(...iz) - RIM, Math.max(...iz) + RIM + 1];
    const w = i1 - i0 + 1;
    const h = j1 - j0 + 1;
    let y = new Float32Array(w * h).fill(NaN);
    tiles.forEach((t, k) => {
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const n = (iz[k]! + b - j0) * w + ix[k]! + a - i0;
        y[n] = Math.min(Number.isNaN(y[n]!) ? Infinity : y[n]!, t.minY - 0.5);
      }
    });
    while (y.some(Number.isNaN)) {
      const next = y.slice();
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          if (!Number.isNaN(y[j * w + i]!)) continue;
          let [sum, n] = [0, 0];
          for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
            if (i + a < 0 || i + a >= w || j + b < 0 || j + b >= h) continue;
            const v = y[(j + b) * w + i + a]!;
            if (!Number.isNaN(v)) [sum, n] = [sum + v, n + 1];
          }
          if (n) next[j * w + i] = sum / n;
        }
      }
      y = next;
    }
    const pos = new Float32Array(w * h * 3);
    for (let k = 0; k < w * h; k++) pos.set([((k % w) + i0) * s, y[k]!, (Math.floor(k / w) + j0) * s], k * 3);
    for (let j = 0; j < h - 1; j++) {
      for (let i = 0; i < w - 1; i++) this.landCells.push({ id: `${i + i0}_${j + j0}`, corners: [j * w + i, j * w + i + 1, (j + 1) * w + i, (j + 1) * w + i + 1] });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(this.landCells.flatMap(({ corners: [a, b, c, d] }) => [a, c, b, b, c, d]));
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(this.landCells.length * 6), 1).setUsage(THREE.DynamicDrawUsage));
    return still(new THREE.Mesh(g, farLand()), 'far land', 'none');
  }

  private landKey = '';
  private fillLand(): void {
    let key = '';
    for (const [id, t] of this.tiles) if (t.group.visible) key += id;
    key += `|${[...this.near.whole, ...this.near.laid].join()}`;
    if (key === this.landKey) return;
    this.landKey = key;
    const index = this.land.geometry.index!;
    let n = 0;
    for (const { id, corners: [a, b, c, d] } of this.landCells) {
      if (this.grounded(id) || this.tiles.get(id)?.group.visible) continue;
      (index.array as Uint16Array).set([a, c, b, b, c, d], n);
      n += 6;
    }
    this.land.geometry.setDrawRange(0, n);
    index.needsUpdate = true;
  }
}
