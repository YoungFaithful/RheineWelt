// What stands round the car, for its paint and glass to mirror: a small picture of the real scene in six directions, drawn
// one direction at a time and only while something changes, and faded from the last picture into the new one, so that house
// fronts, trees and the evening sky slide over the metal. Not on "low". Switch `carReflection`; read by paint.ts.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import { around } from './paint';

/** Points along one edge of each of the six pictures. */
const SIZE = 128;
/** A new round begins after so many metres, or so many seconds. */
const MOVED = 1.2;
const WAIT = 3;
/** One direction every so many pictures. */
const EVERY = 2;
/** Seconds one round takes to fade into the next, at least. */
const FADE = 0.3;
/** Metres one sees in it; the haze and the sky lie behind. */
const FAR = 140;
const HEIGHT = 1.15;

export class Surroundings {
  /** What it costs: directions drawn, drawing calls and milliseconds of the last one, bytes on the graphics card. */
  readonly stats = { drawn: 0, calls: 0, ms: 0, bytes: 0 };
  private rounds: THREE.WebGLCubeRenderTarget[] = [];
  private camera = new THREE.CubeCamera(0.3, FAR, null as unknown as THREE.WebGLCubeRenderTarget);
  /** Which target the next picture goes into; the other two are being shown. */
  private next = 2;
  private face = -1;
  private picture = 0;
  private since = Infinity;
  private at = new THREE.Vector3(Infinity, 0, 0);

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    this.camera.coordinateSystem = renderer.coordinateSystem;
    this.camera.updateCoordinateSystem();
  }

  static make(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Surroundings | null {
    return isOn('carReflection') ? new Surroundings(renderer, scene) : null;
  }

  private targets(): THREE.WebGLCubeRenderTarget[] {
    if (!this.rounds.length) {
      this.rounds = [0, 1, 2].map(() => new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }));
      this.stats.bytes = Math.round(3 * 6 * SIZE * SIZE * (8 * (4 / 3) + 4)); // colour with its smaller copies, and depth
    }
    return this.rounds;
  }

  /** After each picture, when everything stands where it was drawn. `hide`: the car itself, and whoever sits in it. */
  update(dt: number, on: boolean, at: { x: number; y: number; z: number }, hide: readonly (THREE.Object3D | null | undefined)[]): void {
    if (!on) {
      around.share.value = 0;
      this.face = -1;
      this.since = Infinity;
      return;
    }
    this.since += dt;
    around.blend.value = Math.min(1, around.blend.value + dt / FADE);
    const p = this.camera.position;
    if (this.face < 0) {
      const way = Math.hypot(at.x - this.at.x, at.y - this.at.y, at.z - this.at.z);
      const jumped = way > 60;
      if (!jumped && (around.blend.value < 1 || (way < MOVED && this.since < WAIT))) return;
      if (jumped) around.share.value = 0;
      this.at.set(at.x, at.y, at.z);
      p.set(at.x, at.y + HEIGHT, at.z);
      this.camera.updateMatrixWorld(true);
      this.since = 0;
      this.face = 0;
    }
    if (this.picture++ % EVERY && around.share.value > 0) return;
    // the very first round comes at once, later ones one direction at a time
    do this.draw(hide); while (around.share.value === 0 && this.face >= 0);
  }

  private draw(hide: readonly (THREE.Object3D | null | undefined)[]): void {
    const { renderer, scene, camera } = this;
    const target = this.targets()[this.next]!;
    const t0 = performance.now();
    const calls = renderer.info.render.calls;
    const shown = hide.filter((o): o is THREE.Object3D => !!o?.visible);
    for (const o of shown) o.visible = false;
    const was = { target: renderer.getRenderTarget(), shadows: renderer.shadowMap.autoUpdate, moves: scene.matrixWorldAutoUpdate };
    renderer.shadowMap.autoUpdate = false;
    scene.matrixWorldAutoUpdate = false;
    target.texture.generateMipmaps = this.face === 5;
    renderer.setRenderTarget(target, this.face);
    renderer.render(scene, camera.children[this.face] as THREE.PerspectiveCamera);
    renderer.setRenderTarget(was.target);
    renderer.shadowMap.autoUpdate = was.shadows;
    scene.matrixWorldAutoUpdate = was.moves;
    for (const o of shown) o.visible = true;
    this.stats.drawn++;
    this.stats.calls = renderer.info.render.calls - calls;
    this.stats.ms = performance.now() - t0;
    if (++this.face < 6) return;
    this.face = -1;
    const [a, b] = [(this.next + 1) % 3, (this.next + 2) % 3]; // a: the older of the two shown
    const first = around.share.value === 0;
    around.from.value = (first ? target : this.rounds[b]!).texture;
    around.to.value = target.texture;
    around.blend.value = 0;
    around.at.value.copy(camera.position);
    around.share.value = 1;
    this.next = a;
  }

  dispose(): void {
    for (const t of this.rounds) t.dispose();
    this.rounds = [];
    around.share.value = 0;
  }
}
