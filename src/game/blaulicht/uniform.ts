// What the police wear: cloth of the people pack in green and beige, a cap, and on the motorbike a green suit and a
// white helmet. Made in code; no coat of arms. Every body of a figure (near, far) is dressed when it is first shown.
import * as THREE from 'three';
import type { PersonModel } from '../../core/models';
import { builder } from '../../core/shapes';
import { bodyMaterials, recolour } from './cloth';

export type Outfit = 'patrol' | 'rider';

const cloth = (color: string, roughness = 0.9): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness });

type Rgb = [number, number, number];
/** The pictures of the people pack's men all have the trousers in the two upper corners, the hands in the two lower ones and the shoes between them. */
const partAt = (u: number, v: number): 'trousers' | 'hands' | 'shoes' | 'top' => {
  const side = Math.abs(u - 0.5);
  if (v < 0.43 && side > 0.21) return 'trousers';
  if (v > 0.83 && side > 0.25) return 'hands';
  return v > 0.86 ? 'shoes' : 'top';
};
/** The cloth of an outfit: green jacket, beige shirt and trousers, black shoes; or a green suit with dark leather and gloves. */
const DYE: Record<Outfit, (r: number, g: number, b: number, u: number, v: number) => Rgb> = {
  patrol: (r, g, b, u, v) => {
    const part = partAt(u, v);
    const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
    if (part === 'hands') return [r, g, b];
    if (part === 'shoes') return [14 + light * 70, 14 + light * 70, 15 + light * 70];
    // the shirt under the jacket is of a strong colour
    if (part === 'trousers' || (part === 'top' && v < 0.45 && b > r * 1.12) || (r > g * 1.45 && r > 40)) {
      const k = part === 'trousers' ? 1 : 1.2;
      return [60 + light * 330, 52 + light * 300, 36 + light * 235].map((c, i) => Math.min([205, 190, 150][i]!, c * k)) as Rgb;
    }
    const dim = light < 0.35 ? light : 0.35 + (light - 0.35) * 0.35; // white cloth does not become mint
    return [18 + dim * 60, 42 + dim * 105, 26 + dim * 72];
  },
  rider: (r, g, b, u, v) => {
    const part = partAt(u, v);
    const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
    if (part === 'hands' || part === 'shoes') return [16 + light * 45, 17 + light * 45, 18 + light * 45];
    if (part === 'trousers') return [14 + light * 40, 26 + light * 62, 20 + light * 46];
    return [16 + light * 48, 52 + light * 100, 32 + light * 66];
  },
};

/** A peaked cap: a low band round the brow, a wide flat top that rises a little to the front, a short black peak. */
function cap(): THREE.Group {
  const g = new THREE.Group();
  const { add } = builder(g);
  // measured on the two heads: at the brow 0.08 to each side and 0.1 to the front, the crown of the hair 0.09 above it
  const [r, long] = [0.09, 1.2];
  const top = [[r - 0.002, 0.014], [0.122, 0.044], [0.13, 0.054], [0.127, 0.062], [0.1, 0.08], [0.055, 0.096], [0, 0.101]].map(([x, y]) => new THREE.Vector2(x, y));
  add(new THREE.LatheGeometry(top, 28).scale(1, 1, long), cloth('#1c5237')).rotation.x = 0.1;
  add(new THREE.CylinderGeometry(r + 0.001, r - 0.002, 0.06, 28, 1, true).scale(1, 1, long), cloth('#0f2b1d', 0.8), 0, 0.009);
  add(new THREE.TorusGeometry(r + 0.001, 0.0035, 6, 14, Math.PI * 0.62).rotateX(-Math.PI / 2).rotateY(Math.PI * 0.19).scale(1, 1, long), cloth('#b9bdba', 0.35), 0, -0.012);
  add(new THREE.CylinderGeometry(r, r, 0.007, 22, 1, false, Math.PI * 0.66, Math.PI * 0.68).scale(1, 1, 1.75), cloth('#0a0d0b', 1), 0, 0.004, -0.01, -0.22); // its root is inside the band; quite matt, or the low sun makes it white
  g.position.set(0, 0.137, -0.018);
  return g;
}

