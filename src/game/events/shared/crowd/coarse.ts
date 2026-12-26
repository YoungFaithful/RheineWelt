// Coarser bodies for people further away: corners that lie in the same small box become one.
import * as THREE from 'three';

/** Corners of one box that lie further apart than this on the skin's picture (its width = 1) stay two corners. */
const SEAM = 0.05;
/** From this box size on an arm or a leg fits into one box: its corners are told apart by the way they face, or it would shrink to a line. */
const LIMB = 0.08;

/**
 * `cell` = size of the boxes in metres, or one for each corner (a face needs smaller ones than a coat). Keeps parts of
 * the body and paints apart, so that no colour runs into another, and pieces of the skin's picture: a triangle from the
 * cheek to a corner of the hair's piece would show all that lies between them, dark patches and smeared features.
 */
export function coarse(g: THREE.BufferGeometry, cell: number | ((corner: number) => number)): THREE.BufferGeometry {
  const [p, n, j] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('aJoint')];
  const [uv, wear] = [g.getAttribute('uv'), g.getAttribute('aWear')];
  /** Boxes in space, each with its corners: several where a seam runs through it. */
  const boxes = new Map<string, number[]>();
  const to = new Uint32Array(p.count);
  const sums: number[][] = [];
  const boxOf: number[] = [];
  const pictures: [number, number, number][] = [];
  const middle: number[][] = [];
  for (let i = 0; i < p.count; i++) {
    const paint = wear ? [0, 1, 2].map((k) => Math.round(wear.getComponent(i, k) * 5)).join() : '';
    const c = typeof cell === 'number' ? cell : cell(i);
    const key = [c, Math.floor(p.getX(i) / c), Math.floor(p.getY(i) / c), Math.floor(p.getZ(i) / c), j.getW(i), paint, c < LIMB ? 0 : (n.getX(i) > 0 ? 1 : 0) + (n.getZ(i) > 0 ? 2 : 0)].join();
    let list = boxes.get(key);
    if (!list) boxes.set(key, (list = [])), middle.push([0, 0, 0, 0]);
    const box = list.length ? boxOf[list[0]!]! : middle.length - 1;
    const [u, v] = uv ? [uv.getX(i), uv.getY(i)] : [0, 0];
    let b = list.find((q) => Math.hypot(uv ? uv.getX(sums[q]![7]!) - u : 0, uv ? uv.getY(sums[q]![7]!) - v : 0) < SEAM);
    if (b === undefined) {
      list.push((b = sums.push([0, 0, 0, 0, 0, 0, 0, i]) - 1));
      boxOf.push(box);
      pictures.push([0, 0, 0]);
    }
    const s = sums[b]!;
    const m = middle[box]!;
    m[0]! += p.getX(i), m[1]! += p.getY(i), m[2]! += p.getZ(i), m[3]!++;
    s[3]! += n.getX(i), s[4]! += n.getY(i), s[5]! += n.getZ(i);
    s[6]!++;
    pictures[b]![0] += u, pictures[b]![1] += v, pictures[b]![2]++;
    to[i] = b;
  }
  // both sides of a seam lie in one place, so that no gap opens
  sums.forEach((s, b) => {
    const m = middle[boxOf[b]!]!;
    for (const k of [0, 1, 2]) s[k] = (m[k]! / m[3]!) * s[6]!;
  });
  const out = new THREE.BufferGeometry();
  const take = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.Float32BufferAttribute =>
    new THREE.Float32BufferAttribute(sums.flatMap((s) => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(s[7]!, k))), a.itemSize);
  out.setAttribute('position', new THREE.Float32BufferAttribute(sums.flatMap((s) => [s[0]! / s[6]!, s[1]! / s[6]!, s[2]! / s[6]!]), 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(sums.flatMap((s) => {
    const l = Math.hypot(s[3]!, s[4]!, s[5]!);
    return l > 1e-4 ? [s[3]! / l, s[4]! / l, s[5]! / l] : [0, 1, 0];
  }), 3));
  out.setAttribute('aJoint', take(j));
  if (uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(pictures.flatMap(([u, v, k]) => [u / k, v / k]), 2));
  if (wear) out.setAttribute('aWear', take(wear));
  const index: number[] = [];
  const seen = new Set<string>();
  const count = g.index ? g.index.count : p.count;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => to[g.index ? g.index.getX(i + k) : i + k]!) as [number, number, number];
    const at = [boxOf[a]!, boxOf[b]!, boxOf[c]!];
    if (at[0] === at[1] || at[1] === at[2] || at[0] === at[2]) continue;
    const key = at.sort((x, y) => x - y).join();
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(a, b, c);
  }
  out.setIndex(index);
  return out;
}

/** One body with a coarser one behind it in the same lists: the picture draws the first, the shadow the second (`shade`). */
export function withShade(fine: THREE.BufferGeometry, rough: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const n = fine.getAttribute('position').count;
  for (const name of Object.keys(fine.attributes)) {
    const [a, b] = [fine.getAttribute(name), rough.getAttribute(name)];
    const list = new Float32Array((a.count + b.count) * a.itemSize);
    for (const [from, x] of [[0, a], [a.count, b]] as const) for (let i = 0; i < x.count; i++) for (let k = 0; k < a.itemSize; k++) list[(from + i) * a.itemSize + k] = x.getComponent(i, k);
    out.setAttribute(name, new THREE.BufferAttribute(list, a.itemSize));
  }
  const own = fine.index ? Array.from(fine.index.array) : Array.from({ length: n }, (_, i) => i);
  out.setIndex([...own, ...Array.from(rough.index!.array, (i) => i + n)]);
  out.setDrawRange(0, own.length);
  out.userData.shade = { start: own.length, count: rough.index!.count };
  return out;
}
