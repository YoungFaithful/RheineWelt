// One person from the people pack. It has two bodies, a detailed one near the camera and a simple
// one farther away, each with its own joints; only the one that shows is moved. What the person
// does (which clip, how far into it) is kept here, so a change of body does not show.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GroundAt, Vec3 } from '../core/types';
import { gaitFor, gaitRate, headTurn, wrapAngle, type Gait, type NaturalSpeeds } from './gait';
import type { Clip, ClipSet, FigureInfo, FigureLibrary } from './library';
import type { SoftShadows } from './soft-shadows';

export type Level = 'near' | 'far';

const FADE = 0.25;
/** The men's sprint starts on the other foot than their walk and run (measured on the clips). */
const footOffset = (file: string, gait: string): number => (file === 'clips_m.glb' && gait === 'sprint' ? 0.5 : 0);
/** Of the head's turn the neck takes this share. */
const NECK_SHARE = 0.4;
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const chain = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const nod = new THREE.Quaternion();
const spot = new THREE.Vector3();

/** Joints of one body and what plays on them. */
class Body {
  readonly root: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  readonly meshes: THREE.SkinnedMesh[] = [];
  readonly gear: THREE.Object3D[] = [];
  readonly feet: THREE.Object3D[] = [];
  private neck: THREE.Object3D | null;
  private head: THREE.Object3D | null;
  private neckWas = new THREE.Quaternion();
  private headWas = new THREE.Quaternion();
  private turned = false;
  /** Joints as the clips left them, while a pose lies over them. */
  private joints: { o: THREE.Object3D; q: THREE.Quaternion; p: THREE.Vector3 }[] = [];
  private covered = false;
  private dry: THREE.Material[] = [];
  private actions = new Map<string, THREE.AnimationAction>();
  private now: THREE.AnimationAction | null = null;

  constructor(
    library: FigureLibrary,
    file: string,
    scene: THREE.Object3D,
    readonly level: Level,
    variant: number,
    size: number,
  ) {
    this.root = cloneSkinned(scene);
    this.root.scale.multiplyScalar(size);
    this.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      const was = m.material as THREE.MeshStandardMaterial;
      m.material = library.material(file, was, variant);
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5); // any pose, arms stretched or lying down
      this.meshes.push(m);
      if (was.name === 'gear') this.gear.push(m);
    });
    this.neck = this.root.getObjectByName('Neck') ?? null;
    this.head = this.root.getObjectByName('Head') ?? null;
    for (const n of ['L_Foot', 'R_Foot']) {
      const o = this.root.getObjectByName(n);
      if (o) this.feet.push(o);
    }
    this.mixer = new THREE.AnimationMixer(this.root);
  }

  /** Soaked clothes, or dry ones again. */
  soak(library: FigureLibrary, wet: boolean): void {
    for (const [i, m] of this.meshes.entries()) {
      this.dry[i] ??= m.material as THREE.Material;
      m.material = wet ? library.soaked(this.dry[i]) : this.dry[i];
    }
  }

  /** Call before a pose is laid over the clips' own … */
  cover(): void {
    if (!this.joints.length) this.root.traverse((o) => (o as THREE.Bone).isBone && this.joints.push({ o, q: new THREE.Quaternion(), p: new THREE.Vector3() }));
    for (const j of this.joints) j.q.copy(j.o.quaternion), j.p.copy(j.o.position);
    this.covered = true;
  }

  /** … and this before the clips move on: the mixer writes only joints whose own value changes. */
  uncover(): void {
    if (this.covered) for (const j of this.joints) j.o.quaternion.copy(j.q), j.o.position.copy(j.p);
    this.covered = false;
  }

  play(clip: Clip, time: number, rate: number, fade: number): void {
    this.uncover();
    let a = this.actions.get(clip.info.name);
    if (!a) {
      a = this.mixer.clipAction(this.level === 'near' ? clip.near : clip.far);
      if (!clip.info.loop) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions.set(clip.info.name, a);
    }
    const from = this.now;
    if (from !== a || fade === 0) {
      a.reset().setEffectiveWeight(1).play();
      if (from && from !== a) {
        if (fade > 0) from.crossFadeTo(a, fade, false);
        else from.stop();
      }
      this.now = a;
    } else if (!clip.info.loop) a.reset().play();
    a.time = clip.info.loop ? time % clip.info.seconds : Math.min(time, clip.info.seconds - 1e-3);
    a.timeScale = rate;
  }

  setRate(rate: number): void {
    if (this.now) this.now.timeScale = rate;
  }

  /** The pose after `dt` more seconds, with the head turned by `yaw` and `pitch`. */
  pose(dt: number, yaw: number, pitch: number): void {
    // The mixer writes a joint only when its own value changes: take the head's turn out again first.
    if (this.turned) {
      this.neck!.quaternion.copy(this.neckWas);
      this.head!.quaternion.copy(this.headWas);
      this.turned = false;
    }
    this.mixer.update(dt);
    if (!this.neck || !this.head || (Math.abs(yaw) < 0.005 && Math.abs(pitch) < 0.005)) return;
    this.neckWas.copy(this.neck.quaternion);
    this.headWas.copy(this.head.quaternion);
    this.turned = true;
    this.turnJoint(this.neck, yaw * NECK_SHARE, pitch * NECK_SHARE);
    this.turnJoint(this.head, yaw * (1 - NECK_SHARE), pitch * (1 - NECK_SHARE));
  }

  /** Turns a joint about the figure's upright and sideways axes, whatever way the joint's own axes point. */
  private turnJoint(joint: THREE.Object3D, yaw: number, pitch: number): void {
    chain.identity();
    for (let p = joint.parent; p && p !== this.root; p = p.parent) chain.premultiply(p.quaternion);
    turn.setFromAxisAngle(UP, yaw).multiply(nod.setFromAxisAngle(RIGHT, pitch));
    turn.multiply(chain);
    joint.quaternion.premultiply(chain.invert().multiply(turn));
  }
}

