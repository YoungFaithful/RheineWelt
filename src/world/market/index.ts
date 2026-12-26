// Christmas markets (switch `xmas`). A market is built when the player comes near and thrown away when
// he leaves: far away it costs one distance per picture. Where the world has no ground it does not appear.
import * as THREE from 'three';
import { compassToHeading } from '../../core/coords';
import type { Physics } from '../../player/physics';
import { brightens } from '../night/beams';
import { LAYER_DETAIL, LAYER_SHADOW_FAR } from '../look';
import { geometryOf } from '../meshes';
import { seedOf, warmUp } from '../night/dark';
import { lampHeads, onlyWhenDark } from '../night/glow';
import { Puffs } from '../weather/puffs';
import type { World } from '../world';
import { buildMarket, type Built } from './build';
import { marketMaterial, PICTURE } from './look';
import { Shape } from './shape';
import { GONDOLAS } from './pieces';
import { extent, HUT, MARKETS, marketsOpen, parts, solids, tables, type MarketPlace } from './plan';
import type { Lot, MarketPeople } from './people';
import { folk } from './folk';

/** Metres from the edge of a market at which it comes, and at which it goes again. */
const COMES = 220;
const GOES = 270;
/** The big wheel is seen from much farther. */
const WHEEL_MORE = 280;
/** Rounds a second of the big wheel. */
const WHEEL_TURNS = 1 / 150;
/** … and up to which its people and its steam are seen. */
const PEOPLE = 110;
/** … and their breath. */
const BREATH = 14;
/** Milliseconds per picture for putting one up. */
const BUILD_MS = 3;
const CASTER = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

/** Turns the cold ground of the evening warm: it multiplies what is there, red more than blue, and adds next to nothing. */
function groundLight(night: { value: number }): THREE.Material {
  const m = new THREE.MeshBasicMaterial();
  brightens(m);
  m.blendSrc = THREE.DstColorFactor;
  m.name = 'market light';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFall; varying float vFall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFall = aFall;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFall; uniform float uNight;')
      .replace('#include <opaque_fragment>', 'float lit = clamp( vFall, 0.0, 1.0 ) * min( 1.0, uNight * 1.5 );\ngl_FragColor = vec4( vec3( 5.2, 2.3, .35 ) * lit, 1.0 - .25 * lit );');
  };
  m.customProgramCacheKey = () => 'market-light';
  return m;
}

interface Standing {
  root: THREE.Group;
  body: THREE.Mesh;
  rotors: { mesh: THREE.Mesh; turns: number }[];
  /** Turns the big wheel on by this many seconds. */
  roll: ((dt: number) => void) | null;
  /** Where steam rises: x, y, z, how much, in turn. */
  steam: number[];
  lot: Lot | null;
  /** The mouths of those who stand: x, y, z in the world, and which way they look. */
  mouths: { x: number; y: number; z: number; dx: number; dz: number }[];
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
  private people: MarketPeople | null = null;
  private steam = new Puffs(300, new THREE.Color(1.05, 1, 0.95));

  constructor(
    scene: THREE.Scene,
    private world: World,
    private physics: Physics,
    private anisotropy = 4,
    people: Promise<MarketPeople> | null = null,
    /** The player: where he is and how much room he needs. */
    private me: () => { x: number; z: number; r: number } = () => ({ x: Infinity, z: 0, r: 0 }),
  ) {
    this.group.name = 'christmas markets';
    this.light = groundLight(world.night);
    this.steam.mesh.renderOrder = 20;
    scene.add(this.group, this.steam.mesh);
    people?.then((p) => {
      this.people = p;
      // the shaders of the huts and of the gondolas are drawn once while the game loads, not at the first market
      const g = new Shape(PICTURE.white);
      g.box(0, 0, 0, 1, 1, 1, [1, 1, 1]);
      const [box, material] = [g.geometry(), marketMaterial(world.night, anisotropy)];
      for (const o of [new THREE.Mesh(box, material), new THREE.InstancedMesh(box, material, 1), new THREE.Mesh(this.sheet([{ x: 0, z: 0, r: 1 }]), this.light)]) {
        o.position.y = -500;
        scene.add(warmUp(o));
      }
      for (const o of this.list) if (o.here) this.fill(o.place, o.here);
    }).catch((e: unknown) => console.warn('markets: nobody comes,', e));
  }

