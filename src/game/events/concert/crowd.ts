// The guests: tens of thousands of figures in a few draw calls.
//
// Everybody belongs to one of twelve groups. A group has one pose, one kind of clothes and one mesh per level of
// detail; it jumps by moving its mesh, so that no shader has to know about it. The groups are mixed all over the hall
// and take their turn one after the other along it: that is the wave.
// Which guests a mesh holds is set again only when the camera has moved.
import * as THREE from 'three';
import type { FigureLibrary } from '../../../people/library';
import { bake, type Baked } from './bake';
import { lightAt, type Rgb } from './light';
import { reach, type Spot3 } from './limbs';
import { FLARES, STAGE, asideOf, guests, hides, random, type Guest } from './plan';

type P = [number, number, number];
/** Left and right hand in the figure's frame (it faces −z). */
export type Hands = [Spot3, Spot3];
interface Pose {
  hands: Hands;
  scarf?: boolean;
}
/** Always both arms and always bent: one straight arm would be read as a salute (limbs.ts, `stretched`). */
const UP: Pose = { hands: [[-0.34, 1.82, -0.16], [0.34, 1.84, -0.16]] };
const UNEVEN: Pose = { hands: [[-0.36, 1.7, -0.2], [0.3, 1.86, -0.16]] };
const CLAP: Pose = { hands: [[-0.06, 1.9, -0.2], [0.06, 1.9, -0.2]] };
/** Claps before the chest. */
const CHEST: Pose = { hands: [[-0.04, 1.32, -0.32], [0.04, 1.32, -0.32]] };
const DOWN: Pose = { hands: [[-0.27, 0.86, -0.1], [0.27, 0.86, -0.1]] };
const SCARF: Pose = { hands: [[-0.44, 1.92, -0.12], [0.44, 1.92, -0.12]], scarf: true };
/** Both hands before the chest, one over the other: they hold the pole of a small flag, or a cup. */
const FRONT: Pose = { hands: [[-0.05, 1.3, -0.3], [0.05, 1.14, -0.3]] };

interface Kind {
  pose: Pose;
  shirt: Rgb;
  hair: Rgb;
  /** The figure for those close by. */
  look: string;
  /** How high it jumps on the floor. */
  jump: number;
}
const [BLACK, WHITE, RED, GREY, NAVY, OLIVE]: Rgb[] = [[0.02, 0.02, 0.022], [0.62, 0.6, 0.58], [0.5, 0.03, 0.03], [0.16, 0.16, 0.17], [0.03, 0.045, 0.11], [0.1, 0.1, 0.06]];
const [BROWN, FAIR, JET]: Rgb[] = [[0.05, 0.03, 0.018], [0.32, 0.21, 0.1], [0.012, 0.01, 0.01]];
const KINDS: readonly Kind[] = [
  { pose: UP, shirt: BLACK!, hair: BROWN!, look: 'man_denim', jump: 0.34 },
  { pose: UNEVEN, shirt: RED!, hair: JET!, look: 'man_red', jump: 0.22 },
  { pose: CLAP, shirt: GREY!, hair: FAIR!, look: 'woman_sport', jump: 0.12 },
  { pose: DOWN, shirt: BLACK!, hair: BROWN!, look: 'man_jacket', jump: 0.05 },
  { pose: CHEST, shirt: WHITE!, hair: BROWN!, look: 'teen_mo_summer', jump: 0.36 },
  { pose: SCARF, shirt: BLACK!, hair: JET!, look: 'teen_schulle_summer', jump: 0.1 },
  { pose: DOWN, shirt: NAVY!, hair: FAIR!, look: 'man_vest', jump: 0.26 },
  { pose: FRONT, shirt: OLIVE!, hair: BROWN!, look: 'woman_leather', jump: 0.05 },
  { pose: UP, shirt: RED!, hair: FAIR!, look: 'teen_kira_summer', jump: 0.3 },
  { pose: CHEST, shirt: BLACK!, hair: JET!, look: 'man_sweater', jump: 0.14 },
  { pose: DOWN, shirt: GREY!, hair: BROWN!, look: 'woman_cardigan', jump: 0.04 },
  { pose: FRONT, shirt: BLACK!, hair: JET!, look: 'teen_fips_summer', jump: 0.38 },
];
const SKIN: Rgb = [0.42, 0.25, 0.17];
const JEANS: Rgb = [0.05, 0.065, 0.1];

/**
 * How much of the stage's light a surface of a guest gets. He faces the stage: his front is bright, his back dark, and
 * there is an edge of light on hair, shoulders and hands. `n` in his own frame.
 */
