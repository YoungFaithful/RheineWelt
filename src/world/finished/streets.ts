// The mended streets of a tile (mend/) as the difference to the baked `roads.glb`: most corners stand there already, so a corner
// is either "number n of the baked file" or new. Bit for bit the same meshes; what the mending left unused in the file is left out. Pure.
import type { StreetFiles } from '../mend';
import { open, type Json } from '../mend/glb';
import { boxed, folded, reader, shortened, sumOf, unboxed, unfolded } from './bytes';

const HEAD = 'RWS1';
/** What a corner has, as `withSheets` (mend/glb.ts) writes it: name, kind of number, how many, bytes, bytes to the next corner. */
const PARTS = [
  ['POSITION', 5126, 'VEC3', 12, 12],
  ['NORMAL', 5120, 'VEC3', 3, 4],
  ['TEXCOORD_0', 5126, 'VEC2', 8, 8],
  ['TEXCOORD_1', 5121, 'VEC2', 2, 4],
] as const;
/** Bytes of a corner. */
const WIDE = PARTS.reduce((n, p) => n + p[3], 0);

type Primitive = Json['meshes'][number]['primitives'][number];
interface Corners {
  count: number;
  /** Where each part of the first corner lies, and the bytes from one corner to the next. */
  at: [number, number][];
}

const start = (j: Json, a: Json['accessors'][number]): number => (j.bufferViews[a.bufferView]!.byteOffset ?? 0) + (a.byteOffset ?? 0);

/** Where the corners of a mesh lie, or null if they are written in another way. */
function cornersOf(j: Json, p: Primitive): Corners | null {
  const list = PARTS.map(([name]) => j.accessors[p.attributes[name] ?? -1]);
  if (list.some((a, i) => !a || a.componentType !== PARTS[i]![1] || a.type !== PARTS[i]![2])) return null;
  return { count: list[0]!.count, at: list.map((a, i) => [start(j, a!), j.bufferViews[a!.bufferView]!.byteStride ?? PARTS[i]![3]]) };
}

/** The meshes in the order of the nodes: that is how they are read. */
const meshes = (j: Json): Primitive[] => j.nodes.flatMap((n) => (n.mesh === undefined ? [] : j.meshes[n.mesh]!.primitives));
const bakedCorners = (j: Json): Corners[] => meshes(j).flatMap((p) => cornersOf(j, p) ?? []);

function copyCorner(from: Uint8Array, c: Corners, i: number, to: Uint8Array): void {
  let at = 0;
  for (let k = 0; k < PARTS.length; k++) {
    const [first, step] = c.at[k]!;
    for (let b = 0; b < PARTS[k]![3]; b++) to[at++] = from[first + i * step + b]!;
  }
}
const letters = (b: Uint8Array): string => String.fromCharCode(...b);

/** Only the lists that the meshes still use, numbered anew. */
function tidied(j: Json): Json {
  const [accessors, bufferViews, all]: [Json['accessors'], Json['bufferViews'], Json['meshes']] = [[], [], []];
  const views = new Map<number, number>();
  const list = (k: number): number => {
    const a = j.accessors[k]!;
    if (!views.has(a.bufferView)) views.set(a.bufferView, bufferViews.push({ ...j.bufferViews[a.bufferView]! }) - 1);
    return accessors.push({ ...a, bufferView: views.get(a.bufferView)! }) - 1;
  };
  const nodes = j.nodes.map((n) => {
    if (n.mesh === undefined) return n;
    const m = j.meshes[n.mesh]!;
    const primitives = m.primitives.map((p) => ({ ...p, attributes: Object.fromEntries(Object.entries(p.attributes).map(([name, k]) => [name, list(k)])), indices: list(p.indices) }));
    return { ...n, mesh: all.push({ ...m, primitives }) - 1 };
  });
  return { ...j, nodes, meshes: all, accessors, bufferViews, buffers: [{ ...j.buffers[0]! }] };
}

