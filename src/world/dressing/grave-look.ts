// What the graves of place-graves.ts look like: kerb frame, planted or gravelled bed and a plain stone,
// made here from simple shapes (no files). One mesh and one material per kind; every copy has the colour
// of its stone. Nothing is written on them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Placed } from './catalogue';
import { hash } from './geometry';
import type { LayerItem, LayerModel } from './layer';
import { GRAVES, stoneAt, type GraveKind, type GraveModel } from './place-graves';

/** Metres up to which the full and the simple model are drawn. */
const NEAR = 16;
const FAR = 85;
/** Down into the ground, for slopes; top of the frame, above the lawn's blades (up to 0.12 m). */
const FOOT = -0.3;
const FRAME = 0.13;

/** What a point is made of. */
const enum Of { earth = 0, stone = 1, green = 2, light = 3 }
const LEAF = [0x2f4a22, 0x3d5a2a, 0x4b6630, 0x27401f];
const BLOOM = [0x8d4a86, 0xd9d6cc, 0xc9a52f, 0xa8323a];

class Shape {
  private parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, colour: number, of: Of, round = false): void {
    const flat = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(flat.attributes)) if (k !== 'position' && !(round && k === 'normal')) flat.deleteAttribute(k);
    if (!round) flat.computeVertexNormals();
    const n = flat.getAttribute('position').count;
    const c = new THREE.Color(colour);
    flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    flat.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(of), 1));
    this.parts.push(flat);
  }
  /** A cushion of leaves: few points, lit as if it were round. */
  cushion(x: number, y: number, z: number, size: number, high: number, turn: number, colour: number): void {
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.setAttribute('normal', g.getAttribute('position').clone());
    this.add(g.rotateY(turn).scale(size, high, size).translate(x, y, z), colour, Of.green, true);
  }
  /** Box from corner to corner. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, colour: number, of: Of): void {
    this.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), colour, of);
  }
  done(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts);
    g.computeBoundingSphere();
    return g;
  }
}

/** Outline of a stone seen from the front, standing on y = FOOT. */
function outline(model: GraveModel, w: number, h: number, steps: number): THREE.Shape {
  const s = new THREE.Shape();
  const a = w / 2;
  if (model === 'cross') {
    const [t, arm, top] = [0.075, h * 0.62, h * 0.76];
    for (const [i, [x, y]] of [[-a * 0.7, FOOT], [a * 0.7, FOOT], [a * 0.7, 0.16], [t, 0.22], [t, arm], [a, arm], [a, top], [t, top], [t, h], [-t, h], [-t, top], [-a, top], [-a, arm], [-t, arm], [-t, 0.22], [-a * 0.7, 0.16]].entries()) {
      if (i) s.lineTo(x!, y!);
      else s.moveTo(x!, y!);
    }
    return s;
  }
  s.moveTo(-a, FOOT);
  s.lineTo(a, FOOT);
  if (model === 'round' || model === 'doubleround' || model === 'slabtall') {
    const rise = model === 'doubleround' ? 0.16 : model === 'slabtall' ? w * 0.42 : w * 0.3;
    for (let i = 0; i <= steps; i++) {
      const u = Math.cos((i / steps) * Math.PI);
      s.lineTo(a * u, h - rise + rise * Math.sqrt(Math.max(0, 1 - u * u)));
    }
  } else if (model === 'slant') {
    s.lineTo(a, h * 0.8);
    for (let i = 1; i <= steps; i++) s.lineTo(a - (w * i) / steps, h * (0.8 + 0.2 * Math.sin(((i / steps) * Math.PI) / 2)));
  } else {
    s.lineTo(a, h);
    s.lineTo(-a, h);
  }
  s.closePath();
  return s;
}

