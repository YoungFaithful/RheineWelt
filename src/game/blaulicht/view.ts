// How the police look: a green and white estate with light bar, officers in green and beige, the
// motorbike, cones, and the helicopter with its light. Livery, uniform, cap, motorbike and
// helicopter are made in code; there is no coat of arms and no real lettering style.
import * as THREE from 'three';
import type { XZ } from '../../core/coords';
import type { Models, PersonModel, VehicleModel } from '../../core/models';
import { builder, painted, softDisc } from '../../core/shapes';
import { CarLamps } from '../../world/night/car-lamps';
import type { Unit } from './crew';

const GREEN = '#0d5c36';
const WHITE = '#e6e9e6';
const BLUE = 0x2a6bff;
const WHEELS = [[-0.79, -1.3], [0.79, -1.3], [-0.79, 1.3], [0.79, 1.3]] as const;
const WHEEL_RADIUS = 0.33;

interface Shown {
  root: THREE.Object3D;
  update(u: Unit, dt: number, time: number): void;
}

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
  }

  update(units: readonly Unit[], dt: number, eye: XZ): void {
    this.time += dt;
    this.lamps.begin();
    const now = new Set(units.map((u) => u.id));
    for (const [id, s] of this.shown) {
      if (now.has(id)) continue;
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
    const model = this.models.person(u.look === 'young' ? 'polizist-jung' : 'polizist-aelter', GREEN);
    let dressed = false;
    return {
      root: model.root,
      update(now, dt) {
        dressed ||= dress(model);
        model.setMotion(now.speed < 0.2 ? 'idle' : now.speed < 2.4 ? 'walk' : now.speed < 4.8 ? 'run' : 'sprint', now.speed);
        model.update(dt);
      },
    };
  }

  private bike(): Shown {
    const root = new THREE.Group();
    const lean = new THREE.Group();
    root.add(lean);
    const { add, box } = builder(lean);
    const [white, green, dark, beige, skin] = [paint(WHITE), paint(GREEN), paint('#15171a', 0.8), paint('#b7a582', 0.9), paint('#c98f6c', 0.8)];
    const tyre = new THREE.TorusGeometry(0.27, 0.07, 10, 26).rotateY(Math.PI / 2);
    const wheels = [add(tyre, dark, 0, 0.33, -0.72), add(tyre, dark, 0, 0.33, 0.7)];
    box(0.3, 0.34, 0.8, 0, 0.5, 0, dark);
    add(new THREE.CapsuleGeometry(0.19, 0.42, 6, 12).rotateX(Math.PI / 2), white, 0, 0.87, -0.2);
    box(0.42, 0.5, 0.16, 0, 1.0, -0.62, white).rotation.x = -0.35;
    box(0.28, 0.1, 0.75, 0, 0.84, 0.35, dark);
    for (const s of [-1, 1]) {
      box(0.18, 0.32, 0.45, s * 0.33, 0.68, 0.62, green);
      add(new THREE.CapsuleGeometry(0.085, 0.42, 4, 8), beige, s * 0.21, 0.78, 0.03, 1.25);
      add(new THREE.CapsuleGeometry(0.07, 0.4, 4, 8), dark, s * 0.24, 0.45, -0.1, -0.2);
      add(new THREE.CapsuleGeometry(0.06, 0.45, 4, 8), green, s * 0.26, 1.2, -0.17, 1.0);
    }
    add(new THREE.CapsuleGeometry(0.19, 0.42, 6, 12), green, 0, 1.2, 0.18, -0.18);
    add(new THREE.SphereGeometry(0.1, 12, 10), skin, 0, 1.6, 0.02);
    add(new THREE.SphereGeometry(0.155, 18, 14), white, 0, 1.66, 0.06);
    for (const o of lean.children) o.castShadow = true;
    const bar = lightBar(0.35);
    bar.group.position.set(0, 1.0, 0.8);
    lean.add(bar.group);
    return {
      root,
      update(u, _dt, time) {
        lean.rotation.z = -Math.max(-0.45, Math.min(0.45, u.steer * u.speed * 0.09)) * -1;
        for (const w of wheels) w.rotation.x = -u.rolled / WHEEL_RADIUS;
        bar.blink(u.blue, time);
      },
    };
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

/** Side, side and top of the car as one picture; every triangle takes the part it faces. Returns the height of the roof, 0 while the file is not there. */
export function paintLivery(model: VehicleModel): number {
  if (!model.fromFile) return 0;
  const parts = paintedParts(model);
  if (!parts.length) return 0;
  model.body.updateWorldMatrix(true, true);
  const inverse = model.body.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const flat = parts.map((mesh) => {
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const m = inverse.clone().multiply(mesh.matrixWorld);
    const p = g.attributes.position!;
    const at = Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m));
    for (const v of at) box.expandByPoint(v);
    return { mesh, g, at };
  });
  const map = livery(box);
  for (const { mesh, g, at } of flat) {
    const uv = new Float32Array(at.length * 2);
    for (let i = 0; i < at.length; i += 3) {
      const [a, b, c] = [at[i]!, at[i + 1]!, at[i + 2]!];
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const side = Math.abs(n.x) > 0.55;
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
    mesh.geometry = g;
    const paint = (mesh.material as THREE.MeshStandardMaterial).clone();
    paint.color.set('#ffffff');
    paint.map = map;
    mesh.material = paint;
  }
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

const recoloured = new Map<string, THREE.CanvasTexture>();
/** A copy of a picture with every pixel changed; one copy per name. */
export function recolour(name: string, map: THREE.Texture, change: (r: number, g: number, b: number) => [number, number, number]): THREE.CanvasTexture {
  const have = recoloured.get(name);
  if (have) return have;
  const image = map.image as CanvasImageSource & { width: number; height: number };
  const c = document.createElement('canvas');
  c.width = image.width;
  c.height = image.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) [d.data[i], d.data[i + 1], d.data[i + 2]] = change(d.data[i]!, d.data[i + 1]!, d.data[i + 2]!);
  g.putImageData(d, 0, 0);
  const out = new THREE.CanvasTexture(c);
  out.colorSpace = map.colorSpace;
  out.flipY = map.flipY;
  out.wrapS = map.wrapS;
  out.wrapT = map.wrapT;
  out.anisotropy = map.anisotropy;
  recoloured.set(name, out);
  return out;
}

export function bodyMaterials(root: THREE.Object3D, set: (mesh: THREE.Mesh, material: THREE.MeshStandardMaterial) => void): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && /_body$/.test(m.material.name)) set(m, m.material as THREE.MeshStandardMaterial);
  });
}

