// A rock concert in the arena (switch `concert`). The hall from the inside is a part of its own at the arena's place in
// the world, inside the closed landmark model: that model and the baked world stay as they are.
//
// No sound yet. Music and the noise of the crowd plug in at two places: `clock` gives the beat that everything follows
// (set it to the position in the song once there is one), and `listen` tells how near the listener is to stage and crowd.
import * as THREE from 'three';
import hall from '@region/content/concert/hall.json';
import { fireLight } from '../../../world/night/fire-light';
import { NIGHT_EXPOSURE, dark } from '../../../world/night/dark';
import type { FigureLibrary } from '../../../people/library';
import { Band } from './band';
import { Crowd } from './crowd';
import { hallGeometry } from './hall';
import type { Paints } from './paints';
import { STAGE } from './plan';
import { sheet } from './cloth-art';
import { backdrop, header, pictures, texture } from './screens';
import { Show } from './show';
import { BACKDROP, HEADER, SCREENS, stageGeometry } from './stage';

/** Beats a second: fast punk rock. */
const PACE = 168 / 60;
/** Light on the band: strength of the one warm light of night/fire-light.ts, and where it hangs. */
const BAND_LIGHT = { at: [2, 9, -34] as const, strength: 16 };

export class Concert {
  readonly group = new THREE.Group();
  /** The band plays; off before the first song and after the last. */
  live = true;
  private lived = true;
  /** Beats since the first song began. Music sets its own clock here. */
  clock: (() => number) | null = null;
  /** Called with every picture while it runs: metres to the stage, and whether the listener is inside. For the sound. */
  listen: ((metres: number) => void) | null = null;
  ready: Promise<void>;
  private time = 0;
  /** Tests and pictures: the clock stands still. */
  private held = false;
  private on = false;
  private crowd: Crowd;
  private band: Band;
  private show: Show;
  private screens: THREE.Mesh[] = [];
  private pictures: THREE.Texture[] = [];
  private cloths: THREE.Mesh[] = [];
  private printed: THREE.MeshBasicMaterial;
  private flat: THREE.MeshBasicMaterial;
  private guests: THREE.MeshBasicMaterial;
  private inverse = new THREE.Matrix4();
  private eye = new THREE.Vector3();
  private to = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private back = new THREE.Quaternion();

