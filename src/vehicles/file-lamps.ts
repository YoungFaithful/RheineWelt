// The lamps of the estate car: the player's, the patrol car's and the one in the street. Its files paint them
// with a picture thirty points wide, which is mud from close by; here the same glass is cut into round units
// and lit fields, like on the cars made in code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CarLens, whitePoints } from './paint';
import { cutSurface, mirrored, oval, rect, rounded, type Cut, type P2 } from './shell';

const LAMPS = ['head', 'tail', 'brake', 'reverse', 'ind_l', 'ind_r'] as const;

/** The file has a dark bar of trim, with dirt on it, in the middle of each front lamp: taken out, to be cut like the glass. */
function bars(scene: THREE.Object3D, up: number): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const p = new THREE.Vector3();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || !['trim', 'dirt'].includes(m.material.name)) return;
    const at = m.geometry.getAttribute('position');
    const index = m.geometry.index;
    if (!index) return;
    const inLamp = (i: number): boolean => {
      p.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld);
      const [x, y] = [Math.abs(p.x), p.y - up];
      return p.z < -1.85 && x > 0.4 && x < 0.8 && y > 0.64 && y < 0.745;
    };
    const [kept, taken]: [number[], number[]] = [[], []];
    for (let i = 0; i < index.count; i += 3) {
      const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      (t.every(inLamp) ? taken : kept).push(...t);
    }
    if (!taken.length) return;
    m.geometry = m.geometry.clone().setIndex(kept);
    if (m.material.name !== 'trim') return;
    const bar = new THREE.Mesh(m.geometry.clone().setIndex(taken));
    bar.matrixWorld.copy(m.matrixWorld);
    out.push(bar);
  });
  return out;
}

/** `up`: metres by which the car stands higher in its file than the player's. */
export function cutLamps(scene: THREE.Object3D, up = 0): void {
  const old = new Map<string, THREE.Mesh>();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    const name = m.isMesh && !Array.isArray(m.material) ? (m.material.userData.night as string | undefined) : undefined;
    if (name) old.set(name, m);
  });
  if (LAMPS.some((n) => !old.has(n))) return; // another file than the one this was measured on
  /** The lamp of the file, which still lights when it should, without its picture. */
  const light = (name: (typeof LAMPS)[number], color: number): CarLens => {
    const was = old.get(name)!.material as THREE.MeshStandardMaterial;
    const m = new CarLens({ color, roughness: 0.06, emissive: was.emissive, emissiveIntensity: was.emissiveIntensity });
    m.name = was.name;
    m.userData = { ...was.userData };
    return m;
  };
  // what never lights is one material with the colour in the points: one drawing more for the street, not five
  const still = new CarLens({ color: 0xffffff, roughness: 0.05, metalness: 0.45 });
  still.name = 'lamp_still';
  const [ring, dark, clear, bowl, red] = [0xd6dadd, 0x0c0d0e, 0xb4bcc0, 0x7d868b, 0x7e0b0e].map((color) => new THREE.MeshBasicMaterial({ color })) as [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial, THREE.MeshBasicMaterial, THREE.MeshBasicMaterial, THREE.MeshBasicMaterial];
  const [head, tail, brake, reverse] = [light('head', 0xf3f1e6), light('tail', 0xb01512), light('brake', 0xb01512), light('reverse', 0xe4e8ea)];
  const [left, right] = [light('ind_l', 0xd8a25c), light('ind_r', 0xd8a25c)];

  const both = (face: 'front' | 'rear', shape: readonly P2[], mat: THREE.Material, other = mat): Cut[] => [{ face, shape, mat }, { face, shape: mirrored(shape), mat: other }];
  const eye = (x: number, r: number): Cut[] => ([[ring, 1], [dark, 0.92], [ring, 0.84], [head, 0.6]] as const).flatMap(([m, k]) => both('front', oval(x, 0.688, r * k), m));
  const front: Cut[] = [
    ...eye(0.478, 0.046), ...eye(0.612, 0.051),
    // left is where x is below nought
    ...both('front', rounded([[0.715, 0.655], [0.785, 0.66], [0.775, 0.725], [0.715, 0.733]], 0.012), right, left),
  ];
  const rear: Cut[] = [
    ...both('rear', rect(0.5, 0.798, 0.9, 0.834), clear), ...both('rear', rect(0.612, 0.803, 0.675, 0.829, 0.005), reverse),
    // the file has no indicators behind
    ...both('rear', rect(0.69, 0.803, 0.775, 0.829, 0.005), right, left),
    ...both('rear', rect(0.616, 0.717, 0.778, 0.787, 0.012), tail), ...both('rear', rounded([[0.61, 0.846], [0.775, 0.846], [0.755, 0.985], [0.64, 0.975], [0.605, 0.945]], 0.012), brake),
  ];
  const lower = new THREE.Matrix4().makeTranslation(0, -up, 0);
  const back = lower.clone().invert();
  const shapes = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const cut = (names: readonly (typeof LAMPS)[number][], base: THREE.Material, cuts: Cut[], extra: readonly THREE.Mesh[] = []): void => {
    for (const mesh of [...names.map((name) => old.get(name)!), ...extra]) {
      for (const [mat, g] of cutSurface(mesh.geometry, lower.clone().multiply(mesh.matrixWorld), base, cuts)) {
        g.applyMatrix4(back);
        whitePoints(g);
        if (mat instanceof THREE.MeshBasicMaterial) {
          const c = g.getAttribute('color');
          for (let i = 0; i < c.count; i++) c.setXYZ(i, mat.color.r, mat.color.g, mat.color.b);
        }
        const to = mat instanceof THREE.MeshBasicMaterial ? still : mat;
        shapes.set(to, [...(shapes.get(to) ?? []), g]);
      }
      mesh.removeFromParent();
    }
  };
  cut(['head', 'ind_l', 'ind_r'], bowl, front, bars(scene, up));
  cut(['tail', 'brake', 'reverse'], red, rear);
  for (const [mat, list] of shapes) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.name = `${mat.name}_cut`;
    scene.add(mesh);
  }
}