const faces = (n: readonly [number, number, number]): number => 0.1 + 0.9 * Math.max(0, -n[2] * 0.86 + n[1] * 0.34) + 0.32 * Math.max(0, n[1]) ** 2 + 0.16 * Math.abs(n[0]);

/** Closed rounded body between two ends, in colours; a few corners only. */
class Doll {
  at: number[] = [];
  colour: number[] = [];

  tri(a: P, b: P, c: P, colour: Rgb): void {
    const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as [P, P];
    const n: P = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    const k = faces([n[0] / l, n[1] / l, n[2] / l]);
    this.at.push(...a, ...b, ...c);
    for (const p of [a, b, c]) for (let i = 0; i < 3; i++) this.colour.push(colour[i]! * k * raised(p[1]));
  }

  /** Rings of `sides` corners: middle, half width, half depth. The ends are closed. */
  rings(list: readonly { m: Spot3; w: number; d: number; c: Rgb }[], sides: number, u: P = [1, 0, 0], v: P = [0, 0, 1]): void {
    const at = (r: { m: Spot3; w: number; d: number }, k: number): P => {
      const t = ((k + 0.5) / sides) * 2 * Math.PI;
      const [c, s] = [Math.cos(t) * r.w, Math.sin(t) * r.d];
      return [0, 1, 2].map((i) => r.m[i]! + u[i]! * c + v[i]! * s) as P;
    };
    for (let i = 0; i + 1 < list.length; i++) {
      const [a, b] = [list[i]!, list[i + 1]!];
      for (let k = 0; k < sides; k++) {
        const [p, q, r, s] = [at(a, k), at(a, k + 1), at(b, k + 1), at(b, k)];
        if (b.w > 0.001) this.tri(p, r, q, b.c), this.tri(p, s, r, b.c);
        else this.tri(p, s, q, b.c);
      }
    }
  }

  limb(a: Spot3, b: Spot3, r0: number, r1: number, c: Rgb, sides: number): void {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as P;
    const l = Math.hypot(...d) || 1;
    const n = d.map((x) => x / l) as P;
    const help: P = Math.abs(n[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0];
    const u: P = [help[1] * n[2] - help[2] * n[1], help[2] * n[0] - help[0] * n[2], help[0] * n[1] - help[1] * n[0]];
    const v: P = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]];
    this.rings([{ m: a, w: r0, d: r0, c }, { m: b, w: r1, d: r1, c }, { m: [b[0] + n[0] * r1, b[1] + n[1] * r1, b[2] + n[2] * r1], w: 0, d: 0, c }], sides, u, v);
  }

  /** A red and white scarf from hand to hand. */
  scarf([a, b]: readonly [Spot3, Spot3], parts = 8): void {
    const at = (t: number, low: number): P => [a[0] + (b[0] - a[0]) * t, a[1] - 0.1 * Math.sin(Math.PI * t) - low, a[2] - 0.05];
    for (let i = 0; i < parts; i++) {
      const c: Rgb = i % 2 ? [0.75, 0.72, 0.7] : [0.6, 0.03, 0.03];
      const [p, q, r, s] = [at(i / parts, 0.17), at((i + 1) / parts, 0.17), at((i + 1) / parts, 0), at(i / parts, 0)];
      // light shines through the wool: the same on both sides
      for (const [x, y, z] of [[p, q, r], [p, r, s], [p, r, q], [p, s, r]] as [P, P, P][]) {
        this.at.push(...x, ...y, ...z);
        for (let k = 0; k < 3; k++) this.colour.push(c[0] * 0.55, c[1] * 0.55, c[2] * 0.55);
      }
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colour, 3));
    return g;
  }
}

/** Raised arms catch the lamps from the stage, also seen from behind. */
const raised = (y: number): number => 1 + 1.3 * Math.min(1, Math.max(0, (y - 1.72) / 0.2));

/** The clothes of a baked figure in the stage's light. */
export function shaded(b: Baked): Float32Array {
  const colour = b.colour.slice();
  for (let i = 0; i < b.position.length / 3; i++) {
    const light = faces([b.normal[i * 3]!, b.normal[i * 3 + 1]!, b.normal[i * 3 + 2]!]) * raised(b.position[i * 3 + 1]!);
    for (let c = 0; c < 3; c++) colour[i * 3 + c]! *= light;
  }
  return colour;
}