export class Figure {
  /** Put this into the scene; origin at the feet, facing −z. */
  readonly root = new THREE.Group();
  natural: NaturalSpeeds;
  height: number;
  info: FigureInfo;
  /** Who it is to become once the files are there (`become`). */
  private next: FigureInfo;
  /** Set before each picture by the library. */
  distance = Infinity;
  inPicture = false;
  /** Just appeared: its pose is still the one from before. */
  fresh = false;
  /** Farther from the camera than this it is not drawn. */
  reach = 300;
  /** Soles are off the ground (jump) or it sits in a car: no shadow under the feet. */
  lifted = false;
  gait: Gait = 'idle';
  /** Lays a pose over what the clips play (on a saddle, at the oars). Runs each time the joints were moved. */
  over: (() => void) | null = null;

  private bodies: Partial<Record<Level, Body>> = {};
  private asked = new Set<Level>();
  private clips: ClipSet | null = null;
  /** Its movements and simple body have not been answered yet, by a file or by "there is none". */
  private coming = true;
  private shownBody: Body | null = null;
  /** What it does: the clip, seconds into it, and how fast it plays. */
  private act = 'idle';
  private time = Math.random() * 5;
  private rate = 1;
  private after: (() => void) | null = null;
  private owed = 0;
  private yaw = 0;
  private pitch = 0;
  private wantYaw = 0;
  private wantPitch = 0;
  private turning: { from: number; by: number } | null = null;
  private noGear = false;
  private wet = false;

  constructor(
    private library: FigureLibrary,
    info: FigureInfo,
    private variant: number,
    readonly size: number,
  ) {
    this.info = this.next = info;
    this.height = info.heightMetres * size;
    this.natural = library.naturalSpeeds(info, size);
    this.load();
  }

  /** Asks for the movements and the simple body of who it is now. */
  private load(): void {
    const { library, info } = this;
    this.root.name = `person ${info.id}`;
    const mine = (): boolean => this.info === info;
    const clips = library.clips(info).then((c) => mine() && (this.clips = c));
    this.ask('far');
    void Promise.all([clips, library.file(info.lod.far.file)]).then(() => mine() && (this.coming = false));
  }

  /** Another person from now on, in the same place and in the middle of the same movement. Who is in the picture stays until the new body is there. */
  become(id: string): void {
    const to = this.library.list().find((f) => f.id === id);
    if (!to || to === this.next) return;
    this.next = to;
    const change = (): void => {
      if (this.next !== to || this.info === to) return;
      this.show(null);
      this.letGo();
      this.bodies = {};
      this.asked.clear();
      this.clips = null;
      this.coming = true;
      this.info = to;
      this.height = to.heightMetres * this.size;
      this.natural = this.library.naturalSpeeds(to, this.size);
      this.load();
    };
    if (!this.shownBody) return change();
    void Promise.all([this.library.clips(to), this.library.file(to.lod[this.shownBody.level].file)]).then(change);
  }

