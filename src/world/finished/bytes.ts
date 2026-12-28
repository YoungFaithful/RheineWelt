// Small helpers for the files of finished tiles (docs/dev/baked-ground.md). Pure.

/** Zipped files are unpacked by the browser itself; one that is damaged throws. */
export async function unzip(file: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** A checksum of 64 bits to tell files apart (not against anybody who means harm). */
export function sumOf(bytes: Uint8Array): string {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let [a, b] = [0xdeadbeef ^ bytes.length, 0x41c6ce57 ^ bytes.length];
  const mix = (w: number): void => {
    a = Math.imul(a ^ w, 2654435761);
    a ^= a >>> 15;
    b = Math.imul(b ^ w, 1597334677);
    b ^= b >>> 13;
  };
  const whole = bytes.length & ~3;
  for (let k = 0; k < whole; k += 4) mix(v.getUint32(k, true));
  for (let k = whole; k < bytes.length; k++) mix(bytes[k]!);
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

/** JSON that keeps the minus of -0: directions have it, and `Math.atan2` minds. */
export function jsonOf(v: unknown): string {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`${v} cannot be stored`);
    return Object.is(v, -0) ? '-0' : JSON.stringify(v);
  }
  if (Array.isArray(v)) return `[${v.map(jsonOf).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, w]) => w !== undefined).map(([k, w]) => `${JSON.stringify(k)}:${jsonOf(w)}`).join(',')}}`;
  return JSON.stringify(v);
}

/** Writes whole numbers one after the other, small ones in one byte. */
export function shortened(list: readonly number[]): Uint8Array {
  const out: number[] = [];
  for (let v of list) {
    for (; v > 127; v = Math.floor(v / 128)) out.push((v % 128) | 128);
    out.push(v);
  }
  return Uint8Array.from(out);
}

/** Reads what `shortened` wrote. */
export function reader(b: Uint8Array): () => number {
  let at = 0;
  return () => {
    let [v, by] = [0, 1];
    for (;;) {
      if (at >= b.length) throw new Error('file ends too soon');
      const c = b[at++]!;
      v += (c & 127) * by;
      if (c < 128) return v;
      by *= 128;
    }
  };
}

/** Numbers with a sign as numbers without: 0, -1, 1, -2 … become 0, 1, 2, 3 … */
export const folded = (v: number): number => (v < 0 ? -2 * v - 1 : 2 * v);
export const unfolded = (v: number): number => (v % 2 ? -(v + 1) / 2 : v / 2);

/** Blocks of bytes in one file: a head of four letters, their number and lengths, then the blocks. */
export function boxed(head: string, blocks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(8 + blocks.length * 4 + blocks.reduce((n, b) => n + b.length, 0));
  const v = new DataView(out.buffer);
  out.set(new TextEncoder().encode(head));
  v.setUint32(4, blocks.length, true);
  let at = 8 + blocks.length * 4;
  blocks.forEach((b, i) => {
    v.setUint32(8 + i * 4, b.length, true);
    out.set(b, at);
    at += b.length;
  });
  return out;
}

/** The blocks again; anything else than a whole file with that head throws. */
export function unboxed(head: string, file: Uint8Array<ArrayBuffer>, count: number): Uint8Array<ArrayBuffer>[] {
  if (file.length < 8 + count * 4 || new TextDecoder().decode(file.subarray(0, 4)) !== head) throw new Error(`not a file of kind ${head}`);
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let at = 8 + count * 4;
  const blocks = Array.from({ length: count }, (_, i) => file.subarray(at, (at += v.getUint32(8 + i * 4, true))));
  if (v.getUint32(4, true) !== count || at !== file.length) throw new Error(`file of kind ${head} is damaged`);
  return blocks;
}
