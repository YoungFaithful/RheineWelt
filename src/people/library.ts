// The people pack (public/models/people, listed in its own manifest.json): loads figures and
// movements once, shares them between all copies, and decides before each picture which figures are
// drawn, how detailed, and whether they move. Nothing is animated or skinned out of sight.
import { withoutFile } from '../core/gltf';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GroundAt } from '../core/types';
import { avatarFigure } from '../avatar/choice';
import { Figure } from './figure';
import type { NaturalSpeeds } from './gait';
import { isOn } from '../core/switches';
import { dressMaterial, soakedCloth } from './cloth';
import { NearKinds } from './near-kinds';
import { photoFace } from './photo-faces';
import { halfView, offView } from './sight';
import { SoftShadows } from './soft-shadows';
import { inMirrors } from '../world/mirror-view';

export interface ClipInfo {
  name: string;
  seconds: number;
  loop: boolean;
  naturalSpeed?: number;
  /** Quarter turns: the clip only steps, the game turns the figure between these seconds. */
  turn?: { degrees: number; from: number; to: number };
}

export interface FigureInfo {
  id: string;
  description: string;
  role: string;
  clips: string;
  heightMetres: number;
  speedScale: number;
  age?: string;
  lod: { near: { file: string }; far: { file: string } };
}

interface PackManifest {
  clipFiles: { file: string; extends?: string[]; clips: ClipInfo[] }[];
  figures: FigureInfo[];
}

export interface Clip {
  info: ClipInfo;
  /** All 80 joints for the near figure, and the 24 joints of the far one. */
  near: THREE.AnimationClip;
  far: THREE.AnimationClip;
}
export type ClipSet = Map<string, Clip>;

/** Metres at which the far figure takes over, and how much closer one must come for the near one again. */
const NEAR_REACH = 16;
const NEAR_SLACK = 1.5;
/** Figures this close to the camera move even when they are not in the picture: their shadow may be. */
const ALWAYS = 9;
/** Farther figures are posed only every second / third picture. */
const HALF_RATE = 28;
const THIRD_RATE = 55;

/** Always beside the camera: these keep the pictures as they are in their files. */
const PLAYERS = /^(teen_)?player/;

/** Seconds before each further request for a file that did not arrive; after the last one it counts as missing. */
const AGAIN = [1, 2, 4];

const PICTURES = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const;

export class FigureLibrary {
  /** Widest picture (pixels) on a detailed body, for files loaded from now on. */
  nearPixels = 512;

  /** Share of the distance up to which the near figures show (by picture quality). */
  nearShare = 1;
  /** What one stands on, for soft shadows on slopes. */
  groundAt: GroundAt | null = null;
  readonly figures = new Set<Figure>();
  readonly shadows = new SoftShadows();
  /** Called before each picture when all figures have their pose. */
  readonly posed: (() => void)[] = [];
  /** Filled before each picture, for tests and measurements. */
  readonly stats = { figures: 0, near: 0, far: 0, posed: 0 };

  private manifest: PackManifest = { clipFiles: [], figures: [] };
  private loader = new GLTFLoader();
  private files = new Map<string, Promise<GLTF | null>>();
  private clipSets = new Map<string, Promise<ClipSet>>();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  /** Each material's twin for soaked clothes (switch `wetWalkers`). */
  private wet = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  private soaks = isOn('wetWalkers');
  private kinds = new NearKinds();
  /** How many hold a detailed body, by file. */
  private held = new Map<string, number>();
  private picture = 0;
  private forward = new THREE.Vector3();

  constructor(private base: string) {}

  async load(): Promise<void> {
    try {
      const r = await fetch(`${this.base}/manifest.json`);
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
      this.manifest = (await r.json()) as PackManifest;
    } catch (err) {
      console.warn('people: no usable manifest', err);
    }
  }

  has(id: string): boolean {
    return this.manifest.figures.some((f) => f.id === id);
  }

  list(): readonly FigureInfo[] {
    return this.manifest.figures;
  }

  /** A figure to put into the scene; its shape arrives when the files are loaded. `variant` picks other clothes colours. */
  make(id: string, o: { variant?: number; size?: number } = {}): Figure | null {
    const info = this.manifest.figures.find((f) => f.id === id);
    if (!info) return null;
    const f = new Figure(this, info, o.variant ?? 0, o.size ?? 1);
    this.figures.add(f);
    return f;
  }

