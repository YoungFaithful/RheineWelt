// Bridges, the flyover, ramps, the underpass and the passages through houses: what is seen.
// Files: docs/contracts/world.md, made by tools/bake/bridges.py. The bake
// (tools/bake/bake.py --bridges) has already left the replaced solids out, set the ground and
// added the structures' collision to the tiles; here the models are drawn, and the houses get
// their passages cut.
import { boulevardCarves } from './boulevard/covers';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { measureBounds } from '../core/bounds';
import { LAYER_DETAIL } from './look';
import { wallTextures } from './meshes';
import { Passages, type Carve } from './passages';
import { cutGeometry, type Outline } from './openings';
import { liftPart } from './deck-level';
import type { BoxCollision } from '../core/types';
import type { Streets } from './streets';
import { kitOn, layKit } from './bridge-kit';
import { LEFT_BEHIND, follow, readModel, resting } from './give-up';
import { breathe as pause } from './tiles/pace';

export interface BridgesEntry {
  path: string;
  tiles: { id: string; model: boolean }[];
  bytes: number;
  credit: string;
  /** A file below `path` with the edits of all tiles (tools/mix_world.py --bridge-edits). */
  edits?: string;
}

/** `{path}/{tile}/edit.json`: what a tile's structures change in houses and streets. */
export interface BridgeEdit {
  carve: Carve[];
  /** Polygons [[x, z], ...] where a structure brings its own surface: street triangles touching one are dropped. */
  hideRoads: [number, number][][];
  settle: StreetSettle;
  /** Metres by which the streets go down at a point, under paving laid over them. */
  lower?: (x: number, z: number) => number;
}

/**
 * The ground was lowered for a structure (`drops`: [x, z, metres] on the 2 m grid): street corners
 * go down with it where that is more than `minDrop`, unless a `keep` point lies within `radius`.
 */
export interface StreetSettle {
  minDrop: number;
  radius: number;
  keep: [number, number][];
  drops: [number, number, number][];
}

/** An edit that also drops the street triangles in some outlines and lowers others. */
export const leaveOut = (edit: BridgeEdit | null, more: { rings: [number, number][][]; lower: NonNullable<BridgeEdit['lower']> } | null): BridgeEdit | null =>
  more ? { carve: edit?.carve ?? [], settle: edit?.settle ?? { minDrop: Infinity, radius: 0, keep: [], drops: [] }, hideRoads: [...(edit?.hideRoads ?? []), ...more.rings], lower: more.lower } : edit;

/** Lowers the corners of a street geometry by a rule. */
export function lowerStreets(geometry: THREE.BufferGeometry, by: NonNullable<BridgeEdit['lower']>): void {
  const P = geometry.getAttribute('position');
  for (let k = 0; k < P.count; k++) P.setY(k, P.getY(k) - by(P.getX(k), P.getZ(k)));
  P.needsUpdate = true;
}

