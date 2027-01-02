// Models by file. Everything that is drawn as a figure — the player, people, vehicles,
// props, trees — is asked for here by an id. If `public/models/manifest.json` lists a
// GLB file for that id it is loaded and swapped in; otherwise (or when the file is
// missing or broken) the placeholder shape stays. Contract: docs/contracts/runtime.md.
//
// Model rules: metres, y up, facing −z, origin at the feet
// (people) or on the ground between the wheels (vehicles).
import { dataUrl } from './base';
import { sharePictures, withoutFile } from './gltf';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { figureOf } from '../people/cast';
import type { Figure } from '../people/figure';
import { FigureLibrary } from '../people/library';
import { asPersonModel } from '../people/person-model';
import { makeCarPlaceholder, makePersonPlaceholder } from './placeholders';
import { letGo } from '../vehicles/let-go';
import { dressVehicle } from '../vehicles/paint';
import { refit, withCabin } from '../vehicles/file-cabins';
import { bodyFile, bodyUrl, FineBodies, hasBody, isBody } from '../vehicles/bodies';
import { ownFile, ownLevel } from '../vehicles/own-bodies';
import { isOn } from './switches';

/** The meshes that bend with joints. */
function skinsOf(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const skins: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skins.push(o as THREE.SkinnedMesh);
  });
  return skins;
}

/** Sets how brightly a lamp of a vehicle file glows. */
const glow = (m: THREE.MeshStandardMaterial, level: number): void => void (m.emissiveIntensity = level * ((m.userData.nightIntensity as number | undefined) ?? 1));

/** A car that is not in the vehicle pack but has a body of its own (src/vehicles/bodies/). */
const packOf = (id: string): VehicleModelDef | null => (hasBody(id) ? { file: `vehicles/${id}.near.glb`, wheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] } : null);

export type Motion = 'idle' | 'walk' | 'run' | 'sprint' | 'jump' | 'drive';
const MOTIONS: Motion[] = ['idle', 'walk', 'run', 'sprint', 'jump', 'drive'];
/** Played once and held on the last pose. */
const ONCE: Motion[] = ['jump'];

interface PersonModelDef {
  /** Path below /models/. */
  file: string;
  scale?: number;
  /** Names of the animation clips; default: the motion's own name. A missing "sprint" uses "run"; "jump" and "drive" are optional. */
  clips?: Partial<Record<Motion, string>>;
  /** The clips are in this file instead of the model's own (one clip file can serve many figures). */
  clipsFile?: string;
  /** A simpler copy of the figure on the same joints (by name), shown from `farAt` metres (default 18). */
  far?: string;
  farAt?: number;
  /**
   * Metres per second each moving clip covers when played at normal speed, for a figure of
   * scale 1. With it the clip is sped up or slowed so the feet match the ground.
   */
  speeds?: Partial<Record<Motion, number>>;
}

interface VehicleModelDef {
  file: string;
  /** A simple copy for farther away; moving traffic uses it. */
  far?: string;
  scale?: number;
  /**
   * Node names of the four wheels: front left, front right, rear left, rear right.
   * Each wheel node has its origin in the middle of the wheel and its axle along x.
   * The game moves and turns them; everything else in the file is the body.
   */
  wheels?: [string, string, string, string];
}

interface PropModelDef {
  /** The full shape, shown near the camera. */
  file: string;
  scale?: number;
  /** Metres up to which `file` is shown; default 90. */
  to?: number;
  /** Cheaper versions for farther away, nearest first. */
  levels?: { file: string; to: number; shadow?: boolean }[];
}

/** One detail level of a prop as loaded from its file. */
interface PropLevel {
  object: THREE.Object3D;
  to: number;
  shadow: boolean;
}

interface ModelManifest {
  people: Record<string, PersonModelDef>;
  vehicles: Record<string, VehicleModelDef>;
  props: Record<string, PropModelDef>;
}

export interface PersonModel {
  /** Put this in the scene; origin at the feet, facing −z. */
  readonly root: THREE.Group;
  /** True once a file model replaced the placeholder. */
  readonly fromFile: boolean;
  /** `speed`: how fast the figure really moves, in m/s; keeps the feet from sliding. */
  setMotion(m: Motion, speed?: number): void;
  /** True when the figure has a movement for this (the placeholder has none). */
  has(m: Motion): boolean;
  /** Advances the animation. */
  update(dt: number): void;
  /** The figure of the people pack behind it (switch `figures`): head, gestures, turning. */
  readonly figure?: Figure;
}

