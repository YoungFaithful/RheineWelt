// How the police look: a green and white estate with light bar, officers in green and beige, the
// motorbike, cones, and the helicopter with its light. Livery, uniform, cap, motorbike and
// helicopter are made in code; there is no coat of arms and no real lettering style.
import * as THREE from 'three';
import type { XZ } from '../../core/coords';
import type { Models, VehicleModel } from '../../core/models';
import { builder, painted, softDisc } from '../../core/shapes';
import { CarLamps } from '../../world/night/car-lamps';
import { handsTo } from '../../vehicles/rider';
import type { Unit } from './crew';
import { policeMotorbike } from './motorbike';
import type { Shot } from './shots';
import { dress } from './uniform';

const GREEN = '#0d5c36';
const WHITE = '#e6e9e6';
const BLUE = 0x2a6bff;
const WHEELS = [[-0.79, -1.3], [0.79, -1.3], [-0.79, 1.3], [0.79, 1.3]] as const;
const WHEEL_RADIUS = 0.33;

interface Shown {
  root: THREE.Object3D;
  update(u: Unit, dt: number, time: number): void;
  dispose?(): void;
}

const PISTOL = new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.5 });
/** Seconds the fire of a shot and the dust of where it went are seen. */
const FLASH = { fire: 0.06, dust: 0.45 } as const;

export class PoliceView {
  private shown = new Map<string, Shown>();
  private time = 0;
  private lamps: CarLamps;

