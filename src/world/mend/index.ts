// The streets of a tile with their pavements mended (rows.ts), as files: whoever reads `roads.glb` reads this one. Pure.
import type { KerbLine } from '../../core/types';
import { townOf, type TownMap } from '../town';
import { laidAtCrossings } from './crossings';
import { laidAsKnown } from './known-paving';
import { sheetsOf, withSheets, type Sheet } from './glb';
import { COVERS, fillHoles, GREEN } from './holes';
import { MENDED, mendRows, READ, type Report } from './rows';

export interface StreetFiles {
  /** `roads.glb` and `terrain_hide.bin` of the tile. */
  file: ArrayBuffer;
  hide: Uint8Array;
}

/** The ways of a pedestrian zone are setts, not the small stones of a garden path. */
const PATHS = /^path_(paving|sett)$/;
function inSetts(file: ArrayBuffer, map: TownMap): ArrayBuffer {
  const town = townOf(map);
  if (!town) return file;
  const old = sheetsOf(file, PATHS);
  const sheets = old.flatMap((s): Sheet[] => {
    if (s.kind !== 'path_paving') return [s];
    const [setts, stay]: [number[], number[]] = [[], []];
    for (let k = 0; k < s.index.length; k += 3) {
      const c = [s.index[k]!, s.index[k + 1]!, s.index[k + 2]!];
      const mid = (of: number): number => c.reduce((sum, v) => sum + s.position[v * 3 + of]!, 0) / 3;
      (town(mid(0), mid(2)) ? setts : stay).push(...c);
    }
    return [{ ...s, kind: 'path_sett', index: Uint32Array.from(setts) }, { ...s, index: Uint32Array.from(stay) }];
  });
  const of = (kind: string): Sheet[] => {
    const parts = sheets.filter((s) => s.kind === kind && s.index.length);
    if (!parts.length) return [];
    const join = (k: 'position' | 'normal' | 'uv' | 'uv1'): Float32Array => Float32Array.from(parts.flatMap((s) => Array.from(s[k])));
    let from = 0;
    const index = Uint32Array.from(parts.flatMap((s) => {
      const list = Array.from(s.index, (v) => v + from);
      from += s.position.length / 3;
      return list;
    }));
    return [{ kind, position: join('position'), normal: join('normal'), uv: join('uv'), uv1: join('uv1'), index }];
  };
  const [setts, stay] = [of('path_sett'), of('path_paving')];
  // the file has places for as many meshes as it had
  return setts.length + stay.length > old.length ? file : withSheets(file, PATHS, [...setts, ...stay]);
}

/** Triangles of the open ground, two to a square of so many metres. */
const SQUARE = 2;

/** `crossings`: paved up to the kerb where people cross (switch `pavedCrossings`). `known`: known pavements as they are (switch `knownPaving`). */
export function mended(streets: StreetFiles, kerbs: readonly KerbLine[], buildings: readonly { ring: number[] }[], tile: Tile, map?: TownMap, crossings = false, known = false): StreetFiles & { report?: Report } {
  const read = map ? inSetts(streets.file, map) : streets.file;
  const m = mendRows({ sheets: sheetsOf(read, READ), kerbs, buildings });
  const hide = streets.hide.slice();
  // the open ground is left out where streets cover it: that has changed
  if (m) for (const s of squares(m.touched, tile)) leaveOut(hide, s, tile, m.covered);
  let file = m ? withSheets(read, MENDED, m.sheets) : read;
  if (crossings) file = laidAtCrossings(file, kerbs);
  if (known) file = laidAsKnown(file, kerbs);
  return { file: filled(file, hide, buildings, tile), hide, report: m?.report };
}

type Tile = { x0: number; z0: number; size: number };

/** The squares of the open ground that outlines touch. */
function squares(outlines: readonly (readonly (readonly [number, number])[])[], tile: Tile): Set<number> {
  const n = tile.size / SQUARE;
  const seen = new Set<number>();
  for (const o of outlines) {
    const [X, Z] = [o.map((p) => (p[0] - tile.x0) / SQUARE), o.map((p) => (p[1] - tile.z0) / SQUARE)];
    for (let j = Math.max(0, Math.floor(Math.min(...Z))); j <= Math.min(n - 1, Math.floor(Math.max(...Z))); j++) {
      for (let i = Math.max(0, Math.floor(Math.min(...X))); i <= Math.min(n - 1, Math.floor(Math.max(...X))); i++) seen.add(j * n + i);
    }
  }
  return seen;
}

/** Marks the two triangles of a square that are covered all over, and takes the mark off the others. */
function leaveOut(hide: Uint8Array, square: number, tile: Tile, covered: (x: number, z: number) => boolean): void {
  const n = tile.size / SQUARE;
  const [i, j] = [square % n, Math.floor(square / n)];
  for (const far of [0, 1]) {
    let whole = true;
    for (let a = 0; a <= 8 && whole; a++) {
      for (let b = 0; a + b <= 8 && whole; b++) {
        const [u, w] = [0.01 + (a / 8) * 0.97, 0.01 + (b / 8) * 0.97];
        whole = covered(tile.x0 + (i + (far ? 1 - u : u)) * SQUARE, tile.z0 + (j + (far ? 1 - w : w)) * SQUARE);
      }
    }
    const k = square * 2 + far;
    if (whole) hide[k >> 3]! |= 1 << (k & 7);
    else hide[k >> 3]! &= ~(1 << (k & 7));
  }
}

/** The file with the holes between its surfaces filled. */
function filled(file: ArrayBuffer, hide: Uint8Array, buildings: readonly { ring: number[] }[], tile: Tile): ArrayBuffer {
  const sheets = sheetsOf(file, COVERS);
  const { sheets: more, inside, covered, moved } = fillHoles(sheets, tile, buildings);
  if (!more.length && !moved.size) return file;
  // lawn that was laid there goes
  const green = sheets.filter((s) => GREEN.test(s.kind));
  for (const s of green) {
    const [P, I] = [s.position, s.index];
    const mid = (k: number, c: number): number => (P[I[k]! * 3 + c]! + P[I[k + 1]! * 3 + c]! + P[I[k + 2]! * 3 + c]!) / 3;
    s.index = I.filter((_, i) => !inside(mid(i - (i % 3), 0), mid(i - (i % 3), 2)));
  }
  const cells: [number, number][][] = more.flatMap(({ position: P }) => Array.from({ length: P.length / 3 }, (_, k): [number, number][] => [[P[k * 3]!, P[k * 3 + 2]!]]));
  // only more is left out: what the lawn covers is not known here
  const was = hide.slice();
  for (const s of squares(cells, tile)) leaveOut(hide, s, tile, covered);
  for (let k = 0; k < hide.length; k++) hide[k]! |= was[k]!;
  // scraps go over to the sheet of their neighbour as they are
  for (const [s, tris] of moved) {
    for (const kind of new Set(tris.values())) more.push({ ...s, kind, index: s.index.filter((_, i) => tris.get(i - (i % 3)) === kind) });
    s.index = s.index.filter((_, i) => !tris.has(i - (i % 3)));
  }
  const only = new RegExp(`^(${[...new Set([...more, ...green, ...moved.keys()].map((s) => s.kind))].join('|')})$`);
  return withSheets(file, only, [...sheets.filter((s) => only.test(s.kind)), ...more]);
}
