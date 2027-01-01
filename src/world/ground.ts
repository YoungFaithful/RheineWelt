// The visible ground of one tile, built from the same height grid and the same
// cell diagonal as `groundAt` and the physics heightfield.
import pondLevels from '@region/content/water/pond-levels.json';
import * as THREE from 'three';
import { isOn } from '../core/switches';
import type { BarrierLine, GroundAt, WaterShape } from '../core/types';
import { noteBank } from '../water/bank-line';
import { hasLevel, noteCauses } from '../water/bank-causes';
import { levelsInSteps, noteSheet, waterSheet, type WaterLevels } from '../water/flat-water';
import { overWater } from '../water/over-level';
import { boundsOfTiles, type HeightTile } from './heightgrid';
import { geometryOf, still } from './meshes';
import { makeLandMaterial } from './surfaces';
import { atOnce, type Steps } from './tiles/pace';
import type { TileSink } from './tiles/stream';

const WALLS = new Set(['retaining_wall', 'wall', 'city_wall']);
const levels = (): boolean => isOn('waterLevel') && isOn('waterBanks');

/** `water`: the waters on and round the tile; the shader keeps them in their beds (switch `waterBanks`); `barriers`: walls among them end the sheet of water. */
export const buildGroundGeometry = (...a: Parameters<typeof groundInSteps>): THREE.BufferGeometry => atOnce(groundInSteps(...a));

/** Rows of the grid in one step. */
const ROWS = 32;

/** The same in short steps, for a tile that comes in while pictures are drawn. */
export function* groundInSteps(t: HeightTile, groundAt: GroundAt, water: readonly WaterShape[] = [], barriers: readonly BarrierLine[] = []): Steps<THREE.BufferGeometry> {
  const s = t.samples;
  const n = s - 1;
  const step = t.size / n;
  const pos = new Float32Array(s * s * 3);
  const uv = new Float32Array(s * s * 2);
  const nrm = new Float32Array(s * s * 3);
  // slopes from neighbours across tile borders, so light does not show the seams
  const h = (x: number, z: number, fallback: number): number => groundAt(x, z) ?? fallback;
  for (let j = 0; j < s; j++) {
    if (j % ROWS === ROWS - 1) yield;
    for (let i = 0; i < s; i++) {
      const k = j * s + i;
      const x = t.x0 + i * step;
      const z = t.z0 + j * step;
      const y = t.heights[k]!;
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
      uv[k * 2] = i / n;
      uv[k * 2 + 1] = 1 - j / n;
      const dx = (h(x + step, z, y) - h(x - step, z, y)) / (2 * step);
      const dz = (h(x, z + step, y) - h(x, z - step, y)) / (2 * step);
      const inv = 1 / Math.hypot(dx, 1, dz);
      nrm[k * 3] = -dx * inv;
      nrm[k * 3 + 1] = inv;
      nrm[k * 3 + 2] = -dz * inv;
    }
  }
  yield;
  const idx = new Uint32Array(n * n * 6);
  let o = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * s + i; // (i, j)
      const b = a + 1; // (i+1, j)
      const c = a + s; // (i, j+1)
      const d = c + 1; // (i+1, j+1)
      // diagonal b–c, as in Rapier's heightfield and in sampleTile()
      idx[o++] = a;
      idx[o++] = c;
      idx[o++] = b;
      idx[o++] = b;
      idx[o++] = c;
      idx[o++] = d;
    }
  }
  yield;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // without water the attribute is left out: the shader then reads 0
  const walls = barriers.filter((b) => WALLS.has(b.kind)).map((b) => b.line);
  const level = levels() ? yield* levelsInSteps(water, t, groundAt, walls, isOn('pondBeds'), isOn('pondBeds') ? pondLevels.ponds : {}) : null;
  yield;
  // the bed of a pond is drawn under its level; who walks there still walks on the surveyed heights
  if (level && isOn('pondBeds')) level.over.forEach((o, k) => o < 0 && (pos[k * 3 + 1] = Math.min(pos[k * 3 + 1]!, level.level[k]! + o)));
  const over = level ? level.over : isOn('waterBanks') && !levels() ? overWater(water, t, groundAt) : null;
  if (level) g.userData.waterLevels = level;
  if (level && (isOn('calmWater') || isOn('bankPlants'))) noteCauses(level, water, walls, t);
  if (level && !isOn('calmWater')) delete level.rough; // the plants only ask for stone
  if (level && isOn('calmWater')) {
    // on the ground the attribute of the sheet says 0 = not the sheet, and in its last place where the bank is stone
    const causes = new Uint8Array(s * s * 4);
    level.stone!.forEach((v, k) => (causes[k * 4 + 3] = Math.round(255 * v)));
    g.setAttribute('waterSheet', new THREE.BufferAttribute(causes, 4, true));
  }
  yield;
  if (over) g.setAttribute('waterOver', new THREE.BufferAttribute(over, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** The waters whose shore is drawn as a strip of gravel: with `calmWater` only those without a level, as the others end in turf. */
export function painted(ground: THREE.Mesh, t: HeightTile, water: readonly WaterShape[]): readonly WaterShape[] {
  const w = ground.geometry.userData.waterLevels as WaterLevels | undefined;
  return isOn('calmWater') ? water.filter((s) => !hasLevel(w, t, s)) : water;
}

/**
 * The water of a tile as a flat sheet at its level (switch `waterLevel`), null without. It is drawn with the ground's own
 * material, so it needs no shader program of its own; the attribute `waterSheet` tells it from the ground.
 * `solid`: it also carries whoever is on the water, for as long as it is drawn.
 */
export function buildWater(ground: THREE.Mesh, t: HeightTile, solid?: { id: string; sink: Pick<TileSink, 'openTile' | 'addMesh' | 'removeTile'> }): THREE.Mesh | null {
  const w = ground.geometry.userData.waterLevels as WaterLevels | undefined;
  delete ground.geometry.userData.waterLevels;
  const s = w && waterSheet(w, t);
  if (!s) return null;
  const uv: number[] = [];
  for (let i = 0; i < s.position.length; i += 3) uv.push((s.position[i]! - t.x0) / t.size, 1 - (s.position[i + 2]! - t.z0) / t.size);
  const g = geometryOf({ position: [s.position, 3], uv: [uv, 2], waterOver: [s.over, 1], waterSheet: [s.sheet, 4] }, s.index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.computeBoundingBox();
  g.addEventListener('dispose', noteSheet(w, t));
  if (solid) {
    const id = `${solid.id} water`;
    solid.sink.openTile(id);
    solid.sink.addMesh(id, { vertices: Float32Array.from(s.position), indices: Uint32Array.from(s.index), kind: 'ground' });
    g.addEventListener('dispose', () => solid.sink.removeTile(id));
  }
  if (isOn('bankPlants')) g.addEventListener('dispose', noteBank(w, t));
  const m = still(new THREE.Mesh(g, ground.material), 'water sheet', 'receive');
  return m;
}

/**
 * Cuts a tile's ground into `per` x `per` pieces that share its corner points, so that the pieces
 * outside the picture are skipped (one tile is 125,000 triangles; most of it lies behind or
 * beside the camera). Call after the index is final (the streets take triangles out first).
 */
export function chunkGround(ground: THREE.Mesh, x0: number, z0: number, size: number, per = 4): THREE.Group {
  const geo = ground.geometry;
  const P = geo.getAttribute('position');
  const index = geo.index!.array;
  const lists: number[][] = Array.from({ length: per * per }, () => []);
  const cell = (v: number, from: number): number => Math.min(per - 1, Math.max(0, Math.floor(((v - from) / size) * per)));
  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [index[k]!, index[k + 1]!, index[k + 2]!];
    const x = (P.getX(a) + P.getX(b) + P.getX(c)) / 3;
    const z = (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3;
    lists[cell(z, z0) * per + cell(x, x0)]!.push(a, b, c);
  }
  const group = new THREE.Group();
  group.name = ground.name;
  const v = new THREE.Vector3();
  for (const list of lists) {
    if (!list.length) continue;
    const g = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geo.attributes)) g.setAttribute(name, attribute);
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(list), 1));
    // the size of the piece, from its own corners only (the shared points span the whole tile)
    const box = new THREE.Box3();
    for (const i of list) box.expandByPoint(v.fromBufferAttribute(P, i));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    group.add(still(new THREE.Mesh(g, ground.material), 'ground piece', ground.userData.shadow));
  }
  return group;
}

