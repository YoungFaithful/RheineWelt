// What a car looks like, as points on its surface in the vehicle's frame (origin on the ground between the
// wheels, front is −z), whether it is made in code or comes from a file; and how far a point stands outside it.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import type { VehicleKind } from '../../../src/vehicles/kinds';

const STEP = 0.02;
const EDGE = 0.012;
const NUMBERS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
interface File {
  accessors: { bufferView: number; byteOffset?: number; componentType: keyof typeof NUMBERS; count: number; type: string; normalized?: boolean }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
  meshes: { primitives: { attributes: { POSITION: number }; indices?: number }[] }[];
  nodes: { name?: string; mesh?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  scenes: { nodes: number[] }[];
}

/** The shapes of a model file, without its pictures. */
function fromFile(path: string): THREE.Object3D {
  const data = readFileSync(path);
  const json = data.readUInt32LE(12);
  const file = JSON.parse(data.toString('utf8', 20, 20 + json)) as File;
  const bin = 28 + json;
  const read = (i: number, size: number): number[] => {
    const a = file.accessors[i]!;
    const view = file.bufferViews[a.bufferView]!;
    const type = NUMBERS[a.componentType];
    const wide = type.BYTES_PER_ELEMENT;
    const most = a.normalized ? (a.componentType === 5122 ? 32767 : a.componentType === 5120 ? 127 : a.componentType === 5123 ? 65535 : 255) : 1;
    const out: number[] = [];
    for (let k = 0; k < a.count; k++) {
      const at = bin + (view.byteOffset ?? 0) + (a.byteOffset ?? 0) + k * (view.byteStride ?? wide * size);
      out.push(...Array.from(new type(new Uint8Array(data.subarray(at, at + wide * size)).buffer), (v) => v / most));
    }
    return out;
  };
  const node = (i: number): THREE.Object3D => {
    const n = file.nodes[i]!;
    const o = new THREE.Group();
    o.name = n.name ?? '';
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    for (const p of n.mesh === undefined ? [] : file.meshes[n.mesh]!.primitives) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(read(p.attributes.POSITION, 3), 3));
      if (p.indices !== undefined) g.setIndex(read(p.indices, 1));
      const m = new THREE.Mesh(g);
      m.name = o.name;
      o.add(m);
    }
    for (const c of n.children ?? []) o.add(node(c));
    return o;
  };
  const root = new THREE.Group();
  for (const i of file.scenes[0]!.nodes) root.add(node(i));
  return root;
}

export interface Drawn {
  points: THREE.Vector3[];
  /** Metres by which a point stands clear of the drawn car; 0 inside its outline, 0.4 at most. */
  outside(p: THREE.Vector3): number;
  /** Highest point at this place seen from above, half the width at this height and length; −Infinity where there is nothing. */
  top(x: number, z: number): number;
  half(y: number, z: number): number;
}

