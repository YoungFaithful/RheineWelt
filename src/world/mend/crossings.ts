// Where people cross a street its pavement is laid up to the kerb (switch `pavedCrossings`). The baked streets run their strip of
// lawn between walk and kerb on past every crossing and round the corner, so that people wait for the light on turf. Beside a
// lowered kerb of a crossing the strip takes the stones of the walk behind it and ends straight across. A scrap of lawn left over
// before the next paving or the end of the kerb is laid too, and so is a small patch of lawn or grit in the middle of paving. Lawn with no walk behind it stays. Pure.
import type { KerbLine } from '../../core/types';
import { partInside } from '../clip';
import { LyingOn } from '../lying-on';
import { cutGeometry, type Outline } from '../openings';
import { sheetsOf, withSheets, type Sheet } from './glb';
import { geometryOf, joined, sheetOf } from './sheets';

/** Along the kerb from the lowered stones, metres; a rest of lawn shorter than `rest` is laid as well; steps. */
const REACH = 12;
const REST = 15;
const STEP = 1;
const ASKED = REACH + REST + 4 * STEP;
/** Deepest strip that is looked at, metres. */
const DEEP = 8;

export interface Laid {
  outline: Outline;
  /** The paving behind it. */
  kind: string;
}

/** Four-sided pieces across the strips to be laid. `kindAt`: what lies at a place, '' for nothing of the street. */
export function crossingStretches(kerbs: readonly KerbLine[], kindAt: (x: number, z: number) => string): Laid[] {
  const out: Laid[] = [];
  for (const k of kerbs) {
    const at = k.drops.filter((d) => d[2] === 'crossing');
    if (k.behind !== 'pavement' || !at.length) continue;
    const P: { x: number; z: number; nx: number; nz: number; s: number; to: number; kind: string }[] = [];
    let run = 0;
    for (let i = 0; i + 3 < k.line.length; i += 2) {
      const [ax, az, bx, bz] = [k.line[i]!, k.line[i + 1]!, k.line[i + 2]!, k.line[i + 3]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.01) continue;
      const n = Math.max(1, Math.round(l / STEP));
      for (let q = 0; q < n + (i + 5 < k.line.length ? 0 : 1); q++) {
        const f = q / n;
        const [x, z, nx, nz] = [ax + (bx - ax) * f, az + (bz - az) * f, -(bz - az) / l, (bx - ax) / l];
        const s = run + l * f;
        // far from every crossing nothing is asked; far enough to tell a rest of lawn from a long strip
        const close = at.some((d) => s > d[0] - ASKED && s < d[1] + ASKED);
        const deep = Math.min(DEEP, k.depth[i / 2]! + (k.depth[i / 2 + 1]! - k.depth[i / 2]!) * f);
        // lawn first, then a walk
        let [green, to, kind] = [false, 0, ''];
        for (let d = 0.4; close && d <= deep + 0.3 && !kind; d += 0.2) {
          const here = kindAt(x + nx * d, z + nz * d);
          if (here === 'verge_grass') green = true;
          else if (green && /^pave_/.test(here)) [to, kind] = [d, here];
        }
        P.push({ x, z, nx, nz, s, to, kind });
      }
      run += l;
    }
    const near = P.map((p) => p.kind !== '' && at.some((d) => p.s > d[0] - REACH && p.s < d[1] + REACH));
    // a rest of lawn between laid ground and the end of the strip
    for (let i = 0; i < P.length; ) {
      if (!P[i]!.kind || near[i]) {
        i++;
        continue;
      }
      let end = i;
      while (end + 1 < P.length && P[end + 1]!.kind && !near[end + 1]) end++;
      if ((near[i - 1] || near[end + 1]) && P[end]!.s - P[i]!.s < REST) near.fill(true, i, end + 1);
      i = end + 1;
    }
    for (let i = 0; i + 1 < P.length; i++) {
      const [a, b] = [P[i]!, P[i + 1]!];
      if (!near[i] || !near[i + 1]) continue;
      const side = (p: typeof a, d: number): [number, number] => [p.x + p.nx * d, p.z + p.nz * d];
      out.push({ outline: [side(a, -0.2), side(b, -0.2), side(b, b.to + 0.3), side(a, a.to + 0.3)], kind: a.kind });
    }
  }
  return out;
}