  /** Everything needed to show and move it is there. */
  get ready(): boolean {
    return !!this.clips?.size && !!(this.bodies.near ?? this.bodies.far);
  }

  /** Not ready, but still may be: false for good once its files turn out to be missing. */
  get waiting(): boolean {
    return this.coming && !this.ready;
  }

  get level(): Level | null {
    return this.shownBody?.level ?? null;
  }

  /** A joint of the body in the picture, for what somebody has put on. */
  joint(name: string): THREE.Object3D | null {
    return this.shownBody?.root.getObjectByName(name) ?? null;
  }

  /** The clip and how far into it (0..1), for tests. */
  get playing(): { clip: string; phase: number; rate: number } {
    const s = this.clips?.get(this.act)?.info.seconds ?? 1;
    return { clip: this.act, phase: (this.time / s) % 1, rate: this.rate };
  }

  get headYaw(): number {
    return this.yaw;
  }

  get isTurning(): boolean {
    return this.turning !== null;
  }

  has(clip: string): boolean {
    return this.clips?.has(clip) ?? false;
  }

  private ask(level: Level): void {
    if (this.asked.has(level)) return;
    this.asked.add(level);
    const { info } = this;
    const { file } = info.lod[level];
    void this.library.file(file).then((g) => {
      if (!g || this.info !== info) return;
      this.bodies[level] = new Body(this.library, file, g.scene, level, this.variant, this.size);
      if (this.wet) this.bodies[level]!.soak(this.library, true);
      if (level === 'near') this.library.arrived(file);
    });
  }

  /** Its detailed body goes; it is asked for again when somebody comes close. */
  forgetNear(): void {
    const near = this.bodies.near;
    this.asked.delete('near');
    if (!near) return;
    if (this.shownBody === near) this.show(null);
    near.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    delete this.bodies.near;
  }

  /** In the scene, and nobody has hidden it. */
  shown(): boolean {
    let o: THREE.Object3D | null = this.root;
    while (o) {
      if (!o.visible) return false;
      if ((o as THREE.Scene).isScene) return true;
      o = o.parent;
    }
    return false;
  }

  /** Frees what is this figure's own on the graphics card (each skeleton has a small picture there). */
  letGo(): void {
    for (const b of Object.values(this.bodies)) b?.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
  }

  /** Which body is in the scene; null = none (out of sight). */
  show(level: Level | null): void {
    this.fresh = false;
    if (level === 'near' && !this.library.mayBeNear(this.info.lod.near.file, this.distance)) level = 'far';
    if (level) this.ask(level);
    const body = level && this.clips ? (this.bodies[level] ?? this.bodies.near ?? this.bodies.far ?? null) : null;
    if (body === this.shownBody) return;
    this.shownBody?.root.removeFromParent();
    this.shownBody = body;
    if (!body) return;
    this.root.add(body.root);
    this.owed = 0;
    const clip = this.clips!.get(this.act);
    if (clip) body.play(clip, this.time, this.rate, 0);
    for (const g of body.gear) g.visible = !this.noGear;
    this.fresh = true;
  }

  /** Plays a clip from its start (or `at` seconds); `then` is called when a clip that does not repeat has ended. */
  play(name: string, o: { rate?: number; fade?: number; at?: number; then?: () => void } = {}): void {
    this.after = o.then ?? null;
    this.act = name;
    this.time = o.at ?? 0;
    this.rate = o.rate ?? 1;
    const clip = this.clips?.get(name);
    if (clip && this.shownBody) {
      this.settle();
      this.shownBody.play(clip, this.time, this.rate, o.fade ?? FADE);
    }
  }

  /** Gives the body the time it still owes, so that a new clip starts from the right moment. */
  private settle(): void {
    if (this.owed <= 0 || !this.shownBody) return;
    this.shownBody.uncover();
    this.shownBody.mixer.update(this.owed);
    this.owed = 0;
  }