function build(model: GraveModel, full: boolean): THREE.BufferGeometry {
  const k: GraveKind = GRAVES[model];
  const [a, b] = [k.plot[0] / 2, k.plot[1] / 2];
  const g = new Shape();
  if (!k.stone) {
    g.box(-a, FOOT, -b, a, 0.12, b, 0xffffff, Of.stone);
    return g.done();
  }
  const [w, h, d] = k.stone;
  const z = stoneAt(k);
  const bevel = full ? 0.012 : 0;
  g.add(new THREE.ExtrudeGeometry(outline(model, w - 2 * bevel, h - bevel, full ? 10 : 4), { depth: d - 2 * bevel, bevelEnabled: full, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 }).translate(0, 0, z - d / 2 + bevel), 0xffffff, Of.stone);
  if (model === 'slablow' || model === 'slabtall') return g.done();

  const gravel = model === 'gravel' || model === 'doubleround';
  const ground = gravel ? 0x8e8a82 : 0x33271c;
  if (!full) {
    g.box(-a, FOOT, -b, a, FRAME, b, 0xb8b8b8, Of.stone);
    g.box(-a + 0.07, FRAME, -b + 0.07, a - 0.07, FRAME + (gravel ? 0.01 : 0.07), z - d / 2, gravel ? ground : LEAF[1]!, gravel ? Of.earth : Of.green);
    return g.done();
  }
  const t = 0.07;
  g.box(-a, FOOT, -b, a, FRAME, -b + t, 0xd0d0d0, Of.stone);
  g.box(-a, FOOT, b - t, a, FRAME, b, 0xd0d0d0, Of.stone);
  for (const s of [-1, 1]) g.box(Math.min(s * a, s * (a - t)), FOOT, -b + t, Math.max(s * a, s * (a - t)), FRAME, b - t, 0xd0d0d0, Of.stone);
  g.box(-a + t, FOOT, -b + t, a - t, FRAME - 0.03, b - t, ground, Of.earth);

  // cushions of ground cover, close enough to touch; on gravel only a few
  const [x0, x1, z0, z1] = [-a + t + 0.08, a - t - 0.08, -b + t + 0.08, z - d / 2 - 0.08];
  const step = 0.23;
  let n = 0;
  for (let u = x0; u <= x1 + 1e-6; u += step) {
    for (let v = z0; v <= z1 + 1e-6; v += step) {
      n++;
      const r = hash(u * 7.1 + a, v * 5.3 + b);
      if (gravel && r > 0.16) continue;
      const y = FRAME + 0.01;
      const size = 0.13 + 0.05 * hash(v * 3, u * 9);
      const px = Math.min(x1, Math.max(x0, u + (r - 0.5) * 0.08));
      const pz = Math.min(z1, Math.max(z0, v + (hash(v, u) - 0.5) * 0.08));
      g.cushion(px, y, pz, size, size * (gravel ? 0.9 : 0.55), r * 6, LEAF[n % LEAF.length]!);
      if ((r * 7) % 1 < (gravel ? 0.9 : 0.3)) {
        const bloom = BLOOM[Math.floor(hash(a * 31 + h * 17, 1) * BLOOM.length)]!;
        for (const s of [-1, 1]) g.add(new THREE.OctahedronGeometry(0.035).translate(px + s * 0.05, y + size * 0.5, pz + (r - 0.5) * 0.12), bloom, Of.green);
      }
    }
  }
  // a grave light beside the stone
  if (model === 'round' || model === 'gravel' || model === 'cross' || model === 'double') {
    const [lx, lz] = [a - t - 0.12, z - d / 2 - 0.1];
    g.add(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 8).translate(lx, FRAME + 0.09, lz), 0x9c1a12, Of.light);
    g.add(new THREE.CylinderGeometry(0.02, 0.048, 0.04, 8).translate(lx, FRAME + 0.17, lz), 0x7a6a3a, Of.earth);
    g.add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 8).translate(lx, FRAME + 0.01, lz), 0x3a3630, Of.earth);
  }
  return g.done();
}

/** Copies carry `iTint` = colour of the stone (linear) and a number of their own. */
export function graveMaterial(night: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.name = 'graves';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart; attribute vec4 iTint; varying float vPart; varying vec3 vIn; varying vec4 vTint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart; vIn = position; vTint = iTint;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vPart; varying vec3 vIn; varying vec4 vTint; uniform float uNight;
        float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float part = floor(vPart + .5);
        { float close = 1. - smoothstep(3., 14., length(vViewPosition));
          float fine = mix(.5, grain(vIn * 160. + vTint.a * 91.), close);
          if (part == 1.) {
            diffuseColor.rgb *= vTint.rgb * (.86 + .28 * fine);
            // rain and moss from the ground upwards
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.06, .075, .04), (.1 + .4 * vTint.a) * smoothstep(.45, .05, vIn.y));
          } else diffuseColor.rgb *= (.72 + .56 * fine) * (.85 + .3 * vTint.a); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (part == 1.) roughnessFactor = .42 + .45 * vTint.a;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (part == 3. && vTint.a > .55) totalEmissiveRadiance += vec3(1., .16, .04) * (.05 + 1.1 * uNight);');
  };
  m.customProgramCacheKey = () => 'graves';
  return m;
}

export function graveModels(night: { value: number }): Map<string, LayerModel> {
  const material = graveMaterial(night);
  return new Map((Object.keys(GRAVES) as GraveModel[]).map((id) => {
    const k: GraveKind = GRAVES[id];
    return [id, {
      levels: [{ parts: [{ geometry: build(id, true), material }], to: NEAR, shadow: 'both' }, { parts: [{ geometry: build(id, false), material }], to: k.stone && k.stone[1] > 0.4 ? FAR : 45, shadow: 'both' }],
      radius: Math.hypot(k.plot[0] / 2, k.stone?.[1] ?? 0.1, k.plot[1] / 2),
    }];
  }));
}

export function* graveItems(graves: readonly Placed[], matrixOf: (o: Placed) => THREE.Matrix4): Generator<LayerItem> {
  const c = new THREE.Color();
  for (const o of graves) {
    c.set(o.paint!);
    yield { id: o.id, model: o.model, matrix: matrixOf(o), data: [c.r, c.g, c.b, hash(o.x, o.z)] };
  }
}
