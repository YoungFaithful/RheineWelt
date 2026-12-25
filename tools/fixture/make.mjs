// Re-creates the committed test fixture tests/fixtures/world/ from the baked world:
// two real neighbouring tiles with their shared border, only the files the unit tests read.
//   node tools/fixture/make.mjs [baked world folder]
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_WORLD } from '../paths.mjs';

const TILES = ['0_-2', '1_-2'];
const FILES = ['height.bin', 'buildings_col.bin', 'data.json', 'trees.bin', 'shrubs.bin', 'furniture.json'];
const MAX_BYTES = 3_000_000;

const src = process.argv[2] ?? GAME_WORLD;
const out = join(dirname(fileURLToPath(import.meta.url)), '../../tests/fixtures/world');

const full = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
const tiles = TILES.map((id) => {
  const t = full.tiles.find((x) => x.id === id);
  if (!t) throw new Error(`tile ${id} is not in ${src}`);
  return { ...t, files: Object.fromEntries(FILES.map((f) => [f, statSync(join(src, 'tiles', id, f)).size])) };
});
const bytes = tiles.flatMap((t) => Object.values(t.files)).reduce((a, b) => a + b, 0);
if (bytes > MAX_BYTES) throw new Error(`fixture would be ${bytes} bytes, more than ${MAX_BYTES}`);

rmSync(out, { recursive: true, force: true });
for (const id of TILES) {
  mkdirSync(join(out, 'tiles', id), { recursive: true });
  for (const f of FILES) copyFileSync(join(src, 'tiles', id, f), join(out, 'tiles', id, f));
}
const manifest = {
  version: full.version,
  origin: full.origin,
  tileSize: full.tileSize,
  step: full.step,
  samples: full.samples,
  bounds: {
    x0: Math.min(...tiles.map((t) => t.x0)),
    x1: Math.max(...tiles.map((t) => t.x0)) + full.tileSize,
    z0: Math.min(...tiles.map((t) => t.z0)),
    z1: Math.max(...tiles.map((t) => t.z0)) + full.tileSize,
  },
  tiles,
};
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log(`fixture: ${TILES.join(', ')}, ${(bytes / 1e6).toFixed(2)} MB in ${out}`);
