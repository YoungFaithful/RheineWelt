// What stands and swims there at high water: barriers with a sign before flooded roads, and driftwood on the river.
// One material with one painted picture for all of it, drawn once while the game loads; three instanced meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { warmUp } from '../../world/night/dark';

export const MOST_BARRIERS = 24;
export const MOST_LOGS = 28;

type Rect = [number, number, number, number];
/** Places in the picture, in shares of it: x, y from below, width, height. */
const STRIPES: Rect = [0, 0.9, 1, 0.08];
const ROUND: Rect = [0.01, 0.01, 0.48, 0.48];
const PLATE: Rect = [0.51, 0.31, 0.48, 0.18];
const GREY: Rect = [0.55, 0.05, 0.02, 0.02];
const WOOD: Rect = [0.01, 0.55, 0.98, 0.28];

function picture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const p = c.getContext('2d')!;
  const box = (r: Rect, colour: string): void => {
    p.fillStyle = colour;
    p.fillRect(r[0] * 512, (1 - r[1] - r[3]) * 512, r[2] * 512, r[3] * 512);
  };
  box([0, 0, 1, 1], '#8d9091');
  for (let i = 0; i < 10; i++) box([i / 10, STRIPES[1] - 0.01, 0.1, STRIPES[3] + 0.02], i % 2 ? '#e9e7e0' : '#b3211c');
  // closed to all vehicles: white with a red ring
  const [cx, cy, r] = [(ROUND[0] + ROUND[2] / 2) * 512, (1 - ROUND[1] - ROUND[3] / 2) * 512, (ROUND[2] / 2) * 512];
  for (const [part, colour] of [[1, '#b3211c'], [0.74, '#eeece6']] as const) {
    p.fillStyle = colour;
    p.beginPath();
    p.arc(cx, cy, r * part, 0, 2 * Math.PI);
    p.fill();
  }
  box(PLATE, '#1a1a1a');
  box([PLATE[0] + 0.006, PLATE[1] + 0.006, PLATE[2] - 0.012, PLATE[3] - 0.012], '#eeece6');
  p.fillStyle = '#1a1a1a';
  p.font = '600 47px "Barlow Semi Condensed", Arial, sans-serif';
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  p.fillText('Hochwasser', (PLATE[0] + PLATE[2] / 2) * 512, (1 - PLATE[1] - PLATE[3] / 2) * 512 + 2, PLATE[2] * 512 - 30);
  box([0, WOOD[1] - 0.01, 1, WOOD[3] + 0.02], '#4a3c2e');
  for (let i = 0; i < 220; i++) {
    p.fillStyle = i % 3 ? 'rgba(28,21,15,0.35)' : 'rgba(150,132,106,0.25)';
    p.fillRect(((i * 97) % 512) - 40, (1 - WOOD[1] - WOOD[3] + ((i * 0.618) % 1) * WOOD[3]) * 512, 60 + ((i * 31) % 90), 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The part of the picture a shape shows. */
function shows<G extends THREE.BufferGeometry>(g: G, r: Rect): G {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, r[0] + uv.getX(i) * r[2], r[1] + uv.getY(i) * r[3]);
  return g;
}
const block = (w: number, h: number, d: number, x: number, y: number, z: number, r: Rect): THREE.BufferGeometry => shows(new THREE.BoxGeometry(w, h, d), r).translate(x, y, z);

/** One metre wide; made as wide as the road by its matrix. */
const fence = (): THREE.BufferGeometry => mergeGeometries([
  block(1, 0.25, 0.04, 0, 1, 0, STRIPES), block(1, 0.25, 0.04, 0, 0.5, 0, STRIPES),
  ...[-0.42, 0, 0.42].flatMap((x) => [block(0.012, 1.15, 0.06, x, 0.57, -0.05, GREY), block(0.05, 0.1, 0.8, x, 0.05, -0.05, GREY)]),
])!;

const sign = (): THREE.BufferGeometry => mergeGeometries([
  block(0.06, 2.5, 0.06, 0, 1.25, 0.08, GREY),
  shows(new THREE.CircleGeometry(0.3, 24), ROUND).translate(0, 2.2, 0.13),
  shows(new THREE.CircleGeometry(0.3, 24), GREY).rotateY(Math.PI).translate(0, 2.2, 0.12),
  shows(new THREE.PlaneGeometry(0.66, 0.25), PLATE).translate(0, 1.74, 0.13),
  shows(new THREE.PlaneGeometry(0.66, 0.25), GREY).rotateY(Math.PI).translate(0, 1.74, 0.12),
])!;

/** A trunk of one metre with the stump of a branch, lying along x. */
const log = (): THREE.BufferGeometry => mergeGeometries([
  shows(new THREE.CylinderGeometry(0.11, 0.17, 1, 7), WOOD).rotateZ(Math.PI / 2),
  shows(new THREE.CylinderGeometry(0.03, 0.06, 0.5, 5), WOOD).rotateX(0.9).translate(0.12, 0.12, 0.2),
])!;

export interface Things {
  fences: THREE.InstancedMesh;
  signs: THREE.InstancedMesh;
  logs: THREE.InstancedMesh;
}

export function makeThings(scene: THREE.Scene): Things {
  const material = new THREE.MeshStandardMaterial({ map: picture(), roughness: 0.75 });
  material.name = 'high water';
  const mesh = (name: string, g: THREE.BufferGeometry, most: number): THREE.InstancedMesh => {
    const m = new THREE.InstancedMesh(g, material, most);
    m.name = `high water ${name}`;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.userData.shadow = 'both';
    m.frustumCulled = false;
    m.visible = false;
    m.count = 0;
    scene.add(m);
    return m;
  };
  const things = { fences: mesh('fences', fence(), MOST_BARRIERS), signs: mesh('signs', sign(), MOST_BARRIERS), logs: mesh('driftwood', log(), MOST_LOGS) };
  const twin = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.001, 0.001), material, 1);
  twin.name = 'high water, once while loading';
  twin.userData.shadow = 'both';
  scene.add(warmUp(twin));
  return things;
}
