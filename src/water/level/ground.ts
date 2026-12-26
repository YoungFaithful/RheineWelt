// The drawn and the solid ground of the river's tiles, made to follow the level (index.ts). A tile keeps its points and
// its material for good: only the numbers in its arrays change, and only when the level has moved by a step.
import * as THREE from 'three';
import type { TileCollision } from '../../core/types';
import type { RiverLevel } from './index';

/** Metres the river may go up or down: the pieces of the ground are looked for that much higher and lower. */
const ROOM = 6;
/** What the shader gets for deep water: with a small number the edge of the water on a steep bank lies at the water, not half way up. */
const WET = 0.05;

interface Drawn {
  geometry: THREE.BufferGeometry;
  /** Up and down of the ground as surveyed. */
  slopes: Float32Array;
  /** Triangles that lie under streets and are not drawn: over them the water has to be. */
  under: Uint32Array | null;
  cover: THREE.Mesh | null;
}

export class RiverGround {
  private drawn = new Map<string, Drawn>();

  constructor(private level: RiverLevel, solid: { removeTile(id: string): void; addTile(t: TileCollision): void }, openings?: (t: { x0: number; z0: number; size: number }) => TileCollision['openings']) {
    level.onShape = (id) => {
      const s = level.shaped(id);
      if (!s) return;
      solid.removeTile(`${id} ground`);
      solid.addTile({ id: `${id} ground`, ...s.now, buildingVertices: null, buildingIndices: null, openings: openings?.(s.now) });
      this.draw(id);
    };
  }

  /** Before the streets take their triangles out of the ground's index. */
  begin(id: string, ground: THREE.Mesh): void {
    const s = this.level.shaped(id);
    if (!s) return;
    const g = ground.geometry;
    const water = new THREE.BufferAttribute(new Float32Array(s.water.length), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aWater', water);
    (g.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.drawn.set(id, { geometry: g, slopes: (g.getAttribute('normal').array as Float32Array).slice(), under: null, cover: null });
  }

  /** The ground is in its pieces: what the streets took out is kept for the water. */
  finish(id: string, ground: THREE.Mesh, pieces: THREE.Group, samples: number): void {
    const d = this.drawn.get(id);
    if (!d) return;
    for (const p of pieces.children as THREE.Mesh[]) {
      p.geometry.boundingBox?.expandByVector(new THREE.Vector3(0, ROOM, 0));
      if (p.geometry.boundingSphere) p.geometry.boundingSphere.radius += ROOM;
    }
    d.under = missing(ground.geometry.index!.array, samples);
    if (d.under.length) {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(d.geometry.attributes)) g.setAttribute(name, a);
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(d.under.length), 1).setUsage(THREE.DynamicDrawUsage));
      g.boundingBox = new THREE.Box3().setFromBufferAttribute(d.geometry.getAttribute('position') as THREE.BufferAttribute).expandByVector(new THREE.Vector3(0, ROOM, 0));
      g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
      d.cover = new THREE.Mesh(g, ground.material);
      d.cover.name = 'water over streets';
      d.cover.userData.shadow = 'receive';
      d.cover.matrixAutoUpdate = false;
      pieces.add(d.cover);
    }
    this.draw(id);
  }

  gone(id: string): void {
    this.drawn.delete(id);
  }

  private draw(id: string): void {
    const s = this.level.shaped(id);
    const d = this.drawn.get(id);
    if (!s || !d) return;
    const [P, N, W] = ['position', 'normal', 'aWater'].map((n) => d.geometry.getAttribute(n) as THREE.BufferAttribute) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
    const { heights } = s.now;
    for (let k = 0; k < heights.length; k++) {
      P.array[k * 3 + 1] = heights[k]!;
      W.array[k] = Math.min(WET, s.water[k]!);
      const flat = s.water[k]! > 0;
      N.array[k * 3] = flat ? 0 : d.slopes[k * 3]!;
      N.array[k * 3 + 1] = flat ? 1 : d.slopes[k * 3 + 1]!;
      N.array[k * 3 + 2] = flat ? 0 : d.slopes[k * 3 + 2]!;
    }
    // beside the water the river may have no say (behind a wall): there it ends at once, or it would be drawn up or down the slope
    const row = Math.round(Math.sqrt(heights.length));
    for (let k = 0; k < heights.length; k++) {
      if (s.water[k]! <= 0) continue;
      const i = k % row;
      for (const [di, dk] of [[-1, -1], [1, 1], [0, -row], [0, row], [1, 1 - row], [-1, row - 1]] as const) {
        const o = k + dk;
        if (i + di < 0 || i + di >= row || o < 0 || o >= heights.length || s.water[o] !== 0) continue;
        W.array[o] = Math.min(W.array[o]!, -Math.max(0.3, Math.abs(heights[o]! - heights[k]!)));
      }
    }
    for (const a of [P, N, W]) a.needsUpdate = true;
    if (!d.cover || !d.under) return;
    const index = d.cover.geometry.index!;
    let n = 0;
    for (let t = 0; t < d.under.length; t += 3) {
      const [a, b, c] = [d.under[t]!, d.under[t + 1]!, d.under[t + 2]!];
      if (s.water[a]! <= 0 && s.water[b]! <= 0 && s.water[c]! <= 0) continue;
      index.array[n++] = a;
      index.array[n++] = b;
      index.array[n++] = c;
    }
    d.cover.geometry.setDrawRange(0, n);
    d.cover.visible = n > 0;
    index.needsUpdate = true;
  }
}

/** The triangles of a tile's full ground (`buildGroundGeometry`) that are not in this index. */
export function missing(index: ArrayLike<number>, samples: number): Uint32Array {
  const n = samples - 1;
  const there = new Uint8Array(n * n * 2);
  for (let t = 0; t < index.length; t += 3) {
    // (a, c, b) and (b, c, d) of a cell, a = its corner in the north-west
    const [p, q, r] = [index[t]!, index[t + 1]!, index[t + 2]!];
    const first = q - p === samples && r - p === 1;
    const a = first ? p : p - 1;
    if (!first && (q - a !== samples || r - a !== samples + 1)) continue;
    there[(Math.floor(a / samples) * n + (a % samples)) * 2 + (first ? 0 : 1)] = 1;
  }
  const out: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * samples + i;
      if (!there[(j * n + i) * 2]) out.push(a, a + samples, a + 1);
      if (!there[(j * n + i) * 2 + 1]) out.push(a + 1, a + samples, a + samples + 1);
    }
  }
  return Uint32Array.from(out);
}
