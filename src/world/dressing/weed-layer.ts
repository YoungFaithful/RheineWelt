// Draws the weeds of place-weeds.ts round the camera: five kinds of plain geometry without a picture, one list each of a
// fixed length, filled anew when the camera has moved a few metres. Winter colours by the calendar (season.ts).
import * as THREE from 'three';
import { vegetationUniforms } from '../vegetation/foliage';
import { WEED_CELL, type Weeds } from './place-weeds';

/** Metres up to which they are drawn, by the detail 0.4 (low) to 1; in the last quarter they sink into the ground. */
const reachOf = (detail: number): number => (detail < 0.5 ? 32 : 40 + 22 * detail);
/** Share of them that is drawn. */
const shareOf = (detail: number): number => (detail < 0.5 ? 0.25 : 0.45 + 0.55 * detail);
/** Copies of each kind that fit in the lists; a dense street has about half of it within reach. */
const ROOM = [2600, 900, 900, 900, 1400] as const;
/** The lists are filled anew after this many metres. */
const MOVE = 2.5;

/** A kind in its own size: heights 0..1; `side` = half the width of a blade, kept a pixel wide far off; `shade` = how light. */
class Shape {
  private p: number[] = [];
  private side: number[] = [];
  private shade: number[] = [];
  private index: number[] = [];
  private s: number;

  constructor(seed: number) {
    this.s = seed;
  }
  r(): number {
    return (this.s = (this.s * 16807) % 2147483647) / 2147483647;
  }
  private point(x: number, y: number, z: number, sx: number, sz: number, shade: number, tone: number): number {
    this.p.push(x, y, z);
    this.side.push(sx, sz);
    this.shade.push(shade, tone);
    return this.p.length / 3 - 1;
  }
  /** A blade from a to b that bends over; `w` = half its width at the foot; `tone` −1 dry … 1 green. */
  blade(x: number, z: number, lean: number, turn: number, h: number, w: number, tone: number, rows = 2, tip = 0): void {
    const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
    let last: [number, number] | null = null;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const [u, y] = [lean * t * t * h, h * t * (1 - 0.35 * t * lean)];
      const k = w * (1 - (1 - tip) * t);
      const at = [x + dx * u, y, z + dz * u] as const;
      const shade = 0.4 + 0.75 * t;
      if (i === rows && !tip) {
        const c = this.point(...at, 0, 0, shade, tone);
        this.index.push(last![0], last![1], c);
      } else {
        const now: [number, number] = [this.point(...at, -dz * k, dx * k, shade, tone), this.point(...at, dz * k, -dx * k, shade, tone)];
        if (last) this.index.push(last[0], last[1], now[1], last[0], now[1], now[0]);
        last = now;
      }
    }
  }
  /** A flat leaf: four corners round a middle rib. */
  leaf(x: number, y: number, z: number, turn: number, length: number, width: number, up: number, tone: number, light: number): void {
    const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
    const a = this.point(x, y, z, 0, 0, light * 0.7, tone);
    const m = 0.55;
    const l = this.point(x + dx * length * m - dz * width, y + up * m + 0.03, z + dz * length * m + dx * width, 0, 0, light, tone);
    const r = this.point(x + dx * length * m + dz * width, y + up * m, z + dz * length * m - dx * width, 0, 0, light * 0.85, tone);
    const e = this.point(x + dx * length, y + up, z + dz * length, 0, 0, light, tone);
    this.index.push(a, r, l, l, r, e);
  }
  /** The ground of a strip: a ribbon with frayed edges. */
  dirt(parts: number, half: number): void {
    let last: [number, number] | null = null;
    for (let i = 0; i <= parts; i++) {
      const w = i === 0 || i === parts ? 0.012 : half * (0.55 + 0.6 * this.r());
      const x = (i / parts - 0.5) * 1.12;
      const now: [number, number] = [this.point(x, 0.014, w, 0, 0, 1, -9), this.point(x, 0.014, -w, 0, 0, 1, -9)];
      if (last) this.index.push(last[0], now[0], now[1], last[0], now[1], last[1]);
      last = now;
    }
  }
  build(room: number): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(this.side, 2));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(this.shade, 2));
    g.setIndex(this.index);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Uint8Array(room * 4), 4, true).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    return g;
  }
}

