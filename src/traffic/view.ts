// The picture of the traffic: every kind of vehicle is drawn all at once (instances), near ones in full
// with turning wheels and lamps, far ones as a simple shape. At night far lamps are points of light.
import * as THREE from 'three';
import { colourOfOne, forTraffic } from '../vehicles/paint';
import type { Models } from '../core/models';
import { CarLamps } from '../world/night/car-lamps';
import { lampOn, seedOf } from '../world/night/dark';
import { lampSpots, type LampSpots } from '../world/night/lamp-spots';
import { shapeOf } from './shapes';
import { inFull } from '../world/near-cars';
import { inMirrors, mirrorView, notInMirrors } from '../world/mirror-view';
import type { Kind, Vehicle } from './sim';

const NONE: readonly Vehicle[] = [];
const WHITE = new THREE.Color(1, 1, 1);

interface Part {
  mesh: THREE.InstancedMesh;
  /** 'body', or the wheel it belongs to. */
  on: string;
  /** Lamp name and whether this is the lit copy; null = no lamp. */
  lamp: { name: string; lit: boolean } | null;
  paint: boolean;
}
interface Drawn {
  near: Part[];
  far: Part[];
  wheels: Map<string, THREE.Vector3>;
  radius: number;
  /** How many of each are in this picture. */
  full: number;
  plain: number;
  spots: LampSpots | null;
}

