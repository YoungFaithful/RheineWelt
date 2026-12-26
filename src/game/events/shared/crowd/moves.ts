// What people in the crowd do, worked out once for every kind of figure and kept as a table of joint positions
// (one row per moment), so that the graphics chip can pose hundreds of them by itself (material.ts).
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FigureInfo, FigureLibrary } from '../../../../people/library';

/** Moments a second. */
export const RATE = 20;
/** Joints of the pack's simple figures, and after them the places things are fastened to. */
export const JOINTS = 22;
export const AT = { head: JOINTS, chest: JOINTS + 1, hip: JOINTS + 2, left: JOINTS + 3, right: JOINTS + 4 } as const;
export const PLACES = JOINTS + 5;
export const WIDE = PLACES * 3;

export type MoveName = 'idle' | 'cheer' | 'wave' | 'clap' | 'beer' | 'walk' | 'march' | 'drum' | 'horn' | 'sit' | 'sitClap' | 'sitWave' | 'throw' | 'speak' | 'shout' | 'guard';

/** Points a limb: R_/L_ with UpperArm, Forearm, Thigh or Calf. */
export type Aim = (joint: string, x: number, y: number, z: number) => void;
export interface Move {
  clip: 'idle' | 'walk' | 'sit';
  /** Seconds taken from the clip; it runs forth and back when `there` is set, so that it has no seam. */
  seconds: number | 'clip';
  there?: boolean;
  from?: number;
  /** Arms (or legs) laid over the clip: aims are directions in the figure's frame (it faces −z, its right is +x). `t` runs 0..1. */
  arms?: (aim: Aim, t: number) => void;
  /** Hops, metres. */
  up?: (t: number) => number;
  /** For performers only (a drummer, a speaker, somebody on a float): their arms are free, `stretched` is not asked. */
  stage?: boolean;
}
const turn = 2 * Math.PI;
const s = (t: number, n = 1, off = 0): number => Math.sin((t * n + off) * turn);

/** Elbows at the ribs, hands meeting before the chest; `apart` = 0 together .. 1. */
function clapping(aim: Aim, apart: number): void {
  for (const k of [-1, 1]) {
    const side = k < 0 ? 'L' : 'R';
    aim(`${side}_UpperArm`, k * 0.25, -0.95, -0.2);
    aim(`${side}_Forearm`, k * (0.34 * apart - 0.72), 0.42, -0.55);
  }
}

