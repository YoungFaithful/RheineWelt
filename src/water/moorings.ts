// Motor boats at their moorings: marinas and boat clubs of the map, landing places on the Rhine and the lakes. One
// lies there whenever the player comes near, for anybody to take. A boat somebody has taken is the player's from then
// on and stays where he leaves it; the empty mooring gets another one once he is far away.
import type { Water } from '../vehicles/water';
import list from '@region/content/water/moorings.json';

export interface Mooring {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Compass degrees of the bow, at a jetty; without it the boat lies along the bank, bow upstream. */
  bow?: number;
}
export const MOORINGS = list as readonly Mooring[];

/** Metres at which a boat comes into the world and leaves it again. */
const COMES = 260;
const GOES = 340;
/** Half the beam of the boat and a hand's breadth to the bank. */
const ROOM = 1.3;

export interface Harbour {
  has(id: string): boolean;
  add(kind: string, spot: { x: number; z: number; heading: number }, id: string): void;
  /** Removes it if nobody ever took it. */
  remove(id: string): void;
  ready(x: number, z: number): boolean;
}

/** Where the boat of a mooring lies. */
export function berth(m: Mooring, water: Water): { x: number; z: number; heading: number } | null {
  const edge = water.bank(m.x, m.z, 25) ?? m;
  const at = m.bow === undefined ? water.nearestOpen(edge.x, edge.z, ROOM, 25) : { x: m.x, z: m.z };
  if (!at || !water.at(at.x, at.z)) return null;
  if (m.bow !== undefined) return { ...at, heading: (-m.bow * Math.PI) / 180 };
  const bank = water.bank(at.x, at.z, 12);
  const flow = water.current(at.x, at.z);
  // along the bank: at a right angle to the way there
  const [ax, az] = bank ? [bank.z - at.z, at.x - bank.x] : [0, -1];
  const up = flow.x * ax + flow.z * az > 0 ? -1 : 1;
  return { ...at, heading: Math.atan2(-ax * up, -az * up) };
}

export class Moorings {
  private wait = 0;
  /** Those whose boat was taken: no other one while the player is about. */
  private empty = new Set<string>();
  private lying = new Set<string>();

  constructor(private harbour: Harbour, private water: () => Water, private places: readonly Mooring[] = MOORINGS) {}

  update(me: { x: number; z: number }, dt: number): void {
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.5;
    for (const m of this.places) {
      const id = `boot-${m.id}`;
      const d = Math.hypot(m.x - me.x, m.z - me.z);
      const here = this.harbour.has(id);
      if (d > GOES) {
        if (this.lying.delete(id) && here) this.harbour.remove(id);
        if (!this.harbour.has(id)) this.empty.delete(id);
      } else if (d < COMES && !here && !this.empty.has(id) && this.harbour.ready(m.x, m.z)) {
        const spot = berth(m, this.water());
        if (!spot) continue;
        this.harbour.add('motorboat', spot, id);
        this.lying.add(id);
        this.empty.add(id);
      }
    }
  }
}