  constructor(
    private scene: THREE.Scene,
    private models: Models,
    private standAt: (x: number, z: number) => number | null,
  ) {
    this.lamps = new CarLamps(scene, 10);
    this.flame = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd98a' }));
    this.dust = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: '#a8a296', transparent: true, opacity: 0 }));
    // far below the ground until the first shot, so that their shaders are made while the game loads
    for (const m of [this.flame, this.dust]) {
      m.position.set(0, -500, 0);
      m.frustumCulled = false;
      m.name = 'police shot';
      scene.add(m);
    }
  }

  private flame: THREE.Mesh;
  private dust: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private fired = Infinity;

  /** Fire at the muzzle, dust or bits of rubber where it went. */
  fire(s: Shot): void {
    this.fired = 0;
    this.flame.position.set(s.from.x, s.from.y, s.from.z);
    this.dust.position.set(s.to.x, s.to.y + 0.1, s.to.z);
    this.dust.material.color.set(s.wheel === null ? '#a8a296' : '#2c2c2e');
  }

  private showShot(dt: number): void {
    if (this.fired > FLASH.dust) return;
    this.fired += dt;
    if (this.fired > FLASH.fire) this.flame.position.y = -500;
    const k = Math.min(1, this.fired / FLASH.dust);
    this.dust.scale.setScalar(0.5 + k * 2.5);
    this.dust.material.opacity = 0.7 * (1 - k);
    if (k >= 1) this.dust.position.y = -500;
  }

  update(units: readonly Unit[], dt: number, eye: XZ): void {
    this.time += dt;
    this.showShot(dt);
    this.lamps.begin();
    const now = new Set(units.map((u) => u.id));
    for (const [id, s] of this.shown) {
      if (now.has(id)) continue;
      s.dispose?.();
      this.scene.remove(s.root);
      this.shown.delete(id);
    }
    for (const u of units) {
      let s = this.shown.get(u.id);
      if (!s) {
        s = u.kind === 'foot' ? this.officer(u) : u.kind === 'bike' ? this.bike() : u.kind === 'sky' ? this.helicopter() : this.car(u.kind === 'block');
        this.shown.set(u.id, s);
        this.scene.add(s.root);
      }
      s.root.position.set(u.x, u.y, u.z);
      s.root.rotation.y = u.heading;
      s.update(u, dt, this.time);
      if (u.kind !== 'foot' && u.kind !== 'bike' && u.kind !== 'sky') this.lamps.addObject(s.root, Math.abs(u.speed) < 0.4, eye);
    }
    this.lamps.end();
  }

  private car(block: boolean): Shown {
    const model = this.models.vehicle('streifenwagen', WHITE, WHEEL_RADIUS);
    const root = new THREE.Group();
    root.add(model.root);
    const bar = lightBar();
    let height = 0;
    for (let i = 0; block && i < 4; i++) {
      const c = cone();
      c.position.set(1.7 + i * 0.75, 0, -1.8 + i * 0.5);
      root.add(c);
    }
    return {
      root,
      update(u, _dt, time) {
        if (!height) {
          height = paintLivery(model);
          if (height) {
            bar.group.position.set(0, height, 0.05);
            model.body.add(bar.group);
          }
        }
        placeWheels(model, u);
        model.setLamp('head', u.blue ? 1 : 0.5);
        model.setLamp('tail', 0.6);
        model.setLamp('brake', Math.abs(u.speed) < 0.4 ? 1 : 0);
        bar.blink(u.blue || block, time);
      },
    };
  }

  private officer(u: Unit): Shown {
    const { models } = this;
    const model = models.person(u.look === 'young' ? 'polizist-jung' : 'polizist-aelter', GREEN);
    let now: Unit = u;
    const gun = new THREE.Group();
    const { box } = builder(gun);
    box(0.024, 0.032, 0.17, 0, 0, -0.02, PISTOL);
    box(0.024, 0.09, 0.038, 0, -0.05, 0.045, PISTOL).rotation.x = 0.2;
    gun.visible = false;
    model.root.add(gun);
    const goal = new THREE.Vector3();
    if (model.figure) {
      model.figure.over = () => {
        dress(model, 'patrol');
        if (now.aim) {
          const [s, c] = [Math.sin(now.heading), Math.cos(now.heading)];
          const at = (x: number): THREE.Vector3 => goal.set(now.x + c * x - s * 0.5, now.y + 1.42, now.z - s * x - c * 0.5).clone();
          handsTo(model.root, at(0.02), at(0.08));
        } else if (now.reach) handsTo(model.root, null, goal.set(now.reach.x, now.reach.y, now.reach.z));
      };
    }
    return {
      root: model.root,
      update(next, dt) {
        now = next;
        gun.visible = !!now.aim;
        gun.position.set(0.05, 1.46, -0.65);
        model.setMotion(now.speed < 0.2 ? 'idle' : now.speed < 2.4 ? 'walk' : now.speed < 4.8 ? 'run' : 'sprint', now.speed);
        model.update(dt);
        if (!model.figure) dress(model, 'patrol');
      },
      dispose() {
        if (!model.figure) return;
        model.figure.over = null;
        models.figures.remove(model.figure);
      },
    };
  }

  private bike(): Shown {
    return policeMotorbike(this.scene, this.models, lightBar);
  }

  private helicopter(): Shown {
    const root = new THREE.Group();
    const { add, box } = builder(root);
    const [green, white, dark] = [paint(GREEN, 0.45), paint(WHITE, 0.45), paint('#101418', 0.45)];
    add(new THREE.SphereGeometry(1.25, 20, 14).scale(1, 0.95, 1.9), green, 0, 0, 0);
    add(new THREE.SphereGeometry(1.1, 20, 14).scale(1, 0.8, 1), dark, 0, 0.1, -1.45);
    add(new THREE.CylinderGeometry(0.42, 0.16, 5.4, 12).rotateX(-Math.PI / 2), white, 0, 0.35, 4.4);
    box(0.12, 1.5, 0.8, 0, 0.9, 7, green);
    for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(0.06, 3, 4, 8).rotateX(Math.PI / 2), dark, s * 0.95, -1.65, 0);
    const rotor = new THREE.Group();
    rotor.position.y = 1.55;
    for (const r of [0, Math.PI / 2]) builder(rotor).box(10, 0.05, 0.28, 0, 0, 0, dark).rotation.y = r;
    root.add(rotor);
    const glow = sprite(BLUE, 2.4);
    glow.position.set(0, -1.4, 0.8);
    root.add(glow);
    root.traverse((o) => (o.userData.shadow = 'none'));
    // the light is drawn, not cast: a pale cone in the air and a bright patch on the ground
    const patch = new THREE.Mesh(new THREE.CircleGeometry(8, 40, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: (disc ??= softDisc(128, 0.7, 0.75)), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -80 }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 8, 1, 32, 1, true).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.055, side: THREE.DoubleSide }));
    const outside = new THREE.Group();
    outside.add(patch, beam);
    for (const m of [patch, beam]) m.userData.shadow = 'none';
    root.add(outside);
    const flat = patch.geometry.attributes.position as THREE.BufferAttribute;
    const plain = Float32Array.from(flat.array);
    return {
      root,
      update: (u, dt, time) => {
        rotor.rotation.y += dt * 34;
        glow.visible = time % 1 < 0.12;
        const l = u.light;
        outside.visible = !!l?.on;
        if (!l?.on) return;
        outside.position.set(0, 0, 0);
        outside.rotation.y = -u.heading; // the light does not turn with the machine
        patch.position.set(l.x - u.x, 0, l.z - u.z);
        for (let i = 0; i < flat.count; i++) flat.setY(i, (this.standAt(l.x + plain[i * 3]!, l.z + plain[i * 3 + 2]!) ?? l.y) - u.y + 0.06);
        flat.needsUpdate = true;
        patch.frustumCulled = false;
        const to = new THREE.Vector3(l.x - u.x, l.y - u.y, l.z - u.z);
        beam.scale.set(1, to.length(), 1);
        beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.normalize());
      },
    };
  }
}

