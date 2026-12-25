// What stands at a place so that it reads as one: a small kiosk, a bakery shop front on the
// nearest wall. Placeholders built from boxes; the field `prop` of a place picks one.
import * as THREE from 'three';
import { builder, lettering } from '../core/shapes';
import type { BoxCollision, GroundAt, Place, PlaceProp } from '../core/types';
import { wallAlong } from './facade';

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });

/** How far behind the spawn point a wall is looked for. */
const WALL_REACH = 4;

/** Returns the solid boxes of what was built, for the player's physics. */
export function buildStands(scene: THREE.Scene, places: Iterable<Place>, groundAt: GroundAt): BoxCollision[] {
  const solid: BoxCollision[] = [];
  for (const p of places) {
    if (!p.prop) continue;
    const back = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading)); // away from where the person looks
    const y = groundAt(p.x, p.z) ?? 0;
    const g = BUILD[p.prop]();
    g.name = `place ${p.id}`;
    if (p.prop === 'kiosk') {
      g.position.set(p.x + back.x * 1.45, y, p.z + back.z * 1.45);
      g.rotation.y = p.heading;
      g.position.y = Math.min(y, groundAt(g.position.x, g.position.z) ?? y);
      // the hut: 2.8 wide, 2.0 deep, its middle 1 m behind its front; the counter stays open
      solid.push({ x: g.position.x + back.x * 1.0, z: g.position.z + back.z * 1.0, y0: g.position.y - 0.3, y1: g.position.y + 2.7, hx: 1.4, hz: 1.0, rotation: p.heading });
    } else {
      const wall = wallAlong(scene, new THREE.Vector3(p.x, y + 1.1, p.z), back, WALL_REACH);
      if (!wall) {
        console.warn(`place ${p.id}: no wall within ${WALL_REACH} m behind it for a "${p.prop}"`);
        continue;
      }
      g.position.set(wall.point.x + wall.normal.x * 0.02, 0, wall.point.z + wall.normal.z * 0.02);
      g.position.y = groundAt(wall.point.x + wall.normal.x * 0.4, wall.point.z + wall.normal.z * 0.4) ?? y;
      g.rotation.y = Math.atan2(-wall.normal.x, -wall.normal.z);
    }
    scene.add(g);
  }
  return solid;
}

/** Every one faces −z, its back at z = 0, its foot at y = 0. */
const BUILD: Record<PlaceProp, () => THREE.Group> = { kiosk, bakery };

function kiosk(): THREE.Group {
  const g = new THREE.Group();
  const { box } = builder(g);
  const wall = mat(0x2f6b57);
  const trim = mat(0xefe6cf);
  const dark = mat(0x23201c);
  // hut 2.8 wide, 2.0 deep, opening to the front
  box(2.8, 1.35, 2.0, 0, 0.45, 1.0, wall); // foot goes a little into the ground on a slope
  box(2.8, 0.3, 2.0, 0, 2.4, 1.0, wall);
  box(2.8, 1.2, 0.08, 0, 1.7, 1.95, wall);
  for (const x of [-1.36, 1.36]) box(0.08, 1.2, 2.0, x, 1.7, 1.0, wall);
  box(2.62, 1.14, 0.05, 0, 1.7, 1.86, dark);
  box(3.0, 0.07, 0.5, 0, 1.15, -0.08, trim); // counter
  box(3.3, 0.12, 2.6, 0, 2.62, 0.9, trim);
  // striped awning
  const red = mat(0xb23a2e);
  for (let i = 0; i < 10; i++) box(0.3, 0.03, 0.95, -1.35 + i * 0.3, 2.3, -0.42, i % 2 ? trim : red).rotation.x = -0.32;
  // goods on shelves and papers in front
  const colours = [0xd7a13a, 0x3f7fb5, 0xb84a3a, 0x6f9a4a, 0xe4dcc8, 0x8a5aa0];
  for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) box(0.2, 0.26, 0.14, -1.1 + i * 0.275, 1.42 + r * 0.42, 1.72, mat(colours[(i * 5 + r * 2) % 6]!));
  for (let i = 0; i < 4; i++) box(0.3, 0.42, 0.03, -1.0 + i * 0.36, 0.72, -0.03, mat([0xe8e4da, 0xd9c9a0, 0xe8e4da, 0xc7d3da][i]!));
  sign(g, 'Büdchen am Park', 2.5, 0.34, 0, 2.84, -0.32, '#2f6b57', '#fff3d2');
  return g;
}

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
