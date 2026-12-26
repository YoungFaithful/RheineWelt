// What the plants of species.ts look like: plain shapes with a colour number per point, drawn by the weeds' lists
// (weed-layer.ts). In winter the flowers and leaves go; evergreens, dry heads and bare stalks stay.
import * as THREE from 'three';
import { vegetationUniforms } from '../../vegetation/foliage';
import type { WeedLook } from '../weed-layer';
import { isOn } from '../../../core/switches';

/** Colour numbers of the shader below; SUMMER or WINTER is added to what is there only then. */
const enum C { box = 0, conifer = 1, leaf = 2, stalk = 3, dry = 4, bloom = 5, grey = 6, heath = 7, straw = 8, cover = 9, kale = 10, red = 11 }
const SUMMER = 32;
const WINTER = 64;

class Plant {
  private p: number[] = [];
  private n: number[] = [];
  private shade: number[] = [];
  private index: number[] = [];

  constructor(private s: number) {}
  r(): number {
    return (this.s = (this.s * 16807) % 2147483647) / 2147483647;
  }
  private point(x: number, y: number, z: number, nx: number, ny: number, nz: number, light: number, colour: number): number {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.shade.push(light, colour);
    return this.p.length / 3 - 1;
  }
  /** A lump of leaves, uneven, darker below. */
  lump(x: number, y: number, z: number, w: number, h: number, colour: number, detail = 1, rough = 0.12, light = 1): void {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const at = g.getAttribute('position');
    for (let i = 0; i < at.count; i += 3) {
      const own = 0.86 + 0.28 * this.r();
      const three = [0, 1, 2].map((k) => {
        const [a, b, c] = [at.getX(i + k), at.getY(i + k), at.getZ(i + k)];
        const f = 1 + rough * Math.sin(a * 9.1 + b * 5.3 + this.p.length * 0) * Math.cos(c * 8.7 - b * 4.1);
        return this.point(x + a * w * f, Math.max(0, y + b * h * f), z + c * w * f, a, b + 0.35, c, light * own * (0.62 + 0.38 * (b * 0.5 + 0.5)), colour);
      });
      this.index.push(...three);
    }
    g.dispose();
  }
  /** Small leaves over the outside of a lump, each its own way; `long` in metres of the plant's own size. */
  coat(x: number, y: number, z: number, w: number, h: number, colour: number, count: number, long: number): void {
    const [n, u, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < count; i++) {
      const up = 1 - (2 * (i + 0.5)) / count;
      const [a, r] = [i * 2.39996 + 0.4 * this.r(), Math.sqrt(1 - up * up)];
      n.set(Math.cos(a) * r, up, Math.sin(a) * r);
      const out = 0.93 + 0.13 * this.r();
      const c = [x + n.x * w * out, Math.max(0.01, y + n.y * h * out), z + n.z * w * out] as const;
      v.set(this.r() - 0.5, this.r() - 0.5, this.r() - 0.5).multiplyScalar(1.3).add(n).normalize();
      u.set(this.r() - 0.5, this.r() - 0.5, this.r() - 0.5).cross(v).normalize();
      v.cross(u);
      const [l, b, light] = [long * (0.75 + 0.5 * this.r()), long * 0.55, (0.6 + 0.75 * this.r()) * (0.64 + 0.36 * (up * 0.5 + 0.5))];
      const at = (p: number, q: number): number => this.point(c[0] + u.x * p + v.x * q, Math.max(0, c[1] + u.y * p + v.y * q), c[2] + u.z * p + v.z * q, n.x, n.y + 0.35, n.z, light, colour);
      const [s, e, f, g] = [at(-l, 0), at(0, b), at(l, 0), at(0, -b)];
      this.index.push(s, e, f, f, g, s);
    }
  }
  /** A leaf or blade from the foot outwards; bent, seen from both sides. */
  leaf(x: number, y: number, z: number, turn: number, length: number, width: number, up: number, drop: number, light: number, colour: number): void {
    const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
    const at = (t: number, side: number): number => this.point(x + dx * length * t - dz * side * width, y + up * t - drop * t * t, z + dz * length * t + dx * side * width, dx * 0.4, 1, dz * 0.4, light * (0.7 + 0.3 * t), colour);
    const [a, l, r, e] = [at(0, 0), at(0.5, 1), at(0.5, -1), at(1, 0)];
    this.index.push(a, r, l, l, r, e);
  }
  /** A thin stalk. */
  stalk(x: number, z: number, turn: number, lean: number, h: number, w: number, colour: number): [number, number, number] {
    const [tx, tz] = [x + Math.cos(turn) * lean, z + Math.sin(turn) * lean];
    for (const side of [0, Math.PI / 2]) {
      const [ux, uz] = [Math.cos(side) * w, Math.sin(side) * w];
      const q = [this.point(x - ux, 0, z - uz, 0, 1, 0, 0.7, colour), this.point(x + ux, 0, z + uz, 0, 1, 0, 0.7, colour), this.point(tx, h, tz, 0, 1, 0, 1, colour)] as const;
      this.index.push(...q);
    }
    return [tx, h, tz];
  }
  build(room: number): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(this.shade, 2));
    g.setIndex(this.index);
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Uint8Array(room * 4), 4, true).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    return g;
  }
}

