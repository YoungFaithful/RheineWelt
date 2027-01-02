// Holes and scraps in the streets (switch `realPavements`). Between the surfaces of the baked streets small places are left over that nobody
// owns: at drive ends, behind a kerb that bulges, where two tiles meet. The open ground shows there, as a sharp triangle of lawn on the
// asphalt; and strips of verge a hand wide. One surface owns every patch of ground: such a place takes the surface it has most of around it, and a scrap of paving joins its neighbour in
// the same way. Only places shut in
// by the street are filled; a front garden or an island with a kerb round it is ground of its own. The filling lies a hair under its neighbours and
// reaches a little below them, so its own edge is never seen. Pure.
import type { Sheet } from './glb';

/** Side of a cell, metres. */
const CELL = 0.25;
/** Smaller patches (square metres) or thinner ones (metres) are no ground of their own. */
export const PATCH = { area: 4, wide: 0.5 };
/** A hole that lies on the carriageway is filled up to this size, square metres, if so much of its rim is asphalt or gutter. */
const STREET = { area: 14, share: 0.4 };
/** Seldom more than this of a rim may be a house or, off the carriageway, the border of the tile. */
const OPEN = 0.2;
/** Under the neighbours, metres. */
const UNDER = 0.003;

/** What can fill a hole: what people walk and drive on, and lawn beside the street. */
const FILLS = /^(road|pave|path|drive)_(?!.*edge$)/;
/** Lawn that is laid: together with the open ground beside it one patch. */
export const GREEN = /^(verge|bank)_(?!.*edge$)/;
/** Laid ground that is no carriageway: a scrap of it joins what lies beside it. */
const LAID = /^(pave|path|drive)_(?!.*edge$)/;
const CARRIAGEWAY = /^(road|gutter)/;
const KERB = /^kerb/;
export const COVERS = /^(pave|verge|bank|path|drive|road|gutter|kerb|tram|rail|ballast|sleeper)(?!.*_edge$)/;

export interface Hole {
  x: number;
  z: number;
  area: number;
  /** Mean width, metres. */
  wide: number;
  /** What filled it. */
  kind: string;
  /** What a scrap was before; none for a hole. */
  was?: string;
}

interface Tile {
  x0: number;
  z0: number;
  size: number;
}

/** Calls `at` for every cell whose middle a triangle covers. */
function cells(n: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number, at: (k: number) => void): void {
  const [z0, z1] = [Math.max(0, Math.ceil(Math.min(az, bz, cz) - 0.5)), Math.min(n - 1, Math.floor(Math.max(az, bz, cz) - 0.5))];
  for (let j = z0; j <= z1; j++) {
    const z = j + 0.5;
    let [from, to] = [Infinity, -Infinity];
    const cut = (px: number, pz: number, qx: number, qz: number): void => {
      if (pz <= z === qz <= z) return;
      const x = px + ((qx - px) * (z - pz)) / (qz - pz);
      if (x < from) from = x;
      if (x > to) to = x;
    };
    cut(ax, az, bx, bz);
    cut(bx, bz, cx, cz);
    cut(cx, cz, ax, az);
    for (let i = Math.max(0, Math.ceil(from - 0.5)); i <= Math.min(n - 1, Math.floor(to - 0.5)); i++) at(j * n + i);
  }
}