  private photo = false;
  /** For pictures only: puts the markets up again with far more detail (photo.ts), or as they are played. */
  forPhoto(on: boolean): void {
    if (on === this.photo) return;
    this.photo = on;
    for (const o of this.list) {
      if (o.here) this.strike(o.place, o.here);
      o.here = o.coming = null;
    }
  }

  private entry(place: MarketPlace, open: () => boolean) {
    return { place, open, ...extent(place), here: null as Standing | null, coming: null as ReturnType<Markets['raise']> | null };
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
    const step = Math.min(dt, 0.1);
    this.steam.update(step);
    // in the dark the lamps of the stalls shine through it
    const night = this.world.night.value;
    (this.steam.mesh.material.uniforms.tint!.value as THREE.Color).setRGB(1.05 + 6 * night, 1 + 4.4 * night, 0.95 + 3 * night);
    const me = this.me();
    for (const o of this.list) {
      const open = o.open();
      const away = Math.hypot(eye.x - o.x, eye.z - o.z) - o.r - (o.place.wheel ? WHEEL_MORE : 0);
      if (!o.here) {
        if (!open || away >= GOES) {
          o.coming = null;
          continue;
        }
        if (built) continue;
        if (!o.coming && away < COMES && parts(o.place).every((p) => this.world.isLoaded(p.x, p.z) && this.world.standAt(p.x, p.z) !== null)) o.coming = this.raise(o.place, o);
        if (!o.coming) continue;
        // a few milliseconds per picture; only one market at a time. Whoever stands in the middle of it gets it at once
        built = true;
        const until = Math.hypot(eye.x - o.x, eye.z - o.z) < o.r ? Infinity : performance.now() + BUILD_MS;
        do {
          const { done, value } = o.coming.next();
          if (!done) continue;
          o.here = value;
          o.coming = null;
          break;
        } while (performance.now() < until);
        continue;
      }
      if (!open || away > GOES || !this.world.isLoaded(o.x, o.z)) {
        this.strike(o.place, o.here);
        o.here = null;
        continue;
      }
      for (const r of o.here.rotors) {
        r.mesh.rotation.y += step * r.turns * 2 * Math.PI;
        r.mesh.updateMatrix();
      }
      o.here.roll?.(step);
      const dark = this.world.night.value > 0;
      for (const l of o.here.lights) l.visible = dark;
      const near = Math.hypot(eye.x - o.x, eye.z - o.z) - o.r < PEOPLE;
      if (o.here.lot) {
        o.here.lot.root.visible = near;
        if (near) o.here.lot.update(step, (this.world.detail as { people?: number }).people ?? 1, me, eye);
      }
      if (near) this.smoke(o.here, step, eye);
    }
  }

