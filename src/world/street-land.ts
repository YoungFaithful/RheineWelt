// Whose ground is it? The land of streets, ways and squares from the land register (switch `streetLand`), in blocks of 2 km:
// content/ground/street-land/ of the region, made by its tools/ground/street_land.py. ground-reason.ts goes by it. For a page,
// a worker or a tool. No three.js.
import { read } from './files';

const BLOCK = 2000;
const FILES = import.meta.glob('@region/content/ground/street-land/*.json', { eager: true, query: '?url&no-inline', import: 'default' }) as Record<string, string>;
const BY_NAME = new Map(Object.entries(FILES).map(([path, url]) => [path.replace(/^.*\/|\.json$/g, ''), url]));

/** The file for the tile with this corner, or null where the region has none. */
export const landFile = (x0: number, z0: number): string | null => BY_NAME.get(`${Math.floor(x0 / BLOCK)}_${Math.floor(z0 / BLOCK)}`) ?? null;

/** Outlines in world metres, x and z in turn, out of the steps in decimetres. */
export function outlines(shapes: readonly number[][][]): number[][] {
  return shapes.flat().map((steps) => {
    const at = [0, 0];
    return steps.map((s, i) => (at[i % 2]! += s) / 10);
  });
}

const blocks = new Map<string, Promise<number[][]>>();

/** All outlines of the block, holes among them: a place is street land where an odd number of them lies round it. */
export function streetLand(x0: number, z0: number): Promise<number[][]> | undefined {
  const file = landFile(x0, z0);
  if (!file) return undefined;
  let block = blocks.get(file);
  if (!block) {
    block = read(file).then((r) => r.json() as Promise<{ shapes: number[][][] }>).then((f) => outlines(f.shapes));
    blocks.set(file, block);
    block.catch(() => blocks.delete(file)); // asked again for the next tile
  }
  return block;
}

/** Without the file the ground is judged as if nobody knew whose it is. */
export const landOf = (x0: number, z0: number): Promise<number[][] | undefined> =>
  Promise.resolve(streetLand(x0, z0)).catch((e: unknown) => (console.warn(`world: no street land at ${x0}, ${z0}`, e), undefined));
