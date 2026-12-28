// Finished tiles: mended pavements, garage drives and tidied ground, worked out once by tools/bake/finished_ground.mjs instead of
// in every player's browser (switch `finishedGround`, docs/dev/baked-ground.md). Whatever is missing or does not fit is worked out as before.
import type { Manifest } from '../../core/types';
import type { StreetFiles } from '../mend';
import { sumOf, unzip } from './bytes';
import { unpackGround, type FinishedGround } from './ground';
import { unpackStreets } from './streets';

/** Raise it when mend/, drives/ or the ground plan give another result: files made by older rules are then not used. */
export const RULES = 1;
/** How the files are written. */
export const FORMAT = 1;
/** The one place that says where the files lie: a folder beside the world. To have them inside it: `${world}/ready`. */
export const folderOf = (world: string): string => world.replace(/\/[^/]*$/, '/world-ready');

/** `manifest.json` of the folder. */
export interface FinishedIndex {
  format: number;
  rules: number;
  /** Checksum of the manifest of the world they were made from (`worldSum`). */
  world: string;
  /** Tiles with `ground.bin`, and with `streets.bin`. */
  ground: string[];
  streets: string[];
}
/** What the workers are told. */
export type Finished = Pick<FinishedIndex, 'ground' | 'streets'> & { url: string };
/** The files of one tile. */
export interface FinishedFiles {
  ground: string;
  streets: string | null;
}

export const worldSum = (m: Manifest): string => sumOf(new TextEncoder().encode(JSON.stringify(m)));

/** The files that belong to this world and these rules, or null. `world`: its whole address. */
export async function findFinished(world: string, manifest: Manifest): Promise<Finished | null> {
  const url = folderOf(world);
  try {
    const r = await fetch(`${url}/manifest.json`);
    // some servers answer a missing file with the start page
    if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) return null;
    const { format, rules, world: sum, ground, streets } = (await r.json()) as FinishedIndex;
    if (format === FORMAT && rules === RULES && sum === worldSum(manifest)) return { url, ground, streets };
    console.warn('world: the finished ground belongs to another world or other rules, it is worked out here');
  } catch (e) {
    console.warn('world: no finished ground', e);
  }
  return null;
}

export const filesOf = (f: Finished | null | undefined, id: string): FinishedFiles | undefined =>
  f?.ground.includes(id) ? { ground: `${f.url}/${id}/ground.bin`, streets: f.streets.includes(id) ? `${f.url}/${id}/streets.bin` : null } : undefined;

const bytes = async (url: string): Promise<Uint8Array<ArrayBuffer>> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return unzip(new Uint8Array(await r.arrayBuffer()));
};
const orNull = async <T>(what: string, read: () => Promise<T>): Promise<T | null> => {
  try {
    return await read();
  } catch (e) {
    console.warn(`world: ${what} not used, it is worked out here`, e);
    return null;
  }
};

export const readGround = (url: string): Promise<FinishedGround | null> => orNull(url, async () => unpackGround(await bytes(url)));
export const readStreets = (url: string, baked: ArrayBuffer): Promise<StreetFiles | null> => orNull(url, async () => unpackStreets(baked, await bytes(url)));
