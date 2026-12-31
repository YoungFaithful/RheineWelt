// The street above a road tunnel. The terrain is dug out down to the tunnel's floor, also under its lid, so whoever asks
// for the ground there is told the floor of the tunnel. What belongs to the street above (parked cars, bins, people on
// the pavement) asks here instead. Works from where the tunnel's lanes run and whatever solid lid lies over
// them, not from the shape of a tunnel. Pure.
import { isCarRoad } from './roads';
import type { GroundAt, RoadLine } from '../core/types';
import { RaisedGround } from './raised';
import type { Triangles } from './tiles/solids';
import { Squares, addTo, placeOn } from './lines';

/** One straight piece of a tunnel's carriageway, and half its width. */
export interface Tube {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  /** Metres over the ground up to which something solid is its lid. */
  most: number;
}

/** Metres beside the carriageway where the ground may still be dug out. */
const BESIDE = 6;
/** Room over the ground from which on something above it is a lid. */
const ROOM = 1.8;
/** A ramp or cover on which a road runs lies at most this far over the ground dug out under it; a car has room under what is higher. */
const LAID = 3;
const SIDE = 32;
const SMALL = new Set(['service', 'track']);

/** Over a garage ramp the street is one storey up; what lies higher is the house it leads into. */
const ONE_STOREY = 9;

/** The road tunnels among these roads. A passage through a house is none: its ground is the street's, and over it are flats. */
export function tubesOf(roads: Iterable<RoadLine>): Tube[] {
  const out: Tube[] = [];
  for (const r of roads) {
    if (!r.tunnel || r.passage || !isCarRoad(r)) continue;
    const most = SMALL.has(r.class) ? ONE_STOREY : Infinity;
    const l = r.line;
    for (let i = 0; i + 3 < l.length; i += 2) out.push({ ax: l[i]!, az: l[i + 1]!, bx: l[i + 2]!, bz: l[i + 3]!, half: r.width / 2, most });
  }
  return out;
}

export class Lids {
  private tubes = new Squares<Tube & { reach: number }>(SIDE);

  /** `topAt`: the highest solid surface at a point, terrain left out; null = none. */
  constructor(tubes: Iterable<Tube>, private topAt: (x: number, z: number, below?: number) => number | null) {
    for (const t of tubes) addTo(this.tubes, { ...t, reach: t.half + BESIDE });
  }

  /**
   * Height of the street at a point where the ground (or the pavement on it) lies at `ground`: over a tunnel the topmost
   * solid, for tunnels may lie over each other. That is a roof where a house stands, and a deck under a bridge: nothing of
   * the street belongs there anyway, and whoever places something asks for houses and decks himself.
   */
  streetAt(x: number, z: number, ground: number | null): number | null {
    if (ground === null) return ground;
    const most = this.most(x, z);
    if (!most) return ground;
    const top = this.topAt(x, z);
    return top !== null && top > ground + ROOM && top < ground + most ? top : ground;
  }

  /**
   * Height of the road for a vehicle whose lane does not know its own: at a tunnel's mouth and over its edge the road may run
   * on a solid ramp or cover, with the ground already falling away under it.
   */
  roadAt(x: number, z: number, ground: number | null): number | null {
    if (ground === null || !this.most(x, z)) return ground;
    return Math.max(ground, this.topAt(x, z, ground + LAID) ?? ground);
  }

  /** How high a lid may lie here, 0 = no tunnel is near. */
  private most(x: number, z: number): number {
    let most = 0;
    const [i, j] = [this.tubes.of(x), this.tubes.of(z)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of this.tubes.in(i + a, j + b)) {
      const k = placeOn(t, x, z);
      if (Math.hypot(t.ax + (t.bx - t.ax) * k - x, t.az + (t.bz - t.az) * k - z) <= t.reach) most = Math.max(most, t.most);
    }
    return most;
  }
}

/** Height of the street in this world, for what is put onto it; a world without tunnels (a test) has only its ground. */
export const streetOf = (w: { standAt: GroundAt; streetAt?(x: number, z: number): number | null }): ((x: number, z: number) => number | null) => w.streetAt ?? w.standAt;

/** Solids by which heights are looked up, kept as long as their tile. */
const looked = new WeakMap<Triangles, RaisedGround>();
/** The first time for each tile takes some milliseconds. */
export function lookUp(walls: Triangles): RaisedGround {
  let r = looked.get(walls);
  if (!r) looked.set(walls, (r = new RaisedGround())), r.add(walls);
  return r;
}

/** `groundAt` for what is put onto the street in these tiles: over their road tunnels the lid. `walls`: the solids of a tile (`buildings_col.bin`). */
export function overTunnels(tiles: readonly { roads: readonly RoadLine[]; walls: Triangles | null | undefined }[], groundAt: GroundAt): GroundAt {
  const tubes = tubesOf(tiles.flatMap((t) => t.roads));
  if (!tubes.length) return groundAt;
  const solids = tiles.flatMap((t) => (t.walls ? lookUp(t.walls) : []));
  const lids = new Lids(tubes, (x, z, below) => highest(solids, x, z, below));
  return (x, z, from) => lids.streetAt(x, z, groundAt(x, z, from));
}

export function highest(solids: readonly RaisedGround[], x: number, z: number, below = Infinity): number | null {
  let top: number | null = null;
  for (const r of solids) {
    const y = r.topAt(x, z, below);
    if (y !== null && (top === null || y > top)) top = y;
  }
  return top;
}