/** What is laid anew at a crossing: lawn, and the ends of paths in grit. */
const STRIP = /^(verge_grass|path_gravel)$/;
const PAVED = /^pave_[a-z]+$/;
const SOFT = /^path_gravel_edge$/;
/** A patch of lawn or grit in the middle of paving, so near to a crossing (metres) and no larger (square metres), is no ground of its own. */
const SCRAP = { reach: 26, area: 14, rim: 0.4 };
const CELL = 0.25;

/** The file with these pieces laid; `from` says out of which surfaces they are cut. Where pieces overlap the first has the place. */
export function withPieces(file: ArrayBuffer, from: RegExp, pieces: readonly Laid[]): ArrayBuffer {
  const old = sheetsOf(file, from).map((s) => ({ kind: s.kind, geometry: geometryOf(s) }));
  const made = new Map<string, Sheet[]>();
  for (const { geometry } of old)
    for (const { outline, kind } of pieces) {
      const part = partInside(geometry, outline);
      if (!part) continue;
      made.set(kind, [...(made.get(kind) ?? []), sheetOf(kind, part)]);
      cutGeometry(geometry, [outline]);
    }
  if (!made.size) return file;
  const kinds = new RegExp(`^(${[...new Set([...old.map((s) => s.kind), ...made.keys()])].join('|')})$`);
  return withSheets(file, kinds, [...sheetsOf(file, kinds).filter((s) => !from.test(s.kind)), ...old.map((s) => sheetOf(s.kind, s.geometry)), ...[...made.values()].flatMap(joined)]);
}

const lyingIn = (file: ArrayBuffer, only: RegExp): ((x: number, z: number) => string) => {
  const lying = new Map<string, LyingOn>();
  for (const s of sheetsOf(file, only)) lying.set(s.kind, (lying.get(s.kind) ?? new LyingOn()).add(geometryOf(s)));
  return (x, z) => [...lying].find(([, l]) => l.at(x, z) > -Infinity)?.[0] ?? '';
};