export interface VehicleModel {
  /** Origin on the ground between the wheels, facing −z. */
  readonly root: THREE.Group;
  /** Everything but the wheels and the shadow on the ground; the Player leans it in turns. Child of `root`. */
  readonly body: THREE.Group;
  /** Front left, front right, rear left, rear right; children of `root`, placed by the Player each frame. */
  readonly wheels: THREE.Object3D[];
  readonly fromFile: boolean;
  /**
   * Lamps of a file model: `brake`, `head`, `tail`, `reverse`, `ind_l`, `ind_r` (whatever the
   * file names in its materials' `night` field). 0 = off, 1 = full glow. Lamps only glow; light
   * on the road is somebody else's job. Does nothing for the placeholder.
   */
  setLamp(name: string, level: number): void;
  /** Called when the car has changed to its finer or its plainer shape: for whoever has changed the shape itself. */
  reshaped?: () => void;
}

/** What a part wears, by name; the wheels for themselves, for they can have a colour of their own. */
const wornKey = (o: THREE.Object3D, m: THREE.Material): string => (o.name.startsWith('wheel_') ? `wheel ${m.name}` : m.name);

export class Models {
  private manifest: ModelManifest = { people: {}, vehicles: {}, props: {} };
  private loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  /** Once a picture: which cars are near enough for their fine shape. */
  readonly fine = new FineBodies();
  private files = new Map<string, Promise<GLTF | null>>();

  /** Every body the player has: beside his own the one in the coach of the fair. */
  private players = new Set<Figure>();

  /** The people pack (switches `figures`, `walkers` and `cyclists`); empty while all are off. */
  readonly figures: FigureLibrary;

  constructor(private base = dataUrl('/models')) {
    this.figures = new FigureLibrary(`${base}/people`);
  }

  /** Reads the manifest. A missing or broken manifest means: placeholders everywhere. */
  async load(): Promise<void> {
    if (isOn('figures') || isOn('walkers') || isOn('cyclists')) await this.figures.load();
    try {
      const r = await fetch(`${this.base}/manifest.json`);
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
      const m = (await r.json()) as Partial<ModelManifest>;
      this.manifest = { people: m.people ?? {}, vehicles: m.vehicles ?? {}, props: m.props ?? {} };
    } catch (err) {
      console.warn('models: no usable manifest, using placeholders', err);
    }
  }

  /** The player becomes another figure of the people pack, wherever he is and whatever he does just now. */
  dressPlayer(id: string): void {
    for (const f of this.players) f.become(id);
  }

