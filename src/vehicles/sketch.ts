// Vehicles built in code: plain shapes, merged to one mesh per material. Metres, y up, facing −z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isOn } from '../core/switches';
import { shadeUnder } from './shade';
import { CarGlass, CarLens, CarMetal, carPaint } from './paint';

export type V3 = readonly [number, number, number];

const std = (color: number, roughness: number, metalness = 0, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });

/** Shared by all vehicles made here; a body colour is made per vehicle with `paint`. */
export const MAT = {
  rubber: std(0x17171a, 0.92),
  black: std(0x232427, 0.7),
  frame: std(0x33363b, 0.6, 0.3),
  steel: new CarMetal({ color: 0xb2b6b9, roughness: 0.22, metalness: 0.95 }),
  dullSteel: std(0x7e8386, 0.55, 0.6),
  engine: std(0x5b5f63, 0.5, 0.6),
  seat: std(0x1f2023, 0.85),
  cream: std(0xd9d3c0, 0.5),
  white: std(0xd8dad8, 0.5),
  red: std(0xa3211c, 0.45),
  wood: std(0x8a6239, 0.75),
  darkWood: std(0x5a3d25, 0.8),
  interior: std(0x4a4c50, 0.9),
  glass: new CarGlass({ name: 'glass', color: 0x10181b, roughness: 0.03, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }),
  darkGlass: new CarMetal({ color: 0x0b0f12, roughness: 0.04, metalness: 0.1 }),
  lampWhite: new CarLens({ color: 0xf3f1e6, roughness: 0.06, emissive: 0xfff2cf, emissiveIntensity: 0.25 }),
  lampRed: new CarLens({ color: 0xa01512, roughness: 0.06, emissive: 0xff1a10, emissiveIntensity: 0.12 }),
  lampAmber: new CarLens({ color: 0xd07a12, roughness: 0.06 }),
  plate: std(0xe9e9e4, 0.5),
  bellows: std(0x1c1d1f, 0.95),
} as const;
/** Found again when the vehicle is repainted (src/game/street/view.ts). */
export const paint = (color: number, metalness = 0.15): THREE.MeshStandardMaterial => {
  return carPaint(color, metalness > 0.3);
};

