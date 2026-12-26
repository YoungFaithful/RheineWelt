// A hard-shell roof tent of the wedge kind, made here after the general type and no maker's product: a flat aluminium box on two
// roof bars, its lid hinged at the front, two gas struts, cloth sides with a mesh window, a rear door under a small awning
// and a ladder that slides out. Metres in the car's frame, −z forwards. The cloth is one sheet of points that follows the
// lid; everything else is stiff and only turned or stretched, so opening it makes no new shape and no new shader.
import * as THREE from 'three';
import campers from '@region/content/camp/campers.json';
import { lampOn } from '../../world/night/dark';
import { MAT, Sketch } from '../sketch';

export const TENT = {
  /** Front edge with the hinge, length, width. */
  front: -0.3, long: 2.1, wide: 1.27,
  /** Underside, hinge, top of the shut box with its rails. */
  floor: 1.53, hinge: 1.585, closed: 1.725,
  /** How far the rear of the lid comes up. */
  rise: 1.42,
} as const;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => clamp(v) ** 2 * (3 - 2 * clamp(v));
/** Turn of the lid, radians, when the tent is `k` open. */
export const bend = (k: number): number => smooth(k / 0.8) * Math.asin(TENT.rise / TENT.long);

export type TentColour = 'black' | 'brown';
const SHELL: Record<TentColour, string> = { black: '#26282b', brown: '#5b4432' };
const shellLook = { roughness: 0.5, metalness: 0.35 };
const shells = { black: new THREE.MeshStandardMaterial({ color: SHELL.black, ...shellLook }), brown: new THREE.MeshStandardMaterial({ color: SHELL.brown, ...shellLook }) };
const cloth = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.95 });
/** The mesh of windows and door; a lamp inside shines through at night. */
const net = new THREE.MeshStandardMaterial({ color: 0x121416, roughness: 0.9, emissive: 0xffb060, emissiveIntensity: 0 });

const alu = new THREE.MeshStandardMaterial({ color: 0xb9bdc0, roughness: 0.5, metalness: 0.3 });

const prints = new Map<TentColour, THREE.Material>();
/** The lettering on the side of the lid, plain capitals: `lettering` in the region's content/camp/campers.json, the same in every build. */
function print(colour: TentColour): THREE.Material {
  let m = prints.get(colour);
  if (!m) {
    if (typeof document === 'undefined' || !campers.lettering) return shells[colour];
    const c = document.createElement('canvas');
    [c.width, c.height] = [512, 64];
    const g = c.getContext('2d')!;
    g.fillStyle = SHELL[colour];
    g.fillRect(0, 0, 512, 64);
    g.fillStyle = '#d6d8d9';
    g.font = 'bold 58px Arial, Helvetica, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // wide apart, letter by letter
    const letters = [...campers.lettering];
    const step = Math.min(92, 480 / letters.length);
    letters.forEach((l, i) => g.fillText(l, 256 + (i - (letters.length - 1) / 2) * step, 35, step));
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    prints.set(colour, (m = new THREE.MeshStandardMaterial({ map, ...shellLook })));
  }
  return m;
}

type P = [number, number, number];
/** A piece of cloth: `nu` × `nv` fields, the point at (u, v) while the tent is `k` open. Both faces are drawn. */
interface Piece {
  nu: number;
  nv: number;
  at(u: number, v: number, k: number): P;
}

class Sheet {
  readonly mesh: THREE.Mesh;
  private at: THREE.BufferAttribute;
  constructor(private pieces: readonly Piece[], material: THREE.Material, name: string) {
    const index: number[] = [];
    let n = 0;
    for (const { nu, nv } of pieces) for (const back of [false, true]) {
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const [a, b, c, d] = [n + j * (nu + 1) + i, n + j * (nu + 1) + i + 1, n + (j + 1) * (nu + 1) + i + 1, n + (j + 1) * (nu + 1) + i];
        index.push(...(back ? [a, c, b, a, d, c] : [a, b, c, a, c, d]));
      }
      n += (nu + 1) * (nv + 1);
    }
    const g = new THREE.BufferGeometry();
    this.at = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    g.setAttribute('position', this.at);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = name;
    // one ball for every state
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2.2, 1), 2.4);
  }
  set(k: number): void {
    let n = 0;
    for (const { nu, nv, at } of this.pieces) for (let back = 0; back < 2; back++) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) this.at.setXYZ(n++, ...at(i / nu, j / nv, k));
    this.at.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

const HALF = TENT.wide / 2 - 0.035;
const REAR = TENT.front + TENT.long;
/** A point of the lid's underside, `s` metres behind the hinge. */
const lidAt = (s: number, k: number): { y: number; z: number } => ({ y: TENT.hinge + Math.sin(bend(k)) * s, z: TENT.front + Math.cos(bend(k)) * s });
const INNER = [0.05, TENT.long - 0.05] as const;
/** The cloth folds inwards while the lid is low, and stands with light folds when it is up. */
const slack = (v: number, k: number): number => Math.sin(Math.PI * v) * (0.035 + 0.16 * (1 - smooth(k / 0.8)));

