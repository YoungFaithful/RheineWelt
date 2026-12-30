// The posts of bus and tram stops as they stand in Düsseldorf: a framed board beside a slim post, a case with the timetable below
// (tools/assets/props/stops.py), prints with name and lines of each stop (tools/signs/flags.py); switch `mouldedStops`.
// Where a stop stands and which name it has is decided in place-signs.ts. A stop without a board of its own keeps the round sign.
import * as THREE from 'three';
import type { Placed } from './catalogue';
import type { LayerItem, LayerModel } from './layer';
import type { SignBook } from './sign-facts';
import { stopSign } from '../stops/plan';

/** Prints by the name of the stop, places in the picture (u0, v0, u1, v1); '' = the timetable. */
export interface Flags {
  picture: string;
  cells: Record<string, [number, number, number, number]>;
}
/** The boards that belong to the sign facts in use; null when there are none. */
export async function stopFlags(book: Pick<SignBook, 'words'>): Promise<Flags | null> {
  const folder = book.words.slice(0, book.words.lastIndexOf('/'));
  const r = folder ? await fetch(`${folder}/flags.json`).catch(() => null) : null;
  if (!r?.ok || (r.headers.get('content-type') ?? '').includes('text/html')) return null;
  const flags = (await r.json()) as Flags;
  return { ...flags, picture: `${folder}/${flags.picture}` };
}
/** Metres up to which each level is drawn. */
export const STOP_LEVELS = { near: 14, mid: 45, far: 150 } as const;
/** Width, height, middle x and y, how far before the middle of the post: as in stops.py. */
const FLAG = [0.5, 0.86, -0.318, 2.78, 0.0135] as const;
const CASE = [0.3, 0.517, -0.218, 1.46, 0.0185] as const;

/** The stop that a post belongs to, if it carries nothing but the round sign and the name, and there is a board for it.
 *  A post placed as a stop of its own (switch `stopSigns`) has its name in the region's list. */
export function stopName(o: Pick<Placed, 'id' | 'stop' | 'signs'>, flags: Flags | null): string | null {
  if (o.stop) {
    const own = stopSign(o.id).name;
    return own && flags && own in flags.cells ? own : null;
  }
  const cells = o.signs?.faces.map((f) => f.cell) ?? [];
  const name = cells.find((c) => c.startsWith('stop:'))?.slice(5);
  return name !== undefined && flags && name in flags.cells && cells.every((c) => c === '224' || c.startsWith('stop:')) ? name : null;
}

/** A print on both sides; `aPart` 0 = a face, for the shader of the signs. */
function print([w, h, x, y, out]: readonly number[]): THREE.BufferGeometry {
  const sides = [new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(x!, y!, -out!), new THREE.PlaneGeometry(w, h).translate(x!, y!, out!)];
  const g = new THREE.BufferGeometry();
  const all = (name: string): number[] => sides.flatMap((s) => [...s.getAttribute(name).array]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(all('position'), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(all('normal'), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(all('uv').map((v, i) => (i % 2 ? 1 - v : v)), 2)); // the picture begins at the top
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(8).fill(0), 1));
  g.setIndex(sides.flatMap((s, k) => [...s.getIndex()!.array].map((i) => i + 4 * k)));
  g.computeBoundingSphere();
  return g;
}

export function printModels(material: THREE.Material): Map<string, LayerModel> {
  const one = (g: THREE.BufferGeometry, to: number): LayerModel => ({ levels: [{ parts: [{ geometry: g, material }], to, shadow: 'receive' }], radius: 3.4 });
  return new Map([['flag', one(print(FLAG), STOP_LEVELS.far)], ['case', one(print(CASE), 60)]]);
}

/** `timed`: posts that are stops of their own get their timetable from src/world/stops/ instead of the common print. */
export function* printItems(objects: readonly Placed[], flags: Flags, matrixOf: (o: Placed) => THREE.Matrix4, timed = false): Generator<LayerItem> {
  for (const o of objects) {
    const name = stopName(o, flags);
    if (name === null) continue;
    // the names of the plates that it replaces: who hides or fells a post finds them (signIds)
    const matrix = matrixOf({ ...o, scaleX: 1 });
    yield { id: `${o.id}#sign0`, model: 'flag', matrix, data: flags.cells[name]! };
    if (!(timed && o.stop)) yield { id: `${o.id}#sign1`, model: 'case', matrix, data: flags.cells['']! };
  }
}
