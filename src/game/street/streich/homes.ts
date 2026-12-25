// The bells of the town: every home of the detailed houses has a door and, right of it, a bell plate, as parts of the
// house (tools/bake/facade_gen.py, `doors`). They are read off what is loaded near the player, so there is no list to
// keep. A home is told from works and public buildings by its door. No names and no numbers: nobody's home is meant.
import type { HomeKind } from './rules';

/** A part drawn many times: its name and the places (16 numbers each) and sizes (4 numbers each). `THREE.InstancedMesh` fits. */
export interface Parts {
  readonly name: string;
  readonly count: number;
  readonly instanceMatrix: { readonly array: ArrayLike<number> };
  readonly geometry: { getAttribute(name: string): { readonly array: ArrayLike<number> } | undefined };
}
/** A piece of a street as `World.houses.chunks` has it. */
export interface HouseChunk {
  readonly box: { readonly min: { x: number; z: number }; readonly max: { x: number; z: number } };
  readonly near: { readonly children: readonly unknown[] };
}

/** An opening in a wall: the middle of its lower edge, turned so that (sin yaw, cos yaw) is out of the house. */
export interface Opening {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
}
export interface Home extends Opening {
  id: string;
  kind: HomeKind;
}

const DOOR = /^door[1-5]$/;
const WINDOW = /^win(1|2|3|2t|2x)$/;
/** The plate hangs this far beside the door's edge. */
const BESIDE = 0.25;
/** The wide door of works, schools and offices. */
const PUBLIC_DOOR = 1.9;

const apart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function* openings(chunks: readonly HouseChunk[], name: RegExp, x: number, z: number, r: number): Generator<Opening & { part: string }> {
  for (const c of chunks) {
    const { min, max } = c.box;
    if (x < min.x - r || x > max.x + r || z < min.z - r || z > max.z + r) continue;
    for (const o of c.near.children) {
      const p = o as Parts;
      if (!p.instanceMatrix || !name.test(p.name)) continue;
      const m = p.instanceMatrix.array;
      const s = p.geometry.getAttribute('iSize')?.array;
      if (!s) continue;
      for (let i = 0; i < p.count; i++) {
        const [px, pz] = [m[i * 16 + 12]!, m[i * 16 + 14]!];
        // a house that was taken out has parts of no size
        if (Math.abs(px - x) > r || Math.abs(pz - z) > r || !m[i * 16 + 5]) continue;
        yield { part: p.name, x: px, y: m[i * 16 + 13]!, z: pz, yaw: Math.atan2(m[i * 16 + 8]!, m[i * 16 + 10]!), w: s[i * 4]!, h: s[i * 4 + 1]! };
      }
    }
  }
}

/** Homes with a bell about a point. */
export function homesNear(chunks: readonly HouseChunk[], x: number, z: number, r: number): Home[] {
  const plates = [...openings(chunks, /^doorplate$/, x, z, r + 2)];
  const out: Home[] = [];
  if (!plates.length) return out;
  for (const { part, ...d } of openings(chunks, DOOR, x, z, r)) {
    if (part === 'door5' && d.w > PUBLIC_DOOR) continue;
    const side = d.w / 2 + BESIDE;
    const [px, pz] = [d.x + Math.cos(d.yaw) * side, d.z - Math.sin(d.yaw) * side];
    if (!plates.some((p) => Math.hypot(p.x - px, p.z - pz) < 0.12 && Math.abs(p.y - d.y - 1.15) < 0.3)) continue;
    out.push({ ...d, id: `${Math.round(d.x * 2)},${Math.round(d.z * 2)}`, kind: part === 'door5' || part === 'door4' ? 'flats' : 'house' });
  }
  return out;
}

/** Windows in the wall of a home's door, up to a height a neighbour can shout from; the nearest first. */
export function windowsOf(chunks: readonly HouseChunk[], h: Opening, wide = 9): Opening[] {
  const [ox, oz, rx, rz] = [Math.sin(h.yaw), Math.cos(h.yaw), Math.cos(h.yaw), -Math.sin(h.yaw)];
  return [...openings(chunks, WINDOW, h.x, h.z, wide)]
    .filter((w) => {
      const [dx, dz, up] = [w.x - h.x, w.z - h.z, w.y - h.y];
      return apart(w.yaw, h.yaw) < 0.1 && Math.abs(dx * ox + dz * oz) < 0.5 && Math.abs(dx * rx + dz * rz) < wide && up > 0.4 && up < 9;
    })
    .sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y - 2.5, a.z - h.z) - Math.hypot(b.x - h.x, b.y - h.y - 2.5, b.z - h.z));
}

/** Any windows about a point: the street that wakes up. */
export const windowsNear = (chunks: readonly HouseChunk[], x: number, z: number, r: number): Opening[] => [...openings(chunks, WINDOW, x, z, r)];

/** Metres in front of the door, to the right of its middle, and up. */
export function before(h: Opening, p: { x: number; y: number; z: number }): { out: number; side: number; up: number } {
  const [dx, dz] = [p.x - h.x, p.z - h.z];
  return { out: dx * Math.sin(h.yaw) + dz * Math.cos(h.yaw), side: dx * Math.cos(h.yaw) - dz * Math.sin(h.yaw), up: p.y - h.y };
}

/** The bell in reach of somebody on foot: in front of the door or its plate. */
export function bellAt(homes: readonly Home[], p: { x: number; y: number; z: number }): Home | null {
  let best: Home | null = null;
  let least = Infinity;
  for (const h of homes) {
    const { out, side, up } = before(h, p);
    if (out < -0.1 || out > 2 || side < -h.w / 2 - 0.4 || side > h.w / 2 + 0.9 || up < -1.6 || up > 1) continue;
    const d = Math.hypot(out, side - h.w / 2 - BESIDE);
    if (d < least) [best, least] = [h, d];
  }
  return best;
}
