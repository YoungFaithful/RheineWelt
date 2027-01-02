// Decks that the bake has laid too low, put at their height as a tile is read: the drawn model and the solid one. Where three ways meet
// high up on a footbridge, the bake takes the meeting for the end of a road and brings each deck down to the ground there.
// What to lift is content of the region: content/bridges/levels.json. The world folder stays as it is.
import * as THREE from 'three';
import data from '@region/content/bridges/levels.json';
import { isOn } from '../core/switches';
import type { Triangles } from './tiles/solids';

export interface DeckLevel {
  way: string;
  tiles: string[];
  /** Half the width within which a corner belongs to the deck. */
  half: number;
  /** [x, z, height of the deck as baked, height it should have] along its middle. */
  points: number[][];
}

/** What belongs to a deck: from its underside to the top of its railing, metres from its surface (on a steep piece a railing stands over the lower end). Piers below keep their feet. */
const UNDER = 1.6;
const OVER = 2.6;

const decksIn = (tile: string): DeckLevel[] => (isOn('deckLevels') ? (data.decks as DeckLevel[]).filter((d) => d.tiles.includes(tile)) : []);

/**
 * By how much a corner goes up. Where two decks meet, the one counts on whose surface the corner lies. `most` = how far over the
 * deck it may end: two steep decks that met at an angle stood in each other.
 */
export function liftAt(decks: readonly DeckLevel[], x: number, y: number, z: number, most = Infinity): number {
  let best = Infinity;
  let lift = 0;
  for (const { points, half } of decks) {
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, az, was, is] = points[i] as [number, number, number, number];
      const [bx, bz, wasB, isB] = points[i + 1] as [number, number, number, number];
      if (Math.abs(x - ax) > half + 2 || Math.abs(z - az) > half + 2) continue;
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const off = Math.hypot(x - ax - dx * t, z - az - dz * t);
      const over = y - was - (wasB - was) * t;
      if (off > half || over < -UNDER || over > OVER) continue;
      const far = off + Math.max(0, -over, over - 1.1) * 2;
      if (far < best) {
        best = far;
        lift = is - was + (isB - is - wasB + was) * t;
        if (lift > 0.5) lift = Math.min(lift, lift + most - over);
      }
    }
  }
  return lift;
}

/** The solid triangles of a tile with its decks at their height. */
export function liftSolids(tile: string, solids: Triangles | null): Triangles | null {
  const decks = decksIn(tile);
  if (!solids || !decks.length) return solids;
  const v = solids.vertices.slice();
  for (let i = 0; i < v.length; i += 3) v[i + 1]! += liftAt(decks, v[i]!, v[i + 1]!, v[i + 2]!);
  return { ...solids, vertices: v };
}

/** The same for a drawn part. `matrix` = its place in the world. Its heights become plain numbers, for the file's own steps end at the file's edge. */
export function liftPart(tile: string, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, kind: string): void {
  const decks = decksIn(tile);
  if (!decks.length) return;
  const at = geometry.getAttribute('position');
  const back = matrix.clone().invert();
  const p = new THREE.Vector3();
  const most = kind.startsWith('path_') ? 0.02 : kind === 'steel_rail' ? 1.1 : 0.12;
  let moved: Float32Array | null = null;
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    const up = liftAt(decks, p.x, p.y, p.z, most);
    if (!up) continue;
    moved ??= Float32Array.from({ length: at.count * 3 }, (_, k) => at.getComponent(Math.floor(k / 3), k % 3));
    p.y += up;
    p.applyMatrix4(back).toArray(moved, i * 3);
  }
  if (!moved) return;
  geometry.setAttribute('position', new THREE.BufferAttribute(moved, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}