/** Shoulder, elbow and hand of the drawn figures. */
function arm(hand: Spot3, i: number): [Spot3, Spot3, Spot3] {
  const side = i ? 1 : -1;
  return [[side * 0.19, 1.4, 0], hand[1] > 1.5 ? [side * (Math.abs(hand[0]) < 0.2 ? 0.41 : 0.48), 1.55, -0.09] : [side * 0.33, 1.14, 0.06], hand];
}
/** Every pose with its arms, for the test that nobody stretches one out. */
export const ARMS = KINDS.map((k) => ({ look: k.look, hands: k.pose.hands, arms: k.pose.hands.map(arm) }));

/** Lays the pose over a figure of the people pack. */
export function posed(root: THREE.Object3D, hands: Hands): void {
  hands.forEach((hand, i) => reach(root, i ? 'R' : 'L', hand, hand[1] > 1.5 ? [i ? 1 : -1, -0.35, -0.1] : [i ? 0.7 : -0.7, -0.4, 0.8]));
}

function middling(k: Kind): THREE.BufferGeometry {
  const d = new Doll();
  d.rings([{ m: [0, 0, 0], w: 0.13, d: 0.09, c: JEANS }, { m: [0, 0.92, 0], w: 0.17, d: 0.12, c: JEANS }], 4);
  d.rings([{ m: [0, 0.88, 0], w: 0.17, d: 0.12, c: k.shirt }, { m: [0, 1.22, -0.01], w: 0.2, d: 0.13, c: k.shirt }, { m: [0, 1.42, 0], w: 0.21, d: 0.11, c: k.shirt }, { m: [0, 1.5, 0], w: 0.06, d: 0.06, c: k.shirt }], 6);
  d.rings([{ m: [0, 1.48, -0.01], w: 0.05, d: 0.06, c: SKIN }, { m: [0, 1.58, -0.02], w: 0.08, d: 0.1, c: SKIN }, { m: [0, 1.68, -0.01], w: 0.085, d: 0.105, c: k.hair }, { m: [0, 1.77, 0], w: 0.05, d: 0.06, c: k.hair }, { m: [0, 1.79, 0], w: 0, d: 0, c: k.hair }], 6);
  k.pose.hands.forEach((hand, i) => {
    const [shoulder, elbow] = arm(hand, i);
    d.limb(shoulder, elbow, 0.055, 0.042, k.shirt, 4);
    d.limb(elbow, hand, 0.04, 0.045, SKIN, 4);
  });
  if (k.pose.scarf) d.scarf(k.pose.hands);
  return d.geometry();
}

function simple(k: Kind): THREE.BufferGeometry {
  const d = new Doll();
  d.rings([{ m: [0, 0.3, 0], w: 0.17, d: 0.11, c: JEANS }, { m: [0, 0.9, 0], w: 0.21, d: 0.14, c: JEANS }, { m: [0, 1.42, 0], w: 0.25, d: 0.14, c: k.shirt }, { m: [0, 1.52, 0], w: 0, d: 0, c: k.shirt }], 4);
  d.rings([{ m: [0, 1.48, -0.01], w: 0.09, d: 0.1, c: SKIN }, { m: [0, 1.66, -0.01], w: 0.11, d: 0.12, c: k.hair }, { m: [0, 1.79, 0], w: 0, d: 0, c: k.hair }], 4);
  k.pose.hands.forEach((hand, i) => {
    if (hand[1] < 1.5) return;
    const [shoulder, elbow] = arm(hand, i);
    d.limb(shoulder, elbow, 0.055, 0.05, k.shirt, 3);
    d.limb(elbow, hand, 0.05, 0.05, SKIN, 3);
  });
  if (k.pose.scarf) d.scarf(k.pose.hands, 4);
  return d.geometry();
}

/** Metres from the camera to which each level is shown. */
export const REACH = { fine: 16, middling: 62 };
const MOST_FINE = 420;
/** Side of a square of the hall whose guests are taken in or left out together. */
const SQUARE = 9;

interface Square {
  sphere: THREE.Sphere;
  /** First guest and one past the last, by group. */
  groups: [number, number][];
}

export class Crowd {
  readonly group = new THREE.Group();
  readonly guests: Guest[];
  /** Those with both hands before the chest: they can hold a flag. */
  readonly bearers: Guest[];
  readonly stats = { guests: 0, shown: 0, triangles: 0 };
  /** Off = those on the floor are drawn by somebody else (photo.ts). */
  floor = true;
  private squares: Square[] = [];
  /** Place and light of every guest, in the order of `guests`. */
  readonly matrices: Float32Array;
  readonly colours: Float32Array;
  /** By group: fine, middling, simple. */
  private meshes: THREE.InstancedMesh[][] = [];
  private seen = { at: new THREE.Vector3(NaN), to: new THREE.Vector3(), fov: 0 };
  private frustum = new THREE.Frustum();
  private way = false;
  private me: [number, number, number] = [0, 0, 0];