/** Trousers beige, jacket or shirt green, skin as it is; and a cap. */
function dress(model: PersonModel): boolean {
  if (!model.fromFile) return false;
  bodyMaterials(model.root, (mesh, material) => {
    if (!material.map) return;
    const copy = material.clone();
    copy.map = recolour(`uniform ${material.name}`, material.map, (r, g, b) => {
      const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      if (r > b * 1.25 && r > 70) return [r, g, b]; // skin and leather
      if (b > r * 1.12) return [60 + light * 330, 52 + light * 300, 36 + light * 235].map((v) => Math.min(205, v)) as [number, number, number]; // jeans
      return [18 + light * 60, 42 + light * 105, 26 + light * 72]; // grey and white cloth
    });
    mesh.material = copy;
  });
  const head = model.root.getObjectByName('Head');
  if (head) {
    const cap = new THREE.Group();
    const { add } = builder(cap);
    add(new THREE.CylinderGeometry(0.135, 0.105, 0.07, 22), paint('#14452c', 0.9), 0, 0.06);
    add(new THREE.CylinderGeometry(0.106, 0.106, 0.05, 22), paint('#0c1a13', 0.8));
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 22, 1, false, Math.PI * 0.6, Math.PI * 0.8).scale(1, 1, 1.35), paint('#0a0d0b', 0.35), 0, -0.02, -0.03, -0.15);
    // upright on the head in the rest pose, whatever way the joint is turned
    model.root.updateWorldMatrix(true, true);
    const at = head.getWorldPosition(new THREE.Vector3());
    const rootTurn = model.root.getWorldQuaternion(new THREE.Quaternion());
    at.y += 0.165;
    cap.position.copy(at.add(new THREE.Vector3(0, 0, -0.02).applyQuaternion(rootTurn)));
    cap.quaternion.copy(rootTurn);
    cap.updateMatrixWorld(true);
    head.attach(cap);
  }
  return true;
}