function ball(): Plant {
  const p = new Plant(11);
  if (isOn('finerProps')) {
    p.lump(0, 0.48, 0, 0.45, 0.46, C.box, 1, 0.05, 0.3);
    p.coat(0, 0.5, 0, 0.485, 0.5, C.box, 420, 0.052);
    return p;
  }
  p.lump(0, 0.5, 0, 0.5, 0.5, C.box, 1, 0.05);
  return p;
}
function cone(): Plant {
  const p = new Plant(23);
  if (isOn('finerProps')) {
    for (let i = 0; i < 6; i++) {
      const [y, w] = [0.1 + 0.155 * i, 0.235 * Math.pow(1 - i / 6.6, 0.8)];
      p.lump(0, y, 0, w * 0.86, 0.13, C.conifer, 0, 0.1, 0.3);
      p.coat(0, y, 0, w, 0.13, C.conifer, Math.round(95 * (1 - i / 9)), 0.036);
    }
    return p;
  }
  for (const [y, w, h] of [[0.24, 0.23, 0.26], [0.5, 0.19, 0.26], [0.74, 0.12, 0.26]] as const) p.lump(0, y, 0, w, h, C.conifer, 1, 0.1);
  return p;
}
function hydrangea(): Plant {
  const p = new Plant(37);
  const fine = isOn('finerProps');
  if (fine) p.lump(0, 0.38, 0, 0.42, 0.34, C.leaf + SUMMER, 1, 0.12, 0.35), p.coat(0, 0.42, 0, 0.5, 0.4, C.leaf + SUMMER, 150, 0.1);
  else p.lump(0, 0.42, 0, 0.52, 0.4, C.leaf + SUMMER);
  for (let i = 0; i < 9; i++) {
    const [a, d] = [i * 2.4, 0.16 + 0.3 * Math.sqrt((i + 0.5) / 9)];
    const [x, y, z] = p.stalk(Math.cos(a) * 0.1, Math.sin(a) * 0.1, a, d, 0.95 - 0.55 * d + 0.08 * p.r(), 0.012, C.stalk);
    if (fine) {
      // heads of many small petals; in winter the dry ones stay on
      p.lump(x, y, z, 0.095, 0.07, C.bloom + SUMMER, 0, 0, 0.6), p.coat(x, y, z, 0.115, 0.085, C.bloom + SUMMER, 34, 0.026);
      p.lump(x, y - 0.02, z, 0.07, 0.05, C.dry + WINTER, 0, 0, 0.45), p.coat(x, y - 0.02, z, 0.095, 0.07, C.dry + WINTER, 30, 0.022);
      continue;
    }
    p.lump(x, y, z, 0.12, 0.09, C.bloom + SUMMER, 0);
    p.lump(x, y - 0.02, z, 0.1, 0.07, C.dry + WINTER, 0);
  }
  return p;
}
function rose(): Plant {
  const p = new Plant(53);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + p.r();
    const [x, y, z] = p.stalk(Math.cos(a) * 0.05, Math.sin(a) * 0.05, a, 0.25 + 0.2 * p.r(), 0.7 + 0.3 * p.r(), 0.014, C.stalk);
    for (let k = 0; k < 4; k++) p.leaf(x * (0.4 + 0.2 * k), y * (0.4 + 0.18 * k), z * (0.4 + 0.2 * k), a + k * 2.1, 0.2, 0.06, 0.05, 0.08, 0.9, C.leaf + SUMMER);
    p.lump(x, y, z, 0.075, 0.07, C.bloom + SUMMER, 0);
    if (i % 3 === 0) p.lump(x, y, z, 0.022, 0.025, C.red + WINTER, 0); // hips
  }
  return p;
}
function heather(): Plant {
  const p = new Plant(71);
  p.lump(0, 0.35, 0, 0.75, 0.42, C.grey, 1, 0.2);
  for (let i = 0; i < 22; i++) {
    const [a, d] = [i * 2.4, 0.68 * Math.sqrt((i + 0.5) / 22)];
    p.leaf(Math.cos(a) * d, 0.5 * (1 - d * 0.7), Math.sin(a) * d, a, 0.14, 0.05, 0.36, 0, 0.8 + 0.4 * p.r(), i % 4 ? C.heath : C.grey);
  }
  return p;
}
function perennial(): Plant {
  const p = new Plant(89);
  for (let i = 0; i < 12; i++) p.leaf(0, 0.02, 0, i * 0.524 + p.r() * 0.3, 0.34 + 0.12 * p.r(), 0.06, 0.4, 0.22, 0.8 + 0.3 * p.r(), i % 3 ? C.leaf + SUMMER : C.straw);
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4;
    const [x, y, z] = p.stalk(Math.cos(a) * 0.08, Math.sin(a) * 0.08, a, 0.08 + 0.2 * p.r(), 0.65 + 0.35 * p.r(), 0.01, C.dry);
    p.lump(x, y, z, 0.07, 0.035, C.bloom + SUMMER, 0);
    p.lump(x, y, z, 0.05, 0.03, C.stalk + WINTER, 0);
  }
  return p;
}
function grass(): Plant {
  const p = new Plant(107);
  for (let i = 0; i < 34; i++) p.leaf(0, 0, 0, i * 2.4, 0.22 + 0.3 * p.r(), 0.013, 0.75 + 0.35 * p.r(), 0.25 * p.r(), 0.8 + 0.4 * p.r(), i % 2 ? C.straw : C.straw + WINTER);
  for (let i = 0; i < 20; i++) p.leaf(0, 0, 0, i * 2.4 + 1, 0.25 + 0.3 * p.r(), 0.014, 0.7 + 0.3 * p.r(), 0.3 * p.r(), 0.8 + 0.3 * p.r(), C.leaf + SUMMER);
  return p;
}
function cover(): Plant {
  const p = new Plant(131);
  for (const [x, z, w] of [[0, 0, 0.7], [0.5, 0.25, 0.5], [-0.35, 0.45, 0.5]] as const) p.lump(x, 0.25, z, w, 0.45, C.cover, 0, 0.25);
  for (let i = 0; i < 12; i++) p.leaf(Math.cos(i * 2.4) * 0.5, 0.45, Math.sin(i * 2.4) * 0.5, i * 1.7, 0.35, 0.12, 0.25, 0.2, 0.8 + 0.4 * p.r(), C.cover);
  return p;
}
function kale(): Plant {
  const p = new Plant(149);
  p.stalk(0, 0, 0, 0, 0.6, 0.03, C.stalk);
  for (let i = 0; i < 14; i++) p.leaf(0, 0.3 + 0.035 * i, 0, i * 2.4, 0.42 - 0.012 * i, 0.11, 0.3, 0.32, 0.7 + 0.4 * p.r(), C.kale);
  return p;
}