  /** A person. `id` is looked up in the manifest, then "default"; the colour is for the placeholder. */
  person(id: string, color: THREE.ColorRepresentation): PersonModel {
    const figure = isOn('figures') ? this.figures.make(figureOf(id)) : null;
    if (figure && id === 'player') this.players.add(figure);
    if (figure) return asPersonModel(figure);
    const root = new THREE.Group();
    root.add(makePersonPlaceholder(color));
    let mixer: THREE.AnimationMixer | null = null;
    const actions: Partial<Record<Motion, THREE.AnimationAction>> = {};
    let motion: Motion = 'idle';
    const model = {
      root,
      fromFile: false,
      setMotion(m: Motion, speed?: number): void {
        const to = actions[m];
        const natural = (def?.speeds?.[m] ?? 0) * (def?.scale ?? 1);
        if (to) to.timeScale = natural > 0 && speed !== undefined ? THREE.MathUtils.clamp(speed / natural, 0.5, 1.6) : 1;
        if (m === motion) return;
        const from = actions[motion];
        motion = m;
        if (!to || from === to) return;
        to.reset().play();
        if (from) from.crossFadeTo(to, 0.25, false);
      },
      has(m: Motion): boolean {
        return !!actions[m];
      },
      update(dt: number): void {
        mixer?.update(dt);
      },
    };
    const def = this.manifest.people[id] ?? this.manifest.people['default'];
    if (def) {
      const none = Promise.resolve(null);
      void Promise.all([this.file(def.file), def.far ? this.file(def.far) : none, def.clipsFile ? this.file(def.clipsFile) : none]).then(([gltf, far, clipFile]) => {
        if (!gltf) return;
        const scene = cloneSkinned(gltf.scene);
        scene.scale.setScalar(def.scale ?? 1);
        const skinned = skinsOf(scene);
        const nearBones = skinned[0]?.skeleton.bones;
        if (far && nearBones) {
          // the simple copy hangs on the same joints, so one animation moves both
          const fm = skinsOf(cloneSkinned(far.scene)).at(-1);
          const bones = fm?.skeleton.bones.map((b) => nearBones.find((n) => n.name === b.name));
          if (fm && bones && bones.every((b) => b)) {
            fm.bind(new THREE.Skeleton(bones as THREE.Bone[], fm.skeleton.boneInverses), fm.bindMatrix);
            const lod = new THREE.LOD();
            const nearGroup = new THREE.Group();
            const home = skinned[0]!.parent ?? scene;
            nearGroup.add(...skinned);
            lod.addLevel(nearGroup, 0);
            lod.addLevel(fm, def.farAt ?? 18);
            home.add(lod);
            skinned.push(fm);
          } else {
            console.warn(`models: ${def.far} does not fit the joints of ${def.file}, the near figure is used at every distance`);
          }
        }
        for (const m of skinned) {
          m.frustumCulled = false; // poses leave the rest-pose box
          for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
            const sm = mat as THREE.MeshStandardMaterial;
            if (sm.alphaTest > 0) sm.alphaToCoverage = true; // soft hair edges
            if (sm.map) sm.map.anisotropy = 8;
          }
        }
        root.clear();
        root.add(scene);
        mixer = new THREE.AnimationMixer(scene);
        const clips = (clipFile ?? gltf).animations;
        for (const m of MOTIONS) {
          const clip = THREE.AnimationClip.findByName(clips, def.clips?.[m] ?? m) ?? (m === 'sprint' ? THREE.AnimationClip.findByName(clips, def.clips?.run ?? 'run') : null);
          if (!clip) continue;
          const action = mixer.clipAction(clip);
          if (ONCE.includes(m)) {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
          }
          actions[m] = action;
        }
        actions[motion]?.play();
        model.fromFile = true;
      });
    }
    return model;
  }

  /** A vehicle. Falls back to "default", then to the placeholder car. */
  vehicle(id: string, color: THREE.ColorRepresentation, wheelRadius: number): VehicleModel {
    const placeholder = makeCarPlaceholder(color, wheelRadius);
    const lamps = new Map<string, THREE.MeshStandardMaterial[]>();
    const lampLevels = new Map<string, number>();
    const model: VehicleModel & { fromFile: boolean } = {
      root: placeholder.group,
      body: placeholder.body,
      wheels: placeholder.wheels,
      fromFile: false,
      setLamp(name: string, level: number): void {
        if (lampLevels.get(name) === level) return;
        lampLevels.set(name, level);
        for (const m of lamps.get(name) ?? []) glow(m, level);
      },
    };
    const def = this.manifest.vehicles[id] ?? packOf(id) ?? this.manifest.vehicles['default'];
    if (def) {
      const file = bodyFile(def.file, 'near');
      const s = def.scale ?? 1;
      // lamps: own copy of each lamp material per vehicle, so one car can brake alone
      const own = new Map<THREE.Material, THREE.MeshStandardMaterial>();
      /** A copy of the file's scene for this one car; `worn`: what a shape before it had on, by name (paint, plate, lamps). */
      const copyFor = (from: THREE.Object3D, worn?: ReadonlyMap<string, THREE.Material>): THREE.Object3D => {
        const scene = from.clone(true);
        scene.scale.setScalar(s);
        scene.updateMatrixWorld(true);
        scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || Array.isArray(mesh.material)) return;
          const same = mesh.material.name ? worn?.get(wornKey(mesh, mesh.material)) : undefined; // the stuffs of a cabin have no name
          if (same) return void (mesh.material = same);
          const name = mesh.material.userData.night as string | undefined;
          if (!name) return;
          let copy = own.get(mesh.material);
          if (!copy) {
            copy = (mesh.material as THREE.MeshStandardMaterial).clone();
            copy.userData = { ...mesh.material.userData, own: true };
            glow(copy, lampLevels.get(name) ?? 0);
            own.set(mesh.material, copy);
            lamps.set(name, [...(lamps.get(name) ?? []), copy]);
          }
          mesh.material = copy;
        });
        return scene;
      };
      const wheelsOf = (scene: THREE.Object3D): THREE.Object3D[] => (def.wheels ?? []).map((name) => scene.getObjectByName(name)).filter((w) => w !== undefined);
      /** Out of the file's own tree, so the Player can place it in vehicle coordinates. */
      const loose = (w: THREE.Object3D): THREE.Object3D => {
        w.removeFromParent();
        w.position.set(0, 0, 0);
        w.rotation.set(0, 0, 0);
        w.scale.multiplyScalar(s);
        return w;
      };
      void this.file(file).then((gltf) => {
        if (!gltf) return;
        const scene = copyFor(withCabin(file, gltf.scene));
        const wheels = wheelsOf(scene);
        letGo(model.root, true); // the stand-in
        model.root.clear();
        model.body.clear();
        const shadow = scene.getObjectByName('contact_shadow');
        if (shadow) {
          shadow.traverse((o) => {
            o.userData.shadow = 'none'; // a painted shadow must not cast one
            const m = (o as THREE.Mesh).material as THREE.Material | undefined;
            if (m) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -60, depthWrite: false }); // over the bumps of the road
          });
          model.root.add(new THREE.Group().attach(shadow)); // stays flat on the ground when the body leans
        }
        model.body.add(scene);
        model.root.add(model.body);
        model.wheels.length = 0;
        for (let i = 0; i < 4; i++) {
          // without four wheels of their own in the file the Player still gets four objects to place
          const holder = new THREE.Group();
          const w = wheels.length === 4 ? wheels[i] : null;
          if (w) holder.add(loose(w));
          model.root.add(holder);
          model.wheels.push(holder);
        }
        model.fromFile = true;
        const fine = isBody(file) ? bodyFile(def.file, 'fine') : ownLevel(file, 'fine');
        if (fine) this.refine(model, scene, withCabin(file, gltf.scene), fine, copyFor, (next) => wheelsOf(next).map(loose));
      });
    }
    return model;
  }

  /** Lets a car change between its near and its fine shape; whoever keeps something about its shape goes by `body.children[0]`. */
  private refine(model: VehicleModel, first: THREE.Object3D, near: THREE.Object3D, file: string, copyFor: (from: THREE.Object3D, worn: ReadonlyMap<string, THREE.Material>) => THREE.Object3D, wheelsOf: (scene: THREE.Object3D) => THREE.Object3D[]): void {
    let shown = first;
    let fine: THREE.Object3D | null = null;
    let asked = false;
    this.fine.add({
      root: model.root,
      fine: false,
      ready: () => {
        if (!asked) void this.file(file).then((g) => (fine = g && withCabin(file, g.scene)));
        asked = true;
        return fine !== null;
      },
      show(on) {
        const worn = new Map<string, THREE.Material>();
        for (const part of [shown, ...model.wheels]) part.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (m?.name && !Array.isArray(m) && !worn.has(wornKey(o, m))) worn.set(wornKey(o, m), m);
        });
        const next = copyFor(on ? fine! : near, worn);
        next.getObjectByName('contact_shadow')?.removeFromParent(); // the first one stays on the ground
        const wheels = wheelsOf(next);
        shown.removeFromParent();
        model.body.add(next);
        model.body.children.unshift(model.body.children.pop()!);
        model.wheels.forEach((holder, i) => void (holder.clear(), wheels[i] && holder.add(wheels[i])));
        shown = next;
        this.fine = on;
        model.reshaped?.();
      },
    });
  }

  /** The shapes of a vehicle as in its files, near and far, not to be changed: for traffic, which draws many at once. */
  async vehicleLevels(id: string): Promise<{ near: THREE.Object3D; far: THREE.Object3D } | null> {
    const def = this.manifest.vehicles[id] ?? packOf(id);
    if (!def) return null;
    const far = isBody(bodyFile(def.file, 'far')) ? def.file : ownLevel(def.file, 'far') ?? def.far;
    if (!far) return null;
    const [near, plain] = await Promise.all([this.file(bodyFile(def.file, 'near')), this.file(bodyFile(far, 'far'))]);
    return near && plain ? { near: near.scene, far: plain.scene } : null;
  }

  /** The detail levels of a prop or tree that have a file, nearest first; empty = no usable file. */
  async propLevels(id: string): Promise<PropLevel[]> {
    const def = this.manifest.props[id];
    if (!def) return [];
    const wanted = [{ file: def.file, to: def.to ?? 90, shadow: true }, ...(def.levels ?? [])];
    const out: PropLevel[] = [];
    for (const w of wanted) {
      const gltf = await this.file(w.file);
      if (!gltf) break; // the shapes built in code take over from here
      const object = gltf.scene.clone(true);
      object.scale.setScalar(def.scale ?? 1);
      object.updateMatrixWorld(true);
      out.push({ object, to: w.to, shadow: w.shadow ?? true });
    }
    return out;
  }

  /** Until no file is on its way any more, of vehicles and of people; at most `limit` milliseconds. */
  async settled(limit: number): Promise<void> {
    const until = performance.now() + limit;
    for (let known = -1; ; ) {
      const files = [...this.files.values(), ...this.figures.filesAsked()];
      if (files.length === known) return;
      known = files.length;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.all(files), new Promise((r) => (timer = setTimeout(r, Math.max(0, until - performance.now()))))]);
      clearTimeout(timer);
      if (performance.now() >= until) return;
      await new Promise((r) => setTimeout(r)); // whoever waited for them asks for more, or builds
    }
  }

  private file(path: string): Promise<GLTF | null> {
    let p = this.files.get(path);
    if (!p) {
      p = this.loader.loadAsync(isBody(path) ? bodyUrl(path) : `${this.base}/${ownFile(path)}`).then((g) => (path.startsWith('vehicles/') || isBody(path) ? sharePictures(g) : g)).then((g) => refit(path, dressVehicle(path, withoutFile(g)))).catch((err: unknown) => {
        console.warn(`models: could not load ${path}, keeping the placeholder`, err);
        return null;
      });
      this.files.set(path, p);
    }
    return p;
  }
}
