// The outline of every car in plan, for its solid body (src/traffic/outline.ts): read from the drawn models, so that
// nobody runs into the air beside a rounded corner. Bumpers, wings and doors count, mirrors do not.
//   node tools/assets/street/outlines.ts      prints the table; tests/unit/solid-fit.test.ts holds it against the models
import { readFileSync } from 'node:fs';

type P2 = [number, number];
type P3 = [number, number, number];
type Read = 'getInt8' | 'getUint8' | 'getInt16' | 'getUint16' | 'getFloat32';

const TYPES: Record<number, [Read, number, number]> = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5126: ['getFloat32', 4, 1] };
/** Between these heights the body is measured: over the sill, under the mirrors. */
export const BAND: P2 = [0.2, 0.85];

const times = (a: number[], b: number[]): number[] => Array.from({ length: 16 }, (_, k) => [0, 1, 2, 3].reduce((s, i) => s + a[(k % 4) + 4 * i]! * b[i + 4 * (k >> 2)]!, 0));
interface Node {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: P3;
  rotation?: [number, number, number, number];
  scale?: P3;
}
function matrixOf(n: Node): number[] {
  if (n.matrix) return n.matrix;
  const [[tx, ty, tz], [x, y, z, w], [a, b, c]] = [n.translation ?? [0, 0, 0], n.rotation ?? [0, 0, 0, 1], n.scale ?? [1, 1, 1]];
  return [
    (1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0,
    2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0,
    2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, tx, ty, tz, 1,
  ];
}

/** All points of a model file, by the name of the top node they hang on; the shadow on the ground left out. */
export function pointsOf(path: string): Map<string, P3[]> {
  const b = readFileSync(path);
  const head = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + head).toString('utf8'));
  const data = new DataView(b.buffer, b.byteOffset + 28 + head);
  const out = new Map<string, P3[]>();
  const visit = (i: number, above: number[], top: string | null): void => {
    const n = json.nodes[i] as Node;
    if (n.name?.includes('shadow')) return;
    const m = times(above, matrixOf(n)) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    const name = top ?? n.name ?? '';
    const list = out.get(name) ?? out.set(name, []).get(name)!;
    for (const p of n.mesh === undefined ? [] : json.meshes[n.mesh].primitives) {
      const a = json.accessors[p.attributes.POSITION];
      const v = json.bufferViews[a.bufferView];
      const [read, size, full] = TYPES[a.componentType as number]!;
      const unit = a.normalized ? full : 1;
      const from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
      for (let k = 0; k < a.count; k++) {
        const [x, y, z] = [0, 1, 2].map((c) => data[read](from + k * (v.byteStride ?? 3 * size) + c * size, true) / unit) as P3;
        list.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]);
      }
    }
    for (const c of n.children ?? []) visit(c, m, name);
  };
  for (const i of json.scenes[json.scene ?? 0].nodes) visit(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], null);
  return out;
}

/** How far a set of points [x, z] reaches in a direction. */
export const reach = (points: readonly (readonly [number, number])[], [dx, dz]: P2): number => points.reduce((m, [x, z]) => Math.max(m, x * dx + z * dz), -Infinity);
/** Directions all round in steps of three degrees. */
export const ROUND: P2[] = Array.from({ length: 120 }, (_, i) => [Math.sin((i * Math.PI) / 60), Math.cos((i * Math.PI) / 60)]);

/** The right half of the outline, front to rear: points of the body itself, so that it never stands out. */
export function halfOutline(points: readonly P3[], tolerance = 0.02): P2[] {
  const body = points.filter(([, y]) => y > BAND[0] && y < BAND[1]).map(([x, , z]): P2 => [Math.abs(x), z]);
  const both = body.flatMap(([x, z]): P2[] => [[x, z], [-x, z]]);
  const right = ROUND.slice(0, 61);
  const picked: P2[] = [];
  for (;;) {
    const have = picked.flatMap(([x, z]): P2[] => [[x, z], [-x, z]]);
    const off = right.map((d) => reach(both, d) - (have.length ? reach(have, d) : -9));
    const worst = off.indexOf(Math.max(...off));
    if (off[worst]! <= tolerance) break;
    const [dx, dz] = right[worst]!;
    picked.push(body.reduce((q, p) => (p[0] * dx + p[1] * dz > q[0] * dx + q[1] * dz ? p : q)));
  }
  return picked.sort((p, q) => p[1] - q[1]).map((p) => p.map((v) => Math.round(v * 1000) / 1000) as P2);
}

if (process.argv[1]?.endsWith('outlines.ts')) {
  const DIR = 'public/models/vehicles';
  const parked = pointsOf(`${DIR}/parked.glb`);
  for (const id of Object.keys(JSON.parse(readFileSync(`${DIR}/parked.json`, 'utf8')).models)) {
    const points = [...parked].filter(([name]) => name.startsWith(`${id}.near.`)).flatMap(([, p]) => p);
    console.log(`  ${id}: ${JSON.stringify(halfOutline(points).flat()).replaceAll(',', ', ')},`);
  }
}
