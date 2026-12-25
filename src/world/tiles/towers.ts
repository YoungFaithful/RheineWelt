// Tall things are solid for whoever flies, also where the squares below have no solids (rules.ts, `high`): everything
// that reaches higher than such a flight can be. A landmark is as its far form shows it (the bridge pylons too), a
// house its outline with a flat roof. Only while he is in the air, and only until the square brings the real walls.
import type * as THREE from 'three';
import type { GroundAt, TileData } from '../../core/types';
import type { SolidMesh } from '../../player/physics';
import { meshesOf } from '../meshes';
import { skylineGeometry, tallHouses } from '../overview/skyline';
import type { Triangles } from './solids';

/** Metres over the ground: lower things are left to the squares, which are solid below `AIR.low`. */
export const TOWER = 70;
/** Metres to whoever flies: more than 20 s at 250 km/h. */
const REACH = 1500;
/** So near a landmark a house of the map data is the landmark itself. */
const SAME = 60;

export interface Tower extends Triangles {
  id: string;
  x: number;
  z: number;
}

interface Sink {
  openTile(id: string): void;
  addMesh(id: string, m: SolidMesh): void;
  detachTile(id: string): (n: number) => boolean;
}

/** The triangles of some meshes in world metres. */
function solidOf(root: THREE.Object3D): Triangles {
  root.updateWorldMatrix(true, true);
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const m of meshesOf(root)) {
    const p = m.geometry.getAttribute('position');
    const first = vertices.length / 3;
    const e = m.matrixWorld.elements;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      for (let k = 0; k < 3; k++) vertices.push(e[k]! * x + e[4 + k]! * y + e[8 + k]! * z + e[12 + k]!);
    }
    const index = m.geometry.index;
    for (let i = 0; i < (index?.count ?? p.count); i++) indices.push(first + (index ? index.getX(i) : i));
  }
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

export function towersOf(tiles: readonly Pick<TileData, 'buildings'>[], marks: readonly { name: string; x: number; z: number; far: THREE.Object3D }[], groundAt: GroundAt): Tower[] {
  const out: Tower[] = [];
  for (const m of marks) {
    const solid = solidOf(m.far);
    let top = -Infinity;
    for (let i = 1; i < solid.vertices.length; i += 3) top = Math.max(top, solid.vertices[i]!);
    if (top - (groundAt(m.x, m.z) ?? 0) >= TOWER) out.push({ id: `tower ${m.name}`, x: m.x, z: m.z, ...solid });
  }
  const known = [...out];
  for (const t of tiles) {
    for (const h of tallHouses({ buildings: t.buildings.filter((b) => b.h >= TOWER) })) {
      const [x, z] = [h.ring[0]!, h.ring[1]!];
      if (known.some((k) => Math.hypot(k.x - x, k.z - z) < SAME)) continue;
      const g = skylineGeometry([h], groundAt);
      out.push({ id: `tower ${out.length}`, x, z, vertices: g.getAttribute('position').array as Float32Array, indices: Uint32Array.from(g.index!.array) });
    }
  }
  return out;
}

export class Towers {
  private there = new Set<Tower>();

  constructor(readonly list: readonly Tower[], private sink: Sink) {}

  /** `flies`: somebody is in the air at (x, z). True when something came or went. */
  update(flies: boolean, x: number, z: number, isSolid: (x: number, z: number) => boolean): boolean {
    let changed = false;
    for (const t of this.list) {
      const wanted = flies && Math.hypot(t.x - x, t.z - z) < REACH && !isSolid(t.x, t.z);
      if (wanted === this.there.has(t)) continue;
      changed = true;
      if (wanted) {
        this.there.add(t);
        this.sink.openTile(t.id);
        this.sink.addMesh(t.id, { vertices: t.vertices, indices: Uint32Array.from(t.indices), kind: 'building' });
      } else {
        this.there.delete(t);
        this.sink.detachTile(t.id)(Infinity);
      }
    }
    return changed;
  }

  /** The names of those that are solid now. */
  names(): string[] {
    return [...this.there].map((t) => t.id);
  }
}
