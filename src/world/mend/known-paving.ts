// Pavements whose stones somebody knows (content/ground/paving.json of the region; switch `knownPaving`): laid in bands along their
// kerb, so the bands follow a bend as pavers lay them. Whatever was there before, lawn too, goes. Pure.
import * as THREE from 'three';
import listed from '@region/content/ground/paving.json';
import type { KerbLine } from '../../core/types';
import { partInside } from '../clip';
import { insideRing } from '../lines';
import { cutGeometry } from '../openings';
import { withPieces, type Laid } from './crossings';

export interface KnownPaving {
  ring: readonly number[];
  /** Kind and depth in metres, from the kerb inwards. */
  bands: readonly (readonly [string, number])[];
}

const GROUND = /^(pave_[a-z]+|path_paving|path_gravel|walk_gravel|verge_grass)$/;

/** Bands along the kerbs inside the ring. The pieces of a band meet without a gap; at the inner side of a bend they overlap. */
export function bandsAlong(kerbs: readonly KerbLine[], { ring, bands }: KnownPaving): Laid[] {
  const out: Laid[] = [];
  for (const { line, behind } of kerbs) {
    if (behind !== 'pavement') continue;
    const P: { x: number; z: number; nx: number; nz: number }[] = [];
    for (let i = 0; i + 1 < line.length; i += 2) {
      const [a, b] = [Math.max(0, i - 2), Math.min(line.length - 2, i + 2)];
      const [dx, dz] = [line[b]! - line[a]!, line[b + 1]! - line[a + 1]!];
      const l = Math.hypot(dx, dz) || 1;
      P.push({ x: line[i]!, z: line[i + 1]!, nx: -dz / l, nz: dx / l });
    }
    for (let i = 0; i + 1 < P.length; i++) {
      const [a, b] = [P[i]!, P[i + 1]!];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.01 || !insideRing((a.x + b.x) / 2, (a.z + b.z) / 2, ring as number[])) continue;
      let [from, deep] = [-0.2, 0];
      for (const [kind, wide] of bands) {
        const to = (deep += wide);
        const at = (p: typeof a, d: number): [number, number] => [p.x + p.nx * d, p.z + p.nz * d];
        out.push({ outline: [at(a, from), at(b, from), at(b, to), at(a, to)], kind });
        from = to;
      }
    }
  }
  return out;
}

/** The ring in triangles, for what the bands do not reach: the wedge at the outside of a bend. */
export function filled({ ring, bands }: KnownPaving): Laid[] {
  const kind = bands[bands.length - 1]![0];
  return inTriangles(ring).map((outline) => ({ outline, kind }));
}
/** A ring x, z, … as triangles, for cuts that need outlines without dents. */
export function inTriangles(ring: readonly number[]): [number, number][][] {
  const P = Array.from({ length: ring.length / 2 }, (_, i) => new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
  return THREE.ShapeUtils.triangulateShape(P, []).map((t) => t.map((i): [number, number] => [P[i!]!.x, P[i!]!.y]));
}

/** Strips of bank inside a known pavement (made when a tile loads, so not in its file) become its stones. */
export function knownBanks(pieces: readonly { geometry: THREE.BufferGeometry; kind: string }[], known: readonly KnownPaving[] = listed.known as unknown as KnownPaving[]): { geometry: THREE.BufferGeometry; kind: string }[] {
  const out: { geometry: THREE.BufferGeometry; kind: string }[] = [];
  for (const { outline, kind } of known.flatMap(filled))
    for (const p of pieces) {
      if (!/^bank_(grass|paved|gravel)$/.test(p.kind)) continue;
      const part = partInside(p.geometry, outline);
      if (!part) continue;
      out.push({ geometry: part, kind });
      cutGeometry(p.geometry, [outline]);
    }
  return out;
}

export function laidAsKnown(file: ArrayBuffer, kerbs: readonly KerbLine[], known: readonly KnownPaving[] = listed.known as unknown as KnownPaving[]): ArrayBuffer {
  for (const k of known) {
    const pieces = [...bandsAlong(kerbs, k), ...filled(k)];
    if (pieces.length) file = withPieces(file, GROUND, pieces);
  }
  return file;
}