function material(reach: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.name = 'garden plants';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: vegetationUniforms.uTime, uWind: vegetationUniforms.uWind, uWinter: vegetationUniforms.uWinter, uReach: reach });
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      attribute vec2 aShade; attribute vec4 aAt; attribute vec4 aLook; // kind, turn, colour, rank
      uniform float uTime; uniform vec3 uWind; uniform float uReach; uniform float uWinter; varying vec3 vPlant;`)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
      float turn = aLook.y * 6.2831853; mat2 way = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      vec3 objectNormal = normal; objectNormal.xz = way * objectNormal.xz;`)
      .replace('#include <begin_vertex>', /* glsl */ `
      float size = aAt.w * smoothstep(uReach, uReach * .8, distance(aAt.xyz, cameraPosition));
      float season = floor(aShade.y / 32. + .01);
      if ((season == 1. && uWinter > .5) || (season == 2. && uWinter <= .5)) size = 0.;
      vec3 transformed = aAt.xyz + vec3(way * position.xz, position.y).xzy * size;
      transformed.xz += normalize(uWind.xz + 1e-4) * position.y * position.y * size * length(uWind) * (.04 + .04 * sin(uTime * 2.1 + dot(aAt.xz, vec2(.9, 1.3))));
      vPlant = vec3(aShade.x, aShade.y - season * 32., aLook.z);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform float uWinter; varying vec3 vPlant;
      vec3 plantColour(int k, float own) {
        if (k == 0) return vec3(.05, .085, .026);
        if (k == 1) return mix(vec3(.034, .062, .03), vec3(.06, .085, .04), own);
        if (k == 2) return mix(vec3(.07, .12, .03), vec3(.1, .15, .045), own);
        if (k == 3) return vec3(.105, .068, .04);
        if (k == 4) return vec3(.27, .185, .105);
        if (k == 5) return own < .3 ? vec3(.62, .2, .3) : own < .5 ? vec3(.7, .68, .6) : own < .7 ? vec3(.26, .24, .55) : own < .86 ? vec3(.58, .06, .05) : vec3(.72, .5, .08);
        if (k == 6) return mix(vec3(.085, .105, .055), vec3(.12, .13, .09), own);
        if (k == 7) return own < .35 ? vec3(.5, .47, .42) : own < .7 ? vec3(.33, .11, .2) : vec3(.24, .12, .3);
        if (k == 8) return mix(vec3(.42, .32, .16), vec3(.34, .24, .12), own);
        if (k == 9) return mix(vec3(.05, .09, .03), vec3(.075, .105, .05), own);
        if (k == 10) return mix(vec3(.075, .115, .075), vec3(.095, .13, .06), own);
        return vec3(.5, .06, .03);
      }`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = plantColour(int(vPlant.y + .5), vPlant.z) * vPlant.x * mix(1., .88, uWinter);')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'));
  };
  m.customProgramCacheKey = () => 'garden plants';
  return m;
}

/** For `WeedLayer`: the order is that of `Flora`. */
export const floraLook = (): WeedLook => ({
  name: 'garden plants',
  shapes: [ball(), cone(), hydrangea(), rose(), heather(), perennial(), grass(), cover(), kale()],
  room: [700, 350, 500, 500, 900, 500, 350, 1300, 500],
  material,
});