  constructor(scene: THREE.Scene, private library: FigureLibrary, paints: Paints) {
    const g = this.group;
    g.name = 'concert';
    g.position.set(hall.place.x, hall.place.floor, hall.place.z);
    g.rotation.y = -(hall.place.stageBearing * Math.PI) / 180;
    g.updateMatrixWorld(true);
    this.inverse.copy(g.matrixWorld).invert();
    this.back.copy(g.quaternion).invert();

    // light is in the colours: one material for all that stands, one for the guests, one for pictures
    const { printed } = paints;
    this.flat = paints.flat;
    this.guests = paints.guests;
    const still = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.userData.shadow = 'none';
      g.add(mesh);
      return mesh;
    };
    still(hallGeometry(), this.flat, 'concert hall');
    still(stageGeometry(), this.flat, 'concert stage');
    const picture = (w: number, h: number, at: [number, number, number]): THREE.Mesh => {
      const mesh = still(new THREE.PlaneGeometry(w, h), printed(), 'concert picture');
      mesh.geometry.deleteAttribute('normal'); // with it, it would be another shader than the one drawn at the start (paints.ts)
      mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(12).fill(1), 3));
      mesh.position.set(...at);
      return mesh;
    };
    this.printed = printed();
    const cloth = picture(BACKDROP.half * 2, BACKDROP.high * 2, [0, BACKDROP.y, BACKDROP.z]);
    const over = picture(HEADER.half * 2, HEADER.high * 2, [0, HEADER.y, HEADER.z]);
    this.cloths = [cloth, over];
    this.screens = SCREENS.map((s) => picture(s.half * 2, s.high * 2, [s.x, s.y, s.z]));

    this.crowd = new Crowd(this.guests, hall.seed, library);
    this.show = new Show(this.printed, paints.glow, this.crowd.guests, this.crowd.bearers, hall.seed);
    this.band = new Band(this.flat, library);
    g.add(this.crowd.group, this.show.group, this.band.group);
    this.band.place(scene, g.matrixWorld, g.rotation.y);
    scene.add(g);
    this.ready = Promise.all([
      this.crowd.ready,
      backdrop().then((t) => this.print(cloth, t)),
      header().then((t) => {
        over.visible = t !== null;
        this.show.wall = t === null;
        if (t) this.print(over, t);
      }),
      sheet().then((c) => {
        const t = texture(c);
        t.flipY = false; // its places count from the top (cloth-art.ts)
        this.printed.map = t;
      }),
      pictures(library).then((list) => (this.pictures = list)),
    ]).then(() => undefined);
    this.setOn(false);
  }

  private print(mesh: THREE.Mesh, t: THREE.Texture): void {
    (mesh.material as THREE.MeshBasicMaterial).map = t;
  }

  /** What stands in the scene by itself. */
  get roots(): THREE.Object3D[] {
    return [this.group, ...this.band.figures.map((f) => f.figure.root)];
  }

  setOn(on: boolean): void {
    const was = this.on;
    this.on = on;
    this.group.visible = on;
    this.band.show(on && this.live);
    if (!on && !was) return; // the one fire light may be somebody else's
    const [x, y, z] = BAND_LIGHT.at;
    const p = new THREE.Vector3(x, y, z).applyMatrix4(this.group.matrixWorld);
    fireLight.set(p.x, p.y, p.z, on && this.live ? BAND_LIGHT.strength : 0);
  }

  /** Only for photographs, never in play: real figures all over the floor, staff, cases, cables, confetti (photo.ts). */
  async dress(): Promise<void> {
    const { Dressing } = await import('./photo');
    const d = await Dressing.make(this.library, this.crowd, this.flat, this.guests, hall.seed);
    this.group.add(d.group);
    this.crowd.floor = false;
    this.show.more = (g, view) => d.shine(g, view);
  }

  get running(): boolean {
    return this.on;
  }

  get beat(): number {
    return this.clock?.() ?? this.time * PACE;
  }

  /** Tests and pictures: the show at this second; `hold` stops it there, so that every picture of it is the same. */
  seek(seconds: number, hold = false): void {
    this.time = seconds;
    this.held = hold;
    if (hold) this.band.still();
  }

  /** Once per picture. `me`: the player's feet in the hall's frame, if he is there. */
  update(dt: number, camera: THREE.PerspectiveCamera, me: readonly [number, number, number] | null = null): void {
    if (!this.on) return;
    if (this.live !== this.lived) {
      this.lived = this.live;
      this.setOn(true);
    }
    if (this.held) dt = 0;
    this.time += dt;
    const { beat } = this;
    camera.updateMatrixWorld();
    this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverse);
    this.turn.copy(camera.quaternion).premultiply(this.back);
    this.to.set(0, 0, -1).applyQuaternion(this.turn);
    // the picture is exposed longer at night; the hall looks the same at any time
    const open = NIGHT_EXPOSURE / (1 + (NIGHT_EXPOSURE - 1) * dark.open);
    this.flat.color.setScalar(open);
    this.printed.color.setScalar(open);
    for (const c of this.cloths) (c.material as THREE.MeshBasicMaterial).color.setScalar(open * 0.72);
    const pulse = 0.92 + 0.16 * Math.max(0, 1 - ((beat % 2) + 2) % 2);
    this.guests.color.setRGB(open * pulse, open * (0.97 + 0.06 * Math.sin(beat / 5)), open);
    const picture = this.pictures.length ? this.pictures[Math.floor(beat / 4) % this.pictures.length]! : null;
    for (const s of this.screens) {
      const m = s.material as THREE.MeshBasicMaterial;
      if (picture) m.map = picture;
      m.color.setScalar(this.live ? open * 1.5 : 0);
    }
    this.crowd.update(camera, this.eye, this.to, this.group.matrixWorld, beat, this.live, me);
    this.show.update(this.time, beat, this.eye, this.turn, this.live);
    this.band.update(dt, beat);
    this.listen?.(this.eye.distanceTo(this.to.set(0, 0, STAGE.front)));
  }

  /** From the hall's frame into the world. */
  world(x: number, y: number, z: number): [number, number, number] {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(this.group.matrixWorld);
    return [p.x, p.y, p.z];
  }

  state(): Record<string, unknown> {
    return { on: this.on, beat: this.beat, ...this.crowd.stats, band: this.band.figures.length, pictures: this.pictures.length };
  }
}