const side = (x: -1 | 1, u: number, v: number, k: number, out = 0): P => {
  const s = INNER[0] + (INNER[1] - INNER[0]) * u;
  const top = lidAt(s, k);
  const fold = 0.008 * Math.sin(u * 19) * Math.sin(Math.PI * v) * smooth(k);
  return [x * (HALF - slack(v, k) * Math.min(1, u * 2) + fold + out), TENT.hinge - 0.01 + (top.y - TENT.hinge + 0.01) * v, TENT.front + s + (top.z - TENT.front - s) * v];
};
const rear = (u: number, v: number, k: number, out = 0): P => {
  const top = lidAt(INNER[1], k);
  const from = REAR - 0.05;
  return [(u * 2 - 1) * (HALF - slack(v, k) * Math.abs(u * 2 - 1)), TENT.hinge - 0.01 + (top.y - TENT.hinge + 0.01) * v, from + (top.z - from) * v - slack(v, k) * 0.6 + out];
};
const AWNING = 0.62;
/** How far the awning is out, and its outer edge. */
const awning = (k: number): number => smooth((k - 0.6) / 0.35);
const eaves = (k: number): { y: number; z: number } => {
  const [top, e] = [lidAt(TENT.long - 0.01, k), awning(k)];
  return { y: top.y + 0.02 - 0.17 * e, z: top.z + AWNING * e };
};
const part = (a: number, b: number, t: number): number => a + (b - a) * t;

const LADDER = { top: [TENT.floor + 0.05, REAR - 0.02], foot: [0.02, REAR + 1.22], half: 0.19, parts: 3 } as const;
const RUN = Math.hypot(LADDER.top[0] - LADDER.foot[0], LADDER.foot[1] - LADDER.top[1]);
const DOWN = Math.atan2(LADDER.top[0] - LADDER.foot[0], LADDER.foot[1] - LADDER.top[1]);

/** Pictures the hidden parts are drawn in, unseen inside the shut box, before the first opening. */
const WARM = 12;

export interface RoofTentShape {
  group: THREE.Group;
  set(k: number, colour: TentColour): void;
}

