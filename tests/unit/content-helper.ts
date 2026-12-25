// The real content files, read from disk.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RawContent } from '../../src/core/content';
import { regionDir } from '../../tools/region.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const engine = join(root, 'content');
const region = join(regionDir(root), 'content');
const read = <T>(file: string, dir = region): T => JSON.parse(readFileSync(join(dir, file), 'utf8')) as T;
const all = <T>(folder: string, dir = region): T[] =>
  readdirSync(join(dir, folder))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => read<T>(`${folder}/${f}`, dir));

/** A fresh copy each time, so a test may break it. */
export function readContent(): RawContent {
  return {
    config: read('game.json'),
    balance: read('balance.json', engine),
    places: all('places'),
    people: all('people'),
    items: all('items', engine),
    shops: all('shops'),
    pickups: all('pickups'),
    barriers: read('barriers.json'),
  };
}
