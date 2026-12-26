// Beside the railway tracks (switch `trackside`): signals, kilometre boards, cable troughs, litter. Built by squares when the
// player comes near. The bushes and birches there stand among the world's plants (tiles/things.ts), the weeds among the
// town's (dressing/place-weeds.ts).
import * as THREE from 'three';
import type { Physics } from '../../player/physics';
import type { World } from '../world';
import { buildSquare } from './build';
import { tracksideMaterial } from './look';
import { squares, SQUARE, type Square } from './plan';

/** Metres from the edge of a square at which it comes, and at which it goes again. */
const COMES = 260;
const GOES = 320;

export class Trackside {
  readonly group = new THREE.Group();
  readonly squares: { q: Square; id: string; root: THREE.Group | null }[] = squares().map((q) => ({ q, id: `trackside ${q.x0} ${q.z0}`, root: null }));

  constructor(scene: THREE.Scene, private world: World, private physics: Physics, private anisotropy = 4) {
    this.group.name = 'trackside';
    scene.add(this.group);
  }

  update(eye: { x: number; z: number }): void {
    let built = false;
    for (const s of this.squares) {
      const { x0, z0 } = s.q;
      const away = Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x0 - SQUARE), Math.max(z0 - eye.z, 0, eye.z - z0 - SQUARE));
      if (s.root) {
        if (away > GOES) this.drop(s);
      } else if (!built && away < COMES && this.ready(s.q)) {
        this.raise(s);
        built = true;
      }
    }
  }

  /** Ground at all corners: a square may lie on two tiles. */
  private ready({ x0, z0 }: Square): boolean {
    return [0, 1].every((i) => [0, 1].every((j) => this.world.groundAt(x0 + 1 + i * (SQUARE - 2), z0 + 1 + j * (SQUARE - 2)) !== null));
  }

  private raise(s: (typeof this.squares)[number]): void {
    const { q } = s;
    const base = this.world.groundAt(q.x0 + SQUARE / 2, q.z0 + SQUARE / 2) ?? 40;
    const built = buildSquare(q, base, (x, z) => this.world.groundAt(x, z));
    const root = (s.root = new THREE.Group());
    root.name = s.id;
    root.position.set(q.x0, base, q.z0);
    for (const [g, shadow] of [[built.signs, 'both'], [built.low, 'receive']] as const) {
      if (!g) continue;
      const mesh = new THREE.Mesh(g, tracksideMaterial(this.world.night, this.anisotropy));
      mesh.userData.shadow = shadow;
      root.add(mesh);
    }
    root.updateMatrixWorld(true);
    this.group.add(root);
    this.physics.openTile(s.id);
    this.physics.addObjects(s.id, built.posts, []);
  }

  private drop(s: (typeof this.squares)[number]): void {
    this.group.remove(s.root!);
    s.root!.traverse((q) => (q as THREE.Mesh).geometry?.dispose());
    this.physics.discard(this.physics.detachTile(s.id));
    s.root = null;
  }
}