export function roofTent(): RoofTentShape {
  const { front, long, wide, floor, hinge } = TENT;
  const group = new THREE.Group();
  group.name = 'roof_tent';
  group.userData['whole'] = true; // no dents (src/crash/dents.ts)

  const tray = new Sketch().box(shells.black, [wide, hinge - floor, long], [0, (floor + hinge) / 2, front + long / 2], undefined, 0.015);
  for (const z of [front + 0.42, front + 1.55]) {
    tray.box(MAT.dullSteel, [1.2, 0.028, 0.06], [0, floor - 0.016, z], undefined, 0.01);
    for (const x of [-0.545, 0.545]) tray.box(MAT.black, [0.06, 0.1, 0.09], [x, floor - 0.07, z], undefined, 0.012);
  }

  // the lid, from its hinge
  const lid = new Sketch()
    .box(shells.black, [wide, 0.098, long], [0, 0.057, long / 2], undefined, 0.022)
    .box(MAT.dullSteel, [wide + 0.006, 0.012, long + 0.006], [0, 0.006, long / 2]);
  for (let i = 0; i < 9; i++) lid.box(shells.black, [0.045, 0.012, long - 0.14], [(i - 4) * 0.13, 0.109, long / 2], undefined, 0.004);
  for (const z of [0.42, 1.62]) {
    lid.box(MAT.dullSteel, [wide - 0.1, 0.02, 0.05], [0, 0.13, z], undefined, 0.006);
    for (const x of [-0.5, 0, 0.5]) lid.box(MAT.black, [0.05, 0.012, 0.05], [x, 0.115, z]);
  }
  for (const x of [-0.4, 0.4]) lid.box(MAT.black, [0.07, 0.05, 0.014], [x, 0.03, long + 0.004], undefined, 0.004);
  const lettering = print('black');
  for (const d of [-1, 1]) lid.print(lettering, 0.66, 0.0825, [d * (wide / 2 + 0.0015), 0.057, 1.4], [0, (-d * Math.PI) / 2, 0]);
  const lidGroup = lid.build('lid');
  lidGroup.position.set(0, hinge, front);

  const walls = new Sheet([
    { nu: 14, nv: 8, at: (u, v, k) => side(-1, u, v, k) },
    { nu: 14, nv: 8, at: (u, v, k) => side(1, u, v, k) },
    { nu: 10, nv: 8, at: (u, v, k) => rear(u, v, k) },
    { nu: 6, nv: 4, at: (u, v, k) => {
      const [a, b] = [lidAt(long - 0.01, k), eaves(k)];
      return [(u * 2 - 1) * (HALF - 0.02 * v), part(a.y + 0.02, b.y, v) - 0.02 * Math.sin(Math.PI * v) * awning(k), part(a.z, b.z, v)];
    } },
  ], cloth, 'cloth');
  const mesh = new Sheet([
    ...([-1, 1] as const).map((x): Piece => ({ nu: 8, nv: 5, at: (u, v, k) => side(x, part(0.5, 0.9, u), part(0.28, 0.76, v), k, 0.006) })),
    { nu: 8, nv: 6, at: (u, v, k) => rear(part(0.2, 0.8, u), part(0.1, 0.88, v), k, 0.008) },
  ], net, 'net');

  // both struts, and both poles of the awning, are one shape each: left and right move alike. One metre long along z, stretched.
  const pair = (material: THREE.Material, x: number, r: number, name: string): THREE.Group => {
    const g = new Sketch().tube(material, [-x, 0, 0], [-x, 0, 1], r, 8).tube(material, [x, 0, 0], [x, 0, 1], r, 8).build(name);
    return g;
  };
  const [rod, sleeve, pole] = [pair(MAT.steel, HALF + 0.012, 0.007, 'rod'), pair(MAT.black, HALF + 0.012, 0.012, 'sleeve'), pair(MAT.dullSteel, HALF - 0.04, 0.008, 'pole')];
  const span = (g: THREE.Object3D, a: { y: number; z: number }, b: { y: number; z: number }, share = 1): void => {
    const [dy, dz] = [b.y - a.y, b.z - a.z];
    g.position.set(0, a.y, a.z);
    g.rotation.x = -Math.atan2(dy, dz);
    g.scale.z = Math.max(1e-3, Math.hypot(dy, dz) * share);
  };

  const ladder = new THREE.Group();
  ladder.name = 'ladder';
  ladder.position.set(0, LADDER.top[0], LADDER.top[1]);
  const step = RUN / LADDER.parts;
  const parts = Array.from({ length: LADDER.parts }, (_, i) => {
    const s = new Sketch();
    const half = LADDER.half - i * 0.012;
    for (const x of [-half, half]) s.tube(alu, [x, 0, 0], [x, 0, step + (i < LADDER.parts - 1 ? 0.05 : 0)], 0.019 - i * 0.003, 8);
    for (const z of [0.2, 0.5, 0.8]) s.tube(alu, [-half, 0, z * step], [half, 0, z * step], 0.014, 8);
    if (i === LADDER.parts - 1) for (const x of [-half, half]) s.box(MAT.black, [0.05, 0.05, 0.05], [x, 0, step - 0.02], undefined, 0.008);
    const g = s.build(`ladder ${i}`);
    ladder.add(g);
    return g;
  });

  const inside = [walls.mesh, mesh.mesh, rod, sleeve, pole, ladder];
  group.add(tray.build('tray'), lidGroup, ...inside);
  const letters = lidGroup.children.filter((o) => (o as THREE.Mesh).material === lettering) as THREE.Mesh[];
  const painted: THREE.Mesh[] = [];
  group.traverse((o) => void ((o as THREE.Mesh).material === shells.black && !letters.includes(o as THREE.Mesh) && painted.push(o as THREE.Mesh)));

  let [shown, coat, warm]: [number, TentColour, number] = [-1, 'black', WARM];
  const culled = (on: boolean): void => inside.forEach((o) => o.traverse((c) => void (c.frustumCulled = on)));
  culled(false);
  return {
    group,
    set(k, colour) {
      net.emissiveIntensity = 0.2 * lampOn(0.4);
      if (colour !== coat) {
        coat = colour;
        for (const m of painted) m.material = shells[colour];
        for (const m of letters) m.material = print(colour);
      }
      if (warm > 0 && --warm === 0) culled(true);
      const seen = k > 0.02 || warm > 0;
      for (const o of inside) o.visible = seen;
      if (k === shown) return;
      shown = k;
      lidGroup.rotation.x = -bend(k);
      walls.set(k);
      mesh.set(k);
      const [low, high] = [{ y: hinge, z: front + 1.25 }, lidAt(1.0, k)];
      span(rod, low, high);
      span(sleeve, low, high, 0.5);
      const out = awning(k);
      span(pole, { y: hinge, z: REAR - 0.06 }, out > 0.01 ? eaves(k) : { y: hinge, z: REAR - 0.07 });
      // first it slides out of the tray, then it leans down to the ground
      const e = smooth((k - 0.55) / 0.45);
      ladder.rotation.x = DOWN * e;
      parts.forEach((p, i) => p.position.set(0, 0, i * step * e - (1 - Math.min(1, e * 2)) * (step + 0.06)));
    },
  };
}