/** Lowers the corners of a street geometry (world metres) with the edited ground. */
export function settleStreets(geometry: THREE.BufferGeometry, settle: StreetSettle): number {
  if (!settle.drops.length) return 0;
  const low = new Map(settle.drops.map(([x, z, d]) => [`${x},${z}`, d]));
  const d = (i: number, j: number): number => low.get(`${i * 2},${j * 2}`) ?? 0;
  const P = geometry.getAttribute('position');
  let moved = 0;
  for (let k = 0; k < P.count; k++) {
    const [x, z] = [P.getX(k), P.getZ(k)];
    const [i, j] = [Math.floor(x / 2), Math.floor(z / 2)];
    const [a, b] = [x / 2 - i, z / 2 - j]; // same cell diagonal as the ground
    const drop = a + b <= 1 ? d(i, j) * (1 - a - b) + d(i + 1, j) * a + d(i, j + 1) * b : d(i + 1, j + 1) * (a + b - 1) + d(i + 1, j) * (1 - b) + d(i, j + 1) * (1 - a);
    if (drop > settle.minDrop && !settle.keep.some((q) => Math.hypot(q[0] - x, q[1] - z) < settle.radius)) {
      P.setY(k, P.getY(k) - drop);
      moved++;
    }
  }
  if (moved) {
    P.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return moved;
}

/** [colour, roughness, metalness, texture folder or null, streaks 0..1] */
const PARTS: Record<string, [number, number, number, 'concrete' | 'brick' | 'stone' | null, number]> = {
  concrete: [0x9c978c, 0.95, 0, 'concrete', 1],
  concrete_light: [0xbdb8ac, 0.95, 0, 'concrete', 1],
  soffit: [0x857a6d, 0.95, 0, 'concrete', 0.5],
  noise_wall: [0x625c52, 0.9, 0, 'concrete', 0.7],
  noise_green: [0x6f8168, 0.7, 0, null, 0.7],
  noise_grey: [0x8b9090, 0.7, 0, null, 0.7],
  noise_beige: [0xa59a80, 0.75, 0, null, 0.7],
  noise_glass: [0xa9c0c0, 0.12, 0, null, 0.2],
  works_yellow: [0xd99a18, 0.6, 0, null, 0.5],
  fascia_blue: [0x7c8fa3, 0.55, 0, null, 0.8],
  brick: [0x664a42, 0.95, 0, 'brick', 0.5],
  old_stone: [0x54524b, 0.95, 0, 'stone', 1],
  stone_slab: [0x66645d, 0.95, 0, 'concrete', 1],
  render_wall: [0xb9b2a4, 0.95, 0, 'concrete', 0.3],
  bearing: [0x24221f, 0.7, 0, null, 0],
  joint: [0x2a2a2b, 0.7, 0.3, null, 0],
  drain: [0x1d1d1e, 0.7, 0.4, null, 0],
  steel_red: [0x632c26, 0.7, 0, null, 1],
  steel_dark: [0x4a2b25, 0.8, 0, null, 0.6],
  steel_rail: [0x4b5254, 0.6, 0.2, null, 0],
  galvanised: [0x9aa0a2, 0.45, 0.6, null, 0.4],
  rail_white: [0xdedcd4, 0.6, 0, null, 0.3],
  tunnel_lamp: [0xf4ecd4, 0.5, 0, null, 0],
  tunnel_tile: [0xdcd9cd, 0.4, 0, null, 0.5],
  exit_green: [0x15803f, 0.5, 0, null, 0],
  sos_orange: [0xd9661a, 0.5, 0, null, 0],
  wood: [0x6d5a44, 0.95, 0, null, 0.4],
  path_wood: [0x7b6a54, 0.95, 0, null, 0.4],
  path_metal: [0x74797a, 0.6, 0.5, null, 0.3],
  gravel_dark: [0x5b544a, 1, 0, 'concrete', 0],
};
/** Thin parts: in the picture and the nearest shadow band only. */
const THIN = new Set(['steel_rail', 'galvanised', 'rail_white', 'tunnel_lamp', 'bearing', 'joint', 'drain']);

const NOISE = /* glsl */ `
float qh(vec2 p){ return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
float qn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(qh(i), qh(i+vec2(1,0)), f.x), mix(qh(i+vec2(0,1)), qh(i+vec2(1,1)), f.x), f.y); }`;

/** uv0 is metres (walls: x up, y along). uv1.x = dirt, drawn as rain streaks on upright faces and as stains on flat ones. */
function weather(m: THREE.MeshStandardMaterial, streaks: number, mean: THREE.Vector3 | null): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uMean = { value: mean ?? new THREE.Vector3(1, 1, 1) };
    s.uniforms.uStreaks = { value: streaks }; // a value and not a number in the text, or each surface is a shader of its own
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDirt; varying vec2 vMask; varying vec3 vP; varying vec3 vQ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aDirt; vP = position; vQ = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vMask; varying vec3 vP; varying vec3 vQ; uniform vec3 uMean; uniform float uStreaks;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = clamp(diffuseColor.rgb / uMean, 0., 1.);
        { float up = abs(normalize(vQ).y), along = vP.x * .8 + vP.z * .6;
          float slow = qn(vP.xz * .4 + vP.y) * .6 + qn(vec2(along, vP.y) * 1.9) * .4;
          diffuseColor.rgb *= .84 + .32 * slow;
          float run = qn(vec2(along * 5., vP.y * .25)) * .6 + qn(vec2(along * 17., vP.y * .6)) * .4;
          float d = vMask.x * mix(smoothstep(.32, .75, run), qn(vP.xz * 2.3) * .8, smoothstep(.5, .8, up));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.34, .32, .28), clamp(d * uStreaks, 0., 1.) * .75); }`);
  };
  m.customProgramCacheKey = () => 'bridge';
}

/** Rough courses of natural stone for old bridges: the setts of the ground kit stood upright, their brown and blue taken back to grey. */
async function coursedStone(ground: string, anisotropy: number): Promise<{ maps: [THREE.Texture, THREE.Texture]; mean: number[] }> {
  const info = (await (await fetch(`${ground}/ground.json`)).json()) as { size: number; layers: { name: string }[] };
  const [n, row] = [info.size, info.layers.findIndex((l) => l.name === 'sett')];
  const mean = [0, 0, 0];
  const cut = async (file: string, colour: boolean): Promise<THREE.Texture> => {
    const bmp = await createImageBitmap(await (await fetch(`${ground}/${file}`)).blob(), 0, row * n, n, n, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    if (colour) {
      const img = ctx.getImageData(0, 0, n, n);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const grey = 0.3 * d[i]! + 0.59 * d[i + 1]! + 0.11 * d[i + 2]!;
        for (let k = 0; k < 3; k++) {
          d[i + k] = grey + 0.35 * (d[i + k]! - grey);
          mean[k]! += (d[i + k]! / 255) ** 2.2 / (n * n);
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    const t = new THREE.CanvasTexture(canvas);
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    t.repeat.set(1 / 1.7, 1 / 1.7); // courses of 17 cm
    t.rotation = Math.PI / 2;
    return t;
  };
  return { maps: await Promise.all([cut('ground_c.webp', true), cut('ground_n.webp', false)]), mean };
}

/**
 * The edits of every tile: from the one file of a joined world where it has one, else a file per tile. A tile
 * without an edit changes nothing: one missing file must not stop the whole game from loading.
 */
export async function readEdits(base: string, entry: BridgesEntry): Promise<Map<string, BridgeEdit>> {
  const none = (): BridgeEdit => ({ carve: [], hideRoads: [], settle: { minDrop: 1e9, radius: 0, keep: [], drops: [] } });
  const read = async <T>(url: string): Promise<T | null> => {
    const r = await fetch(url);
    return r.ok && (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as T) : null;
  };
  const all = entry.edits ? (await read<{ tiles: Record<string, BridgeEdit | null> }>(`${base}/${entry.edits}`))?.tiles : undefined;
  if (entry.edits && !all) console.warn(`bridges: no ${entry.edits}, the tiles are asked one by one`);
  const edits = new Map<string, BridgeEdit>();
  // A few at a time: asked for all at once, well over a thousand tiles make the browser refuse requests and the game fails to load.
  const waiting = entry.tiles.filter(({ id }) => {
    const there = all?.[id];
    if (there !== undefined) edits.set(id, there ?? none());
    return there === undefined;
  });
  const take = async (): Promise<void> => {
    for (let t = waiting.pop(); t; t = waiting.pop()) {
      const edit = await read<BridgeEdit>(`${base}/${t.id}/edit.json`);
      if (!edit) console.warn(`bridges: no edit.json for tile ${t.id}`);
      edits.set(t.id, edit ?? none());
    }
  };
  await Promise.all(Array.from({ length: 24 }, take));
  return edits;
}

export class Bridges {
  readonly group = new THREE.Group();
  /** What one bumps into at the bridges of the kit (switch `bridgeKit`), beside the solids of the world's files; by tile. */
  readonly boxes = new Map<string, BoxCollision[]>();
  /** Where a tile's meshes go while it is being loaded piece by piece; null = straight into `group`. */
  into: THREE.Group | null = null;
  triangles = 0;
  /** Cuts through houses, of every tile. */
  readonly passages: Passages;
  private loader = new GLTFLoader();

  private constructor(private base: string, readonly entry: BridgesEntry, private looks: Map<string, THREE.Material>, private edits: Map<string, BridgeEdit>, doors: readonly Carve[]) {
    this.group.name = 'bridges';
    this.passages = new Passages([...edits.values()].flatMap((e) => e.carve).concat(doors, boulevardCarves()));
    this.group.add(this.passages.samples);
  }

  /** `textures`: folder of the house materials (concrete and brick are shared with them). */
  static async create(base: string, entry: BridgesEntry, textures: string, anisotropy: number, doors: readonly Carve[] = []): Promise<Bridges> {
    const meta = (await (await fetch(`${textures}/materials.json`)).json()) as Record<string, { size: number[]; normalSize: number[]; meanLinear: number[] }>;
    const maps = new Map<string, [THREE.Texture, THREE.Texture]>();
    for (const n of ['concrete', 'brick']) {
      const pair = await wallTextures(textures, n, anisotropy);
      pair.forEach((t, i) => {
        const z = i ? meta[n]!.normalSize : meta[n]!.size;
        t.repeat.set(1 / z[1]!, 1 / z[0]!);
        t.rotation = Math.PI / 2;
      });
      maps.set(n, pair);
    }
    const stone = kitOn() ? await coursedStone(`${textures}/../ground`, anisotropy) : null;
    if (stone) {
      maps.set('stone', stone.maps);
      meta.stone = { size: [], normalSize: [], meanLinear: stone.mean };
    }
    const looks = new Map<string, THREE.Material>();
    for (const [k, [colour, roughness, metalness, tex, streaks]] of Object.entries(PARTS)) {
      const p = tex ? (maps.get(tex) ?? maps.get('brick')!) : null;
      const m = new THREE.MeshStandardMaterial({ color: colour, roughness, metalness, ...(p ? { map: p[0], normalMap: p[1] } : {}) });
      if (k === 'joint' || k === 'drain') {
        m.polygonOffset = true;
        m.polygonOffsetFactor = m.polygonOffsetUnits = -4;
      }
      if (k === 'tunnel_lamp') {
        // the lamp strips under a tunnel's ceiling glow by themselves, by day and by night
        m.emissive.setHex(0xffe9b8);
        m.emissiveIntensity = 1.4;
      }
      if (k === 'noise_glass') {
        m.transparent = true;
        m.opacity = 0.32;
        m.depthWrite = false;
      }
      if (k === 'exit_green' || k === 'sos_orange') {
        m.emissive.setHex(colour);
        m.emissiveIntensity = 0.5;
      }
      weather(m, streaks, p ? new THREE.Vector3(...((meta[tex!] ?? meta.brick)!.meanLinear as [number, number, number])) : null);
      m.name = `bridge ${k}`;
      looks.set(k, m);
    }
    const edits = await readEdits(base, entry);
    return new Bridges(base, entry, looks, edits, doors);
  }

  /** What a tile's structures change in its streets; null when nothing. */
  edit(id: string): BridgeEdit | null {
    return this.edits.get(id) ?? null;
  }

  private models = new Map<string, { file: ReturnType<GLTFLoader['loadAsync']>; stop: AbortController }>();

  /** Asks for the model of a tile ahead of `loadTile`, which then finds it on its way. */
  ahead(id: string): void {
    if (this.models.has(id) || !this.entry.tiles.find((e) => e.id === id)?.model) return;
    const stop = new AbortController();
    const file = readModel(this.loader, `${this.base}/${id}/bridges.glb`, stop.signal);
    file.catch(() => this.models.get(id)?.stop === stop && this.models.delete(id)); // told to `loadTile`, which asks again
    this.models.set(id, { file, stop });
  }

  /** Lets go of what was asked for ahead and is not wanted any more; what is still being read is not unpacked. */
  keepAhead(wanted: ReadonlySet<string>): void {
    for (const [id, { stop }] of this.models) if (!wanted.has(id) && this.models.delete(id)) stop.abort(LEFT_BEHIND);
  }

  /**
   * Draws a tile's structures. Kinds the streets know (asphalt, kerbs, paving, lines) are drawn with
   * the streets' own materials; without streets they are left out. `keep` picks the triangles of these surfaces that stay;
   * `without` = outlines on which one kind of surface is left out.
   */
  async loadTile(t: { id: string; x0: number; z0: number; size: number; photo: THREE.Texture }, streets: Streets | null, clear: readonly Outline[] = [], keep: ((v: ArrayLike<number>, index: ArrayLike<number>) => Uint32Array) | null = null, signal?: AbortSignal, without: (kind: string) => readonly Outline[] = () => []): Promise<void> {
    const breathe = resting(pause, signal);
    if (!this.entry.tiles.find((e) => e.id === t.id)?.model) return;
    this.ahead(t.id);
    const { file, stop } = this.models.get(t.id)!;
    follow(signal, stop);
    this.models.delete(t.id); // the geometry goes into the scene: it is read once
    const gltf = await file;
    gltf.scene.updateMatrixWorld(true);
    measureBounds(gltf.scene);
    const tile = new THREE.Group();
    tile.name = `bridges ${t.id}`;
    const surfaces: { geometry: THREE.BufferGeometry; kind: string }[] = [];
    if (kitOn()) this.boxes.set(t.id, layKit(t.id, gltf.scene));
    for (const o of [...gltf.scene.children] as THREE.Mesh[]) {
      await breathe();
      const kind = String(o.userData.kind);
      cutGeometry(o.geometry, [...clear, ...without(kind)]);
      liftPart(t.id, o.geometry, o.matrixWorld, kind);
      const m = this.looks.get(kind);
      if (!m) {
        if (keep) {
          const P = o.geometry.getAttribute('position');
          o.geometry.setIndex(new THREE.BufferAttribute(keep(Array.from({ length: P.count * 3 }, (_, i) => P.getComponent(Math.floor(i / 3), i % 3)), o.geometry.index!.array), 1));
        }
        surfaces.push({ geometry: o.geometry, kind });
        continue;
      }
      const dirt = o.geometry.getAttribute('uv1');
      if (dirt) o.geometry.setAttribute('aDirt', dirt);
      o.material = m;
      o.name = `bridge ${kind} ${o.name}`;
      if (THIN.has(kind)) o.layers.set(LAYER_DETAIL);
      o.userData.shadow = kind === 'joint' || kind === 'drain' || kind === 'noise_glass' ? 'receive' : 'both';
      o.matrixAutoUpdate = false;
      o.updateMatrix();
      tile.add(o);
      this.triangles += o.geometry.index!.count / 3;
    }
    if (streets) for (const mesh of streets.structure(t, surfaces)) tile.add(mesh);
    else if (surfaces.length) console.warn(`bridges: ${surfaces.length} street surfaces of ${t.id} left out, the world has no streets`);
    (this.into ?? this.group).add(tile);
  }
}