export function packStreets(baked: ArrayBuffer, made: StreetFiles): Uint8Array<ArrayBuffer> {
  const [was, now] = [open(baked), open(made.file)];
  const [old, all] = [new Uint8Array(baked, was.bin, was.json.buffers[0]!.byteLength), new Uint8Array(made.file, now.bin)];
  if (old.some((b, k) => b !== all[k])) throw new Error('the mended file does not begin with the baked one');
  const known = new Map<string, number>();
  const row = new Uint8Array(WIDE);
  let n = 0;
  for (const c of bakedCorners(was.json)) {
    for (let i = 0; i < c.count; i++, n++) {
      copyCorner(old, c, i, row);
      known.set(letters(row), n);
    }
  }
  const json = tidied(now.json);
  const [refs, corners, fresh]: [number[], number[], Uint8Array[]] = [[], [], []];
  let [last, at] = [0, Math.ceil(old.length / 4) * 4];
  const place = (k: number, bytes: number): void => {
    const a = json.accessors[k]!;
    if (a.byteOffset) throw new Error('a mended list does not begin its block');
    json.bufferViews[a.bufferView]!.byteOffset = at;
    at += bytes;
  };
  for (const p of meshes(json)) {
    const [index, c] = [json.accessors[p.indices]!, cornersOf(json, p)];
    if (start(json, index) < old.length) continue; // as baked
    if (!c || index.componentType !== 5125) throw new Error('a mended mesh is written in a way that is not known here');
    for (let i = 0; i < c.count; i++) {
      copyCorner(all, c, i, row);
      const there = known.get(letters(row));
      if (there === undefined) fresh.push(row.slice());
      refs.push(there === undefined ? 0 : folded(there - last) + 1);
      if (there !== undefined) last = there + 1;
    }
    const view = new DataView(made.file, now.bin + start(json, index), index.count * 4);
    for (let i = 0, before = 0; i < index.count; i++) {
      const v = view.getUint32(i * 4, true);
      corners.push(folded(v - before));
      before = v;
    }
    for (const [name, , , , step] of PARTS) place(p.attributes[name]!, step * c.count);
    place(p.indices, index.count * 4);
  }
  json.buffers[0]!.byteLength = at;
  // byte 1 of all corners, then byte 2 …: that packs better
  const turned = new Uint8Array(fresh.length * WIDE);
  fresh.forEach((r, i) => r.forEach((b, k) => (turned[k * fresh.length + i] = b)));
  const text = new TextEncoder();
  return boxed(HEAD, [text.encode(sumOf(new Uint8Array(baked))), text.encode(JSON.stringify(json)), shortened(refs), turned, shortened(corners), made.hide]);
}

/** Throws if `baked` is not the file the difference was made from. */
export function unpackStreets(baked: ArrayBuffer, file: Uint8Array<ArrayBuffer>): StreetFiles {
  const [sum, words, refs, fresh, corners, hide] = unboxed(HEAD, file, 6) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array];
  if (new TextDecoder().decode(sum) !== sumOf(new Uint8Array(baked))) throw new Error('made for another roads.glb');
  const was = open(baked);
  const old = new Uint8Array(baked, was.bin, was.json.buffers[0]!.byteLength);
  const json = JSON.parse(new TextDecoder().decode(words)) as Json;
  // same layout as `withSheets` writes: head, words, lists
  const long = Math.ceil(words.length / 4) * 4;
  const whole = json.buffers[0]!.byteLength;
  const out = new Uint8Array(28 + long + whole).fill(32, 20, 20 + long);
  const v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, long, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true));
  out.set(words, 20);
  v.setUint32(20 + long, whole, true);
  v.setUint32(24 + long, 0x004e4942, true);
  const bin = 28 + long;
  out.set(old, bin);

  const from = bakedCorners(was.json);
  const first: number[] = [];
  let total = 0;
  for (const c of from) {
    first.push(total);
    total += c.count;
  }
  const [ref, corner, count] = [reader(refs), reader(corners), fresh.length / WIDE];
  let [last, used, mesh] = [0, 0, 0];
  const row = new Uint8Array(WIDE);
  for (const p of meshes(json)) {
    const index = json.accessors[p.indices]!;
    if (start(json, index) < old.length) continue;
    const c = cornersOf(json, p)!;
    for (let i = 0; i < c.count; i++) {
      const r = ref();
      if (r) {
        const n = last + unfolded(r - 1);
        if (!(n >= 0 && n < total)) throw new Error('a corner that does not exist');
        last = n + 1;
        while (n < first[mesh]!) mesh--;
        while (mesh + 1 < first.length && n >= first[mesh + 1]!) mesh++;
        copyCorner(old, from[mesh]!, n - first[mesh]!, row);
      } else {
        if (used >= count) throw new Error('too few new corners');
        for (let k = 0; k < WIDE; k++) row[k] = fresh[k * count + used]!;
        used++;
      }
      let b = 0;
      for (let k = 0; k < PARTS.length; k++) {
        const to = bin + c.at[k]![0] + i * PARTS[k]![4];
        for (let q = 0; q < PARTS[k]![3]; q++) out[to + q] = row[b++]!;
      }
    }
    const to = bin + start(json, index);
    for (let i = 0, before = 0; i < index.count; i++) v.setUint32(to + i * 4, (before += unfolded(corner())), true);
  }
  return { file: out.buffer, hide: hide.slice() };
}