/** Without mirrors, aerials, wipers, the shadow on the ground and what is carried on the roof. */
export function drawnOf(kind: VehicleKind): Drawn {
  const { profile } = kind;
  const manifest = JSON.parse(readFileSync('public/models/manifest.json', 'utf8')) as { vehicles: Record<string, { file: string; scale?: number }> };
  const file = manifest.vehicles[profile.model];
  let root: THREE.Object3D;
  if (file) {
    root = fromFile(`public/models/${file.file}`);
    root.scale.setScalar(file.scale ?? 1);
  } else {
    const v = kind.view(null as never);
    root = v.root;
    for (const n of ['roof_tent_closed', 'roof_tent_open']) root.getObjectByName(n)?.removeFromParent();
    profile.wheels.forEach((w, i) => v.wheels[i]?.position.set(w.x, profile.wheelRadius, w.z));
  }
  root.updateMatrixWorld(true);
  const all: THREE.Vector3[] = [];
  /** One point per cube of a centimetre is enough. */
  const seen = new Set<number>();
  const [a, b, c, p3] = [0, 0, 0, 0].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || /shadow|dirt/.test(m.name) || m.userData.shadow === 'none') return;
    const p = m.geometry.getAttribute('position');
    const n = m.geometry.index?.count ?? p.count;
    for (let i = 0; i + 2 < n; i += 3) {
      [a, b, c].forEach((q, k) => q.fromBufferAttribute(p, m.geometry.index ? m.geometry.index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld));
      const steps = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (STEP * 0.75)));
      for (let u = 0; u <= steps; u++) {
        for (let v = 0; u + v <= steps; v++) {
          const [s, t] = [u / steps, v / steps];
          p3.set(a.x + (b.x - a.x) * s + (c.x - a.x) * t, a.y + (b.y - a.y) * s + (c.y - a.y) * t, a.z + (b.z - a.z) * s + (c.z - a.z) * t);
          const key = (Math.round(p3.x * 100) + 1000) * 4_000_000 + (Math.round(p3.y * 100) + 100) * 2000 + Math.round(p3.z * 100) + 1000;
          if (seen.has(key)) continue;
          seen.add(key);
          all.push(p3.clone());
        }
      }
    }
  });
  // mirrors: whatever is wider than the car is lower down
  let wide = 0;
  for (const p of all) if (p.y < 0.72) wide = Math.max(wide, Math.abs(p.x));
  const points = all.filter((p) => kind.group === 'heavy' || p.y < 0.72 || Math.abs(p.x) <= wide + 0.005);

  const cell = (...v: number[]): string => v.map((q) => Math.round(q / STEP)).join();
  const most = (key: (p: THREE.Vector3) => string, value: (p: THREE.Vector3) => number): Map<string, number> => {
    const m = new Map<string, number>();
    for (const p of points) {
      const k = key(p);
      const v = value(p);
      if (v > (m.get(k) ?? -Infinity)) m.set(k, v);
    }
    return m;
  };
  const above = most((p) => cell(p.x, p.z), (p) => p.y);
  const aside = most((p) => cell(p.y, p.z), (p) => Math.abs(p.x));
  const ahead = most((p) => cell(p.x, p.y), (p) => -p.z);
  const behind = most((p) => cell(p.x, p.y), (p) => p.z);
  // a window without a pane has metal above and below it; and underneath the bumpers is below the car, not beside it
  const FILL = Math.round((kind.profile.wheelRadius > 0.4 ? 1.2 : 0.6) / STEP);
  const down = (m: Map<string, number>, place: 0 | 1): void => {
    const columns = new Map<number, Map<number, number>>();
    for (const [k, v] of m) {
      const at = k.split(',').map(Number) as [number, number];
      const other = at[1 - place]!;
      if (!columns.has(other)) columns.set(other, new Map());
      columns.get(other)!.set(at[place], v);
    }
    for (const [other, column] of columns) {
      const [low, high] = [Math.min(...column.keys()), Math.max(...column.keys())];
      const above = new Map<number, number>();
      for (let y = high, v = -Infinity; y >= Math.min(low, 0); y--) above.set(y, (v = Math.max(v, column.get(y) ?? -Infinity)));
      for (let y = Math.min(low, 0), v = -Infinity; y <= high; y++) {
        v = Math.max(v, column.get(y) ?? -Infinity);
        const bumper = y <= FILL && low <= FILL ? Math.max(...Array.from({ length: FILL - y + 1 }, (_, i) => column.get(y + i) ?? -Infinity)) : -Infinity;
        const full = Math.max(bumper, Math.min(v, above.get(y)!));
        if (full > -Infinity) m.set((place ? [other, y] : [y, other]).join(), full);
      }
    }
  };
  down(aside, 0);
  down(ahead, 1);
  down(behind, 1);
  const BIN = 0.1;
  const bins = new Map<string, THREE.Vector3[]>();
  for (const p of points) {
    const k = [p.x, p.y, p.z].map((q) => Math.floor(q / BIN)).join();
    const list = bins.get(k);
    if (list) list.push(p);
    else bins.set(k, [p]);
  }
  const nearest = (p: THREE.Vector3): number => {
    const [x, y, z] = [p.x, p.y, p.z].map((q) => Math.floor(q / BIN)) as [number, number, number];
    let best = Infinity;
    for (let r = 0; r <= 4 && best > (r - 1) * BIN; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) {
        if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== r) continue;
        for (const q of bins.get(`${x + i},${y + j},${z + k}`) ?? []) best = Math.min(best, q.distanceTo(p));
      }
    }
    return Math.min(best, 0.4);
  };
  const get = (m: Map<string, number>, k: string): number => m.get(k) ?? -Infinity;
  return {
    points,
    top: (x, z) => get(above, cell(x, z)),
    half: (y, z) => get(aside, cell(y, z)),
    // the raster is two centimetres wide: what is nearer than that to the edge is not outside
    outside: (p) => (Math.abs(p.x) - EDGE > get(aside, cell(p.y, p.z - Math.sign(p.z) * EDGE)) || -p.z - EDGE > get(ahead, cell(Math.abs(p.x) - EDGE, p.y)) || p.z - EDGE > get(behind, cell(Math.abs(p.x) - EDGE, p.y)) ? nearest(p) : 0),
  };
}
