// What the people of a market do, worked out once for each kind of figure and kept as a table of joint positions (one row
// per moment), so that the graphics chip poses hundreds of them by itself (material.ts). Same idea as other crowds of the game.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FigureInfo, FigureLibrary } from '../../../people/library';

/** Moments a second. */
export const RATE = 12;
/** Joints of the pack's simple figures, and after them the places things are fastened to. */
export const JOINTS = 22;
export const AT = { head: JOINTS, chest: JOINTS + 1, hip: JOINTS + 2, right: JOINTS + 3 } as const;
export const WIDE = (JOINTS + 4) * 3;

export type MoveName = 'idle' | 'talk' | 'listen' | 'cup' | 'drink' | 'cold' | 'walk' | 'bag';
type Aim = (joint: string, x: number, y: number, z: number) => void;
interface Move {
  clip: string;
  /** Seconds taken from the clip; `there` = forth and back, so that it has no seam. */
  seconds: number | 'clip';
  there?: boolean;
  from?: number;
  /** Arms laid over the clip: directions in the figure's frame (it faces −z, its right is +x). `t` runs 0..1. */
  arms?: (aim: Aim, t: number) => void;
}
const wave = (t: number, n = 1, off = 0): number => Math.sin((t * n + off) * 2 * Math.PI);

export const MOVES: Record<MoveName, Move> = {
  idle: { clip: 'idle', seconds: 4, there: true },
  talk: { clip: 'talk', seconds: 5, there: true, from: 3 },
  listen: { clip: 'listen', seconds: 'clip' },
  // a mug before the chest, warmed by both hands
  cup: {
    clip: 'idle', seconds: 4, there: true, from: 5,
    arms: (aim, t) => {
      const k = 0.04 * wave(t);
      aim('R_UpperArm', 0.2, -0.95, -0.22);
      aim('R_Forearm', -0.42, 0.42 + k, -0.82);
      aim('L_UpperArm', -0.2, -0.95, -0.2);
      aim('L_Forearm', 0.5, 0.36 + k, -0.8);
    },
  },
  drink: {
    clip: 'idle', seconds: 3.5, there: true, from: 2,
    arms: (aim, t) => {
      const lift = Math.max(0, wave(t, 1, -0.25)) ** 0.7;
      aim('R_UpperArm', 0.28 + 0.1 * lift, -0.92 + 0.35 * lift, -0.3 - 0.35 * lift);
      aim('R_Forearm', -0.35, 0.35 + 0.75 * lift, -0.85 + 0.35 * lift);
    },
  },
  // hands deep in the pockets
  cold: {
    clip: 'idle', seconds: 4, there: true, from: 8,
    arms: (aim) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.3, -0.95, 0.12);
        aim(`${side}_Forearm`, k * -0.28, -0.9, -0.4);
      }
    },
  },
  walk: { clip: 'walk', seconds: 'clip' },
  bag: { clip: 'walk_bag', seconds: 'clip' },
};

export interface Row {
  first: number;
  count: number;
  /** m/s over ground at the table's own pace; 0 = stands. */
  speed: number;
}
export interface Kind {
  id: string;
  geometry: THREE.BufferGeometry;
  map: THREE.Texture;
  rows: Record<MoveName, Row>;
}

/** The table for all kinds together, and the bodies. */
export async function learn(library: FigureLibrary, ids: readonly string[]): Promise<{ kinds: Kind[]; table: THREE.DataTexture }> {
  const kinds: Kind[] = [];
  const rows: number[][] = [];
  for (const id of ids) {
    const info = library.list().find((f) => f.id === id);
    const kind = info && (await learnOne(library, info, rows));
    if (kind) kinds.push(kind);
    await new Promise((r) => setTimeout(r)); // one kind per picture
  }
  const data = new Uint16Array(Math.max(1, rows.length) * WIDE * 4);
  rows.forEach((r, i) => r.forEach((v, k) => (data[i * WIDE * 4 + k] = THREE.DataUtils.toHalfFloat(v))));
  const table = new THREE.DataTexture(data, WIDE, Math.max(1, rows.length), THREE.RGBAFormat, THREE.HalfFloatType);
  table.needsUpdate = true;
  return { kinds, table };
}

const CHILD: Record<string, string> = { L_UpperArm: 'L_Forearm', R_UpperArm: 'R_Forearm', L_Forearm: 'L_Hand', R_Forearm: 'R_Hand' };