export const MOVES: Record<MoveName, Move> = {
  idle: { clip: 'idle', seconds: 3, there: true },
  // both fists beside the chin, elbows low: as high as the shoulders they would look like straight arms from behind (`seenBent`)
  cheer: {
    clip: 'idle', seconds: 1.6,
    arms: (aim, t) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.66, -0.6 + 0.1 * s(t, 2), -0.32);
        aim(`${side}_Forearm`, k * (-0.02 + 0.14 * s(t, 2, 0.1)), 1, -0.08);
      }
    },
    up: (t) => 0.05 * Math.abs(s(t, 1)),
  },
  // loosely beside the head: the elbow stays low, only the forearm goes to and fro
  wave: {
    clip: 'idle', seconds: 1.5,
    arms: (aim, t) => {
      aim('R_UpperArm', 0.72, -0.55, -0.35);
      aim('R_Forearm', 0.02 + 0.32 * s(t, 1), 1, -0.22);
    },
  },
  clap: {
    clip: 'idle', seconds: 1,
    arms: (aim, t) => clapping(aim, 0.5 + 0.5 * s(t, 2)),
  },
  beer: {
    clip: 'idle', seconds: 3, there: true, from: 4,
    arms: (aim, t) => {
      const lift = Math.max(0, s(t)) ** 2 * 0.5;
      aim('R_UpperArm', 0.3, -0.85 + lift * 0.5, -0.45);
      aim('R_Forearm', -0.18, 0.35 + lift, -0.9);
    },
  },
  walk: { clip: 'walk', seconds: 'clip' },
  march: {
    clip: 'walk', seconds: 'clip',
    arms: (aim, t) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        const swing = k * 0.55 * s(t, 1, 0.02);
        aim(`${side}_UpperArm`, k * 0.14, -1, swing);
        aim(`${side}_Forearm`, k * 0.02, -1, swing - 0.25);
      }
    },
  },
  drum: {
    clip: 'walk', seconds: 'clip',
    arms: (aim, t) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.4, -0.9, -0.3);
        aim(`${side}_Forearm`, k * -0.12, -0.05 + 0.3 * k * s(t, 2), -1);
      }
    },
  },
  // for the band only: hands at the instrument, elbows before the chest
  horn: {
    clip: 'walk', seconds: 'clip', stage: true,
    arms: (aim) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.5, -0.35, -0.8);
        aim(`${side}_Forearm`, k * -0.75, 0.68, -0.5);
      }
    },
  },
  sit: { clip: 'sit', seconds: 2, there: true },
  sitClap: {
    clip: 'sit', seconds: 1.2,
    arms: (aim, t) => clapping(aim, 0.5 + 0.5 * s(t, 2)),
  },
  sitWave: {
    clip: 'sit', seconds: 1.3,
    arms: (aim, t) => {
      aim('R_UpperArm', 0.72, -0.55, -0.35);
      aim('R_Forearm', 0.02 + 0.3 * s(t), 1, -0.22);
      aim('L_UpperArm', -0.2, -0.95, -0.25);
      aim('L_Forearm', 0.35, -0.3, -0.9);
    },
  },
  // out of the bag before the belly and away to the side, from below: the hand never gets as high as the shoulder
  throw: {
    clip: 'idle', seconds: 1.4,
    arms: (aim, t) => {
      const f = 0.5 + 0.5 * s(t);
      aim('R_UpperArm', 0.3 + 0.35 * f, -0.9, -0.3);
      aim('R_Forearm', -0.55 + 1.35 * f, -0.15 + 0.4 * f, -0.75);
      aim('L_UpperArm', -0.3, -0.9, -0.3);
      aim('L_Forearm', 0.35, -0.05, -0.9);
    },
  },
  // a speaker's open hands, both of them, elbows at his sides
  speak: {
    clip: 'idle', seconds: 3.2,
    arms: (aim, t) => {
      aim('R_UpperArm', 0.6, -0.8 + 0.06 * s(t, 2), -0.3);
      aim('R_Forearm', 0.35 + 0.25 * s(t, 2, 0.1), 0.65 + 0.2 * s(t, 1), -0.45);
      aim('L_UpperArm', -0.6, -0.8 + 0.06 * s(t, 1, 0.3), -0.3);
      aim('L_Forearm', -0.35 - 0.25 * s(t, 1, 0.4), 0.65 + 0.2 * s(t, 2, 0.2), -0.45);
    },
  },
  // hands at the mouth, to be heard over the square
  shout: {
    clip: 'idle', seconds: 2.4,
    arms: (aim, t) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.55, -0.5, -0.65);
        aim(`${side}_Forearm`, k * (-0.62 + 0.05 * s(t, 2)), 0.85, -0.2);
      }
    },
  },
  guard: {
    clip: 'idle', seconds: 2, there: true,
    arms: (aim) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.16, -1, 0.02);
        aim(`${side}_Forearm`, k * 0.02, -1, -0.12);
      }
    },
  },
};

type Way = readonly [number, number, number];
/** The hand counts as raised from this far under the shoulder on, in lengths of the arm. */
const RAISED = -0.3;
/** Cosine of the bend a raised arm must have at least: 55 degrees. */
const BENT = Math.cos((55 * Math.PI) / 180);
/**
 * In a crowd no arm is ever stretched out forwards, sideways or upwards: a single straight raised arm is a Nazi salute to whoever
 * sees it, and from the side one arm hides the other. An arm that is raised is clearly bent. For every movement, also
 * a caller's own, but not those marked `stage`; ways are those of upper arm and forearm.
 */
