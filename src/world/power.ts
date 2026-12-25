// High-voltage lines and wind turbines along the motorways: one small list for the whole region
// (`structures/power.json`, tools/bake/motorway/structures/power.py), drawn wherever they are near,
// whether their square is loaded or not. A lattice bar and a cable are one strip each that turns to
// the camera and never gets thinner than about a pixel: cheap, and it does not flicker at speed.
import * as THREE from 'three';
import { read } from './files';
import type { Tower } from './tiles/towers';

export interface PowerFile {
  credit: string;
  /** x, z, foot (sea level), design, height, compass radians the line runs. */
  towers: [number, number, number, number, number, number][];
  /** Two towers each. */
  spans: [number, number][];
  /** x, z, foot, height of the hub, radius of the rotor. */
  turbines: [number, number, number, number, number][];
}
type Mast = PowerFile['towers'][number];

interface Arm {
  /** Height and half length, in tower heights. */
  y: number;
  half: number;
  /** Cables on each side, as shares of the half length. */
  at: number[];
}
/** By the numbers of TYPES in power.py: Donau, Tonne, one level, Donau with a third arm below. */
export const DESIGNS: Arm[][] = [
  [{ y: 0.68, half: 0.28, at: [0.58, 1] }, { y: 0.86, half: 0.18, at: [1] }],
  [{ y: 0.62, half: 0.13, at: [1] }, { y: 0.76, half: 0.17, at: [1] }, { y: 0.9, half: 0.13, at: [1] }],
  [{ y: 0.84, half: 0.36, at: [0.4, 0.7, 1] }],
  [{ y: 0.48, half: 0.26, at: [0.4, 0.7, 1] }, { y: 0.66, half: 0.27, at: [0.58, 1] }, { y: 0.83, half: 0.18, at: [1] }],
];
const armsOf = (t: Mast): Arm[] => DESIGNS[t[3]] ?? DESIGNS[0]!;
const FOOT = 0.065;
const NECK = 0.022;
const TIP = 0.01;
/** Length of an insulator, in tower heights. */
const HANG = 0.045;
/** Metres: towers with all their bars, towers at all, cables. */
const NEAR = 350;
const FAR = 3000;
const CABLES = 1600;
const CELL = 1000;
/** Metres to the camera from where a tower is solid. */
const SOLID = 500;

type Bar = [ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number];
const CORNERS = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;

const halfAt = (y: number, neck: number): number => (y < neck ? FOOT + ((NECK - FOOT) * Math.max(0, y)) / neck : NECK + ((TIP - NECK) * (y - neck)) / (1 - neck));

/** The bars of a tower of height 1, arms along x; `fine` = with all the bracing. Widths in metres. */
export function towerBars(arms: readonly Arm[], fine: boolean): Bar[] {
  const out: Bar[] = [];
  const neck = arms[0]!.y;
  const rows = [-0.06, ...(fine ? [0.13, 0.25, 0.35, 0.43].filter((y) => y < neck - 0.04) : [neck / 2]), neck];
  const upper = fine ? 5 : 2;
  for (let k = 1; k <= upper; k++) rows.push(neck + ((1 - neck) * k) / upper);
  for (let r = 0; r + 1 < rows.length; r++) {
    const [y0, y1] = [rows[r]!, rows[r + 1]!];
    const [w0, w1] = [halfAt(y0, neck), halfAt(y1, neck)];
    CORNERS.forEach(([x, z], k) => {
      const [u, v] = CORNERS[(k + 1) % 4]!;
      out.push([x * w0, y0, z * w0, x * w1, y1, z * w1, 0.2], [x * w0, y0, z * w0, u * w1, y1, v * w1, 0.1]);
      if (fine) out.push([u * w0, y0, v * w0, x * w1, y1, z * w1, 0.1], [x * w1, y1, z * w1, u * w1, y1, v * w1, 0.1]);
    });
  }
  for (const { y, half, at } of arms) {
    const w = halfAt(y, neck);
    const up = Math.min(0.05, half * 0.25);
    for (const s of [-1, 1]) {
      for (const z of [-w, w]) {
        out.push([s * w, y, z, s * half, y, 0, 0.14], [s * w, y + up, z, s * half, y, 0, 0.12]);
        const x = (q: number): number => s * (w + (half - w) * q);
        if (fine) for (const [a, b] of [[0.15, 0.4], [0.4, 0.65], [0.65, 0.9]] as const) out.push([x(a), y, z * (1 - a), x(b), y + up * (1 - b), z * (1 - b), 0.08]);
      }
      for (const q of at) out.push([s * half * q, y, 0, s * half * q, y - HANG, 0, 0.16]);
    }
  }
  return out;
}