const DEG = Math.PI / 180;
/** The part of a ball, 10° by 10°, whose pieces `keep` wants: degrees round from straight ahead (0 to 180, both sides) and degrees up. */
function shell(r: number, keep: (round: number, up: number) => boolean): THREE.BufferGeometry {
  const ball = new THREE.SphereGeometry(r, 36, 18).toNonIndexed();
  const from = { position: ball.getAttribute('position'), normal: ball.getAttribute('normal') };
  const kept: { position: number[]; normal: number[] } = { position: [], normal: [] };
  for (let i = 0; i < from.position.count; i += 3) {
    const at = [0, 1, 2].reduce((sum, k) => sum.add(new THREE.Vector3().fromBufferAttribute(from.position, i + k)), new THREE.Vector3()).normalize();
    if (!keep(Math.atan2(Math.abs(at.x), -at.z) / DEG, Math.asin(at.y) / DEG)) continue;
    for (const name of ['position', 'normal'] as const) for (let k = 0; k < 3; k++) kept[name].push(from[name].getX(i + k), from[name].getY(i + k), from[name].getZ(i + k));
  }
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(kept[name], 3));
  return g.scale(0.94, 1.07, 1.1);
}

/** A full-face touring helmet, shield down: white with a green band. Origin in the middle of the head. */
export function helmet(): THREE.Group {
  const g = new THREE.Group();
  const { add } = builder(g);
  const [white, green, dark] = [cloth('#e9ebe8', 0.22), cloth('#0d5c36', 0.3), cloth('#0b0f12', 0.08)];
  white.side = THREE.DoubleSide; // one looks into it from below
  const face = (round: number, up: number): boolean => round < 60 && up > -20 && up < 30;
  add(shell(0.15, (round, up) => up > -50 && !face(round, up) && !(up > 40 && up < 50)), white);
  add(shell(0.1505, (_, up) => up > 40 && up < 50), green);
  add(shell(0.146, (round, up) => round < 70 && up > -30 && up < 40), dark);
  add(shell(0.157, (round, up) => round < 60 && up > -50 && up < -20), white); // the chin stands out a little
  g.position.set(0, 0.095, -0.015);
  return g;
}

const made = new WeakMap<THREE.Object3D, true>();

/** Call every picture: does something only when another body is shown than before. */
export function dress(model: PersonModel, outfit: Outfit): void {
  if (!model.fromFile) return;
  const head = model.root.getObjectByName('Head');
  const key = head ?? model.root.children[0];
  if (!key || made.has(key)) return;
  made.set(key, true);
  bodyMaterials(model.root, (mesh, material) => {
    if (!material.map) return;
    const copy = material.clone();
    copy.map = recolour(`${outfit} ${material.name}`, material.map, DYE[outfit]);
    mesh.material = copy;
  });
  // the far body has one picture for all: the cloth in the left two thirds of it, laid out as above, the head on the right
  model.root.traverse((o) => {
    const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.material.map || !/_far$/.test(mesh.material.name)) return;
    const copy = mesh.material.clone();
    copy.map = recolour(`${outfit} ${copy.name}`, mesh.material.map, (r, g, b, u, v) => (u * 1.5 < 1 ? DYE[outfit](r, g, b, u * 1.5, v) : [r, g, b]));
    mesh.material = copy;
  });
  if (!head) return;
  // upright on the head, whatever way the joint is turned: call it while the figure holds its head straight
  const worn = outfit === 'rider' ? helmet() : cap();
  model.root.updateWorldMatrix(true, true);
  const turn = model.root.getWorldQuaternion(new THREE.Quaternion());
  worn.position.applyQuaternion(turn).add(head.getWorldPosition(new THREE.Vector3()));
  worn.quaternion.copy(turn);
  worn.updateMatrixWorld(true);
  head.attach(worn);
}