export function stretched(upper: Way, fore: Way): boolean {
  const [a, b] = [Math.hypot(...upper), Math.hypot(...fore)];
  const high = (upper[1] / a + fore[1] / b) / 2;
  return high > RAISED && (upper[0] * fore[0] + upper[1] * fore[1] + upper[2] * fore[2]) / (a * b) > BENT;
}
/** The moments (0..1) at which a movement breaks that rule by its own aims, in-between pictures included. */
export function wrongMoments(move: Move, steps = 240): number[] {
  const wrong: number[] = [];
  if (move.stage) return wrong;
  for (let i = 0; i < steps; i++) {
    const ways = new Map<string, Way>();
    move.arms?.((joint, x, y, z) => void ways.set(joint, [x, y, z]), i / steps);
    if (['L', 'R'].some((k) => {
      const [u, f] = [ways.get(`${k}_UpperArm`), ways.get(`${k}_Forearm`)];
      // an arm of which only half is aimed cannot be judged: aim both
      return u && f ? stretched(u, f) : !!u !== !!f;
    })) wrong.push(i / steps);
  }
  return wrong;
}

/** Metres of upper arm and forearm, near enough for every figure of the pack. */
const [UPPER, FORE] = [0.29, 0.26];
/** Degrees an arm must be seen bent by, wherever it is seen from. */
export const SEEN_BENT = 60;
/**
 * How an arm looks in a picture: the smallest bend at the elbow, in degrees, seen from every side and from eye level up to 35 degrees
 * above, while the hand is over the shoulder and the arm is not much foreshortened. `stretched` measures the bend in space; with the
 * elbow as high as the shoulder even a right angle is one straight raised arm to whoever stands behind or beside it. 180 = never raised.
 */
