// The one place where repeated objects — lamps, benches, bins, parked cars — are put into the
// world from a list. (Plants have their own drawing: src/world/vegetation/.)
//
// Every model has up to three detail levels by distance. The copies are sorted once, at
// loading time, into square cells of CELL_SIZE metres; each cell holds one instanced mesh per
// shape and level, and while the camera moves only whole cells are switched on and off.
// Nothing is rebuilt while playing.
import * as THREE from 'three';
import type { Models } from '../core/models';
import type { GroundAt } from '../core/types';
import { type Box, cellKey, growBox, noBox, showLevel } from './cells';
import { meshesOf, still } from './meshes';
import { breathe } from './tiles/pace';
import { type Shape, type ShapeLevel, codedShape, unknownShape } from './shapes';

/** One object in `props.json` or from the tile layers (contract: docs/contracts/world.md). */
export interface PropInstance {
  /** Model id from public/models/manifest.json, section "props". */
  model: string;
  x: number;
  z: number;
  /** Height above sea level; default: on the ground. */
  y?: number;
  /** Turn around the vertical axis as a heading in radians; default 0. */
  rotation?: number;
  /** Size factor; default 1. */
  scale?: number;
  /** True = placed by a rule, not surveyed (`furniture.json`). */
  invented?: boolean;
}

export interface PropStats {
  /** Copies per model id. */
  models: Record<string, number>;
  /** How many of all copies are invented. */
  invented: number;
  cells: number;
  meshes: number;
  /** Cell groups drawn per level at the moment, and milliseconds of the last switch. */
  shown: number[];
  updateMs: number;
}

/** The copies in one cell that switch at the same distances. */
interface CellSet {
  /** The list this set came with. */
  owner: string;
  box: Box;
  limits: readonly number[];
  current: number;
  levels: THREE.InstancedMesh[][];
}

interface Batch {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  shadow: ShapeLevel['shadow'];
  name: string;
  matrices: THREE.Matrix4[];
}

export class PropLayer {
  readonly group = new THREE.Group();
  count = 0;
  readonly stats: PropStats = { models: {}, invented: 0, cells: 0, meshes: 0, shown: [], updateMs: 0 };
  private sets: CellSet[] = [];
  private lastX = Infinity;
  private lastY = Infinity;
  private lastZ = Infinity;

  constructor(
    private models: Models,
    private groundAt: GroundAt,
  ) {
    this.group.name = 'props';
  }

  /** Replaces everything shown by the given list. */
  async set(list: PropInstance[]): Promise<void> {
    for (const o of this.group.children) (o as THREE.InstancedMesh).dispose();
    this.group.clear();
    this.sets = [];
    this.count = 0;
    this.stats.models = {};
    this.stats.invented = 0;
    this.stats.cells = this.stats.meshes = 0;
    await this.add('', list);
  }

  /** Adds the objects of one tile; `into`: a group of its own for them (default: `group`). */
  async add(owner: string, list: PropInstance[], into: THREE.Group = this.group): Promise<void> {
    this.count += list.length;

    const shapes = new Map<string, Shape>();
    for (const id of new Set(list.map((p) => p.model))) shapes.set(id, await this.shape(id));

    this.lastX = Infinity;
    const cells = new Set<string>();
    const sets = new Map<string, CellSet & { batches: Map<string, Batch>[] }>();
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (const p of list) {
      const shape = shapes.get(p.model)!;
      this.stats.models[p.model] = (this.stats.models[p.model] ?? 0) + 1;
      if (p.invented) this.stats.invented++;
      const limits = shape.map((l) => l.to);
      const cell = cellKey(p.x, p.z);
      cells.add(cell);
      const key = `${cell}|${limits.join()}`;
      let set = sets.get(key);
      if (!set) {
        set = { owner, box: noBox(), limits, current: -1, levels: [], batches: limits.map(() => new Map<string, Batch>()) };
        sets.set(key, set);
      }
      const y = p.y ?? this.groundAt(p.x, p.z) ?? 0;
      scale.setScalar(p.scale ?? 1);
      q.setFromAxisAngle(up, p.rotation ?? 0);
      pos.set(p.x, y, p.z);
      const m = new THREE.Matrix4().compose(pos, q, scale);
      growBox(set.box, p.x, y, p.z);
      shape.forEach((level, i) => {
        for (const part of level.parts) {
          // models that share a shape at this level share the draw call too
          const id = `${part.geometry.uuid}|${Array.isArray(part.material) ? part.material.map((x) => x.uuid).join() : part.material.uuid}`;
          let batch = set.batches[i]!.get(id);
          if (!batch) {
            batch = { geometry: part.geometry, material: part.material, shadow: level.shadow, name: `${p.model}:${i}`, matrices: [] };
            set.batches[i]!.set(id, batch);
          }
          batch.matrices.push(part.matrix ? m.clone().multiply(part.matrix) : m);
        }
      });
    }

    let meshes = 0;
    for (const set of sets.values()) {
      await breathe();
      set.levels = set.batches.map((batches) =>
        [...batches.values()].map((b) => {
          const mesh = makeInstanced(b);
          mesh.visible = false;
          into.add(mesh);
          meshes++;
          return mesh;
        }),
      );
      this.sets.push(set);
    }
    this.stats.cells += cells.size;
    this.stats.meshes += meshes;
    this.lastX = Infinity;
  }

  /** Lets go of the objects added under this name; the caller frees their meshes. */
  forget(owner: string): void {
    this.sets = this.sets.filter((s) => s.owner !== owner);
  }

  /** Switches cells to the level for the camera's distance; costs nothing while it stands still. */
  update(camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements;
    const x = e[12]!;
    const y = e[13]!;
    const z = e[14]!;
    if (Math.abs(x - this.lastX) + Math.abs(y - this.lastY) + Math.abs(z - this.lastZ) < 1) return;
    const t0 = performance.now();
    this.lastX = x;
    this.lastY = y;
    this.lastZ = z;
    const shown: number[] = [];
    for (const s of this.sets) {
      const level = showLevel(s, s.limits, x, y, z);
      shown[level] = (shown[level] ?? 0) + 1;
    }
    this.stats.shown = Array.from(shown, (n) => n ?? 0);
    this.stats.updateMs = performance.now() - t0;
  }

  /** The model files named in the manifest; farther levels without a file keep the shape built in code. */
  private async shape(id: string): Promise<Shape> {
    const coded = codedShape(id);
    const files: Shape = (await this.models.propLevels(id)).map((f) => ({ parts: partsOf(f.object), to: f.to, shadow: f.shadow }));
    const last = files[files.length - 1]?.to ?? 0;
    const shape = [...files, ...(coded ?? []).slice(files.length).filter((l) => l.to > last)];
    return shape.length ? shape : unknownShape();
  }
}

function partsOf(root: THREE.Object3D): ShapeLevel['parts'] {
  root.updateMatrixWorld(true);
  return meshesOf(root).map((m) => ({ geometry: m.geometry, material: m.material, matrix: m.matrixWorld.clone() }));
}

function makeInstanced(b: Batch): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(b.geometry, b.material, b.matrices.length);
  b.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.computeBoundingSphere();
  return still(mesh, b.name, b.shadow ? 'both' : 'receive');
}
