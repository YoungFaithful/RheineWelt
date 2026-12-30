// Which of the baked fences are drawn (switch `realFences`): runs that close something off, in one kind for a plot.
// The bake sets front garden fences piece by piece; where doors, drives and ways cut them up, stubs were left over
// that stand at the pavement for no reason. Pure, no three.js.
import type { BarrierFile, BarrierPiece, BarrierRun } from './plan';

/** Ends closer than this belong to one enclosure; a gate closes its gap as well. */
const JOIN = 1.5;
/** Pieces that touch like this are one fence and look the same. */
const TOUCH = 0.6;
/** Metres of fence, hedge and gate together from which an enclosure is one. */
const LEAST = 8;
/** What comes this near to the border of the tile may go on in the next one. */
const BORDER = 4;
const TILE = 500;
const GARDEN = 'front garden';

type Line = readonly number[];
const lengthOf = (l: Line): number => {
  let sum = 0;
  for (let i = 0; i + 3 < l.length; i += 2) sum += Math.hypot(l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!);
  return sum;
};

function distance(x: number, z: number, l: Line): number {
  let best = Infinity;
  for (let i = 0; i + 3 < l.length; i += 2) {
    const [dx, dz] = [l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!];
    const t = Math.max(0, Math.min(1, ((x - l[i]!) * dx + (z - l[i + 1]!) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - l[i]! - t * dx, z - l[i + 1]! - t * dz));
  }
  return best;
}

/** Numbers of the lines by the group they hang together in: one's end lies at the other. */
function groups(lines: readonly Line[], gap: number): number[][] {
  const root = lines.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  const boxes = lines.map((l) => {
    const [xs, zs] = [l.filter((_, i) => i % 2 === 0), l.filter((_, i) => i % 2 === 1)];
    return [Math.min(...xs) - gap, Math.min(...zs) - gap, Math.max(...xs) + gap, Math.max(...zs) + gap] as const;
  });
  lines.forEach((l, i) => {
    for (const [x, z] of [[l[0]!, l[1]!], [l[l.length - 2]!, l[l.length - 1]!]] as const) {
      lines.forEach((other, j) => {
        const b = boxes[j]!;
        if (i !== j && x > b[0] && z > b[1] && x < b[2] && z < b[3] && find(i) !== find(j) && distance(x, z, other) < gap) root[find(i)] = find(j);
      });
    }
  });
  const out = new Map<number, number[]>();
  lines.forEach((_, i) => void (out.get(find(i)) ?? out.set(find(i), []).get(find(i))!).push(i));
  return [...out.values()];
}

/** A gate from post to post. */
export const widthOf = (p: BarrierPiece): number[] => [p.x - (p.u[0] * p.w) / 2, p.z - (p.u[1] * p.w) / 2, p.x + (p.u[0] * p.w) / 2, p.z + (p.u[1] * p.w) / 2];
const atBorder = (l: Line): boolean => l.some((v) => Math.abs(v - Math.round(v / TILE) * TILE) < BORDER);

/** `alike`: the fence of one house keeps its look on both sides of its gates, and the gates have it too (switch `straightFences`). */
export function completeRuns(file: BarrierFile, alike = false): BarrierFile {
  const gates = file.pieces.filter((p) => p.t.startsWith('gate'));
  const parts = [...file.runs, ...file.hedges, ...gates];
  const lines = [...file.runs.map((r) => r.line), ...file.hedges.map((h) => h.line), ...gates.map(widthOf)];
  const gone = new Set<unknown>();
  for (const g of groups(lines, JOIN)) {
    if (g.some((i) => parts[i]!.why !== GARDEN || atBorder(lines[i]!)) || g.reduce((sum, i) => sum + lengthOf(lines[i]!), 0) >= LEAST) continue;
    for (const i of g) gone.add(parts[i]);
  }
  const garden = file.runs.filter((r) => r.why === GARDEN && !gone.has(r));
  const looks = new Map<BarrierRun, BarrierRun>();
  let same = groups(garden.map((r) => r.line), TOUCH);
  if (alike) {
    for (const id of new Set(garden.map((r) => r.id))) {
      const of = id ? same.filter((g) => g.some((i) => garden[i]!.id === id)) : [];
      if (of.length > 1) same = [...same.filter((g) => !of.includes(g)), of.flat()];
    }
  }
  for (const g of same) {
    const long = g.map((i) => garden[i]!).reduce((a, b) => (lengthOf(b.line) > lengthOf(a.line) ? b : a));
    const [x, z] = [Math.round(long.line[0]! * 10), Math.round(long.line[1]! * 10)];
    const pick = ((Math.imul(x, 7919) ^ Math.imul(z, 104729)) >>> 0) % 100;
    // some timber fences are close-boarded, some low walls carry a railing
    const t = long.t === 'picket' && long.c !== 'white' && pick < 45 ? 'board' : long.t;
    const crest = (long.t === 'brick' || long.t === 'render') && long.h <= 0.9 && pick < 40;
    for (const i of g) looks.set(garden[i]!, { ...garden[i]!, t, h: long.h, ...(long.c ? { c: long.c } : {}), ...(crest ? { crest: 1 as const } : {}) });
  }
  const gate = (p: BarrierPiece): BarrierPiece => {
    const next = alike && p.why === GARDEN && p.t.startsWith('gate') && garden.find((r) => distance(p.x, p.z, r.line) < p.w / 2 + TOUCH);
    if (!next) return p;
    const { t, h, c } = looks.get(next)!;
    return { ...p, h: Math.max(0.8, Math.min(h, 1.1)), c: c && /^(jaeger|picket|board|rail|weld|chain)$/.test(t) ? c : 'dark' };
  };
  return { ...file, runs: file.runs.filter((r) => !gone.has(r)).map((r) => looks.get(r) ?? r), hedges: file.hedges.filter((h) => !gone.has(h)), pieces: file.pieces.filter((p) => !gone.has(p)).map(gate) };
}