function tuft(): Shape {
  const s = new Shape(41);
  for (let i = 0; i < 11; i++) {
    const [a, d] = [s.r() * 6.283, 0.3 * Math.sqrt(s.r())];
    s.blade(Math.cos(a) * d, Math.sin(a) * d, 0.35 + s.r() * 0.95, a + (s.r() - 0.5) * 1.6, 0.55 + 0.5 * s.r(), 0.05 + 0.025 * s.r(), s.r() < 0.4 ? -0.8 : 0.4 * s.r());
  }
  return s;
}
/** Dandelion, plantain: leaves flat on the ground. */
function rosette(): Shape {
  const s = new Shape(97);
  for (let i = 0; i < 9; i++) s.leaf(0, 0.05, 0, (i + 0.6 * s.r()) * 0.698, 0.75 + 0.5 * s.r(), 0.13 + 0.05 * s.r(), 0.12 + 0.3 * s.r(), s.r() < 0.25 ? -0.7 : 0.75, 0.75 + 0.3 * s.r());
  return s;
}
/** Last summer's mugwort and goldenrod: bare stalks with brown heads, a few blades at the foot. */
function stalks(): Shape {
  const s = new Shape(1303);
  for (let i = 0; i < 4; i++) {
    const [a, h, lean] = [s.r() * 6.283, 0.65 + 0.4 * s.r(), 0.15 + 0.3 * s.r()];
    const [x, z] = [Math.cos(a) * 0.07, Math.sin(a) * 0.07];
    s.blade(x, z, lean, a, h, 0.011, -1, 2, 0.6);
    for (let k = 0; k < 4; k++) {
      const t = 0.62 + 0.12 * k;
      const u = lean * t * t * h;
      s.leaf(x + Math.cos(a) * u, h * t * (1 - 0.35 * t * lean), z + Math.sin(a) * u, a + k * 2.2, 0.11 - 0.012 * k, 0.02, 0.06, -1.5, 0.62);
    }
  }
  for (let i = 0; i < 4; i++) s.blade(0, 0, 0.8 + s.r(), s.r() * 6.283, 0.25 + 0.12 * s.r(), 0.016, -0.4);
  return s;
}
/** A metre of joint, along x: dark dirt, short ragged growth, here and there something knee high. */
function strip(): Shape {
  const s = new Shape(2207);
  s.dirt(7, 0.055);
  for (let i = 0; i < 38; i++) {
    const [x, z] = [(i + s.r()) / 38 * 1.06 - 0.53, (s.r() - 0.5) * 0.1];
    const h = (0.07 + 0.15 * s.r() * s.r()) * (0.6 + 0.8 * Math.abs(Math.sin(x * 7 + 1)));
    s.blade(x, z, 0.3 + s.r() * 0.9, s.r() * 6.283, h, 0.01 + 0.007 * s.r(), s.r() < 0.5 ? -0.9 : 0.3 + 0.6 * s.r(), h > 0.12 ? 2 : 1);
  }
  for (let i = 0; i < 5; i++) s.leaf((s.r() - 0.5) * 0.95, 0.015, (s.r() - 0.5) * 0.12, s.r() * 6.283, 0.07 + 0.05 * s.r(), 0.022, 0.03, s.r() < 0.5 ? -2.4 : 0.7, 0.9);
  for (const [x, h] of [[-0.31, 0.42], [-0.27, 0.3], [0.24, 0.36]] as const) {
    const a = s.r() * 6.283;
    s.blade(x, 0, 0.3, a, h, 0.005, -2.6, 2, 0.6);
    for (let k = 0; k < 3; k++) s.leaf(x + Math.cos(a) * 0.05 * k * h, h * (0.6 + 0.15 * k), Math.sin(a) * 0.05 * k * h, a + k * 2.2, 0.045, 0.008, 0.03, -2.6, 0.8);
  }
  return s;
}
/** Dead leaves blown into a corner. */
function leaves(): Shape {
  const s = new Shape(577);
  for (let i = 0; i < 8; i++) s.leaf((s.r() - 0.5) * 1.5, 0.04 + 0.1 * s.r(), (s.r() - 0.5) * 1.5, s.r() * 6.283, 0.3 + 0.12 * s.r(), 0.1 + 0.05 * s.r(), 0.12 * (s.r() - 0.3), -2 - 0.5 * s.r(), 0.7 + 0.5 * s.r());
  return s;
}

