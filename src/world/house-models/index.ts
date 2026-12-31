// Single houses with a model of their own (switch `houseModels`, docs/dev/house-models.md), each in two levels. They wear the
// materials of the baked houses and the glass of the landmarks: no shader program of their own. Parts named `lay` are laid
// on the ground of the world. Files are asked for when the player comes near.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxCollision } from '../../core/types';
import { dataUrl } from '../../core/base';
import type { Physics, SolidMesh } from '../../player/physics';
import { houseMaterial, type MatMeta } from '../houses';
import { LAYER_DETAIL } from '../look';
import { farCaster, meshesOf, still, trianglesOf } from '../meshes';
import { paneMaterial } from '../stations/benrath/load';
import { setTrodden } from '../vegetation/trodden';
import type { World } from '../world';
import { HOUSES, trodden, type HouseModel } from './plan';

/** Metres: the detailed level is asked for, shown and left again; the simple one shows up to the end of the loaded tiles. */
const NEAR = { ask: 160, show: 95, leave: 105 };
const FAR = 700;
/** How much of what lies behind it a pane of the canopy covers. */
const PANE = 0.3;
/** Metres from the edge of a pavement within which the ground rises to it. */
const SLOPE = 0.3;
/** Lies on the ground and throws no shadow: the coarse fields of the far level would draw their edges on the near one. */
const FLAT = new Set(['paving', 'gravel']);

interface Placed {
  house: HouseModel;
  far: THREE.Group | null;
  near: THREE.Group | null;
  asked: { far: boolean; near: boolean };
  shown: boolean;
  root: THREE.Group;
}

export class HouseModels {
  private readonly group = new THREE.Group();
  private readonly placed: Placed[];
  private scales: Promise<Record<string, THREE.Material>> | null = null;
  private readonly casterMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

  constructor(scene: THREE.Scene, private readonly world: World, private readonly physics: Physics, private readonly anisotropy: number, houses: readonly HouseModel[] = HOUSES) {
    this.group.name = 'house models';
    this.placed = houses.map((house) => ({ house, far: null, near: null, asked: { far: false, near: false }, shown: false, root: new THREE.Group() }));
    for (const p of this.placed) {
      p.root.visible = false;
      this.group.add(p.root);
      setTrodden(`house model ${p.house.id}`, trodden(p.house));
    }
    scene.add(this.group);
  }

  /** The houses' materials, and the slate in scale pattern that none of them has. */
  private async wardrobe(): Promise<Record<string, THREE.Material>> {
    this.scales ??= (async () => {
      const base = dataUrl('/textures/house-models');
      const meta = (await (await fetch(`${base}/materials.json`)).json()) as Record<string, MatMeta>;
      return Object.fromEntries(await Promise.all(Object.entries(meta).map(async ([name, m]) => [name, await houseMaterial(base, name, m, this.anisotropy, true)] as const)));
    })();
    const [own, shared] = [await this.scales, this.world.stream!.houses!.mats];
    let glass: THREE.Material | null = null;
    for (const mark of this.world.landmarks) if ((glass ??= mark.wearing('glass'))) break;
    return { ...shared, ...own, glass: glass ?? shared.trim!, paving: shared.trim!, pane: paneMaterial() };
  }

