// Paint on the motorways' bridges, noise walls and signs (tools/bake/motorway/weeds/graffiti.py, docs/dev/motorway-weeds.md).
// One picture for everything, drawn by ourselves (atlas.py): red = how much paint, green = which paint of the
// copy's colour set. One mesh per square, two centimetres before the wall; nothing of it is solid.
import * as THREE from 'three';

export interface GraffitiEntry {
  path: string;
  tiles: string[];
  bytes: number;
}

/** `{path}/{tile}.json`: [cell, colour set, age 0–1, foot, head, then per bend x, z, share of the width]. Later ones lie over earlier ones. */
export interface GraffitiTile {
  v: 1;
  paint: number[][];
}

interface Atlas {
  size: [number, number];
  cells: { kind: string; at: [number, number, number, number] }[];
}

/** Outline, filling at the foot, filling at the head. 0–7 for pieces and throw-ups, 8–12 for tags, 13–15 what cleaners roll over it. */
const COLOURS: [number, number, number][] = [
  [0x141318, 0xa9adb2, 0xdfe2e4],
  [0x141318, 0xb5231c, 0xf2a51e],
  [0x1a1036, 0x1c58b4, 0x57c9d6],
  [0x101a12, 0x2b7a36, 0xb4d63a],
  [0x23102a, 0x8a2f94, 0xee8fc0],
  [0x8a1f1c, 0xc9ccce, 0xeeeeea],
  [0x14213d, 0xd8b32a, 0xf4e59a],
  [0x15151a, 0x54585c, 0x9ba0a4],
  [0x16161a, 0x16161a, 0x16161a],
  [0x1d2a6b, 0x1d2a6b, 0x1d2a6b],
  [0xc4c7ca, 0xc4c7ca, 0xc4c7ca],
  [0x9c1d1d, 0x9c1d1d, 0x9c1d1d],
  [0x1f5a35, 0x1f5a35, 0x1f5a35],
  [0x8d8c86, 0x8d8c86, 0x9d9c96],
  [0xa5a196, 0xa5a196, 0xb3afa3],
  [0x74767a, 0x74767a, 0x84868a],
];

/** Metres from which paint is seen at full quality. */
const REACH = 260;

