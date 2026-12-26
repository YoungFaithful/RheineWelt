// People in the vehicles: on the seats of the bus he drives, as many as his board says; in the traffic heads and shoulders
// at the windows of buses, trams and trains, a driver and now and then a fare in the taxis. The town's own figures,
// frozen as they sit; each look is drawn all at once.
// The windows of buses and trams are dark and closed: whoever sits there is pressed flat and lies on the pane.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FigureLibrary } from '../../../people/library';
import { Bus } from '../../../traffic/bus';
import type { Vehicle } from '../../../traffic/sim';
import { farBuses } from '../../../traffic/stock/buses';
import { LENGTH, type Part, type PartId, type Stock } from '../../../traffic/stock/parts';
import { REAR } from '../../../vehicles/truck';
import { SHAPES } from '../../../traffic/stock/view';

const LOOKS = ['man_denim', 'woman_coat', 'man_office', 'woman_pink', 'man_senior', 'woman_senior', 'man_red', 'woman_leather'] as const;
/** Of one look at once. */
const MOST = 48;
/** Metres from the camera up to which somebody is seen in a vehicle, and in a taxi (its near shape has clear windows). */
const REACH = 60;
const TAXI = 26;
/** Taken places by day and by night. */
const FULL = { day: 0.45, night: 0.2 };
/** Above the feet: the edge of a window hides what is below, metres. */
const CUT = 0.8;
/** Of a body's width is left on the pane. */
const FLAT = 0.07;
/** Metres between two at the windows. */
const APART = 0.8;
/** Seen through dark glass, by day and against the light inside. */
const BEHIND = { day: new THREE.Color(0.3, 0.32, 0.34), night: new THREE.Color(0.5, 0.4, 0.27) };
const INSIDE = { day: new THREE.Color(0.8, 0.8, 0.8), night: new THREE.Color(0.35, 0.35, 0.4) };
/** Feet of driver and fares in a taxi (car_taxi). */
const TAXI_SEATS = [{ x: -0.36, z: -0.2 }, { x: 0.37, z: 0.78 }, { x: -0.37, z: 0.78 }] as const;
const TAXI_FEET = 0.0;

/** The seats of the buses one drives, as `inside` in src/vehicles/models/bus.ts sets them; the rear part has a frame of its own. */
export const ROWS: Readonly<Record<string, readonly { rear: boolean; from: number; to: number; doors: readonly number[]; axles: readonly number[] }[]>> = {
  bus_12m: [{ rear: false, from: -3.85, to: 5.23, doors: [-4.55, 0], axles: [-3.3, 2.6] }],
  bus: [{ rear: false, from: -3.05, to: 4.5, doors: [-4.4, 0.4], axles: [-2.55, 3.35] }, { rear: true, from: NaN, to: 2.23, doors: [-2.3], axles: [0] }],
};
/** Whoever finds no seat stands in the aisle. */
interface Seat {
  rear: boolean;
  x: number;
  y: number;
  z: number;
  stands: boolean;
}
const FLOOR = 0.4;
export function seatsOf(kind: string, rearFrom: number): Seat[] {
  const seats: Seat[] = [];
  const aisle: Seat[] = [];
  for (const { rear, from, to, doors, axles } of ROWS[kind] ?? []) {
    const first = Number.isNaN(from) ? rearFrom : from;
    for (let z = first; z < to; z += 0.8) {
      for (const side of [-1, 1]) {
        if (side > 0 && doors.some((d) => Math.abs(z - d) < 1)) continue;
        const y = axles.some((q) => Math.abs(q - z) < 0.83) ? 0.56 : 0.38;
        for (const x of [0.98, 0.54]) seats.push({ rear, x: side * x, y, z: z - 0.02, stands: false });
      }
      aisle.push({ rear, x: aisle.length % 2 ? 0.14 : -0.14, y: FLOOR, z: z + 0.3, stands: true });
    }
  }
  return [...seats.sort((a, b) => dice(7, a.z * 10 + a.x) - dice(7, b.z * 10 + b.x)), ...aisle.sort((a, b) => dice(3, a.z) - dice(3, b.z))];
}

/** What he drives, when people ride with him. */
export interface Own {
  /** On board, by his board. */
  people: number;
  /** The bus as it is drawn … */
  bus?: { kind: string; root: THREE.Object3D; body: THREE.Object3D };
  /** … or his tram. */
  tram?: object;
}

