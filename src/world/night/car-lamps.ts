// Lamps of vehicles that are not the player's: glows on the lamps and light on the road in front.
import * as THREE from 'three';
import { RoadBeams } from './beams';
import { lampPoints } from './glow';
import { lampSpots, type LampSpots } from './lamp-spots';
import { dark, lampOn, seedOf } from './dark';

/** Whether it is dark enough for lamps, for whoever needs a yes or no; each lamp's own moment is `lampOn` (dark.ts). */
export const lampsOn = {
  get value(): boolean {
    return dark.value > 0.25;
  },
  /** For tests. */
  set value(on: boolean) {
    dark.value = dark.open = on ? 1 : 0;
  },
};

/** Glows are seen from this far, light on the road from here. */
const FAR = 260;
const ROAD = 130;

export class CarLamps {
  readonly group = new THREE.Group();
  private points;
  private beams: RoadBeams;
  private p = new THREE.Vector3();
  private known = new WeakMap<THREE.Object3D, { spots: LampSpots | null; wait: number; seed: number }>();
  private met = 0;

  constructor(scene: THREE.Object3D, most: number) {
    this.points = lampPoints(most * 4, 0.55);
    this.beams = new RoadBeams(most);
    this.group.name = 'lamps of vehicles';
    this.group.add(this.points.root, this.beams.mesh);
    scene.add(this.group);
  }

  begin(): void {
    this.points.begin();
    this.beams.begin();
  }

  add(at: THREE.Matrix4, spots: LampSpots | null, braking: boolean, eye: { x: number; z: number }, power = 1, seed = 0.5): void {
    const night = lampOn(seed);
    if (night === 0 && !braking) return;
    const e = at.elements;
    const [dx, dz] = [eye.x - e[12]!, eye.z - e[14]!];
    const away = Math.hypot(dx, dz);
    if (away > FAR || !spots) return;
    if (night > 0 && spots.front.length && away < ROAD) this.beams.add(at, spots.front[0]!.z, night);
    // white for who looks at its face, red from behind; +z of the matrix is its back
    if (dx * e[8]! + dz * e[10]! < 0) {
      const w = 1.5 * power * night;
      if (night > 0) for (const s of spots.front) this.points.add(this.p.copy(s).applyMatrix4(at), w, w * 0.93, w * 0.78);
    } else {
      const r = (braking ? 0.22 + 0.88 * night : 0.4 * night) * power;
      for (const s of spots.rear) this.points.add(this.p.copy(s).applyMatrix4(at), r, r * 0.04, r * 0.03);
    }
  }

  /** For a vehicle with a scene object of its own (child of the scene). */
  addObject(root: THREE.Object3D, braking: boolean, eye: { x: number; z: number }): void {
    if (dark.value === 0 && !braking) return;
    root.updateMatrixWorld();
    let k = this.known.get(root);
    if (!k) this.known.set(root, (k = { spots: null, wait: 0, seed: seedOf(++this.met) }));
    // its file may still be on its way
    if (!k.spots && --k.wait < 0) {
      k.wait = 30;
      k.spots = lampSpots(root, root.matrixWorld.clone().invert());
    }
    this.add(root.matrixWorld, k.spots, braking, eye, 1, k.seed);
  }

  end(): void {
    this.points.end();
    this.beams.end();
  }
}