/** Small patches between paving near these places go over to the paving round them. */
function withoutScraps(file: ArrayBuffer, spots: readonly (readonly [number, number])[]): ArrayBuffer {
  const all = sheetsOf(file, STRIP);
  const near = (x: number, z: number, reach = SCRAP.reach): boolean => spots.some(([a, b]) => Math.hypot(a - x, b - z) < reach);
  const key = (x: number, z: number): number => (Math.floor(x / CELL) + 200000) * 400009 + Math.floor(z / CELL) + 200000;
  const cells = new Map<number, { x: number; z: number }>();
  const middle = (s: Sheet, k: number): [number, number] => [0, 2].map((c) => (s.position[s.index[k]! * 3 + c]! + s.position[s.index[k + 1]! * 3 + c]! + s.position[s.index[k + 2]! * 3 + c]!) / 3) as [number, number];
  const strip = lyingIn(file, STRIP);
  for (const s of all)
    for (let k = 0; k < s.index.length; k += 3) {
      if (!near(...middle(s, k))) continue;
      const X = [0, 1, 2].map((q) => s.position[s.index[k + q]! * 3]!);
      const Z = [0, 1, 2].map((q) => s.position[s.index[k + q]! * 3 + 2]!);
      for (let x = Math.floor(Math.min(...X) / CELL); x <= Math.floor(Math.max(...X) / CELL); x++)
        for (let z = Math.floor(Math.min(...Z) / CELL); z <= Math.floor(Math.max(...Z) / CELL); z++) {
          const [cx, cz] = [(x + 0.5) * CELL, (z + 0.5) * CELL];
          if (!cells.has(key(cx, cz)) && strip(cx, cz)) cells.set(key(cx, cz), { x: cx, z: cz });
        }
    }
  if (!cells.size) return file;
  const beside = lyingIn(file, PAVED);
  const becomes = new Map<number, string>();
  const seen = new Set<number>();
  for (const [first, at] of cells) {
    if (seen.has(first)) continue;
    seen.add(first);
    const patch = [at];
    const rim = new Map<string, number>();
    let [sides, whole] = [0, true];
    for (let i = 0; i < patch.length; i++) {
      const { x, z } = patch[i]!;
      for (const [a, b] of [[CELL, 0], [-CELL, 0], [0, CELL], [0, -CELL]] as const) {
        const next = key(x + a, z + b);
        if (cells.has(next)) {
          if (!seen.has(next)) patch.push(cells.get(next)!);
          seen.add(next);
          continue;
        }
        sides++;
        // it goes on beyond the reach: the end of a larger lawn
        if (!near(x + a, z + b, SCRAP.reach - 1)) whole = false;
        const kind = beside(x + a, z + b);
        if (kind) rim.set(kind, (rim.get(kind) ?? 0) + 1);
      }
    }
    const paved = [...rim.values()].reduce((s, n) => s + n, 0);
    if (!whole || patch.length * CELL ** 2 > SCRAP.area || paved < sides * SCRAP.rim) continue;
    const kind = [...rim].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    for (const c of patch) becomes.set(key(c.x, c.z), kind);
  }
  if (!becomes.size) return file;
  // the soft rim of the grit goes with it
  const rims = sheetsOf(file, SOFT);
  for (const s of rims)
    s.index = s.index.filter((_, i) => {
      const [x, z] = middle(s, i - (i % 3));
      return ![-3, -2, -1, 0, 1, 2, 3].some((a) => [-3, -2, -1, 0, 1, 2, 3].some((b) => becomes.has(key(x + a * CELL, z + b * CELL))));
    });
  const more: Sheet[] = [];
  for (const s of all) {
    const to = Array.from({ length: s.index.length / 3 }, (_, k) => becomes.get(key(...middle(s, k * 3))));
    const was = s.index;
    for (const kind of new Set(to)) if (kind) more.push({ ...s, kind, index: was.filter((_, i) => to[Math.floor(i / 3)] === kind) });
    s.index = was.filter((_, i) => !to[Math.floor(i / 3)]);
  }
  const kinds = new RegExp(`^(${[...new Set([...all, ...rims, ...more].map((s) => s.kind))].join('|')})$`);
  return withSheets(file, kinds, [...sheetsOf(file, kinds).filter((s) => !STRIP.test(s.kind) && !SOFT.test(s.kind)), ...all, ...rims, ...more]);
}

export function laidAtCrossings(file: ArrayBuffer, kerbs: readonly KerbLine[]): ArrayBuffer {
  const spots = kerbs.flatMap((k) => k.drops.filter((d) => d[2] === 'crossing').map((d) => spotAt(k.line, (d[0] + d[1]) / 2)));
  if (!spots.length) return file;
  return withoutScraps(withPieces(file, STRIP, crossingStretches(kerbs, lyingIn(file, /^(verge_grass|pave_[a-z]+)$/))), spots);
}

/** The place so many metres along a line. */
function spotAt(line: readonly number[], s: number): [number, number] {
  for (let i = 0; i + 3 < line.length; i += 2) {
    const l = Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
    if (s <= l && l > 0) return [line[i]! + ((line[i + 2]! - line[i]!) * s) / l, line[i + 1]! + ((line[i + 3]! - line[i + 1]!) * s) / l];
    s -= l;
  }
  return [line.at(-2)!, line.at(-1)!];
}