/** A German number plate of the time, drawn here: black on white, a blue field with a D. In a test without a page it stays blank. */
const plateLooks = new Map<string, THREE.Material>();
export function plateLook(text: string): THREE.Material {
  const known = plateLooks.get(text);
  if (known) return known;
  if (typeof document === 'undefined') return MAT.plate;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 110;
  const g = c.getContext('2d')!;
  g.fillStyle = '#eceae2';
  g.fillRect(0, 0, 512, 110);
  g.fillStyle = '#123a8c';
  g.fillRect(6, 6, 42, 98);
  g.strokeStyle = '#111';
  g.lineWidth = 5;
  g.strokeRect(5, 5, 502, 100);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.font = '700 30px Arial, sans-serif';
  g.fillText('D', 27, 80);
  g.fillStyle = '#131313';
  g.font = '700 84px "Arial Narrow", Arial, sans-serif';
  g.fillText(text, 276, 60, 430);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ name: 'plate', map, roughness: 0.4 });
  plateLooks.set(text, m);
  return m;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Sketch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private prints = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(mat: THREE.Material, g: THREE.BufferGeometry, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]): this {
    const flat = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    flat.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(turn[0], turn[1], turn[2], 'YXZ')), new THREE.Vector3(1, 1, 1)));
    const list = this.parts.get(mat);
    if (list) list.push(flat);
    else this.parts.set(mat, [flat]);
    return this;
  }

  /** `round` = radius of the edges. */
  box(mat: THREE.Material, size: V3, at: V3, turn?: V3, round = 0, steps = 2): this {
    const r = Math.min(round, ...size.map((s) => s / 2 - 1e-3));
    return this.add(mat, r > 0 ? new RoundedBoxGeometry(...size, steps, r) : new THREE.BoxGeometry(...size), at, turn);
  }

  tube(mat: THREE.Material, a: V3, b: V3, r: number, sides = 8, rb = r): this {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const g = new THREE.CylinderGeometry(rb, r, p.distanceTo(q), sides);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, q.clone().sub(p).normalize()));
    return this.add(mat, g, p.add(q).multiplyScalar(0.5).toArray() as [number, number, number]);
  }

  /** A bent tube through the points. */
  pipe(mat: THREE.Material, points: V3[], r: number, sides = 8): this {
    return this.add(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.2), points.length * 5, r, sides));
  }

  /** Disc or drum with its axle along x. */
  drum(mat: THREE.Material, r: number, width: number, at: V3, sides = 20): this {
    return this.add(mat, new THREE.CylinderGeometry(r, r, width, sides).rotateZ(Math.PI / 2), at);
  }

  ball(mat: THREE.Material, r: V3, at: V3, turn?: V3, detail = 14): this {
    return this.add(mat, new THREE.SphereGeometry(1, detail, Math.round(detail * 0.7)).scale(...r), at, turn);
  }

  /** Ring with its axle along x (tyres, rims, mudguards by `arc` starting at `from`, 0 = to the back, going up). */
  ring(mat: THREE.Material, r: number, thick: number, at: V3, arc = Math.PI * 2, from = 0, sides = 28, wide = thick): this {
    const g = new THREE.TorusGeometry(r, thick, 8, Math.max(6, Math.round((sides * arc) / 6.28)), arc).rotateZ(from).scale(1, 1, wide / thick).rotateY(-Math.PI / 2);
    return this.add(mat, g, at);
  }

  /** A shape [z, y] of the side view, `width` metres thick across x. */
  slab(mat: THREE.Material, outline: readonly (readonly [number, number])[], width: number, x = 0, bevel = 0): this {
    const s = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1 });
    return this.add(mat, g.translate(0, 0, -width / 2 + bevel).rotateY(Math.PI / 2), [x, 0, 0]);
  }

  /** A flat picture: `turn` 0 = seen from the front (it faces −z), π = from behind. */
  print(mat: THREE.Material, wide: number, high: number, at: V3, turn: V3 = [0, 0, 0]): this {
    const g = new THREE.PlaneGeometry(wide, high).rotateY(Math.PI);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(turn[0], turn[1], turn[2], 'YXZ')), new THREE.Vector3(1, 1, 1)));
    this.prints.set(mat, [...(this.prints.get(mat) ?? []), g]);
    return this;
  }

  /** Gives the plates that lie in the curve of the body (cut out with `MAT.plate`) this picture, front and rear. */
  letter(look: THREE.Material, wide: number): this {
    const list = this.parts.get(MAT.plate);
    if (!list || look === MAT.plate) return this;
    this.parts.delete(MAT.plate);
    for (const g of list) {
      const at = g.getAttribute('position');
      const uv = new Float32Array(at.count * 2);
      for (const front of [true, false]) {
        const own = Array.from({ length: at.count }, (_, i) => i).filter((i) => at.getZ(i) < 0 === front);
        const ys = own.map((i) => at.getY(i));
        const low = Math.min(...ys);
        const high = Math.max(...ys) - low || 1;
        for (const i of own) uv.set([0.5 + ((front ? -1 : 1) * at.getX(i)) / wide, (at.getY(i) - low) / high], i * 2);
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    this.prints.set(look, [...(this.prints.get(look) ?? []), ...list]);
    return this;
  }

  build(name = ''): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, list] of this.parts) {
      let shape = mergeGeometries(list);
      // body paint shares its points: a dent then bends the metal smoothly instead of breaking it into flat pieces (src/crash/dents.ts)
      if (mat.userData['paint'] && !shape.index) {
        shape.deleteAttribute('uv');
        shape = mergeVertices(shape, 1e-4);
      }
      // white for now: where a crash scratches the paint, its points turn dark (src/crash/dents.ts)
      if (mat.vertexColors) shape.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(shape.getAttribute('position').count * 4).fill(255), 4, true));
      const mesh = new THREE.Mesh(shape, mat);
      if (mat === MAT.glass) mesh.renderOrder = 1;
      group.add(mesh);
    }
    for (const [mat, list] of this.prints) group.add(new THREE.Mesh(mergeGeometries(list), mat));
    return group;
  }
}