// ------------------------------------------------------------------ parts
const paint = (color: string, roughness = 0.5): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness });

function placeWheels(model: VehicleModel, u: Unit): void {
  model.wheels.forEach((w, i) => {
    const [x, z] = WHEELS[i]!;
    w.position.set(x, WHEEL_RADIUS, z);
    w.rotation.set(-u.rolled / WHEEL_RADIUS, i < 2 ? u.steer : 0, 0, 'YXZ');
  });
}

export function lightBar(width = 1.15): { group: THREE.Group; blink(on: boolean, time: number): void } {
  const group = new THREE.Group();
  const { add, box } = builder(group);
  box(width, 0.05, 0.22, 0, 0.04, 0, paint('#c9cdd0'));
  const lamps = [-1, 1].map((s) => {
    const glass = new THREE.MeshStandardMaterial({ color: 0x1740b8, emissive: BLUE, emissiveIntensity: 0, roughness: 0.25 });
    const glow = sprite(BLUE, 1.5);
    glow.position.copy(add(new THREE.CylinderGeometry(0.075, 0.095, 0.14, 16), glass, (s * width) / 2.7, 0.13).position);
    group.add(glow);
    return { glass, glow };
  });
  return {
    group,
    blink(on, time) {
      lamps.forEach(({ glass, glow }, i) => {
        const t = (time * 2.1 + i * 0.5) % 1;
        const lit = on && t < 0.22;
        glass.emissiveIntensity = lit ? 6 : 0;
        glow.visible = lit;
      });
    },
  };
}

function cone(): THREE.Group {
  const g = new THREE.Group();
  const red = paint('#d8401f', 0.7);
  const { add, box } = builder(g);
  add(new THREE.ConeGeometry(0.15, 0.5, 14), red, 0, 0.27);
  add(new THREE.CylinderGeometry(0.075, 0.105, 0.11, 14), paint('#eeeeea', 0.7), 0, 0.27);
  box(0.36, 0.04, 0.36, 0, 0.02, 0, red);
  return g;
}

let disc: THREE.CanvasTexture | null = null;
let halo: THREE.CanvasTexture | null = null;
function sprite(color: number, size: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: (halo ??= softDisc(64, 0.25, 0.35)), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.scale.setScalar(size);
  s.userData.shadow = 'none';
  return s;
}

/** Meshes with the body paint of a vehicle file. */
export function paintedParts(model: VehicleModel): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  model.body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && (m.material.name === 'paint' || m.material.userData['ownPaint'])) out.push(m);
  });
  return out;
}

/** The coat of each car, and the shapes that have the place of the picture in their points, by those of the file. */
const coats = new WeakMap<VehicleModel, { paint: THREE.MeshStandardMaterial; roof: number }>();
const laid = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** What turns further to the side than this belongs to the side of the car. */
const SIDE = 0.55;
/** Splits the triangles of a smooth shape where it turns from the top to the side. */
function cutAtSides(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = g.attributes.normal!;
  const names = Object.keys(g.attributes);
  type Point = number[][];
  const at = (i: number): Point => names.map((k) => Array.from({ length: g.attributes[k]!.itemSize }, (_, q) => g.attributes[k]!.getComponent(i, q)));
  const x = names.indexOf('normal');
  const over = (p: Point): number => Math.abs(p[x]![0]!) - SIDE;
  const out: Point[] = [];
  for (let i = 0; i < normal.count; i += 3) {
    const t = [at(i), at(i + 1), at(i + 2)];
    const up = t.map((p) => over(p) > 0);
    if (up[0] === up[1] && up[1] === up[2]) {
      out.push(...t);
      continue;
    }
    // the corner that is alone on its side of the line
    const k = up[0] === up[1] ? 2 : up[0] === up[2] ? 1 : 0;
    const [a, b, c] = [t[k]!, t[(k + 1) % 3]!, t[(k + 2) % 3]!];
    const between = (p: Point, q: Point): Point => {
      const f = over(p) / (over(p) - over(q));
      return p.map((v, m) => v.map((w, n) => w + (q[m]![n]! - w) * f));
    };
    const [ab, ac] = [between(a, b), between(a, c)];
    out.push(a, ab, ac, ab, b, c, ab, c, ac);
  }
  const made = new THREE.BufferGeometry();
  names.forEach((k, m) => made.setAttribute(k, new THREE.Float32BufferAttribute(out.flatMap((p) => p[m]!), g.attributes[k]!.itemSize)));
  return made;
}