/** Where the cables hang on a tower of height 1: [side, height]; the last one is the earth wire on the tip. */
export const hooks = (arms: readonly Arm[]): [number, number][] => [
  ...arms.flatMap((a) => a.at.flatMap((q) => [[-a.half * q, a.y - HANG], [a.half * q, a.y - HANG]] as [number, number][])),
  [0, 1],
];

/** Strips: position = a point of the axis, aAlong = the axis, aWide = half the width with the side as its sign. */
function strips(bars: readonly Bar[]): THREE.BufferGeometry {
  const [p, d, w, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (const [ax, ay, az, bx, by, bz, width] of bars) {
    const n = w.length;
    p.push(ax, ay, az, ax, ay, az, bx, by, bz, bx, by, bz);
    for (let i = 0; i < 4; i++) d.push(bx - ax, by - ay, bz - az);
    w.push(-width / 2, width / 2, -width / 2, width / 2);
    index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(p, (_, i) => (i % 3 === 1 ? 127 : 0)), 3, true));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(d, 3));
  g.setAttribute('aWide', new THREE.Float32BufferAttribute(w, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** `thin`: least half width per metre of distance (about half a pixel); `fade`: what is widened gets fainter by as much. */
function stripMaterial(colour: number, thin: number, fade: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.7, side: THREE.DoubleSide, transparent: fade, depthWrite: !fade });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aAlong; attribute float aWide; varying float vThin;').replace('#include <begin_vertex>', /* glsl */ `
      mat4 stripTo = modelMatrix;
      #ifdef USE_INSTANCING
        stripTo = modelMatrix * instanceMatrix;
      #endif
      mat3 stripTurn = mat3(stripTo);
      vec3 stripEye = cameraPosition - (stripTo * vec4(position, 1.)).xyz;
      vec3 stripSide = cross(stripTurn * aAlong, stripEye);
      stripSide /= max(length(stripSide), 1e-5);
      float stripHalf = max(abs(aWide), length(stripEye) * ${thin.toFixed(5)});
      vThin = abs(aWide) / stripHalf;
      vec3 transformed = position + (stripSide * stripTurn) * stripHalf * sign(aWide) / dot(stripTurn[1], stripTurn[1]);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vThin;');
    if (fade) s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= clamp(vThin * 1.6, .3, 1.);');
  };
  m.customProgramCacheKey = () => `strips${thin}${fade}`;
  return m;
}

const matrixOf = (t: Mast): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(-t[5]).scale(new THREE.Vector3(t[4], t[4], t[4])).setPosition(t[0], t[2], t[1]);

/** The cables of a span as chains of points; they sag by a share of the length. */
export function cablesOf(a: Mast, b: Mast, parts = 7): THREE.Vector3[][] {
  const run = new THREE.Vector3(b[0] - a[0], 0, b[1] - a[1]);
  const span = run.length();
  const right = new THREE.Vector3(-run.z, 0, run.x).normalize();
  // the hooks of both ends by the side of the run they are on, upper and outer ones last
  const ends = [a, b].map((t) => {
    const m = matrixOf(t);
    const all = hooks(armsOf(t)).map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(m));
    const top = all.pop()!;
    const side = (v: THREE.Vector3): number => (v.x - t[0]) * right.x + (v.z - t[1]) * right.z;
    const sorted = (l: THREE.Vector3[]): THREE.Vector3[] => l.sort((p, q) => p.y - q.y || Math.abs(side(p)) - Math.abs(side(q)));
    return { top, left: sorted(all.filter((v) => side(v) < 0)), right: sorted(all.filter((v) => side(v) >= 0)) };
  });
  const pairs: [THREE.Vector3, THREE.Vector3][] = [[ends[0]!.top, ends[1]!.top]];
  for (const s of ['left', 'right'] as const) {
    const [p, q] = [ends[0]![s], ends[1]![s]];
    // designs with unequal numbers of cables share the upper ones
    for (let k = 1; k <= Math.min(p.length, q.length); k++) pairs.push([p.at(-k)!, q.at(-k)!]);
  }
  return pairs.map(([p, q], k) => Array.from({ length: parts + 1 }, (_, i) => {
    const u = i / parts;
    const v = p.clone().lerp(q, u);
    v.y -= 4 * u * (1 - u) * Math.min(span * (k ? 0.028 : 0.018), 14);
    return v;
  }));
}

