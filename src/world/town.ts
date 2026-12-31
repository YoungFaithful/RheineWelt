// The pedestrian zone of a town centre: laid from house wall to house wall. The map draws its streets as ways five metres wide; the
// photo from the air shows shade and awnings beside them, which became lawn before the shop windows. Here the whole room between
// the fronts is found: seen from the way, up to the first wall or the next street with cars. The middle is laid in setts, what lies
// before the shops in small stones. The same goes for the pavement before a row of shops (shop-rows/) up to the street with cars. A market square with ground of its own is left as it is. Pure.
import { RingIndex } from './lines';
import { ROWS } from './shop-rows/plan';
import { atOnce, type Steps } from './tiles/pace';

interface Way {
  line: readonly number[];
  class?: string;
  surface?: string;
  width?: number;
  tunnel?: unknown;
  bridge?: unknown;
}
export interface TownMap {
  roads: readonly Way[];
  areas: readonly { kind: string; rings: number[][] }[];
  buildings: readonly { ring: number[] }[];
  /** Places of the map; one of type `marketplace` makes the square it lies in a market. */
  pois?: readonly { type?: string; x: number; z: number }[];
}
export type Town = (x: number, z: number) => boolean;

const CELL = 0.5;
/** Farthest front from the middle of the way, metres. */
const FAR = 14;
const RAYS = 48;
const LAID = /^(sett|paving_stones|cobblestone|unhewn_cobblestone)$/;
const DRIVEN = /^(primary|secondary|tertiary|unclassified|residential|living_street)/;
const key = (x: number, z: number): number => (Math.floor(x / CELL) + 40000) * 100003 + Math.floor(z / CELL) + 40000;

/** Before a row of shops: farthest kerb, and how much is laid where no street is found. */
const KERB = 12;
const STEP = 4;

type Laid = Set<number>;
const along = (r: Way, step: number, visit: (x: number, z: number, nx: number, nz: number) => void): void => {
  for (let i = 0; i + 3 < r.line.length; i += 2) {
    const [ax, az, bx, bz] = [r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!];
    const l = Math.hypot(bx - ax, bz - az);
    for (let s = 0; s < l; s += step) visit(ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l, -(bz - az) / l, (bx - ax) / l);
  }
};
/** Where cars drive. */
function drivenIn(m: TownMap): Laid {
  const cars: Laid = new Set();
  for (const r of m.roads) if (DRIVEN.test(r.class ?? '')) along(r, CELL, (x, z, nx, nz) => {
    for (let o = -(r.width ?? 5) / 2; o <= (r.width ?? 5) / 2; o += CELL) cars.add(key(x + nx * o, z + nz * o));
  });
  return cars;
}
const shopsIn = (houses: RingIndex): typeof ROWS => ROWS.filter(({ frame }) => {
  const p = frame.at(frame.long / 2, -1);
  return houses.has(p.x, p.z);
});
function layShops(town: Laid, houses: RingIndex, cars: Laid): void {
  for (const { frame } of shopsIn(houses)) for (let t = 0; t <= frame.long; t += 0.4) {
    let kerb = STEP;
    for (let d = 0.2; d < KERB; d += 0.3) {
      const p = frame.at(t, d);
      if (cars.has(key(p.x, p.z))) {
        kerb = d;
        break;
      }
    }
    for (let d = 0.1; d < kerb; d += 0.3) {
      const p = frame.at(t, d);
      if (!houses.has(p.x, p.z)) town.add(key(p.x, p.z));
    }
  }
}
/** Only the pavement before rows of shops. */
export function beforeShops(m: TownMap): Town {
  const laid: Laid = new Set();
  layShops(laid, new RingIndex(m.buildings.map((b) => b.ring)), drivenIn(m));
  return (x, z) => laid.has(key(x, z));
}

/** Null where the tile has no such street and no such shops. */
export const townOf = (m: TownMap): Town | null => atOnce(townInSteps(m));

export function* townInSteps(m: TownMap): Steps<Town | null> {
  const ways = m.roads.filter((r) => r.class === 'pedestrian' && !r.tunnel && !r.bridge && LAID.test(r.surface ?? 'sett'));
  const houses = new RingIndex(m.buildings.map((b) => b.ring));
  if (!ways.length && !shopsIn(houses).length) return null;
  const stalls = (m.pois ?? []).filter((p) => p.type === 'marketplace');
  const squares = stalls.length ? m.areas.filter((a) => a.kind === 'square' && a.rings[0]).map((a) => new RingIndex([a.rings[0]!])) : [];
  const market = squares.filter((s) => stalls.some((p) => s.has(p.x, p.z)));
  const cars = drivenIn(m);
  yield;
  const town = new Set<number>();
  for (const w of ways) {
    yield;
    along(w, 1, (x, z) => {
      for (let a = 0; a < RAYS; a++) {
        const [dx, dz] = [Math.cos((a / RAYS) * 2 * Math.PI), Math.sin((a / RAYS) * 2 * Math.PI)];
        for (let d = 0; d < FAR; d += 0.4) {
          const [px, pz] = [x + dx * d, z + dz * d];
          const k = key(px, pz);
          if (cars.has(k) || (!town.has(k) && houses.has(px, pz))) break;
          town.add(k);
        }
      }
    });
  }
  yield;
  layShops(town, houses, cars);
  return (x, z) => town.has(key(x, z)) && !market.some((s) => s.has(x, z));
}
