// No vehicle file may hold a picture with a maker's emblem, not even where no surface shows it: the files are published.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const FOLDER = 'public/models/vehicles';
/** MD5 of the lamp picture as it came with the outside model, and of the parked cars' picture made from it: emblem, wheel and lettering are blanked since. */
const MARKED = ['bf037e467bcd0272397c9e14309e5119', '829d453c9735ce26b9d0270f426ac909'];
const md5 = (b: Uint8Array): string => createHash('md5').update(b).digest('hex');

function picturesOf(name: string): Uint8Array[] {
  const file = readFileSync(`${FOLDER}/${name}`);
  if (!name.endsWith('.glb')) return [file];
  const length = file.readUInt32LE(12);
  const g = JSON.parse(file.toString('utf8', 20, 20 + length)) as { images?: { bufferView: number }[]; bufferViews: { byteOffset?: number; byteLength: number }[] };
  return (g.images ?? []).map((i) => {
    const { byteOffset = 0, byteLength } = g.bufferViews[i.bufferView]!;
    return file.subarray(28 + length + byteOffset, 28 + length + byteOffset + byteLength);
  });
}

it('no vehicle file brings the picture with the emblem back', () => {
  const files = readdirSync(FOLDER).filter((f) => /\.(glb|webp)$/.test(f));
  expect(files.length).toBeGreaterThan(20);
  for (const f of files) for (const p of picturesOf(f)) expect(MARKED, f).not.toContain(md5(p));
});
