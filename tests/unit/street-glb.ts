/** The smallest street file: one square of a kind, `a` … `b` metres both ways. */
export function bakeGlb(kind: string, a = 40, b = 60): ArrayBuffer {
  const corners = new Float32Array([a, 0, a, b, 0, a, b, 0, b, a, 0, b]);
  const index = new Uint32Array([0, 1, 2, 0, 2, 3]);
  const json = new TextEncoder().encode(JSON.stringify({
    nodes: [{ mesh: 0, extras: { kind } }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4 }, { bufferView: 1, componentType: 5125, count: 6 }],
    bufferViews: [{ byteOffset: 0, byteLength: 48 }, { byteOffset: 48, byteLength: 24 }],
  }));
  const long = Math.ceil(json.length / 4) * 4;
  const file = new Uint8Array(20 + long + 8 + 72).fill(32);
  const v = new DataView(file.buffer);
  v.setUint32(12, long, true);
  file.set(json, 20);
  file.set(new Uint8Array(corners.buffer), 28 + long);
  file.set(new Uint8Array(index.buffer), 76 + long);
  return file.buffer;
}