  private async load(p: Placed, level: 'far' | 'near'): Promise<void> {
    const [gltf, wears] = await Promise.all([new GLTFLoader().loadAsync(dataUrl(`/models/house-models/${p.house[level]}`)), this.wardrobe()]);
    gltf.scene.updateMatrixWorld(true);
    const [x, y, z] = p.house.at as [number, number, number];
    const by = new Map<string, THREE.BufferGeometry[]>();
    for (const o of meshesOf(gltf.scene)) {
      const material = (o.material as THREE.Material).name;
      const g = plain(o.geometry, o.matrixWorld, material === 'pane' ? PANE : null);
      if (o.name.startsWith('lay')) {
        const at = g.getAttribute('position');
        for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) + this.top(x + at.getX(i), z + at.getZ(i), y) - y);
      }
      by.set(material, [...(by.get(material) ?? []), g]);
    }
    const made = new THREE.Group();
    const place = new THREE.Matrix4().makeTranslation(x, y, z);
    for (const [material, list] of by) {
      const g = list.length > 1 ? mergeGeometries(list) : list[0]!;
      if (material === 'glass') g.setAttribute('pane', g.getAttribute('uv'));
      g.computeBoundingBox();
      g.computeBoundingSphere();
      const mesh = still(new THREE.Mesh(g, wears[material] ?? wears.trim), `${p.house.id} ${material}`, material === 'pane' ? 'none' : level === 'near' && !FLAT.has(material) ? 'both' : 'receive');
      mesh.matrix.copy(place);
      if (level === 'near') mesh.layers.set(LAYER_DETAIL);
      else if (!FLAT.has(material)) p.root.add(farCaster(g, this.casterMat, place));
      made.add(mesh);
    }
    made.visible = false;
    p.root.add(made);
    p[level] = made;
    if (level !== 'far') return;
    if (p.house.whole) this.harden(p, [...by.values()].flat());
    else this.physics.addObstacles(`house model ${p.house.id}`, this.solids(p.house));
  }

  /** The simple level as something solid: nothing is left of the baked house. */
  private harden(p: Placed, parts: readonly THREE.BufferGeometry[]): void {
    const id = `house model ${p.house.id}`;
    this.physics.openTile(id);
    this.physics.addMesh(id, solidOf(parts, p.house.at as [number, number, number]));
  }

  /** The ground as it is drawn: behind a pavement a strip of green rises to its edge, so the highest within a step counts. */
  private top(x: number, z: number, otherwise: number): number {
    const ground = this.world.groundAt(x, z);
    if (ground === null) return otherwise;
    let top = ground;
    for (const [dx, dz] of [[0, 0], [SLOPE, 0], [-SLOPE, 0], [0, SLOPE], [0, -SLOPE]] as const) top = Math.max(top, this.world.standAt(x + dx, z + dz, ground + 0.4) ?? ground);
    return top;
  }

  private solids(h: HouseModel): BoxCollision[] {
    return h.solid.map(({ a, b, half, high }) => {
      const [x, z] = [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
      const y0 = this.world.groundAt(x, z) ?? h.at[1]!;
      const [dx, dz] = [b[0]! - a[0]!, b[1]! - a[1]!];
      return { x, z, y0: y0 - 0.1, y1: y0 + high, hx: Math.hypot(dx, dz) / 2, hz: half, rotation: Math.atan2(-dz, dx) };
    });
  }

  private ask(p: Placed, level: 'far' | 'near'): void {
    if (p.asked[level]) return;
    p.asked[level] = true;
    this.load(p, level).catch((e: unknown) => console.warn(`house model ${p.house.id}: no ${level} level`, e));
  }

  /** Once per picture. */
  update(eye: THREE.Vector3): void {
    if (!this.world.stream?.houses) return;
    for (const p of this.placed) {
      const [x, , z] = p.house.at as [number, number, number];
      const far = Math.hypot(eye.x - x, eye.z - z);
      p.root.visible = far < (p.house.seen ?? FAR) && this.world.isLoaded(x, z);
      if (!p.root.visible) continue;
      this.ask(p, 'far');
      if (far < NEAR.ask) this.ask(p, 'near');
      p.shown = !!p.near && far < (p.shown ? NEAR.leave : NEAR.show);
      if (p.near) p.near.visible = p.shown;
      if (p.far) p.far.visible = !p.shown;
    }
  }

  state(): { id: string; level: 'near' | 'far' | null; triangles: number; draws: number }[] {
    return this.placed.map((p) => {
      const now = !p.root.visible ? null : p.shown ? p.near : p.far;
      const meshes = now ? meshesOf(now) : [];
      return { id: p.house.id, level: now ? (p.shown ? 'near' : 'far') : null, triangles: meshes.reduce((n, m) => n + trianglesOf(m.geometry), 0), draws: meshes.length };
    });
  }
}

/** Triangles of all parts in the world, for the physics. */
export function solidOf(parts: readonly THREE.BufferGeometry[], [x, y, z]: readonly [number, number, number]): SolidMesh {
  const vertices = new Float32Array(parts.reduce((n, g) => n + g.getAttribute('position').count * 3, 0));
  const indices: number[] = [];
  let first = 0;
  for (const g of parts) {
    const at = g.getAttribute('position');
    for (let i = 0; i < at.count; i++) vertices.set([at.getX(i) + x, at.getY(i) + y, at.getZ(i) + z], (first + i) * 3);
    for (let i = 0; i < g.index!.count; i++) indices.push(first + g.index!.getX(i));
    first += at.count;
  }
  return { vertices, indices: Uint32Array.from(indices), kind: 'building' };
}

/** Metres instead of the file's whole numbers, so that parts can be laid on the ground and joined. */
function plain(from: THREE.BufferGeometry, matrix: THREE.Matrix4, alpha: number | null): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const at = from.getAttribute('position');
  const v = new THREE.Vector3();
  const place = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) v.fromBufferAttribute(at, i).applyMatrix4(matrix).toArray(place, i * 3);
  g.setAttribute('position', new THREE.BufferAttribute(place, 3));
  for (const [name, size] of [['normal', 3], ['uv', 2], ['color', 4]] as const) {
    const a = from.getAttribute(name);
    const list = name === 'uv' ? new Float32Array(a.count * size) : name === 'color' ? new Uint8Array(a.count * size) : new Int8Array(a.count * size);
    const times = name === 'uv' ? 1 : name === 'color' ? 255 : 127;
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) list[i * size + k] = Math.round((name === 'color' && k === 3 && alpha !== null ? alpha : a.getComponent(i, k)) * times);
    g.setAttribute(name, new THREE.BufferAttribute(list, size, name !== 'uv'));
  }
  return g.setIndex(from.index);
}