  constructor(material: THREE.Material, seed: number, private library: FigureLibrary) {
    this.group.name = 'concert crowd';
    const next = random(seed + 1);
    const all = guests(seed).map((g) => {
      // most in the stands hold still or clap; the front of the floor jumps
      const wild = g.where === 'floor' ? 0.92 - 0.004 * (g.z - STAGE.front) : g.where === 'lower' ? 0.55 : 0.42;
      let kind = Math.floor(next() * KINDS.length);
      if (KINDS[kind]!.jump > 0.2 && next() > wild) kind = [3, 7, 10, 2, 9][Math.floor(next() * 5)]!;
      if (kind === 5 && g.where === 'floor' && next() < 0.6) kind = 0;
      return { ...g, kind, square: `${Math.floor(g.x / SQUARE)}|${Math.floor(g.z / SQUARE)}|${g.where}` };
    });
    all.sort((a, b) => (a.square < b.square ? -1 : a.square > b.square ? 1 : a.kind - b.kind));
    this.guests = all;
    this.bearers = all.filter((g) => KINDS[g.kind]!.pose === FRONT);
    this.stats.guests = all.length;
    this.matrices = new Float32Array(all.length * 16);
    this.colours = new Float32Array(all.length * 3);
    const [m, q, p, s, y] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
    let square: Square | null = null;
    all.forEach((g, i) => {
      if (!i || all[i - 1]!.square !== g.square) {
        square = { sphere: new THREE.Sphere(new THREE.Vector3((Math.floor(g.x / SQUARE) + 0.5) * SQUARE, g.y, (Math.floor(g.z / SQUARE) + 0.5) * SQUARE), SQUARE), groups: KINDS.map(() => [i, i]) };
        this.squares.push(square);
      }
      for (let k = 0; k < KINDS.length; k++) {
        if (k > g.kind) square!.groups[k] = [i + 1, i + 1];
        else if (k === g.kind) square!.groups[k]![1] = i + 1;
      }
      const size = 0.93 + next() * 0.13;
      const turn = Math.atan2(g.x * 0.9, g.z - STAGE.front + 4) + (next() - 0.5) * 0.5;
      m.compose(p.set(g.x, g.y, g.z), q.setFromAxisAngle(y, turn), s.set(size * (0.95 + next() * 0.12), size, size));
      m.toArray(this.matrices, i * 16);
      const light = lightAt(g.x, g.y + 1.6, g.z);
      const own = 0.55 + next() * 0.9;
      // whoever stands by a flare is lit from all sides
      const near = Math.min(...FLARES.map(([x, z]) => (g.y ? 99 : Math.hypot(x - g.x, z - g.z))));
      for (let c = 0; c < 3; c++) this.colours[i * 3 + c] = light[c]! * own * (near < 5 ? 1.5 : 1);
    });
    const most = KINDS.map((_, k) => all.filter((g) => g.kind === k).length);
    KINDS.forEach((kind, k) => {
      const [mid, far] = [middling(kind), simple(kind)];
      this.meshes.push([mid, mid, far].map((g, level) => {
        const mesh = new THREE.InstancedMesh(g, material, level ? most[k]! : MOST_FINE);
        mesh.setColorAt(0, new THREE.Color());
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.userData.shadow = 'none';
        mesh.name = `concert guests ${k} ${['fine', 'middling', 'simple'][level]}`;
        this.group.add(mesh);
        return mesh;
      }));
    });
    this.ready = Promise.all(KINDS.map((kind, k) => this.fine(kind, k))).then(() => undefined);
  }

  /** The figures for those close by are there. */
  readonly ready: Promise<void>;