export function seenBent(upper: Way, fore: Way): number {
  const own = (w: Way, long: number): Way => w.map((v) => (v * long) / Math.hypot(...w)) as unknown as Way;
  const [u, f] = [own(upper, UPPER), own(fore, FORE)];
  let least = 180;
  for (let pitch = 0; pitch <= 35; pitch += 5) for (let turn = 0; turn < 360; turn += 5) {
    const [a, p] = [(turn * Math.PI) / 180, (pitch * Math.PI) / 180];
    const flat = ([x, y, z]: Way): [number, number] => [x * Math.cos(a) + z * Math.sin(a), y * Math.cos(p) - (z * Math.cos(a) - x * Math.sin(a)) * Math.sin(p)];
    const [q, r] = [flat(u), flat(f)];
    if (q[1] + r[1] < 0.05 || Math.hypot(q[0] + r[0], q[1] + r[1]) < 0.3) continue;
    const cos = (q[0] * r[0] + q[1] * r[1]) / (Math.hypot(...q) * Math.hypot(...r));
    least = Math.min(least, (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
  }
  return least;
}
/** The moments at which an arm looks straight in a picture (`seenBent`). For every movement of a crowd, beside `wrongMoments`; not for `stage`. */
export function straightViews(move: Pick<Move, 'arms' | 'stage'>, steps = 60): number[] {
  const wrong: number[] = [];
  if (move.stage) return wrong;
  for (let i = 0; i < steps; i++) {
    const ways = new Map<string, Way>();
    move.arms?.((joint, x, y, z) => void ways.set(joint, [x, y, z]), i / steps);
    if (['L', 'R'].some((k) => {
      const [u, f] = [ways.get(`${k}_UpperArm`), ways.get(`${k}_Forearm`)];
      return u && f && seenBent(u, f) <= SEEN_BENT;
    })) wrong.push(i / steps);
  }
  return wrong;
}

export interface Row {
  first: number;
  count: number;
  /** Ground covered by one round of a walk, m/s at the table's own pace; 0 = stands. */
  speed: number;
}

/** One kind of figure: its body as it stands in the file, and its rows of the table. */
export interface Kind {
  id: string;
  geometry: THREE.BufferGeometry;
  map: THREE.Texture;
  rows: Record<string, Row>;
  /** Number of the joint of the head. */
  head: number;
}

/** Rows a table can have: graphics chips take no picture higher than this, and draw nobody without a word. */
export const MOST_ROWS = 16384;
/** Stops with a clear error when the table of movements has grown too long. */
export function checkRows(rows: number, kinds: number, moves: number): void {
  if (rows > MOST_ROWS) throw new Error(`crowd: the table of movements has ${rows} rows (${kinds} kinds of figures, ${moves} movements), at most ${MOST_ROWS} can be drawn; take fewer kinds, or fewer or shorter movements`);
}

/** The table for all kinds together, and the bodies. `extra` = movements of the caller, beside those above. */
export async function learn(library: FigureLibrary, ids: readonly string[], extra: Readonly<Record<string, Move>> = {}, only?: readonly MoveName[]): Promise<{ kinds: Kind[]; table: THREE.DataTexture }> {
  const kinds: Kind[] = [];
  const rows: number[][] = [];
  for (const id of ids) {
    const info = library.list().find((f) => f.id === id);
    const kind = info && (await learnOne(library, info, rows, { ...(only ? Object.fromEntries(only.map((n) => [n, MOVES[n]])) : MOVES), ...extra }));
    if (kind) kinds.push(kind);
  }
  checkRows(rows.length, kinds.length, Object.keys({ ...MOVES, ...extra }).length);
  const data = new Uint16Array(rows.length * WIDE * 4);
  rows.forEach((r, i) => {
    for (let k = 0; k < r.length; k++) data[i * WIDE * 4 + k] = THREE.DataUtils.toHalfFloat(r[k]!);
  });
  const table = new THREE.DataTexture(data, WIDE, Math.max(1, rows.length), THREE.RGBAFormat, THREE.HalfFloatType);
  table.needsUpdate = true;
  return { kinds, table };
}

async function learnOne(library: FigureLibrary, info: FigureInfo, rows: number[][], moves: Readonly<Record<string, Move>>): Promise<Kind | null> {
  const [file, clips] = await Promise.all([library.file(info.lod.far.file), library.clips(info)]);
  if (!file || !clips.size) return null;
  const root = cloneSkinned(file.scene);
  let mesh: THREE.SkinnedMesh | null = null;
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  const body = mesh as THREE.SkinnedMesh | null;
  if (!body) return null;
  const bones = body.skeleton.bones;
  if (bones.length !== JOINTS) throw new Error(`crowd: ${info.id} has ${bones.length} joints`);
  const byName = new Map(bones.map((b, i) => [b.name, i]));
  const rest = bones.map((_, i) => new THREE.Vector3().setFromMatrixPosition(body.skeleton.boneInverses[i]!.clone().invert()));
  const geometry = bodyOf(body, rest, byName);
  const head = headOf(geometry, rest[byName.get('Head')!]!, byName);
  const joint = (n: string): number => byName.get(n)!;
  /** Where things are fastened, in the resting figure. */
  const spots = [
    { joint: joint('Head'), at: head },
    { joint: joint('Spine2'), at: new THREE.Matrix4().setPosition(rest[joint('Spine2')]!) },
    { joint: joint('Pelvis'), at: new THREE.Matrix4().setPosition(rest[joint('Pelvis')]!) },
  ];

  const mixer = new THREE.AnimationMixer(root);
  const out: Record<string, Row> = {};
  const [m, back, parent, now] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Quaternion()];
  const [a, b, dir] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const childOf: Record<string, string> = { L_UpperArm: 'L_Forearm', R_UpperArm: 'R_Forearm', L_Forearm: 'L_Hand', R_Forearm: 'R_Hand', L_Thigh: 'L_Calf', R_Thigh: 'R_Calf', L_Calf: 'L_Foot', R_Calf: 'R_Foot' };
  const aim: Aim = (name, x, y, z) => {
    const [bone, child] = [bones[joint(name)]!, bones[joint(childOf[name]!)]!];
    bone.updateWorldMatrix(true, true);
    a.setFromMatrixPosition(bone.matrixWorld);
    b.setFromMatrixPosition(child.matrixWorld).sub(a).normalize();
    dir.set(x, y, z).normalize();
    bone.getWorldQuaternion(now);
    now.premultiply(new THREE.Quaternion().setFromUnitVectors(b, dir));
    bone.parent!.getWorldQuaternion(parent);
    bone.quaternion.copy(parent.invert().multiply(now));
  };
  for (const [name, move] of Object.entries(moves)) {
    const clip = clips.get(move.clip)!;
    const seconds = move.seconds === 'clip' ? clip.info.seconds : move.seconds;
    const count = Math.round(seconds * (move.there ? 2 : 1) * RATE);
    mixer.stopAllAction();
    const action = mixer.clipAction(clip.far);
    action.play();
    out[name] = { first: rows.length, count, speed: move.clip === 'walk' ? (clip.info.naturalSpeed ?? 1.4) * info.speedScale : 0 };
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const at = move.there ? seconds * (1 - Math.abs(1 - 2 * t)) : seconds * t;
      // clips that are laid over hold still, else the seam would show
      mixer.setTime((move.from ?? 0) + (move.arms && !move.there && move.clip !== 'walk' ? 0 : at));
      // the mixer writes only joints whose own value changes: what the arms do here is taken back below
      const own = bones.map((bone) => bone.quaternion.clone());
      move.arms?.(aim, t);
      root.updateMatrixWorld(true);
      if (!move.stage) for (const side of ['L', 'R']) {
        const [p, q, r] = ['UpperArm', 'Forearm', 'Hand'].map((n) => new THREE.Vector3().setFromMatrixPosition(bones[joint(`${side}_${n}`)]!.matrixWorld)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
        if (stretched(q.clone().sub(p).toArray(), r.clone().sub(q).toArray())) console.error(`crowd: ${info.id} stretches an arm out in "${name}", picture ${i}`);
      }
      const lift = move.up?.(t) ?? 0;
      const row: number[] = [];
      const push = (x: THREE.Matrix4): void => {
        const e = x.elements;
        row.push(e[0]!, e[4]!, e[8]!, e[12]!, e[1]!, e[5]!, e[9]!, e[13]! + lift, e[2]!, e[6]!, e[10]!, e[14]!);
      };
      const posed = bones.map((bone, k) => new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, body.skeleton.boneInverses[k]!));
      posed.forEach(push);
      for (const o of spots) push(m.multiplyMatrices(posed[o.joint]!, o.at));
      // what is held in a hand stays upright
      for (const side of ['L', 'R']) {
        a.setFromMatrixPosition(bones[joint(`${side}_Forearm`)]!.matrixWorld);
        b.setFromMatrixPosition(bones[joint(`${side}_Hand`)]!.matrixWorld);
        dir.copy(b).sub(a).normalize().multiplyScalar(0.075).add(b);
        push(back.makeTranslation(dir.x, dir.y, dir.z));
      }
      rows.push(row);
      bones.forEach((bone, k) => bone.quaternion.copy(own[k]!));
    }
  }
  mixer.stopAllAction();
  const map = (body.material as THREE.MeshStandardMaterial).map!;
  return { id: info.id, geometry, map, rows: out, head: joint('Head') };
}