/** Side, side and top of the car as one picture; every triangle takes the part it faces. Returns the height of the roof, 0 while the file is not there. */
export function paintLivery(model: VehicleModel): number {
  if (!model.fromFile) return 0;
  const parts = paintedParts(model);
  if (!parts.length) return 0;
  const coat = coats.get(model);
  if (coat && parts.every((m) => laid.has(m.geometry))) {
    for (const m of parts) [m.geometry, m.material] = [laid.get(m.geometry)!, coat.paint];
    return coat.roof;
  }
  model.body.updateWorldMatrix(true, true);
  const inverse = model.body.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  // on a smooth body the edge of the green runs across the triangles; those of the pack end at the seams
  const round = !!model.body.children[0]?.userData['ownLamps'];
  const flat = parts.map((mesh) => {
    const loose = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const g = round ? cutAtSides(loose) : loose;
    const m = inverse.clone().multiply(mesh.matrixWorld);
    const p = g.attributes.position!;
    const at = Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m));
    for (const v of at) box.expandByPoint(v);
    return { mesh, g, at };
  });
  const map = livery(box);
  const paint = coat?.paint ?? (parts[0]!.material as THREE.MeshStandardMaterial).clone();
  paint.color.set('#ffffff');
  paint.map = map;
  for (const { mesh, g, at } of flat) {
    const uv = new Float32Array(at.length * 2);
    for (let i = 0; i < at.length; i += 3) {
      const [a, b, c] = [at[i]!, at[i + 1]!, at[i + 2]!];
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const side = Math.abs(round ? (g.attributes.normal!.getX(i) + g.attributes.normal!.getX(i + 1) + g.attributes.normal!.getX(i + 2)) / 3 : n.x) > SIDE;
      for (const [k, v] of [a, b, c].entries()) {
        const len = (v.z - box.min.z) / (box.max.z - box.min.z);
        const up = (v.y - box.min.y) / (box.max.y - box.min.y);
        const across = (v.x - box.min.x) / (box.max.x - box.min.x);
        // rows from the top of the picture: left side, right side (both read from front to back or back to front), top
        const [u, w] = side ? (n.x < 0 ? [len, 0.25 - up * 0.25] : [1 - len, 0.5 - up * 0.25]) : [len, 0.5 + across * 0.5];
        uv[(i + k) * 2] = u;
        uv[(i + k) * 2 + 1] = 1 - w;
      }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    laid.set(mesh.geometry, g);
    mesh.geometry = g;
    mesh.material = paint;
  }
  coats.set(model, { paint, roof: coat?.roof ?? box.max.y });
  model.reshaped ??= () => void paintLivery(model); // its finer shape comes without the picture
  return box.max.y;
}

let liveryMap: THREE.CanvasTexture | null = null;
function livery(box: THREE.Box3): THREE.CanvasTexture {
  if (liveryMap) return liveryMap;
  return (liveryMap = painted(2048, 2048, true, (g) => {
    g.fillStyle = WHITE;
    g.fillRect(0, 0, 2048, 2048);
    const length = box.max.z - box.min.z;
    const at = (z: number): number => ((z - box.min.z) / length) * 2048;
    const [from, to] = [at(-0.95), at(1.15)];
    const h = 512;
    for (const right of [0, 1]) {
      const y = right * h;
      g.fillStyle = GREEN;
      const x0 = right ? 2048 - to : from;
      g.fillRect(x0, y + h * 0.36, to - from, h * 0.52);
      g.fillStyle = WHITE;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      // letters keep their shape: the side is `length` metres on 2048 and the height on 512 pixels
      g.save();
      g.translate(x0 + (to - from) / 2, y + h * 0.56);
      g.scale(2048 / length / (512 / (box.max.y - box.min.y)), 1);
      g.font = `700 ${h * 0.17}px Helvetica, Arial, sans-serif`;
      g.fillText('POLIZEI', 0, 0);
      g.restore();
    }
    // from above: the bonnet and the tail are green
    g.fillStyle = GREEN;
    g.fillRect(0, 1024, at(-0.95), 1024);
    g.fillRect(at(1.75), 1024, 2048, 1024);
  }));
}