/** Spoked wheel with a tyre, origin in the hub, axle along x. */
export function spokedWheel(r: number, tyre: number, spokes: number, rim: THREE.Material = MAT.steel, hub = 0.03, wide = 0.1): THREE.Group {
  const s = new Sketch().ring(MAT.rubber, r - tyre, tyre, [0, 0, 0], Math.PI * 2, 0, 36).ring(rim, r - tyre * 2, tyre * 0.45, [0, 0, 0], Math.PI * 2, 0, 36, tyre * 0.75).drum(rim, hub, wide, [0, 0, 0], 10);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const side = i % 2 ? 1 : -1;
    const b = a + (i % 4 < 2 ? 0.35 : -0.35);
    s.tube(rim, [side * wide * 0.4, Math.cos(b) * hub, Math.sin(b) * hub], [0, Math.cos(a) * (r - tyre * 2), Math.sin(a) * (r - tyre * 2)], 0.0016, 3);
  }
  return s.build('wheel');
}

/** Lorry and bus wheel, origin in the hub: steel rim with hand holes and bolts, bulging in front, dished behind; `twin` = two tyres side by side. */
export function truckWheel(r: number, width: number, twin: boolean, side: number): THREE.Group {
  const s = new Sketch();
  const rim = r * 0.6;
  const turned = (mat: THREE.Material, outline: readonly (readonly [number, number])[], x: number, sides = 40): void =>
    void s.add(mat, new THREE.LatheGeometry(outline.map(([q, y]) => new THREE.Vector2(q, y)), sides).rotateZ(-Math.PI / 2), [x, 0, 0], [0, side > 0 ? 0 : Math.PI, 0]);
  const h = width / 2;
  for (const x of twin ? [-0.15 * side, 0.15 * side] : [0]) {
    turned(MAT.rubber, [[rim, -h * 0.8], [r * 0.8, -h], [r * 0.95, -h * 0.9], [r, -h * 0.72], [r, h * 0.72], [r * 0.95, h * 0.9], [r * 0.93, h * 0.98], [r * 0.8, h], [rim, h * 0.8]], x);
    // grooves round the tread
    for (const g of [-0.36, 0, 0.36]) s.add(MAT.bellows, new THREE.CylinderGeometry(r + 0.001, r + 0.001, 0.012, 40, 1, true).rotateZ(Math.PI / 2), [x + g * width, 0, 0]);
  }
  const out = side * (h * 0.8 + (twin ? 0.15 : 0));
  const deep = twin ? -0.13 : 0.035;
  turned(MAT.white, [[rim + 0.012, 0.012], [rim, 0.016], [rim * 0.93, 0], [rim * 0.88, -0.035], [rim * 0.84, deep * 0.55], [rim * 0.7, deep], [rim * 0.42, deep], [rim * 0.4, deep + 0.01]], out);
  turned(MAT.dullSteel, [[rim * 0.42, 0], [rim * 0.4, 0.05], [rim * 0.33, twin ? 0.13 : 0.075], [rim * 0.12, twin ? 0.15 : 0.09], [0.001, twin ? 0.15 : 0.09]], out + side * deep, 28);
  for (let i = 0; i < 10; i++) {
    const [y, z] = [Math.cos((i * Math.PI) / 5), Math.sin((i * Math.PI) / 5)];
    s.drum(MAT.dullSteel, 0.017, 0.045, [out + side * (deep + 0.012), y * rim * 0.55, z * rim * 0.55], 6).drum(MAT.bellows, 0.024, 0.006, [out + side * (deep * 0.82 + 0.002), y * rim * 0.77, z * rim * 0.77], 12);
  }
  return s.build('wheel');
}

/** Soft dark patch on the ground, so that a vehicle does not float in the picture; with its axles (metres behind the middle) the calculated shade. */
export function groundShadow(width: number, length: number, axles?: readonly number[]): THREE.Mesh {
  if (axles && isOn('carShade')) return shadeUnder({ half: [(width - 0.8) / 2, (length - 0.75) / 2], middle: 0, clear: width > 2.8 ? 0.35 : 0.19, tyres: [(width - 0.8) / 2 - 0.14, axles[0]!, axles[axles.length - 1]!] });
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const [x, y] = [((i % n) + 0.5) / n * 2 - 1, (Math.floor(i / n) + 0.5) / n * 2 - 1];
    const d = Math.max(0, 1 - Math.hypot(Math.max(0, Math.abs(x) - 0.45) / 0.55, Math.max(0, Math.abs(y) - 0.6) / 0.4));
    data[i * 4 + 3] = Math.round(130 * d * d * (3 - 2 * d));
  }
  const map = new THREE.DataTexture(data, n, n);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -60 }));
  mesh.position.y = 0.02;
  mesh.userData.shadow = 'none';
  return mesh;
}
