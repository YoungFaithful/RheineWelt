// What grows and collects along the line where a small water meets its bank (switch `bankPlants`): tall grass and herbs that hang
// over it, reeds in groups where the bank is flat, leaves in still corners and before pipes. Everything follows the drawn water
// line, not the mapped one. None where the bank is stone (walls, sills, mouths, steep slopes) or paved. The kind and the last bit
// of the pose come from the place, so it is the same on every visit. Pure maths, no three.js.
import { BEYOND, type WaterLevels } from './flat-water';

type Grid = { x0: number; z0: number; size: number; samples: number };
export type BankKind = 'sedge' | 'reed' | 'stalks' | 'leaves';
export interface BankPlant {
  kind: BankKind;
  x: number;
  y: number;
  z: number;
  /** Towards the land, length 1. */
  nx: number;
  nz: number;
  turn: number;
  /** Radians it hangs over the water. */
  lean: number;
  size: number;
  tone: number;
}

/** Clumps per metre of bank inside a group, for a stream and for standing water. */
const PER_METRE = { stream: 2.1, pond: 1.1 };
/** From this rise per metre nothing tall holds on, and from this share of stone. */
const STEEPEST = 0.7;
const STONY = 0.35;
/** Reeds want a bank flatter than this. */
const FLAT = 0.34;

/** 0 … 1 from a place. */
const chance = (x: number, z: number, n: number): number => {
  const h = Math.sin(Math.round(x * 20) * 12.9898 + Math.round(z * 20) * 78.233 + n * 37.719) * 43758.5453;
  return h - Math.floor(h);
};
/** Groups of some 5 to 15 m with gaps between them, 0 … 1. */
const groups = (x: number, z: number, n: number): number => 0.5 + 0.27 * Math.sin(x * 0.31 + z * 0.23 + n * 2.1) + 0.23 * Math.sin(z * 0.47 - x * 0.19 + n * 4.7);

/** Every plant along the water line of a tile. */
export function bankPlants(w: WaterLevels, tile: Grid): BankPlant[] {
  const n = tile.samples;
  const step = tile.size / (n - 1);
  const out: BankPlant[] = [];
  const at = (k: number): [number, number] => [tile.x0 + (k % n) * step, tile.z0 + Math.floor(k / n) * step];
  const triangle = (a: number, b: number, c: number): void => {
    const [oa, ob, oc] = [w.over[a]!, w.over[b]!, w.over[c]!];
    if (!oa || !ob || !oc || (oa > 0 && ob > 0 && oc > 0) || (oa < 0 && ob < 0 && oc < 0)) return;
    const corners = [a, b, c];
    if (corners.some((k) => Number.isNaN(w.level[k]!))) return;
    const line: { x: number; z: number; y: number; edge: number; stone: number }[] = [];
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % 3]!;
      const [op, oq] = [w.over[p]!, w.over[q]!];
      if (op > 0 === oq > 0) return;
      const t = op / (op - oq);
      const [[px, pz], [qx, qz]] = [at(p), at(q)];
      const mix = (f: ArrayLike<number>): number => f[p]! + (f[q]! - f[p]!) * t;
      line.push({ x: px + (qx - px) * t, z: pz + (qz - pz) * t, y: mix(w.level), edge: mix(w.edge), stone: w.stone ? mix(w.stone) : 0 });
    });
    if (line.length !== 2) return;
    const [s, e] = line as [(typeof line)[0], (typeof line)[0]];
    if (Math.min(s.edge, e.edge) >= BEYOND || Math.max(s.stone, e.stone) > STONY) return;
    // the slope of the bank over the level
    const [[ax, az], [bx, bz], [cx, cz]] = [at(a), at(b), at(c)];
    const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    const gx = ((ob - oa) * (cz - az) - (oc - oa) * (bz - az)) / det;
    const gz = ((oc - oa) * (bx - ax) - (ob - oa) * (cx - ax)) / det;
    const slope = Math.hypot(gx, gz);
    if (slope < 0.02 || slope > STEEPEST) return;
    const [nx, nz] = [gx / slope, gz / slope];
    const length = Math.hypot(e.x - s.x, e.z - s.z);
    const flows = w.flow[a * 2]! !== 0 || w.flow[a * 2 + 1]! !== 0;
    const wanted = length * (flows ? PER_METRE.stream : PER_METRE.pond) + chance(s.x, s.z, 1);
    for (let i = 1; i <= wanted; i++) {
      const t = chance(s.x + i, s.z, 2);
      const [lx, lz] = [s.x + (e.x - s.x) * t, s.z + (e.z - s.z) * t];
      const dice = chance(lx, lz, 3);
      const here = groups(lx, lz, 0);
      // a gap, never quite bare; beside a stream thinner only, or its edge shows as a ruled line
      if (here < 0.34 && dice > (flows ? Math.max(0.55, here) : here)) continue;
      const reeds = slope < FLAT && groups(lx, lz, 1) > 0.68;
      const kind: BankKind = dice < 0.03 ? 'leaves' : reeds && dice < 0.75 ? 'reed' : dice > 0.8 ? 'stalks' : 'sedge';
      // most stand right at the water, some up to a metre behind; reeds stand in it, leaves lie on it
      const off = kind === 'leaves' ? -0.25 - 0.2 * chance(lx, lz, 4) : kind === 'reed' ? -0.35 + 0.6 * chance(lx, lz, 4) : 0.04 + 0.9 * chance(lx, lz, 4) ** 1.8;
      out.push({
        kind,
        x: lx + nx * off,
        z: lz + nz * off,
        y: s.y + (e.y - s.y) * t + (kind === 'leaves' ? 0.012 : slope * off - 0.04),
        nx,
        nz,
        turn: chance(lx, lz, 5) * Math.PI * 2,
        lean: kind === 'leaves' ? 0 : (0.1 + 0.3 * chance(lx, lz, 6)) * (kind === 'reed' ? 0.4 : 1),
        size: (0.72 + 0.5 * chance(lx, lz, 7)) * (kind === 'leaves' ? 0.7 : 1 - 0.25 * Math.max(0, off)),
        tone: 0.84 + 0.3 * chance(lx, lz, 8),
      });
    }
  };
  for (let j = 0; j + 1 < n; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i;
      triangle(a, a + n, a + 1);
      triangle(a + 1, a + n, a + n + 1);
    }
  }
  return out;
}

/** The plants of the tiles that are there now; `version` counts up with every change. */
export const banks = { tiles: new Map<string, BankPlant[]>(), version: 0 };

/** Notes a tile's plants; the answer forgets them again. */
export function noteBank(w: WaterLevels, tile: Grid): () => void {
  const key = `${tile.x0}_${tile.z0}`;
  const own = bankPlants(w, tile);
  banks.tiles.set(key, own);
  banks.version++;
  return () => {
    if (banks.tiles.get(key) !== own) return;
    banks.tiles.delete(key);
    banks.version++;
  };
}

/** Changes the plants of a tile whose banks were built on. */
export function changeBank(x0: number, z0: number, keep: (p: BankPlant) => boolean, more: readonly BankPlant[]): void {
  const own = banks.tiles.get(`${x0}_${z0}`);
  if (!own) return;
  own.splice(0, own.length, ...own.filter(keep), ...more);
  banks.version++;
}
