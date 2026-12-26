// Christmas markets (switch `xmas`). A market is built when the player comes near and thrown away when
// he leaves: far away it costs one distance per picture. Where the world has no ground it does not appear.
import * as THREE from 'three';
import type { Physics } from '../../player/physics';
import { lampLightMaterial } from '../dressing/materials';
import { LAYER_DETAIL, LAYER_SHADOW_FAR } from '../look';
import { geometryOf } from '../meshes';
import { seedOf } from '../night/dark';
import { lampHeads, onlyWhenDark } from '../night/glow';
import type { World } from '../world';
import { buildMarket, type Built } from './build';
import { marketMaterial } from './look';
import { extent, MARKETS, marketsOpen, parts, solids, tables, type MarketPlace } from './plan';

/** Metres from the edge of a market at which it comes, and at which it goes again. */
const COMES = 220;
const GOES = 270;
/** Rounds a second of the carousel. */
const TURNS = 0.09;
const CASTER = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

interface Standing {
  root: THREE.Group;
  body: THREE.Mesh;
  rotor: THREE.Mesh | null;
  /** Only in the dark. */
  lights: THREE.Object3D[];
  tables: Map<string, Built['tables'][number]>;
  origin: { x: number; y: number; z: number };
  /** Points and normals as built, for the tables that fall. */
  rest: { p: Float32Array; n: Int8Array };
}

