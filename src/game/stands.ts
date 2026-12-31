// What stands at a place so that it reads as one: a bakery shop front on the nearest wall.
// Placeholders built from boxes; the field `prop` of a place picks one.
import * as THREE from 'three';
import { builder, lettering } from '../core/shapes';
import type { GroundAt, Place, PlaceProp } from '../core/types';
import { wallAlong } from './facade';

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });

/** How far behind the spawn point a wall is looked for. */
const WALL_REACH = 4;

/** They stand flat against a wall, so nothing here is solid by itself. */
export function buildStands(scene: THREE.Scene, places: Iterable<Place>, groundAt: GroundAt): void {
  for (const p of places) {
    if (!p.prop) continue;
    const back = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading)); // away from where the person looks
    const y = groundAt(p.x, p.z) ?? 0;
    const g = BUILD[p.prop]();
    g.name = `place ${p.id}`;
    const wall = wallAlong(scene, new THREE.Vector3(p.x, y + 1.1, p.z), back, WALL_REACH);
    if (!wall) {
      console.warn(`place ${p.id}: no wall within ${WALL_REACH} m behind it for a "${p.prop}"`);
      continue;
    }
    g.position.set(wall.point.x + wall.normal.x * 0.02, 0, wall.point.z + wall.normal.z * 0.02);
    g.position.y = groundAt(wall.point.x + wall.normal.x * 0.4, wall.point.z + wall.normal.z * 0.4) ?? y;
    g.rotation.y = Math.atan2(-wall.normal.x, -wall.normal.z);
    scene.add(g);
  }
}

/** Every one faces −z, its back at z = 0, its foot at y = 0. */
const BUILD: Record<PlaceProp, () => THREE.Group> = { bakery };

function bakery(): THREE.Group {
  const g = new THREE.Group();
  const { add, box } = builder(g);
  const frame = mat(0x6b4326);
  const glass = mat(0x34414a, { roughness: 0.12 });
  box(3.9, 2.75, 0.1, 0, 1.37, -0.03, frame);
  box(2.3, 1.55, 0.04, -0.6, 1.5, -0.09, glass);
  box(0.95, 2.2, 0.05, 1.3, 1.12, -0.09, mat(0x8a5a34));
  box(0.7, 1.2, 0.03, 1.3, 1.5, -0.12, glass);
  box(0.05, 0.3, 0.06, 0.93, 1.15, -0.14, mat(0xc9b26a, { metalness: 0.7, roughness: 0.35 }));
  // loaves and cake in the window
  const crust = mat(0xb9793a);
  const loaf = new THREE.CapsuleGeometry(0.09, 0.2, 4, 10).rotateZ(Math.PI / 2);
  for (let r = 0; r < 2; r++) {
    box(2.2, 0.03, 0.16, -0.6, 0.98 + r * 0.55, -0.16, frame);
    for (let i = 0; i < 5; i++) add(loaf, crust, -1.5 + i * 0.45, 1.08 + r * 0.55, -0.17).scale.y = 0.8;
  }
  const cream = mat(0xf0dfb8);
  const awn = mat(0xc4762f);
  for (let i = 0; i < 13; i++) box(0.3, 0.03, 1.0, -1.8 + i * 0.3, 2.62, -0.5, i % 2 ? cream : awn).rotation.x = -0.3;
  sign(g, 'Backstube Morgenrot', 3.6, 0.42, 0, 3.05, -0.06, '#6b4326', '#ffe2a8');
  return g;
}

function sign(g: THREE.Group, text: string, w: number, h: number, x: number, y: number, z: number, back: string, front: string): void {
  const height = Math.round((1024 * h) / w);
  const map = lettering(text, 1024, height, back, front, Math.round(height * 0.62), height * 0.54, 1024 * 0.94);
  const face = new THREE.MeshStandardMaterial({ map, roughness: 0.7 });
  const { add, box } = builder(g);
  box(w + 0.08, h + 0.08, 0.06, x, y, z, mat(0x2b2520));
  add(new THREE.PlaneGeometry(w, h), face, x, y, z - 0.04).rotation.y = Math.PI; // planes look along +z, places along −z
}
