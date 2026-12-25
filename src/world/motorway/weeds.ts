// What grows beside the motorways where nobody mows: under the guard rails and round their posts, where the
// paving ends, at the feet of signs and walls, on the slope behind; and the dirty strip along the paving's edge.
// Places come from tools/bake/motorway/weeds/ (docs/dev/motorway-weeds.md), one small file per square. Drawn
// only near the eye, thinner with distance; nothing of it is solid. No pictures: blades with colours of their own.
import * as THREE from 'three';
import { vegetationUniforms } from '../vegetation/foliage';

export interface WeedsEntry {
  path: string;
  tiles: string[];
  bytes: number;
}

/** Metres from the eye to the last plant at full quality; the low ones end sooner. */
const REACH = 78;
/** Plants drawn at once at most, all kinds together. */
export const WEEDS_AT_ONCE = 3600;
/** Metres to which the ragged bands are seen that stand for the plants from far away. */
const BAND_REACH = 380;
const CELLS = 20;
const TILE = 500;
/** Share of the reach a kind is seen from. */
const FAR = [0.8, 0.5, 1, 0.95, 1, 1, 0.4];

export interface WeedsTile {
  /** x, y, z, size, turn, colour, reach (share) per plant, sorted by cell. */
  plants: Float32Array;
  kinds: Uint8Array;
  /** First plant of each cell of 25 m, and the end. */
  starts: Uint32Array;
  y: number;
  strips: { x: number; y: number; z: number; ax: number; az: number; inner: number; outer: number; hard: number; last: boolean }[];
  bands: { x: number; y: number; z: number; high: number; hue: number; last: boolean }[];
}

export function readWeeds(buffer: ArrayBuffer, x0: number, z0: number): WeedsTile {
  const v = new DataView(buffer);
  if (v.getUint32(0, true) !== 0x44454557 || v.getUint32(4, true) !== 2) throw new Error('weeds: not a file of this version');
  const [n, m, l, y0] = [v.getUint32(8, true), v.getUint32(12, true), v.getUint32(16, true), v.getFloat32(20, true)];
  const cellOf = new Uint16Array(n);
  const starts = new Uint32Array(CELLS * CELLS + 1);
  const size = TILE / CELLS;
  for (let i = 0, o = 24; i < n; i++, o += 10) {
    const [cx, cz] = [0, 2].map((k) => Math.min(CELLS - 1, Math.floor(((v.getUint16(o + k, true) / 65535) * TILE) / size))) as [number, number];
    cellOf[i] = cz * CELLS + cx;
    starts[cellOf[i]! + 1]!++;
  }
  for (let c = 0; c < CELLS * CELLS; c++) starts[c + 1]! += starts[c]!;
  const at = starts.slice(0, -1);
  const plants = new Float32Array(n * 7);
  const kinds = new Uint8Array(n);
  for (let i = 0, o = 24; i < n; i++, o += 10) {
    const k = at[cellOf[i]!]!++;
    const kind = (kinds[k] = v.getUint8(o + 6));
    // the file is in random order: the later ones are the first to go with distance
    plants.set([x0 + (v.getUint16(o, true) / 65535) * TILE, y0 + v.getUint16(o + 4, true) / 1000, z0 + (v.getUint16(o + 2, true) / 65535) * TILE, v.getUint8(o + 7) / 100, (v.getUint8(o + 8) / 255) * Math.PI * 2, v.getUint8(o + 9) / 255, (FAR[kind] ?? 1) * (1 - 0.62 * (i / Math.max(1, n)))], k * 7);
  }
  const p = (o: number): number => (v.getUint16(o, true) / 65535) * (TILE + 10) - 5;
  const strips = Array.from({ length: m }, (_, i) => {
    const o = 24 + n * 10 + i * 12;
    return { x: p(o), z: p(o + 2), y: y0 + v.getUint16(o + 4, true) / 1000, ax: v.getInt8(o + 6) / 127, az: v.getInt8(o + 7) / 127, inner: v.getUint8(o + 8) / 200, outer: v.getUint8(o + 9) / 200, hard: v.getUint8(o + 10) / 255, last: v.getUint8(o + 11) === 1 };
  });
  const bands = Array.from({ length: l }, (_, i) => {
    const o = 24 + n * 10 + m * 12 + i * 10;
    return { x: p(o), z: p(o + 2), y: y0 + v.getUint16(o + 4, true) / 1000, high: v.getUint8(o + 6) / 200, hue: v.getUint8(o + 7) / 255, last: v.getUint8(o + 8) === 1 };
  });
  return { plants, kinds, starts, y: y0, strips, bands };
}

