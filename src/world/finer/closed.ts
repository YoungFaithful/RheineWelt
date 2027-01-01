// Closes the bushes of the Blender files on every side, when they are loaded (switch `closedBushes`). The files have three
// kinds of holes: a piece of hedge is a tunnel without ends, thin twigs are flat slivers that all look the same way, and in
// the evergreens the smooth dark core shows wherever no leaf hangs before it. All of it becomes more triangles in the same
// lists: no picture, material or shader program is added, and a material drawn from both sides would be one.
import * as THREE from 'three';

interface Point { at: THREE.Vector3; normal: THREE.Vector3; uv: readonly [number, number]; colour: readonly [number, number, number]; wind: readonly [number, number, number] }

const vec = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): THREE.Vector3 => new THREE.Vector3(a.getX(i), a.getY(i), a.getZ(i));

function point(g: THREE.BufferGeometry, i: number): Point {
  const [uv, c, w] = [g.getAttribute('uv'), g.getAttribute('color'), g.getAttribute('_wind')];
  return { at: vec(g.getAttribute('position'), i), normal: vec(g.getAttribute('normal'), i), uv: [uv.getX(i), uv.getY(i)], colour: [c.getX(i), c.getY(i), c.getZ(i)], wind: [w.getX(i), w.getY(i), w.getZ(i)] };
}

/** The geometry with more points and triangles behind its own; numbers stay as small and lie as they did. */
function grown(g: THREE.BufferGeometry, points: readonly Point[], triangles: readonly number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const from = g.getAttribute('position').count;
  const values: Record<string, (p: Point) => readonly number[]> = { position: (p) => p.at.toArray(), normal: (p) => p.normal.toArray(), uv: (p) => p.uv, color: (p) => p.colour, _wind: (p) => p.wind };
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute][]) {
    const lies = a instanceof THREE.InterleavedBufferAttribute ? { stride: a.data.stride, offset: a.offset } : { stride: a.itemSize, offset: 0 };
    const array = new (a.array.constructor as new (n: number) => THREE.TypedArray)((from + points.length) * lies.stride);
    array.set(a.array.subarray(0, from * lies.stride) as never);
    const b = new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(array, lies.stride), a.itemSize, lies.offset, a.normalized);
    points.forEach((p, i) => values[name]!(p).slice(0, a.itemSize).forEach((v, k) => b.setComponent(from + i, k, v)));
    out.setAttribute(name, b);
  }
  out.setIndex([...(g.index!.array as Uint16Array), ...triangles]);
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** Corners of the triangles that are flat slivers of wood: their normals point to the edges, across the face, not out of it. */
function slivers(g: THREE.BufferGeometry): number[] {
  const [p, n, ix] = [g.getAttribute('position'), g.getAttribute('normal'), g.index!];
  const out: number[] = [];
  for (let t = 0; t < ix.count; t += 3) {
    const c = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)] as const;
    const a = vec(p, c[0]);
    const face = vec(p, c[1]).sub(a).cross(vec(p, c[2]).sub(a)).normalize();
    if (c.every((i) => Math.abs(vec(n, i).dot(face)) < 0.35)) out.push(...c);
  }
  return out;
}

/** Wood whose slivers are seen from behind too. */
export function twigsFromBothSides(wood: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = slivers(wood);
  return grown(wood, [], c.map((_, i) => c[i - (i % 3) + 2 - (i % 3)]!));
}

/** Hedge models run from x = -1 to 1. */
const END = 0.999;

/** A hedge piece with a wall at both ends, in the shape it is clipped to. In a row the next piece hides it. */
export function hedgeWithEnds(face: THREE.BufferGeometry): THREE.BufferGeometry {
  const points: Point[] = [];
  const triangles: number[] = [];
  const count = face.getAttribute('position').count;
  for (const side of [-1, 1]) {
    const rim = new Map<string, Point>();
    for (let i = 0; i < count; i++) {
      const p = point(face, i);
      if (p.at.x * side > END) rim.set(`${p.at.y.toFixed(3)} ${p.at.z.toFixed(3)}`, p);
    }
    const top = Math.max(...[...rim.values()].map((p) => p.at.y));
    const way = (p: Point): number => Math.atan2(p.at.z, p.at.y - top / 2);
    const ring = [...rim.values()].sort((a, b) => way(a) - way(b));
    if (ring.length < 3) continue;
    const normal = new THREE.Vector3(side, 0.15, 0).normalize();
    // the picture of leaves lies over the end as it does over the long sides
    const wall = (p: Point): Point => ({ ...p, normal, uv: [p.at.z / 2 + 0.5, p.at.y / 2] });
    const mean = (k: 0 | 1 | 2): number => ring.reduce((sum, p) => sum + p.colour[k], 0) / ring.length;
    const first = count + points.length;
    points.push(wall({ ...ring[0]!, at: new THREE.Vector3(side, top / 2, 0), colour: [mean(0), mean(1), mean(2)] }), ...ring.map(wall));
    ring.forEach((_, k) => {
      const [a, b] = [first + 1 + k, first + 1 + ((k + 1) % ring.length)];
      triangles.push(first, ...(side > 0 ? [a, b] : [b, a]));
    });
  }
  return grown(face, points, triangles);
}

