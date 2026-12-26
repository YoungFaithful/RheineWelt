// The ground under a parade, looked up once per metre of the way: hundreds of feet and wheels ask for it in every picture.
import type { World } from '../../../world/world';
import type { Route } from './route';

/** Metres between two looks across the way. */
const LANE = 2.5;

export class Floor {
  private known = new Map<number, number>();

  constructor(private world: Pick<World, 'standAt' | 'roughStandAt' | 'isSolid'>, private route: Route) {}

  /** Height at `metres` along the way and `side` metres to the right of it. */
  at(metres: number, side = 0): number {
    const [m, s] = [Math.floor(metres), Math.floor(side / LANE)];
    const [u, v] = [metres - m, side / LANE - s];
    const two = (k: number): number => this.spot(k, s) * (1 - v) + this.spot(k, s + 1) * v;
    return two(m) * (1 - u) + two(m + 1) * u;
  }

  private spot(metres: number, lane: number): number {
    const key = (metres + 200) * 16 + lane + 8;
    const was = this.known.get(key);
    if (was !== undefined) return was;
    const { x, z } = this.route.at(metres, lane * LANE);
    // rough while the square of the map is not read; asked again then
    if (!this.world.isSolid(x, z)) return this.world.roughStandAt(x, z) ?? 0;
    const y = this.world.standAt(x, z) ?? 0;
    this.known.set(key, y);
    return y;
  }
}