/**
 * Flat land beyond the loaded area, at the height of the edge, fading into the fog.
 * It hides the hard end of the world; nobody can walk there (invisible wall).
 */
export function buildApron(tiles: HeightTile[], groundAt: GroundAt, reach: number, color: THREE.ColorRepresentation): THREE.Mesh {
  const { x0, x1, z0, z1 } = boundsOfTiles(tiles);
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const ring: [number, number][] = [];
  const step = 10;
  for (let x = x0; x < x1; x += step) ring.push([x, z0]);
  for (let z = z0; z < z1; z += step) ring.push([x1, z]);
  for (let x = x1; x > x0; x -= step) ring.push([x, z1]);
  for (let z = z1; z > z0; z -= step) ring.push([x0, z]);
  const pos: number[] = [];
  const idx: number[] = [];
  let mean = 0;
  for (const [x, z] of ring) mean += (groundAt(x, z) ?? 40) / ring.length;
  ring.forEach(([x, z], k) => {
    const y = (groundAt(x, z) ?? mean) - 0.02;
    const f = reach / Math.max(Math.abs(x - cx), Math.abs(z - cz));
    pos.push(x, y, z, cx + (x - cx) * f, mean, cz + (z - cz) * f);
    const a = k * 2;
    const b = ((k + 1) % ring.length) * 2;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  });
  const g = geometryOf({ position: [pos, 3] }, idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, makeLandMaterial(color));
  m.name = 'apron';
  m.userData.shadow = 'none';
  return m;
}
