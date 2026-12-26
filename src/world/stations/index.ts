// The platforms of the railway stations (switch `stations`): raised, with edges, boards and furniture. One is built when the
// player comes near and thrown away when he leaves: far away it costs one distance per picture.
import * as THREE from 'three';
import type { Physics } from '../../player/physics';
import { lampLightMaterial } from '../dressing/materials';
import { minuteOfDay } from '../light-clock';
import { geometryOf } from '../meshes';
import { lampHeads } from '../night/glow';
import { setTrodden } from '../vegetation/trodden';
import type { World } from '../world';
import { buildPlatform, hands, reach, type Built } from './build';
import { buildWay } from './build-ways';
import { stationMaterials } from './look';
import { headingOf, paved, solids, STATIONS, worldOf, type Platform } from './plan';
import { bare, solidWay, WAYS, type Way } from './ways';

/** Metres from the end of a platform at which it comes, and at which it goes again. */
const COMES = 420;
const GOES = 480;

interface Place {
  id: string;
  name: string;
  p: Platform;
  /** Middle, and how far it reaches from there. */
  x: number;
  z: number;
  r: number;
  here: { root: THREE.Group; hands: THREE.Mesh; minute: number; lights: THREE.Object3D[] } | null;
}

interface WayIn {
  id: string;
  way: Way;
  root: THREE.Group | null;
}

export class Stations {
  readonly group = new THREE.Group();
  readonly places: Place[] = STATIONS.flatMap((s) => s.platforms.map((p, i): Place => ({ id: `platform ${s.name} ${p.id} ${i}`, name: s.name, p, ...worldOf(p, reach(p), 0), r: reach(p), here: null })));
  readonly ways: WayIn[] = WAYS.map((way) => ({ id: `way ${way.station} ${way.name}`, way, root: null }));
  private light: THREE.Material;

  constructor(scene: THREE.Scene, private world: World, private physics: Physics, private anisotropy = 4) {
    this.group.name = 'stations';
    this.light = lampLightMaterial(world.night);
    scene.add(this.group);
  }

  update(eye: { x: number; z: number }): void {
    let built = false;
    // the ground is open there: before the platforms
    for (const w of this.ways) {
      const away = Math.hypot(eye.x - w.way.x, eye.z - w.way.z);
      if (w.root && away > GOES) this.fill(w);
      else if (!w.root && !built && away < COMES && this.world.groundAt(w.way.x, w.way.z) !== null) {
        this.dig(w);
        built = true;
      }
    }
    for (const o of this.places) {
      const away = Math.hypot(eye.x - o.x, eye.z - o.z) - o.r;
      if (!o.here) {
        // one per picture, and only where the world has ground
        if (!built && away < COMES && this.world.groundAt(o.x, o.z) !== null) {
          this.raise(o);
          built = true;
        }
        continue;
      }
      if (away > GOES) {
        this.strike(o);
        continue;
      }
      const dark = this.world.night.value > 0;
      for (const l of o.here.lights) l.visible = dark;
      const minute = minuteOfDay();
      if (away < 60 && minute !== o.here.minute) {
        o.here.hands.geometry.dispose();
        o.here.hands.geometry = hands(o.p, minute);
        o.here.minute = minute;
      }
    }
  }

  private dig(w: WayIn): void {
    const { kit, ground } = stationMaterials(this.world.night, this.anisotropy);
    const built = buildWay(w.way);
    const root = new THREE.Group();
    root.name = w.id;
    root.position.set(w.way.x, w.way.parts[0]!.f[0]!, w.way.z);
    for (const [g, m] of [[built.body, kit], [built.ground, ground]] as const) {
      if (!g) continue;
      const it = new THREE.Mesh(g, m);
      it.userData.shadow = 'both';
      root.add(it);
    }
    root.updateMatrixWorld(true);
    this.group.add(root);
    const s = solidWay(w.way);
    this.physics.openTile(w.id);
    this.physics.addMesh(w.id, { ...s.ground, kind: 'kerb' });
    this.physics.addMesh(w.id, { ...s.walls, kind: 'building' });
    this.physics.addObjects(w.id, [], s.boxes);
    // what lies above the ground carries him as a platform does; what lies below is in the world's openings
    this.world.raise(w.id, w.way.parts.some((p) => p.u) ? s.ground : null);
    setTrodden(w.id, bare(w.way));
    w.root = root;
  }

  private fill(w: WayIn): void {
    this.group.remove(w.root!);
    w.root!.traverse((q) => (q as THREE.Mesh).geometry?.dispose());
    setTrodden(w.id, []);
    this.world.raise(w.id, null);
    this.physics.discard(this.physics.detachTile(w.id));
    w.root = null;
  }

  private raise(o: Place): void {
    const { kit, ground } = stationMaterials(this.world.night, this.anisotropy);
    const built = buildPlatform(o.p, o.name);
    const root = new THREE.Group();
    root.name = o.id;
    root.position.set(o.p.x, o.p.y[0]!, o.p.z);
    root.rotation.y = headingOf(o.p);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow: string): THREE.Mesh => {
      const it = new THREE.Mesh(g, m);
      it.userData.shadow = shadow;
      root.add(it);
      return it;
    };
    mesh(built.body, kit, 'both');
    mesh(built.ground, ground, 'receive');
    const minute = minuteOfDay();
    const clock = mesh(hands(o.p, minute), kit, 'none');
    const lamps = built.halos.length / 3;
    const lights: THREE.Object3D[] = [];
    if (lamps) {
      const heads = lampHeads(built.halos, Array.from({ length: lamps }, () => true), Array.from({ length: lamps }, (_, i) => (i * 0.37) % 1));
      root.add(heads);
      lights.push(heads, mesh(this.pools(built.pools), this.light, 'none'));
    }
    for (const l of lights) l.visible = this.world.night.value > 0;
    root.updateMatrixWorld(true);
    this.group.add(root);
    const s = solids(o.p);
    this.physics.openTile(o.id);
    this.physics.addMesh(o.id, { ...s.ground, kind: 'kerb' });
    this.physics.addMesh(o.id, { ...s.walls, kind: 'building' });
    this.physics.addObjects(o.id, s.posts, s.boxes);
    this.world.raise(o.id, s.ground);
    setTrodden(o.id, paved(o.p));
    o.here = { root, hands: clock, minute, lights };
  }

  /** Round light on the paving under a lamp. */
  private pools(list: Built['pools']): THREE.BufferGeometry {
    const STEPS = 14;
    const p: number[] = [];
    const fall: number[] = [];
    const index: number[] = [];
    for (const [x, y, z, r] of list) {
      const base = fall.length;
      p.push(x, y, z);
      fall.push(1);
      for (let q = 0; q < STEPS; q++) {
        const t = (q / STEPS) * 2 * Math.PI;
        p.push(x + Math.cos(t) * r, y, z + Math.sin(t) * r);
        fall.push(0);
        index.push(base, base + 1 + ((q + 1) % STEPS), base + 1 + q);
      }
    }
    const g = geometryOf({ position: [p, 3], aFall: [fall, 1] }, index);
    g.setAttribute('aSeed', new THREE.Uint8BufferAttribute(fall.map(() => 102), 1, true));
    g.computeBoundingSphere();
    return g;
  }

  private strike(o: Place): void {
    this.group.remove(o.here!.root);
    o.here!.root.traverse((q) => (q as THREE.Mesh).geometry?.dispose());
    this.world.raise(o.id, null);
    setTrodden(o.id, []);
    this.physics.discard(this.physics.detachTile(o.id));
    o.here = null;
  }
}