/** A tower as whoever flies or drives into it meets it: a tapered shaft and its arms. */
export function solidOf(t: Mast, id: string): Tower {
  const arms = armsOf(t);
  const m = matrixOf(t);
  const vertices: number[] = [];
  const indices: number[] = [];
  const block = (y0: number, y1: number, lo: [number, number], hi: [number, number]): void => {
    const n = vertices.length / 3;
    for (const [y, [x, z]] of [[y0, lo], [y1, hi]] as const) for (const [i, j] of CORNERS) vertices.push(...new THREE.Vector3(i * x, y, j * z).applyMatrix4(m).toArray());
    for (let k = 0; k < 4; k++) indices.push(n + k, n + ((k + 1) % 4), n + 4 + k, n + 4 + k, n + ((k + 1) % 4), n + 4 + ((k + 1) % 4));
    indices.push(n + 4, n + 5, n + 6, n + 4, n + 6, n + 7);
  };
  block(-0.06, arms[0]!.y, [FOOT, FOOT], [NECK, NECK]);
  block(arms[0]!.y, 1, [NECK, NECK], [TIP, TIP]);
  for (const a of arms) block(a.y - 0.01, a.y + 0.02, [a.half, NECK], [a.half, NECK]);
  return { id, x: t[0], z: t[1], vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

function turbine([x, z, foot, hub, radius]: PowerFile['turbines'][number], paint: THREE.Material, tips: THREE.Material): { group: THREE.Group; rotor: THREE.Group; solid: Tower } {
  const group = new THREE.Group();
  const shaft = new THREE.CylinderGeometry(hub * 0.016, hub * 0.03, hub + 2, 14, 1, true).translate(0, hub / 2 - 1, 0);
  group.add(new THREE.Mesh(shaft, paint), new THREE.Mesh(new THREE.BoxGeometry(3, 3.2, 9).translate(0, hub + 1, 1.5), paint));
  const rotor = new THREE.Group();
  rotor.position.set(0, hub + 1, -4);
  rotor.add(new THREE.Mesh(new THREE.SphereGeometry(1.7, 10, 6), paint));
  const wide = (q: number): number => radius * 0.045 * (1.15 - q);
  for (let k = 0; k < 3; k++) {
    for (const [from, to, look] of [[0.02, 0.86, paint], [0.86, 1, tips]] as const) {
      const blade = new THREE.CylinderGeometry(wide(to), wide(from), radius * (to - from), 6).scale(1, 1, 0.22).translate(0, (radius * (to + from)) / 2, 0);
      const mesh = new THREE.Mesh(blade, look);
      mesh.rotation.z = (k * 2 * Math.PI) / 3;
      rotor.add(mesh);
    }
  }
  group.add(rotor);
  group.position.set(x, foot, z);
  group.rotation.y = 2.2; // into the wind from the west-south-west
  group.updateMatrixWorld(true);
  const g = shaft.clone().applyMatrix4(group.matrixWorld);
  return { group, rotor, solid: { id: `turbine ${x} ${z}`, x, z, vertices: Float32Array.from(g.getAttribute('position').array), indices: Uint32Array.from(g.index!.array) } };
}

interface Cell {
  x: number;
  z: number;
  spans: [number, number][];
  mesh: THREE.Mesh | null;
}

export class Power {
  readonly group = new THREE.Group();
  /** Everything here that is solid, for `Towers`. */
  readonly solids: Tower[];
  private meshes: { type: number; near: boolean; mesh: THREE.InstancedMesh }[] = [];
  private matrices: THREE.Matrix4[];
  private cells = new Map<string, Cell>();
  private wind: { group: THREE.Group; rotor: THREE.Group; solid: Tower }[];
  private cable = stripMaterial(0x3c4144, 0.00045, true);
  private at = { x: Infinity, z: Infinity };

  constructor(readonly file: PowerFile) {
    this.group.name = 'power lines';
    this.matrices = file.towers.map(matrixOf);
    const steel = stripMaterial(0x7d8688, 0.0004, false);
    DESIGNS.forEach((arms, type) => {
      const many = file.towers.filter((t) => t[3] === type).length;
      for (const near of many ? [true, false] : []) {
        const mesh = new THREE.InstancedMesh(strips(towerBars(arms, near)), steel, many);
        mesh.name = `pylon ${type} ${near ? 'near' : 'far'}`;
        mesh.frustumCulled = false; // its list holds only what is near
        mesh.count = 0;
        mesh.userData.shadow = 'none';
        this.meshes.push({ type, near, mesh });
        this.group.add(mesh);
      }
    });
    for (const s of file.spans) {
      const [a, b] = [file.towers[s[0]]!, file.towers[s[1]]!];
      const [i, j] = [Math.floor((a[0] + b[0]) / 2 / CELL), Math.floor((a[1] + b[1]) / 2 / CELL)];
      const cell = this.cells.get(`${i}_${j}`) ?? { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, spans: [], mesh: null };
      cell.spans.push(s);
      this.cells.set(`${i}_${j}`, cell);
    }
    const paint = new THREE.MeshStandardMaterial({ color: 0xdfe2e2, roughness: 0.5 });
    const tips = new THREE.MeshStandardMaterial({ color: 0x9c2f26, roughness: 0.5 });
    this.wind = file.turbines.map((t) => turbine(t, paint, tips));
    for (const w of this.wind) this.group.add(w.group);
    this.solids = [...file.towers.map((t, i) => solidOf(t, `pylon ${i}`)), ...this.wind.map((w) => w.solid)];
  }

  static async load(url: string): Promise<Power> {
    return new Power((await (await read(url)).json()) as PowerFile);
  }

  /** For `Towers`: true where something is too far from the camera to be made solid. */
  readonly tooFar = (x: number, z: number): boolean => !(Math.hypot(x - this.at.x, z - this.at.z) < SOLID);

  update(camera: THREE.Camera, seconds = performance.now() / 1000): void {
    const { x, z } = camera.position;
    for (const { rotor, group } of this.wind) {
      group.visible = Math.hypot(group.position.x - x, group.position.z - z) < FAR * 1.5;
      if (group.visible) rotor.rotation.z = (seconds * 1.5) % (2 * Math.PI);
    }
    if (Math.hypot(x - this.at.x, z - this.at.z) < 40) return;
    this.at = { x, z };
    for (const { type, near, mesh } of this.meshes) {
      let n = 0;
      this.file.towers.forEach((t, i) => {
        const d = Math.hypot(t[0] - x, t[1] - z);
        if (t[3] === type && d < FAR && d < NEAR === near) mesh.setMatrixAt(n++, this.matrices[i]!);
      });
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const c of this.cells.values()) {
      const near = Math.hypot(c.x - x, c.z - z) < CABLES;
      if (near && !c.mesh) this.group.add((c.mesh = this.cablesIn(c)));
      else if (!near && c.mesh) {
        this.group.remove(c.mesh);
        c.mesh.geometry.dispose();
        c.mesh = null;
      }
    }
  }

  private cablesIn(c: Cell): THREE.Mesh {
    const bars: Bar[] = [];
    for (const [a, b] of c.spans) {
      for (const line of cablesOf(this.file.towers[a]!, this.file.towers[b]!)) {
        for (let i = 0; i + 1 < line.length; i++) bars.push([line[i]!.x - c.x, line[i]!.y, line[i]!.z - c.z, line[i + 1]!.x - c.x, line[i + 1]!.y, line[i + 1]!.z - c.z, 0.05]);
      }
    }
    const mesh = new THREE.Mesh(strips(bars), this.cable);
    mesh.name = 'cables';
    mesh.userData.shadow = 'none';
    mesh.position.set(c.x, 0, c.z);
    return mesh;
  }
}
