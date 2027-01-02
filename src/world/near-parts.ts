// Things made in code that stand at one place each: built when somebody comes near and the ground they stand on is there,
// one per picture at most, and taken away again far off. All wear the one material they are given.
import * as THREE from 'three';
import type { BoxCollision } from '../core/types';
import type { Physics } from '../player/physics';
import { Form } from './boulevard/form';
import type { World } from './world';

type XZ = readonly [number, number];
export interface NearPart {
  name: string;
  at: XZ;
  /** Places whose ground it stands on. */
  needs: readonly XZ[];
  /** Draws it and returns what of it is solid. */
  build(f: Form): BoxCollision[];
  /** Instead of the one all wear, and instead of a shadow for everybody: panes. */
  material?: THREE.Material;
  shadow?: 'none';
}

export class NearParts {
  private readonly group = new THREE.Group();
  private readonly parts: (NearPart & { mesh: THREE.Mesh | null })[];

  /** `near`: metres at which a part is built. */
  constructor(private readonly name: string, scene: THREE.Scene, private readonly world: World, private readonly physics: Physics, private readonly material: THREE.Material, parts: readonly NearPart[], private readonly near = 700) {
    this.parts = parts.map((p) => ({ ...p, mesh: null }));
    this.group.name = name;
    scene.add(this.group);
  }

  /** Once per picture. */
  update(eye: THREE.Vector3): void {
    for (const p of this.parts) {
      const there = Math.hypot(eye.x - p.at[0], eye.z - p.at[1]) < this.near && p.needs.every(([x, z]) => this.world.isLoaded(x, z));
      if (there && !p.mesh) {
        const o = [p.at[0], 36, p.at[1]] as const;
        const f = new Form(o);
        const solids = p.build(f);
        const mesh = (p.mesh = new THREE.Mesh(f.geometry(), p.material ?? this.material));
        mesh.name = `${this.name} ${p.name}`;
        mesh.userData.shadow = p.shadow ?? 'both';
        mesh.position.set(...o);
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        this.group.add(mesh);
        this.physics.addObstacles(mesh.name, solids);
        return;
      }
      if (!there && p.mesh) {
        this.group.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.physics.addObstacles(p.mesh.name, []);
        p.mesh = null;
      }
    }
  }

  state(): { parts: { name: string; built: boolean; triangles: number }[] } {
    return { parts: this.parts.map((p) => ({ name: p.name, built: !!p.mesh, triangles: p.mesh ? p.mesh.geometry.getAttribute('position').count / 3 : 0 })) };
  }
}