  /** Stands, walks or runs at this speed over ground; the legs keep to it exactly. */
  move(speed: number): void {
    const gait = gaitFor(speed, this.gait, this.natural);
    const rate = gaitRate(speed, gait, this.natural);
    const known = this.act === 'idle' || this.act === 'walk' || this.act === 'run' || this.act === 'sprint';
    if (gait !== this.gait || this.act !== gait) {
      // the new gait takes over at the same moment of the step
      const s = this.clips?.get(this.act)?.info.seconds ?? 1;
      const file = this.info.clips;
      const share = known && this.gait !== 'idle' && gait !== 'idle' ? (this.time / s + footOffset(file, gait) + footOffset(file, this.gait)) % 1 : 0;
      this.gait = gait;
      this.play(gait, { rate, at: gait === 'idle' ? Math.random() * 4 : share * (this.clips?.get(gait)?.info.seconds ?? 1) });
    } else if (rate !== this.rate) {
      this.settle();
      this.rate = rate;
      this.shownBody?.setRate(rate);
    }
  }

  /** Turns the whole figure to a heading with steps on the spot. */
  turnTo(heading: number): void {
    const by = wrapAngle(heading - this.root.rotation.y);
    if (this.turning || Math.abs(by) < 0.35) return;
    const name = by > 0 ? 'turn_left' : 'turn_right';
    if (!this.has(name)) {
      this.root.rotation.y = heading;
      return;
    }
    this.turning = { from: this.root.rotation.y, by };
    this.play(name, { rate: Math.min(1.6, Math.max(0.8, 1.57 / Math.abs(by))) , then: () => {
      this.root.rotation.y = this.turning!.from + this.turning!.by;
      this.turning = null;
      this.gait = 'idle';
      this.play('idle');
    } });
  }

  /** The head follows a point in the world, `up` metres above it (null: looks ahead again). Call every frame while it matters. */
  lookAt(target: Vec3 | null, up = 0): void {
    if (!target) {
      this.wantYaw = this.wantPitch = 0;
      return;
    }
    const p = this.root.position;
    const t = headTurn(target.x - p.x, target.y + up - (p.y + this.height * 0.92), target.z - p.z, this.root.rotation.y);
    this.wantYaw = t.yaw;
    this.wantPitch = t.pitch;
  }

  /** Water has got him: his clothes are dark until he is dry again. */
  soak(wet: boolean): void {
    if (wet === this.wet) return;
    this.wet = wet;
    for (const b of Object.values(this.bodies)) b?.soak(this.library, wet);
  }

  get isWet(): boolean {
    return this.wet;
  }

  /** Backpacks and bags off while it sits in a car. */
  setGear(on: boolean): void {
    if (this.noGear === !on) return;
    this.noGear = !on;
    for (const g of this.shownBody?.gear ?? []) g.visible = on;
  }

  /** Lets time pass. The joints move only when the figure is drawn (`pose`). */
  update(dt: number): void {
    const info = this.clips?.get(this.act)?.info;
    this.time += dt * this.rate;
    this.owed += dt;
    const k = 1 - Math.exp(-dt * 5);
    this.yaw += (this.wantYaw - this.yaw) * k;
    this.pitch += (this.wantPitch - this.pitch) * k;
    if (!info) return;
    if (this.turning && info.turn) {
      const s = Math.max(0, Math.min(1, (this.time - info.turn.from) / (info.turn.to - info.turn.from)));
      this.root.rotation.y = this.turning.from + this.turning.by * s * s * (3 - 2 * s);
    }
    if (info.loop) this.time %= info.seconds;
    else if (this.time >= info.seconds - 0.05 && this.after) {
      const then = this.after;
      this.after = null;
      then();
    }
  }

  /** Moves the joints of the body in the picture. Called by the library. */
  pose(): void {
    if (!this.shownBody) return;
    this.shownBody.uncover();
    this.shownBody.pose(this.owed, this.yaw, this.pitch);
    this.owed = 0;
    if (!this.over) return;
    this.shownBody.cover();
    this.over();
  }

  castShadow(shadows: SoftShadows, groundAt: GroundAt | null): void {
    if (this.lifted || !this.shownBody) return;
    const p = this.root.position;
    shadows.add(p.x, p.y, p.z, 0.62 * this.size, 0.5, groundAt);
    if (this.distance > 14) return;
    // the tighter dark under each sole goes when the foot is lifted
    for (const foot of this.shownBody.feet) {
      foot.getWorldPosition(spot);
      const lift = spot.y - p.y - 0.1 * this.size;
      if (lift < 0.12) shadows.add(spot.x, p.y, spot.z, 0.21 * this.size, 0.65 * (1 - Math.max(0, lift) / 0.12), groundAt);
    }
  }
}