function material(reach: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  m.name = 'weeds';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: vegetationUniforms.uTime, uWind: vegetationUniforms.uWind, uWinter: vegetationUniforms.uWinter, uReach: reach });
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      attribute vec2 aSide; attribute vec2 aShade; attribute vec4 aAt; attribute vec4 aLook; // kind, turn, colour, rank
      uniform float uTime; uniform vec3 uWind; uniform float uReach; varying vec3 vWeed;`)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
      float turn = aLook.y * 6.2831853; mat2 way = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      vec2 tip = way * position.xz;
      vec3 objectNormal = normalize(vec3(tip.x * .5, 1., tip.y * .5));`)
      .replace('#include <begin_vertex>', /* glsl */ `
      float dist = distance(aAt.xyz, cameraPosition);
      float size = aAt.w * smoothstep(uReach, uReach * .75, dist);
      // every strip has other stalks, most have none
      float bare = step(aShade.y, -2.55) * step(-3., aShade.y) * step(.35, fract(aLook.z * 91.7 + floor(position.x * 6. + 9.) * .37));
      vec3 transformed = aAt.xyz + vec3(tip.x, position.y * (1. - bare), tip.y) * size * (1. - bare * .9);
      float half_ = length(aSide);
      if (half_ > 0.) transformed.xz += way * (aSide / half_) * max(half_ * size, min(dist * .0008, .022) * step(.001, size));
      float sway = position.y * position.y * size * length(uWind);
      transformed.xz += normalize(uWind.xz + 1e-4) * sway * (.12 + .12 * sin(uTime * 2.3 + dot(aAt.xz, vec2(.9, 1.3))));
      vWeed = vec3(aShade, aLook.z);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWinter; varying vec3 vWeed;')
      .replace('#include <map_fragment>', /* glsl */ `
      // straw and brown-green in winter; dead leaves (tone below −2) and dry heads stay brown all year
      float green = clamp(.5 + .5 * vWeed.y + (vWeed.z - .55) * .9 + (1. - uWinter) * .45, 0., 1.);
      vec3 dry = mix(vec3(.56, .43, .20), vec3(.36, .23, .10), vWeed.z);
      vec3 live = mix(vec3(.085, .125, .035), vec3(.15, .17, .06), uWinter * (.3 + .7 * vWeed.z));
      vec3 brown = mix(vec3(.15, .085, .042), vec3(.33, .19, .085), fract(vWeed.y * 3.7 + vWeed.z * 5.));
      diffuseColor.rgb = vWeed.y < -8.5 ? vec3(.075, .063, .047) : (vWeed.y < -1.2 ? brown : mix(dry, live, green)) * vWeed.x;`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'));
  };
  m.customProgramCacheKey = () => 'weeds';
  return m;
}

/** What a layer draws: a shape per kind, how many copies of each fit, and one material for all. */
export interface WeedLook {
  name: string;
  shapes: readonly { build(room: number): THREE.InstancedBufferGeometry }[];
  room: readonly number[];
  material(reach: { value: number }): THREE.Material;
}
const weedLook = (): WeedLook => ({ name: 'weeds', shapes: [tuft(), rosette(), stalks(), leaves(), strip()], room: ROOM, material });

export class WeedLayer {
  readonly group = new THREE.Group();
  readonly stats = { stored: 0, drawn: 0, triangles: 0, bytes: 0, updateMs: 0 };
  private tiles = new Map<string, { weeds: Weeds; shown: boolean }>();
  private reach = { value: 40 };
  private lists: { g: THREE.InstancedBufferGeometry; at: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute; n: number }[];
  private eye = new THREE.Vector3(Infinity, 0, 0);
  private detail = -1;

  private room: readonly number[];

  constructor(look = weedLook()) {
    this.room = look.room;
    this.group.name = look.name;
    const m = look.material(this.reach);
    this.lists = look.shapes.map((s, i) => {
      const g = s.build(look.room[i]!);
      const mesh = new THREE.Mesh(g, m);
      mesh.name = `${look.name}:${i}`;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      mesh.userData.shadow = 'receive';
      this.group.add(mesh);
      return { g, at: g.getAttribute('aAt') as THREE.InstancedBufferAttribute, look: g.getAttribute('aLook') as THREE.InstancedBufferAttribute, n: 0 };
    });
  }

  add(id: string, weeds: Weeds): void {
    this.tiles.set(id, { weeds, shown: false });
    this.count();
  }
  reveal(id: string): void {
    const t = this.tiles.get(id);
    if (!t) return;
    t.shown = true;
    this.eye.x = Infinity;
  }
  remove(id: string): void {
    if (!this.tiles.delete(id)) return;
    this.count();
    this.eye.x = Infinity;
  }
  private count(): void {
    this.stats.stored = this.stats.bytes = 0;
    for (const { weeds: w } of this.tiles.values()) {
      this.stats.stored += w.at.length / 4;
      this.stats.bytes += w.at.byteLength + w.look.byteLength + w.cells.byteLength;
    }
  }

  /** Once per picture. */
  update(camera: THREE.PerspectiveCamera, detail: number): void {
    const e = camera.matrixWorld.elements;
    const [x, y, z] = [e[12]!, e[13]!, e[14]!];
    if (detail === this.detail && Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) < MOVE) return;
    const t0 = performance.now();
    this.eye.set(x, y, z);
    this.detail = detail;
    const reach = (this.reach.value = reachOf(detail));
    const [share, far] = [shareOf(detail) * 256, reach + MOVE];
    const half = WEED_CELL / 2;
    for (const l of this.lists) l.n = 0;
    for (const { weeds: w, shown } of this.tiles.values()) {
      if (!shown) continue;
      for (let c = 0; c < w.cells.length; c += 4) {
        const [dx, dz] = [Math.abs((w.cells[c]! + 0.5) * WEED_CELL - x) - half, Math.abs((w.cells[c + 1]! + 0.5) * WEED_CELL - z) - half];
        if (dx > far || dz > far || Math.hypot(Math.max(0, dx), Math.max(0, dz)) > far) continue;
        const first = w.cells[c + 2]!;
        for (let i = first; i < first + w.cells[c + 3]! && w.look[i * 4 + 3]! < share; i++) {
          const o = i * 4;
          if ((w.at[o]! - x) ** 2 + (w.at[o + 1]! - y) ** 2 + (w.at[o + 2]! - z) ** 2 > far * far) continue;
          const kind = w.look[o]!;
          const l = this.lists[kind]!;
          if (l.n >= this.room[kind]!) continue;
          l.at.array.set(w.at.subarray(o, o + 4), l.n * 4);
          l.look.array.set(w.look.subarray(o, o + 4), l.n * 4);
          l.n++;
        }
      }
    }
    this.stats.drawn = this.stats.triangles = 0;
    for (const [i, l] of this.lists.entries()) {
      l.g.instanceCount = l.n;
      this.group.children[i]!.visible = l.n > 0;
      this.stats.drawn += l.n;
      this.stats.triangles += (l.n * l.g.index!.count) / 3;
      for (const a of [l.at, l.look]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, l.n * 4);
        a.needsUpdate = true;
      }
    }
    this.stats.updateMs = performance.now() - t0;
  }
}