/** Finds the holes between the sheets, and what fills them (one sheet per kind). */
export function fillHoles(sheets: readonly Sheet[], tile: Tile, buildings: readonly { ring: readonly number[] }[] = []): { holes: Hole[]; sheets: Sheet[]; inside: (x: number, z: number) => boolean; covered: (x: number, z: number) => boolean; moved: Map<Sheet, Map<number, string>> } {
  const n = Math.round(tile.size / CELL);
  const kinds: string[] = [''];
  /** Per cell: which kind (0 nothing), and which triangle of which sheet. */
  const [what, face, whose] = [new Uint8Array(n * n), new Uint32Array(n * n), new Uint8Array(n * n)];
  const HOUSE = 255;
  const order = (kind: string): number => (KERB.test(kind) ? 3 : kind.startsWith('gutter') ? 2 : FILLS.test(kind) ? 1 : 0);
  const sorted = sheets.filter((s) => COVERS.test(s.kind) && !GREEN.test(s.kind)).sort((a, b) => order(a.kind) - order(b.kind));
  sorted.forEach((s, which) => {
    let id = kinds.indexOf(s.kind);
    if (id < 0) id = kinds.push(s.kind) - 1;
    const [P, I] = [s.position, s.index];
    const X = (k: number): number => (P[I[k]! * 3]! - tile.x0) / CELL;
    const Z = (k: number): number => (P[I[k]! * 3 + 2]! - tile.z0) / CELL;
    for (let k = 0; k < I.length; k += 3) {
      cells(n, X(k), Z(k), X(k + 1), Z(k + 1), X(k + 2), Z(k + 2), (c) => {
        what[c] = id;
        face[c] = k;
        whose[c] = which;
      });
    }
  });
  for (const { ring } of buildings) {
    // a fan, counted: inside where an odd number of its triangles lies
    const seen = new Map<number, number>();
    const m = ring.length / 2;
    for (let i = 1; i + 1 < m; i++) {
      const p = [0, i, i + 1].flatMap((q) => [(ring[q * 2]! - tile.x0) / CELL, (ring[q * 2 + 1]! - tile.z0) / CELL]) as [number, number, number, number, number, number];
      cells(n, ...p, (c) => seen.set(c, (seen.get(c) ?? 0) ^ 1));
    }
    for (const [c, odd] of seen) if (odd && !what[c]) what[c] = HOUSE;
  }
  const flags = kinds.map((k) => ({ fills: FILLS.test(k), street: CARRIAGEWAY.test(k), kerb: KERB.test(k), tracks: /^(tram|rail|ballast|sleeper)/.test(k) }));
  const most = STREET.area / CELL ** 2;
  const filled = new Uint8Array(n * n);
  const stack = new Int32Array(n * n);
  const holes: Hole[] = [];
  const moved = scraps();
  const seen = new Uint8Array(n * n);
  const made = new Map<string, { position: number[]; normal: number[]; uv: number[]; uv1: number[]; index: number[] }>();
  for (let start = 0; start < n * n; start++) {
    if (what[start] || seen[start]) continue;
    const { inside, rim, size, border, sides } = piece(start, 0, seen);
    const house = rim.filter((q) => what[q] === HOUSE).length;
    if (size > most || house > sides * OPEN || !rim.length) continue;
    // the bed of tracks sees to its own edges
    if (rim.some((q) => flags[what[q]!]?.tracks)) continue;
    const area = size * CELL ** 2;
    const wide = (2 * area) / (sides * CELL);
    const count = new Map<number, number>();
    let [street, kerb] = [0, 0];
    for (const q of rim) {
      const f = flags[what[q]!];
      if (!f) continue;
      if (f.street) street++;
      if (f.kerb) kerb++;
      if (f.fills) count.set(what[q]!, (count.get(what[q]!) ?? 0) + 1);
    }
    // the carriageway goes on in the next tile
    const onRoad = street > (sides - border) * STREET.share;
    if (!onRoad && border > sides * OPEN) continue;
    if (!onRoad && area > PATCH.area && wide > PATCH.wide) continue;
    // on the carriageway only what one drives on; behind a kerb never asphalt of the street
    let best = -1;
    for (const [id, many] of count) if ((onRoad ? kinds[id]!.startsWith('road') : !kinds[id]!.startsWith('road') || !kerb) && many > (count.get(best) ?? 0)) best = id;
    // a strip between two kerbs is laid with stones
    const stones = best < 0 && !onRoad && kerb ? (kinds.find((k) => /^pave_/.test(k)) ?? '') : '';
    if (best < 0 && !stones) continue;
    const kind = stones || kinds[best]!;
    const from = rim.filter((q) => (stones ? flags[what[q]!]!.kerb : what[q] === best));
    for (const c of inside) filled[c] = 1;
    // under the edge of what lies round it, but not under what lies lower
    const all = new Set(inside);
    for (const c of inside) {
      const [i, j] = [c % n, Math.floor(c / n)];
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          if (i + a < 0 || i + a >= n || j + b < 0 || j + b >= n) continue;
          const q = c + a + b * n;
          const f = flags[what[q]!];
          if (what[q] === HOUSE || !what[q] || !f) continue;
          if (what[q] === best || f.kerb || (f.fills && kinds[what[q]!]!.startsWith('road') === kind.startsWith('road')) || (onRoad && f.street)) all.add(q);
        }
      }
    }
    // height from the neighbours; the picture goes on as in the largest triangle beside it
    const heights = from.map((q): [number, number, number] => {
      const s = sorted[whose[q]!]!;
      const [x, z] = [tile.x0 + ((q % n) + 0.5) * CELL, tile.z0 + (Math.floor(q / n) + 0.5) * CELL];
      return [x, z, plane(s, face[q]!, x, z, (v) => s.position[v * 3 + 1]!)];
    });
    let [big, which, at] = [0, sorted[whose[from[0]!]!]!, face[from[0]!]!];
    for (const q of from) {
      const s = sorted[whose[q]!]!;
      const a = Math.abs(double(s, face[q]!));
      if (a > big) [big, which, at] = [a, s, face[q]!];
    }
    const out = made.get(kind) ?? { position: [], normal: [], uv: [], uv1: [], index: [] };
    made.set(kind, out);
    const corner = new Map<number, number>();
    const point = (i: number, j: number): number => {
      const key = j * (n + 1) + i;
      const known = corner.get(key);
      if (known !== undefined) return known;
      const [x, z] = [tile.x0 + i * CELL, tile.z0 + j * CELL];
      let [sum, y] = [0, 0];
      for (const [hx, hz, hy] of heights) {
        const w = 1 / ((hx - x) ** 2 + (hz - z) ** 2 + 0.01) ** 2;
        [sum, y] = [sum + w, y + w * hy];
      }
      const id = out.position.length / 3;
      out.position.push(x, y / sum - UNDER, z);
      out.normal.push(0, 1, 0);
      out.uv.push(plane(which, at, x, z, (v) => which.uv[v * 2]!), plane(which, at, x, z, (v) => which.uv[v * 2 + 1]!));
      out.uv1.push(0, 1);
      corner.set(key, id);
      return id;
    };
    for (const c of all) {
      const [i, j] = [c % n, Math.floor(c / n)];
      const [a, b, d, e] = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)];
      out.index.push(a, e, b, b, e, d);
    }
    let [mx, mz] = [0, 0];
    for (const c of inside) [mx, mz] = [mx + (c % n) + 0.5, mz + Math.floor(c / n) + 0.5];
    holes.push({ x: tile.x0 + (mx / inside.length) * CELL, z: tile.z0 + (mz / inside.length) * CELL, area, wide, kind });
  }
  const inside = (x: number, z: number): boolean => filled[Math.floor((z - tile.z0) / CELL) * n + Math.floor((x - tile.x0) / CELL)] === 1;
  /** The cells that hang together with one and are of its kind, and the cells round them (one for each side). Of large pieces only the size is told, and that it is more than `most`. */
  function piece(start: number, id: number, seen: Uint8Array): { inside: number[]; rim: number[]; size: number; border: number; sides: number } {
    const [inside, rim]: number[][] = [[], []];
    let [top, size, border] = [0, 0, 0];
    const look = (q: number): void => {
      if (what[q] !== id) {
        if (size <= most) rim!.push(q);
      } else if (!seen[q]) {
        seen[q] = 1;
        stack[top++] = q;
      }
    };
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const c = stack[--top]!;
      if (size++ <= most) inside!.push(c);
      const i = c % n;
      if (i > 0) look(c - 1);
      else border++;
      if (i < n - 1) look(c + 1);
      else border++;
      if (c >= n) look(c - n);
      else border++;
      if (c < n * (n - 1)) look(c + n);
      else border++;
    }
    return { inside: inside!, rim: rim!, size, border, sides: rim!.length + border };
  }

  /** Small and thin pieces of paving go over to the kind beside them: which triangles of which sheet become what. */
  function scraps(): Map<Sheet, Map<number, string>> {
    const out = new Map<Sheet, Map<number, string>>();
    const laid = kinds.map((k) => LAID.test(k));
    const seen = new Uint8Array(n * n);
    for (let start = 0; start < n * n; start++) {
      const id = what[start]!;
      if (!laid[id] || seen[start]) continue;
      const { inside, rim, size, border, sides } = piece(start, id, seen);
      if (size > most || border) continue;
      const beside = new Map<number, number>();
      for (const q of rim) beside.set(what[q]!, (beside.get(what[q]!) ?? 0) + 1);
      const area = size * CELL ** 2;
      const wide = (2 * area) / (sides * CELL);
      // the way to a door, and what goes on in the next tile
      if (beside.has(HOUSE) || (area > PATCH.area && wide > PATCH.wide)) continue;
      // lawn is what is neither laid nor street
      let [best, many] = [0, beside.get(0) ?? 0];
      for (const [k, v] of beside) if (laid[k] && v > many) [best, many] = [k, v];
      if (!many) continue;
      const kind = best ? kinds[best]! : 'verge_grass';
      for (const c of inside) {
        const s = sorted[whose[c]!]!;
        const l = out.get(s) ?? new Map<number, string>();
        out.set(s, l);
        l.set(face[c]!, kind);
        what[c] = best;
      }
      let [mx, mz] = [0, 0];
      for (const c of inside) [mx, mz] = [mx + (c % n) + 0.5, mz + Math.floor(c / n) + 0.5];
      holes.push({ x: tile.x0 + (mx / size) * CELL, z: tile.z0 + (mz / size) * CELL, area, wide, kind, was: kinds[id]! });
    }
    return out;
  }
  const covered = (x: number, z: number): boolean => {
    const c = Math.floor((z - tile.z0) / CELL) * n + Math.floor((x - tile.x0) / CELL);
    if (filled[c] === 1) return true;
    // a cell counts by its middle, but a path may end before the cell does: one of the triangles round it has to hold the place itself
    for (const q of [c, c - 1, c + 1, c - n, c + n, c - n - 1, c - n + 1, c + n - 1, c + n + 1]) {
      if (what[q] && what[q] !== HOUSE && holds(sorted[whose[q]!]!, face[q]!, x, z)) return true;
    }
    return false;
  };
  return { holes, inside, covered, moved, sheets: [...made].map(([kind, m]) => ({ kind, position: Float32Array.from(m.position), normal: Float32Array.from(m.normal), uv: Float32Array.from(m.uv), uv1: Float32Array.from(m.uv1), index: Uint32Array.from(m.index) })) };
}