async function learnOne(library: FigureLibrary, info: FigureInfo, rows: number[][]): Promise<Kind | null> {
  const [file, clips] = await Promise.all([library.file(info.lod.far.file), library.clips(info)]);
  if (!file || !clips.size) return null;
  const root = cloneSkinned(file.scene);
  const found: THREE.SkinnedMesh[] = [];
  root.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && found.push(o as THREE.SkinnedMesh));
  const body = found.at(-1);
  if (!body || body.skeleton.bones.length !== JOINTS) return null;
  const { bones, boneInverses } = body.skeleton;
  const joint = (n: string): number => bones.findIndex((b) => b.name === n);
  const rest = boneInverses.map((m) => new THREE.Vector3().setFromMatrixPosition(m.clone().invert()));
  const geometry = bodyOf(body, rest, bones.map((b) => b.name));
  const spots = ([['Head', headOf(geometry, rest[joint('Head')]!, joint('Head'))], ['Spine2', null], ['Pelvis', null]] as const)
    .map(([n, at]) => ({ joint: joint(n), at: at ?? new THREE.Matrix4().setPosition(rest[joint(n)]!) }));

  const mixer = new THREE.AnimationMixer(root);
  const [a, b, dir] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const [now, parent] = [new THREE.Quaternion(), new THREE.Quaternion()];
  const aim: Aim = (name, x, y, z) => {
    const [bone, child] = [bones[joint(name)]!, bones[joint(CHILD[name]!)]!];
    bone.updateWorldMatrix(true, true);
    a.setFromMatrixPosition(bone.matrixWorld);
    b.setFromMatrixPosition(child.matrixWorld).sub(a).normalize();
    bone.getWorldQuaternion(now).premultiply(new THREE.Quaternion().setFromUnitVectors(b, dir.set(x, y, z).normalize()));
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(parent).invert().multiply(now));
  };
  const out = {} as Record<MoveName, Row>;
  for (const [name, move] of Object.entries(MOVES) as [MoveName, Move][]) {
    const clip = clips.get(move.clip) ?? clips.get('idle')!;
    const seconds = move.seconds === 'clip' ? clip.info.seconds : move.seconds;
    const count = Math.round(seconds * (move.there ? 2 : 1) * RATE);
    mixer.stopAllAction();
    mixer.clipAction(clip.far).play();
    out[name] = { first: rows.length, count, speed: move.clip.startsWith('walk') ? (clip.info.naturalSpeed ?? 1.4) * info.speedScale : 0 };
    for (let i = 0; i < count; i++) {
      const t = i / count;
      mixer.setTime((move.from ?? 0) + (move.there ? seconds * (1 - Math.abs(1 - 2 * t)) : seconds * t));
      // the mixer writes only joints whose own value changes: what the arms do here is taken back below
      const own = bones.map((bone) => bone.quaternion.clone());
      move.arms?.(aim, t);
      root.updateMatrixWorld(true);
      const row: number[] = [];
      const push = (m: THREE.Matrix4): void => {
        const e = m.elements;
        row.push(e[0]!, e[4]!, e[8]!, e[12]!, e[1]!, e[5]!, e[9]!, e[13]!, e[2]!, e[6]!, e[10]!, e[14]!);
      };
      const posed = bones.map((bone, k) => new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, boneInverses[k]!));
      posed.forEach(push);
      for (const o of spots) push(new THREE.Matrix4().multiplyMatrices(posed[o.joint]!, o.at));
      // what is held in the hand stays upright
      a.setFromMatrixPosition(bones[joint('R_Forearm')]!.matrixWorld);
      b.setFromMatrixPosition(bones[joint('R_Hand')]!.matrixWorld);
      dir.copy(b).sub(a).normalize().multiplyScalar(0.085).add(b);
      push(new THREE.Matrix4().makeTranslation(dir.x, dir.y, dir.z));
      rows.push(row);
      bones.forEach((bone, k) => bone.quaternion.copy(own[k]!));
    }
  }
  mixer.stopAllAction();
  return { id: info.id, geometry, map: (body.material as THREE.MeshStandardMaterial).map!, rows: out };
}

/** Parts of the body: what keeps its picture, and what is dyed as jacket or as trousers. */
export const PART = { hair: 0, body: 1, arm: 2, neck: 3 } as const;
/** Hair above this height over the head's joint is pressed in under a cap: by how much. */
const HAIR = { from: 0.09, in: 0.3 };

/** Position, normal, picture, `aJoint` = first joint, second joint, share of the first, part of the body; `aWear` = for the head the way
 * under a cap, for the rest how far a point lies above the waist and how far inside the dyed cloth, metres: edges are lines so. */
