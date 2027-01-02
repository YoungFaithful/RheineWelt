// Stones with a picture set flush into a pavement (switch `pavementStones`): one mesh and one plain material for a row, there
// only while somebody is near. Nothing solid: they lie in the ground.
import * as THREE from 'three';
import GOERRES from '@region/content/pavement-stones/goerres.json';
import { dataUrl } from '../../core/base';
import { still } from '../meshes';
import type { World } from '../world';
import { corners, type StoneRow } from './plan';

/** Metres at which they come and go. */
const COMES = 90;
const GOES = 110;
/** Above the ground, which here is drawn exactly where it is walked on. */
const LIFT = 0.012;

export class PavementStones {
  private mesh: THREE.Mesh | null = null;
  private material: THREE.MeshStandardMaterial | null = null;
  private readonly row: StoneRow = GOERRES;
  private readonly middle = this.row.stones[this.row.stones.length >> 1]!;

  constructor(private readonly scene: THREE.Scene, private readonly world: World, private readonly anisotropy: number) {}

  /** Once per picture. */
  update(eye: { x: number; z: number }): void {
    const away = Math.hypot(eye.x - this.middle.x, eye.z - this.middle.z);
    if (this.mesh) {
      if (away < GOES) return;
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    } else if (away < COMES && this.world.isLoaded(this.middle.x, this.middle.z)) {
      this.mesh = still(new THREE.Mesh(this.lay(), this.look()), 'pavement stones', 'receive');
      this.mesh.position.set(this.middle.x, 0, this.middle.z);
      this.mesh.updateMatrix();
      this.scene.add(this.mesh);
    }
  }

  private look(): THREE.Material {
    if (this.material) return this.material;
    const map = new THREE.TextureLoader().load(dataUrl(`/textures/pavement-stones/${this.row.picture}`));
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.anisotropy;
    return (this.material = new THREE.MeshStandardMaterial({ name: 'pavement stones', map, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  }

  private lay(): THREE.BufferGeometry {
    const points = corners(this.row);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((p) => [p.x - this.middle.x, (this.world.standAt(p.x, p.z) ?? 0) + LIFT, p.z - this.middle.z]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap((p) => [p.u, p.v]), 2));
    g.setIndex(this.row.stones.flatMap((_, i) => [0, 2, 1, 0, 3, 2].map((k) => 4 * i + k)));
    g.computeVertexNormals();
    return g;
  }

  /** For tests. */
  state(): { stones: number; laid: boolean } {
    return { stones: this.row.stones.length, laid: this.mesh !== null };
  }
}