// ── the plants ─────────────────────────────────────────────────────────────────────────

type P3 = [number, number, number];

/** Flat pieces: position, colour, and across which way and how far the corner stands off its blade's middle. */
class Growth {
  p: number[] = [];
  c: number[] = [];
  w: number[] = [];
  private s: number;
  constructor(seed: number) {
    this.s = seed;
  }
  r = (a = 0, b = 1): number => a + (b - a) * ((this.s = (this.s * 16807) % 2147483647) / 2147483647);
  pick = <T>(l: readonly T[]): T => l[Math.floor(this.r() * l.length)]!;

  /** A band along points, `wide` metres at its foot, running out to `tip` of that. */
  band(points: P3[], wide: number, colour: number, tip = 0, foot = 0.45): void {
    const a = this.r(0, Math.PI);
    const [ax, az] = [Math.cos(a), Math.sin(a)];
    const dark = new THREE.Color(colour).multiplyScalar(foot);
    const light = new THREE.Color(colour);
    const n = points.length - 1;
    const corner = (i: number, side: number): void => {
      const t = i / n;
      const half = (wide / 2) * (1 - t * (1 - tip)) * side;
      this.p.push(...points[i]!);
      const c = dark.clone().lerp(light, Math.min(1, t * 1.6));
      this.c.push(c.r, c.g, c.b);
      this.w.push(ax * half, 0, az * half);
    };
    for (let i = 0; i < n; i++) {
      corner(i, -1), corner(i, 1), corner(i + 1, 1);
      if (i < n - 1 || tip > 0) corner(i, -1), corner(i + 1, 1), corner(i + 1, -1);
    }
  }

  /** A curved blade or stalk from a foot. */
  blade(spread: number, high: number, lean: number, wide: number, colour: number, bits = 2, tip = 0): P3 {
    const [a, d, f] = [this.r(0, 6.283), Math.sqrt(this.r()) * spread, this.r(0, 6.283)];
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
    const pts: P3[] = Array.from({ length: bits + 1 }, (_, i) => {
      const t = i / bits;
      return [x + Math.cos(f) * lean * high * t * t, -0.04 + high * t * (1 - 0.25 * lean * lean * t), z + Math.sin(f) * lean * high * t * t];
    });
    this.band(pts, wide, colour, tip);
    return pts[bits]!;
  }

  /** A leaf lying flat or standing a little. */
  leaf(at: P3, long: number, colour: number, tilt = 0.25): void {
    const f = this.r(0, 6.283);
    const [dx, dz, w] = [Math.cos(f), Math.sin(f), long * 0.32];
    const c = new THREE.Color(colour).multiplyScalar(this.r(0.75, 1.15));
    const y = at[1] + long * tilt;
    const q: P3[] = [at, [at[0] + dx * long * 0.5 - dz * w, at[1] + y * 0.1 + 0.01, at[2] + dz * long * 0.5 + dx * w], [at[0] + dx * long, y, at[2] + dz * long], [at[0] + dx * long * 0.5 + dz * w, at[1] + 0.012, at[2] + dz * long * 0.5 - dx * w]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.p.push(...q[k]!);
      this.c.push(c.r, c.g, c.b);
      this.w.push(0, 0, 0);
    }
  }
}

const STRAW = [0xc9ae6c, 0xb8995a, 0xd6c088, 0xa38a50];
const DULL = [0x5f6236, 0x6c6a3c, 0x54582f, 0x7a7446];
const BROWN = [0x6a5236, 0x59432c, 0x7b6242];
const DEAD = [0x4d3c2b, 0x5d4a35, 0x3d3023, 0x6b5940];