  remove(f: Figure): void {
    this.figures.delete(f);
    f.root.removeFromParent();
    f.letGo();
  }

  naturalSpeeds(info: FigureInfo, size: number): NaturalSpeeds {
    const all = this.manifest.clipFiles.find((c) => c.file === info.clips)?.clips ?? [];
    const of = (name: string, other: number): number => (all.find((c) => c.name === name)?.naturalSpeed ?? other) * info.speedScale * size;
    return { walk: of('walk', 1.4), run: of('run', 4), sprint: of('sprint', 5.8) };
  }

  /** Every file asked for so far. */
  filesAsked(): Iterable<Promise<unknown>> {
    return this.files.values();
  }

  file(path: string): Promise<GLTF | null> {
    let p = this.files.get(path);
    if (!p) {
      p = this.fetched(path).then(withoutFile).then((g) => this.smaller(path, g)).catch((err: unknown) => {
        console.warn(`people: could not load ${path}`, err);
        return null;
      });
      this.files.set(path, p);
    }
    return p;
  }

  /** Asks again when the line broke (the browser's TypeError) or the server failed; any other answer stands, e.g. "not found" or a page of text. */
  private async fetched(path: string): Promise<GLTF> {
    for (const pause of AGAIN) {
      try {
        return await this.loader.loadAsync(`${this.base}/${path}`);
      } catch (err) {
        const status = (err as { response?: Response }).response?.status ?? 0;
        if (!(err instanceof TypeError) && status < 500) throw err;
        await new Promise((r) => setTimeout(r, pause * 1000));
      }
    }
    return this.loader.loadAsync(`${this.base}/${path}`);
  }

  /** The clips a figure can play: its own file plus every file that adds to it. */
  clips(info: FigureInfo): Promise<ClipSet> {
    let p = this.clipSets.get(info.clips);
    if (!p) this.clipSets.set(info.clips, (p = this.readClips(info)));
    return p;
  }

  private async readClips(info: FigureInfo): Promise<ClipSet> {
    const wanted = this.manifest.clipFiles.filter((c) => c.file === info.clips || c.extends?.includes(info.clips));
    const [far, ...files] = await Promise.all([this.file(info.lod.far.file), ...wanted.map((c) => this.file(c.file))]);
    const joints = new Set<string>();
    far?.scene.traverse((o) => joints.add(o.name));
    const out: ClipSet = new Map();
    wanted.forEach((c, i) => {
      for (const clip of files[i]?.animations ?? []) {
        const meta = c.clips.find((m) => m.name === clip.name);
        if (!meta) continue;
        const tracks = clip.tracks.filter((t) => joints.has(t.name.slice(0, t.name.lastIndexOf('.'))));
        out.set(clip.name, { info: meta, near: clip, far: new THREE.AnimationClip(clip.name, clip.duration, tracks) });
      }
    });
    return out;
  }

  /** The file's material, adjusted once to the game's light; one per file, part and colour variant. */
  material(file: string, m: THREE.MeshStandardMaterial, variant: number): THREE.Material {
    const key = `${file}|${m.name}|${variant}`;
    let own = this.materials.get(key);
    if (!own) {
      this.materials.set(key, (own = dressMaterial(m.clone() as THREE.MeshStandardMaterial, variant)));
      if (this.soaks) this.wet.set(own, soakedCloth(own)); // made with it, not when somebody gets wet
    }
    else if (own.map !== m.map || own.normalMap !== m.normalMap) {
      // the file was let go and has come back: same material (its shader stays), new pictures
      for (const k of PICTURES) own[k] = m[k];
      const wet = this.wet.get(own);
      if (wet) for (const k of PICTURES) wet[k] = m[k];
      if (own.map) own.map.anisotropy = 8;
    }
    return own;
  }

  /** The soaked twin of such a material; itself where there is none. */
  soaked(m: THREE.Material): THREE.Material {
    return this.wet.get(m) ?? m;
  }

  /** May this kind of person show its detailed body now? Each kind holds many megabytes of pictures, so only some do at a time. */
  mayBeNear(file: string, distance: number): boolean {
    return this.kinds.ask(file, performance.now(), distance);
  }