/** A coach he sees from inside: people sit on its seats, not at its panes. */
export interface OwnCoach {
  part: Part;
  /** Their feet, in the frame of the body as it is drawn; all look to its front. */
  seats: readonly { x: number; y: number; z: number }[];
  /** The room as it is drawn: a step ahead of the train's own place. */
  at: THREE.Matrix4;
}

export interface Place {
  /** 1 = right, -1 = left, seen in the way the body is drawn. */
  side: 1 | -1;
  x: number;
  /** Lower edge of the window. */
  y: number;
  z: number;
}

/** Where somebody can sit at a window: found in the glass of the body itself, doors left out. */
export function placesIn(glass: THREE.BufferGeometry, length: number): Place[] {
  const p = glass.getAttribute('position');
  const { index } = glass;
  const n = index ? index.count : p.count;
  const at = (i: number): number => (index ? index.getX(i) : i);
  const panes: { side: 1 | -1; x: number; z0: number; z1: number; y0: number; y1: number }[] = [];
  const [a, b, c, u, v] = Array.from({ length: 5 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  for (let i = 0; i < n; i += 3) {
    [a, b, c].forEach((q, k) => q.fromBufferAttribute(p, at(i + k)));
    const normal = u.subVectors(b, a).cross(v.subVectors(c, a)).normalize();
    if (Math.abs(normal.x) < 0.8) continue;
    const [xs, ys, zs] = [[a.x, b.x, c.x], [a.y, b.y, c.y], [a.z, b.z, c.z]];
    panes.push({ side: a.x > 0 ? 1 : -1, x: Math.max(...xs.map(Math.abs)), z0: Math.min(...zs), z1: Math.max(...zs), y0: Math.min(...ys), y1: Math.max(...ys) });
  }
  const column = (side: number, z: number): { y: number; top: number; x: number } | null => {
    const here = panes.filter((q) => q.side === side && q.z0 <= z && q.z1 >= z);
    return here.length ? { y: Math.min(...here.map((q) => q.y0)), top: Math.max(...here.map((q) => q.y1)), x: Math.max(...here.map((q) => q.x)) } : null;
  };
  const found: Place[] = [];
  for (const side of [1, -1] as const) {
    for (let z = -length / 2 + 0.5; z < length / 2 - 0.4; z += 0.1) {
      const last = found.at(-1);
      if (last?.side === side && z - last.z < APART) continue;
      const cols = [-0.24, 0, 0.24].map((d) => column(side, z + d));
      if (cols.some((q) => !q || q.top - q.y < 0.55)) continue;
      found.push({ side, x: cols[1]!.x, y: Math.max(...cols.map((q) => q!.y)), z });
    }
  }
  const sills = found.map((q) => q.y).sort((q, r) => q - r);
  const usual = sills[sills.length >> 1] ?? 0;
  return found.filter((q) => Math.abs(q.y - usual) < 0.15);
}

/** Always the same number for the same place in the same vehicle. */
const dice = (seed: number, i: number): number => {
  const s = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

export interface Traffic {
  sim: { vehicles: readonly Vehicle[] };
  trains(): readonly Stock[];
}

export class Crowd {
  readonly stats = { people: 0, meshes: 0 };
  private group = new THREE.Group();
  private busts: THREE.InstancedMesh[] = [];
  private whole: THREE.InstancedMesh[] = [];
  private upright: THREE.InstancedMesh[] = [];
  private seats = new Map<string, Seat[]>();
  private places = new Map<PartId, Place[]>();
  private seeds = new WeakMap<object, number>();
  private last = 0;
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere();
  private m = new THREE.Matrix4();
  private w = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(scene: THREE.Scene, private figures: FigureLibrary, private liftAt: (x: number, z: number) => number) {
    this.group.name = 'passengers';
    scene.add(this.group);
    void this.load();
  }

  private async load(): Promise<void> {
    for (const [i, id] of LOOKS.entries()) {
      const info = this.figures.list().find((f) => f.id === id);
      if (!info) continue;
      const { file } = info.lod.far;
      const [gltf, clips] = await Promise.all([this.figures.file(file), this.figures.clips(info)]);
      const clip = clips.get('sit');
      if (!gltf || !clip) continue;
      const take = (pose: THREE.AnimationClip, use: (g: THREE.BufferGeometry, m: THREE.Material) => void): void => {
        const body = cloneSkinned(gltf.scene);
        const mixer = new THREE.AnimationMixer(body);
        mixer.clipAction(pose).play();
        mixer.setTime(i * 0.7);
        body.updateMatrixWorld(true);
        body.traverse((o) => {
          const mesh = o as THREE.SkinnedMesh;
          if (!mesh.isSkinnedMesh || (mesh.material as THREE.Material).name === 'gear') return;
          mesh.skeleton.update();
          use(frozen(mesh), this.figures.material(file, mesh.material as THREE.MeshStandardMaterial, 0));
        });
      };
      take(clip.far, (g, m) => {
        this.busts.push(this.add(above(g, CUT), m));
        this.whole.push(this.add(g, m));
      });
      const stands = clips.get('idle');
      if (stands) take(stands.far, (g, m) => this.upright.push(this.add(g, m)));
    }
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, MOST);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, INSIDE.day);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false; // only people in view are put in
    mesh.userData.shadow = 'none';
    this.group.add(mesh);
    return mesh;
  }

  private seed(v: object): number {
    let s = this.seeds.get(v);
    if (!s) this.seeds.set(v, (s = ++this.last));
    return s;
  }

  private placesOf(id: PartId): Place[] {
    let list = this.places.get(id);
    if (!list) {
      const { glass } = (farBuses[id] ?? SHAPES[id])();
      this.places.set(id, (list = glass ? placesIn(glass, LENGTH[id]) : []));
    }
    return list;
  }

  /** `this.m` = the vehicle; the local place of the feet. */
  private put(list: THREE.InstancedMesh[], roll: number, x: number, y: number, z: number, turn: number, flat: number, colour: THREE.Color): void {
    const mesh = list[Math.floor(roll * list.length)];
    if (!mesh || mesh.count >= MOST) return;
    const i = mesh.count++;
    this.w.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(0, turn, 0)), this.s.set(flat, 1, 1));
    mesh.setMatrixAt(i, this.w.premultiply(this.m));
    mesh.setColorAt(i, colour);
    this.stats.people++;
  }

  update({ sim, trains }: Traffic, camera: THREE.PerspectiveCamera, night: boolean, own: Own | null = null, coach: OwnCoach | null = null): void {
    this.stats.people = this.stats.meshes = 0;
    const all = [...this.busts, ...this.whole, ...this.upright];
    for (const mesh of all) mesh.count = 0;
    if (all.length) {
      this.frustum.setFromProjectionMatrix(this.w.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const v of sim.vehicles) {
        if (v instanceof Bus) this.fill(v, v.parts, camera, night, true);
        else if (v.kind.id === 'car_taxi' && !v.hidden) this.taxi(v, camera, night);
      }
      for (const t of trains()) this.fill(t, t.parts, camera, night, false, own?.tram === t ? own.people : undefined, coach);
      if (own?.bus) this.ride(own.bus, own.people, night);
    }
    for (const mesh of all) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      this.stats.meshes++;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  private seen(x: number, y: number, z: number, radius: number, reach: number, camera: THREE.PerspectiveCamera): boolean {
    this.sphere.center.set(x, y + 1.5, z);
    this.sphere.radius = radius;
    return this.sphere.center.distanceTo(camera.position) < reach + radius && this.frustum.intersectsSphere(this.sphere);
  }

  private fill(v: object, parts: readonly Part[], camera: THREE.PerspectiveCamera, night: boolean, road: boolean, people?: number, coach: OwnCoach | null = null): void {
    const seed = this.seed(v);
    let share = FULL[night ? 'night' : 'day'] * (0.4 + 1.2 * dice(seed, 999));
    if (people !== undefined) {
      // exactly so many, and the same ones stay as others come
      const all = parts.reduce((n, q) => n + this.placesOf(q.id).length, 0);
      share = Array.from({ length: all }, (_, k) => dice(seed, k)).sort((a, b) => a - b)[Math.floor(people)] ?? 1;
    }
    let i = 0;
    for (const part of parts) {
      const places = this.placesOf(part.id);
      const from = i;
      i += places.length;
      const y = part.y + (road ? this.liftAt(part.x, part.z) : 0);
      if (!part.shown || !this.seen(part.x, y, part.z, LENGTH[part.id] / 2, REACH, camera)) continue;
      const heading = part.heading + (part.back ? Math.PI : 0);
      this.m.compose(this.p.set(part.x, y, part.z), this.q.setFromEuler(this.e.set(part.back ? -part.pitch : part.pitch, heading, 0)), this.s.set(1, 1, 1));
      if (coach?.part === part) {
        this.m.copy(coach.at);
        coach.seats.forEach((at, k) => {
          if (dice(seed, k + 500) < share) this.put(this.whole, dice(seed, k + 600), at.x, at.y, at.z, 0, 1, INSIDE[night ? 'night' : 'day']);
        });
        continue;
      }
      places.forEach((at, k) => {
        if (dice(seed, from + k) >= share) return;
        // in a bus all look ahead, in a tram some the other way
        const back = part.back !== (!road && dice(seed, from + k + 300) < 0.4);
        const deep = dice(seed, from + k + 200);
        this.put(this.busts, dice(seed, from + k + 100), at.side * at.x, at.y + 0.01 - CUT - deep * 0.06, at.z + (deep - 0.5) * 0.12, back ? Math.PI : 0, FLAT, BEHIND[night ? 'night' : 'day']);
      });
    }
  }

  /** On the seats of his own bus, as it is drawn in this picture. */
  private ride({ kind, root, body }: NonNullable<Own['bus']>, people: number, night: boolean): void {
    let seats = this.seats.get(kind);
    if (!seats) this.seats.set(kind, (seats = seatsOf(kind, REAR.joint + 1.3)));
    const rear = root.getObjectByName('bus rear');
    root.updateWorldMatrix(true, true);
    seats.slice(0, people).forEach((at, i) => {
      if (at.rear && !rear) return;
      this.m.copy((at.rear ? rear! : body).matrixWorld);
      this.put(at.stands ? this.upright : this.whole, dice(11, i), at.x, at.y, at.z, at.stands ? dice(5, i) * 6 : 0, 1, INSIDE[night ? 'night' : 'day']);
    });
  }

  private taxi(v: Vehicle, camera: THREE.PerspectiveCamera, night: boolean): void {
    const y = v.y + this.liftAt(v.x, v.z);
    if (!this.seen(v.x, y, v.z, 2.5, TAXI, camera)) return;
    this.m.compose(this.p.set(v.x, y, v.z), this.q.setFromEuler(this.e.set(v.pitch, v.heading, 0)), this.s.set(1, 1, 1));
    const seed = this.seed(v);
    const fares = [0.45, 0.8].filter((r) => dice(seed, 999) > r).length;
    for (let i = 0; i <= fares; i++) this.put(this.whole, dice(seed, i), TAXI_SEATS[i]!.x, TAXI_FEET, TAXI_SEATS[i]!.z, 0, 1, INSIDE[night ? 'night' : 'day']);
  }
}

/** The shape of a figure as its joints hold it now. */
function frozen(mesh: THREE.SkinnedMesh): THREE.BufferGeometry {
  const g = mesh.geometry.clone();
  const was = g.getAttribute('position');
  const [at, data] = [new THREE.Vector3(), new Float32Array(was.count * 3)];
  for (let i = 0; i < was.count; i++) mesh.applyBoneTransform(i, at.fromBufferAttribute(was, i)).applyMatrix4(mesh.matrixWorld).toArray(data, i * 3);
  g.setAttribute('position', new THREE.BufferAttribute(data, 3));
  for (const name of ['skinIndex', 'skinWeight', 'tangent']) g.deleteAttribute(name);
  g.morphAttributes = {};
  g.computeVertexNormals();
  return g;
}

/** Only what is above `y`. */
function above(g: THREE.BufferGeometry, y: number): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const n = g.index ? g.index.count : p.count;
  const keep: number[] = [];
  for (let i = 0; i < n; i += 3) {
    const t = [0, 1, 2].map((k) => (g.index ? g.index.getX(i + k) : i + k));
    if (t.every((k) => p.getY(k) > y)) keep.push(...t);
  }
  const out = g.clone();
  out.setIndex(keep);
  return out;
}