/** The kinds in the order of the files: tuft, rosette, stalks, clump, bramble, sapling, leaves. */
const KINDS: ((g: Growth) => void)[] = [
  (g) => {
    for (let i = 0; i < 17; i++) g.blade(0.1, g.r(0.14, 0.4), g.r(0.2, 0.9), i < 6 ? 0.012 : 0.017, g.pick(i % 3 ? STRAW : DULL), i < 6 ? 2 : 1);
  },
  (g) => {
    for (let i = 0; i < 9; i++) g.leaf([g.r(-0.03, 0.03), 0, g.r(-0.03, 0.03)], g.r(0.07, 0.17), g.pick(DULL), g.r(0.1, 0.55));
    for (let i = 0; i < 5; i++) g.blade(0.07, g.r(0.06, 0.16), 0.7, 0.01, g.pick(STRAW));
  },
  (g) => {
    for (let i = 0; i < 7; i++) {
      const c = g.pick(BROWN);
      const top = g.blade(0.12, g.r(0.6, 1.15), g.r(0.05, 0.35), 0.012, c, 3, 0.5);
      // what is left of the flowers
      for (let k = 0; k < 5; k++) g.band([[top[0], top[1] - 0.04 * k - 0.02, top[2]], [top[0] + g.r(-0.05, 0.05), top[1] + g.r(0.02, 0.08) - 0.04 * k, top[2] + g.r(-0.05, 0.05)]], 0.02, g.pick(DEAD), 0, 0.9);
    }
    for (let i = 0; i < 9; i++) g.blade(0.14, g.r(0.12, 0.35), g.r(0.4, 1), 0.012, g.pick(STRAW));
  },
  (g) => {
    for (let i = 0; i < 34; i++) g.blade(0.23, g.r(0.3, 0.68), g.r(0.2, 0.95), i < 10 ? 0.014 : 0.021, g.pick(i % 5 ? STRAW : DULL), i < 10 ? 2 : 1);
  },
  (g) => {
    for (let i = 0; i < 9; i++) {
      const [f, high, far] = [g.r(0, 6.283), g.r(0.35, 0.75), g.r(0.7, 1.4)];
      const pts: P3[] = Array.from({ length: 6 }, (_, k) => [Math.cos(f + k * 0.08) * far * (k / 5), high * Math.sin((k / 5) * 2.75) - 0.02, Math.sin(f + k * 0.08) * far * (k / 5)]);
      g.band(pts, 0.016, g.pick([0x5a3a30, 0x6b4a38, 0x4d3b2c]), 0.4, 0.7);
      for (let k = 1; k < 6; k++) for (let j = 0; j < 2; j++) g.leaf(pts[k]!, g.r(0.08, 0.15), g.pick([0x36421f, 0x2c381b, 0x434a26, 0x5b3f28]), -0.3);
    }
    for (let i = 0; i < 8; i++) g.blade(0.4, g.r(0.2, 0.45), 0.6, 0.012, g.pick(STRAW));
  },
  (g) => {
    const bark = 0x5b4d3e;
    g.band([[0, -0.05, 0], [0.04, 0.7, 0.02], [0.02, 1.4, 0.06], [0.07, 2.1, 0.05]], 0.03, bark, 0.3, 0.8);
    for (let i = 0; i < 11; i++) {
      const [y, f, l] = [g.r(0.5, 1.8), g.r(0, 6.283), g.r(0.3, 0.7)];
      g.band([[0.03, y, 0.03], [0.03 + Math.cos(f) * l * 0.5, y + l * 0.45, 0.03 + Math.sin(f) * l * 0.5], [0.03 + Math.cos(f) * l * 0.75, y + l, 0.03 + Math.sin(f) * l * 0.75]], 0.013, bark, 0.3, 0.9);
    }
    for (let i = 0; i < 8; i++) g.blade(0.2, g.r(0.2, 0.5), 0.6, 0.012, g.pick(STRAW));
  },
  (g) => {
    for (let i = 0; i < 9; i++) g.leaf([g.r(-0.22, 0.22), 0.006, g.r(-0.22, 0.22)], g.r(0.05, 0.1), g.pick(DEAD), 0.12);
    // now and then a pale scrap
    g.leaf([g.r(-0.2, 0.2), 0.01, g.r(-0.2, 0.2)], 0.07, 0xa9a69c, 0.15);
  },
];