const double = (s: Sheet, k: number): number => {
  const [a, b, c] = [s.index[k]! * 3, s.index[k + 1]! * 3, s.index[k + 2]! * 3];
  const P = s.position;
  return (P[b]! - P[a]!) * (P[c + 2]! - P[a + 2]!) - (P[c]! - P[a]!) * (P[b + 2]! - P[a + 2]!);
};

/** Does a place lie in a triangle, seen from above? */
function holds(s: Sheet, k: number, x: number, z: number): boolean {
  const side = (i: number, j: number): number => {
    const [a, b] = [s.index[k + i]! * 3, s.index[k + j]! * 3];
    return (s.position[b]! - s.position[a]!) * (z - s.position[a + 2]!) - (x - s.position[a]!) * (s.position[b + 2]! - s.position[a + 2]!);
  };
  const [a, b, c] = [side(0, 1), side(1, 2), side(2, 0)];
  return Math.min(a, b, c) >= -1e-6 || Math.max(a, b, c) <= 1e-6;
}

/** What a triangle says at a place, also beside it. */
function plane(s: Sheet, k: number, x: number, z: number, value: (corner: number) => number): number {
  const [a, b, c] = [s.index[k]!, s.index[k + 1]!, s.index[k + 2]!];
  const P = s.position;
  const d = double(s, k);
  if (Math.abs(d) < 1e-6) return value(a);
  const [px, pz] = [x - P[a * 3]!, z - P[a * 3 + 2]!];
  const u = (px * (P[c * 3 + 2]! - P[a * 3 + 2]!) - (P[c * 3]! - P[a * 3]!) * pz) / d;
  const v = ((P[b * 3]! - P[a * 3]!) * pz - px * (P[b * 3 + 2]! - P[a * 3 + 2]!)) / d;
  return value(a) + u * (value(b) - value(a)) + v * (value(c) - value(a));
}
