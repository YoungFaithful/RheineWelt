// Where the wheelie bins of a house stand, and how. They belong on the plot and out of the way: along the side wall, beside the
// garage, behind the hedge or fence at the gate; only a house with no other room has them beside its front door or at the end of
// its front wall, two at most. Whoever puts a bin back
// does not measure: each is turned and set a little off, one is left standing forward, now and then one still waits at the kerb. Pure.
import { face, hash, type KerbPoint } from '../geometry';
import type { Door } from '../gardens/plots';

/** A row of places against something: the first place, the way the row goes on, and where the fronts look (away from the wall). */
export interface BinRow {
  why: 'side' | 'garage' | 'gate' | 'door' | 'corner';
  x: number;
  z: number;
  ux: number;
  uz: number;
  fx: number;
  fz: number;
  most: number;
}
/** One metre of the plot's border to the pavement: its outer edge, the kerb before it, metres to the front wall. */
export interface Border {
  x: number;
  z: number;
  k: KerbPoint;
  front: number;
}

/** Half a bin and a hand's breadth to the wall. */
const OFF = 0.42;
/** Half a garage door and half a bin. */
const BESIDE_GARAGE = 1.65;
const BESIDE_DOOR = 1.05;

/** The rows a house could have, best first. `fenced`: is there a hedge, fence or wall to stand behind? */
export function binRows(ring: readonly number[], plot: readonly Border[], gate: number, doors: readonly Door[], fenced: (x: number, z: number) => boolean): BinRow[] {
  const at = plot[gate]!;
  const { nx, nz } = at.k;
  const depth = (x: number, z: number): number => (x - at.x) * nx + (z - at.z) * nz;
  const n = ring.length / 2;
  let twice = 0;
  for (let i = 0; i < n; i++) twice += ring[2 * i]! * ring[(2 * i + 3) % (2 * n)]! - ring[(2 * i + 2) % (2 * n)]! * ring[2 * i + 1]!;
  const out = twice > 0 ? 1 : -1;
  const side: (BinRow & { d: number })[] = [];
  const front: BinRow[] = [];
  for (let i = 0; i < n; i++) {
    let [ax, az, bx, bz] = [ring[2 * i]!, ring[2 * i + 1]!, ring[(2 * i + 2) % (2 * n)]!, ring[(2 * i + 3) % (2 * n)]!];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 2) continue;
    const [fx, fz] = [((bz - az) / l) * out, (-(bx - ax) / l) * out];
    if (fx * nx + fz * nz < -0.9 && l > 4 && depth(ax, az) < at.front + 1.5) {
      const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
      for (const [x, z, s] of [[ax, az, 1], [bx, bz, -1]] as const) front.push({ why: 'corner', x: x + ux * s * 0.45 + fx * OFF, z: z + uz * s * 0.45 + fz * OFF, ux: ux * s, uz: uz * s, fx, fz, most: 2 });
    }
    if (Math.abs(fx * nx + fz * nz) > 0.4) continue;
    if (depth(bx, bz) < depth(ax, az)) [ax, az, bx, bz] = [bx, bz, ax, az];
    const d = depth(ax, az);
    if (d > at.front + 4) continue;
    const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
    side.push({ why: 'side', x: ax + ux * 0.7 + fx * OFF, z: az + uz * 0.7 + fz * OFF, ux, uz, fx, fz, most: Math.min(4, Math.floor((l - 0.7) / 0.7)), d: Math.hypot(ax - at.x, az - at.z) });
  }
  const rows: BinRow[] = side.sort((a, b) => a.d - b.d || a.x - b.x).map(({ d: _, ...r }) => r);
  const near = (garage: boolean): Door[] => doors.filter((q) => q.garage === garage && Math.hypot(q.x - at.x, q.z - at.z) < at.front + 9).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z) || a.x - b.x);
  const beside = (q: Door, by: number, why: BinRow['why'], most: number): void => {
    for (const s of [1, -1]) rows.push({ why, x: q.x - q.nz * by * s + q.nx * OFF, z: q.z + q.nx * by * s + q.nz * OFF, ux: -q.nz * s, uz: q.nx * s, fx: q.nx, fz: q.nz, most });
  };
  for (const q of near(true).slice(0, 2)) beside(q, BESIDE_GARAGE, 'garage', 2);
  if (at.front > 3) {
    for (const s of [3, -3]) {
      const e = plot[gate + s];
      const on = plot[gate + s + Math.sign(s)];
      if (!e || !on || !fenced(e.x, e.z)) continue;
      const l = Math.hypot(on.x - e.x, on.z - e.z) || 1;
      rows.push({ why: 'gate', x: e.x + nx * 0.75, z: e.z + nz * 0.75, ux: (on.x - e.x) / l, uz: (on.z - e.z) / l, fx: nx, fz: nz, most: 3 });
    }
  }
  for (const q of near(false).slice(0, 1)) beside(q, BESIDE_DOOR, 'door', 2);
  return [...rows, ...front];
}

export interface BinPlace {
  x: number;
  z: number;
  r: number;
}
/** Limits: metres a bin stands forward of its row, and radians it is turned; more for the one that was just used. */
export const BIN_SLACK = { out: 0.14, turn: 0.2, usedOut: 0.42, usedTurn: 0.6 } as const;

/** Where bin number `i` of the row ends up; `calm` = 0 … 1 takes the disorder back (1 = in line). */
export function binPlace(row: BinRow, i: number, house: number, calm = 0): BinPlace {
  // some people are tidy
  const loose = (0.35 + 0.65 * hash(house, 41)) * (1 - calm);
  const j = (n: number): number => 2 * hash(house + i * 7, n) - 1;
  const used = hash(house, 43) < 0.35 && i === Math.floor(hash(house, 44) * 3);
  const along = i * 0.66 + 0.05 * loose * j(51);
  const out = used ? (0.24 + 0.18 * hash(house, 45)) * (1 - calm) : BIN_SLACK.out * loose * hash(house + i * 7, 52);
  // never dead straight: at least a degree or two
  const turn = (used ? 0.25 + 0.35 * hash(house, 46) : 0.03 + (BIN_SLACK.turn - 0.03) * loose * Math.abs(j(53))) * (j(54) < 0 ? -1 : 1) * (1 - calm * 0.7);
  return { x: row.x + row.ux * along + row.fx * out, z: row.z + row.uz * along + row.fz * out, r: face(row.fx, row.fz) + turn };
}

/** One bin still stands at the kerb, handle to the house: which metre of the border, or null. */
export function binAtKerb(plot: readonly Border[], gate: number, house: number): BinPlace | null {
  if (hash(house, 47) > 0.07) return null;
  for (const s of [2, 3, -2, -3, 4, -4]) {
    const e = plot[gate + s];
    if (!e || e.k.drop !== null || e.k.depth < 2) continue;
    const by = 0.6 + 0.12 * hash(house, 48);
    return { x: e.k.x + e.k.nx * by, z: e.k.z + e.k.nz * by, r: face(-e.k.nx, -e.k.nz) + 0.7 * (hash(house, 49) - 0.5) };
  }
  return null;
}