function plantMaterial(reach: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.name = 'motorway weeds';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: vegetationUniforms.uTime, uWind: vegetationUniforms.uWind, uWinter: vegetationUniforms.uWinter, uReach: reach });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aSide; attribute vec4 aAt; attribute vec3 aMore; // place and size; turn, colour, reach
        uniform float uTime; uniform vec3 uWind; uniform float uReach; varying float vHue;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(aSide.x * 40., 1., aSide.z * 40.));')
      .replace('#include <begin_vertex>', `
        float c0 = cos(aMore.x), s0 = sin(aMore.x), away = distance(aAt.xyz, cameraPosition), end = uReach * aMore.z;
        float size = aAt.w * smoothstep(end, end * .82, away); // sinks into the ground before it is left out
        vec3 at = position * size;
        // a blade is never thinner than about a pixel, else it flickers
        vec3 side = aSide * aAt.w; float half_ = length(side);
        side *= half_ > 1e-5 ? max(1., away * .0007 / half_) * step(.001, size) : 0.;
        at += side;
        vec3 transformed = aAt.xyz + vec3(c0 * at.x - s0 * at.z, at.y, s0 * at.x + c0 * at.z);
        float sway = max(at.y, 0.); sway *= sway;
        transformed.xz += normalize(uWind.xz + 1e-4) * length(uWind) * sway * (.14 + .1 * sin(uTime * 2.6 + aAt.x * .7 + aAt.z * .5));
        vHue = aMore.y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWinter; varying float vHue;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float l = dot(diffuseColor.rgb, vec3(.21, .72, .07));
          // grey-green winter grass, straw, dead brown: patches side by side
          diffuseColor.rgb = mix(diffuseColor.rgb, l * vec3(.8, 1.02, .48) * .62, smoothstep(.48, .2, vHue) * .92);
          diffuseColor.rgb = mix(diffuseColor.rgb, l * vec3(1.42, .88, .52) * .42, smoothstep(.62, .85, vHue) * .9);
          diffuseColor.rgb = mix(l * vec3(.72, 1.12, .34), diffuseColor.rgb, .25 + .75 * uWinter); } // green in summer`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'));
  };
  m.customProgramCacheKey = () => 'motorway-weeds';
  return m;
}