export class Markets {
  readonly group = new THREE.Group();
  private list = MARKETS.map((place) => this.entry(place, marketsOpen));
  private light: THREE.Material;
  private m = new THREE.Matrix4();
  private back = new THREE.Matrix4();
  private v = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private world: World,
    private physics: Physics,
    private anisotropy = 4,
  ) {
    this.group.name = 'christmas markets';
    this.light = lampLightMaterial(world.night);
    scene.add(this.group);
  }

  private entry(place: MarketPlace, open: () => boolean) {
    return { place, open, ...extent(place), here: null as Standing | null };
  }

  /** Stalls of another part (the concert) stand like a market until the returned function takes them away. */
  guest(place: MarketPlace): () => void {
    const o = this.entry(place, () => true);
    this.list.push(o);
    return () => {
      if (o.here) this.strike(o.place, o.here);
      o.here = null;
      this.list = this.list.filter((p) => p !== o);
    };
  }

  /** Ids of the markets that stand now. */
  get standing(): string[] {
    return this.list.filter((o) => o.here).map((o) => o.place.id);
  }

  /** Once per picture. */
  update(eye: { x: number; z: number }, dt: number): void {
    let built = false;
    for (const o of this.list) {
      const open = o.open();
      const away = Math.hypot(eye.x - o.x, eye.z - o.z) - o.r;
      if (!o.here) {
        // one per picture
        if (open && !built && away < COMES && parts(o.place).every((p) => this.world.isLoaded(p.x, p.z) && this.world.standAt(p.x, p.z) !== null)) {
          o.here = this.raise(o.place, o);
          built = true;
        }
        continue;
      }
      if (!open || away > GOES || !this.world.isLoaded(o.x, o.z)) {
        this.strike(o.place, o.here);
        o.here = null;
        continue;
      }
      if (o.here.rotor) {
        o.here.rotor.rotation.y += Math.min(dt, 0.1) * TURNS * 2 * Math.PI;
        o.here.rotor.updateMatrix();
      }
      const dark = this.world.night.value > 0;
      for (const l of o.here.lights) l.visible = dark;
    }
  }

  /** A table was knocked over (src/player/knock.ts). False when it is none of ours. */
  moved(id: string, position: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }): boolean {
    for (const { here } of this.list) {
      const t = here?.tables.get(id);
      if (!here || !t) continue;
      this.m.makeRotationFromQuaternion(new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w)).setPosition(position.x - here.origin.x, position.y - here.origin.y, position.z - here.origin.z);
      this.m.multiply(this.back.copy(t.foot).invert());
      const [p, n] = [here.body.geometry.getAttribute('position') as THREE.BufferAttribute, here.body.geometry.getAttribute('normal') as THREE.BufferAttribute];
      for (let i = t.from; i < t.from + t.count; i++) {
        this.v.fromArray(here.rest.p, i * 3).applyMatrix4(this.m);
        p.setXYZ(i, this.v.x, this.v.y, this.v.z);
        this.v.fromArray(here.rest.n, i * 3).transformDirection(this.m);
        n.setXYZ(i, this.v.x, this.v.y, this.v.z);
      }
      for (const a of [p, n]) {
        a.addUpdateRange(t.from * 3, t.count * 3);
        a.needsUpdate = true;
      }
      return true;
    }
    return false;
  }

  private raise(place: MarketPlace, at: { x: number; z: number }): Standing {
    const { world, physics } = this;
    const origin = { x: at.x, y: world.standAt(at.x, at.z) ?? 0, z: at.z };
    const built = buildMarket(place, origin, world.standAt);
    const root = new THREE.Group();
    root.name = `market ${place.id}`;
    root.position.set(origin.x, origin.y, origin.z);
    const material = marketMaterial(world.night, this.anisotropy);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow: string, layer: number): THREE.Mesh => {
      const o = new THREE.Mesh(g, m);
      o.userData.shadow = shadow;
      o.layers.set(layer);
      root.add(o);
      return o;
    };
    const body = mesh(built.body, material, 'both', LAYER_DETAIL);
    // a fallen table may lie a little outside
    body.geometry.boundingSphere!.radius += 15;
    mesh(built.caster, CASTER, 'cast', LAYER_SHADOW_FAR).castShadow = true;
    let rotor: THREE.Mesh | null = null;
    if (built.rotor && place.carousel) {
      const { x, z } = place.carousel;
      rotor = mesh(built.rotor, material, 'both', LAYER_DETAIL);
      rotor.position.set(x - origin.x, (world.standAt(x, z) ?? origin.y) - origin.y, z - origin.z);
    }
    const heads = lampHeads(built.halos, built.halos.filter((_, i) => i % 3 === 0).map(() => true), built.halos.filter((_, i) => i % 3 === 0).map((_, i) => 0.2 + 0.4 * seedOf(i)));
    heads.material = this.halo(heads.material as THREE.PointsMaterial);
    const pools = mesh(this.pools(built.pools, origin), this.light, 'none', 0);
    root.add(heads);
    root.updateMatrixWorld(true);
    this.group.add(root);
    // the huts belong to no tile; the tables can come loose
    physics.addObstacles(`market ${place.id}`, solids(place, world.standAt));
    physics.openTile(root.name);
    physics.addThings(root.name, tables(place, world.standAt));
    const a = built.body.getAttribute('position').array as Float32Array;
    const n = built.body.getAttribute('normal').array as Int8Array;
    return {
      root, body, rotor, lights: [heads, pools], origin,
      tables: new Map(built.tables.map((t) => [t.id, t])),
      rest: { p: a.slice(), n: Int8Array.from(n) },
    };
  }

  private small: THREE.PointsMaterial | null = null;
  /** Smaller and softer than the head of a street lamp, with the same shader. */
  private halo(like: THREE.PointsMaterial): THREE.PointsMaterial {
    if (!this.small) {
      this.small = like.clone();
      onlyWhenDark(this.small);
      this.small.size = 0.5;
      this.small.color.setScalar(0.45);
    }
    return this.small;
  }

  /** Warm light on the paving round the huts, following the ground. */
  private pools(list: Built['pools'], origin: { x: number; y: number; z: number }): THREE.BufferGeometry {
    const [RINGS, STEPS] = [4, 16];
    const p: number[] = [];
    const fall: number[] = [];
    const index: number[] = [];
    for (const c of list) {
      const base = fall.length;
      for (let r = 0; r <= RINGS; r++) for (let q = 0; q < STEPS; q++) {
        const [t, d] = [(q / STEPS) * 2 * Math.PI, (c.r * r) / RINGS];
        const [x, z] = [c.x + Math.cos(t) * d, c.z + Math.sin(t) * d];
        p.push(x - origin.x, (this.world.standAt(x, z) ?? origin.y) + 0.045 - origin.y, z - origin.z);
        fall.push(Math.min(1, (1 - r / RINGS) * 1.35));
        if (r === RINGS) continue;
        const [a, b] = [base + r * STEPS + q, base + r * STEPS + ((q + 1) % STEPS)];
        index.push(a, b, a + STEPS, b, b + STEPS, a + STEPS);
      }
    }
    const g = geometryOf({ position: [p, 3], aFall: [fall, 1] }, index);
    g.setAttribute('aSeed', new THREE.Uint8BufferAttribute(fall.map(() => 102), 1, true));
    g.computeBoundingSphere();
    return g;
  }

  private strike(place: MarketPlace, here: Standing): void {
    this.group.remove(here.root);
    here.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.physics.addObstacles(`market ${place.id}`, []);
    this.physics.discard(this.physics.detachTile(here.root.name)); // with the tables that fell
  }
}