  /** The detailed body of `file` is there, so it can also be let go. */
  arrived(file: string): void {
    this.kinds.arrived(file);
  }

  /** For who puts a detailed body into the scene without a `Figure`: its pictures stay until the answer is called. Ask before `file`. */
  hold(file: string): () => void {
    this.held.set(file, (this.held.get(file) ?? 0) + 1);
    let mine = true;
    return () => {
      if (!mine) return;
      mine = false;
      const left = this.held.get(file)! - 1;
      if (left) this.held.set(file, left);
      else this.held.delete(file);
    };
  }

  /** Lets go of the detailed bodies nobody has seen for a while. */
  private tidy(): void {
    for (const file of this.kinds.leave(performance.now(), (f) => this.held.has(f))) void this.letGo(file);
  }

  private async letGo(file: string): Promise<void> {
    const loaded = this.files.get(file);
    this.files.delete(file);
    for (const f of this.figures) if (f.info.lod.near.file === file) f.forgetNear();
    const pictures = new Set<THREE.Texture>();
    (await loaded)?.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const k of PICTURES) if ((m.material as THREE.MeshStandardMaterial)[k]) pictures.add((m.material as THREE.MeshStandardMaterial)[k]!);
    });
    for (const t of pictures) {
      t.dispose();
      (t.image as ImageBitmap | undefined)?.close?.();
    }
  }

  /** Shrinks the pictures of a detailed body before they go to the graphics chip. */
  private async smaller(path: string, g: GLTF): Promise<GLTF> {
    const most = this.nearPixels;
    if (!path.includes('.near.') || PLAYERS.test(path) || path === `${avatarFigure()}.near.glb`) return g;
    const face = await photoFace(this.base, path, g);
    const pictures = new Set<THREE.Texture>();
    g.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m) for (const k of PICTURES) if (m[k] && m[k] !== face) pictures.add(m[k]!);
    });
    const done = new Map<ImageBitmap, Promise<ImageBitmap>>();
    await Promise.all([...pictures].map(async (t) => {
      const was = t.image as ImageBitmap;
      if (!(was?.width > most) || typeof was.close !== 'function') return;
      if (!done.has(was)) {
        const k = most / was.width;
        done.set(was, createImageBitmap(was, { resizeWidth: most, resizeHeight: Math.round(was.height * k), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
      }
      t.image = await done.get(was)!;
    }));
    for (const was of done.keys()) was.close();
    return g;
  }

  /** Call once before each picture is drawn. */
  beforeDraw(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const s = this.stats;
    s.figures = this.figures.size;
    s.near = s.far = s.posed = 0;
    if (!this.figures.size) return void this.posed.forEach((f) => f());
    if (++this.picture % 60 === 0) this.tidy();
    camera.getWorldDirection(this.forward);
    const e = camera.position;
    // half the diagonal opening angle, plus room for an arm that reaches into the picture
    const half = halfView(camera);
    this.shadows.begin(scene);
    let i = 0;
    for (const f of this.figures) {
      i++;
      if (!f.shown()) {
        f.show(null);
        continue;
      }
      const p = f.root.position;
      const dx = p.x - e.x;
      const dy = p.y + 0.9 - e.y;
      const dz = p.z - e.z;
      const d = Math.hypot(dx, dy, dz);
      f.distance = d;
      const ahead = d < 2.5 || offView(dx, dy, dz, d, this.forward) < half + Math.asin(Math.min(1, 1.3 / d));
      f.inPicture = ahead || inMirrors(p.x, p.z, 1, 40);
      // its shadow may fall into the picture from outside
      if (d > f.reach || !(f.inPicture || d < ALWAYS)) {
        f.show(null);
        continue;
      }
      const reach = NEAR_REACH * this.nearShare + (f.level === 'near' ? NEAR_SLACK : 0);
      f.show(d < reach && (ahead || !f.inPicture) ? 'near' : 'far');
      if (f.level === 'near') s.near++;
      else s.far++;
      const every = d < HALF_RATE ? 1 : d < THIRD_RATE ? 2 : 3;
      if ((this.picture + i) % every === 0 || f.fresh) {
        f.pose();
        s.posed++;
      }
      f.castShadow(this.shadows, this.groundAt);
    }
    this.shadows.end();
    for (const f of this.posed) f();
  }
}