/** The plants seen from far away: an upright band, cut into blades and clumps in the shader. */
function bandMaterial(reach: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.name = 'motorway weeds from afar';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uWinter: vegetationUniforms.uWinter, uBand: reach });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aBand; varying vec4 vBand; // metres along, metres up, height of the growth, hue')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBand = aBand;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uWinter; uniform float uBand; varying vec4 vBand;
        float b1(float x) { return fract(sin(x * 127.1) * 43758.5); }
        float bn(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(b1(i), b1(i + 1.), f); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float s = vBand.x, up = vBand.y, away = length(vViewPosition);
          float clump = bn(s * .55) * .5 + bn(s * 1.9 + 7.) * .5;
          float tall = vBand.z * 1.25 * smoothstep(.27, .72, clump); // gaps down to the ground
          // blades lean this way and that; far off they run together into an even edge
          float lean = s + up * (b1(floor(s * 3.)) - .5) * .5, wide = 52., fine = fwidth(lean * wide);
          float id = floor(lean * wide), one = .45 + .75 * b1(id), across = abs(fract(lean * wide) - .5) * 2.;
          float blade = tall * mix(one * (1. - across * .5), .3 + .8 * bn(s * 9.) * (.5 + bn(s * 3.7 + 5.)), smoothstep(.4, 1.2, fine));
          float stalk = floor(lean * 5.), high = step(.8, b1(stalk + 3.)) * vBand.z * 1.75 * step(abs(fract(lean * 5.) - .5) * 2., max(.09, fwidth(lean * 5.)));
          high *= smoothstep(130., 60., away) * step(.35, clump);
          float end = smoothstep(uBand, uBand * .7, away) * smoothstep(7., 20., away); // close by the plants themselves stand there
          if (up > max(blade, high) * end) discard;
          float t = clamp(up / max(tall, .05), 0., 1.), patch_ = vBand.w * .75 + bn(s * .8 + 31.) * .25 + (b1(id + 17.) - .5) * .22;
          vec3 straw = mix(vec3(.42, .315, .125), vec3(.56, .45, .22), b1(id + 9.));
          vec3 rust = mix(vec3(.12, .07, .034), vec3(.2, .125, .06), b1(id + 5.));
          vec3 dull = mix(vec3(.085, .105, .045), vec3(.17, .19, .085), b1(id + 2.));
          vec3 c = mix(straw, rust, smoothstep(.6, .78, patch_) * .95);
          c = mix(c, dull, smoothstep(.47, .27, patch_) * .95);
          c = mix(dot(c, vec3(.21, .72, .07)) * vec3(.72, 1.12, .34), c, .25 + .75 * uWinter);
          diffuseColor.rgb = c * (.3 + .75 * t) * mix(1., .55 + .8 * bn(s * 13. + up * 6.), smoothstep(.4, 1.2, fine)); }`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'));
  };
  m.customProgramCacheKey = () => 'motorway-weed-bands';
  return m;
}

function bandGeometry(t: WeedsTile): THREE.BufferGeometry | null {
  if (!t.bands.length) return null;
  const [pos, band, index]: number[][] = [[], [], []];
  let s = 0;
  for (const [i, b] of t.bands.entries()) {
    const before = t.bands[i - 1];
    s = before && !before.last ? s + Math.hypot(b.x - before.x, b.z - before.z) : (Math.abs(Math.round(b.x * 7 + b.z * 13)) % 400);
    const top = b.high * 1.75;
    for (const up of [-0.08, top]) {
      pos.push(b.x, b.y - t.y + up, b.z);
      band.push(s, up, b.high, b.hue);
    }
    if (!b.last && i + 1 < t.bands.length) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aBand', new THREE.Float32BufferAttribute(band, 4));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** Dirt, moss and low growth where the paving ends: ragged, thin towards the lanes, broken up by a pattern worked out in the shader. */
function dirtMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0x2e271d, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -8 }); // a larger factor shows it through walls when it is seen edge-on
  m.name = 'motorway dirt';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aHard; varying vec2 vHard; varying vec2 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHard = aHard; vAt = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vHard; varying vec2 vAt;
        float dh(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float dn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(dh(i), dh(i + vec2(1, 0)), f.x), mix(dh(i + vec2(0, 1)), dh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float n = dn(vAt * 1.7) * .45 + dn(vAt * 6.) * .35 + dn(vAt * 23.) * .2, k = vHard.x;
          vec2 cell = floor(vAt * 60.); float near = smoothstep(26., 6., length(vViewPosition)), grit = dh(cell), stone = step(length(fract(vAt * 60.) - .3 - .4 * vec2(grit * 7. - floor(grit * 7.), grit * 31. - floor(grit * 31.))), .28);
          // dark wet dirt, and low growth in tongues that reach onto the shoulder and over the gravel
          float far_ = dn(vAt * .13 + 3.), tongue = dn(vAt * .9 + 11.) * .5 + dn(vAt * 3.7) * .3 + far_ * .35, green = smoothstep(.06, .3, k - tongue * 1.15 + .16 * vHard.y) * smoothstep(.25, .7, dn(vAt * 47.) + .3 * k);
          // a thin broken line of green in the joint itself
          float joint = smoothstep(.8, .97, k - .22 * dn(vAt * 13.)) * smoothstep(.52, .62, dn(vAt * 1.3 + 23.) * .55 + dn(vAt * 7.) * .45) * (.4 + .6 * dn(vAt * 51.));
          green = max(green, joint);
          diffuseColor.a = max(smoothstep(-.05, .45, k - n * .85) * (.5 + .4 * vHard.y), green * .92);
          diffuseColor.rgb *= .75 + .7 * n;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.05, .056, .02), vec3(.25, .195, .085), smoothstep(.25, .8, dn(vAt * 1.3 + 5.) * .5 + dn(vAt * 9.) * .25 + .25 * dn(vAt * 60.))) * (.4 + .5 * dn(vAt * 34.) + .5 * dn(vAt * 83.)) * mix(vec3(1.), vec3(.55, .8, .5), joint), green);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .185, .155) * (.3 + fract(grit * 13.)), near * stone * step(.8, grit) * .8);
          if (diffuseColor.a < .01) discard; }`);
  };
  m.customProgramCacheKey = () => 'motorway-dirt';
  return m;
}