function bodyOf(mesh: THREE.SkinnedMesh, rest: THREE.Vector3[], name: string[]): THREE.BufferGeometry {
  const from = mesh.geometry;
  const n = from.getAttribute('position').count;
  const [index, weight] = [from.getAttribute('skinIndex'), from.getAttribute('skinWeight')];
  const p = new THREE.Vector3();
  const [position, joints, under] = [new Float32Array(n * 3), new Float32Array(n * 4), new Float32Array(n * 3)];
  const head = rest[name.indexOf('Head')]!;
  const spot = (n: string): THREE.Vector3 => rest[name.indexOf(n)]!;
  const [hip, neck] = [spot('Pelvis').y, spot('Neck').y];
  // a child's head is smaller: the same share of it goes under the cap
  let crown = 0;
  for (let i = 0; i < n; i++) crown = Math.max(crown, p.fromBufferAttribute(from.getAttribute('position'), i).applyMatrix4(mesh.bindMatrix).y - head.y);
  const tall = crown / 0.24;
  const clamp = (v: number): number => Math.min(0.5, Math.max(-0.5, v));
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(from.getAttribute('position'), i).applyMatrix4(mesh.bindMatrix).toArray(position, i * 3);
    const [one, two] = [0, 1, 2, 3].map((k) => [index.getComponent(i, k), weight.getComponent(i, k)] as const).sort((x, y) => y[1] - x[1]) as [readonly [number, number], readonly [number, number]];
    const bone = name[one[0]]!;
    let part: number = PART.body;
    const side = bone.slice(0, 2);
    if (/Arm|Forearm|Hand|Finger|Thumb/.test(bone) && /^[LR]_/.test(bone)) {
      part = PART.arm;
      const [elbow, wrist] = [spot(`${side}Forearm`), spot(`${side}Hand`)];
      const along = wrist.clone().sub(elbow).normalize();
      under.set([0.5, clamp(wrist.clone().sub(p).dot(along) + 0.01), 0], i * 3);
    } else if (bone !== 'Head') {
      if (p.y > neck - 0.09 && Math.abs(p.x) < 0.055 && p.z < -0.03) part = PART.neck;
      const foot = /^[LR]_(Thigh|Calf|Foot|Toe)/.test(bone) ? p.y - spot(`${side}Foot`).y - 0.03 : neck + 0.03 - p.y;
      under.set([clamp(p.y - hip + 0.03), clamp(foot), 0], i * 3);
    }
    if (bone === 'Head') {
      part = PART.hair;
      // at the back the cap reaches lower than on the brow
      const start = HAIR.from - 0.05 * Math.min(1, Math.max(-0.3, (p.z - head.z) / 0.08));
      const k = Math.min(1, Math.max(0, ((p.y - head.y) / tall - start + 0.04) / 0.04)) * HAIR.in;
      under.set([(head.x - p.x) * k, (head.y + 0.1 - p.y) * k, (head.z - p.z) * k], i * 3);
    }
    joints.set([one[0], two[0], one[1] / Math.max(1e-6, one[1] + two[1]), part], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', from.getAttribute('normal'));
  g.setAttribute('uv', from.getAttribute('uv'));
  g.setAttribute('aJoint', new THREE.BufferAttribute(joints, 4));
  g.setAttribute('aWear', new THREE.BufferAttribute(under, 3));
  g.setIndex(from.index);
  return g;
}

/** A frame at the joint of the head in which every head has the same size: crown at 0.235, sides at ±0.085, face at −0.1. */
function headOf(g: THREE.BufferGeometry, at: THREE.Vector3, head: number): THREE.Matrix4 {
  const [p, j] = [g.getAttribute('position'), g.getAttribute('aJoint')];
  const list: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++) if (j.getX(i) === head) list.push(new THREE.Vector3().fromBufferAttribute(p, i));
  const share = (values: number[], q: number): number => values.sort((x, y) => x - y)[Math.floor((values.length - 1) * q)] ?? 0;
  const crown = share(list.map((v) => v.y), 0.985) - at.y;
  const side = share(list.filter((v) => v.y > at.y + crown * 0.5).map((v) => Math.abs(v.x)), 0.93);
  const face = share(list.filter((v) => v.y > at.y + crown * 0.25 && v.y < at.y + crown * 0.7).map((v) => v.z), 0.06);
  const k = Math.min(1.25, Math.max(0.9, side / 0.085));
  return new THREE.Matrix4().makeScale(k, crown / 0.235, k).setPosition(at.x, at.y, face + 0.1 * k);
}