  private async fine(kind: Kind, k: number): Promise<void> {
    let { hands } = kind.pose;
    const b = await bake(this.library, kind.look, 'far', 'idle', 1 + k, (root) => {
      posed(root, kind.pose.hands);
      // the scarf goes where the hands got to
      root.updateMatrixWorld(true);
      hands = ['L', 'R'].map((s) => new THREE.Vector3().setFromMatrixPosition(root.getObjectByName(`${s}_Hand`)!.matrixWorld).toArray()) as unknown as Hands;
    });
    if (!b) return;
    const d = new Doll();
    if (kind.pose.scarf) d.scarf(hands);
    const n = b.position.length / 3;
    const g = new THREE.BufferGeometry();
    const colour = shaded(b);
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from([...b.position, ...d.at]), 3));
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from([...colour, ...d.colour]), 3));
    g.setIndex([...b.index, ...Array.from({ length: d.at.length / 3 }, (_, i) => n + i)]);
    this.meshes[k]![0]!.geometry = g;
    this.seen.fov = 0;
  }

  /** `eye`, `to`: the camera in the hall's frame. `beat`: beats since the start. `me`: the player's feet, for whom they make way. */
  update(camera: THREE.PerspectiveCamera, eye: THREE.Vector3, to: THREE.Vector3, inverse: THREE.Matrix4, beat: number, live = true, me: readonly [number, number, number] | null = null): void {
    KINDS.forEach((kind, k) => {
      const t = (((beat + k * 0.13) % 1) + 1) % 1;
      const high = live ? kind.jump * 4 * t * (1 - t) : 0;
      const sway = !live ? 0 : Math.sin((beat / 4 + k * 0.17) * 2 * Math.PI) * 0.05;
      for (const mesh of this.meshes[k]!) mesh.position.set(sway, high, 0);
    });
    const moved = me ? Math.hypot(me[0] - this.me[0], me[1] - this.me[1], me[2] - this.me[2]) : 0;
    if (moved < 0.12 && !me === !this.way && this.seen.at.distanceTo(eye) < (me ? 0.2 : 0.6) && this.seen.to.dot(to) > 0.9995 && this.seen.fov === camera.fov) return;
    this.seen.at.copy(eye);
    this.seen.to.copy(to);
    this.seen.fov = camera.fov;
    this.way = me !== null;
    if (me) this.me = [...me];
    this.fill(camera, eye, inverse);
  }

  private fill(camera: THREE.PerspectiveCamera, eye: THREE.Vector3, world: THREE.Matrix4): void {
    // through a long lens everything is as if it were nearer
    const zoom = Math.min(1, Math.tan((camera.fov * Math.PI) / 360) / 0.6);
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world));
    for (const list of this.meshes) for (const mesh of list) mesh.count = 0;
    const put = (mesh: THREE.InstancedMesh, from: number, to: number): void => {
      const n = Math.min(to - from, mesh.instanceMatrix.count - mesh.count);
      if (n <= 0) return;
      (mesh.instanceMatrix.array as Float32Array).set(this.matrices.subarray(from * 16, (from + n) * 16), mesh.count * 16);
      (mesh.instanceColor!.array as Float32Array).set(this.colours.subarray(from * 3, (from + n) * 3), mesh.count * 3);
      mesh.count += n;
    };
    for (const q of this.squares) {
      if ((!this.floor && !q.sphere.center.y) || !this.frustum.intersectsSphere(q.sphere)) continue;
      const away = q.sphere.center.distanceTo(eye) * zoom;
      q.groups.forEach(([from, to], k) => {
        if (from === to) return;
        const [fine, mid, far] = this.meshes[k]!;
        if (away > (REACH.fine + SQUARE) * zoom) return put(away < REACH.middling ? mid! : far!, from, to);
        // close by it goes one by one
        for (let i = from; i < to; i++) {
          const g = this.guests[i]!;
          const d = Math.hypot(g.x - eye.x, g.y + 1 - eye.y, g.z - eye.z);
          const aside = this.way ? asideOf(g, this.me) : null;
          // that is where the camera stands, or looks through; who has made way counts where he stands now
          if (d < 0.75 || (this.way && hides(aside ? { ...g, x: aside[0], z: aside[1] } : g, eye, this.me))) continue;
          const mesh = d < REACH.fine ? fine! : mid!;
          put(mesh, i, i + 1);
          if (!aside || !mesh.count) continue;
          const at = (mesh.count - 1) * 16;
          (mesh.instanceMatrix.array as Float32Array)[at + 12] = aside[0];
          (mesh.instanceMatrix.array as Float32Array)[at + 14] = aside[1];
        }
      });
    }
    this.stats.shown = this.stats.triangles = 0;
    for (const list of this.meshes)
      for (const mesh of list) {
        mesh.visible = mesh.count > 0;
        for (const a of [mesh.instanceMatrix, mesh.instanceColor!]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, mesh.count * a.itemSize);
          a.needsUpdate = true;
        }
        this.stats.shown += mesh.count;
        this.stats.triangles += (mesh.count * (mesh.geometry.index ?? mesh.geometry.getAttribute('position')).count) / 3;
      }
  }

  /** The colour of the light over the whole crowd. */
  tint(material: THREE.MeshBasicMaterial, r: number, g: number, b: number): void {
    material.color.setRGB(r, g, b);
  }
}