/**
 * Parts of the body, for the clothes: what stays as it is, what is dyed as top and as trousers. The numbers run on
 * across a triangle, so that a hem is a straight line; `neck` therefore lies between the two it borders on, and the
 * shoes beyond the trousers: from 2 down to 0 the numbers would pass the 1 of the top, and its colour ran round the ankles.
 */
export const PART = { keep: 0, neck: 0.8, top: 1, legs: 2, shoes: 3 } as const;

/** Position, normal, picture and `aJoint` = first joint, second joint, share of the first, part of the body. */
function bodyOf(mesh: THREE.SkinnedMesh, rest: THREE.Vector3[], byName: Map<string, number>): THREE.BufferGeometry {
  const from = mesh.geometry;
  const g = new THREE.BufferGeometry();
  const n = from.getAttribute('position').count;
  const [index, weight] = [from.getAttribute('skinIndex'), from.getAttribute('skinWeight')];
  const p = new THREE.Vector3();
  const position = new Float32Array(n * 3);
  const joints = new Float32Array(n * 4);
  const name = [...byName].sort((x, y) => x[1] - y[1]).map(([k]) => k);
  const hip = rest[byName.get('Pelvis')!]!.y;
  const neck = rest[byName.get('Neck')!]!.y;
  /** How far behind the wrist, towards the fingers. */
  const [wrist, along] = [rest[byName.get('R_Hand')!]!, rest[byName.get('R_Hand')!]!.clone().sub(rest[byName.get('R_Forearm')!]!).normalize()];
  const hand = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(from.getAttribute('position'), i).applyMatrix4(mesh.bindMatrix).toArray(position, i * 3);
    const all = [0, 1, 2, 3].map((k) => [index.getComponent(i, k), weight.getComponent(i, k)] as const).sort((x, y) => y[1] - x[1]);
    const [one, two] = [all[0]!, all[1]!];
    const y = position[i * 3 + 1]!;
    const x = Math.abs(position[i * 3]!);
    const bone = name[one[0]]!;
    let part: number = PART.top;
    if (/Hand/.test(bone)) part = hand.set(Math.abs(p.x) * Math.sign(wrist.x), p.y, p.z).sub(wrist).dot(along) > 0.015 ? PART.keep : PART.top;
    else if (/Foot|Toe/.test(bone)) part = PART.shoes;
    else if (/Head|Neck/.test(bone)) part = PART.keep;
    else if (/Thigh|Calf/.test(bone) || y < hip - 0.02) part = PART.legs;
    else if (y > neck - 0.13 && x < 0.075 && position[i * 3 + 2]! < -0.03) part = PART.neck;
    joints.set([one[0], two[0], one[1] / Math.max(1e-6, one[1] + two[1]), part], i * 4);
  }
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', from.getAttribute('normal'));
  g.setAttribute('uv', from.getAttribute('uv'));
  g.setAttribute('aJoint', new THREE.BufferAttribute(joints, 4));
  g.setIndex(from.index);
  return g;
}

/** A frame at the joint of the head in which every head has the same size: crown at 0.235, sides at ±0.085, face at −0.1. */
function headOf(g: THREE.BufferGeometry, at: THREE.Vector3, byName: Map<string, number>): THREE.Matrix4 {
  const [p, j] = [g.getAttribute('position'), g.getAttribute('aJoint')];
  const list: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++) if (j.getX(i) === byName.get('Head')) list.push(new THREE.Vector3().fromBufferAttribute(p, i));
  const share = (values: number[], q: number): number => values.sort((x, y) => x - y)[Math.floor((values.length - 1) * q)]!;
  const crown = share(list.map((v) => v.y), 0.985) - at.y;
  const brow = list.filter((v) => v.y > at.y + crown * 0.5);
  const side = share(brow.map((v) => Math.abs(v.x)), 0.93);
  const face = share(list.filter((v) => v.y > at.y + crown * 0.25 && v.y < at.y + crown * 0.7).map((v) => v.z), 0.06);
  const k = Math.min(1.25, Math.max(0.9, side / 0.085));
  return new THREE.Matrix4().makeScale(k, crown / 0.235, k).setPosition(at.x, at.y, face + 0.1 * k);
}