function dirtGeometry(t: WeedsTile): THREE.BufferGeometry | null {
  if (!t.strips.length) return null;
  const [pos, hard, index]: number[][] = [[], [], []];
  for (const [i, s] of t.strips.entries()) {
    for (const [off, k] of [[-s.inner, 0], [-0.03, 1], [s.outer, 0]] as const) {
      pos.push(s.x + s.ax * off, s.y - t.y + 0.016 - 0.05 * Math.max(0, off), s.z + s.az * off);
      hard.push(k, s.hard);
    }
    const n = t.strips[i + 1];
    if (s.last || !n) continue;
    // `across` points outward: which way round is up depends on the side of the road
    const up = (n.z - s.z) * s.ax - (n.x - s.x) * s.az > 0;
    for (const a of [i * 3, i * 3 + 1]) for (const q of [[a, a + 1, a + 3], [a + 3, a + 1, a + 4]]) index.push(...(up ? [q[0]!, q[2]!, q[1]!] : q));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aHard', new THREE.Float32BufferAttribute(hard, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

// ── squares that come and go ───────────────────────────────────────────────────────────

export class Weeds {
  readonly group = new THREE.Group();
  readonly drawn = { instances: 0, triangles: 0 };
  private reach = { value: REACH };
  private material = plantMaterial(this.reach);
  private dirt = dirtMaterial();
  private far = { value: BAND_REACH };
  private band = bandMaterial(this.far);
  private lists: { geometry: THREE.InstancedBufferGeometry; at: THREE.InstancedBufferAttribute; more: THREE.InstancedBufferAttribute; n: number; triangles: number }[];
  private tiles: ReadonlySet<string>;
  private files = new Map<string, Promise<WeedsTile>>();
  private there = new Map<string, WeedsTile>();
  private shown = new Map<string, { t: WeedsTile; x0: number; z0: number; meshes: THREE.Mesh[] }>();
  private last = new THREE.Vector3(1e9, 0, 0);
  private lastDir = new THREE.Vector3();
  private share = 1;

  constructor(private base: string, readonly entry: WeedsEntry) {
    this.group.name = 'motorway weeds';
    this.tiles = new Set(entry.tiles);
    this.lists = KINDS.map((grow, k) => {
      const g = new Growth(101 + k * 77);
      grow(g);
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(g.p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3));
      geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(g.w, 3));
      const at = new THREE.InstancedBufferAttribute(new Float32Array(WEEDS_AT_ONCE * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const more = new THREE.InstancedBufferAttribute(new Float32Array(WEEDS_AT_ONCE * 3), 3).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aAt', at);
      geometry.setAttribute('aMore', more);
      geometry.instanceCount = 0;
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = `motorway weeds ${k}`;
      mesh.frustumCulled = false;
      mesh.userData.shadow = 'receive';
      this.group.add(mesh);
      return { geometry, at, more, n: 0, triangles: g.p.length / 9 };
    });
  }

  has(id: string): boolean {
    return this.tiles.has(id);
  }

  /** Asks for a square's file ahead of its turn. */
  fetch(id: string): Promise<WeedsTile> | null {
    if (!this.has(id)) return null;
    let p = this.files.get(id);
    if (!p) {
      const [ix, iz] = id.split('_').map(Number) as [number, number];
      p = fetch(`${this.base}/${id}.bin`).then(async (r) => {
        if (!r.ok) throw new Error(`weeds ${id}: ${r.status}`);
        return readWeeds(await r.arrayBuffer(), ix * TILE, iz * TILE);
      });
      p.catch(() => this.files.delete(id));
      this.files.set(id, p);
    }
    return p;
  }

  async bring(id: string): Promise<void> {
    const t = await this.fetch(id);
    if (t && this.files.has(id)) this.there.set(id, t);
  }

  reveal(id: string): void {
    const t = this.there.get(id);
    if (!t || this.shown.has(id)) return;
    const [ix, iz] = id.split('_').map(Number) as [number, number];
    const meshes = ([[dirtGeometry(t), this.dirt], [bandGeometry(t), this.band]] as const).flatMap(([g, material]) => (g ? [new THREE.Mesh(g, material)] : []));
    for (const m of meshes) {
      m.name = `${(m.material as THREE.Material).name} ${id}`;
      m.position.set(ix * TILE, t.y, iz * TILE);
      m.userData.shadow = 'receive';
      m.renderOrder = 1;
      this.group.add(m);
    }
    this.shown.set(id, { t, x0: ix * TILE, z0: iz * TILE, meshes });
    this.lastDir.set(0, 0, 0);
  }

  drop(id: string): void {
    const s = this.shown.get(id);
    for (const m of s?.meshes ?? []) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.shown.delete(id);
    this.there.delete(id);
    this.files.delete(id);
    this.lastDir.set(0, 0, 0);
  }

  /** Once per picture; `detail`: the quality level's shares (World.detail). */
  update(camera: THREE.PerspectiveCamera, detail: { trees: number; grass: number }): void {
    if (!this.shown.size && !this.drawn.instances) return;
    const eye = camera.position;
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const share = detail.grass;
    this.reach.value = REACH * (0.45 + 0.55 * detail.trees);
    this.far.value = BAND_REACH * detail.trees;
    for (const { meshes } of this.shown.values()) for (const m of meshes) {
      const b = m.geometry.boundingSphere!;
      m.visible = Math.hypot(b.center.x + m.position.x - eye.x, b.center.y + m.position.y - eye.y, b.center.z + m.position.z - eye.z) < b.radius + this.far.value;
    }
    if (share === this.share && eye.distanceToSquared(this.last) < 2.2 && dir.dot(this.lastDir) > 0.9985) return;
    this.last.copy(eye);
    this.lastDir.copy(dir);
    this.share = share;
    const reach = this.reach.value;
    const flat = new THREE.Vector2(dir.x, dir.z);
    const level = flat.length();
    if (level > 0) flat.normalize();
    // plants beside the picture's edge are drawn too: the lists are made anew only now and then
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.16;
    const wedge = level > 0.75 ? Math.cos(Math.min(half, 3)) : -2;
    for (const l of this.lists) l.n = 0;
    let all = 0;
    const size = TILE / CELLS;
    const cells: { t: WeedsTile; cell: number; far: number }[] = [];
    for (const { t, x0, z0 } of this.shown.values()) {
      if (eye.x < x0 - reach || eye.x > x0 + TILE + reach || eye.z < z0 - reach || eye.z > z0 + TILE + reach) continue;
      const [a, b] = [eye.x - x0, eye.z - z0].map((v) => [Math.max(0, Math.floor((v - reach) / size)), Math.min(CELLS - 1, Math.floor((v + reach) / size))]) as [[number, number], [number, number]];
      for (let cz = b[0]; cz <= b[1]; cz++) for (let cx = a[0]; cx <= a[1]; cx++) {
        const [mx, mz] = [x0 + (cx + 0.5) * size - eye.x, z0 + (cz + 0.5) * size - eye.z];
        const far = Math.hypot(mx, mz);
        if (far - size * 0.71 > reach) continue;
        if (far > size && (mx * flat.x + mz * flat.y) / far < Math.cos(Math.min(3.1, Math.acos(Math.max(-1, wedge)) + Math.asin(Math.min(1, (size * 0.71) / far))))) continue;
        cells.push({ t, cell: cz * CELLS + cx, far });
      }
    }
    // where more grows than is drawn at once, it is the far ones that are missing
    for (const { t, cell } of cells.sort((p, q) => p.far - q.far)) {
      const [from, to] = [t.starts[cell]!, t.starts[cell + 1]!];
      const end = from + Math.ceil((to - from) * share);
      for (let i = from; i < end && all < WEEDS_AT_ONCE; i++) {
        const o = i * 7;
        const P = t.plants;
        const limit = reach * P[o + 6]!;
        const [dx, dy, dz] = [P[o]! - eye.x, P[o + 1]! - eye.y, P[o + 2]! - eye.z];
        if (dx * dx + dy * dy + dz * dz > limit * limit) continue;
        const l = this.lists[t.kinds[i]!];
        if (!l) continue;
        l.at.array.set(P.subarray(o, o + 4), l.n * 4);
        l.more.array.set(P.subarray(o + 4, o + 7), l.n * 3);
        l.n++;
        all++;
      }
    }
    this.drawn.instances = all;
    this.drawn.triangles = 0;
    for (const [k, l] of this.lists.entries()) {
      l.geometry.instanceCount = l.n;
      this.group.children[k]!.visible = l.n > 0;
      this.drawn.triangles += l.n * l.triangles;
      if (!l.n) continue;
      for (const [q, w] of [[l.at, 4], [l.more, 3]] as const) {
        q.clearUpdateRanges();
        q.addUpdateRange(0, l.n * w);
        q.needsUpdate = true;
      }
    }
  }
}