/** Leaves before the ends: cards of the long sides, turned round the corner. `each` of them at an end. */
export function leavesAtEnds(leaf: THREE.BufferGeometry, half: number, each: number): THREE.BufferGeometry {
  const ix = leaf.index!;
  const cards: { corners: number[]; middle: THREE.Vector3 }[] = [];
  for (let t = 0; t + 5 < ix.count; t += 6) {
    const corners = [0, 1, 2, 3, 4, 5].map((k) => ix.getX(t + k));
    const middle = corners.reduce((sum, i) => sum.add(vec(leaf.getAttribute('position'), i)), new THREE.Vector3()).divideScalar(6);
    if (Math.abs(middle.z) > half - 0.06) cards.push({ corners, middle });
  }
  const points: Point[] = [];
  const triangles: number[] = [];
  const from = leaf.getAttribute('position').count;
  const n = Math.min(2 * each, cards.length);
  for (let k = 0; k < n; k++) {
    const { corners, middle } = cards[Math.floor((k * cards.length) / n)]!;
    const side = k % 2 ? 1 : -1;
    const turn = side * Math.sign(middle.z); // a quarter of a turn: what looked out along z looks out along x
    const number = new Map<number, number>();
    for (const i of corners) {
      if (!number.has(i)) {
        number.set(i, from + points.length);
        const p = point(leaf, i);
        const round = (v: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(v.z * turn, v.y, -v.x * turn);
        const at = round(p.at);
        at.x += side * (1 - half);
        at.z += middle.x * turn * (1 - half); // from all along the piece to the width of its end
        points.push({ ...p, at, normal: round(p.normal) });
      }
      triangles.push(number.get(i)!);
    }
  }
  return grown(leaf, points, triangles);
}

/** Leaves lying on the dark core of an evergreen, one card on each of its faces. `boughs`: leaves of a level whose cards show whole boughs. */
export function leavesOnCore(leaf: THREE.BufferGeometry, wood: THREE.BufferGeometry, boughs: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = boughs.getAttribute('uv');
  const all = Array.from({ length: uv.count }, (_, i) => [uv.getX(i), uv.getY(i)] as const);
  const [u0, u1, v0, v1] = [Math.min(...all.map((q) => q[0])), Math.max(...all.map((q) => q[0])), Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[1]))];
  const ix = wood.index!;
  const points: Point[] = [];
  const triangles: number[] = [];
  const from = leaf.getAttribute('position').count;
  const high = wood.boundingBox!.max.y;
  for (let t = 0; t < ix.count; t += 3) {
    const [a, b, c] = [point(wood, ix.getX(t)), point(wood, ix.getX(t + 1)), point(wood, ix.getX(t + 2))];
    if (a.colour[1] <= a.colour[0] * 1.15) continue; // earth and wood are brown, the core is green
    const middle = a.at.clone().add(b.at).add(c.at).divideScalar(3);
    const out = b.at.clone().sub(a.at).cross(c.at.clone().sub(a.at));
    const size = Math.sqrt(out.length() / 2) * 1.35;
    out.normalize();
    const own = ((t * 0.618) / 3) % 1;
    // upwards along the face, leaning to one side or the other, its tip off the core
    const up = new THREE.Vector3(own - 0.5, 1, 0.5 - ((own * 7) % 1)).addScaledVector(out, -out.y).normalize().addScaledVector(out, 0.3).normalize();
    const side = up.clone().cross(out).normalize();
    const light = 0.5 + 0.2 * own + 0.12 * Math.min(1, middle.y / high);
    const first = from + points.length;
    for (const [s, h] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const at = middle.clone().addScaledVector(out, 0.03 + size * 0.15).addScaledVector(side, s * size).addScaledVector(up, h * size);
      const l = light * (h > 0 ? 1 : 0.8);
      points.push({ at: at.setY(Math.max(0.02, at.y)), normal: out.clone(), uv: [(own < 0.5) === s < 0 ? u0 : u1, h < 0 ? v1 : v0], colour: [l, l, l * 0.94], wind: [0.04, h > 0 ? 0.3 : 0.1, own] });
    }
    triangles.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return grown(leaf, points, triangles);
}