  /** A little cloud now and then from every pot. */
  private smoke(here: Standing, dt: number, eye: { x: number; z: number }): void {
    const night = this.world.night.value;
    // breath in the cold, only of those close by: a fortieth of them is asked per picture
    for (let i = Math.floor(Math.random() * 40); i < here.mouths.length; i += 40) {
      const p = here.mouths[i]!;
      if (Math.hypot(p.x - eye.x, p.z - eye.z) > BREATH || Math.random() > dt * 14) continue;
      this.steam.add(this.v.set(p.x + p.dx * 0.14, p.y, p.z + p.dz * 0.14), [p.dx * 0.35, 0.08, p.dz * 0.35], 1.3, 0.05, 0.34, 0.1);
    }
    const { steam, origin } = here;
    for (let i = 0; i < steam.length; i += 4) {
      if (Math.random() > dt * 2.6 * steam[i + 3]!) continue;
      this.v.set(origin.x + steam[i]!, origin.y + steam[i + 1]!, origin.z + steam[i + 2]!);
      this.steam.add(this.v, [(Math.random() - 0.5) * 0.12, 0.7 + Math.random() * 0.3, (Math.random() - 0.5) * 0.12], 3.6 + Math.random(), 0.14, 1.1, 0.15 + 0.3 * night);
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

  private *raise(place: MarketPlace, at: { x: number; z: number }): Generator<void, Standing> {
    const { world, physics } = this;
    const origin = { x: at.x, y: world.standAt(at.x, at.z) ?? 0, z: at.z };
    const built = yield* buildMarket(place, origin, world.standAt, this.photo);
    yield;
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
    mesh(built.sparkle, material, 'receive', LAYER_DETAIL);
    mesh(built.caster, CASTER, 'cast', LAYER_SHADOW_FAR).castShadow = true;
    const rotors = built.rotors.map((r) => {
      const o = mesh(r.geometry, material, 'both', LAYER_DETAIL);
      o.position.set(r.x, r.y, r.z);
      return { mesh: o, turns: r.turns };
    });
    const roll = built.wheel ? this.wheel(built.wheel, root, material) : null;
    const heads = lampHeads(built.halos, built.halos.filter((_, i) => i % 3 === 0).map(() => true), built.halos.filter((_, i) => i % 3 === 0).map((_, i) => 0.2 + 0.4 * seedOf(i)));
    heads.material = this.halo(heads.material as THREE.PointsMaterial);
    const pools = mesh(yield* this.pools(built.pools, origin, place.fronts), this.light, 'none', 0);
    root.add(heads);
    root.updateMatrixWorld(true);
    yield;
    this.group.add(root);
    // the huts belong to no tile; the tables can come loose
    physics.addObstacles(`market ${place.id}`, solids(place, world.standAt));
    physics.openTile(root.name);
    physics.addThings(root.name, tables(place, world.standAt));
    const a = built.body.getAttribute('position').array as Float32Array;
    const n = built.body.getAttribute('normal').array as Int8Array;
    const here: Standing = {
      root, body, rotors, roll, lights: [heads, pools], origin, steam: built.steam, lot: null, mouths: [],
      tables: new Map(built.tables.map((t) => [t.id, t])),
      rest: { p: a.slice(), n: Int8Array.from(n) },
    };
    if (this.people) this.fill(place, here);
    return here;
  }

  /** The big wheel: the rim turns as one mesh, the gondolas are one instanced mesh and stay upright. */
  private wheel(w: NonNullable<Built['wheel']>, root: THREE.Group, material: THREE.Material): (dt: number) => void {
    const rim = new THREE.Mesh(w.rim, material);
    const cars = new THREE.InstancedMesh(w.gondola, material, GONDOLAS);
    const holder = new THREE.Group();
    holder.position.set(w.x, w.y, w.z);
    holder.rotation.y = w.heading;
    for (const o of [rim, cars]) {
      o.userData.shadow = 'receive';
      o.layers.set(LAYER_DETAIL);
      holder.add(o);
    }
    cars.boundingSphere = new THREE.Sphere(new THREE.Vector3(), w.r + 3);
    root.add(holder);
    let turn = 0;
    const roll = (dt: number): void => {
      turn = (turn + dt * WHEEL_TURNS * 2 * Math.PI) % (2 * Math.PI);
      rim.rotation.z = -turn;
      rim.updateMatrix();
      for (let i = 0; i < GONDOLAS; i++) {
        const t = turn + (i / GONDOLAS) * 2 * Math.PI;
        cars.setMatrixAt(i, this.m.makeTranslation(Math.sin(t) * w.r, Math.cos(t) * w.r, 0));
      }
      cars.instanceMatrix.needsUpdate = true;
    };
    roll(0);
    return roll;
  }

  /** The people of a market. */
  private fill(place: MarketPlace, here: Standing): void {
    const lights = place.huts.map((h) => {
      const a = compassToHeading(h.to);
      return { x: h.x - Math.sin(a) * HUT.half, z: h.z - Math.cos(a) * HUT.half };
    });
    const all = folk(place, this.world.standAt, lights);
    here.mouths = all.filter((p) => !p.path).map((p) => ({ x: p.x, y: p.y + 1.56 * p.size, z: p.z, dx: -Math.sin(p.heading), dz: -Math.cos(p.heading) }));
    here.lot = this.people!.lot(all, here.origin);
    here.root.add(here.lot.root);
    here.root.updateMatrixWorld(true);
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

  /** The smallest sheet of light, for the first drawing. */
  private sheet(list: Built['pools']): THREE.BufferGeometry {
    const work = this.pools(list, { x: 0, y: 0, z: 0 });
    let step = work.next();
    while (!step.done) step = work.next();
    return step.value;
  }

  /** Warm light on the ground round everything that shines: one sheet, so that nothing is lit twice. */
  private *pools(list: Built['pools'], origin: { x: number; y: number; z: number }, fronts: MarketPlace['fronts'] = []): Generator<void, THREE.BufferGeometry> {
    const at = new Map<string, number>();
    const [p, fall, index]: [number[], number[], number[]] = [[], [], []];
    const box = [Math.min(...list.map((c) => c.x - c.r)), Math.min(...list.map((c) => c.z - c.r)), Math.max(...list.map((c) => c.x + c.r)), Math.max(...list.map((c) => c.z + c.r))] as const;
    const warm = (x: number, z: number): number => 1 - list.reduce((k, c) => k * (1 - 0.72 * Math.max(0, 1 - Math.hypot(x - c.x, z - c.z) / c.r) ** 1.3), 1);
    const point = (i: number, k: number): number => {
      const key = `${i},${k}`;
      const [x, z] = [box[0] + i, box[1] + k];
      if (!at.has(key)) {
        at.set(key, fall.length);
        p.push(x - origin.x, (this.world.standAt(x, z) ?? origin.y) + 0.05 - origin.y, z - origin.z);
        fall.push(warm(x, z));
      }
      return at.get(key)!;
    };
    for (let k = 0; box[1] + k < box[3]; k++) {
      for (let i = 0; box[0] + i < box[2]; i++) {
        const q = [point(i, k), point(i, k + 1), point(i + 1, k + 1), point(i + 1, k)] as const;
        if (q.every((n) => fall[n]! < 0.01)) continue;
        index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      }
      if (k % 4 === 3) yield;
    }
    // the same light upright before the houses round the square: strongest at the foot, in soft cones
    const rows = [0.1, 1.5, 3, 5, 7.5, 10.5, 14];
    for (const [ax, az, bx, bz] of fronts) {
      const long = Math.hypot(bx - ax, bz - az);
      const [ux, uz] = [(bx - ax) / long, (bz - az) / long];
      const n = Math.max(1, Math.round(long / 0.8));
      const first = fall.length;
      for (let i = 0; i <= n; i++) {
        const [x, z] = [ax + ux * ((i * long) / n) - uz * 0.14, az + uz * ((i * long) / n) + ux * 0.14];
        const foot = this.world.standAt(x - uz * 0.8, z + ux * 0.8) ?? origin.y;
        const cone = 0.62 + 0.38 * Math.cos((i / n) * Math.round(long / 4) * 2 * Math.PI);
        for (const [q, y] of rows.entries()) {
          p.push(x - origin.x, foot + y - origin.y, z - origin.z);
          const end = Math.min(1, i, n - i) ? 1 : 0.5;
          fall.push(0.46 * (1 - q / (rows.length - 1)) ** 1.3 * (cone + (1 - cone) * (q / 6)) * end);
        }
      }
      for (let i = 0; i < n; i++) for (let q = 0; q + 1 < rows.length; q++) {
        const [a, b] = [first + i * rows.length + q, first + (i + 1) * rows.length + q];
        index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
    const g = geometryOf({ position: [p, 3], aFall: [fall, 1] }, index);
    g.computeBoundingSphere();
    return g;
  }

  private strike(place: MarketPlace, here: Standing): void {
    here.lot?.drop();
    this.group.remove(here.root);
    here.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.physics.addObstacles(`market ${place.id}`, []);
    this.physics.discard(this.physics.detachTile(here.root.name)); // with the tables that fell
  }
}
