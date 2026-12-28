// The meshes of a `roads.glb` as plain numbers, and back: what is mended in the baked streets (rows.ts) is put into the file itself,
// so that everybody who reads it (drawing, ground, dressing) sees the same streets. Pure.

/** One mesh of the file. Lists by corner: place (3), normal (3), uv (2), uv1 (2). */
export interface Sheet {
  kind: string;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  uv1: Float32Array;
  index: Uint32Array;
}

export interface Json {
  scenes: { nodes: number[] }[];
  nodes: { mesh?: number; name?: string; extras?: { kind?: string } }[];
  meshes: { name?: string; primitives: { attributes: Record<string, number>; indices: number; material?: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; min?: number[]; max?: number[] }[];
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }[];
  buffers: { byteLength: number }[];
}

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3 };
const HEAD = 20;

export function open(file: ArrayBuffer): { json: Json; bin: number; view: DataView } {
  const view = new DataView(file);
  const long = view.getUint32(12, true);
  return { json: JSON.parse(new TextDecoder().decode(new Uint8Array(file, HEAD, long))) as Json, bin: HEAD + long + 8, view };
}

function numbers({ json, bin, view }: ReturnType<typeof open>, which: number): Float32Array {
  const a = json.accessors[which]!;
  const b = json.bufferViews[a.bufferView]!;
  const wide = SIZE[a.type]!;
  const [bytes, get, scale]: [number, (at: number) => number, number] =
    a.componentType === 5126 ? [4, (at) => view.getFloat32(at, true), 1]
    : a.componentType === 5120 ? [1, (at) => view.getInt8(at), 1 / 127]
    : a.componentType === 5121 ? [1, (at) => view.getUint8(at), 1 / 255]
    : a.componentType === 5123 ? [2, (at) => view.getUint16(at, true), 1]
    : [4, (at) => view.getUint32(at, true), 1];
  const from = bin + (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const step = b.byteStride ?? bytes * wide;
  const out = new Float32Array(a.count * wide);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < wide; k++) out[i * wide + k] = get(from + i * step + k * bytes) * (a.normalized ? scale : 1);
  return out;
}

/** The meshes whose kind fits. */
export function sheetsOf(file: ArrayBuffer, only: RegExp): Sheet[] {
  const f = open(file);
  const out: Sheet[] = [];
  for (const n of f.json.nodes) {
    const kind = n.extras?.kind ?? '';
    if (n.mesh === undefined || !only.test(kind)) continue;
    for (const p of f.json.meshes[n.mesh]!.primitives) {
      const get = (name: string): Float32Array => numbers(f, p.attributes[name]!);
      out.push({ kind, position: get('POSITION'), normal: get('NORMAL'), uv: get('TEXCOORD_0'), uv1: get('TEXCOORD_1'), index: Uint32Array.from(numbers(f, p.indices)) });
    }
  }
  return out;
}

/** The file with all meshes of the kinds in `only` replaced by `sheets`. */
export function withSheets(file: ArrayBuffer, only: RegExp, sheets: readonly Sheet[]): ArrayBuffer {
  const { json, bin } = open(file);
  const old = new Uint8Array(file, bin, json.buffers[0]!.byteLength);
  const parts: Uint8Array[] = [old];
  let at = old.length;
  const put = (a: Float32Array | Uint32Array | Int8Array | Uint8Array, view: { byteStride?: number; target: number }, accessor: Omit<Json['accessors'][number], 'bufferView'>): number => {
    if (at % 4) {
      parts.push(new Uint8Array(4 - (at % 4)));
      at += 4 - (at % 4);
    }
    parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: a.byteLength, ...view });
    at += a.byteLength;
    return json.accessors.push({ bufferView: json.bufferViews.length - 1, ...accessor }) - 1;
  };
  const material = new Map<string, number | undefined>();
  for (const n of json.nodes) if (n.mesh !== undefined && only.test(n.extras?.kind ?? '')) material.set(n.extras!.kind!, json.meshes[n.mesh]!.primitives[0]!.material);
  // the new meshes take the nodes of the old ones; nodes that are left over leave the scene, and more are added when they do not reach
  const free = json.nodes.filter((n) => n.mesh !== undefined && only.test(n.extras?.kind ?? ''));
  const full = sheets.filter((s) => s.index.length);
  while (free.length < full.length) {
    const n: Json['nodes'][number] = {};
    json.scenes[0]!.nodes.push(json.nodes.push(n) - 1);
    free.push(n);
  }
  free.forEach((n, i) => {
    const s = full[i];
    if (!s) {
      const k = json.nodes.indexOf(n);
      delete n.mesh;
      for (const c of json.scenes) c.nodes = c.nodes.filter((q) => q !== k);
      return;
    }
    const count = s.position.length / 3;
    const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let k = 0; k < s.position.length; k++) [min[k % 3], max[k % 3]] = [Math.min(min[k % 3]!, s.position[k]!), Math.max(max[k % 3]!, s.position[k]!)];
    const [normal, uv1] = [new Int8Array(count * 4), new Uint8Array(count * 4)];
    for (let k = 0; k < count; k++) {
      for (let c = 0; c < 3; c++) normal[k * 4 + c] = Math.round(s.normal[k * 3 + c]! * 127);
      for (let c = 0; c < 2; c++) uv1[k * 4 + c] = Math.round(s.uv1[k * 2 + c]! * 255);
    }
    const attributes = {
      POSITION: put(s.position, { byteStride: 12, target: 34962 }, { componentType: 5126, count, type: 'VEC3', min, max }),
      NORMAL: put(normal, { byteStride: 4, target: 34962 }, { componentType: 5120, count, type: 'VEC3', normalized: true }),
      TEXCOORD_0: put(s.uv, { byteStride: 8, target: 34962 }, { componentType: 5126, count, type: 'VEC2' }),
      TEXCOORD_1: put(uv1, { byteStride: 4, target: 34962 }, { componentType: 5121, count, type: 'VEC2', normalized: true }),
    };
    const indices = put(s.index, { target: 34963 }, { componentType: 5125, count: s.index.length, type: 'SCALAR' });
    const m = material.get(s.kind);
    n.name = `${s.kind}_mended`;
    n.extras = { ...n.extras, kind: s.kind };
    n.mesh = json.meshes.push({ name: n.name, primitives: [{ attributes, indices, ...(m === undefined ? {} : { material: m }) }] }) - 1;
  });
  const whole = at + ((4 - (at % 4)) % 4);
  json.buffers[0]!.byteLength = whole;
  let text = JSON.stringify(json);
  while (new TextEncoder().encode(text).length % 4) text += ' ';
  const words = new TextEncoder().encode(text);
  const out = new ArrayBuffer(HEAD + words.length + 8 + whole);
  const v = new DataView(out);
  [0x46546c67, 2, out.byteLength, words.length, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true));
  const bytes = new Uint8Array(out);
  bytes.set(words, HEAD);
  v.setUint32(HEAD + words.length, whole, true);
  v.setUint32(HEAD + words.length + 4, 0x004e4942, true);
  let to = HEAD + words.length + 8;
  for (const p of parts) {
    bytes.set(p, to);
    to += p.length;
  }
  return out;
}
