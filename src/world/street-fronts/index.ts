// House fronts designed one by one for a street (switch `streetFronts`, docs/dev/street-fronts.md). Laid over the baked
// houses, which stay as they are; what the bake put on those walls is not drawn (houses.ts asks `covered`). The fronts
// of one stretch of a street are one mesh and are built while their tile is there.
import * as THREE from 'three';
import { allWords } from '../boulevard/make'; // first: the avenue's words have their places in the picture of letters
import { Form } from '../boulevard/form';
import { looks, word, type Looks } from '../boulevard/look';
import type { BoxCollision } from '../../core/types';
import type { Physics } from '../../player/physics';
import type { World } from '../world';
import { buildSkybridge, buildStreetFront, buildStreetThing } from './build';
import { FRONTS, signOf, SKYBRIDGES, THING_SIZE, type Front } from './plan';

allWords();
for (const f of FRONTS) {
  for (const b of f.ground.bays) if (b.name) word(signOf(b)!);
  if (f.oriel?.glass?.porch) word(signOf({ name: f.oriel.glass.porch })!);
  if (f.lettering) word(signOf({ name: f.lettering.text, real: f.lettering.real })!);
}

/** Fronts whose middles are within this length of a street are one mesh. */
const STRETCH = 130;
/** Metres at which a stretch is built. */
const NEAR = 600;

interface Block {
  fronts: Front[];
  bridges: typeof SKYBRIDGES;
  x: number;
  z: number;
  mesh: THREE.Mesh | null;
}

export class StreetFronts {
  private readonly blocks: Block[] = [];
  private readonly group = new THREE.Group();
  private readonly paint: Looks;
  private triangles = 0;

  constructor(scene: THREE.Scene, private readonly world: World, private readonly physics: Physics) {
    this.paint = looks(world.night);
    this.group.name = 'street fronts';
    const by = new Map<string, Front[]>();
    for (const f of FRONTS) {
      const p = f.frame.at(f.frame.long / 2);
      const key = `${Math.floor(p.x / STRETCH)}_${Math.floor(p.z / STRETCH)}`;
      (by.get(key) ?? by.set(key, []).get(key)!).push(f);
    }
    for (const fronts of by.values()) {
      const at = fronts.map((f) => f.frame.at(f.frame.long / 2));
      this.blocks.push({ fronts, x: at.reduce((n, p) => n + p.x, 0) / at.length, z: at.reduce((n, p) => n + p.z, 0) / at.length, bridges: [], mesh: null });
    }
    // a bridge goes with the stretch nearest to it
    for (const s of SKYBRIDGES) {
      const p = s.frame.at(s.frame.long / 2);
      this.blocks.reduce((a, b) => (Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a)).bridges.push(s);
    }
    // one point of the material, so that its shader is there from the start
    const none = new Form([0, -60, 0]);
    none.tri([0, -60, 0], [0.01, -60, 0], [0, -60, 0.01], { layer: 0, size: 1, colour: [0, 0, 0] });
    const sample = this.hang(none, [0, -60, 0]);
    sample.frustumCulled = false;
    this.group.add(sample);
    scene.add(this.group);
  }

  private hang(f: Form, at: readonly [number, number, number]): THREE.Mesh {
    const mesh = new THREE.Mesh(f.geometry(), this.paint.still);
    // throws shadows too: the baked wall behind has holes where its windows are not drawn
    mesh.userData.shadow = 'both';
    mesh.position.set(...at);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }

  private build(b: Block): void {
    const y = 40;
    const f = new Form([b.x, y, b.z]);
    const solids: BoxCollision[] = [];
    for (const front of b.fronts) {
      const { frame } = front;
      // the lowest of the pavement before it
      const base = Math.min(...[0.1, 0.5, 0.9].map((t) => {
        const p = frame.at(frame.long * t, 1.2);
        return this.world.standAt(p.x, p.z, 45) ?? 38;
      }));
      const mid = frame.at(frame.long / 2);
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(frame.u[0], 0, frame.u[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(frame.n[0], 0, frame.n[1])).setPosition(mid.x, base, mid.z);
      f.in(m, () => buildStreetFront(f, front));
      for (const [n, [kind, t, out]] of (front.things ?? []).entries()) {
        const p = frame.at(t, out);
        const foot = this.world.standAt(p.x, p.z, 45) ?? base;
        const turn = Math.atan2(-frame.u[1], frame.u[0]);
        f.in(new THREE.Matrix4().makeRotationY(turn).setPosition(p.x, foot, p.z), () => buildStreetThing(f, kind, n));
        const [hx, hz, h] = THING_SIZE[kind];
        solids.push({ x: p.x, z: p.z, y0: foot, y1: foot + h, hx, hz, rotation: turn });
      }
    }
    for (const s of b.bridges) {
      const { frame } = s;
      const mid = frame.at(frame.long / 2);
      const street = this.world.standAt(mid.x, mid.z, 45) ?? 36.5;
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(-frame.u[1], frame.u[0])).setPosition(mid.x, street + s.deck, mid.z);
      f.in(m, () => buildSkybridge(f, frame.long, s.half, s.high));
    }
    this.triangles += f.triangles;
    b.mesh = this.hang(f, [b.x, y, b.z]);
    b.mesh.name = 'street fronts';
    this.group.add(b.mesh);
    this.physics.addObstacles(this.solidName(b), solids);
  }

  private solidName(b: Block): string {
    return `street fronts ${b.fronts[0]!.id}`;
  }

  private drop(b: Block): void {
    this.triangles -= b.mesh!.geometry.getAttribute('position').count / 3;
    this.group.remove(b.mesh!);
    b.mesh!.geometry.dispose();
    b.mesh = null;
    this.physics.addObstacles(this.solidName(b), []);
  }

  /** Once per picture; builds at most one stretch. */
  update(eye: THREE.Vector3): void {
    for (const b of this.blocks) {
      const there = Math.hypot(eye.x - b.x, eye.z - b.z) < NEAR && b.fronts.every((f) => {
        const p = f.frame.at(f.frame.long / 2, 1.2);
        return this.world.isLoaded(p.x, p.z);
      });
      if (there && !b.mesh) return this.build(b);
      if (!there && b.mesh) this.drop(b);
    }
  }

  state(): { built: number; blocks: number; fronts: number; triangles: number } {
    return { built: this.blocks.filter((b) => b.mesh).length, blocks: this.blocks.length, fronts: FRONTS.length, triangles: this.triangles };
  }
}