export function paintGeometry(t: GraffitiTile, atlas: Atlas, x0: number, z0: number): THREE.BufferGeometry {
  const pos: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const sets: number[][] = [[], [], []];
  const old: number[] = [];
  const c = new THREE.Color();
  for (const [n, d] of t.paint.entries()) {
    const [cell, set, age, foot, head] = d as [number, number, number, number, number];
    const [x, y, w, h] = atlas.cells[cell]!.at;
    const [W, H] = atlas.size;
    const bends = (d.length - 5) / 3;
    for (let b = 0; b < bends; b++) {
      const at = (k: number): [number, number, number] => d.slice(5 + 3 * k, 8 + 3 * k) as [number, number, number];
      const [px, pz, u] = at(b);
      const [a, e] = [at(Math.max(0, b - 1)), at(Math.min(bends - 1, b + 1))];
      const l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1;
      for (const [k, py] of [foot, head].entries()) {
        pos.push(px - x0, py, pz - z0);
        normal.push(-(e[1] - a[1]) / l, 0, (e[0] - a[0]) / l);
        uv.push((x + u * w) / W, (y + (k ? 0 : h)) / H);
        for (const [i, hex] of COLOURS[set]!.entries()) sets[i]!.push(...c.setHex(hex).toArray());
        old.push(age, (n * 0.618) % 1);
      }
      if (b) {
        const q = pos.length / 3 - 4;
        index.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  for (const [i, s] of sets.entries()) g.setAttribute(`aPaint${i}`, new THREE.BufferAttribute(Uint8Array.from(s, (v) => Math.round(Math.sqrt(v) * 255)), 3, true));
  g.setAttribute('aOld', new THREE.Float32BufferAttribute(old, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

export function paintMaterial(map: THREE.Texture, reach: { value: number }, share: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.62, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8 });
  m.name = 'graffiti';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uPaint: { value: map }, uReach: reach, uShare: share });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aPaint0; attribute vec3 aPaint1; attribute vec3 aPaint2; attribute vec2 aOld; uniform float uShare;
        varying vec3 vLine; varying vec3 vFoot; varying vec3 vHead; varying vec2 vPaintUv; varying float vOld; varying vec2 vWall;`)
      .replace('#include <begin_vertex>', `vec3 transformed = aOld.y < uShare ? position : vec3(0.); // the copies the setting leaves out fall together in one point
        vLine = aPaint0 * aPaint0; vFoot = aPaint1 * aPaint1; vHead = aPaint2 * aPaint2; vPaintUv = uv; vOld = aOld.x;
        vWall = vec2(position.x * .8 + position.z * .6, position.y);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uPaint; uniform float uReach; varying vec3 vLine; varying vec3 vFoot; varying vec3 vHead; varying vec2 vPaintUv; varying float vOld; varying vec2 vWall;
        float gh(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `
        { vec2 q = texture2D(uPaint, vPaintUv).rg;
          vec3 fill = mix(vFoot, vHead, clamp((q.y - .25) * 2., 0., 1.));
          diffuseColor.rgb = mix(mix(vLine, fill, clamp(q.y / .22, 0., 1.)), vec3(.88), clamp((q.y - .8) / .18, 0., 1.));
          // the sun bleaches it, rain and frost take it off the rough spots first
          float worn = gn(vWall * vec2(3., 1.4)) * .5 + gn(vWall * 14.) * .3 + gn(vWall * 47.) * .2;
          float l = dot(diffuseColor.rgb, vec3(.21, .72, .07));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l * .7 + .12), vOld * .5);
          diffuseColor.a = q.x * (1. - .45 * vOld) * smoothstep(vOld * .62 - .18, vOld * .62 + .08, worn) * .96;
          diffuseColor.a *= smoothstep(uReach, uReach * .8, length(vViewPosition));
          if (diffuseColor.a < .01) discard; }`);
  };
  m.customProgramCacheKey = () => 'motorway-graffiti';
  return m;
}

export class Graffiti {
  readonly group = new THREE.Group();
  readonly drawn = { triangles: 0 };
  private tiles: ReadonlySet<string>;
  private files = new Map<string, Promise<GraffitiTile>>();
  private there = new Map<string, THREE.Mesh>();
  private reach = { value: REACH };
  private share = { value: 1 };
  private look: Promise<{ atlas: Atlas; material: THREE.Material }> | null = null;

  /** `pictures`: folder of the atlas. */
  constructor(private base: string, readonly entry: GraffitiEntry, private pictures: string, private anisotropy: number) {
    this.group.name = 'motorway graffiti';
    this.tiles = new Set(entry.tiles);
  }

  has(id: string): boolean {
    return this.tiles.has(id);
  }

  fetch(id: string): Promise<GraffitiTile> | null {
    if (!this.has(id)) return null;
    let p = this.files.get(id);
    if (!p) {
      p = fetch(`${this.base}/${id}.json`).then((r) => {
        if (!r.ok) throw new Error(`graffiti ${id}: ${r.status}`);
        return r.json() as Promise<GraffitiTile>;
      });
      p.catch(() => this.files.delete(id));
      this.files.set(id, p);
    }
    return p;
  }

  private looks(): Promise<{ atlas: Atlas; material: THREE.Material }> {
    this.look ??= Promise.all([fetch(`${this.pictures}/graffiti.json`).then((r) => r.json() as Promise<Atlas>), new THREE.TextureLoader().loadAsync(`${this.pictures}/graffiti.webp`)]).then(([atlas, map]) => {
      map.flipY = false;
      map.format = THREE.RGFormat; // half the room of a picture with four channels
      map.anisotropy = this.anisotropy;
      return { atlas, material: paintMaterial(map, this.reach, this.share) };
    });
    this.look.catch(() => (this.look = null));
    return this.look;
  }

  async bring(id: string): Promise<void> {
    const file = this.fetch(id);
    if (!file) return;
    const [t, look] = await Promise.all([file, this.looks()]);
    if (!this.files.has(id) || this.there.has(id)) return;
    const [x0, z0] = id.split('_').map((v) => Number(v) * 500) as [number, number];
    const mesh = new THREE.Mesh(paintGeometry(t, look.atlas, x0, z0), look.material);
    mesh.name = `graffiti ${id}`;
    mesh.position.set(x0, 0, z0);
    mesh.userData.shadow = 'receive';
    mesh.renderOrder = 2;
    mesh.visible = false;
    this.group.add(mesh);
    this.there.set(id, mesh);
  }

  reveal(id: string): void {
    const m = this.there.get(id);
    if (m) m.userData.shown = true;
  }

  drop(id: string): void {
    const m = this.there.get(id);
    m?.removeFromParent();
    m?.geometry.dispose();
    this.there.delete(id);
    this.files.delete(id);
  }

  /** Once per picture; `detail`: the quality level's shares (World.detail). */
  update(camera: THREE.PerspectiveCamera, detail: { trees: number; grass: number }): void {
    this.reach.value = REACH * detail.trees;
    this.share.value = Math.min(1, 0.35 + 0.65 * detail.grass);
    this.drawn.triangles = 0;
    for (const m of this.there.values()) {
      const s = m.geometry.boundingSphere!;
      m.visible = !!m.userData.shown && camera.position.distanceTo(s.center.clone().add(m.position)) < s.radius + this.reach.value;
      if (m.visible) this.drawn.triangles += m.geometry.index!.count / 3;
    }
  }
}
