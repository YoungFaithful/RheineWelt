// A shopping arcade with two wings and a round glass tower over its entrance in the corner (switch `arcadeHouse`,
// docs/dev/arcade-house.md): where its fronts stand, and what of the baked houses is behind them. Numbers and colours in the
// region's content/arcade-house/. Pure, no three.js.
import data from '@region/content/arcade-house/house.json';
import { businessName } from '../../core/names';
import { Frame, type XZ } from '../boulevard/plan';
import { spots } from '../lines';

interface FrontData {
  id: string;
  a: XZ;
  b: XZ;
  bays: number;
  high: number;
}
type Pair = readonly [number, number];
export const HOUSE = data as unknown as {
  name: { invented: string; name: string };
  ground: number;
  tower: XZ;
  fronts: FrontData[];
  entrance: { from: XZ; to: XZ; r: number };
  /** The way through the house: `strips` with four corners each (left, right at the start; right, left at the end), rooms with sides that are open. */
  passage: { ceiling: number; tall: number; strips: XZ[][]; tallStrips: number; rooms: { ring: XZ[]; doors: number[]; tub?: XZ }[]; ends: { wall: [XZ, XZ]; way: Pair }[]; shops: string[] };
  /** Where the plain lining of the baked way goes, drawn and solid. */
  clear: XZ[][];
  colours: Record<'stone' | 'smooth' | 'shade' | 'panel' | 'visor' | 'pane' | 'cap', string>;
  /** Heights above the pavement: of the shop windows, the storeys, the beam over the pillars, the windows above it. */
  wing: { shop: number; first: Pair; second: Pair; beam: number; attic: Pair };
  /** The glass tower, radius and height: what hangs below it, its rings of panes (r, y, r, y, tint; null = a dark band), galleries, cap. */
  round: { cone: Pair[]; glass: [number, number, number, number, string | null][]; galleries: { y: number[]; r: Pair }; hoops: [Pair, Pair, Pair]; cap: Pair[]; mast: number };
  gone: number[][];
};
export const FRONTS = HOUSE.fronts.map((f) => ({ ...f, frame: new Frame(f.a, f.b) }));
/** Names over the shops along the way. */
export const shopNames = (): string[] => HOUSE.passage.shops.map((invented) => businessName({ type: 'shop', invented }));
export const houseName = (): string => businessName({ type: 'mall', ...HOUSE.name });
/** How far the pillars stand out before the baked wall. */
export const OUT = 1;

const WAY_CLEAR = 0.9;
/** No window may hang in the way through, nor stick out of its walls. */
function inWay(x: number, z: number, y: number): boolean {
  const { tall, tallStrips, ceiling } = HOUSE.passage;
  // one above the ceiling stays: without it its opening in the wall would stand empty
  return HOUSE.clear.some((ring, n) => y < (n <= tallStrips ? tall : ceiling + 0.8) && ring.every(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    return (((bx - ax) * (z - az) - (bz - az) * (x - ax)) * turnOf(ring)) / Math.hypot(bx - ax, bz - az) > -WAY_CLEAR;
  }));
}
const turnOf = (ring: readonly XZ[]): number => Math.sign(ring.reduce((s, [x, z], i) => s + x * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * z, 0));

/** Where any of it can be: a tile asks for each of its thousands of fittings, and nearly all are elsewhere. */
const near = spots([
  { points: [{ x: HOUSE.tower[0], z: HOUSE.tower[1] }], more: HOUSE.entrance.r + 2 },
  ...HOUSE.clear.map((ring) => ({ points: ring.map(([x, z]) => ({ x, z })), more: 4 * WAY_CLEAR })),
  ...FRONTS.map(({ frame: f }) => ({ points: [f.at(0), f.at(f.long)], more: 3 })),
]);

/** Is a fitting of the baked house (window, door, sign, stain) covered by a front, in the round of the entrance or in the way through? */
export function hiddenByArcade(x: number, z: number, y = -Infinity): boolean {
  if (y > HOUSE.ground + 24 || !near(x, z)) return false;
  if (Math.hypot(x - HOUSE.tower[0], z - HOUSE.tower[1]) < HOUSE.entrance.r + 1.2) return true;
  if (y > -Infinity && inWay(x, z, y)) return true;
  return FRONTS.some(({ frame: f }) => {
    const [dx, dz] = [x - f.a[0], z - f.a[1]];
    const out = dx * f.n[0] + dz * f.n[1];
    const t = dx * f.u[0] + dz * f.u[1];
    return out > -0.75 && out < 2.4 && t > -0.3 && t < f.long + 0.3;
  });
}
/** Does a house outline (x, z, x, z …) have a wall behind one of these? */
export const behindArcade = (ring: readonly number[]): boolean =>
  ring.some((x, i) => i % 2 === 0 && hiddenByArcade((x + ring[(i + 2) % ring.length]!) / 2, (ring[i + 1]! + ring[(i + 3) % ring.length]!) / 2));