/** All meshes of one material and one moving part as one shape, in the vehicle's own frame. */
function join(meshes: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]): THREE.BufferGeometry {
  const first = meshes[0]!.mesh.geometry;
  const names = Object.keys(first.attributes).filter((n) => meshes.every((m) => m.mesh.geometry.getAttribute(n)));
  const count = meshes.reduce((n, m) => n + m.mesh.geometry.getAttribute('position').count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const size = first.getAttribute(name).itemSize;
    const data = new Float32Array(count * size);
    let k = 0;
    const v = new THREE.Vector3();
    for (const { mesh, matrix } of meshes) {
      const a = mesh.geometry.getAttribute(name);
      const normals = new THREE.Matrix3().getNormalMatrix(matrix);
      for (let i = 0; i < a.count; i++) {
        if (name === 'position' || name === 'normal') {
          v.set(a.getX(i), a.getY(i), a.getZ(i));
          if (name === 'position') v.applyMatrix4(matrix);
          else v.applyMatrix3(normals).normalize();
          data[k++] = v.x;
          data[k++] = v.y;
          data[k++] = v.z;
        } else for (let c = 0; c < size; c++) data[k++] = a.getComponent(i, c);
      }
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  const index: number[] = [];
  let base = 0;
  for (const { mesh } of meshes) {
    const { index: i } = mesh.geometry;
    const n = mesh.geometry.getAttribute('position').count;
    for (let k = 0; k < (i ? i.count : n); k++) index.push(base + (i ? i.getX(k) : k));
    base += n;
  }
  out.setIndex(index);
  return out;
}

export class TrafficView {
  readonly group = new THREE.Group();
  readonly stats = { near: 0, far: 0, meshes: 0 };
  /** Metres to which vehicles are drawn in full; a photo (src/photo/) sets it higher. */
  fullWithin: number | null = null;
  private drawn = new Map<string, Drawn>();
  private frustum = new THREE.Frustum();
  private lamps: CarLamps;
  private colours = new Map<string, THREE.Color>();
  private m = new THREE.Matrix4();
  private w = new THREE.Matrix4();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private sphere = new THREE.Sphere();
  private clock = 0;
  /** Drawn in full in the last picture: they stay so until they are 5 % farther away. */
  private close = new WeakSet<Vehicle>();

  constructor(
    scene: THREE.Scene,
    private most: number,
    private liftAt: (x: number, z: number) => number = () => 0,
    /** Room for so many plain ones of each kind; `most` is for the full shape. */
    private mostFar = most,
  ) {
    this.group.name = 'traffic';
    this.lamps = new CarLamps(scene, most);
    scene.add(this.group);
    notInMirrors(() => (mirrorView.apart ? [...this.drawn.values()].flatMap((d) => d.near.map((p) => p.mesh)) : []));
  }

  async load(models: Models, kinds: readonly Kind[]): Promise<string[]> {
    const missing: string[] = [];
    await Promise.all(
      kinds.map(async (k) => {
        const l = shapeOf(k.id) ?? (await models.vehicleLevels(k.id));
        if (l) this.add(k, l.near, l.far);
        else missing.push(k.id);
      }),
    );
    return missing;
  }

  private add(kind: Kind, near: THREE.Object3D, far: THREE.Object3D): void {
    const wheels = new Map<string, THREE.Vector3>();
    const parts = (file: THREE.Object3D, full: boolean): Part[] => {
      file.updateMatrixWorld(true);
      const sets = new Map<string, { on: string; material: THREE.MeshStandardMaterial; meshes: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] }>();
      file.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        let on = 'body';
        const matrix = mesh.matrixWorld.clone();
        if (full) {
          let up: THREE.Object3D | null = mesh;
          while (up && !/^wheel_[fr][lr]\d?$/.test(up.name)) up = up.parent;
          if (up) {
            // both wheels of a rear axle turn as one about it; a second and third one are numbered
            on = up.name.startsWith('wheel_r') ? `rear${up.name.slice(8)}` : up.name;
            const at = new THREE.Vector3().setFromMatrixPosition(up.matrixWorld);
            if (on.startsWith('rear')) at.x = 0;
            wheels.set(on, at);
            matrix.premultiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
          }
        }
        const material = mesh.material as THREE.MeshStandardMaterial;
        const key = `${on} ${material.uuid}`;
        if (!sets.has(key)) sets.set(key, { on, material, meshes: [] });
        sets.get(key)!.meshes.push({ mesh, matrix });
      });
      return [...sets.values()].flatMap(({ on, material, meshes }) => {
        const geometry = join(meshes);
        const paint = material.name === 'paint' && kind.colours !== null;
        const lamp = (material.userData.night as string | undefined) ?? null;
        const make = (lit: boolean): Part => {
          const m = material.clone();
          if (paint) m.color.copy(WHITE); // the colour comes with each vehicle
          const coated = forTraffic(m, full);
          if (lamp) m.emissiveIntensity = lit ? ((material.userData.nightIntensity as number | undefined) ?? 1) : 0;
          const mesh = new THREE.InstancedMesh(geometry, m, full ? this.most : this.mostFar);
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          mesh.count = 0;
          mesh.visible = false;
          mesh.frustumCulled = false; // only vehicles in view are put in
          if (material.name === 'contact_shadow') {
            mesh.userData.shadow = 'none';
            Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -60, depthWrite: false }); // over the bumps of the road
          } else mesh.userData.shadow = on === 'body' && !lamp && !material.transparent && /^(paint|far|trim|plastic)$/.test(material.name) ? 'both' : 'receive';
          if (coated) mesh.setColorAt(0, WHITE);
          this.group.add(mesh);
          return { mesh, on, lamp: lamp ? { name: lamp, lit } : null, paint };
        };
        return lamp ? [make(false), make(true)] : [make(false)];
      });
    };
    this.drawn.set(kind.id, { near: parts(near, true), far: parts(far, false), wheels, radius: kind.length / 2 + 1, full: 0, plain: 0, spots: lampSpots(near) });
  }

  private colour(hex: string): THREE.Color {
    let c = this.colours.get(hex);
    if (!c) this.colours.set(hex, (c = colourOfOne(hex)));
    return c;
  }

  /** Is this lamp burning? */
  private lit(v: Vehicle, lamp: string): boolean {
    switch (lamp) {
      case 'brake': return v.braking;
      case 'head': case 'tail': case 'roof': case 'cabin': return lampOn(seedOf(v.id)) > 0.5; // each driver at his own moment
      case 'led': return true;
      case 'ind_l': return v.turning < 0 && this.clock % 0.75 < 0.4;
      case 'ind_r': return v.turning > 0 && this.clock % 0.75 < 0.4;
      default: return false;
    }
  }

  update(vehicles: readonly Vehicle[], camera: THREE.PerspectiveCamera, dt: number, more: readonly Vehicle[] = NONE): void {
    this.clock += dt;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const d of this.drawn.values()) {
      d.full = d.plain = 0;
      for (const list of [d.near, d.far]) for (const p of list) p.mesh.count = 0;
    }
    this.stats.near = this.stats.far = this.stats.meshes = 0;
    this.lamps.begin();
    const n = vehicles.length;
    for (let k = 0; k < n + more.length; k++) {
      const v = k < n ? vehicles[k]! : more[k - n]!;
      if (v.hidden) continue;
      const d = this.drawn.get(v.kind.id);
      if (!d) continue;
      const y = v.y + this.liftAt(v.x, v.z);
      const away = Math.hypot(v.x - camera.position.x, v.z - camera.position.z);
      this.sphere.center.set(v.x, y + 1, v.z);
      // shadows of vehicles just outside the picture may fall into it
      this.sphere.radius = d.radius + (away < 40 ? 6 : 0);
      const ahead = this.frustum.intersectsSphere(this.sphere);
      if (!ahead && !inMirrors(v.x, v.z, d.radius, 130)) continue;
      const full = ahead && away < (Math.max(this.fullWithin ?? 0, inFull(v.kind.height)) + d.radius - 3) * (this.close.has(v) ? 1.05 : 1) && ++d.full <= this.most;
      if (full) this.close.add(v);
      else this.close.delete(v);
      if (!full && ++d.plain > this.mostFar) continue;
      this.stats[full ? 'near' : 'far']++;
      this.m.compose(this.p.set(v.x, y, v.z), this.q.setFromEuler(this.e.set(v.pitch, v.heading, 0)), this.one);
      for (const part of full ? d.near : d.far) {
        if (part.lamp && part.lamp.lit !== this.lit(v, part.lamp.name)) continue;
        const i = part.mesh.count++;
        if (part.on === 'body') part.mesh.setMatrixAt(i, this.m);
        else {
          const roll = -v.rolled / d.wheels.get(part.on)!.y;
          this.w.compose(d.wheels.get(part.on)!, this.q.setFromEuler(this.e.set(roll, part.on.startsWith('rear') ? 0 : v.steer, 0)), this.one);
          part.mesh.setMatrixAt(i, this.w.premultiply(this.m));
        }
        if (part.paint) part.mesh.setColorAt(i, this.colour(v.colour ?? '#ffffff'));
      }
      this.lamps.add(this.m, d.spots, v.braking, camera.position, 1, seedOf(v.id));
    }
    this.lamps.end();
    for (const d of this.drawn.values()) {
      for (const list of [d.near, d.far]) {
        for (const { mesh } of list) {
          mesh.visible = mesh.count > 0;
          if (!mesh.visible) continue;
          this.stats.meshes++;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    }
  }
}
